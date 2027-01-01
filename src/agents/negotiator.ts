import { assess, compareScores } from '../engine/engine';
import type { AgentId, Disclosure, PublicState, Schedule } from '../domain/types';
import type { AgentMessage, AgentRequest, RejectReason } from '../protocol/messages';

export type { AgentId, AgentMessage, Disclosure, PublicState, RejectReason, Schedule };

/**
 * What an agent module supplies. Each module owns its constraints, its view of an offer, its
 * objections and its bargaining order. Nothing here decides for it.
 */
export interface Mind {
  id: AgentId;
  /** Runs when a disruption is announced. May inspect private state first. */
  disclose(offline: number[]): Disclosure;
  /** Judges the offer on the table, or opens when there is none. */
  reply(state: PublicState, standing: Schedule | null): AgentMessage;
}

/** Plumbing only: hands a request to the agent that must answer it. */
export function respond(mind: Mind, request: AgentRequest): AgentMessage {
  return request.type === 'ANNOUNCE'
    ? { type: 'DISCLOSE', from: mind.id, needs: mind.disclose(request.offline) }
    : mind.reply(request.state, request.standing);
}

/**
 * Public arithmetic every agent may use to compare two offers by the published rule.
 */
export function isFairer(a: Schedule, b: Schedule, state: PublicState): boolean {
  return compareScores(assess(a, state).score, assess(b, state).score) > 0;
}

/**
 * Turns "these are the slots I want" into a complete offer, by sharing what is left between the
 * other two in the way that scores best. Returns null if the wanted slots are not available.
 *
 * This is a small exhaustive search of its own, over the slots the agent did not ask for. All three
 * agents share it, which is why they often arrive at the same schedule.
 */
export function offerAround(state: PublicState, me: AgentId, wanted: number[]): Schedule | null {
  const start: Schedule = [null, null, null, null, null, null];
  for (const { slot, agent } of state.committed) start[slot - 1] = agent;
  for (const slot of wanted) {
    const holder = start[slot - 1];
    if (state.offline.includes(slot) || (holder !== null && holder !== me)) return null;
    start[slot - 1] = me;
  }
  const others = (Object.keys(state.disclosures) as AgentId[]).filter((a) => a !== me);
  let best = start;
  const fill = (slot: number, draft: Schedule) => {
    if (slot > draft.length) {
      if (isFairer(draft, best, state)) best = draft;
      return;
    }
    fill(slot + 1, draft);
    if (draft[slot - 1] !== null || state.offline.includes(slot)) return;
    for (const other of others) {
      const { windowStart, windowEnd } = state.disclosures[other];
      if (slot >= windowStart && slot <= windowEnd) fill(slot + 1, draft.with(slot - 1, other));
    }
  };
  fill(1, start);
  return best;
}
