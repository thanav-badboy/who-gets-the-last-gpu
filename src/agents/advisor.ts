import type { AgentPort } from '../coordinator/coordinator';
import { AGENTS } from '../domain/types';
import type { AgentId, Level, PublicState, Schedule } from '../domain/types';
import { assess, compareScores, isFeasible } from '../engine/engine';
import type { Candidate } from '../engine/engine';
import { GateError, gate } from '../protocol/messages';
import type { AgentMessage } from '../protocol/messages';
import { offerAround } from './negotiator';

/** Why a request did not produce a pick. Each one names something that really happened. */
export type Why =
  /** Not configured on the server. Nothing went to NVIDIA. */
  | 'off'
  /** This site's route refused the request. Nothing went to NVIDIA. */
  | 'bad-request'
  /** This site's own rate limit. Nothing went to NVIDIA. */
  | 'site-limit'
  /** This site's route is missing, broken or out of reach. */
  | 'no-route'
  /** NVIDIA's rate limit. */
  | 'busy'
  /** NVIDIA replied with any other HTTP error. */
  | 'http-error'
  /** The server could not connect to NVIDIA. */
  | 'unavailable'
  /** No complete reply in time. */
  | 'timeout'
  /** A reply arrived, but it was not one of the options. */
  | 'invalid';

/** What an agent's choice is really between. */
export type Nature =
  /** More for the agent, or a fairer schedule. */
  | 'trade-off'
  /** The agent gets the same either way, but one offer is fairer. Not a trade-off. */
  | 'fairness'
  /** Press a better and fairer counteroffer, or cooperate by giving way, which gains the agent nothing. */
  | 'yield';

/** Who picked a move. `options` counts the moves that were really available. */
export type Choice =
  | { kind: 'forced' }
  | { kind: 'picked'; by: 'nemotron' | 'simulated'; options: number; nature: Nature[]; sameAsRules: boolean }
  | { kind: 'fallback'; why: Why; options: number; nature: Nature[] }
  /** No request was sent: an earlier one in this run failed, or the run's waiting time was used up. */
  | { kind: 'not-asked'; because: 'failed' | 'budget'; options: number; nature: Nature[] };

/**
 * All the page sends to this site's server: public offers and their results. Before asking NVIDIA,
 * the server adds the fairness rule and each group's past shortfalls. Needs, notes and reasons are
 * never included, although results can hint at a need.
 */
export interface Question {
  agent: AgentId;
  standing: Schedule | null;
  options: { move: 'offer' | 'yield'; schedule: Schedule; levels: Record<AgentId, Level> }[];
}
export type Ask = (question: Question, ms: number, stop?: AbortSignal) => Promise<unknown>;

export class AdviceError extends Error {
  constructor(readonly why: Why) { super(why); }
}

const CALL_MS = 5000;
/** Waiting for Nemotron may add this much to a whole run, however many choices come up. */
export const RUN_MS = 12000;

/** The reasons the server may report. The others are worked out here. */
const REPORTED: Why[] = ['off', 'bad-request', 'busy', 'http-error', 'unavailable', 'timeout', 'invalid'];
const RANK: Record<Level, number> = { none: 0, limited: 1, full: 2 };

/**
 * The moves an agent could make, always including the one its rules chose. An alternative offer is
 * listed only if no other offer beats it, meaning at least as good for the agent, at least as fair,
 * and better in one of the two. The rules' own move is kept even when it is beaten. Giving way is
 * listed beside any counteroffer: it is a decision to cooperate, and gains the agent nothing.
 * If the rules accept, concede or object, there is nothing to choose between.
 */
export function legalMoves(state: PublicState, standing: Schedule | null, rule: AgentMessage): AgentMessage[] {
  if (rule.type !== 'PROPOSE' && rule.type !== 'COUNTER') return [rule];
  const me = rule.from;
  const { windowStart, windowEnd } = state.disclosures[me];
  const ran = state.committed.filter((c) => c.agent === me).map((c) => c.slot);
  const open = [1, 2, 3, 4, 5, 6].filter((s) => s >= windowStart && s <= windowEnd && !state.offline.includes(s) && !state.committed.some((c) => c.slot === s));
  const wanted = [[], ...open.map((s) => [s]), ...open.flatMap((a, i) => open.slice(i + 1).map((b) => [a, b]))]
    .map((w) => [...ran, ...w]).filter((w) => w.length > 0);

  const current = standing && assess(standing, state);
  const offers = new Map<string, Candidate>();
  for (const slots of wanted) {
    const schedule = offerAround(state, me, slots);
    if (!schedule || !isFeasible(schedule, state)) continue;
    const c = assess(schedule, state);
    if (current && (RANK[c.levels[me]] <= RANK[current.levels[me]] || compareScores(c.score, current.score) <= 0)) continue;
    offers.set(schedule.join(), c);
  }
  const all = [...offers.values()];
  const gain = (x: Candidate, y: Candidate) => RANK[x.levels[me]] - RANK[y.levels[me]];
  const beaten = (c: Candidate) => all.some((o) => gain(o, c) >= 0 && compareScores(o.score, c.score) >= 0 && (gain(o, c) > 0 || compareScores(o.score, c.score) > 0));
  const best = Math.max(...all.map((c) => RANK[c.levels[me]]));

  const moves: AgentMessage[] = [rule];
  for (const c of all) {
    if (beaten(c) || c.schedule.join() === rule.schedule.join()) continue;
    moves.push(standing
      ? { type: 'COUNTER', from: me, schedule: c.schedule, reason: 'FAIRER_AND_BETTER_FOR_ME' }
      : { type: 'PROPOSE', from: me, schedule: c.schedule, reason: RANK[c.levels[me]] === best ? 'BEST_FOR_ME' : 'FAIRER_FOR_ALL' });
  }
  if (standing) moves.push({ type: 'CONCEDE', from: me, reason: 'CHOOSES_TO_YIELD' });
  return moves;
}

/** Names what the listed moves differ in, so a choice is never described as more than it is. */
export function natureOf(state: PublicState, me: AgentId, moves: AgentMessage[]): Nature[] {
  const offers = moves.flatMap((m) => ('schedule' in m ? [assess(m.schedule, state)] : []));
  const some = (test: (gain: number, fairer: number) => boolean) =>
    offers.some((x) => offers.some((y) => test(RANK[x.levels[me]] - RANK[y.levels[me]], compareScores(x.score, y.score))));
  const nature: Nature[] = [];
  if (some((gain, fairer) => gain > 0 && fairer < 0)) nature.push('trade-off');
  if (some((gain, fairer) => gain === 0 && fairer > 0)) nature.push('fairness');
  if (moves.some((m) => m.type === 'CONCEDE')) nature.push('yield');
  return nature;
}

/** Sends the question to this site's own server, which holds the key. */
export const askServer: Ask = async (question, ms, stop) => {
  const late = AbortSignal.timeout(ms);
  try {
    const r = await fetch('/api/agent-move', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(question),
      signal: stop ? AbortSignal.any([late, stop]) : late,
    });
    const text = await r.text(); // Kept apart from parsing, so a reply cut off by the time limit counts as late.
    let body: { error?: unknown } | null = null;
    try { body = JSON.parse(text); } catch { /* Not JSON: handled below. */ }
    if (r.ok) return body;
    throw new AdviceError(REPORTED.find((w) => w === body?.error) ?? (r.status === 429 ? 'site-limit' : 'no-route'));
  } catch (error) {
    if (error instanceof AdviceError) throw error;
    throw new AdviceError(late.aborted ? 'timeout' : 'no-route');
  }
};

/**
 * Lets Nemotron pick among each agent's legal moves. The agents still answer first, so their own
 * choice is ready if anything goes wrong, and after one failure the rules finish the run.
 */
export function advise(ports: Record<AgentId, AgentPort>, ask: Ask = askServer, stop?: AbortSignal): Record<AgentId, AgentPort> {
  let failed = false;
  let left = RUN_MS;

  const wrap = (id: AgentId, port: AgentPort): AgentPort => {
    let choice: Choice | null = null;
    return {
      lastChoice: () => choice,
      async request(request) {
        choice = null;
        const raw = await port.request(request);
        if (request.type !== 'TURN') return raw;
        let rule: AgentMessage;
        try {
          rule = gate(raw);
        } catch (error) {
          if (error instanceof GateError) return raw; // The coordinator refuses it, as it would without advice.
          throw error;
        }
        if (rule.from !== id) return raw;

        const { state, standing } = request;
        const moves: AgentMessage[] = [];
        for (const move of legalMoves(state, standing, rule)) {
          // Each alternative offer must also survive the agent's own, separate feasibility check.
          if (move !== rule && 'schedule' in move && gate(await port.request({ type: 'TURN', state, standing: move.schedule })).type === 'REJECT') continue;
          moves.push(move);
        }
        const options = moves.length;
        if (options < 2) { choice = { kind: 'forced' }; return rule; }
        const nature = natureOf(state, id, moves);
        if (failed || left <= 0) { choice = { kind: 'not-asked', because: failed ? 'failed' : 'budget', options, nature }; return rule; }

        // A fixed order that does not reveal which move the rules prefer.
        const listed = moves
          .map((move) => ({ move, schedule: 'schedule' in move ? move.schedule : standing! }))
          .sort((a, b) => (a.schedule.join() < b.schedule.join() ? -1 : 1));
        const question: Question = {
          agent: id,
          standing,
          options: listed.map(({ move, schedule }) => ({ move: move.type === 'CONCEDE' ? 'yield' : 'offer', schedule, levels: assess(schedule, state).levels })),
        };
        const began = performance.now();
        try {
          const reply = (await ask(question, Math.min(CALL_MS, left), stop)) as { by?: unknown; choice?: unknown } | null;
          const by = reply?.by;
          const picked = listed.find((_, i) => reply?.choice === `m${i + 1}`)?.move;
          if (!picked || (by !== 'nemotron' && by !== 'simulated')) throw new AdviceError('invalid');
          choice = { kind: 'picked', by, options, nature, sameAsRules: picked === rule };
          return picked;
        } catch (error) {
          if (stop?.aborted) throw error; // The visitor moved on, so this run is over and needs no label.
          failed = true;
          choice = { kind: 'fallback', why: error instanceof AdviceError ? error.why : 'no-route', options, nature };
          return rule;
        } finally {
          left -= performance.now() - began;
        }
      },
    };
  };
  return Object.fromEntries(AGENTS.map((id) => [id, wrap(id, ports[id])])) as Record<AgentId, AgentPort>;
}
