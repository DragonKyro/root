import type { FactionId } from '../types';
import { allianceModule } from './alliance';
import { corvidModule } from './corvid';
import { councilModule } from './council';
import { diasporaModule } from './diaspora';
import { duchyModule } from './duchy';
import { eyrieModule } from './eyrie';
import { hundredsModule } from './hundreds';
import { keepersModule } from './keepers';
import { knavesModule } from './knaves';
import { lizardModule } from './lizard';
import { marquiseModule } from './marquise';
import { riverfolkModule } from './riverfolk';
import type { FactionModule } from './types';
import { vagabondModule } from './vagabond';

export type { FactionModule } from './types';

// Built lazily: faction modules import engine.ts, which imports this file, so the
// registry must not touch the module bindings during module evaluation.
let registry: Record<FactionId, FactionModule> | null = null;

export function factionModuleFor(faction: FactionId): FactionModule | undefined {
  registry ??= {
    marquise: marquiseModule,
    eyrie: eyrieModule,
    alliance: allianceModule,
    vagabond: vagabondModule,
    vagabond2: vagabondModule,
    lizard: lizardModule,
    riverfolk: riverfolkModule,
    duchy: duchyModule,
    corvid: corvidModule,
    hundreds: hundredsModule,
    keepers: keepersModule,
    diaspora: diasporaModule,
    council: councilModule,
    knaves: knavesModule,
  };
  return registry[faction];
}

const ACTION_PREFIXES: [string, FactionId][] = [
  ['marquise', 'marquise'],
  ['eyrie', 'eyrie'],
  ['alliance', 'alliance'],
  ['vagabond', 'vagabond'],
  ['lizard', 'lizard'],
  ['riverfolk', 'riverfolk'],
  ['duchy', 'duchy'],
  ['corvid', 'corvid'],
  ['hundreds', 'hundreds'],
  ['keepers', 'keepers'],
  ['diaspora', 'diaspora'],
  ['council', 'council'],
  ['knaves', 'knaves'],
];

/**
 * The module that owns an action type, by its name prefix. Actions are routed by
 * type, not by sender: e.g. `corvidExposure` and `councilEntreat` are sent by an
 * enemy of that faction on the enemy's own turn, and `riverfolkBuyService` by the buyer.
 */
export function factionModuleForActionType(type: string): FactionModule | undefined {
  const hit = ACTION_PREFIXES.find(([prefix]) => type.startsWith(prefix));
  return hit ? factionModuleFor(hit[1]) : undefined;
}
