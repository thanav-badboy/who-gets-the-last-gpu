import { Fragment, useEffect, useRef } from 'react';
import type { LogEvent } from '../coordinator/coordinator';
import type { Decision } from '../engine/engine';
import { AGENTS } from '../domain/types';
import type { Schedule, Score } from '../domain/types';
import type { Stage } from './view';
import { scrollBehavior, speakerOf, tagOf } from './presence';
import { NAME, PRIORITIES, castText, choiceText, explain, headline, held, participation, scoreText } from './text';

/** Each agent's slots, kept whole so a range never splits across two lines. */
const Spread = ({ schedule }: { schedule: Schedule }) =>
  AGENTS.map((a, i) => <Fragment key={a}>{i > 0 && ', '}<span className="keep">{NAME[a]} {held(schedule, a)}</span></Fragment>);

export function Transcript({ log, ms, failed, advised = false }: { log: LogEvent[]; ms: number; failed: boolean; advised?: boolean }) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    // Scrolls the list itself, never the page.
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: scrollBehavior() });
  }, [log.length]);
  const lines = log.filter((e) => ['boreal-rule', 'message', 'rejected', 'round-limit', 'challenge', 'settled', 'validated'].includes(e.kind));
  return (
    <section className="panel" aria-labelledby="talks">
      <h2 id="talks">Negotiation</h2>
      <p className="sub">{castText(advised)}{ms > 0 ? `. Finished in ${ms} ms. Playback is slowed so you can follow it.` : '.'}</p>
      {advised && lines.length > 0 && <p className="sub">{participation(log)}</p>}
      {lines.length === 0 && <p className="empty">{failed ? 'The run failed, so there is nothing to show.' : 'Talks begin once slot 4 has failed and Boreal’s need is known.'}</p>}
      <ol className="talk" ref={list} tabIndex={0} aria-label="Negotiation messages" onScroll={(e) => e.currentTarget.classList.toggle('scrolled', e.currentTarget.scrollTop > 4)}>
        {lines.map((e, i) => {
          const who = speakerOf(e);
          const offer = e.kind === 'message' || e.kind === 'challenge' ? e.offer : null;
          return (
            <li key={i} className={`${who ?? 'system'}${i === lines.length - 1 ? ' latest' : ''}${e.kind === 'validated' ? (e.report.valid ? ' passed' : ' failed') : ''}`}>
              <div>
                <span className="tag">{tagOf(e)}</span>
                <p className="said">{headline(e)}</p>
                {e.kind === 'boreal-rule' && !e.mayPause && <p className="offer">You are told this. Atlas and Cobalt only see Boreal’s new requirement.</p>}
                {offer && <p className="offer"><Spread schedule={offer.schedule} />. <span className="keep">Score ({scoreText(offer.score)}).</span></p>}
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
          {decision.runnerUp && <p>The next best was <Spread schedule={decision.runnerUp.schedule} />.</p>}
          {official && <p>Three full results are impossible. Boreal’s only remaining consecutive pair is <span className="keep">2–3</span>, and Atlas would need slot 2 to complete its run.</p>}
          <p className="fine">The engine compared all {decision.considered} feasible schedules. {decision.optimaCount === 1 ? 'Only one reaches the top score.' : `${decision.optimaCount} share the top score.`}</p>
        </div>
      ) : <p className="empty">{stage === 'rejected' ? 'The validator rejected the result, so no fair split is shown.' : stage === 'failed' ? 'The run failed, so there is no result to explain.' : 'The comparison appears once the result passes validation.'}</p>}
    </section>
  );
}
