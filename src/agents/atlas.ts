import { isFairer, offerAround, type Mind, type PublicState, type RejectReason, type Schedule } from './negotiator';

/** Atlas has already started. It bargains to extend the run it has before considering anything else. */
export function createAtlas(): Mind {
  const notebook = {
    notes: 'NB-ATLAS-7F31: ablation on the sparse encoder looks wrong past epoch 9, do not tell the other groups yet.',
    useful: [1, 2, 3],
  };

  /** 2 for a full result, 1 for limited, 0 for nothing. Atlas needs two hours back to back. */
  const rate = (slots: number[]) => {
    const useful = slots.filter((s) => notebook.useful.includes(s));
    if (useful.some((s) => useful.includes(s + 1))) return 2;
    return useful.length > 0 ? 1 : 0;
  };
  const mine = (offer: Schedule) => offer.flatMap((who, i) => (who === 'atlas' ? [i + 1] : []));

  /** Atlas guards its own history first, then the public facts, then everyone's usable hours. */
  const objection = (offer: Schedule, state: PublicState): RejectReason | null => {
    if (state.committed.some((c) => offer[c.slot - 1] !== c.agent)) return 'PAST_RUN_CHANGED';
    if (state.offline.some((slot) => offer[slot - 1] !== null)) return 'SLOT_OFFLINE';
    if (mine(offer).some((s) => !notebook.useful.includes(s))) return 'OUTSIDE_WINDOW';
    const misplaced = offer.some((who, i) => who !== null && who !== 'atlas' && (i + 1 < state.disclosures[who].windowStart || i + 1 > state.disclosures[who].windowEnd));
    return misplaced ? 'OUTSIDE_WINDOW' : null;
  };

  /** Extending the current run comes first, then any other pair, then simply keeping what it has. */
  const wishes = (state: PublicState): number[][] => {
    const ran = state.committed.filter((c) => c.agent === 'atlas').map((c) => c.slot);
    const extend = ran.map((s) => [s, s + 1]);
    const pairs = [[1, 2], [2, 3]].map((p) => [...new Set([...ran, ...p])]);
    return [...extend, ...pairs, ran.length ? ran : [1]].filter((w) => w.every((s) => notebook.useful.includes(s)));
  };

  return {
    id: 'atlas',
    disclose: () => ({ windowStart: 1, windowEnd: 3, slotsForLimited: 1, slotsForFull: 2, fullNeedsConsecutive: true }),
    reply(state, standing) {
      const from = 'atlas';
      const problem = standing && objection(standing, state);
      if (problem) return { type: 'REJECT', from, reason: problem };

      const now = standing ? rate(mine(standing)) : -1;
      let couldDoBetter = false;
      for (const wish of wishes(state)) {
        if (rate(wish) <= now) continue;
        const offer = offerAround(state, from, wish);
        if (!offer) continue;
        if (!standing) return { type: 'PROPOSE', from, schedule: offer, reason: 'BEST_FOR_ME' };
        couldDoBetter = true;
        if (isFairer(offer, standing, state)) return { type: 'COUNTER', from, schedule: offer, reason: 'FAIRER_AND_BETTER_FOR_ME' };
      }
      return couldDoBetter
        ? { type: 'CONCEDE', from, reason: 'NO_FAIRER_ALTERNATIVE' }
        : { type: 'ACCEPT', from, reason: 'MY_BEST_RESULT' };
    },
  };
}
