import { useMemo, useRef } from 'react';
import { deriveBaseline } from '../coordinator/coordinator';
import { AGENTS } from '../domain/types';
import { Bench } from './Bench';
import { Privacy, WhatIf } from './Extras';
import { Sheet } from './Sheet';
import { Fairness, Transcript } from './Talks';
import { atEnd } from './playback';
import { NAME, headline } from './text';
import { useNegotiation } from './useNegotiation';
import { failedView, idleView, viewOf } from './view';

const BASELINE = deriveBaseline().result;

export function App() {
  const [run, dispatch] = useNegotiation();
  const top = useRef<HTMLDivElement>(null);
  const { phase, log, cursor, playing, intact, opener } = run;
  const done = atEnd(run);
  const ready = phase === 'ready';

  const shown = useMemo(() => log.slice(0, cursor + 1), [log, cursor]);
  const view = useMemo(
    () => (phase === 'failed' ? failedView(BASELINE) : phase === 'ready' ? viewOf(shown, BASELINE) : idleView(BASELINE)),
    [phase, shown],
  );
  const event = shown.at(-1);
  const line = phase === 'failed' ? `The run failed. ${run.error}` : event ? headline(event) : 'Starting the agents…';

  const press = () => {
    if (playing) dispatch({ type: 'pause' });
    else if (done) dispatch({ type: 'start', play: true });
    else dispatch({ type: 'play' });
  };

  return (
    <>
      <header>
        <div>
          <h1>Who gets the last GPU?</h1>
          <p>Three research groups share one GPU for six hours. When an hour disappears, their agents renegotiate without showing each other their private notes.</p>
        </div>
        <p className="sim">Simulation with rule-based agents. No real GPU, no AI model.</p>
      </header>
      <main>
        <div className="stage" ref={top}>
          {intact && <p className="banner">What-if: Boreal’s checkpoint survives. This is not the PS05 scenario. <button onClick={() => dispatch({ type: 'start', intact: false, play: false })}>Return to PS05</button></p>}
          <div className="bar">
            <p className="headline" aria-live="polite">{line}</p>
            <div className="controls">
              {phase === 'failed' ? <button className="primary" onClick={() => dispatch({ type: 'start', play: false })}>Try again</button> : (
                <>
                  <button className="primary" onClick={press} disabled={!ready}>{!ready ? 'Starting…' : playing ? 'Pause' : done ? 'Run again' : cursor === 0 ? 'Run the failure' : 'Continue'}</button>
                  <button onClick={() => dispatch({ type: 'back' })} disabled={!ready || cursor === 0}>Back</button>
                  <button onClick={() => dispatch({ type: 'step' })} disabled={!ready || done}>Step</button>
                </>
              )}
            </div>
          </div>
          <div className="progress" aria-hidden="true">{log.map((_, i) => <i key={i} className={i <= cursor ? 'on' : ''} />)}</div>
          {view.failures.length > 0 && (
            <div className="problem">
              <h2>Why the validator rejected it</h2>
              <ul>{view.failures.map((c) => <li key={c.id}>{c.detail}</li>)}</ul>
            </div>
          )}
          <Sheet view={view} />
          <fieldset className="opener">
            <legend>Who speaks first</legend>
            {AGENTS.map((a) => (
              <label key={a}><input type="radio" name="opener" checked={opener === a} onChange={() => dispatch({ type: 'start', opener: a, play: false })} /><span>{NAME[a]}</span></label>
            ))}
            <p>The conversation changes. The outcome should not.</p>
          </fieldset>
        </div>
        <div className="pair">
          <Transcript log={shown} ms={run.ms} failed={phase === 'failed'} />
          <Fairness offer={view.offer?.score ?? null} decision={view.decision} official={!intact} stage={view.stage} />
        </div>
        <Bench />
        <WhatIf validated={view.stage === 'settled'} onRun={() => { dispatch({ type: 'start', intact: true, play: true }); top.current?.scrollIntoView({ behavior: 'smooth' }); }} />
        <Privacy />
      </main>
      <footer>HackOrbit’27, PS05. Three simulated rule-based agents, six slots, no external services.</footer>
    </>
  );
}
