import type { LogEvent } from '../coordinator/coordinator';
import { LEDGER, ORIGINAL_DISCLOSURES } from '../domain/scenario';
import { AGENTS } from '../domain/types';
import type { Disclosures, Schedule } from '../domain/types';
import type { Candidate } from '../engine/engine';
import { Track } from './Track';
import { LEVEL, NAME, ruleText } from './text';

export interface View {
  baseline: Candidate;
  offer: Candidate | null;
  by: string | null;
  slot1Ran: boolean;
  offline: boolean;
  settled: boolean;
  needs: Disclosures;
}

/** Folds the log up to the playhead into what the sheet should show. */
export function viewOf(log: LogEvent[]): View {
  const first = log[0];
  if (first?.kind !== 'baseline') throw new Error('The log must begin with the baseline');
  const v: View = { baseline: first.result, offer: null, by: null, slot1Ran: false, offline: false, settled: false, needs: { ...ORIGINAL_DISCLOSURES } };
  for (const e of log) {
    if (e.kind === 'slot-used') v.slot1Ran = true;
    else if (e.kind === 'slot-offline') v.offline = true;
    else if (e.kind === 'challenge') { v.offer = e.offer; v.by = 'the engine'; }
    else if (e.kind === 'settled') { v.offer = e.result; v.settled = true; }
    else if (e.kind === 'message') {
      if (e.message.type === 'DISCLOSE') v.needs[e.message.from] = e.message.needs;
      if (e.offer) { v.offer = e.offer; v.by = NAME[e.message.from]; }
    }
  }
  return v;
}

const ONLY_SLOT_1: Schedule = ['atlas', null, null, null, null, null];

export function Sheet({ view }: { view: View }) {
  const { baseline, offer, by, slot1Ran, offline, settled, needs } = view;
  const current = offer?.schedule ?? (offline ? ONLY_SLOT_1 : baseline.schedule);
  const status = settled ? 'Settled' : offer ? `Offered by ${by}` : offline ? 'Open for renegotiation' : 'As planned';
  return (
    <div className="sheet">
      <div className="row hours" aria-hidden="true">
        <div />
        <div className="track">{[1, 2, 3, 4, 5, 6].map((n) => <div key={n} className={offline && n === 4 ? 'dead' : ''}><b>{n}</b></div>)}</div>
        <div />
      </div>
      <div className="row plan">
        <div className="label"><h3>Derived baseline</h3><p>Computed from the original rules, not officially supplied</p></div>
        <Track schedule={baseline.schedule} label="Derived baseline allocation" />
        <div className="result"><b>{baseline.score[1]} full</b></div>
      </div>
      <div className="row plan now">
        <div className="label"><h3>{offline ? 'After the failure' : 'Current plan'}</h3><p>{status}</p></div>
        <Track schedule={current} offline={offline} ran={slot1Ran} tentative={offline && !settled} label="Current allocation" />
        <div className="result">{offer ? <b>{offer.score[1]} full, {offer.score[0] - offer.score[1]} limited</b> : offline ? <b>Undecided</b> : <b>{baseline.score[1]} full</b>}</div>
      </div>
      <div className="needs">
        {AGENTS.map((a) => {
          const n = needs[a];
          const changed = n.fullNeedsConsecutive !== ORIGINAL_DISCLOSURES[a].fullNeedsConsecutive;
          const now = offer?.levels[a] ?? (offline ? null : baseline.levels[a]);
          return (
            <div className="row need" key={a}>
              <div className="label"><h3><i className={`key ${a}`} />{NAME[a]}</h3><p>{LEDGER[a] === 1 ? '1 past shortfall' : `${LEDGER[a]} past shortfalls`}</p></div>
              <div className="track">
                {current.map((o, i) => o === a && <div key={i} className={`held ${a}`} style={{ gridColumn: i + 1 }} />)}
                <div className={`window ${a}${changed ? ' changed' : ''}`} style={{ gridColumn: `${n.windowStart} / ${n.windowEnd + 1}` }}>
                  <span>{ruleText(n)}</span>
                </div>
              </div>
              <div className="result"><b className={`level ${now ?? ''}`}>{now ? LEVEL[now] : 'Undecided'}</b></div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
