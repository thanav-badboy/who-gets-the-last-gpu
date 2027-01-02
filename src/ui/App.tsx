import { useMemo, useRef } from 'react';
import { deriveBaseline } from '../coordinator/coordinator';
import { AGENTS } from '../domain/types';
import { Bench } from './Bench';
import { Privacy, WhatIf } from './Extras';
import { Seal } from './Seal';
import { Sheet } from './Sheet';
import { Fairness, Transcript } from './Talks';
import { atEnd } from './playback';
import { isCounter, scrollBehavior, speakerOf } from './presence';
import { NAME, headline, waitingText } from './text';
import { useNegotiation } from './useNegotiation';
import { failedView, idleView, viewOf } from './view';

/** Set by vite.config.ts at build time. Only a yes or no reaches the browser. */
declare const __NEMOTRON_CONFIGURED__: boolean;

const BASELINE = deriveBaseline().result;

export function App() {
  const [run, dispatch] = useNegotiation();
  const top = useRef<HTMLDivElement>(null);
  const { phase, log, cursor, playing, intact, advised, opener } = run;
  const done = atEnd(run);
  const ready = phase === 'ready';

  const shown = useMemo(() => log.slice(0, cursor + 1), [log, cursor]);
  const view = useMemo(
    () => (phase === 'failed' ? failedView(BASELINE) : phase === 'ready' ? viewOf(shown, BASELINE) : idleView(BASELINE)),
    [phase, shown],
  );
  const event = shown.at(-1);
  const checks = event?.kind === 'validated' ? event.report.checks : null;
  const line = phase === 'failed' ? `The run failed. ${run.error}` : event ? headline(event) : waitingText(advised);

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
        <p className="sim">{advised ? 'Simulation. No real GPU. Nemotron may pick moves, never the result.' : 'Simulation with rule-based agents. No real GPU, no AI model in use.'}</p>
      </header>
      <main>
        <div className={`stage at-${view.stage}`} ref={top}>
          {intact && <p className="banner">What-if: Boreal’s checkpoint survives. This is not the PS05 scenario. <button onClick={() => dispatch({ type: 'start', intact: false, play: false })}>Return to PS05</button></p>}
          <div className="bar">
            <div className="moment">
              {checks && <Seal pass={view.stage === 'settled'} />}
              <div>
                <p className="headline" aria-live="polite">{line}</p>
                {checks && <p className="proof">Passed {checks.filter((c) => c.status === 'pass').length} of {checks.length} validator checks. {view.decision && <a href="#fair">See why it’s fair</a>}</p>}
              </div>
            </div>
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
          <div className="board">
            <Sheet view={view} counter={isCounter(shown)} speaker={speakerOf(event)} />
            <Transcript log={shown} ms={run.ms} failed={phase === 'failed'} advised={advised} />
          </div>
          <fieldset className="opener">
            <legend>Who speaks first</legend>
            {AGENTS.map((a) => (
              <label key={a}><input type="radio" name="opener" checked={opener === a} onChange={() => dispatch({ type: 'start', opener: a, play: false })} /><span>{NAME[a]}</span></label>
            ))}
            <p>The conversation changes. The outcome should not.</p>
          </fieldset>
          {__NEMOTRON_CONFIGURED__ && <fieldset className="opener">
            <legend>Who picks the moves</legend>
            {[false, true].map((on) => (
              <label key={String(on)}><input type="radio" name="advised" checked={advised === on} onChange={() => dispatch({ type: 'start', advised: on, play: false })} /><span>{on ? 'Nemotron' : 'Rules'}</span></label>
            ))}
            <p>Nemotron, an NVIDIA model, picks only where an agent has a real choice between legal moves. If it fails, the rules take over.</p>
          </fieldset>}
        </div>
        <Fairness offer={view.offer?.score ?? null} decision={view.decision} official={!intact} stage={view.stage} />
        <Bench />
        <WhatIf validated={view.stage === 'settled'} onRun={() => { dispatch({ type: 'start', intact: true, play: true }); top.current?.scrollIntoView({ behavior: scrollBehavior() }); }} />
        <Privacy />
      </main>
      <footer>HackOrbit’27, PS05. Three simulated agents, six slots, no real GPU.</footer>
    </>
  );
}
