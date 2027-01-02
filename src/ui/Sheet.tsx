import { LEDGER, ORIGINAL_DISCLOSURES } from '../domain/scenario';
import { AGENTS } from '../domain/types';
import type { AgentId, Schedule } from '../domain/types';
import { Track } from './Track';
import { LEVEL, NAME, ruleText } from './text';
import type { View } from './view';

const ONLY_SLOT_1: Schedule = ['atlas', null, null, null, null, null];
const EMPTY: Schedule = [null, null, null, null, null, null];

export function Sheet({ view, counter = false, speaker = null }: { view: View; counter?: boolean; speaker?: AgentId | null }) {
  const { stage, baseline, offer, by, slot1Ran, offline, borealMayPause, needs } = view;
  const current = stage === 'failed' ? EMPTY : offer?.schedule ?? (offline ? ONLY_SLOT_1 : baseline.schedule);
  const confirmed = stage === 'planned' || stage === 'settled';
  const status = {
    planned: 'As planned',
    open: 'Open for renegotiation',
    offered: `${counter ? 'Counteroffer' : 'Offered'} by ${by}`,
    unchecked: 'Waiting for validation',
    settled: 'Settled and validated',
    rejected: 'Rejected by the validator',
    failed: 'The run failed, so there is no result',
  }[stage];
  const tally = offer ? `${offer.score[1]} full, ${offer.score[0] - offer.score[1]} limited` : `${baseline.score[1]} full`;
  const total = stage === 'rejected' ? 'Not valid' : stage === 'failed' ? 'No result' : stage === 'open' ? 'Undecided' : tally;
  return (
    <div className={`sheet is-${stage}${counter ? ' countered' : ''}`}>
      <h2 className="sr">GPU timeline</h2>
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
        <div className="label"><h3>{offline ? 'After the failure' : 'Current plan'}</h3><p className="status">{status}</p></div>
        <Track schedule={current} offline={offline} ran={slot1Ran} tentative={!confirmed} label={`Current allocation, ${status.toLowerCase()}`} />
        <div className="result"><b>{total}</b></div>
      </div>
      <div className="needs">
        {AGENTS.map((a) => {
          const n = needs[a];
          const was = ORIGINAL_DISCLOSURES[a];
          // The audience sees the corruption as it happens. The agents only see Boreal's later message.
          const told = a === 'boreal' && borealMayPause === false;
          const now = told ? { ...n, fullNeedsConsecutive: true } : n;
          const level = offer?.levels[a] ?? (stage === 'planned' ? baseline.levels[a] : null);
          const shown = stage === 'rejected' ? 'Not valid' : stage === 'failed' ? 'No result' : level ? LEVEL[level] : 'Undecided';
          return (
            <div className={`row need ${a}${speaker === a ? ' speaking' : ''}`} key={a}>
              <div className="label"><h3><i className={`key ${a}`} />{NAME[a]}</h3><p>{LEDGER[a] === 1 ? '1 past shortfall' : `${LEDGER[a]} past shortfalls`}</p></div>
              <div className="track">
                {current.map((o, i) => o === a && <div key={i} className={`held ${a}`} style={{ gridColumn: i + 1 }} />)}
                <div className={`window ${a}${told ? ' changed' : ''}`} style={{ gridColumn: `${now.windowStart} / ${now.windowEnd + 1}` }}>
                  <span>
                    {told && <><s>{ruleText(was)}</s><span className="sr">. Now: </span></>}
                    {ruleText(now)}
                  </span>
                </div>
              </div>
              <div className="result"><b className={`level ${confirmed || stage === 'offered' ? level ?? '' : ''}`}>{shown}</b></div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
