import { FREE_PROGRAMS, STARTER, type Action, type Reward } from './game';

export type Operator = { username: string; avatarUrl: string | null };
export type Profile = Reward & { unlocked: string[]; deck: string[]; clears: string[] };
export type Standing = Operator & { turns: number; hp: number };
export type Telemetry = { players: number; clears: number; rank: number | null; leaders: Standing[] };
export type Briefing = {
  date: string; operator: Operator; signedIn: boolean; profile: Profile; telemetry: Telemetry;
};
export type Ticket = { id: string; deck: string[]; layoutSeed?: string };
export type Report = { profile: Profile; reward: Reward; telemetry: Telemetry };
export type RequestBody =
  | { kind: 'start' }
  | { kind: 'finish'; id: string; actions: Action[] }
  | { kind: 'unlock'; program: string }
  | { kind: 'equip'; program: string; slot: number };

export const guest: Operator = { username: 'OPERATOR', avatarUrl: null };
export const emptyTelemetry: Telemetry = { players: 0, clears: 0, rank: null, leaders: [] };
export const newProfile = (): Profile => ({ cr: 0, mb: 0, unlocked: [...FREE_PROGRAMS], deck: [...STARTER], clears: [] });

export function equipProgram(profile: Profile, program: string, slot: number): Profile {
  const deck = [...profile.deck];
  const previous = deck.indexOf(program);
  if (previous >= 0) deck[previous] = deck[slot];
  deck[slot] = program;
  return { ...profile, deck };
}

export function streak(profile: Profile, date: string) {
  const dates = new Set(profile.clears);
  let cursor = Date.parse(date);
  if (!dates.has(date)) cursor -= 86_400_000;
  let count = 0;
  while (dates.has(new Date(cursor).toISOString().slice(0, 10))) {
    count++;
    cursor -= 86_400_000;
  }
  return count;
}
