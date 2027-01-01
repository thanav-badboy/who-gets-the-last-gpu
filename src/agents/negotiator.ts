import { compareScores, enumerate, slotsOf } from '../engine/engine';
import type { AgentId, Disclosure } from '../domain/types';
import type { AgentMessage, AgentRequest } from '../protocol/messages';

/**
 * What an agent module supplies. Private state lives in the module's closure; only these two
 * functions can read it, and the coordinator can call neither of them directly.
 */
export interface Mind {
  id: AgentId;
  /** Runs when a disruption is announced. May inspect private state first. */
  disclose(offline: number[]): Disclosure;
  /** How much this agent privately values holding these slots. Never transmitted. */
  value(slots: number[]): number;
}

/**
 * Self-interested turn policy. An agent argues only for itself, but the public rule is that a
 * counteroffer must score strictly fairer, so selfish counters can only push the score upward.
 */
export function respond(mind: Mind, request: AgentRequest): AgentMessage {
  const from = mind.id;
  if (request.type === 'ANNOUNCE') return { type: 'DISCLOSE', from, needs: mind.disclose(request.offline) };

  const { state, standing } = request;
  const worth = (schedule: (AgentId | null)[]) => mind.value(slotsOf(schedule, from));
  // enumerate() is fairest-first and the sort is stable, so ties in own value go to the fairer schedule.
  const options = enumerate(state).sort((a, b) => worth(b.schedule) - worth(a.schedule));
  const favourite = options[0]!;
  if (!standing) return { type: 'PROPOSE', from, schedule: favourite.schedule, reason: 'BEST_FOR_ME' };

  const mine = worth(standing);
  if (mine >= worth(favourite.schedule)) return { type: 'ACCEPT', from, reason: 'MY_BEST_RESULT' };

  const current = enumerate(state).find((c) => c.schedule.join() === standing.join());
  const counter = options.find(
    (c) => worth(c.schedule) > mine && (!current || compareScores(c.score, current.score) > 0),
  );
  return counter
    ? { type: 'COUNTER', from, schedule: counter.schedule, reason: 'FAIRER_AND_BETTER_FOR_ME' }
    : { type: 'CONCEDE', from, reason: 'NO_FAIRER_ALTERNATIVE' };
}
