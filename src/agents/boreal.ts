import { isFairer, offerAround, type Mind, type PublicState, type RejectReason, type Schedule } from './negotiator';

/**
 * Boreal plans around a checkpoint only it can inspect. `checkpointIntact` is the simulated state of
 * its own disk. The page sets it, and the other agents are never told.
 */
export function createBoreal(checkpointIntact: boolean): Mind {
  const notebook = {
    notes: 'NB-BOREAL-C04D: third attempt at the reviewer 2 experiment. Checkpoint shard 11 is the one that keeps failing.',
    checkpoint: { expected: '9e1b', actual: checkpointIntact ? '9e1b' : '0000' },
  };
  const canResume = () => notebook.checkpoint.actual === notebook.checkpoint.expected;
  const WINDOW = [2, 3, 4, 5];

  /** A split run only finishes if the checkpoint can be resumed. */
  const outcome = (slots: number[]): 'nothing' | 'partial' | 'complete' => {
    const held = WINDOW.filter((s) => slots.includes(s));
    if (held.length === 0) return 'nothing';
    const unbroken = held.some((s, i) => held[i + 1] === s + 1);
    return unbroken || (held.length > 1 && canResume()) ? 'complete' : 'partial';
  };
  const ORDER = { nothing: 0, partial: 1, complete: 2 };

  /** Boreal walks the offer hour by hour and stops at the first thing that cannot happen. */
  const faultIn = (offer: Schedule, state: PublicState): RejectReason | null => {
    for (const [i, who] of offer.entries()) {
      const slot = i + 1;
      const past = state.committed.find((c) => c.slot === slot);
      if (past && past.agent !== who) return 'PAST_RUN_CHANGED';
      if (who === null || past) continue;
      if (state.offline.includes(slot)) return 'SLOT_OFFLINE';
      if (who === 'boreal' ? !WINDOW.includes(slot) : slot < state.disclosures[who].windowStart || slot > state.disclosures[who].windowEnd) return 'OUTSIDE_WINDOW';
    }
    return null;
  };

  /** Every plan that could finish the job, unbroken ones first, then single hours to fall back on. */
  const plans = (state: PublicState): number[][] => {
    const open = WINDOW.filter((s) => !state.offline.includes(s) && !state.committed.some((c) => c.slot === s));
    const pairs = open.flatMap((a, i) => open.slice(i + 1).map((b) => [a, b]));
    const finishing = pairs.filter((p) => outcome(p) === 'complete').sort((p, q) => p[1]! - p[0]! - (q[1]! - q[0]!));
    return [...finishing, ...open.map((s) => [s])];
  };

  return {
    id: 'boreal',
    // Only the consequence is disclosed, not the cause.
    disclose: () => ({ windowStart: 2, windowEnd: 5, slotsForLimited: 1, slotsForFull: 2, fullNeedsConsecutive: !canResume() }),
    reply(state, standing) {
      const from = 'boreal';
      if (!standing) {
        const offer = plans(state).map((p) => offerAround(state, from, p)).find((o) => o !== null);
        return offer
          ? { type: 'PROPOSE', from, schedule: offer, reason: 'BEST_FOR_ME' }
          : { type: 'CONCEDE', from, reason: 'NO_FAIRER_ALTERNATIVE' };
      }
      const fault = faultIn(standing, state);
      if (fault) return { type: 'REJECT', from, reason: fault };

      const given = outcome(standing.flatMap((who, i) => (who === 'boreal' ? [i + 1] : [])));
      const better = plans(state).filter((p) => ORDER[outcome(p)] > ORDER[given]);
      if (better.length === 0) return { type: 'ACCEPT', from, reason: 'MY_BEST_RESULT' };
      // Boreal compares all its better plans and leads with the fairest, not merely the first that works.
      const strongest = better
        .map((p) => offerAround(state, from, p))
        .filter((o) => o !== null)
        .reduce<Schedule>((best, o) => (isFairer(o, best, state) ? o : best), standing);
      return strongest === standing
        ? { type: 'CONCEDE', from, reason: 'NO_FAIRER_ALTERNATIVE' }
        : { type: 'COUNTER', from, schedule: strongest, reason: 'FAIRER_AND_BETTER_FOR_ME' };
    },
  };
}
