import type { LogEvent } from '../coordinator/coordinator';
import type { AgentId } from '../domain/types';

/** The agent whose message is on screen. Null when the event came from anything else. */
export const speakerOf = (e: LogEvent | undefined): AgentId | null =>
  e?.kind === 'message' ? e.message.from : e?.kind === 'rejected' ? e.from : null;

/** Whether the offer on the table is a counteroffer. Display only, read from events that happened. */
export function isCounter(log: LogEvent[]): boolean {
  const table: boolean[] = [];
  for (const e of log) {
    if (e.kind === 'challenge') table.push(false);
    if (e.kind !== 'message') continue;
    if (e.message.type === 'PROPOSE' || e.message.type === 'COUNTER') table.push(e.message.type === 'COUNTER');
    if (e.message.type === 'REJECT') table.pop();
  }
  return table.at(-1) ?? false;
}

/** A short label for one line of the transcript. */
export function tagOf(e: LogEvent): string {
  switch (e.kind) {
    case 'message': return { DISCLOSE: 'Need', PROPOSE: 'Offer', COUNTER: 'Counteroffer', ACCEPT: 'Accepts', CONCEDE: 'Concedes', REJECT: 'Objects' }[e.message.type];
    case 'rejected': return 'Refused';
    case 'boreal-rule': return 'Event';
    case 'validated': return 'Validator';
    default: return 'Engine';
  }
}

export const scrollBehavior = (): ScrollBehavior =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
