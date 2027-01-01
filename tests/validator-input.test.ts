import { expect, it } from 'vitest';
import { validate } from '../src/validator/validator';
import type { Submission } from '../src/validator/validator';
import { FINAL, FINAL_CLAIMS, bookings } from './helpers';

const good = bookings(FINAL);
it.each([
  ['null', null], ['undefined', undefined], ['text', 'full'], ['no bookings', { claims: FINAL_CLAIMS }],
  ['bookings as an object', { bookings: {}, claims: FINAL_CLAIMS }], ['a null booking', { bookings: [null], claims: FINAL_CLAIMS }],
  ['no claims', { bookings: good }], ['null claims', { bookings: good, claims: null }],
  ['slot 0', { bookings: [...good, { slot: 0, agent: 'atlas' }], claims: FINAL_CLAIMS }],
  ['slot 1.5', { bookings: [...good, { slot: 1.5, agent: 'atlas' }], claims: FINAL_CLAIMS }],
  ['slot as text', { bookings: [{ slot: '2', agent: 'boreal' }], claims: FINAL_CLAIMS }],
  ['NaN slot', { bookings: [...good, { slot: NaN, agent: 'cobalt' }], claims: FINAL_CLAIMS }],
  ['a repeated booking', { bookings: [...good, good[1]], claims: FINAL_CLAIMS }],
  ['a claim for a fourth agent', { bookings: good, claims: { ...FINAL_CLAIMS, mallory: 'full' } }],
  ['an empty schedule', { bookings: [], claims: FINAL_CLAIMS }],
  ['a missing agent', { bookings: good.filter((b) => b.agent !== 'cobalt'), claims: { ...FINAL_CLAIMS, cobalt: 'none' } }],
])('rejects %s without crashing', (_n, input) => {
  const r = validate(input as unknown as Submission, { afterFailure: true, borealMayPause: false });
  expect(r.valid).toBe(false);
  expect(r.checks.some((c) => c.status === 'fail')).toBe(true);
});
