/** Public vocabulary shared by agents, coordinator and engine. The validator deliberately does not use it. */
export const AGENTS = ['atlas', 'boreal', 'cobalt'] as const;
export type AgentId = (typeof AGENTS)[number];
export const SLOT_COUNT = 6;

export type Level = 'none' | 'limited' | 'full';

/** Index 0 is slot 1. `null` means the slot is idle or offline. */
export type Schedule = (AgentId | null)[];

/** Everything an agent reveals about its needs. No reasons, no notes. */
export interface Disclosure {
  windowStart: number;
  windowEnd: number;
  slotsForLimited: number;
  slotsForFull: number;
  fullNeedsConsecutive: boolean;
}
export type Disclosures = Record<AgentId, Disclosure>;

/** Compared left to right: groups with any result, groups with a full result, shortfalls of full groups. */
export type Score = readonly [reached: number, full: number, shortfalls: number];

/** Facts everybody may see. */
export interface PublicState {
  /** Slots already run and who ran them. These can never change. */
  committed: { slot: number; agent: AgentId }[];
  offline: number[];
  ledger: Record<AgentId, number>;
  disclosures: Disclosures;
}
