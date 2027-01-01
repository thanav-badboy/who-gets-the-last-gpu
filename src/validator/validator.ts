/**
 * Independent schedule validator.
 *
 * This file imports nothing. It carries its own transcription of the PS05 rules and a different
 * search (every raw base-4 assignment, scored on bitmasks), so a bug in the engine or a false
 * disclosure by an agent cannot also hide here. tests/validator.test.ts enforces the zero-import rule.
 */
export interface Submission {
  /** One entry per slot-agent booking. A list, so double bookings can be expressed and caught. */
  bookings: { slot: number; agent: string }[];
  /** Result each agent is said to receive. */
  claims: Record<string, string>;
}

export interface Conditions {
  /** True once slot 1 has run and slot 4 has gone offline. False validates the derived baseline. */
  afterFailure: boolean;
  /** True only in the what-if where the Boreal checkpoint survives. */
  borealMayPause: boolean;
}

export type CheckId =
  | 'shape' | 'history' | 'offline' | 'exclusive' | 'window' | 'consecutive' | 'claims' | 'fairest';

export interface Check {
  id: CheckId;
  label: string;
  status: 'pass' | 'fail' | 'skipped';
  detail: string;
}

export interface Report {
  valid: boolean;
  checks: Check[];
  searched: number;
}

// Bit n-1 stands for slot n.
const NAMES = ['atlas', 'boreal', 'cobalt'];
const TITLE = ['Atlas', 'Boreal', 'Cobalt'];
const WINDOW = [0b000111, 0b011110, 0b111000];
const PAST_SHORTFALLS = [1, 2, 0];
const SLOT_1 = 0b000001;
const SLOT_4 = 0b001000;

const adjacentPair = (mask: number) => (mask & (mask >> 1)) !== 0;
const atLeastTwo = (mask: number) => (mask & (mask - 1)) !== 0;

/** 0 none, 1 limited, 2 full */
function grade(who: number, mask: number, borealMayPause: boolean): number {
  if (mask === 0) return 0;
  const complete = who === 1 && borealMayPause ? atLeastTwo(mask) : adjacentPair(mask);
  return complete ? 2 : 1;
}

/** Packs the three priorities into base-10 digits. Every priority is at most 3, so digits never carry. */
function rank(masks: number[], borealMayPause: boolean): number {
  let any = 0;
  let full = 0;
  let owed = 0;
  masks.forEach((mask, who) => {
    const g = grade(who, mask, borealMayPause);
    if (g > 0) any++;
    if (g === 2) {
      full++;
      owed += PAST_SHORTFALLS[who]!;
    }
  });
  return any * 100 + full * 10 + owed;
}

function bestRank(c: Conditions): { best: number; searched: number } {
  const open = c.afterFailure ? [2, 3, 5, 6] : [1, 2, 3, 4, 5, 6];
  const searched = 4 ** open.length;
  let best = -1;
  for (let code = 0; code < searched; code++) {
    const masks = [c.afterFailure ? SLOT_1 : 0, 0, 0];
    let rest = code;
    for (const slot of open) {
      const pick = rest % 4; // 3 leaves the slot idle
      rest = Math.floor(rest / 4);
      if (pick < 3) masks[pick]! |= 1 << (slot - 1);
    }
    if (masks.some((m, who) => (m & ~WINDOW[who]!) !== 0)) continue;
    best = Math.max(best, rank(masks, c.borealMayPause));
  }
  return { best, searched };
}

const spell = (r: number) => `(${Math.floor(r / 100)}, ${Math.floor(r / 10) % 10}, ${r % 10})`;
const WORD = ['none', 'limited', 'full'];

export function validate(submission: Submission, conditions: Conditions): Report {
  const checks: Check[] = [];
  const add = (id: CheckId, label: string, problem: string | null, ok: string) =>
    checks.push({ id, label, status: problem ? 'fail' : 'pass', detail: problem ?? ok });

  const readable =
    typeof submission === 'object' && submission !== null && Array.isArray(submission.bookings) &&
    submission.bookings.every((b) => typeof b === 'object' && b !== null) &&
    typeof submission.claims === 'object' && submission.claims !== null;
  if (!readable) {
    add('shape', 'Six slots, three known agents', 'The submission is not a list of bookings with stated results.', '');
    return { valid: false, checks, searched: 0 };
  }

  const { bookings, claims } = submission;
  const malformed = bookings.find(
    (b) => !Number.isInteger(b.slot) || b.slot < 1 || b.slot > 6 || !NAMES.includes(b.agent),
  );
  const badClaim = NAMES.find((n) => !WORD.includes(claims[n] ?? '')) ?? Object.keys(claims).find((n) => !NAMES.includes(n));
  add(
    'shape', 'Six slots, three known agents',
    malformed
      ? `Unrecognised booking: slot ${malformed.slot}, ${malformed.agent}.`
      : badClaim ? `The result stated for ${badClaim} is missing or not recognised.` : null,
    'Every booking names a real slot and agent.',
  );
  if (malformed || badClaim) return { valid: false, checks, searched: 0 };

  const masks = NAMES.map((name) =>
    bookings.filter((b) => b.agent === name).reduce((m, b) => m | (1 << (b.slot - 1)), 0),
  );

  if (conditions.afterFailure) {
    const slot1 = bookings.filter((b) => b.slot === 1);
    const kept = slot1.length === 1 && slot1[0]!.agent === 'atlas';
    add('history', 'Slot 1 stays with Atlas', kept ? null : 'Slot 1 already ran for Atlas and cannot change.', 'Slot 1 is unchanged.');
    add('offline', 'Slot 4 is empty', masks.some((m) => m & SLOT_4) ? 'Slot 4 is offline but has been booked.' : null, 'Nothing is booked in slot 4.');
  }

  const clash = [1, 2, 3, 4, 5, 6].find((s) => bookings.filter((b) => b.slot === s).length > 1);
  add('exclusive', 'One agent per slot', clash ? `Slot ${clash} is booked more than once.` : null, 'No slot is shared.');

  const stray = masks.findIndex((m, who) => (m & ~WINDOW[who]!) !== 0);
  add('window', 'Agents stay in their windows', stray >= 0 ? `${TITLE[stray]} is booked outside its window.` : null, 'Every booking is usable by its agent.');

  const broken = masks.findIndex(
    (m, who) =>
      claims[NAMES[who]!] === 'full' && atLeastTwo(m) && grade(who, m, conditions.borealMayPause) < 2,
  );
  add('consecutive', 'Full runs are consecutive where required', broken >= 0 ? `${TITLE[broken]} needs consecutive slots for a full result.` : null, 'No full result relies on a broken run.');

  const grades = masks.map((m, who) => grade(who, m, conditions.borealMayPause));
  const lie = grades.findIndex((g, who) => WORD[g] !== claims[NAMES[who]!]);
  add('claims', 'Stated results match the slots', lie >= 0 ? `${TITLE[lie]} is stated as ${claims[NAMES[lie]!]}, but its slots give ${WORD[grades[lie]!]}.` : null, 'All three results were recomputed and match.');

  const sound = checks.every((c) => c.status === 'pass');
  const { best, searched } = bestRank(conditions);
  const mine = rank(masks, conditions.borealMayPause);
  if (sound) {
    add('fairest', 'No fairer schedule exists', mine < best ? `Scores ${spell(mine)}, but ${spell(best)} is achievable.` : null, `${spell(mine)} is the best of ${searched} raw assignments.`);
  } else {
    checks.push({ id: 'fairest', label: 'No fairer schedule exists', status: 'skipped', detail: 'Not assessed, because an earlier check failed.' });
  }
  return { valid: checks.every((c) => c.status === 'pass'), checks, searched };
}
