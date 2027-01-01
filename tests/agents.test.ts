import { describe, expect, it, vi } from 'vitest';
import { createAtlas } from '../src/agents/atlas';
import { createBoreal } from '../src/agents/boreal';
import { createCobalt } from '../src/agents/cobalt';
import { offerAround, respond } from '../src/agents/negotiator';
import { AGENTS } from '../src/domain/types';
import type { AgentId, Schedule } from '../src/domain/types';
import { assess, enumerate, isFeasible, slotsOf } from '../src/engine/engine';
import { gate } from '../src/protocol/messages';
import { A, B, C, FINAL, after } from './helpers';

/** Records every call into the engine's two search functions, from any module. */
const engineSearches = vi.hoisted(() => [] as string[]);
vi.mock('../src/engine/engine', async (original) => {
  const real = await original<typeof import('../src/engine/engine')>();
  return {
    ...real,
    enumerate: (...a: Parameters<typeof real.enumerate>) => (engineSearches.push('enumerate'), real.enumerate(...a)),
    decide: (...a: Parameters<typeof real.decide>) => (engineSearches.push('decide'), real.decide(...a)),
  };
});

const minds = (intact = false) => ({ atlas: createAtlas(), boreal: createBoreal(intact), cobalt: createCobalt() });
const reply = (id: AgentId, standing: Schedule | null, intact = false) =>
  gate(respond(minds(intact)[id], { type: 'TURN', state: after(intact), standing }));

describe('each agent rejects impossible offers on its own', () => {
  const impossible: [string, Schedule, string][] = [
    ['slot 4 is booked', [A, A, B, B, C, C], 'SLOT_OFFLINE'],
    ['slot 1 is taken from Atlas', [null, B, B, null, C, C], 'PAST_RUN_CHANGED'],
    ['Boreal is put in slot 6', [A, B, B, null, C, B], 'OUTSIDE_WINDOW'],
    ['Cobalt is put in slot 2', [A, C, B, null, C, C], 'OUTSIDE_WINDOW'],
    ['Atlas is put in slot 5', [A, B, B, null, A, C], 'OUTSIDE_WINDOW'],
  ];
  for (const id of AGENTS) {
    it.each(impossible)(`${id}: %s`, (_n, offer, reason) => {
      expect(reply(id, offer)).toEqual({ type: 'REJECT', from: id, reason });
    });
  }

  it('across all 4,096 raw offers, every agent rejects exactly the infeasible ones', () => {
    for (const intact of [false, true]) {
      const state = after(intact);
      const team = minds(intact);
      for (let code = 0; code < 4096; code++) {
        const offer = Array.from({ length: 6 }, (_, i) => [A, B, C, null][(code >> (2 * i)) & 3]!) as Schedule;
        const ok = isFeasible(offer, state);
        for (const id of AGENTS) {
          const rejected = respond(team[id], { type: 'TURN', state, standing: offer }).type === 'REJECT';
          if (rejected === ok) throw new Error(`${id} misjudged ${offer.join()}`);
        }
      }
    }
  });
});

describe('each agent judges by its own constraints', () => {
  it('the same offer gets different answers', () => {
    const offer: Schedule = [A, A, B, null, C, C];
    expect(AGENTS.map((id) => reply(id, offer).type)).toEqual(['ACCEPT', 'COUNTER', 'ACCEPT']);
    expect(AGENTS.map((id) => reply(id, FINAL).type)).toEqual(['CONCEDE', 'ACCEPT', 'ACCEPT']);
  });
  it('Boreal answers the same split offer differently depending on its private checkpoint', () => {
    const split: Schedule = [A, A, B, null, B, C];
    expect(reply('boreal', split, true).type).toBe('ACCEPT');
    expect(reply('boreal', split, false).type).toBe('COUNTER');
  });
  it('agents open differently', () => {
    const openings = AGENTS.map((id) => reply(id, null));
    expect(openings.map((m) => (m.type === 'PROPOSE' ? m.schedule : null))).toEqual([[A, A, B, null, C, C], FINAL, FINAL]);
  });
  it('every counteroffer to a feasible offer is itself feasible and fairer', () => {
    const state = after();
    const ranked = enumerate(state);
    const place = (s: Schedule) => ranked.find((c) => c.schedule.join() === s.join())!;
    for (const c of ranked) {
      for (const id of AGENTS) {
        const m = reply(id, c.schedule);
        if (m.type !== 'COUNTER') continue;
        const next = place(m.schedule);
        expect(next).toBeDefined();
        const [x, y] = [next.score, c.score];
        expect(x[0] - y[0] || x[1] - y[1] || x[2] - y[2]).toBeGreaterThan(0);
      }
    }
  });
  it('an unavailable wish produces no offer', () => {
    expect(offerAround(after(), 'boreal', [3, 4])).toBeNull();
    expect(offerAround(after(), 'boreal', [1, 2])).toBeNull();
  });
});

describe('how agents find their offers', () => {
  it('no reply ever calls the engine’s enumerate or decide', () => {
    for (const intact of [false, true]) {
      const offers = [null, ...enumerate(after(intact)).map((c) => c.schedule)];
      engineSearches.length = 0;
      for (const offer of offers) for (const id of AGENTS) reply(id, offer, intact);
      expect(engineSearches).toEqual([]);
    }
  });
  it('they run their own exhaustive search over the slots they did not ask for', () => {
    for (const intact of [false, true]) {
      const state = after(intact);
      const ranked = enumerate(state); // fairest first
      for (const [id, wanted] of [['atlas', [1, 2]], ['atlas', [1]], ['boreal', [2, 3]], ['boreal', [5]], ['cobalt', [5, 6]], ['cobalt', [6]]] as [AgentId, number[]][]) {
        const offer = offerAround(state, id, wanted)!;
        const fairest = ranked.find((c) => slotsOf(c.schedule, id).join() === wanted.join())!;
        expect(assess(offer, state).score).toEqual(fairest.score);
      }
    }
  });
});
