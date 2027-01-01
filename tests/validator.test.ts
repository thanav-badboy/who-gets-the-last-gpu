import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { enumerate } from '../src/engine/engine';
import { validate } from '../src/validator/validator';
import type { CheckId } from '../src/validator/validator';
import type { Schedule } from '../src/domain/types';
import { A, B, C, FINAL, FINAL_CLAIMS, after, before, bookings } from './helpers';

const official = { afterFailure: true, borealMayPause: false };
const failed = (s: Schedule, claims: Record<string, string>) =>
  validate({ bookings: bookings(s), claims }, official).checks.filter((c) => c.status === 'fail').map((c) => c.id);

describe('independence', () => {
  it('imports nothing at all', () => {
    const src = readFileSync('src/validator/validator.ts', 'utf8');
    expect(src).not.toMatch(/^\s*import\b|\bimport\s*\(|\brequire\s*\(|^\s*export\b.*\bfrom\b/m);
  });
});

describe('accepts', () => {
  it('the final allocation', () => {
    const r = validate({ bookings: bookings(FINAL), claims: FINAL_CLAIMS }, official);
    expect(r.valid).toBe(true);
    expect(r.searched).toBe(256);
  });
  it('the derived baseline, before the failure only', () => {
    const s = { bookings: bookings([A, A, B, B, C, C]), claims: { atlas: 'full', boreal: 'full', cobalt: 'full' } };
    expect(validate(s, { afterFailure: false, borealMayPause: true }).valid).toBe(true);
    expect(validate(s, official).valid).toBe(false);
  });
});

describe('rejects', () => {
  const cases: [string, Schedule, Record<string, string>, CheckId][] = [
    ['Atlas stated as full', FINAL, { ...FINAL_CLAIMS, atlas: 'full' }, 'claims'],
    ['any use of slot 4', [A, A, B, B, C, C], { atlas: 'full', boreal: 'full', cobalt: 'full' }, 'offline'],
    ['Boreal 3 and 5 stated as full', [A, A, B, null, B, C], { atlas: 'full', boreal: 'full', cobalt: 'limited' }, 'consecutive'],
    ['slot 1 reassigned', [null, B, B, null, C, C], { ...FINAL_CLAIMS, atlas: 'none' }, 'history'],
    ['the less fair runner-up', [A, A, B, null, C, C], { atlas: 'full', boreal: 'limited', cobalt: 'full' }, 'fairest'],
    ['an agent outside its window', [A, C, B, null, C, C], { atlas: 'limited', boreal: 'limited', cobalt: 'full' }, 'window'],
  ];
  it.each(cases)('%s', (_n, s, claims, id) => expect(failed(s, claims)).toContain(id));
  it('the runner-up on fairness alone', () => {
    expect(failed([A, A, B, null, C, C], { atlas: 'full', boreal: 'limited', cobalt: 'full' })).toEqual(['fairest']);
  });
  it('a double booking', () => {
    const r = validate({ bookings: [...bookings(FINAL), { slot: 2, agent: A }], claims: FINAL_CLAIMS }, official);
    expect(r.checks.find((c) => c.id === 'exclusive')?.status).toBe('fail');
  });
  it('unknown slots, agents and missing claims', () => {
    expect(validate({ bookings: [{ slot: 7, agent: A }], claims: FINAL_CLAIMS }, official).valid).toBe(false);
    expect(validate({ bookings: [{ slot: 2, agent: 'mallory' }], claims: FINAL_CLAIMS }, official).valid).toBe(false);
    expect(validate({ bookings: bookings(FINAL), claims: {} }, official).valid).toBe(false);
  });
});

describe('agrees with the engine on every feasible schedule', () => {
  it.each([
    ['baseline', before, { afterFailure: false, borealMayPause: true }],
    ['after failure', after(), official],
    ['what-if', after(true), { afterFailure: true, borealMayPause: true }],
  ] as const)('%s', (_n, state, conditions) => {
    const all = enumerate(state);
    const accepted = all.filter((c) => validate({ bookings: bookings(c.schedule), claims: c.levels }, conditions).valid);
    expect(accepted).toEqual([all[0]]);
    for (const c of all) {
      const bad = validate({ bookings: bookings(c.schedule), claims: c.levels }, conditions).checks.filter((k) => k.status === 'fail' && k.id !== 'fairest');
      expect(bad).toEqual([]);
    }
  });
});
