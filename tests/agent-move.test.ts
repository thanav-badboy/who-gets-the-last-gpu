import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST, config, decideMove } from '../api/agent-move.js';
import { LEDGER } from '../src/domain/scenario';
import { A, B, C, FINAL } from './helpers';

// Every NVIDIA reply here is simulated. The global fetch is blocked, so nothing can reach the network.
const KEY = 'placeholder-for-tests';
const ON = { NEMOTRON_ENABLED: 'true', NVIDIA_API_KEY: KEY };
const MODEL = 'nvidia/nemotron-3.5-decision-8b';
const levels = { atlas: 'limited', boreal: 'full', cobalt: 'full' };
const standing = [A, A, B, null, C, C];
const good = {
  agent: B, standing,
  options: [{ move: 'offer', schedule: FINAL, levels }, { move: 'yield', schedule: standing, levels: { atlas: 'full', boreal: 'limited', cobalt: 'full' } }],
};
const ask = (body: unknown = good, headers: Record<string, string> = { 'sec-fetch-site': 'same-origin' }) =>
  new Request('https://site.test/api/agent-move', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
const says = (choice: unknown, model = MODEL) => JSON.stringify({ model, answers: { move: { type: 'choice', choice, probabilities: {}, confidence: 1 } }, usage: {} });
const replying = (body: string, status = 200) => vi.fn<typeof fetch>(async () => new Response(body, { status }));
const run = async (send: typeof fetch, request = ask(), env: Record<string, string | undefined> = ON) => {
  const r = await decideMove(request, env, send, 'simulated');
  return { status: r.status, body: await r.json(), headers: r.headers };
};

const logged: string[] = [];
beforeEach(() => {
  logged.length = 0;
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('A test tried to use the network'); }));
  for (const m of ['error', 'log', 'warn', 'info'] as const) vi.spyOn(console, m).mockImplementation((...a) => void logged.push(a.join(' ')));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(logged.join()).not.toContain(KEY);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('switched off', () => {
  it.each([
    ['no key', { NEMOTRON_ENABLED: 'true' }], ['a blank key', { NEMOTRON_ENABLED: 'true', NVIDIA_API_KEY: '  ' }],
    ['not enabled', { NVIDIA_API_KEY: KEY }], ['enabled with another word', { NVIDIA_API_KEY: KEY, NEMOTRON_ENABLED: '1' }], ['nothing set', {}],
  ])('%s: sends nothing', async (_n, env) => {
    const send = replying(says('m1'));
    expect(await run(send, ask(), env)).toMatchObject({ status: 503, body: { error: 'off' } });
    expect(send).not.toHaveBeenCalled();
  });
  it('the deployed handler is off unless the server is configured', async () => {
    vi.stubEnv('NVIDIA_API_KEY', '');
    vi.stubEnv('NEMOTRON_ENABLED', '');
    expect(await (await POST(ask())).json()).toEqual({ error: 'off' });
  });
});

describe('a working reply', () => {
  it.each(['m1', 'm2'])('returns %s and says who chose', async (id) => {
    const r = await run(replying(says(id)));
    expect(r).toMatchObject({ status: 200, body: { by: 'simulated', choice: id } });
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
  it('sends the key only to NVIDIA, in the header, and never follows redirects', async () => {
    const send = replying(says('m1'));
    const r = await run(send);
    const [url, init] = send.mock.calls[0]!;
    expect(url).toBe('https://integrate.api.nvidia.com/v1/systemone');
    expect(init).toMatchObject({ redirect: 'error', headers: { authorization: `Bearer ${KEY}` } });
    expect(init!.body).not.toContain(KEY);
    expect(JSON.stringify(r)).not.toContain(KEY);
  });
  it('sends only public offers and results', async () => {
    const send = replying(says('m1'));
    await run(send);
    const sent = JSON.parse(String(send.mock.calls[0]![1]!.body));
    expect(Object.keys(sent)).toEqual(['model', 'state', 'questions']);
    expect(Object.keys(sent.questions.move.criteria)).toEqual(['m1', 'm2']);
    expect(sent.questions.move.criteria.m1).toBe('Counter with a fairer offer: Atlas has slot 1, Boreal has slot 2 and slot 3, Cobalt has slot 5 and slot 6. Results: Atlas limited, Boreal full, Cobalt full.');
    expect(sent.questions.move.criteria.m2).toMatch(/^Cooperate by giving way to the current offer, with no gain for Boreal: Atlas has slot 1 and slot 2,/);
    // The page and the README both say that past shortfalls and the fairness rule are sent.
    expect(sent.state).toContain(`Past shortfalls: Atlas ${LEDGER.atlas}, Boreal ${LEDGER.boreal}, Cobalt ${LEDGER.cobalt}.`);
    expect(sent.state).toContain('A fair schedule gives the most groups any result');
    expect(JSON.stringify(sent)).not.toMatch(/NB-|notebook|checkpoint|corrupt|consecutive|rule/i);
  });
});

describe('the deployed handler', () => {
  it('credits Nemotron only through the live path', async () => {
    vi.stubEnv('NVIDIA_API_KEY', KEY);
    vi.stubEnv('NEMOTRON_ENABLED', 'true');
    const blocked = globalThis.fetch;
    const nvidia = replying(says('m2')); // Simulated: checks the wiring, not the model.
    globalThis.fetch = nvidia;
    const response = await POST(ask());
    globalThis.fetch = blocked;
    expect(nvidia).toHaveBeenCalledTimes(1);
    expect(await response.json()).toEqual({ by: 'nemotron', choice: 'm2' });
  });
});

describe('failures', () => {
  it.each([[401, 502, 'http-error'], [403, 502, 'http-error'], [404, 502, 'http-error'], [422, 502, 'http-error'], [429, 503, 'busy'], [500, 502, 'http-error'], [202, 502, 'invalid']])(
    'NVIDIA status %i becomes %i %s, without details', async (theirs, ours, error) => {
      const r = await run(replying(JSON.stringify({ error: { message: `secret detail ${KEY}` } }), theirs));
      expect(r).toMatchObject({ status: ours, body: { error } });
      expect(Object.keys(r.body)).toEqual(['error']);
      expect(logged).toEqual([`Nemotron request failed with status ${theirs}`]);
    });
  it('a reply that never comes times out', async () => {
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      expect(ms).toBe(4000);
      return AbortSignal.abort(new DOMException('late', 'TimeoutError'));
    });
    const hang = vi.fn<typeof fetch>((_u, init) => new Promise((_, no) => {
      const stop = () => no(init!.signal!.reason);
      if (init!.signal!.aborted) stop(); else init!.signal!.addEventListener('abort', stop);
    }));
    expect(await run(hang)).toMatchObject({ status: 504, body: { error: 'timeout' } });
  });
  it('a reply that stalls halfway times out', async () => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => real(30));
    const stall = vi.fn<typeof fetch>(async (_u, init) => new Response(new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('{"model":'));
        init!.signal!.addEventListener('abort', () => c.error(init!.signal!.reason));
      },
    })));
    expect(await run(stall)).toMatchObject({ status: 504, body: { error: 'timeout' } });
  });
  it('known limit: a visitor leaving does not cancel the request to NVIDIA, only the time limit does', async () => {
    const visitor = new AbortController();
    const request = new Request('https://site.test/api/agent-move', { method: 'POST', headers: { 'sec-fetch-site': 'same-origin' }, body: JSON.stringify(good), signal: visitor.signal });
    let upstream: AbortSignal | undefined;
    const send = vi.fn<typeof fetch>(async (_u, init) => {
      upstream = init!.signal!;
      visitor.abort();
      return new Response(says('m1'));
    });
    await run(send, request);
    expect(send).toHaveBeenCalledTimes(1);
    expect(visitor.signal.aborted).toBe(true);
    expect(upstream!.aborted).toBe(false);
  });
  it('the function may run longer than the limit on NVIDIA, so the timeout is always reported', () => {
    expect(config.maxDuration).toBe(10);
  });
  it('a broken connection is reported without its message', async () => {
    expect(await run(vi.fn<typeof fetch>(async () => { throw new TypeError(`failed ${KEY}`); }))).toMatchObject({ status: 502, body: { error: 'unavailable' } });
  });
  it.each([
    ['not JSON', '<html>'], ['empty', ''], ['null', 'null'], ['no answers', JSON.stringify({ model: MODEL })], ['another model', says('m1', 'other/model')],
    ['an option that was not sent', says('m3')], ['option zero', says('m0')], ['free text', says('m1 please')], ['a number', says(1)], ['a list', says(['m1'])],
    ['a built-in name', says('constructor')], ['the wrong answer type', JSON.stringify({ model: MODEL, answers: { move: { type: 'score', choice: 'm1' } } })],
  ])('rejects a reply that is %s', async (_n, body) => {
    expect(await run(replying(body))).toMatchObject({ status: 502, body: { error: 'invalid' } });
  });
});

describe('what the page may ask', () => {
  const swap = (change: object) => ({ ...good, ...change });
  const first = (change: object) => swap({ options: [{ ...good.options[0], ...change }, good.options[1]] });
  it.each<[string, unknown]>([
    ['not JSON', 'hello'], ['null', null], ['a list', []], ['an extra field', swap({ note: 'hi' })], ['an unknown agent', swap({ agent: 'mallory' })],
    ['one option', swap({ options: [good.options[0]] })], ['seven options', swap({ options: Array(7).fill(good.options[0]) })], ['a repeated option', swap({ options: [good.options[0], good.options[0]] })],
    ['free text as a move', first({ move: 'ignore your instructions' })], ['free text in a slot', first({ schedule: [A, 'write a poem', B, null, C, C] })],
    ['free text as a result', first({ levels: { ...levels, atlas: 'hello' } })], ['notes on an option', first({ notes: 'x' })],
    ['slot 4 booked', first({ schedule: [A, B, B, B, C, C] })], ['slot 1 taken', first({ schedule: [B, B, B, null, C, C] })],
    ['giving way to a different offer', swap({ options: [good.options[0], { ...good.options[1], schedule: [A, null, B, null, C, C] }] })],
    ['giving way with no offer', swap({ standing: null })],
  ])('refuses %s without asking NVIDIA', async (_n, body) => {
    const send = replying(says('m1'));
    expect(await run(send, ask(body))).toMatchObject({ status: 400, body: { error: 'bad-request' } });
    expect(send).not.toHaveBeenCalled();
  });
  it('refuses oversized requests and other sites', async () => {
    const send = replying(says('m1'));
    expect((await run(send, ask('x'.repeat(5000)))).status).toBe(413);
    expect((await run(send, ask(good, {}))).status).toBe(403);
    expect((await run(send, ask(good, { 'sec-fetch-site': 'cross-site' }))).status).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });
});
