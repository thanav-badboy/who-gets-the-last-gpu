import { gate } from '../protocol/messages';
import type { AgentRequest } from '../protocol/messages';
import { respond } from './negotiator';
import type { Mind } from './negotiator';

export type WorkerReply = { id: number; ok: true; message: unknown } | { id: number; ok: false; error: string };

/** Runs inside each worker. Every reply passes the gate before it leaves the thread. */
export function serve(mind: Mind): void {
  self.onmessage = (event: MessageEvent<{ id: number; request: AgentRequest }>) => {
    const { id, request } = event.data;
    let reply: WorkerReply;
    try {
      reply = { id, ok: true, message: gate(respond(mind, request)) };
    } catch {
      reply = { id, ok: false, error: 'The agent could not produce a permitted message.' };
    }
    self.postMessage(reply);
  };
}
