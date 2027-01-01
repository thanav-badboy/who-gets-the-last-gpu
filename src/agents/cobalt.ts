import { isFairer, offerAround, type Mind, type PublicState, type RejectReason, type Schedule } from './negotiator';

/** Cobalt is easy-going: it takes any complete run without haggling, and prefers the latest hours. */
export function createCobalt(): Mind {
  const notebook = {
    notes: 'NB-COBALT-52AE: baseline beats our method on two of five seeds, rerun before the group meeting.',
    runs: [[5, 6], [4, 5]],
    singles: [6, 5, 4],
  };
  const holds = (offer: Schedule, slots: number[]) => slots.every((s) => offer[s - 1] === 'cobalt');
  const gone = (state: PublicState, slot: number) => state.offline.includes(slot) || state.committed.some((c) => c.slot === slot && c.agent !== 'cobalt');

  const refuse = (offer: Schedule, state: PublicState): RejectReason | null => {
    if (state.offline.some((s) => offer[s - 1])) return 'SLOT_OFFLINE';
    if ([1, 2, 3].some((s) => offer[s - 1] === 'cobalt')) return 'OUTSIDE_WINDOW';
    if (!state.committed.every((c) => offer[c.slot - 1] === c.agent)) return 'PAST_RUN_CHANGED';
    for (const other of ['atlas', 'boreal'] as const) {
      const { windowStart, windowEnd } = state.disclosures[other];
      if (offer.some((who, i) => who === other && (i + 1 < windowStart || i + 1 > windowEnd))) return 'OUTSIDE_WINDOW';
    }
    return null;
  };

  return {
    id: 'cobalt',
    disclose: () => ({ windowStart: 4, windowEnd: 6, slotsForLimited: 1, slotsForFull: 2, fullNeedsConsecutive: true }),
    reply(state, standing) {
      const from = 'cobalt';
      const runs = notebook.runs.filter((r) => !r.some((s) => gone(state, s)));
      const singles = notebook.singles.filter((s) => !gone(state, s)).map((s) => [s]);

      if (!standing) {
        const offer = [...runs, ...singles].map((w) => offerAround(state, from, w)).find((o) => o !== null);
        return offer
          ? { type: 'PROPOSE', from, schedule: offer, reason: 'BEST_FOR_ME' }
          : { type: 'CONCEDE', from, reason: 'NO_FAIRER_ALTERNATIVE' };
      }
      const reason = refuse(standing, state);
      if (reason) return { type: 'REJECT', from, reason };
      if (notebook.runs.some((r) => holds(standing, r))) return { type: 'ACCEPT', from, reason: 'MY_BEST_RESULT' };

      const hasSomething = notebook.singles.some((s) => holds(standing, [s]));
      const wanted = hasSomething ? runs : [...runs, ...singles];
      if (wanted.length === 0) return { type: 'ACCEPT', from, reason: 'MY_BEST_RESULT' };
      for (const want of wanted) {
        const offer = offerAround(state, from, want);
        if (offer && isFairer(offer, standing, state)) return { type: 'COUNTER', from, schedule: offer, reason: 'FAIRER_AND_BETTER_FOR_ME' };
      }
      return { type: 'CONCEDE', from, reason: 'NO_FAIRER_ALTERNATIVE' };
    },
  };
}
