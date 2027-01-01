import type { Choice, Nature, Why } from '../agents/advisor';
import type { LogEvent } from '../coordinator/coordinator';
import { LEDGER } from '../domain/scenario';
import { AGENTS } from '../domain/types';
import type { AgentId, Disclosure, Level, Schedule, Score } from '../domain/types';
import { slotsOf } from '../engine/engine';
import type { Candidate, Decision } from '../engine/engine';
import type { RejectReason } from '../protocol/messages';

export const NAME: Record<AgentId, string> = { atlas: 'Atlas', boreal: 'Boreal', cobalt: 'Cobalt' };
export const LEVEL: Record<Level, string> = { none: 'No result', limited: 'Limited', full: 'Full' };
export const PRIORITIES = ['Groups with any result', 'Groups with a full result', 'Past shortfalls of the full groups'] as const;

/** "1, 2 and 5", or "2–3" when unbroken. */
export function slotList(slots: number[]): string {
  if (slots.length === 0) return 'no slots';
  if (slots.length === 1) return `slot ${slots[0]}`;
  const unbroken = slots.every((s, i) => i === 0 || s === slots[i - 1]! + 1);
  if (unbroken) return `slots ${slots[0]}–${slots.at(-1)}`;
  return `slots ${slots.slice(0, -1).join(', ')} and ${slots.at(-1)}`;
}
export const held = (s: Schedule, a: AgentId) => slotList(slotsOf(s, a));
export const scoreText = (s: Score) => s.join(', ');

export function ruleText(n: Disclosure): string {
  return `1 slot limited, ${n.fullNeedsConsecutive ? `${n.slotsForFull} consecutive` : `any ${n.slotsForFull}`} full`;
}

const OBJECTION: Record<RejectReason, string> = {
  SLOT_OFFLINE: 'it books the offline slot',
  PAST_RUN_CHANGED: 'it changes an hour that has already run',
  OUTSIDE_WINDOW: 'it books an agent outside its usable slots',
};

export const levelsText = (c: Candidate) => AGENTS.map((a) => `${NAME[a]} ${LEVEL[c.levels[a]].toLowerCase()}`).join(', ');

export function headline(e: LogEvent): string {
  switch (e.kind) {
    case 'baseline': return 'The original plan gives all three groups a full result.';
    case 'slot-used': return 'Slot 1 runs for Atlas. That hour is spent and cannot be reassigned.';
    case 'slot-offline': return 'Slot 4 goes offline. The plan no longer works.';
    case 'boreal-rule': return e.mayPause
      ? 'What-if: Boreal’s checkpoint survives, so it can still pause and resume across any two slots.'
      : 'Boreal’s checkpoint is corrupted before slot 2. It could pause and resume. Now a full run needs two consecutive slots.';
    case 'rejected': return `${NAME[e.from]} was refused. ${e.why}`;
    case 'round-limit': return `Talks stop at the limit of ${e.turns} turns without agreement.`;
    case 'challenge': return {
      'no-agreement': 'The three agents did not all agree, so the engine decides.',
      'less-fair': 'The agents agreed on a less fair schedule, so the engine overrules them.',
      infeasible: 'The agents agreed on a schedule that cannot run, so the engine overrules them.',
    }[e.because];
    case 'settled': return `${e.by === 'agents' ? 'All three agents agree or concede, and the engine finds nothing fairer.' : 'The engine’s schedule stands.'} Next, the validator checks it.`;
    case 'validated': return e.report.valid ? `Validated and settled: ${levelsText(e.result)}.` : 'The independent validator rejects this result. Nothing is settled.';
    case 'message': {
      const m = e.message;
      const who = NAME[m.from];
      if (m.type === 'DISCLOSE') return `${who} restates what it needs: ${ruleText(m.needs)}.`;
      if (m.type === 'PROPOSE') return `${who} opens by asking for ${held(m.schedule, m.from)}.`;
      if (m.type === 'COUNTER') return `${who} counters: ${held(m.schedule, m.from)} for itself, and a fairer score.`;
      if (m.type === 'ACCEPT') return `${who} accepts. This is the best result it can get.`;
      if (m.type === 'REJECT') return `${who} rejects the offer: ${OBJECTION[m.reason]}.`;
      if (m.reason === 'CHOOSES_TO_YIELD') return `${who} gives way, although it had a fairer counteroffer.`;
      return `${who} concedes. It has no fairer alternative to offer.`;
    }
  }
}

const WHY: Record<Why, string> = {
  off: 'Nemotron is not switched on here, so nothing was sent to NVIDIA',
  'bad-request': 'This site refused the request, so nothing was sent to NVIDIA',
  'site-limit': 'This site’s request limit was reached, so nothing was sent to NVIDIA',
  'no-route': 'This site’s Nemotron service is not available',
  busy: 'NVIDIA’s request limit was reached',
  'http-error': 'NVIDIA returned an error',
  unavailable: 'NVIDIA could not be reached',
  timeout: 'No complete reply arrived in time',
  invalid: 'The reply was not one of the options',
};

const NATURE: Record<Nature, string> = {
  'trade-off': 'a trade-off between its own result and fairness',
  fairness: 'the same result for itself either way, but one is fairer',
  yield: 'press a better counteroffer, or cooperate by giving way for no gain',
};
const movesText = (c: { options: number; nature: Nature[] }) => `${c.options} moves (${c.nature.map((n) => NATURE[n]).join('; ')})`;

/** Says who picked a move. Only a real reply from NVIDIA is ever credited to Nemotron. */
export function choiceText(c: Choice): string {
  switch (c.kind) {
    case 'forced': return 'Rule-based. There was no real choice at this point.';
    case 'fallback': return `Rule-based fallback, from ${movesText(c)}. ${WHY[c.why]}.`;
    case 'not-asked': return `Rule-based, from ${movesText(c)}. Nemotron was not asked, because ${c.because === 'budget' ? 'the waiting time for this run was used up' : 'an earlier request in this run failed'}.`;
    case 'picked': return `${c.by === 'nemotron' ? 'Nemotron picked this' : 'Simulated pick, not Nemotron,'} from ${movesText(c)}. The rules would have ${c.sameAsRules ? 'done the same' : 'moved differently'}.`;
  }
}

/** Shown while a run is being worked out. It may turn out that Nemotron is never asked. */
export const waitingText = (advised: boolean) =>
  advised ? 'The agents are negotiating. Nemotron is asked only if a real choice comes up.' : 'Starting the agents…';

export const castText = (advised: boolean) =>
  advised
    ? 'Three agents, each in its own Web Worker. Their rules work out the moves, and Nemotron may pick among them'
    : 'Three rule-based agents, each in its own Web Worker';

/** One line on how much Nemotron really did in the part of the run shown so far. */
export function participation(log: LogEvent[]): string {
  const real = log.flatMap((e) => ((e.kind === 'message' || e.kind === 'rejected') && e.choice && e.choice.kind !== 'forced' ? [e.choice] : []));
  const by = (who: 'nemotron' | 'simulated') => real.filter((c) => c.kind === 'picked' && c.by === who).length;
  if (real.length === 0) return 'No real choices so far.';
  const fake = by('simulated');
  return `Real choices so far: ${real.length}. Nemotron picked ${by('nemotron')}${fake ? `, a simulation picked ${fake}` : ''} and the rules picked ${real.length - by('nemotron') - fake}.`;
}

const sum = (c: Candidate) => {
  const full = AGENTS.filter((a) => c.levels[a] === 'full');
  return full.length ? `${full.map((a) => `${NAME[a]} ${LEDGER[a]}`).join(' + ')} = ${c.score[2]}` : '0';
};

/** Written from the engine's decision, never from a stored answer. */
export function explain({ winner, runnerUp, decidedBy }: Decision): string {
  if (!runnerUp || decidedBy === null) return 'Several schedules tie on all three priorities, so a fixed ordering chose between them.';
  if (decidedBy === 0) return `The winner reaches ${winner.score[0]} groups. The next best reaches ${runnerUp.score[0]}.`;
  if (decidedBy === 1) return `Both options reach ${winner.score[0]} groups, but the winner gives ${winner.score[1]} of them a full result instead of ${runnerUp.score[1]}.`;
  return `Both options give ${winner.score[0]} groups a result and ${winner.score[1]} a full one, so past shortfalls break the tie: ${sum(winner)}, against ${sum(runnerUp)}.`;
}
