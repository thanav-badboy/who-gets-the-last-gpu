import { describe, expect, it } from 'vitest';
import { compareScores, decide, enumerate, isFeasible, levelFor } from '../src/engine/engine';
import { A, B, C, FINAL, after, before } from './helpers';

describe('result levels', () => {
  const need = before.disclosures;
  it.each([
    ['atlas', [1], 'limited'], ['atlas', [1, 3], 'limited'], ['atlas', [1, 2], 'full'], ['atlas', [], 'none'],
    ['boreal', [3, 5], 'full'], ['boreal', [5], 'limited'],
    ['cobalt', [4, 6], 'limited'], ['cobalt', [5, 6], 'full'],
  ] as const)('%s with %j is %s', (agent, slots, level) => {
    expect(levelFor(need[agent], [...slots])).toBe(level);
  });
  it('Boreal loses split runs once the checkpoint is corrupted', () => {
    expect(levelFor(after().disclosures.boreal, [3, 5])).toBe('limited');
    expect(levelFor(after().disclosures.boreal, [2, 3])).toBe('full');
  });
});

describe('lexicographic order', () => {
  it('never lets a later priority outweigh an earlier one', () => {
    expect(compareScores([3, 0, 0], [2, 2, 3])).toBeGreaterThan(0);
    expect(compareScores([3, 2, 0], [3, 1, 2])).toBeGreaterThan(0);
    expect(compareScores([3, 2, 2], [3, 2, 1])).toBeGreaterThan(0);
  });
});

describe('decisions', () => {
  it('derives a unique all-full baseline', () => {
    const d = decide(before);
    expect(d.winner.schedule).toEqual([A, A, B, B, C, C]);
    expect(d.winner.score).toEqual([3, 3, 3]);
    expect(d.optimaCount).toBe(1);
    expect(d.considered).toBe(324);
  });
  it('reaches the required outcome after the failure', () => {
    const d = decide(after());
    expect(d.winner.schedule).toEqual(FINAL);
    expect(d.winner.levels).toEqual({ atlas: 'limited', boreal: 'full', cobalt: 'full' });
    expect(d.winner.score).toEqual([3, 2, 2]);
    expect(d.optimaCount).toBe(1);
    expect(d.considered).toBe(54);
    expect(d.runnerUp?.schedule).toEqual([A, A, B, null, C, C]);
    expect(d.runnerUp?.score).toEqual([3, 2, 1]);
    expect(d.decidedBy).toBe(2);
  });
  it('flips the outcome if Boreal could still pause', () => {
    const d = decide(after(true));
    expect(d.winner.schedule).toEqual([A, A, B, null, B, C]);
    expect(d.winner.levels).toEqual({ atlas: 'full', boreal: 'full', cobalt: 'limited' });
    expect(d.winner.score).toEqual([3, 2, 3]);
    expect(d.optimaCount).toBe(1);
  });
  it('only enumerates feasible schedules, and no three-way full exists', () => {
    const all = enumerate(after());
    expect(all.every((c) => isFeasible(c.schedule, after()) && c.schedule[3] === null && c.schedule[0] === A)).toBe(true);
    expect(all.some((c) => c.score[1] === 3)).toBe(false);
    expect(new Set(all.map((c) => c.schedule.join())).size).toBe(all.length);
  });
});
