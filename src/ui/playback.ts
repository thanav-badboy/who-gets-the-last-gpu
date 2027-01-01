import type { LogEvent } from '../coordinator/coordinator';
import type { AgentId } from '../domain/types';

/**
 * Everything on screen about a run lives in one object, so the settings, the log and the playhead
 * can never describe different runs.
 */
export interface Playback {
  id: number;
  opener: AgentId;
  intact: boolean;
  /** Whether Nemotron is asked to pick between an agent's legal moves. */
  advised: boolean;
  phase: 'working' | 'ready' | 'failed';
  log: LogEvent[];
  ms: number;
  error: string | null;
  cursor: number;
  playing: boolean;
}

export type Action =
  | { type: 'start'; opener?: AgentId; intact?: boolean; advised?: boolean; play: boolean }
  | { type: 'loaded'; id: number; log: LogEvent[]; ms: number }
  | { type: 'failed'; id: number; message: string }
  | { type: 'play' } | { type: 'pause' } | { type: 'step' } | { type: 'back' } | { type: 'tick' };

export const INITIAL: Playback = { id: 0, opener: 'atlas', intact: false, advised: false, phase: 'working', log: [], ms: 0, error: null, cursor: 0, playing: false };

export const atEnd = (s: Playback) => s.phase === 'ready' && s.cursor >= s.log.length - 1;

export function playback(s: Playback, a: Action): Playback {
  switch (a.type) {
    case 'start':
      // A new run begins empty. Nothing from the previous one survives.
      return { ...INITIAL, id: s.id + 1, opener: a.opener ?? s.opener, intact: a.intact ?? s.intact, advised: a.advised ?? s.advised, playing: a.play };
    case 'loaded':
      if (a.id !== s.id || s.phase !== 'working') return s;
      return { ...s, phase: 'ready', log: a.log, ms: a.ms, cursor: s.playing ? 1 : 0 };
    case 'failed':
      if (a.id !== s.id) return s;
      return { ...s, phase: 'failed', log: [], ms: 0, cursor: 0, playing: false, error: a.message };
    case 'pause':
      return { ...s, playing: false };
  }
  if (s.phase !== 'ready') return s;
  const next = Math.min(s.cursor + 1, s.log.length - 1);
  switch (a.type) {
    case 'play': return { ...s, cursor: next, playing: true };
    case 'step': return { ...s, cursor: next, playing: false };
    case 'back': return { ...s, cursor: Math.max(0, s.cursor - 1), playing: false };
    case 'tick': return s.playing ? { ...s, cursor: next, playing: next < s.log.length - 1 } : s;
  }
}
