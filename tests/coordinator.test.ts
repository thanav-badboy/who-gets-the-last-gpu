import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAtlas } from '../src/agents/atlas';
import { createBoreal } from '../src/agents/boreal';
import { createCobalt } from '../src/agents/cobalt';
import { respond } from '../src/agents/negotiator';
import { MAX_TURNS, negotiate } from '../src/coordinator/coordinator';
import type { AgentPort, LogEvent } from '../src/coordinator/coordinator';
import { AGENTS } from '../src/domain/types';
import type { AgentId, PublicState } from '../src/domain/types';
import type { AgentRequest } from '../src/protocol/messages';
import { A, B, C, FINAL } from './helpers';

const trace = vi.hoisted(() => [] as string[]);
vi.mock('../src/engine/engine', async (original) => {
  const real = await original<typeof import('../src/engine/engine')>();
  return {
    ...real,
    decide: (s: PublicState) => {
      trace.push(s.offline.length ? 'engine search' : 'baseline search');
      return real.decide(s);
    },
  };
});
beforeEach(() => void (trace.length = 0));

const honest = (intact = false): Record<AgentId, AgentPort> => {
  const minds = { atlas: createAtlas(), boreal: createBoreal(intact), cobalt: createCobalt() };
  const port = (id: AgentId): AgentPort => ({
    async request(r) {
      trace.push(`${id} ${r.type}`);
      return respond(minds[id], structuredClone(r));
    },
  });
  return { atlas: port('atlas'), boreal: port('boreal'), cobalt: port('cobalt') };
};
/** Replaces only an agent's turns, keeping its honest disclosure. */
const onTurn = (ports: Record<AgentId, AgentPort>, id: AgentId, turn: (r: AgentRequest) => unknown) => {
  const before = ports[id];
  return { ...ports, [id]: { request: async (r: AgentRequest) => (r.type === 'TURN' ? turn(r) : before.request(r)) } };
};
const pick = <K extends LogEvent['kind']>(log: LogEvent[], kind: K) => log.filter((e): e is Extract<LogEvent, { kind: K }> => e.kind === kind);

describe('order of events', () => {
  it('slot 4 fails, then Boreal changes, then agents speak', async () => {
    const log = await negotiate(honest());
    expect(log.slice(0, 5).map((e) => e.kind)).toEqual(['baseline', 'slot-used', 'slot-offline', 'boreal-rule', 'message']);
    expect(pick(log, 'boreal-rule')[0]!.mayPause).toBe(false);
  });
  it('the engine searches for the answer only after the agents finish talking', async () => {
    const log = await negotiate(honest());
    expect(trace).toEqual([
      'baseline search', 'atlas ANNOUNCE', 'boreal ANNOUNCE', 'cobalt ANNOUNCE',
      'atlas TURN', 'boreal TURN', 'cobalt TURN', 'atlas TURN', 'engine search',
    ]);
    expect(pick(log, 'settled')[0]!.by).toBe('agents');
    expect(log.at(-1)!.kind).toBe('validated');
  });
  it.each(AGENTS)('agents reach both optima without the engine, %s first', async (opener) => {
    for (const intact of [false, true]) {
      const log = await negotiate(honest(intact), { opener, borealMayPause: intact });
      expect(pick(log, 'settled')[0]!.by).toBe('agents');
      expect(pick(log, 'validated')[0]!.report.valid).toBe(true);
    }
  });
});

describe('objections', () => {
  it('an infeasible offer reaches the agents, and one of them strikes it out', async () => {
    const log = await negotiate(onTurn(honest(), 'atlas', () => ({ type: 'PROPOSE', from: A, schedule: [A, A, B, B, C, C], reason: 'BEST_FOR_ME' })));
    const objection = pick(log, 'message').find((e) => e.message.type === 'REJECT');
    expect(objection?.message).toEqual({ type: 'REJECT', from: B, reason: 'SLOT_OFFLINE' });
    expect(pick(log, 'rejected').map((e) => e.why)).toContain('That offer was already struck out.');
    expect(pick(log, 'settled')[0]!.result.schedule).toEqual(FINAL);
  });
  it('a false objection cannot veto a feasible offer', async () => {
    const log = await negotiate(onTurn(honest(), 'atlas', (r) => r.type === 'TURN' && !r.standing ? { type: 'CONCEDE', from: A, reason: 'NO_FAIRER_ALTERNATIVE' } : { type: 'REJECT', from: A, reason: 'SLOT_OFFLINE' }));
    expect(pick(log, 'rejected').some((e) => e.from === 'atlas' && e.why.includes('does not hold'))).toBe(true);
    expect(pick(log, 'validated')[0]!.report.valid).toBe(true);
  });
  it('a counteroffer that is not fairer is refused', async () => {
    const log = await negotiate(onTurn(honest(), 'cobalt', () => ({ type: 'COUNTER', from: C, schedule: [A, null, B, null, C, C], reason: 'FAIRER_AND_BETTER_FOR_ME' })));
    expect(pick(log, 'rejected').some((e) => e.from === 'cobalt' && e.why.includes('not fairer'))).toBe(true);
    expect(pick(log, 'settled')[0]!.result.schedule).toEqual(FINAL);
  });
  it('if all three collude on an infeasible offer, the engine overrules them', async () => {
    let p = honest();
    for (const id of AGENTS) p = onTurn(p, id, (r) => r.type === 'TURN' && r.standing ? { type: 'ACCEPT', from: id, reason: 'MY_BEST_RESULT' } : { type: 'PROPOSE', from: id, schedule: [A, A, B, B, C, C], reason: 'BEST_FOR_ME' });
    const log = await negotiate(p);
    expect(pick(log, 'settled')[0]).toMatchObject({ by: 'engine', result: { schedule: FINAL } });
  });
});

describe('who gets credit', () => {
  const garbage = () => 42;
  const settledBy = (log: LogEvent[]) => pick(log, 'settled')[0]!.by;
  it('malformed messages are not agreement, even when the offer on the table is the best one', async () => {
    const log = await negotiate(onTurn(onTurn(honest(), 'atlas', garbage), 'cobalt', garbage));
    expect(pick(log, 'message').some((e) => e.offer?.schedule.join() === FINAL.join())).toBe(true);
    expect(settledBy(log)).toBe('engine');
    expect(pick(log, 'challenge')[0]!.because).toBe('no-agreement');
    expect(pick(log, 'settled')[0]!.result.schedule).toEqual(FINAL);
  });
  it.each(AGENTS)('one silent partner is enough to withhold credit: %s', async (id) => {
    for (const opener of AGENTS) {
      const log = await negotiate(onTurn(honest(), id, garbage), { opener });
      expect(settledBy(log)).toBe('engine');
      expect(pick(log, 'validated')[0]!.report.valid).toBe(true);
    }
  });
  it.each([
    ['a false objection', { type: 'REJECT', from: C, reason: 'SLOT_OFFLINE' }],
    ['an offer that is not fairer', { type: 'COUNTER', from: C, schedule: FINAL, reason: 'FAIRER_AND_BETTER_FOR_ME' }],
    ['an out-of-turn disclosure', { type: 'DISCLOSE', from: C, needs: { windowStart: 4, windowEnd: 6, slotsForLimited: 1, slotsForFull: 2, fullNeedsConsecutive: true } }],
    ['a message in another agent’s name', { type: 'ACCEPT', from: A, reason: 'MY_BEST_RESULT' }],
  ])('%s is a refusal, not agreement', async (_n, message) => {
    const log = await negotiate(onTurn(honest(), 'cobalt', () => message));
    expect(pick(log, 'rejected').some((e) => e.from === 'cobalt')).toBe(true);
    expect(settledBy(log)).toBe('engine');
  });
  it('agreement on a less fair schedule is real agreement, and is overruled', async () => {
    const log = await negotiate(onTurn(honest(), 'boreal', () => ({ type: 'ACCEPT', from: B, reason: 'MY_BEST_RESULT' })));
    expect(pick(log, 'challenge')[0]!.because).toBe('less-fair');
    expect(pick(log, 'settled')[0]).toMatchObject({ by: 'engine', result: { schedule: FINAL } });
  });
  it('agreement given to a struck-out offer does not carry over', async () => {
    // Cobalt opens with the best schedule. Atlas tables an impossible one, Boreal strikes it out, then Cobalt goes silent.
    let cobaltTurns = 0;
    const honestCobalt = honest().cobalt;
    let atlasTurns = 0;
    const honestAtlas = honest().atlas;
    const p = { ...honest(),
      cobalt: { request: async (r: AgentRequest) => (r.type === 'TURN' && cobaltTurns++ > 0 ? 42 : honestCobalt.request(r)) },
      atlas: { request: async (r: AgentRequest) => (r.type === 'TURN' && atlasTurns++ === 0 ? { type: 'PROPOSE', from: A, schedule: [A, A, B, B, C, C], reason: 'BEST_FOR_ME' } : honestAtlas.request(r)) } };
    const log = await negotiate(p, { opener: 'cobalt' });
    expect(pick(log, 'message').some((e) => e.message.type === 'REJECT')).toBe(true);
    expect(settledBy(log)).toBe('engine');
  });
});

describe('round limit', () => {
  it('stops agents that never agree, and the engine decides', async () => {
    let turns = 0;
    let p = honest();
    // Atlas keeps inventing new impossible offers, and the others keep striking them out.
    p = onTurn(p, 'atlas', () => {
      const n = turns++;
      return { type: 'PROPOSE', from: A, schedule: [A, [A, B, C][n % 3], [A, B, C][Math.floor(n / 3) % 3], B, C, C], reason: 'BEST_FOR_ME' };
    });
    p = onTurn(p, 'cobalt', (r) => r.type === 'TURN' && r.standing && !r.standing[3] ? { type: 'PROPOSE', from: C, schedule: [A, C, C, C, [A, B, C][turns % 3], [A, B, C][Math.floor(turns / 3) % 3]], reason: 'BEST_FOR_ME' } : { type: 'REJECT', from: C, reason: 'SLOT_OFFLINE' });
    const log = await negotiate(p);
    expect(trace.filter((t) => t.endsWith('TURN')).length).toBeLessThanOrEqual(MAX_TURNS);
    expect(pick(log, 'settled')[0]!.result.schedule).toEqual(FINAL);
    expect(pick(log, 'round-limit')).toEqual([{ kind: 'round-limit', turns: MAX_TURNS }]);
  });
});

describe('failures', () => {
  it.each(['ANNOUNCE', 'TURN'])('a worker that dies on %s fails the run instead of inventing a result', async (when) => {
    const p = honest();
    const ok = p.boreal;
    p.boreal = { request: (r) => (r.type === when ? Promise.reject(new Error('The Boreal worker failed to run.')) : ok.request(r)) };
    await expect(negotiate(p)).rejects.toThrow('The Boreal worker failed to run.');
  });
  it.each([
    ['null', null], ['text', 'hello'], ['an array', []], ['free text needs', { type: 'DISCLOSE', from: B, needs: 'my notes' }],
    ['a reversed window', { type: 'DISCLOSE', from: B, needs: { windowStart: 5, windowEnd: 2, slotsForLimited: 1, slotsForFull: 2, fullNeedsConsecutive: true } }],
  ])('a disclosure that is %s fails the run', async (_n, bad) => {
    await expect(negotiate({ ...honest(), boreal: { request: async () => bad } })).rejects.toThrow();
  });
  it('a disclosure that contradicts history fails the run', async () => {
    const needs = { windowStart: 2, windowEnd: 3, slotsForLimited: 1, slotsForFull: 2, fullNeedsConsecutive: true };
    await expect(negotiate({ ...honest(), atlas: { request: async () => ({ type: 'DISCLOSE', from: A, needs }) } })).rejects.toThrow('already run');
  });
  it('a false claim that changes the result is caught by the validator', async () => {
    const needs = { windowStart: 1, windowEnd: 3, slotsForLimited: 1, slotsForFull: 1, fullNeedsConsecutive: true };
    const p = honest();
    const ok = p.atlas;
    p.atlas = { request: async (r) => (r.type === 'ANNOUNCE' ? { type: 'DISCLOSE', from: A, needs } : ok.request(r)) };
    const report = pick(await negotiate(p), 'validated')[0]!.report;
    expect(report.valid).toBe(false);
    expect(report.checks.find((c) => c.id === 'claims')?.detail).toContain('Atlas is stated as full');
  });
});
