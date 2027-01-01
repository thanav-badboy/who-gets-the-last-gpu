import { AGENTS } from '../domain/types';
import type { AgentId } from '../domain/types';
import type { AgentPort } from '../coordinator/coordinator';
import { advise } from './advisor';
import { connect } from './connect';
import AtlasWorker from './atlas.worker?worker';
import BorealWorker from './boreal.worker?worker';
import CobaltWorker from './cobalt.worker?worker';

export function spawnAgents(checkpointIntact: boolean, advised: boolean): { ports: Record<AgentId, AgentPort>; stop(): void } {
  const workers: Record<AgentId, Worker> = {
    atlas: new AtlasWorker({ name: 'atlas' }),
    boreal: new BorealWorker({ name: checkpointIntact ? 'checkpoint-intact' : 'checkpoint-corrupted' }),
    cobalt: new CobaltWorker({ name: 'cobalt' }),
  };
  const ports = {
    atlas: connect(workers.atlas, 'Atlas'),
    boreal: connect(workers.boreal, 'Boreal'),
    cobalt: connect(workers.cobalt, 'Cobalt'),
  };
  const halt = new AbortController();
  return {
    ports: advised ? advise(ports, undefined, halt.signal) : ports,
    stop: () => {
      halt.abort();
      AGENTS.forEach((a) => workers[a].terminate());
    },
  };
}
