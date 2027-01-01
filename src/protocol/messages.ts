import { AGENTS, SLOT_COUNT } from '../domain/types';
import type { AgentId, Disclosure, PublicState, Schedule } from '../domain/types';

export const REASONS = {
  PROPOSE: ['BEST_FOR_ME', 'FAIRER_FOR_ALL'],
  COUNTER: ['FAIRER_AND_BETTER_FOR_ME'],
  ACCEPT: ['MY_BEST_RESULT'],
  CONCEDE: ['NO_FAIRER_ALTERNATIVE', 'CHOOSES_TO_YIELD'],
  REJECT: ['SLOT_OFFLINE', 'PAST_RUN_CHANGED', 'OUTSIDE_WINDOW'],
} as const;

/** Why an agent says an offer cannot happen. The coordinator checks the objection before acting on it. */
export type RejectReason = (typeof REASONS.REJECT)[number];

export type AgentMessage =
  | { type: 'DISCLOSE'; from: AgentId; needs: Disclosure }
  | { type: 'PROPOSE'; from: AgentId; schedule: Schedule; reason: (typeof REASONS.PROPOSE)[number] }
  | { type: 'COUNTER'; from: AgentId; schedule: Schedule; reason: 'FAIRER_AND_BETTER_FOR_ME' }
  | { type: 'ACCEPT'; from: AgentId; reason: 'MY_BEST_RESULT' }
  | { type: 'CONCEDE'; from: AgentId; reason: (typeof REASONS.CONCEDE)[number] }
  | { type: 'REJECT'; from: AgentId; reason: RejectReason };

/** What the coordinator sends to an agent. Public facts only. */
export type AgentRequest =
  | { type: 'ANNOUNCE'; offline: number[] }
  | { type: 'TURN'; state: PublicState; standing: Schedule | null };

export class GateError extends Error {
  override name = 'GateError';
}

type Bag = Record<string, unknown>;

/** Exact key match: an unexpected field is an error, never silently dropped. */
function exact(value: unknown, keys: string[], where: string): Bag {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new GateError(`${where} is not an object`);
  // Do not echo the field name: it is agent-controlled text and would itself be a leak.
  if (Reflect.ownKeys(value).some((k) => typeof k !== 'string' || !keys.includes(k))) throw new GateError(`${where} has a field that is not permitted`);
  const missing = keys.find((k) => !(k in value));
  if (missing) throw new GateError(`${where} is missing "${missing}"`);
  return value as Bag;
}

function int(v: unknown, lo: number, hi: number, where: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw new GateError(`${where} must be a whole number from ${lo} to ${hi}`);
  return v;
}

function code<T extends string>(allowed: readonly T[], v: unknown): T {
  const found = allowed.find((r) => r === v);
  if (!found) throw new GateError('reason is not a permitted code');
  return found;
}

function agentId(v: unknown, where: string): AgentId {
  const found = AGENTS.find((a) => a === v);
  if (!found) throw new GateError(`${where} is not a known agent`);
  return found;
}

function schedule(v: unknown): Schedule {
  if (!Array.isArray(v) || v.length !== SLOT_COUNT) throw new GateError('schedule must list six slots');
  return Array.from(v, (o, i) => (o === null ? null : agentId(o, `schedule slot ${i + 1}`)));
}

/**
 * The only way out of an agent. Allowlists every field and value, and rebuilds the message from
 * scratch so nothing from the original object survives. No field accepts free text.
 */
export function gate(raw: unknown): AgentMessage {
  const type = (raw as Bag | null)?.type;
  switch (type) {
    case 'DISCLOSE': {
      const m = exact(raw, ['type', 'from', 'needs'], 'message');
      const n = exact(m.needs, ['windowStart', 'windowEnd', 'slotsForLimited', 'slotsForFull', 'fullNeedsConsecutive'], 'needs');
      if (typeof n.fullNeedsConsecutive !== 'boolean') throw new GateError('fullNeedsConsecutive must be true or false');
      const windowStart = int(n.windowStart, 1, SLOT_COUNT, 'windowStart');
      return {
        type,
        from: agentId(m.from, 'from'),
        needs: {
          windowStart,
          windowEnd: int(n.windowEnd, windowStart, SLOT_COUNT, 'windowEnd'),
          slotsForLimited: int(n.slotsForLimited, 1, SLOT_COUNT, 'slotsForLimited'),
          slotsForFull: int(n.slotsForFull, 1, SLOT_COUNT, 'slotsForFull'),
          fullNeedsConsecutive: n.fullNeedsConsecutive,
        },
      };
    }
    case 'PROPOSE':
    case 'COUNTER': {
      const m = exact(raw, ['type', 'from', 'schedule', 'reason'], 'message');
      const base = { from: agentId(m.from, 'from'), schedule: schedule(m.schedule) };
      return type === 'PROPOSE'
        ? { type, ...base, reason: code(REASONS.PROPOSE, m.reason) }
        : { type, ...base, reason: code(REASONS.COUNTER, m.reason) };
    }
    case 'ACCEPT':
    case 'CONCEDE': {
      const m = exact(raw, ['type', 'from', 'reason'], 'message');
      const from = agentId(m.from, 'from');
      return type === 'ACCEPT'
        ? { type, from, reason: code(REASONS.ACCEPT, m.reason) }
        : { type, from, reason: code(REASONS.CONCEDE, m.reason) };
    }
    case 'REJECT': {
      const m = exact(raw, ['type', 'from', 'reason'], 'message');
      return { type, from: agentId(m.from, 'from'), reason: code(REASONS.REJECT, m.reason) };
    }
    default:
      throw new GateError('message type is not permitted');
  }
}
