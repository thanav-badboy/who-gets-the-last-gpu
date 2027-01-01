import { useEffect, useRef } from 'react';
import type { LogEvent } from '../coordinator/coordinator';
import type { Decision } from '../engine/engine';
import type { Score } from '../domain/types';
import type { Stage } from './view';
import { NAME, PRIORITIES, castText, choiceText, explain, headline, held, participation, scoreText } from './text';

export function Transcript({ log, ms, failed, advised = false }: { log: LogEvent[]; ms: number; failed: boolean; advised?: boolean }) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [log.length]);
  const lines = log.filter((e) => ['boreal-rule', 'message', 'rejected', 'round-limit', 'challenge', 'settled', 'validated'].includes(e.kind));
  return (
    <section className="panel" aria-labelledby="talks">
      <h2 id="talks">Negotiation</h2>
      <p className="sub">{castText(advised)}{ms > 0 ? `. Finished in ${ms} ms. Playback is slowed so you can follow it.` : '.'}</p>
      {advised && lines.length > 0 && <p className="sub">{participation(log)}</p>}
      {lines.length === 0 && <p className="empty">{failed ? 'The run failed, so there is nothing to show.' : 'Talks begin once slot 4 goes offline.'}</p>}
      <ol className="talk" ref={list} tabIndex={0} aria-label="Negotiation messages">
        {lines.map((e, i) => {
          const who = e.kind === 'message' ? e.message.from : e.kind === 'rejected' ? e.from : null;
          const offer = e.kind === 'message' || e.kind === 'challenge' ? e.offer : null;
          return (
            <li key={i} className={who ?? 'system'}>
              <div>
                <p>{headline(e)}</p>
                {e.kind === 'boreal-rule' && !e.mayPause && <p className="offer">You are told this. Atlas and Cobalt only see Boreal’s new requirement.</p>}
                {offer && <p className="offer">Atlas {held(offer.schedule, 'atlas')}, Boreal {held(offer.schedule, 'boreal')}, Cobalt {held(offer.schedule, 'cobalt')}. Score ({scoreText(offer.score)}).</p>}
                {(e.kind === 'message' || e.kind === 'rejected') && e.choice && <p className="offer">{choiceText(e.choice)}</p>}
                {e.kind === 'message' && (
                  <details><summary>Exact message from {NAME[e.message.from]}</summary><pre>{JSON.stringify(e.message, null, 1)}</pre></details>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function Fairness({ offer, decision, official, stage }: { offer: Score | null; decision: Decision | null; official: boolean; stage: Stage }) {
  const left = decision?.winner.score ?? (stage === 'rejected' ? null : offer);
  const right = decision?.runnerUp?.score ?? null;
  return (
    <section className="panel" aria-labelledby="fair">
      <h2 id="fair">{decision ? 'Why this is the fair split' : 'How a fair split is chosen'}</h2>
      <p className="sub">Priorities apply in order. A lower one only matters when everything above it ties.</p>
      <table>
        <thead><tr><th scope="col">Priority</th><th scope="col">{decision ? 'Chosen' : 'On the table'}</th><th scope="col">Next best</th></tr></thead>
        <tbody>
          {PRIORITIES.map((p, i) => (
            <tr key={p} className={decision?.decidedBy === i ? 'decides' : ''}>
              <th scope="row">{p}{decision?.decidedBy === i && <em>Decides it</em>}</th>
              <td>{left ? left[i] : '–'}</td><td>{right ? right[i] : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {decision ? (
        <div className="why">
          <p>{explain(decision)}</p>
          {decision.runnerUp && <p>The next best was Atlas {held(decision.runnerUp.schedule, 'atlas')}, Boreal {held(decision.runnerUp.schedule, 'boreal')}, Cobalt {held(decision.runnerUp.schedule, 'cobalt')}.</p>}
          {official && <p>Three full results are impossible. Boreal’s only remaining consecutive pair is <span className="keep">2–3</span>, and Atlas would need slot 2 to complete its run.</p>}
          <p className="fine">The engine compared all {decision.considered} feasible schedules. {decision.optimaCount === 1 ? 'Only one reaches the top score.' : `${decision.optimaCount} share the top score.`}</p>
        </div>
      ) : <p className="empty">{stage === 'rejected' ? 'The validator rejected the result, so no fair split is shown.' : stage === 'failed' ? 'The run failed, so there is no result to explain.' : 'The comparison appears once the result passes validation.'}</p>}
    </section>
  );
}
