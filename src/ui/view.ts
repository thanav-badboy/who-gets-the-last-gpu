import type { LogEvent } from '../coordinator/coordinator';
import { ORIGINAL_DISCLOSURES } from '../domain/scenario';
import type { Disclosures } from '../domain/types';
import type { Candidate, Decision } from '../engine/engine';
import type { Check } from '../validator/validator';
import { NAME } from './text';

export type Stage = 'planned' | 'open' | 'offered' | 'unchecked' | 'settled' | 'rejected' | 'failed';

export interface View {
  stage: Stage;
  baseline: Candidate;
  offer: Candidate | null;
  by: string | null;
  slot1Ran: boolean;
  offline: boolean;
  /** null until the audience has been told what happened to the checkpoint. */
  borealMayPause: boolean | null;
  needs: Disclosures;
  /** Present only once the validator has passed the result. */
  decision: Decision | null;
  failures: Check[];
}

const blank = (baseline: Candidate): View => ({
  stage: 'planned', baseline, offer: null, by: null, slot1Ran: false, offline: false,
  borealMayPause: null, needs: { ...ORIGINAL_DISCLOSURES }, decision: null, failures: [],
});

export const idleView = blank;
export const failedView = (baseline: Candidate): View => ({ ...blank(baseline), stage: 'failed' });

/** Folds the log up to the playhead into what the page may show. */
export function viewOf(log: LogEvent[], baseline: Candidate): View {
  const v = blank(baseline);
  let pending: Decision | null = null;
  const table: { offer: Candidate; by: string }[] = [];
  const show = () => {
    const top = table.at(-1);
    v.offer = top?.offer ?? null;
    v.by = top?.by ?? null;
    v.stage = top ? 'offered' : 'open';
  };
  for (const e of log) {
    switch (e.kind) {
      case 'baseline': break;
      case 'slot-used': v.slot1Ran = true; break;
      case 'slot-offline': v.offline = true; v.stage = 'open'; break;
      case 'boreal-rule': v.borealMayPause = e.mayPause; break;
      case 'message':
        if (e.message.type === 'DISCLOSE') v.needs[e.message.from] = e.message.needs;
        if (e.message.type === 'REJECT') { table.pop(); show(); }
        if (e.offer) { table.push({ offer: e.offer, by: NAME[e.message.from] }); show(); }
        break;
      case 'challenge': table.push({ offer: e.offer, by: 'the engine' }); show(); break;
      case 'settled': v.offer = e.result; v.stage = 'unchecked'; pending = e.decision; break;
      case 'validated':
        v.offer = e.result;
        v.stage = e.report.valid ? 'settled' : 'rejected';
        v.decision = e.report.valid ? pending : null;
        v.failures = e.report.checks.filter((c) => c.status === 'fail');
        break;
      case 'rejected': case 'round-limit': break;
    }
  }
  return v;
}
