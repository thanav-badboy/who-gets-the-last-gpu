import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Choice } from '../src/agents/advisor';
import { createAtlas } from '../src/agents/atlas';
import { createBoreal } from '../src/agents/boreal';
import { createCobalt } from '../src/agents/cobalt';
import { respond } from '../src/agents/negotiator';
import type { Mind } from '../src/agents/negotiator';
import { spawnAgents } from '../src/agents/spawn';
import { negotiate } from '../src/coordinator/coordinator';
import type { LogEvent } from '../src/coordinator/coordinator';
import type { AgentRequest } from '../src/protocol/messages';
import { App } from '../src/ui/App';
import { Privacy } from '../src/ui/Extras';
import { Transcript } from '../src/ui/Talks';
import { INITIAL, playback } from '../src/ui/playback';
import { waitingText } from '../src/ui/text';

// Real agents behind stand-in workers. Every reply is simulated and nothing reaches the network.
const fake = vi.hoisted(() => ({ make: {} as Record<string, (name: string) => unknown> }));
const worker = vi.hoisted(() => (id: string) => ({
  default: class extends EventTarget {
    mind: unknown;
    constructor(options: { name: string }) { super(); this.mind = fake.make[id]!(options.name); }
    postMessage(m: { id: number; request: unknown }) {
      queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: { id: m.id, ok: true, message: (fake.make.reply as unknown as (a: unknown, b: unknown) => unknown)(this.mind, m.request) } })));
    }
    terminate() {}
  },
}));
vi.mock('../src/agents/atlas.worker?worker', () => worker('atlas'));
vi.mock('../src/agents/boreal.worker?worker', () => worker('boreal'));
vi.mock('../src/agents/cobalt.worker?worker', () => worker('cobalt'));
Object.assign(fake.make, {
  atlas: () => createAtlas(), boreal: (name: string) => createBoreal(name === 'checkpoint-intact'), cobalt: () => createCobalt(),
  reply: (mind: Mind, request: AgentRequest) => respond(mind, request),
});
afterEach(() => void vi.unstubAllGlobals());

const talk = (log: LogEvent[], advised: boolean) => renderToStaticMarkup(createElement(Transcript, { log, ms: 5, failed: false, advised }));

describe('starting and stopping runs', () => {
  it('rules mode never contacts the server', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await negotiate(spawnAgents(false, false).ports);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('leaving a run cancels the browser’s own request and sends no more', async () => {
    const { ports, stop } = spawnAgents(false, true);
    let signal: AbortSignal | undefined;
    const fetch = vi.fn((_u: string, init: RequestInit) => new Promise((_, no) => {
      signal = init.signal!;
      signal.addEventListener('abort', () => no(signal!.reason));
      queueMicrotask(stop);
    }));
    vi.stubGlobal('fetch', fetch);
    await expect(negotiate(ports)).rejects.toThrow();
    expect(signal!.aborted).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('is off at first, stays on when a run is repeated, and turns off again', () => {
    expect(INITIAL.advised).toBe(false);
    const on = playback(INITIAL, { type: 'start', advised: true, play: false });
    expect(playback(on, { type: 'start', play: true }).advised).toBe(true);
    expect(playback(on, { type: 'start', opener: 'boreal', play: false }).advised).toBe(true);
    expect(playback(on, { type: 'start', advised: false, play: false }).advised).toBe(false);
  });
});

describe('what the page says', () => {
  it('starts in rules mode and says so', () => {
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain('no AI model in use');
    expect(html).toContain('Three rule-based agents');
  });
  it('does not claim that Nemotron is being asked before it is', () => {
    expect(waitingText(true)).toBe('The agents are negotiating. Nemotron is asked only if a real choice comes up.');
    expect(waitingText(false)).not.toContain('Nemotron');
  });
  it('does not call the agents simply rule-based in Nemotron mode', async () => {
    const log = await negotiate(spawnAgents(false, false).ports);
    expect(talk(log, true)).not.toContain('Three rule-based agents');
    expect(talk(log, true)).toContain('Nemotron may pick among them');
    expect(talk(log, false)).toContain('Three rule-based agents');
    expect(talk(log, false)).not.toMatch(/Nemotron|Real choices/);
  });
  it('shows the label and the tally for each kind of choice, including on a refused move', async () => {
    const log = await negotiate(spawnAgents(false, false).ports);
    const at = log.findIndex((e) => e.kind === 'message' && e.message.type === 'PROPOSE');
    const show = (choice: Choice) => talk(log.map((e, i) => (i === at && e.kind === 'message' ? { ...e, choice } : e)), true);
    const base = { options: 2, nature: ['trade-off' as const] };
    expect(show({ kind: 'picked', by: 'nemotron', sameAsRules: true, ...base })).toMatch(/Nemotron picked 1 and the rules picked 0.*Nemotron picked this from 2 moves/s);
    expect(show({ kind: 'picked', by: 'simulated', sameAsRules: true, ...base })).toMatch(/Nemotron picked 0, a simulation picked 1.*Simulated pick, not Nemotron/s);
    expect(show({ kind: 'fallback', why: 'http-error', ...base })).toMatch(/Nemotron picked 0 and the rules picked 1.*NVIDIA returned an error/s);
    expect(show({ kind: 'not-asked', because: 'budget', ...base })).toMatch(/Nemotron picked 0 and the rules picked 1.*Nemotron was not asked/s);
    expect(show({ kind: 'forced' })).toMatch(/No real choices so far.*There was no real choice/s);
    const refused: LogEvent = { kind: 'rejected', from: 'atlas', why: 'x', choice: { kind: 'picked', by: 'nemotron', sameAsRules: true, ...base } };
    expect(talk([refused], true)).toMatch(/Nemotron picked 1 .*Nemotron picked this/s);
  });
  it('discloses everything that is sent to NVIDIA', () => {
    const readme = readFileSync('README.md', 'utf8');
    for (const text of [renderToStaticMarkup(createElement(Privacy)).replaceAll('’', "'"), readme]) {
      for (const part of ['who is speaking', 'the offer on the table', 'the possible moves and their results', 'the fairness rule', "each group's past shortfalls", 'can hint at whether Boreal needs consecutive slots']) {
        expect(text.toLowerCase()).toContain(part.toLowerCase());
      }
    }
  });
  it('the security policy lets the page reach only its own site', () => {
    expect(readFileSync('vercel.json', 'utf8')).toMatch(/default-src 'none';.*connect-src 'self';/);
  });
});
