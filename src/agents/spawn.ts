import { AGENTS } from '../domain/types';
import type { AgentId } from '../domain/types';
import type { AgentPort } from '../coordinator/coordinator';
import { connect } from './connect';
import AtlasWorker from './atlas.worker?worker';
import BorealWorker from './boreal.worker?worker';
import CobaltWorker from './cobalt.worker?worker';

export function spawnAgents(checkpointIntact: boolean): { ports: Record<AgentId, AgentPort>; stop(): void } {
  const workers: Record<AgentId, Worker> = {
    atlas: new AtlasWorker({ name: 'atlas' }),
    boreal: new BorealWorker({ name: checkpointIntact ? 'checkpoint-intact' : 'checkpoint-corrupted' }),
    cobalt: new CobaltWorker({ name: 'cobalt' }),
  };
  return {
    ports: {
      atlas: connect(workers.atlas, 'Atlas'),
      boreal: connect(workers.boreal, 'Boreal'),
      cobalt: connect(workers.cobalt, 'Cobalt'),
    },
    stop: () => AGENTS.forEach((a) => workers[a].terminate()),
  };
}
