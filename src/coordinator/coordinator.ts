import { LEDGER, OFFLINE_SLOT, ORIGINAL_DISCLOSURES } from '../domain/scenario';
import { AGENTS } from '../domain/types';
import type { AgentId, Disclosures, PublicState, Schedule } from '../domain/types';
import { assess, compareScores, decide, isFeasible } from '../engine/engine';
import type { Candidate, Decision } from '../engine/engine';
import { GateError, gate } from '../protocol/messages';
import type { AgentMessage, AgentRequest } from '../protocol/messages';
import { validate } from '../validator/validator';
import type { Report } from '../validator/validator';

export interface AgentPort {
  request(request: AgentRequest): Promise<unknown>;
}

export type LogEvent =
  | { kind: 'baseline'; result: Candidate; report: Report }
  | { kind: 'slot-used' }
  | { kind: 'slot-offline' }
  | { kind: 'message'; message: AgentMessage; offer: Candidate | null }
  | { kind: 'rejected'; from: AgentId; why: string }
  | { kind: 'challenge'; offer: Candidate }
  | { kind: 'settled'; result: Candidate; decision: Decision }
  | { kind: 'validated'; report: Report };

export interface RunOptions {
  /** Which agent speaks first. The others follow in fixed rotation. */
  opener?: AgentId;
  /** Scenario condition handed to the validator, which does not trust Boreal's disclosure. */
  borealMayPause?: boolean;
}

export const toBookings = (schedule: Schedule) =>
  schedule.flatMap((agent, i) => (agent ? [{ slot: i + 1, agent }] : []));

/** Runs one complete negotiation and returns its append-only log. */
export async function negotiate(ports: Record<AgentId, AgentPort>, options: RunOptions = {}): Promise<LogEvent[]> {
  const { opener = 'atlas', borealMayPause = false } = options;
  const log: LogEvent[] = [];
  const start = AGENTS.indexOf(opener);
  const order = AGENTS.map((_, i) => AGENTS[(start + i) % AGENTS.length]!);

  const original = decide({ committed: [], offline: [], ledger: LEDGER, disclosures: ORIGINAL_DISCLOSURES }).winner;
  log.push({
    kind: 'baseline',
    result: original,
    report: validate(
      { bookings: toBookings(original.schedule), claims: original.levels },
      { afterFailure: false, borealMayPause: true },
    ),
  });
  log.push({ kind: 'slot-used' }, { kind: 'slot-offline' });

  const ask = async (agent: AgentId, request: AgentRequest): Promise<AgentMessage> => {
    // Checked again on arrival: a compromised agent could skip its own gate.
    const message = gate(await ports[agent].request(request));
    if (message.from !== agent) throw new GateError(`${agent} tried to speak as ${message.from}`);
    return message;
  };

  const disclosures = {} as Disclosures;
  for (const agent of order) {
    const message = await ask(agent, { type: 'ANNOUNCE', offline: [OFFLINE_SLOT] });
    if (message.type !== 'DISCLOSE') throw new Error(`${agent} did not disclose its needs`);
    disclosures[agent] = message.needs;
    log.push({ kind: 'message', message, offer: null });
  }

  const state: PublicState = {
    committed: [{ slot: 1, agent: 'atlas' }],
    offline: [OFFLINE_SLOT],
    ledger: LEDGER,
    disclosures,
  };
  const decision = decide(state);

  let standing: Candidate | null = null;
  let settledVoices = 0;
  // Each new standing offer scores strictly fairer than the last, so this loop always ends.
  for (let turn = 0; ; turn++) {
    if (settledVoices >= order.length) {
      if (standing && compareScores(standing.score, decision.winner.score) === 0) break;
      // Agents stopped short of the optimum: the engine reopens the floor with a fairer schedule.
      standing = decision.winner;
      settledVoices = 0;
      log.push({ kind: 'challenge', offer: standing });
    }
    const agent = order[turn % order.length]!;
    let message: AgentMessage;
    try {
      message = await ask(agent, { type: 'TURN', state, standing: standing?.schedule ?? null });
    } catch (error) {
      if (!(error instanceof GateError)) throw error;
      log.push({ kind: 'rejected', from: agent, why: error.message });
      settledVoices++;
      continue;
    }

    if (message.type === 'PROPOSE' || message.type === 'COUNTER') {
      let problem: string | null = null;
      if (!isFeasible(message.schedule, state)) problem = 'The offer breaks a scheduling constraint.';
      const offer = problem ? null : assess(message.schedule, state);
      if (offer && standing && compareScores(offer.score, standing.score) <= 0) problem = 'The offer is not fairer than the one on the table.';
      if (!offer || problem) {
        log.push({ kind: 'rejected', from: agent, why: problem! });
        settledVoices++;
        continue;
      }
      standing = offer;
      settledVoices = 1; // the author already agrees with its own offer
      log.push({ kind: 'message', message, offer });
    } else if (message.type === 'DISCLOSE' || !standing) {
      log.push({ kind: 'rejected', from: agent, why: 'That message is not allowed at this point.' });
      settledVoices++;
    } else {
      settledVoices++;
      log.push({ kind: 'message', message, offer: null });
    }
  }

  log.push({ kind: 'settled', result: standing, decision });
  log.push({
    kind: 'validated',
    report: validate(
      { bookings: toBookings(standing.schedule), claims: standing.levels },
      { afterFailure: true, borealMayPause },
    ),
  });
  return log;
}
