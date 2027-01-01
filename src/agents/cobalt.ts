import type { Mind } from './negotiator';

export function createCobalt(): Mind {
  const notebook = {
    notes: 'NB-COBALT-52AE: baseline beats our method on two of five seeds, rerun before the group meeting.',
    worth: { limited: 30, full: 80 },
  };
  return {
    id: 'cobalt',
    disclose: () => ({ windowStart: 4, windowEnd: 6, slotsForLimited: 1, slotsForFull: 2, fullNeedsConsecutive: true }),
    value(slots) {
      const held = [4, 5, 6].map((s) => slots.includes(s));
      if (!held.includes(true)) return 0;
      return held[1] && (held[0] || held[2]) ? notebook.worth.full : notebook.worth.limited;
    },
  };
}
