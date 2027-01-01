import { toBookings } from '../coordinator/coordinator';
import { LEDGER, OFFLINE_SLOT, ORIGINAL_DISCLOSURES } from '../domain/scenario';
import { decide } from '../engine/engine';
import type { Decision } from '../engine/engine';
import { validate } from '../validator/validator';

export interface Case { title: string; note: string; decision: Decision }

/**
 * Solves the PS05 scenario and the what-if, then has the validator check each one. Returns null
 * unless both pass, so a result that failed validation can never be compared or explained.
 */
export function compareCheckpoints(check: typeof validate = validate): Case[] | null {
  const solve = (borealMayPause: boolean) => {
    const decision = decide({
      committed: [{ slot: 1, agent: 'atlas' }], offline: [OFFLINE_SLOT], ledger: LEDGER,
      disclosures: { ...ORIGINAL_DISCLOSURES, boreal: { ...ORIGINAL_DISCLOSURES.boreal, fullNeedsConsecutive: !borealMayPause } },
    });
    const { schedule, levels } = decision.winner;
    const { valid } = check({ bookings: toBookings(schedule), claims: levels }, { afterFailure: true, borealMayPause });
    return { decision, valid };
  };
  const corrupted = solve(false);
  const intact = solve(true);
  if (!corrupted.valid || !intact.valid) return null;
  return [
    { title: 'Checkpoint corrupted', note: 'The PS05 scenario. Boreal needs two consecutive slots.', decision: corrupted.decision },
    { title: 'Checkpoint intact', note: 'What-if only. Boreal could pause and resume.', decision: intact.decision },
  ];
}
