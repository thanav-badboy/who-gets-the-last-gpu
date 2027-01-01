import type { Mind } from './negotiator';

/** `checkpointIntact` is the simulated state of Boreal's own disk. Nobody else is told about it. */
export function createBoreal(checkpointIntact: boolean): Mind {
  const notebook = {
    notes: 'NB-BOREAL-C04D: third attempt at the reviewer 2 experiment. Checkpoint shard 11 is the one that keeps failing.',
    worth: { limited: 25, full: 90 },
    checkpoint: { expected: '9e1b', actual: checkpointIntact ? '9e1b' : '0000' },
    canResume: true,
  };
  return {
    id: 'boreal',
    disclose() {
      // Verify the checkpoint before promising anything. Only the consequence is disclosed, not the cause.
      notebook.canResume = notebook.checkpoint.actual === notebook.checkpoint.expected;
      return { windowStart: 2, windowEnd: 5, slotsForLimited: 1, slotsForFull: 2, fullNeedsConsecutive: !notebook.canResume };
    },
    value(slots) {
      const usable = slots.filter((s) => s >= 2 && s <= 5).sort((a, b) => a - b);
      if (usable.length === 0) return 0;
      const unbroken = usable.some((s, i) => usable[i + 1] === s + 1);
      const finishes = unbroken || (notebook.canResume && usable.length >= 2);
      return finishes ? notebook.worth.full : notebook.worth.limited;
    },
  };
}
