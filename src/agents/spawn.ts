import { AGENTS } from '../domain/types';
import type { AgentId } from '../domain/types';
import type { AgentPort } from '../coordinator/coordinator';
import type { AgentRequest } from '../protocol/messages';
import type { WorkerReply } from './serve';
import AtlasWorker from './atlas.worker?worker';
import BorealWorker from './boreal.worker?worker';
import CobaltWorker from './cobalt.worker?worker';

const REPLY_TIMEOUT_MS = 8000;

function connect(worker: Worker, who: string): AgentPort {
  let next = 0;
  return {
    request: (request: AgentRequest) =>
      new Promise((resolve, reject) => {
        const id = next++;
        const finish = (done: () => void) => {
          clearTimeout(timer);
          worker.removeEventListener('message', onMessage);
          worker.removeEventListener('error', onError);
          done();
        };
        const onMessage = (e: MessageEvent<WorkerReply>) => {
          if (e.data.id !== id) return;
          const reply = e.data;
          finish(() => (reply.ok ? resolve(reply.message) : reject(new Error(`${who}: ${reply.error}`))));
        };
        const onError = () => finish(() => reject(new Error(`The ${who} worker failed to run.`)));
        const timer = setTimeout(() => finish(() => reject(new Error(`The ${who} worker did not reply.`))), REPLY_TIMEOUT_MS);
        worker.addEventListener('message', onMessage);
        worker.addEventListener('error', onError);
        worker.postMessage({ id, request });
      }),
  };
}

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
