import { afterEach, describe, expect, it, vi } from 'vitest';
import { decideMove } from '../api/agent-move.js';
import { AdviceError, advise, askServer, legalMoves, natureOf } from '../src/agents/advisor';
import type { Ask, Nature, Question, Why } from '../src/agents/advisor';
import { createAtlas } from '../src/agents/atlas';
import { createBoreal } from '../src/agents/boreal';
import { createCobalt } from '../src/agents/cobalt';
import { respond } from '../src/agents/negotiator';
import { negotiate } from '../src/coordinator/coordinator';
import type { AgentPort, LogEvent } from '../src/coordinator/coordinator';
import { AGENTS } from '../src/domain/types';
import type { AgentId, Schedule } from '../src/domain/types';
import { assess, compareScores, enumerate, isFeasible } from '../src/engine/engine';
import { gate } from '../src/protocol/messages';
import { choiceText, headline, participation } from '../src/ui/text';
import { A, B, C, FINAL, after } from './helpers';

// All advice in this file is simulated. No test reaches the network.
const ports = (intact = false): Record<AgentId, AgentPort> => {
  const minds = { atlas: createAtlas(), boreal: createBoreal(intact), cobalt: createCobalt() };
  return Object.fromEntries(AGENTS.map((id) => [id, { request: async (r) => respond(minds[id], structuredClone(r)) }])) as Record<AgentId, AgentPort>;
};
const rule = (id: AgentId, standing: Schedule | null, intact = false) => {
  const minds = { atlas: createAtlas(), boreal: createBoreal(intact), cobalt: createCobalt() };
  return gate(respond(minds[id], { type: 'TURN', state: after(intact), standing }));
};
const pick = (n: number): Ask => async () => ({ by: 'simulated', choice: `m${n}` });
const choices = (log: LogEvent[]) => log.flatMap((e) => (e.kind === 'message' && e.choice ? [e.choice] : []));
const final = (log: LogEvent[]) => log.flatMap((e) => (e.kind === 'validated' ? [e] : []))[0]!;
const plain = (log: LogEvent[]) => log.map((e) => (e.kind === 'message' ? { ...e, choice: undefined } : e));
const OFFER: Schedule = [A, A, B, null, C, C];
afterEach(() => void vi.unstubAllGlobals());

describe('legal moves', () => {
  it('Atlas really chooses between more for itself and a fairer start', () => {
    const moves = legalMoves(after(), null, rule('atlas', null));
    expect(moves).toEqual([
      { type: 'PROPOSE', from: A, schedule: OFFER, reason: 'BEST_FOR_ME' },
      { type: 'PROPOSE', from: A, schedule: FINAL, reason: 'FAIRER_FOR_ALL' },
    ]);
  });
  it('Boreal really chooses between countering and giving way', () => {
    expect(legalMoves(after(), OFFER, rule('boreal', OFFER)).map((m) => m.type)).toEqual(['COUNTER', 'CONCEDE']);
  });
  it('adds no padding where one move is best in every way', () => {
    expect(legalMoves(after(), null, rule('boreal', null))).toHaveLength(1);
    expect(legalMoves(after(), null, rule('cobalt', null))).toHaveLength(1);
  });
  it('offers no alternative to accepting, conceding or objecting', () => {
    for (const [id, offer] of [['boreal', FINAL], ['atlas', FINAL], ['cobalt', [A, A, B, B, C, C]]] as [AgentId, Schedule][]) {
      expect(legalMoves(after(), offer, rule(id, offer))).toHaveLength(1);
    }
  });
  it('for every feasible offer: includes the rule’s move, and every alternative is legal, distinct and not beaten by another alternative', () => {
    const RANK = { none: 0, limited: 1, full: 2 };
    for (const intact of [false, true]) {
      const state = after(intact);
      for (const offer of [null, ...enumerate(state).map((c) => c.schedule)]) {
        for (const id of AGENTS) {
          const mine = rule(id, offer, intact);
          const moves = legalMoves(state, offer, mine);
          expect(moves[0]).toBe(mine);
          expect(new Set(moves.map((m) => JSON.stringify(m))).size).toBe(moves.length);
          expect(moves.length).toBeLessThanOrEqual(6);
          const made = moves.flatMap((m) => ('schedule' in m ? [assess(m.schedule, state)] : []));
          for (const c of made) {
            expect(isFeasible(c.schedule, state)).toBe(true);
            expect(rule(id, c.schedule, intact).type).not.toBe('REJECT');
            if (offer) {
              const now = assess(offer, state);
              expect(compareScores(c.score, now.score)).toBeGreaterThan(0);
              expect(RANK[c.levels[id]]).toBeGreaterThan(RANK[now.levels[id]]);
            }
          }
          for (const x of made.slice(1)) for (const y of made.slice(1)) {
            const more = RANK[y.levels[id]] - RANK[x.levels[id]];
            const fairer = compareScores(y.score, x.score);
            expect(more >= 0 && fairer >= 0 && (more > 0 || fairer > 0)).toBe(false);
          }
        }
      }
    }
  });
});

describe('what a choice is between', () => {
  const nature = (id: AgentId, offer: Schedule | null, intact = false) => natureOf(after(intact), id, legalMoves(after(intact), offer, rule(id, offer, intact)));
  it('Atlas opening PS05 is a trade-off', () => expect(nature('atlas', null)).toEqual(['trade-off']));
  it('Boreal answering Atlas is a decision to cooperate or not, never a trade-off', () => expect(nature('boreal', OFFER)).toEqual(['yield']));
  it('Boreal opening the what-if gains nothing either way, so it is not called a trade-off', () => {
    const moves = legalMoves(after(true), null, rule('boreal', null, true));
    expect(moves.map((m) => ('schedule' in m ? assess(m.schedule, after(true)).levels.boreal : null))).toEqual(['full', 'full']);
    expect(nature('boreal', null, true)).toEqual(['fairness']);
  });
  it('for every feasible offer, the name matches what the moves really do', () => {
    const RANK = { none: 0, limited: 1, full: 2 };
    const seen = new Set<string>();
    for (const intact of [false, true]) {
      const state = after(intact);
      for (const offer of [null, ...enumerate(state).map((c) => c.schedule)]) for (const id of AGENTS) {
        const moves = legalMoves(state, offer, rule(id, offer, intact));
        if (moves.length < 2) continue;
        const named = natureOf(state, id, moves);
        const offers = moves.flatMap((m) => ('schedule' in m ? [assess(m.schedule, state)] : []));
        const levels = new Set(offers.map((c) => RANK[c.levels[id]]));
        expect(named.length).toBeGreaterThan(0);
        expect(named.includes('yield')).toBe(moves.some((m) => m.type === 'CONCEDE'));
        if (named.includes('trade-off')) expect(levels.size).toBeGreaterThan(1);
        if (levels.size === 1) expect(named).not.toContain('trade-off');
        if (offer) for (const c of offers) { // Giving way really gains nothing, and the counteroffer really is better and fairer.
          expect(RANK[c.levels[id]]).toBeGreaterThan(RANK[assess(offer, state).levels[id]]);
          expect(compareScores(c.score, assess(offer, state).score)).toBeGreaterThan(0);
        }
        named.forEach((n) => seen.add(n));
      }
    }
    expect([...seen].sort()).toEqual(['fairness', 'trade-off', 'yield']);
  });
});

describe('picking', () => {
  it('the order of the options does not give away the rule’s move', async () => {
    const places = new Set<number>();
    for (const intact of [false, true]) for (const opener of AGENTS) {
      await negotiate(advise(ports(intact), async (q) => {
        const listed = q.options.map((o) => o.schedule.join());
        expect(listed).toEqual([...listed].sort());
        const mine = rule(q.agent, q.standing, intact);
        const at = 'schedule' in mine ? listed.indexOf(mine.schedule.join()) : -1;
        places.add(at);
        return { by: 'simulated', choice: `m${at + 1}` };
      }), { opener, borealMayPause: intact });
    }
    expect([...places].sort()).toEqual([0, 1]);
  });
  it.each([1, 2])('says truthfully whether the rules would have done the same (option %i)', async (n) => {
    const log = await negotiate(advise(ports(), pick(n)));
    const first = log.find((e) => e.kind === 'message' && e.message.type === 'PROPOSE')!;
    if (first.kind !== 'message' || first.message.type !== 'PROPOSE') throw new Error('no opening');
    const mine = rule('atlas', null);
    const same = 'schedule' in mine && mine.schedule.join() === first.message.schedule.join();
    expect(same).toBe(n === 1);
    expect(choiceText(first.choice!)).toContain(same ? 'would have done the same' : 'would have moved differently');
  });
  it('asks again in a repeated run, even after the last one failed', async () => {
    const ask = vi.fn<Ask>().mockRejectedValueOnce(new AdviceError('busy')).mockImplementation(pick(1));
    const first = await negotiate(advise(ports(), ask));
    const second = await negotiate(advise(ports(), ask));
    expect(choices(first).filter((c) => c.kind !== 'forced').map((c) => c.kind)).toEqual(['fallback', 'not-asked']);
    expect(choices(second).filter((c) => c.kind !== 'forced').every((c) => c.kind === 'picked')).toBe(true);
  });
  it('never lists an alternative that the agent’s own check rejects', async () => {
    const honest = ports();
    const wary = { ...honest, atlas: { request: async (r: Parameters<AgentPort['request']>[0]) => (r.type === 'TURN' && r.standing?.join() === FINAL.join() ? { type: 'REJECT', from: A, reason: 'OUTSIDE_WINDOW' } : honest.atlas.request(r)) } };
    const ask = vi.fn<Ask>(pick(1));
    const reply = await advise(wary, ask).atlas.request({ type: 'TURN', state: after(), standing: null });
    expect(ask).not.toHaveBeenCalled();
    expect(reply).toEqual(rule('atlas', null));
  });
  it('a garbled turn does not inherit the label of an earlier pick', async () => {
    const honest = ports();
    let garbled = false;
    const flaky = { ...honest, atlas: { request: async (r: Parameters<AgentPort['request']>[0]) => (garbled ? 42 : honest.atlas.request(r)) } };
    const atlas = advise(flaky, pick(1)).atlas;
    await atlas.request({ type: 'TURN', state: after(), standing: null });
    expect(atlas.lastChoice!()).toMatchObject({ kind: 'picked' });
    garbled = true;
    await atlas.request({ type: 'TURN', state: after(), standing: FINAL });
    expect(atlas.lastChoice!()).toBeNull();
  });
  it('a pick the coordinator refuses is still counted and labelled', async () => {
    const honest = ports();
    const stubborn = { ...honest, cobalt: { request: async (r: Parameters<AgentPort['request']>[0]) => (r.type === 'TURN' ? { type: 'COUNTER', from: C, schedule: [A, null, B, null, C, C], reason: 'FAIRER_AND_BETTER_FOR_ME' } : honest.cobalt.request(r)) } };
    const ask = vi.fn<Ask>(pick(1));
    const log = await negotiate(advise(stubborn, ask));
    expect(log.some((e) => e.kind === 'rejected' && e.choice?.kind === 'picked')).toBe(true);
    expect(participation(log)).toContain(`a simulation picked ${ask.mock.calls.length} `);
  });

  it.each([1, 2])('uses option %i exactly as it was sent', async (n) => {
    const asked: Question[] = [];
    const log = await negotiate(advise(ports(), async (q) => (asked.push(q), { by: 'simulated', choice: `m${n}` })));
    const first = log.find((e) => e.kind === 'message' && e.message.type === 'PROPOSE');
    expect(first).toMatchObject({ message: { schedule: asked[0]!.options[n - 1]!.schedule }, choice: { kind: 'picked', by: 'simulated', options: 2 } });
  });
  it('whatever is picked, the allocation is the engine’s and passes validation', async () => {
    for (const intact of [false, true]) for (const opener of AGENTS) for (let bits = 0; bits < 16; bits++) {
      let turn = 0;
      const log = await negotiate(advise(ports(intact), async (q) => ({ by: 'simulated', choice: `m${1 + (((bits >> turn++) & 1) % q.options.length)}` })), { opener, borealMayPause: intact });
      expect(final(log).result.schedule).toEqual(intact ? [A, A, B, null, B, C] : FINAL);
      expect(final(log).report.valid).toBe(true);
      expect(log.some((e) => e.kind === 'rejected')).toBe(false);
      expect(choices(log).some((c) => c.kind === 'fallback')).toBe(false);
    }
  });
  it('giving way is stated truthfully, and the engine still corrects the result', async () => {
    const log = await negotiate(advise(ports(), async (q) => ({ by: 'simulated', choice: `m${1 + Math.max(0, q.options.findIndex((o) => (q.standing ? o.move === 'yield' : o.schedule.join() === OFFER.join())))}` })));
    const text = log.map(headline).join(' ');
    expect(text).toContain('Boreal gives way, although it had a fairer counteroffer.');
    expect(text).toContain('so the engine overrules them');
    expect(final(log).result.schedule).toEqual(FINAL);
  });
  it('sends no private facts, needs or hint of the rule’s preference', async () => {
    const asked: Question[] = [];
    await negotiate(advise(ports(), async (q) => (asked.push(q), pick(1)(q, 0))));
    expect(asked.length).toBeGreaterThan(0);
    for (const q of asked) {
      expect(Object.keys(q)).toEqual(['agent', 'standing', 'options']);
      for (const o of q.options) expect(Object.keys(o)).toEqual(['move', 'schedule', 'levels']);
      expect(JSON.stringify(q)).not.toMatch(/NB-|note|worth|checkpoint|consecutive|reason|rule/i);
    }
  });
});

describe('falling back to the rules', () => {
  const failing: [string, Ask, Why][] = [
    ['switched off', async () => { throw new AdviceError('off'); }, 'off'], ['rate limit', async () => { throw new AdviceError('busy'); }, 'busy'],
    ['timeout', async () => { throw new AdviceError('timeout'); }, 'timeout'], ['unexpected crash', async () => { throw new Error('x'); }, 'no-route'],
    ['nothing', async () => undefined, 'invalid'], ['text', async () => 'm1', 'invalid'], ['unknown option', pick(9), 'invalid'], ['option zero', pick(0), 'invalid'],
    ['an index instead of an id', async () => ({ by: 'simulated', choice: 1 }), 'invalid'], ['a made-up message', async () => ({ by: 'simulated', choice: { type: 'ACCEPT' } }), 'invalid'],
    ['an unnamed source', async () => ({ choice: 'm1' }), 'invalid'],
  ];
  it.each(failing)('%s: the run is identical to a rules-only run, and says so', async (_n, ask, why) => {
    const spy = vi.fn(ask);
    for (const opener of AGENTS) for (const intact of [false, true]) {
      const options = { opener, borealMayPause: intact };
      spy.mockClear();
      const log = await negotiate(advise(ports(intact), spy), options);
      expect(plain(log)).toEqual(plain(await negotiate(ports(intact), options)));
      const real = choices(log).filter((c) => c.kind !== 'forced');
      expect(spy).toHaveBeenCalledTimes(Math.min(1, real.length)); // never asked again after failing
      expect(real.some((c) => c.kind === 'picked')).toBe(false);
      if (real[0]) expect(real[0]).toMatchObject({ kind: 'fallback', why });
    }
  });
  it('stops asking once the waiting time for a run is used up', async () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const limits: number[] = [];
    const slow: Ask = async (q, ms) => { limits.push(ms); now += 12000; return { by: 'simulated', choice: `m${q.options.findIndex((o) => o.schedule.join() === OFFER.join()) + 1}` }; };
    const log = await negotiate(advise(ports(), slow));
    vi.restoreAllMocks();
    expect(limits).toEqual([5000]);
    expect(choices(log).filter((c) => c.kind !== 'forced').map((c) => c.kind)).toEqual(['picked', 'not-asked']);
    const text = log.flatMap((e) => (e.kind === 'message' && e.choice ? [choiceText(e.choice)] : [])).join(' ');
    expect(text).toContain('Nemotron was not asked, because the waiting time for this run was used up.');
    expect(text).not.toMatch(/in time|failed|fallback/);
  });
  it('cancelling a run ends it without inventing a reason', async () => {
    const stop = new AbortController();
    const ask: Ask = (_q, _ms, signal) => new Promise((_, no) => { signal!.addEventListener('abort', () => no(new AdviceError('no-route'))); stop.abort(); });
    await expect(negotiate(advise(ports(), ask, stop.signal))).rejects.toThrow();
  });
  it('a crashed worker still fails the run, and garbage is still refused', async () => {
    const dead = { ...ports(), boreal: { request: async () => { throw new Error('The Boreal worker failed to run.'); } } };
    await expect(negotiate(advise(dead, pick(1)))).rejects.toThrow('Boreal worker');
    const honest = ports();
    const garbage = { ...honest, cobalt: { request: async (r: Parameters<AgentPort['request']>[0]) => (r.type === 'TURN' ? 42 : honest.cobalt.request(r)) } };
    const log = await negotiate(advise(garbage, pick(1)));
    expect(log.some((e) => e.kind === 'rejected' && e.from === 'cobalt')).toBe(true);
    expect(final(log).result.schedule).toEqual(FINAL);
  });
});

describe('the browser side of the request', () => {
  const question: Question = { agent: B, standing: OFFER, options: [] };
  const serve = (r: Response | Error) => vi.stubGlobal('fetch', vi.fn(async () => { if (r instanceof Error) throw r; return r; }));
  it.each<[string, Response | Error, Why]>([
    ['off', Response.json({ error: 'off' }, { status: 503 }), 'off'], ['timeout', Response.json({ error: 'timeout' }, { status: 504 }), 'timeout'],
    ['the site’s own rate limit', new Response('<html>', { status: 429 }), 'site-limit'], ['NVIDIA’s rate limit', Response.json({ error: 'busy' }, { status: 503 }), 'busy'],
    ['an HTTP error from NVIDIA', Response.json({ error: 'http-error' }, { status: 502 }), 'http-error'], ['NVIDIA out of reach', Response.json({ error: 'unavailable' }, { status: 502 }), 'unavailable'],
    ['a request this site refused', Response.json({ error: 'bad-request' }, { status: 403 }), 'bad-request'], ['a missing route', new Response('', { status: 404 }), 'no-route'],
    ['an unknown error', Response.json({ error: 'surprise' }, { status: 500 }), 'no-route'], ['no connection', new TypeError('x'), 'no-route'],
  ])('%s', async (_n, reply, why) => {
    serve(reply);
    await expect(askServer(question, 1000)).rejects.toMatchObject({ why });
  });
  it('gives up after its own time limit', async () => {
    vi.stubGlobal('fetch', vi.fn((_u: string, i: RequestInit) => new Promise((_, no) => i.signal!.addEventListener('abort', () => no(i.signal!.reason)))));
    await expect(askServer(question, 20)).rejects.toMatchObject({ why: 'timeout' });
  });
  it('a reply cut off halfway counts as late, not as a wrong answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_u: string, i: RequestInit) => new Response(new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('{"by":'));
        i.signal!.addEventListener('abort', () => c.error(i.signal!.reason));
      },
    }))));
    await expect(askServer(question, 20)).rejects.toMatchObject({ why: 'timeout' });
  });
  it('a complete reply that is not JSON is an invalid answer, not a late one', async () => {
    serve(new Response('<html>'));
    expect(await askServer(question, 1000)).toBeNull();
  });
  it('works end to end with the real route and a simulated NVIDIA', async () => {
    const nvidia = vi.fn<typeof fetch>(async () => Response.json({ model: 'nvidia/nemotron-3.5-decision-8b', answers: { move: { type: 'choice', choice: 'm1' } } }));
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      expect(url).toBe('/api/agent-move');
      const request = new Request(`https://site.test${url}`, { ...init, headers: { ...init.headers, 'sec-fetch-site': 'same-origin' } });
      return decideMove(request, { NEMOTRON_ENABLED: 'true', NVIDIA_API_KEY: 'placeholder-for-tests' }, nvidia, 'simulated');
    });
    const log = await negotiate(advise(ports()));
    expect(nvidia).toHaveBeenCalled();
    expect(choices(log).filter((c) => c.kind === 'picked').length).toBe(nvidia.mock.calls.length);
    expect(final(log).result.schedule).toEqual(FINAL);
  });
});

describe('who gets named', () => {
  const nature: Nature[] = ['yield'];
  it('only a reply marked as Nemotron is credited to Nemotron', () => {
    expect(choiceText({ kind: 'picked', by: 'nemotron', options: 2, nature, sameAsRules: true })).toMatch(/^Nemotron picked this from 2 moves/);
    expect(choiceText({ kind: 'picked', by: 'simulated', options: 2, nature, sameAsRules: false })).toMatch(/^Simulated pick, not Nemotron/);
  });
  it('every way of not picking has its own truthful wording', () => {
    const said = (why: Why) => choiceText({ kind: 'fallback', why, options: 2, nature });
    const all: Record<Why, RegExp> = {
      off: /not switched on here, so nothing was sent to NVIDIA/, 'bad-request': /site refused the request, so nothing was sent to NVIDIA/, 'site-limit': /site’s request limit was reached, so nothing was sent to NVIDIA/,
      'no-route': /site’s Nemotron service is not available/, busy: /NVIDIA’s request limit was reached/, 'http-error': /NVIDIA returned an error/,
      unavailable: /NVIDIA could not be reached/, timeout: /No complete reply arrived in time/, invalid: /The reply was not one of the options/,
    };
    const whys = Object.keys(all) as Why[];
    for (const why of whys) for (const other of whys) expect(all[other].test(said(why))).toBe(why === other);
    const unsent = (because: 'failed' | 'budget') => choiceText({ kind: 'not-asked', because, options: 2, nature });
    expect(unsent('budget')).toMatch(/was not asked, because the waiting time for this run was used up/);
    expect(unsent('failed')).toMatch(/was not asked, because an earlier request in this run failed/);
    for (const text of [...whys.map(said), unsent('budget'), unsent('failed'), choiceText({ kind: 'forced' })]) {
      expect(text).toMatch(/^Rule-based/);
      expect(text).not.toMatch(/Nemotron picked/);
    }
  });
  it('names the kind of choice, and calls only one of them a trade-off', () => {
    const said = (n: Nature) => choiceText({ kind: 'picked', by: 'simulated', options: 2, nature: [n], sameAsRules: true });
    expect(said('trade-off')).toContain('a trade-off between its own result and fairness');
    expect(said('fairness')).toContain('the same result for itself either way, but one is fairer');
    expect(said('yield')).toContain('cooperate by giving way for no gain');
    expect(said('fairness') + said('yield')).not.toContain('trade-off');
  });
  it('the tally separates Nemotron, simulation and rules', async () => {
    const real = await negotiate(advise(ports(), async () => ({ by: 'nemotron', choice: 'm1' })));
    expect(participation(real)).toMatch(/Nemotron picked [12] and the rules picked 0/);
    const fake = await negotiate(advise(ports(), pick(1)));
    expect(participation(fake)).toMatch(/Nemotron picked 0, a simulation picked [12] and the rules picked 0/);
    const failed = await negotiate(advise(ports(), async () => { throw new AdviceError('off'); }));
    expect(participation(failed)).toBe('Real choices so far: 2. Nemotron picked 0 and the rules picked 2.');
  });
  it('a rules-only run carries no mention of choices', async () => {
    expect(choices(await negotiate(ports()))).toEqual([]);
  });
});
