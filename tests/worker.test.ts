import { afterEach, describe, expect, it, vi } from 'vitest';
import { REPLY_TIMEOUT_MS, connect } from '../src/agents/connect';
import { createAtlas } from '../src/agents/atlas';
import type { Mind } from '../src/agents/negotiator';
import { serve } from '../src/agents/serve';
import type { AgentRequest } from '../src/protocol/messages';

class FakeWorker extends EventTarget {
  sent: { id: number }[] = [];
  postMessage(m: { id: number }) { this.sent.push(m); }
  say(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data })); }
}
const setup = () => {
  const w = new FakeWorker();
  return { w, port: connect(w as unknown as Worker, 'Atlas') };
};
const ping: AgentRequest = { type: 'ANNOUNCE', offline: [4] };
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('worker connection', () => {
  it('ignores replies to other requests and junk', async () => {
    const { w, port } = setup();
    const p = port.request(ping);
    w.say(null);
    w.say({ id: 99, ok: true, message: 'wrong' });
    w.say({ id: 0, ok: true, message: 'right' });
    await expect(p).resolves.toBe('right');
  });
  it.each(['error', 'messageerror'])('reports a worker %s', async (type) => {
    const { w, port } = setup();
    const p = port.request(ping);
    w.dispatchEvent(new Event(type));
    await expect(p).rejects.toThrow('The Atlas worker failed to run.');
  });
  it('reports a worker that never replies', async () => {
    vi.useFakeTimers();
    const p = setup().port.request(ping);
    const check = expect(p).rejects.toThrow('The Atlas worker did not reply.');
    await vi.advanceTimersByTimeAsync(REPLY_TIMEOUT_MS);
    await check;
  });
});

describe('inside the worker', () => {
  const run = (mind: Mind, request: unknown) => {
    const out: unknown[] = [];
    const self = { postMessage: (m: unknown) => out.push(m), onmessage: null as null | ((e: unknown) => void) };
    vi.stubGlobal('self', self);
    serve(mind);
    self.onmessage!({ data: { id: 7, request } });
    return out;
  };
  it('answers through the gate', () => {
    expect(run(createAtlas(), ping)).toMatchObject([{ id: 7, ok: true, message: { type: 'DISCLOSE', from: 'atlas' } }]);
  });
  it('blocks a leaking agent without repeating what it tried to say', () => {
    const leaky = { ...createAtlas(), disclose: () => ({ windowStart: 1, windowEnd: 3, slotsForLimited: 1, slotsForFull: 2, fullNeedsConsecutive: true, note: 'SECRET' }) };
    const out = run(leaky, ping);
    expect(out).toMatchObject([{ id: 7, ok: false }]);
    expect(JSON.stringify(out)).not.toContain('SECRET');
  });
  it('survives a crashing agent', () => {
    const broken: Mind = { ...createAtlas(), reply: () => { throw new Error('SECRET stack'); } };
    const out = run(broken, { type: 'TURN', state: {}, standing: null });
    expect(out).toMatchObject([{ ok: false }]);
    expect(JSON.stringify(out)).not.toContain('SECRET');
  });
});
