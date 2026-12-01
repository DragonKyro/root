// Static Law of Rootbotics metadata (no engine imports, safe for the UI).
import type { BotDifficulty, FactionId, MinisterId, VagabondCharacterId } from '../types';

/** Factions that have a Clockwork bot (Clockwork Expansion 1 & 2). */
export const CLOCKWORK_BOT_FACTIONS: readonly FactionId[] = [
  'marquise',
  'eyrie',
  'alliance',
  'vagabond',
  'vagabond2',
  'lizard',
  'riverfolk',
  'duchy',
  'corvid',
];

export function isClockworkBotFaction(f: FactionId): boolean {
  return CLOCKWORK_BOT_FACTIONS.includes(f);
}

export const CLOCKWORK_BOT_NAMES: Partial<Record<FactionId, string>> = {
  marquise: 'Mechanical Marquise 2.0',
  eyrie: 'Electric Eyrie',
  alliance: 'Automated Alliance',
  vagabond: 'Vagabot',
  vagabond2: 'Vagabot',
  lizard: 'Logical Lizards',
  riverfolk: 'Riverfolk Robots',
  duchy: 'Drillbit Duchy',
  corvid: 'Cogwheel Corvids',
};

/** RB 7.7: Vagabot characters (Clockwork 1: Thief/Tinker/Ranger; Clockwork 2: Vagrant/Scoundrel/Arbiter). */
export const VAGABOT_CHARACTERS: readonly VagabondCharacterId[] = ['thief', 'tinker', 'ranger', 'vagrant', 'scoundrel', 'arbiter'];

export const BOT_DIFFICULTIES: { id: BotDifficulty; label: string }[] = [
  { id: 'easy', label: 'Easy' },
  { id: 'default', label: 'Default' },
  { id: 'challenging', label: 'Challenging' },
  { id: 'nightmare', label: 'Nightmare' },
];

/** RB 10.7: bot minister column, top to bottom, with the suit printed beside each. */
export const DUCHY_BOT_MINISTERS: { id: MinisterId; suit: 'fox' | 'rabbit' | 'mouse' }[] = [
  { id: 'captain', suit: 'fox' },
  { id: 'marshal', suit: 'rabbit' },
  { id: 'foremole', suit: 'mouse' },
  { id: 'brigadier', suit: 'fox' },
  { id: 'banker', suit: 'rabbit' },
  { id: 'mayor', suit: 'mouse' },
  { id: 'earl', suit: 'fox' },
  { id: 'baron', suit: 'rabbit' },
  { id: 'duchess', suit: 'mouse' },
];

