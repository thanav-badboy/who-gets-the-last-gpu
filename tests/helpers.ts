import { LEDGER, OFFLINE_SLOT, ORIGINAL_DISCLOSURES } from '../src/domain/scenario';
import type { AgentId, PublicState, Schedule } from '../src/domain/types';

export const A = 'atlas' as const, B = 'boreal' as const, C = 'cobalt' as const;

export const before: PublicState = { committed: [], offline: [], ledger: LEDGER, disclosures: ORIGINAL_DISCLOSURES };
export const after = (borealMayPause = false): PublicState => ({
  ...before,
  committed: [{ slot: 1, agent: A }],
  offline: [OFFLINE_SLOT],
  disclosures: { ...ORIGINAL_DISCLOSURES, boreal: { ...ORIGINAL_DISCLOSURES.boreal, fullNeedsConsecutive: !borealMayPause } },
});
export const FINAL: Schedule = [A, B, B, null, C, C];
export const FINAL_CLAIMS = { atlas: 'limited', boreal: 'full', cobalt: 'full' };
export const bookings = (s: Schedule) =>
  s.flatMap((agent, i) => (agent ? [{ slot: i + 1, agent: agent as AgentId }] : []));
