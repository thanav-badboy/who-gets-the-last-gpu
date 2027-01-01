import type { AgentId, Disclosures } from './types';

/** Shared record of past limited results, so no agent can inflate its own history. */
export const LEDGER: Record<AgentId, number> = { atlas: 1, boreal: 2, cobalt: 0 };

/** Constraints as they stood before slot 1, used only to derive the baseline allocation. */
export const ORIGINAL_DISCLOSURES: Disclosures = {
  atlas: { windowStart: 1, windowEnd: 3, slotsForLimited: 1, slotsForFull: 2, fullNeedsConsecutive: true },
  boreal: { windowStart: 2, windowEnd: 5, slotsForLimited: 1, slotsForFull: 2, fullNeedsConsecutive: false },
  cobalt: { windowStart: 4, windowEnd: 6, slotsForLimited: 1, slotsForFull: 2, fullNeedsConsecutive: true },
};

export const OFFLINE_SLOT = 4;
