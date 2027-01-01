// Server only. Asks NVIDIA Nemotron to pick one of the legal moves the page sends. It can answer
// nothing but the id of one of those moves. It is self-contained because Vercel runs it unbundled.

const ENDPOINT = 'https://integrate.api.nvidia.com/v1/systemone';
const MODEL = 'nvidia/nemotron-3.5-decision-8b';
const UPSTREAM_MS = 4000;
const MAX_BODY = 4096;

const NAMES = { atlas: 'Atlas', boreal: 'Boreal', cobalt: 'Cobalt' };
const AGENTS = /** @type {(keyof typeof NAMES)[]} */ (Object.keys(NAMES));
const LEVELS = ['none', 'limited', 'full'];

export const config = { maxDuration: 10 };

/** @typedef {{ move: 'offer' | 'yield', schedule: (keyof typeof NAMES | null)[], levels: Record<keyof typeof NAMES, string> }} Option */

/** @param {unknown} value @param {string[]} keys @returns {Record<string, unknown> | null} */
function exact(value, keys) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const found = Object.keys(value);
  return found.length === keys.length && keys.every((k) => found.includes(k)) ? /** @type {Record<string, unknown>} */ (value) : null;
}

/** Slot 1 is spent and slot 4 is offline in every schedule this route accepts. @param {unknown} v */
const isSchedule = (v) =>
  Array.isArray(v) && v.length === 6 && v[0] === 'atlas' && v[3] === null && v.every((x) => x === null || AGENTS.includes(x));

/** Accepts only fixed words and slots, so no free text can reach the model. @param {unknown} raw */
function read(raw) {
  const body = exact(raw, ['agent', 'standing', 'options']);
  if (!body || !AGENTS.includes(/** @type {any} */ (body.agent))) return null;
  if (body.standing !== null && !isSchedule(body.standing)) return null;
  const { options } = body;
  if (!Array.isArray(options) || options.length < 2 || options.length > 6) return null;
  for (const o of options) {
    const option = exact(o, ['move', 'schedule', 'levels']);
    const levels = option && exact(option.levels, AGENTS);
    if (!option || !levels || !isSchedule(option.schedule)) return null;
    if (!AGENTS.every((a) => LEVELS.includes(/** @type {any} */ (levels[a])))) return null;
    if (option.move !== 'offer' && !(option.move === 'yield' && body.standing && String(option.schedule) === String(body.standing))) return null;
  }
  if (new Set(options.map((o) => o.move + o.schedule)).size !== options.length) return null;
  return /** @type {{ agent: keyof typeof NAMES, standing: Option['schedule'] | null, options: Option[] }} */ (body);
}

/** @param {Option['schedule']} s */
const slots = (s) => AGENTS.map((a) => `${NAMES[a]} has ${s.flatMap((x, i) => (x === a ? [i + 1] : [])).map((n) => `slot ${n}`).join(' and ') || 'no slots'}`).join(', ');

/** @param {NonNullable<ReturnType<typeof read>>} ask */
function question({ agent, standing, options }) {
  const me = NAMES[agent];
  const criteria = Object.fromEntries(options.map((o, i) => [
    `m${i + 1}`,
    `${o.move === 'yield' ? `Cooperate by giving way to the current offer, with no gain for ${me}` : standing ? 'Counter with a fairer offer' : 'Open with this offer'}: ${slots(o.schedule)}. ` +
      `Results: ${AGENTS.map((a) => `${NAMES[a]} ${o.levels[a]}`).join(', ')}.`,
  ]));
  return {
    model: MODEL,
    state:
      `Three research groups share one simulated GPU. ${me} is about to speak. ` +
      (standing ? `Offer on the table: ${slots(standing)}. ` : 'No offer has been made yet. ') +
      'A fair schedule gives the most groups any result, then the most groups a full result, then favours full results for groups with more past shortfalls. ' +
      'Past shortfalls: Atlas 1, Boreal 2, Cobalt 0.',
    questions: {
      move: { type: 'choice', instructions: `Choose the negotiation move ${me} should make. ${me} wants a good result for itself that the other groups can also accept as fair.`, criteria },
    },
  };
}

/** @param {number} status @param {object} body */
const answer = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
/** The page learns the kind of failure, never the details. @param {number} status @param {string} error */
const refuse = (status, error) => answer(status, { error });

/**
 * `by` is passed in so that a test double can never be reported as Nemotron.
 * @param {Request} request
 * @param {Record<string, string | undefined>} env
 * @param {typeof fetch} send
 * @param {'nemotron' | 'simulated'} by
 */
export async function decideMove(request, env, send, by) {
  if (request.headers.get('sec-fetch-site') !== 'same-origin') return refuse(403, 'bad-request');
  const key = env.NVIDIA_API_KEY?.trim();
  if (env.NEMOTRON_ENABLED !== 'true' || !key) return refuse(503, 'off');

  const text = await request.text().catch(() => '');
  if (text.length > MAX_BODY) return refuse(413, 'bad-request');
  let ask = null;
  try { ask = read(JSON.parse(text)); } catch { /* Not JSON: refused below. */ }
  if (!ask) return refuse(400, 'bad-request');

  // This limit is the only thing that stops the request to NVIDIA. A visitor leaving does not.
  let reply;
  try {
    const response = await send(ENDPOINT, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(question(ask)),
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_MS),
    });
    if (response.status !== 200) {
      console.error(`Nemotron request failed with status ${response.status}`); // The status only: no key, no body.
      if (response.status === 429) return refuse(503, 'busy');
      return refuse(502, response.ok ? 'invalid' : 'http-error');
    }
    reply = await response.text();
  } catch (error) {
    const late = error instanceof Error && error.name === 'TimeoutError';
    console.error(late ? 'Nemotron request timed out' : 'Nemotron request could not be completed');
    return late ? refuse(504, 'timeout') : refuse(502, 'unavailable');
  }

  /** @type {unknown} */
  let choice;
  try {
    const { model, answers } = JSON.parse(reply);
    if (model === MODEL && answers.move.type === 'choice') choice = answers.move.choice;
  } catch { /* Malformed: refused below. */ }
  // Only the exact ids sent in this request are acceptable.
  if (!ask.options.some((_, i) => choice === `m${i + 1}`)) return refuse(502, 'invalid');
  return answer(200, { by, choice });
}

/** @param {Request} request */
export function POST(request) {
  return decideMove(request, process.env, fetch, 'nemotron');
}
