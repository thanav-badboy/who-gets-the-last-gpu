import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { createAtlas } from '../src/agents/atlas';
import { createBoreal } from '../src/agents/boreal';
import { createCobalt } from '../src/agents/cobalt';
import { respond } from '../src/agents/negotiator';
import { deriveBaseline, negotiate } from '../src/coordinator/coordinator';
import type { AgentPort, LogEvent } from '../src/coordinator/coordinator';
import { WhatIf } from '../src/ui/Extras';
import { Sheet } from '../src/ui/Sheet';
import { Fairness, Transcript } from '../src/ui/Talks';
import { compareCheckpoints } from '../src/ui/comparison';
import { headline } from '../src/ui/text';
import { validate } from '../src/validator/validator';
import { INITIAL, atEnd, playback } from '../src/ui/playback';
import type { Playback } from '../src/ui/playback';
import { failedView, viewOf } from '../src/ui/view';

const base = deriveBaseline().result;
const ports = (intact = false): Record<'atlas' | 'boreal' | 'cobalt', AgentPort> => {
  const m = { atlas: createAtlas(), boreal: createBoreal(intact), cobalt: createCobalt() };
  return { atlas: { request: async (r) => respond(m.atlas, r) }, boreal: { request: async (r) => respond(m.boreal, r) }, cobalt: { request: async (r) => respond(m.cobalt, r) } };
};
let official: LogEvent[];
let rejected: LogEvent[];
beforeAll(async () => {
  official = await negotiate(ports());
  rejected = await negotiate(ports(true), { borealMayPause: false }); // Boreal wrongly claims it can pause
});
const ready = (): Playback => playback(INITIAL, { type: 'loaded', id: 0, log: official, ms: 5 });
const html = (log: LogEvent[]) => {
  const view = viewOf(log, base);
  return {
    view,
    sheet: renderToStaticMarkup(createElement(Sheet, { view })),
    fair: renderToStaticMarkup(createElement(Fairness, { offer: view.offer?.score ?? null, decision: view.decision, official: true, stage: view.stage })),
  };
};

describe('playback', () => {
  it('a new run clears the old result, error and position', () => {
    let s = ready();
    while (!atEnd(s)) s = playback(s, { type: 'step' });
    s = playback(s, { type: 'start', opener: 'boreal', play: false });
    expect(s).toMatchObject({ id: 1, opener: 'boreal', phase: 'working', log: [], cursor: 0, error: null });
  });
  it('failure stops playback and leaves no result', () => {
    let s = playback(ready(), { type: 'start', intact: true, play: true });
    s = playback(s, { type: 'failed', id: s.id, message: 'The Atlas worker failed to run.' });
    expect(s).toMatchObject({ phase: 'failed', playing: false, log: [], cursor: 0 });
    for (const type of ['tick', 'step', 'play', 'back'] as const) expect(playback(s, { type })).toBe(s);
  });
  it('ignores late results and errors from an earlier run', () => {
    const s = playback(ready(), { type: 'start', play: false });
    expect(playback(s, { type: 'loaded', id: 0, log: official, ms: 1 })).toBe(s);
    expect(playback(s, { type: 'failed', id: 0, message: 'old' })).toBe(s);
  });
  it('a retry after failure can succeed', () => {
    let s = playback(INITIAL, { type: 'failed', id: 0, message: 'x' });
    s = playback(s, { type: 'start', play: false });
    s = playback(s, { type: 'loaded', id: 1, log: official, ms: 1 });
    expect(s).toMatchObject({ phase: 'ready', error: null, cursor: 0 });
  });
  it('plays to the end, then stops', () => {
    let s = playback(ready(), { type: 'play' });
    for (let i = 0; i < 50; i++) s = playback(s, { type: 'tick' });
    expect(atEnd(s)).toBe(true);
    expect(s.playing).toBe(false);
  });
});

describe('what the page shows', () => {
  it('moves through the stages in order, and never says settled before validation', () => {
    const stages = official.map((_, i) => viewOf(official.slice(0, i + 1), base).stage);
    expect([...new Set(stages)]).toEqual(['planned', 'open', 'offered', 'unchecked', 'settled']);
    official.slice(0, -1).forEach((_, i) => {
      const { sheet, view } = html(official.slice(0, i + 1));
      expect(sheet).not.toContain('Settled');
      expect(view.decision).toBeNull();
    });
  });
  it('shows the official result only as Atlas limited, Boreal and Cobalt full', () => {
    const { sheet, fair } = html(official);
    expect(sheet).toContain('Settled and validated');
    expect([...sheet.matchAll(/class="level \w*">(\w+)/g)].map((m) => m[1])).toEqual(['Limited', 'Full', 'Full']);
    expect(fair).toContain('Boreal 2 + Cobalt 0 = 2, against Atlas 1 + Cobalt 0 = 1');
    expect(fair).toContain('Decides it');
  });
  it('shows a rejected result as rejected, with no levels and no explanation of fairness', () => {
    const { sheet, fair, view } = html(rejected);
    expect(view.stage).toBe('rejected');
    expect(view.failures.length).toBeGreaterThan(0);
    expect(sheet).toContain('Rejected by the validator');
    expect(sheet).not.toMatch(/Settled|>Full<|>Limited</);
    expect(fair).not.toContain('Decides it');
    expect(fair).toContain('no fair split is shown');
  });
  it('shows a failed run with no allocation at all', () => {
    const sheet = renderToStaticMarkup(createElement(Sheet, { view: failedView(base) }));
    expect(sheet).toContain('there is no result');
    expect(sheet).not.toContain('Settled');
    expect(sheet).toContain('slot 2 open');
  });
  it('announces the corruption, with the rule before and after', () => {
    const at = official.findIndex((e) => e.kind === 'boreal-rule');
    expect(html(official.slice(0, at)).sheet).not.toContain('<s>');
    expect(html(official.slice(0, at + 1)).sheet).toContain('<s>1 slot limited, any 2 full</s>');
    const talk = renderToStaticMarkup(createElement(Transcript, { log: official, ms: 1, failed: false }));
    expect(talk).toContain('checkpoint is corrupted before slot 2');
    expect(talk).toContain('Atlas and Cobalt only see');
  });
});

describe('what-if comparison', () => {
  const show = (validated: boolean) => renderToStaticMarkup(createElement(WhatIf, { validated, onRun: () => undefined }));
  it('reveals nothing until a run has been validated', () => {
    expect(show(false)).not.toMatch(/Score|Limited|Full|Checkpoint corrupted/);
    expect(show(true)).toMatch(/Validated\. Score \(3, 2, 2\).*Validated\. Score \(3, 2, 3\)/s);
  });
  it('validates both scenarios under their own rules', () => {
    const seen: boolean[] = [];
    const cases = compareCheckpoints((s, c) => (seen.push(c.borealMayPause), validate(s, c)));
    expect(seen).toEqual([false, true]);
    expect(cases?.map((c) => c.decision.winner.schedule.map((o) => o?.[0] ?? '.').join(''))).toEqual(['abb.cc', 'aab.bc']);
  });
  it.each([false, true])('shows neither if the validator rejects one (may pause: %s)', (bad) => {
    expect(compareCheckpoints((s, c) => ({ ...validate(s, c), valid: c.borealMayPause !== bad }))).toBeNull();
  });
});

describe('wording about agreement', () => {
  it('claims agreement only when there was one', async () => {
    const agreed = official.find((e) => e.kind === 'settled')!;
    expect(headline(agreed)).toContain('All three agents agree or concede');
    const log = await negotiate({ ...ports(), cobalt: { request: async (r) => (r.type === 'TURN' ? 42 : ports().cobalt.request(r)) } });
    const text = log.map(headline).join(' ');
    expect(text).toContain('did not all agree, so the engine decides');
    expect(text).not.toContain('All three agents agree');
  });
});
