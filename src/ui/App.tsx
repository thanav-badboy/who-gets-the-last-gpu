import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AGENTS } from '../domain/types';
import type { AgentId } from '../domain/types';
import { Bench } from './Bench';
import { Privacy, WhatIf } from './Extras';
import { Sheet, viewOf } from './Sheet';
import { Fairness, Transcript } from './Talks';
import { NAME, headline } from './text';
import { useNegotiation } from './useNegotiation';

const STEP_MS = 1900;

export function App() {
  const [opener, setOpener] = useState<AgentId>('atlas');
  const [intact, setIntact] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const { run, error } = useNegotiation(opener, intact, attempt);
  const top = useRef<HTMLDivElement>(null);

  const last = run ? run.log.length - 1 : 0;
  const at = Math.min(cursor, last);
  const done = run !== null && at === last;

  useEffect(() => {
    if (!playing || !run) return;
    if (at >= last) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => setCursor(at + 1), STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, run, at, last]);

  const restart = useCallback((play: boolean) => {
    setAttempt((n) => n + 1);
    setCursor(play ? 1 : 0);
    setPlaying(play);
  }, []);

  const shown = useMemo(() => run?.log.slice(0, at + 1) ?? [], [run, at]);
  const view = useMemo(() => (shown.length ? viewOf(shown) : null), [shown]);
  const settled = shown.find((e) => e.kind === 'settled');
  const event = shown.at(-1);

  const press = () => {
    if (playing) setPlaying(false);
    else if (done) restart(true);
    else {
      setCursor(at + 1);
      setPlaying(true);
    }
  };

  return (
    <>
      <header>
        <div>
          <h1>Who gets the last GPU?</h1>
          <p>Three research groups share one GPU for six hours. When an hour disappears, their agents renegotiate without revealing why they need it.</p>
        </div>
        <p className="sim">Simulation. No real GPU is provisioned.</p>
      </header>
      <main>
        <div className="stage" ref={top}>
          {intact && <p className="banner">What-if: Boreal’s checkpoint survives. This is not the PS05 scenario. <button onClick={() => { setIntact(false); restart(false); }}>Return to PS05</button></p>}
          <div className="bar">
            <p className="headline" aria-live="polite">{error ?? (event ? headline(event) : 'Starting the agents…')}</p>
            <div className="controls">
              {error ? <button className="primary" onClick={() => restart(false)}>Try again</button> : (
                <>
                  <button className="primary" onClick={press} disabled={!run}>{playing ? 'Pause' : done ? 'Run again' : at === 0 ? 'Run the failure' : 'Continue'}</button>
                  <button onClick={() => { setPlaying(false); setCursor(Math.max(0, at - 1)); }} disabled={at === 0}>Back</button>
                  <button onClick={() => { setPlaying(false); setCursor(at + 1); }} disabled={!run || done}>Step</button>
                </>
              )}
            </div>
          </div>
          <div className="progress" aria-hidden="true">{run?.log.map((_, i) => <i key={i} className={i <= at ? 'on' : ''} />)}</div>
          {view && <Sheet view={view} />}
          <fieldset className="opener">
            <legend>Who speaks first</legend>
            {AGENTS.map((a) => (
              <label key={a}><input type="radio" name="opener" checked={opener === a} onChange={() => { setOpener(a); restart(false); }} /><span>{NAME[a]}</span></label>
            ))}
            <p>The conversation changes. The outcome should not.</p>
          </fieldset>
        </div>
        <div className="pair">
          <Transcript log={shown} ms={run?.ms ?? 0} />
          <Fairness offer={view?.offer?.score ?? null} decision={settled?.kind === 'settled' ? settled.decision : null} official={!intact} />
        </div>
        <Bench />
        <WhatIf onRun={() => { setIntact(true); restart(true); top.current?.scrollIntoView({ behavior: 'smooth' }); }} />
        <Privacy />
      </main>
      <footer>HackOrbit’27, PS05. Three simulated agents, six slots, no external services.</footer>
    </>
  );
}
