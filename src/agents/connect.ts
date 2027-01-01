import type { AgentPort } from '../coordinator/coordinator';
import type { AgentRequest } from '../protocol/messages';
import type { WorkerReply } from './serve';

export const REPLY_TIMEOUT_MS = 8000;

/** Wraps a worker as a port. Every request ends: with a reply, a crash report or a timeout. */
export function connect(worker: Worker, who: string): AgentPort {
  let next = 0;
  return {
    request: (request: AgentRequest) =>
      new Promise((resolve, reject) => {
        const id = next++;
        const finish = (done: () => void) => {
          clearTimeout(timer);
          worker.removeEventListener('message', onMessage);
          worker.removeEventListener('error', onError);
          worker.removeEventListener('messageerror', onError);
          done();
        };
        const onMessage = (e: MessageEvent<WorkerReply>) => {
          if (e.data?.id !== id) return;
          const reply = e.data;
          finish(() => (reply.ok ? resolve(reply.message) : reject(new Error(`${who}: ${reply.error}`))));
        };
        const onError = () => finish(() => reject(new Error(`The ${who} worker failed to run.`)));
        const timer = setTimeout(() => finish(() => reject(new Error(`The ${who} worker did not reply.`))), REPLY_TIMEOUT_MS);
        worker.addEventListener('message', onMessage);
        worker.addEventListener('error', onError);
        worker.addEventListener('messageerror', onError);
        worker.postMessage({ id, request });
      }),
  };
}
