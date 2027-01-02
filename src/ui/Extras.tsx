import { useMemo, useState } from 'react';
import { AGENTS } from '../domain/types';
import { gate } from '../protocol/messages';
import { Track } from './Track';
import { compareCheckpoints } from './comparison';
import { LEVEL, NAME, explain, scoreText } from './text';

/** Set by vite.config.ts at build time. */
declare const __NEMOTRON_CONFIGURED__: boolean;

/** Mounted only after a validated run, so nothing here is solved or shown before then. */
function Comparison() {
  const cases = useMemo(() => compareCheckpoints(), []);
  if (!cases) return <p className="empty">The validator rejected one of these scenarios, so neither is shown.</p>;
  return (
    <div className="cases">
      {cases.map(({ title, note, decision }) => (
        <article key={title}>
          <h3>{title}</h3><p>{note}</p>
          <Track small offline schedule={decision.winner.schedule} label={title} />
          <dl>{AGENTS.map((a) => <div key={a}><dt>{NAME[a]}</dt><dd className={`level ${decision.winner.levels[a]}`}>{LEVEL[decision.winner.levels[a]]}</dd></div>)}</dl>
          <p className="fine">Validated. Score ({scoreText(decision.winner.score)}). {explain(decision)}</p>
        </article>
      ))}
    </div>
  );
}

export function WhatIf({ onRun, validated }: { onRun: () => void; validated: boolean }) {
  return (
    <section className="whatif" aria-labelledby="whatif">
      <div className="intro">
        <h2 id="whatif">What if Boreal’s checkpoint had survived?</h2>
        <p>Slot 4 still fails. The only difference is whether Boreal can resume from its checkpoint.</p>
        <button className="ghost" onClick={onRun}>Negotiate with the checkpoint intact</button>
      </div>
      {validated ? <Comparison /> : <p className="empty">The comparison appears once a run above passes validation.</p>}
    </section>
  );
}

const LEAK = { type: 'CONCEDE', from: 'boreal', reason: 'NO_FAIRER_ALTERNATIVE', note: 'Our checkpoint is corrupted, please keep this quiet.' };

export function Privacy() {
  const [blocked, setBlocked] = useState<string | null>(null);
  const attempt = () => {
    try {
      gate(LEAK);
      setBlocked('The message got through. This should not happen.');
    } catch (e) {
      setBlocked(`Blocked: ${(e as Error).message}.`);
    }
  };
  return (
    <section className="privacy" aria-labelledby="privacy">
      <div className="intro">
        <h2 id="privacy">What the agents never tell each other</h2>
        <p>Each agent runs in its own worker. Every message is rebuilt from a fixed list of permitted fields, and none of them accepts free text.</p>
      </div>
      <div className="sides">
        <div><h3>Shared between agents</h3><ul><li>Usable slots, and how many give each result</li><li>Whether a full run must be consecutive</li><li>Offers, with a fixed reason code</li></ul></div>
        <div><h3>Withheld from the other agents</h3><ul><li>Research notes</li><li>Why a requirement changed</li><li>Which slots it would settle for next</li></ul></div>
        <div className="leak">
          <h3>Attach a note to a message</h3>
          <pre>{JSON.stringify(LEAK, null, 1)}</pre>
          <button onClick={attempt}>Send it through the gate</button>
          <p aria-live="polite" className="outcome">{blocked}</p>
        </div>
      </div>
      <div className="candour">
        <h3>Not hidden from you</h3>
        <p>The research notes are invented for this demo, and anyone can read them in this page’s code. You are also told about Boreal’s checkpoint, because this page sets it. The separation shown here is between the agents.</p>
        <p>It limits what agents share. It is not cryptography, and it assumes agents state their needs truthfully.</p>
        <p>{__NEMOTRON_CONFIGURED__
          ? 'If you choose Nemotron, each real choice is sent to NVIDIA straight away, before you press Run.'
          : 'Nemotron, an optional NVIDIA model, is not available in this build, so nothing is sent to NVIDIA. In a build that offers it, choosing it would send each real choice to NVIDIA straight away, before you press Run.'} That includes who is speaking, the offer on the table, the possible moves and their results, the fairness rule and each group’s past shortfalls. Notes, stated needs and the checkpoint are not sent, but the results can hint at whether Boreal needs consecutive slots.</p>
      </div>
    </section>
  );
}
