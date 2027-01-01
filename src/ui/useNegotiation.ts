import { useEffect, useReducer } from 'react';
import { spawnAgents } from '../agents/spawn';
import { negotiate } from '../coordinator/coordinator';
import { INITIAL, playback } from './playback';

const STEP_MS = 1900;

/** Spawns three fresh workers for each run and feeds the outcome, good or bad, into the playback state. */
export function useNegotiation() {
  const [state, dispatch] = useReducer(playback, INITIAL);
  const { id, opener, intact, advised, playing, phase, cursor } = state;

  useEffect(() => {
    let live = true;
    const began = performance.now();
    const { ports, stop } = spawnAgents(intact, advised);
    negotiate(ports, { opener, borealMayPause: intact })
      .then((log) => live && dispatch({ type: 'loaded', id, log, ms: Math.round(performance.now() - began) }))
      .catch((e: unknown) => live && dispatch({ type: 'failed', id, message: e instanceof Error ? e.message : 'The negotiation failed.' }))
      .finally(stop);
    return () => {
      live = false;
      stop();
    };
  }, [id, opener, intact, advised]);

  useEffect(() => {
    if (!playing || phase !== 'ready') return;
    const timer = setTimeout(() => dispatch({ type: 'tick' }), STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, phase, cursor]);

  return [state, dispatch] as const;
}
