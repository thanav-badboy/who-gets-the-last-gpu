import { AGENTS, SLOT_COUNT } from '../domain/types';
import type { AgentId, Disclosure, Level, PublicState, Schedule, Score } from '../domain/types';

export interface Candidate {
  schedule: Schedule;
  levels: Record<AgentId, Level>;
  score: Score;
}

export interface Decision {
  winner: Candidate;
  runnerUp: Candidate | null;
  /** 0, 1 or 2: first priority that separates winner from runner-up. null if they tie on all three. */
  decidedBy: 0 | 1 | 2 | null;
  /** How many schedules reach the winning score. 1 means the optimum is unique. */
  optimaCount: number;
  considered: number;
}

export function slotsOf(schedule: Schedule, agent: AgentId): number[] {
  return schedule.flatMap((owner, i) => (owner === agent ? [i + 1] : []));
}

export function levelFor(need: Disclosure, slots: number[]): Level {
  const sorted = [...slots].sort((a, b) => a - b);
  let run = 0;
  let longest = 0;
  sorted.forEach((slot, i) => {
    run = i > 0 && sorted[i - 1] === slot - 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  });
  const countForFull = need.fullNeedsConsecutive ? longest : sorted.length;
  if (countForFull >= need.slotsForFull) return 'full';
  return sorted.length >= need.slotsForLimited ? 'limited' : 'none';
}

/** Positive when `a` is fairer. Strictly lexicographic: a later priority never outweighs an earlier one. */
export function compareScores(a: Score, b: Score): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export function isFeasible(schedule: Schedule, state: PublicState): boolean {
  return (
    schedule.length === SLOT_COUNT &&
    state.committed.every(({ slot, agent }) => schedule[slot - 1] === agent) &&
    state.offline.every((slot) => schedule[slot - 1] === null) &&
    schedule.every((owner, i) => {
      if (owner === null) return true;
      const need = state.disclosures[owner];
      return i + 1 >= need.windowStart && i + 1 <= need.windowEnd;
    })
  );
}

export function assess(schedule: Schedule, state: PublicState): Candidate {
  const levels = {} as Record<AgentId, Level>;
  let reached = 0;
  let full = 0;
  let shortfalls = 0;
  for (const agent of AGENTS) {
    const level = levelFor(state.disclosures[agent], slotsOf(schedule, agent));
    levels[agent] = level;
    if (level !== 'none') reached++;
    if (level === 'full') {
      full++;
      shortfalls += state.ledger[agent];
    }
  }
  return { schedule, levels, score: [reached, full, shortfalls] };
}

/** Every set of free in-window slots an agent could hold, on top of what it has already run. */
function bundles(agent: AgentId, state: PublicState): number[][] {
  const taken = new Set(state.committed.map((c) => c.slot));
  const held = state.committed.filter((c) => c.agent === agent).map((c) => c.slot);
  const { windowStart, windowEnd } = state.disclosures[agent];
  let sets: number[][] = [held];
  for (let slot = windowStart; slot <= windowEnd; slot++) {
    if (taken.has(slot) || state.offline.includes(slot)) continue;
    sets = sets.flatMap((s) => [s, [...s, slot]]);
  }
  return sets;
}

const slotsUsed = (c: Candidate) => c.schedule.filter(Boolean).length;
const key = (c: Candidate) => c.schedule.map((o) => o ?? '~').join();

/** All feasible schedules, fairest first. Equal scores fall back to fewer slots used, then a fixed order. */
export function enumerate(state: PublicState): Candidate[] {
  const out: Candidate[] = [];
  const place = (index: number, schedule: Schedule) => {
    const agent = AGENTS[index];
    if (!agent) {
      out.push(assess(schedule, state));
      return;
    }
    for (const bundle of bundles(agent, state)) {
      if (bundle.some((slot) => schedule[slot - 1] !== null)) continue;
      const next = [...schedule];
      for (const slot of bundle) next[slot - 1] = agent;
      place(index + 1, next);
    }
  };
  place(0, Array<null>(SLOT_COUNT).fill(null));
  return out.sort(
    (a, b) =>
      compareScores(b.score, a.score) || slotsUsed(a) - slotsUsed(b) || (key(a) < key(b) ? -1 : 1),
  );
}

export function decide(state: PublicState): Decision {
  const all = enumerate(state);
  const winner = all[0];
  if (!winner) throw new Error('No feasible schedule exists');
  const runnerUp = all[1] ?? null;
  const gap = runnerUp ? winner.score.findIndex((v, i) => v !== runnerUp.score[i]) : -1;
  return {
    winner,
    runnerUp,
    decidedBy: gap === -1 ? null : (gap as 0 | 1 | 2),
    optimaCount: all.filter((c) => compareScores(c.score, winner.score) === 0).length,
    considered: all.length,
  };
}
