import { OFFLINE_SLOT } from '../domain/scenario';
import type { AgentId, Schedule } from '../domain/types';
import { NAME } from './text';

export interface Segment { start: number; length: number; agent: AgentId }

/** `lockFirst` keeps slot 1 as its own block, so an hour already run never looks negotiable. */
export function segments(schedule: Schedule, lockFirst = false): Segment[] {
  const out: Segment[] = [];
  schedule.forEach((agent, i) => {
    const last = out.at(-1);
    if (agent && last?.agent === agent && last.start + last.length === i + 1 && !(lockFirst && i === 1)) last.length++;
    else if (agent) out.push({ start: i + 1, length: 1, agent });
  });
  return out;
}

interface Props {
  schedule: Schedule;
  offline?: boolean;
  tentative?: boolean;
  ran?: boolean;
  small?: boolean;
  label: string;
}

/** One GPU across six hours. Consecutive slots for the same agent are drawn as one unbroken run. */
export function Track({ schedule, offline, tentative, ran, small, label }: Props) {
  const spoken = schedule.map((o, i) => `slot ${i + 1} ${o ? NAME[o] : offline && i + 1 === OFFLINE_SLOT ? 'offline' : 'open'}`).join(', ');
  return (
    <div className={`track${small ? ' small' : ''}${tentative ? ' tentative' : ''}`} role="img" aria-label={`${label}: ${spoken}`}>
      {schedule.map((_, i) => {
        const dead = offline && i + 1 === OFFLINE_SLOT;
        return <div key={i} className={dead ? 'cell offline' : 'cell'} style={{ gridColumn: i + 1 }}>{dead && <span>Offline</span>}</div>;
      })}
      {segments(schedule, tentative && ran).map((s) => (
        <div key={`${s.agent}${s.start}-${s.length}`} className={`block ${s.agent}${ran && s.start === 1 && s.length === 1 ? ' ran' : ''}`} style={{ gridColumn: `${s.start} / span ${s.length}` }}>
          <b>{NAME[s.agent]}</b>
          {!small && <span>{ran && s.start === 1 && s.length === 1 ? 'Hour 1, already run' : s.length === 1 ? `Hour ${s.start}` : `Hours ${s.start}–${s.start + s.length - 1}`}</span>}
        </div>
      ))}
    </div>
  );
}
