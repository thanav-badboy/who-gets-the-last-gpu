import type { Choice } from '../agents/advisor';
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
  /** Who picked the last move, when something other than the agent's own rules was consulted. */
  lastChoice?(): Choice | null;
}

export type LogEvent =
  | { kind: 'baseline'; result: Candidate; report: Report }
  | { kind: 'slot-used' }
  | { kind: 'slot-offline' }
  /** Narration for the audience. Agents never receive the log, so the other two do not learn this. */
  | { kind: 'boreal-rule'; mayPause: boolean }
  /** `choice` is a label for the audience. Nothing below reads it. */
  | { kind: 'message'; message: AgentMessage; offer: Candidate | null; choice?: Choice }
  | { kind: 'rejected'; from: AgentId; why: string; choice?: Choice }
  | { kind: 'round-limit'; turns: number }
  /** The engine puts its own schedule forward, and why it had to. */
  | { kind: 'challenge'; offer: Candidate; because: 'no-agreement' | 'less-fair' | 'infeasible' }
  /** Talks are over. This is a candidate result only: nothing is final until `validated` passes. */
  | { kind: 'settled'; result: Candidate; decision: Decision; /** 'agents' only if all three validly agreed. */ by: 'agents' | 'engine' }
  | { kind: 'validated'; result: Candidate; report: Report };

export interface RunOptions {
  /** Which agent speaks first. The others follow in fixed rotation. */
  opener?: AgentId;
  /** Scenario condition handed to the validator, which does not trust Boreal's disclosure. */
  borealMayPause?: boolean;
}

/** Ordinary talks need three to five turns. This stops agents that never agree. */
export const MAX_TURNS = 24;

export const toBookings = (schedule: Schedule) =>
  schedule.flatMap((agent, i) => (agent ? [{ slot: i + 1, agent }] : []));

/** The original plan, derived from the original rules and checked before anyone sees it. */
export function deriveBaseline(): { result: Candidate; report: Report } {
  const result = decide({ committed: [], offline: [], ledger: LEDGER, disclosures: ORIGINAL_DISCLOSURES }).winner;
  const report = validate(
    { bookings: toBookings(result.schedule), claims: result.levels },
    { afterFailure: false, borealMayPause: true },
  );
  if (!report.valid) throw new Error('The derived baseline failed validation.');
  return { result, report };
}

/** An offer on the table, and the one it replaced in case it has to be struck out. */
interface Tabled { offer: Candidate; author: AgentId; previous: Tabled | null }

/** Runs one complete negotiation and returns its append-only log. */
export async function negotiate(ports: Record<AgentId, AgentPort>, options: RunOptions = {}): Promise<LogEvent[]> {
  const { opener = 'atlas', borealMayPause = false } = options;
  const start = AGENTS.indexOf(opener);
  const order = AGENTS.map((_, i) => AGENTS[(start + i) % AGENTS.length]!);
  const log: LogEvent[] = [
    { kind: 'baseline', ...deriveBaseline() },
    { kind: 'slot-used' },
    { kind: 'slot-offline' },
    { kind: 'boreal-rule', mayPause: borealMayPause },
  ];
  const record = (message: AgentMessage, offer: Candidate | null) => {
    const choice = ports[message.from].lastChoice?.();
    log.push({ kind: 'message', message, offer, ...(choice && { choice }) });
  };
  const refuse = (from: AgentId, why: string) => {
    const choice = ports[from].lastChoice?.();
    log.push({ kind: 'rejected', from, why, ...(choice && { choice }) });
  };

  const ask = async (agent: AgentId, request: AgentRequest): Promise<AgentMessage> => {
    // Checked again on arrival: a compromised agent could skip its own gate.
    const message = gate(await ports[agent].request(request));
    if (message.from !== agent) throw new GateError(`${agent} tried to speak as ${message.from}`);
    return message;
  };

  const committed: PublicState['committed'] = [{ slot: 1, agent: 'atlas' }];
  const disclosures = {} as Disclosures;
  for (const agent of order) {
    const message = await ask(agent, { type: 'ANNOUNCE', offline: [OFFLINE_SLOT] });
    if (message.type !== 'DISCLOSE') throw new Error(`${agent} did not disclose its needs`);
    const { windowStart, windowEnd } = message.needs;
    if (committed.some((c) => c.agent === agent && (c.slot < windowStart || c.slot > windowEnd))) {
      throw new Error(`The needs stated by ${agent} contradict a slot it has already run.`);
    }
    disclosures[agent] = message.needs;
    record(message, null);
  }
  const state: PublicState = { committed, offline: [OFFLINE_SLOT], ledger: LEDGER, disclosures };

  // --- Talks. The agents judge offers themselves; the engine's search is not consulted here. ---
  let standing = null as Tabled | null;
  const struck = new Set<string>();
  let quiet = 0; // turns in a row without a new offer, whether valid or refused. Only ends the talks.
  let consent = new Set<AgentId>(); // who has validly agreed to the offer now on the table
  let turn = 0;
  for (; turn < MAX_TURNS && quiet < order.length; turn++) {
    const agent = order[turn % order.length]!;
    let message: AgentMessage;
    try {
      message = await ask(agent, { type: 'TURN', state, standing: standing?.offer.schedule ?? null });
    } catch (error) {
      if (!(error instanceof GateError)) throw error;
      refuse(agent, error.message);
      consent.delete(agent);
      quiet++;
      continue;
    }

    if (message.type === 'PROPOSE' || message.type === 'COUNTER') {
      const offer = assess(message.schedule, state);
      if (struck.has(message.schedule.join())) {
        refuse(agent, 'That offer was already struck out.');
        consent.delete(agent);
        quiet++;
      } else if (standing && compareScores(offer.score, standing.offer.score) <= 0) {
        refuse(agent, 'The offer is not fairer than the one on the table.');
        consent.delete(agent);
        quiet++;
      } else {
        standing = { offer, author: agent, previous: standing };
        quiet = 1;
        consent = new Set([agent]); // making an offer is agreeing to it; everyone else starts again
        record(message, offer);
      }
    } else if (message.type === 'DISCLOSE' || !standing) {
      refuse(agent, 'That message is not allowed at this point.');
      consent.delete(agent);
      quiet++;
    } else if (message.type === 'REJECT') {
      // An objection must be true, otherwise one agent could veto everything.
      if (isFeasible(standing.offer.schedule, state)) {
        refuse(agent, 'Its objection does not hold: the offer is feasible.');
        consent.delete(agent);
        quiet++;
      } else {
        record(message, null);
        log.push({ kind: 'rejected', from: standing.author, why: 'Its offer cannot be scheduled and is struck out.' });
        struck.add(standing.offer.schedule.join());
        standing = standing.previous;
        quiet = 0;
        consent = new Set();
      }
    } else {
      quiet++;
      consent.add(agent);
      record(message, null);
    }
  }
  if (quiet < order.length) log.push({ kind: 'round-limit', turns: turn });

  // --- Authority. Only now does the engine search, to confirm or overrule what the agents agreed. ---
  const decision = decide(state);
  const agreed = standing && consent.size === order.length ? standing.offer : null;
  const because = !agreed ? 'no-agreement'
    : !isFeasible(agreed.schedule, state) ? 'infeasible'
    : compareScores(agreed.score, decision.winner.score) < 0 ? 'less-fair'
    : null;
  let result = decision.winner;
  let by: 'agents' | 'engine' = 'engine';
  if (agreed && !because) {
    result = agreed;
    by = 'agents';
  } else if (because) {
    log.push({ kind: 'challenge', offer: result, because });
    for (const agent of order) {
      try {
        const message = await ask(agent, { type: 'TURN', state, standing: result.schedule });
        if (message.type === 'ACCEPT' || message.type === 'CONCEDE') record(message, null);
        else refuse(agent, 'The engine’s schedule is final, so this reply has no effect.');
      } catch (error) {
        if (!(error instanceof GateError)) throw error;
        refuse(agent, error.message);
      }
    }
  }

  log.push({ kind: 'settled', result, decision, by });
  const report = validate(
    { bookings: toBookings(result.schedule), claims: result.levels },
    { afterFailure: true, borealMayPause },
  );
  log.push({ kind: 'validated', result, report });
  return log;
}
