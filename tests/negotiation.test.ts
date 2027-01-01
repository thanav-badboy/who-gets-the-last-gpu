import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createAtlas } from '../src/agents/atlas';
import { createBoreal } from '../src/agents/boreal';
import { createCobalt } from '../src/agents/cobalt';
import { respond } from '../src/agents/negotiator';
import { negotiate } from '../src/coordinator/coordinator';
import type { AgentPort, LogEvent } from '../src/coordinator/coordinator';
import { AGENTS } from '../src/domain/types';
import type { AgentId } from '../src/domain/types';
import { compareScores } from '../src/engine/engine';
import { gate } from '../src/protocol/messages';
import { A, B, C, FINAL } from './helpers';

function ports(intact = false) {
  const wire: string[] = [];
  const open = (mind: ReturnType<typeof createAtlas>): AgentPort => ({
    async request(r) {
      const reply = gate(respond(mind, structuredClone(r)));
      wire.push(JSON.stringify(r), JSON.stringify(reply));
      return structuredClone(reply);
    },
  });
  return { wire, all: { atlas: open(createAtlas()), boreal: open(createBoreal(intact)), cobalt: open(createCobalt()) } };
}
const speech = (log: LogEvent[]) => log.flatMap((e) => (e.kind === 'message' && e.message.type !== 'DISCLOSE' ? [`${e.message.from} ${e.message.type}`] : []));
const end = (log: LogEvent[]) => {
  const settled = log.find((e) => e.kind === 'settled');
  const validated = log.find((e) => e.kind === 'validated');
  if (settled?.kind !== 'settled' || validated?.kind !== 'validated') throw new Error('did not finish');
  return { ...settled, report: validated.report };
};

describe('negotiation', () => {
  it('Atlas opens, Boreal counters, Atlas concedes', async () => {
    const log = await negotiate(ports().all);
    expect(speech(log)).toEqual(['atlas PROPOSE', 'boreal COUNTER', 'cobalt ACCEPT', 'atlas CONCEDE']);
    expect(end(log).result.schedule).toEqual(FINAL);
    expect(end(log).result.levels.atlas).toBe('limited');
    expect(end(log).report.valid).toBe(true);
  });
  it.each(AGENTS)('reaches the same outcome when %s speaks first', async (opener) => {
    const log = await negotiate(ports().all, { opener });
    expect(speech(log)[0]).toBe(`${opener} PROPOSE`);
    expect(end(log).result.schedule).toEqual(FINAL);
    expect(log.some((e) => e.kind === 'challenge')).toBe(false);
  });
  it.each(AGENTS)('what-if: intact checkpoint, %s first', async (opener) => {
    const log = await negotiate(ports(true).all, { opener, borealMayPause: true });
    expect(end(log).result.schedule).toEqual([A, A, B, null, B, C]);
    expect(end(log).report.valid).toBe(true);
  });
  it('every new offer is strictly fairer than the last', async () => {
    const offers = (await negotiate(ports().all)).flatMap((e) => (e.kind === 'message' && e.offer ? [e.offer.score] : []));
    expect(offers.length).toBe(2);
    offers.slice(1).forEach((s, i) => expect(compareScores(s, offers[i]!)).toBeGreaterThan(0));
  });
});

describe('uncooperative agents', () => {
  const override = (id: AgentId, turn: (standing: unknown) => unknown) => {
    const p = ports().all;
    const honest = p[id];
    return { ...p, [id]: { request: async (r) => (r.type === 'TURN' ? turn(r.standing) : honest.request(r)) } as AgentPort };
  };
  it('the engine reopens talks when agents settle below the optimum', async () => {
    const p = override('boreal', () => ({ type: 'ACCEPT', from: 'boreal', reason: 'MY_BEST_RESULT' }));
    const log = await negotiate(p);
    expect(log.some((e) => e.kind === 'challenge')).toBe(true);
    expect(end(log).result.schedule).toEqual(FINAL);
  });
  it.each([
    ['books slot 4', { type: 'PROPOSE', from: 'atlas', schedule: [A, A, B, B, C, C], reason: 'BEST_FOR_ME' }],
    ['impersonates Boreal', { type: 'CONCEDE', from: 'boreal', reason: 'NO_FAIRER_ALTERNATIVE' }],
    ['attaches notes', { type: 'CONCEDE', from: 'atlas', reason: 'NO_FAIRER_ALTERNATIVE', notes: 'secret' }],
    ['accepts nothing', { type: 'ACCEPT', from: 'atlas', reason: 'MY_BEST_RESULT' }],
  ])('rejects an agent that %s and still finishes correctly', async (_n, bad) => {
    const log = await negotiate(override('atlas', () => bad));
    expect(log.some((e) => e.kind === 'rejected' && e.from === 'atlas')).toBe(true);
    expect(JSON.stringify(log)).not.toContain('secret');
    expect(end(log).result.schedule).toEqual(FINAL);
  });
  it('the validator catches a false disclosure by Boreal', async () => {
    const log = await negotiate(ports(true).all, { borealMayPause: false });
    expect(end(log).report.valid).toBe(false);
  });
});

describe('privacy', () => {
  it('a blocked field name is not repeated in the log', async () => {
    const all = ports().all;
    const honest = all.atlas;
    all.atlas = { request: async (r) => (r.type === 'TURN' ? { type: 'CONCEDE', from: 'atlas', reason: 'NO_FAIRER_ALTERNATIVE', leakedText: 1 } : honest.request(r)) };
    const log = await negotiate(all);
    expect(log.some((e) => e.kind === 'rejected')).toBe(true);
    expect(JSON.stringify(log)).not.toContain('leakedText');
  });
  it('no private marker, value or cause crosses the boundary', async () => {
    for (const id of AGENTS) expect(readFileSync(`src/agents/${id}.ts`, 'utf8')).toContain(`NB-${id.toUpperCase()}-`);
    for (const intact of [false, true]) {
      const { wire, all } = ports(intact);
      const log = await negotiate(all, { borealMayPause: intact });
      const traffic = wire.join() + JSON.stringify(log);
      expect(traffic).not.toMatch(/NB-(ATLAS|BOREAL|COBALT)|notebook|notes|worth|checkpoint|9e1b/i);
    }
  });
  it('agent modules do not import each other', () => {
    for (const id of AGENTS) {
      const src = readFileSync(`src/agents/${id}.ts`, 'utf8');
      expect([...src.matchAll(/from '(.*)'/g)].map((m) => m[1])).toEqual(['./negotiator']);
    }
  });
  it.each([
    ['extra top-level field', { type: 'ACCEPT', from: 'atlas', reason: 'MY_BEST_RESULT', x: 1 }],
    ['free text in reason', { type: 'ACCEPT', from: 'atlas', reason: 'because my notes say so' }],
    ['free text in schedule', { type: 'PROPOSE', from: 'atlas', schedule: ['hello', null, null, null, null, null], reason: 'BEST_FOR_ME' }],
    ['unknown type', { type: 'CHAT', from: 'atlas', text: 'hi' }],
    ['text in a number', { type: 'DISCLOSE', from: 'atlas', needs: { windowStart: '1', windowEnd: 3, slotsForLimited: 1, slotsForFull: 2, fullNeedsConsecutive: true } }],
    ['extra nested field', { type: 'DISCLOSE', from: 'atlas', needs: { windowStart: 1, windowEnd: 3, slotsForLimited: 1, slotsForFull: 2, fullNeedsConsecutive: true, why: 'disk' } }],
    ['null', null],
  ])('the gate blocks %s', (_n, raw) => expect(() => gate(raw)).toThrow());
});
