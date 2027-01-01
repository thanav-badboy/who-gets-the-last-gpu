import { useEffect, useState } from 'react';
import { spawnAgents } from '../agents/spawn';
import { negotiate } from '../coordinator/coordinator';
import type { LogEvent } from '../coordinator/coordinator';
import type { AgentId } from '../domain/types';

export interface Run { log: LogEvent[]; ms: number }

/** Spawns three fresh workers and runs a real negotiation each time the settings or `attempt` change. */
export function useNegotiation(opener: AgentId, intact: boolean, attempt: number) {
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setError(null);
    const began = performance.now();
    const { ports, stop } = spawnAgents(intact);
    negotiate(ports, { opener, borealMayPause: intact })
      .then((log) => live && setRun({ log, ms: Math.round(performance.now() - began) }))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'The negotiation failed.'))
      .finally(stop);
    return () => {
      live = false;
      stop();
    };
  }, [opener, intact, attempt]);
  return { run, error };
}
