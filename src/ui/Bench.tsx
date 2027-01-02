import { useState } from 'react';
import { AGENTS } from '../domain/types';
import type { AgentId, Level } from '../domain/types';
import { validate } from '../validator/validator';
import { Seal } from './Seal';
import { LEVEL, NAME } from './text';

type Claims = Record<AgentId, Level>;
interface Draft { cells: AgentId[][]; claims: Claims }

const A = 'atlas', B = 'boreal', C = 'cobalt';
const claims = (atlas: Level, boreal: Level, cobalt: Level): Claims => ({ atlas, boreal, cobalt });
const PRESETS: { name: string; draft: Draft }[] = [
  { name: 'The correct allocation', draft: { cells: [[A], [B], [B], [], [C], [C]], claims: claims('limited', 'full', 'full') } },
  { name: 'Call Atlas full', draft: { cells: [[A], [B], [B], [], [C], [C]], claims: claims('full', 'full', 'full') } },
  { name: 'Replay the original plan', draft: { cells: [[A], [A], [B], [B], [C], [C]], claims: claims('full', 'full', 'full') } },
  { name: 'Split Boreal’s run', draft: { cells: [[A], [A], [B], [], [B], [C]], claims: claims('full', 'full', 'limited') } },
  { name: 'Take slot 1 back', draft: { cells: [[], [B], [B], [], [C], [C]], claims: claims('none', 'full', 'full') } },
  { name: 'Double-book slot 2', draft: { cells: [[A], [A, B], [B], [], [C], [C]], claims: claims('full', 'full', 'full') } },
  { name: 'Less fair option', draft: { cells: [[A], [A], [B], [], [C], [C]], claims: claims('full', 'limited', 'full') } },
];
const LEVELS: Level[] = ['none', 'limited', 'full'];

export function Bench() {
  const [draft, setDraft] = useState<Draft>(PRESETS[0]!.draft);
  const report = validate(
    { bookings: draft.cells.flatMap((owners, i) => owners.map((agent) => ({ slot: i + 1, agent }))), claims: draft.claims },
    { afterFailure: true, borealMayPause: false },
  );
  const cycle = (slot: number) =>
    setDraft((d) => {
      const owner = d.cells[slot]!.at(-1);
      const next = owner ? AGENTS[AGENTS.indexOf(owner) + 1] : AGENTS[0];
      return { ...d, cells: d.cells.map((c, i) => (i === slot ? (next ? [next] : []) : c)) };
    });
  const same = (d: Draft) => JSON.stringify(d) === JSON.stringify(draft);

  return (
    <section className="bench" aria-labelledby="bench">
      <div className="intro">
        <h2 id="bench">Try to get a bad schedule past the validator</h2>
        <p>The validator shares no code with the engine and keeps its own copy of the rules. Load a tampered schedule, or select any slot to change who holds it. This section always uses the PS05 rules, whichever scenario is playing above.</p>
      </div>
      <div className="presets" role="group" aria-label="Schedules to submit">
        {PRESETS.map((p) => <button key={p.name} aria-pressed={same(p.draft)} onClick={() => setDraft(p.draft)}>{p.name}</button>)}
      </div>
      <div className="bench-body">
        <div>
          <div className="edit">
            {draft.cells.map((owners, i) => (
              <button key={i} onClick={() => cycle(i)} aria-label={`Slot ${i + 1}: ${owners.map((o) => NAME[o]).join(' and ') || 'empty'}. Change holder`}>
                <small>{i + 1}</small>
                {owners.length ? owners.map((o) => <span key={o} className={`block ${o}`}>{NAME[o]}</span>) : <span className="none">Empty</span>}
              </button>
            ))}
          </div>
          <div className="claims">
            {AGENTS.map((a) => (
              <label key={a}><span><i className={`key ${a}`} />{NAME[a]} stated as</span>
                <select value={draft.claims[a]} onChange={(e) => setDraft({ ...draft, claims: { ...draft.claims, [a]: e.target.value as Level } })}>
                  {LEVELS.map((l) => <option key={l} value={l}>{LEVEL[l]}</option>)}
                </select>
              </label>
            ))}
          </div>
        </div>
        <div className={`verdict ${report.valid ? 'ok' : 'bad'}`}>
          <div className="moment">
            <Seal pass={report.valid} />
            <div>
              <h3 aria-live="polite">{report.valid ? 'Accepted' : 'Rejected'}</h3>
              <p className="proof">{report.valid ? `All ${report.checks.length} checks pass for this simulated schedule.` : `Failed ${report.checks.filter((c) => c.status === 'fail').length} of ${report.checks.length} checks.`}</p>
            </div>
          </div>
          <ul>
            {report.checks.map((c) => (
              <li key={c.id} className={c.status}><b>{c.label}<span>{c.status === 'pass' ? 'Pass' : c.status === 'fail' ? 'Fail' : 'Not run'}</span></b>{c.status !== 'pass' && <p>{c.detail}</p>}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
