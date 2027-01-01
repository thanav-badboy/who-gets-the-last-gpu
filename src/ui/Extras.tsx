import { useMemo, useState } from 'react';
import { LEDGER, OFFLINE_SLOT, ORIGINAL_DISCLOSURES } from '../domain/scenario';
import { AGENTS } from '../domain/types';
import { decide } from '../engine/engine';
import { gate } from '../protocol/messages';
import { Track } from './Track';
import { LEVEL, NAME, explain, scoreText } from './text';

const solve = (fullNeedsConsecutive: boolean) =>
  decide({
    committed: [{ slot: 1, agent: 'atlas' }], offline: [OFFLINE_SLOT], ledger: LEDGER,
    disclosures: { ...ORIGINAL_DISCLOSURES, boreal: { ...ORIGINAL_DISCLOSURES.boreal, fullNeedsConsecutive } },
  });

export function WhatIf({ onRun }: { onRun: () => void }) {
  const cases = useMemo(() => [
    { title: 'Checkpoint corrupted', note: 'The PS05 scenario. Boreal needs two consecutive slots.', d: solve(true) },
    { title: 'Checkpoint intact', note: 'What-if only. Boreal could pause and resume.', d: solve(false) },
  ], []);
  return (
    <section className="whatif" aria-labelledby="whatif">
      <div className="intro">
        <h2 id="whatif">One corrupted file changes who loses out</h2>
        <p>Slot 4 fails in both cases. The only difference is whether Boreal can resume from its checkpoint.</p>
        <button className="ghost" onClick={onRun}>Negotiate with the checkpoint intact</button>
      </div>
      <div className="cases">
        {cases.map(({ title, note, d }) => (
          <article key={title}>
            <h3>{title}</h3><p>{note}</p>
            <Track small offline schedule={d.winner.schedule} label={title} />
            <dl>{AGENTS.map((a) => <div key={a}><dt>{NAME[a]}</dt><dd className={`level ${d.winner.levels[a]}`}>{LEVEL[d.winner.levels[a]]}</dd></div>)}</dl>
            <p className="fine">Score ({scoreText(d.winner.score)}). {explain(d)}</p>
          </article>
        ))}
      </div>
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
        <h2 id="privacy">What the agents never say</h2>
        <p>Each agent runs in its own worker. Every message is rebuilt from a fixed list of permitted fields, and none of them accepts free text.</p>
      </div>
      <div className="sides">
        <div><h3>Shared</h3><ul><li>Usable slots, and how many give each result</li><li>Whether a full run must be consecutive</li><li>Offers, with a fixed reason code</li></ul></div>
        <div><h3>Kept inside the agent</h3><ul><li>Research notes</li><li>Why a requirement changed</li><li>How much each result is worth to it</li></ul></div>
        <div className="leak">
          <h3>Attach a note to a message</h3>
          <pre>{JSON.stringify(LEAK, null, 1)}</pre>
          <button onClick={attempt}>Send it through the gate</button>
          <p aria-live="polite" className="outcome">{blocked}</p>
        </div>
      </div>
      <p className="fine">This is data minimisation, not cryptography. The sample notes ship with this page’s code, and agents are assumed to state their needs truthfully.</p>
    </section>
  );
}
