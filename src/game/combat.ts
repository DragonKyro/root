import { ALL_CARDS, FACTIONS } from './cards';
import { rollBattleDice } from './rng';
import {
  addLog,
  areEnemies,
  countFactionPiecesInClearing,
  countFactionWarriorsInClearing,
  countVagabondUndamagedSwords,
  damageVagabondItems,
  discardCard,
  drawCards,
  getClearingRuler,
  getClearingSuits,
  removeBuildingFromClearing,
  removeTokenFromClearing,
  removeWarriorsFromClearing,
  scoreVp,
  triggerFearsComeToPass,
} from './rules';
import type { BattleContext, FactionId, GameState } from './types';

export function canInitiateBattle(
  state: GameState,
  attacker: FactionId,
  defender: FactionId,
  clearingId: number,
): boolean {
  if (!areEnemies(state, attacker, defender)) return false;
  const c = state.clearings[clearingId];
  if (!c) return false;

  // Attacker must have warriors or pawn in clearing
  let attackerHasCombatant = countFactionWarriorsInClearing(c, attacker) > 0;
  if (attacker === 'vagabond' || attacker === 'vagabond2') {
    attackerHasCombatant =
      state.players[attacker]?.vagabondClearingOrForest === String(clearingId) &&
      countVagabondUndamagedSwords(state.players[attacker]) > 0;
  }
  if (!attackerHasCombatant) return false;

  // Defender must have any faction pieces in clearing
  if (countFactionPiecesInClearing(state, clearingId, defender) <= 0) return false;

  return true;
}

/**
 * Initiates a battle in `clearingId` between `attacker` and `defender` following Law 4.3.
 * If the defender has an Ambush card in hand matching the clearing (and attacker is not immune via Scouting Party or Bot Hates Surprises),
 * pauses for `defenderAmbush` prompt; otherwise proceeds straight to dice roll and hit resolution.
 */
export function startBattle(
  state: GameState,
  clearingId: number,
  attacker: FactionId,
  defender: FactionId,
  options?: {
    loot?: boolean;
    banishMode?: boolean;
    assaultMode?: boolean;
    skirmishMode?: boolean;
    nabMode?: boolean;
    alliedFaction?: FactionId;
  },
): void {
  const c = state.clearings[clearingId];
  if (!c) return;

  const attPlayer = state.players[attacker];
  const defPlayer = state.players[defender];
  if (!attPlayer || !defPlayer) return;

  // Knaves Gladiator Captain (K.11.2): When you Assault, draw 1 card at the start of battle
  if (attacker === 'knaves' && options?.assaultMode && attPlayer.actingCaptain === 'gladiator') {
    drawCards(state, 'knaves', 1);
    addLog(state, 'knaves', 'Gladiator Captain: drew 1 card at start of Assault battle.');
  }

  const battle: BattleContext = {
    clearingId,
    attacker,
    defender,
    step: 'ambush',
    lootingDeclared: options?.loot,
    banishMode: options?.banishMode,
    assaultMode: options?.assaultMode,
    skirmishMode: options?.skirmishMode,
    nabMode: options?.nabMode,
    attackerExtraHits: 0,
    defenderExtraHits: 0,
    attackerIgnoreHits: options?.skirmishMode ? 1 : 0,
    defenderIgnoreHits: 0,
    alliedFactionWithVagabond: options?.alliedFaction,
  };
  state.activeBattle = battle;

  // Step 1: Defender May Ambush (4.3.1)
  const attackerImmuneToAmbush =
    attPlayer.seatKind === 'bot' ||
    attPlayer.playArea.includes('std_scouting_1') ||
    attPlayer.playArea.includes('std_scouting_2');

  const defAmbushCards = attackerImmuneToAmbush
    ? []
    : defPlayer.hand.filter((cid) => {
        const def = ALL_CARDS[cid];
        return def && def.kind === 'ambush' && (def.suit === 'bird' || getClearingSuits(state, clearingId).includes(def.suit));
      });

  if (defAmbushCards.length > 0 && defPlayer.seatKind === 'human') {
    state.pendingPrompts.push({
      id: `ambush_${clearingId}_${state.log.length}`,
      kind: 'defenderAmbush',
      faction: defender,
      clearingId,
      targetFaction: attacker,
      promptText: `${FACTIONS[attacker].shortName} is battling you in clearing ${clearingId}! Play an Ambush card to deal 2 immediate hits?`,
      options: [
        ...defAmbushCards.map((cid) => ({ key: cid, label: `Play ${ALL_CARDS[cid]!.name}` })),
        { key: 'decline', label: 'Do not ambush' },
      ],
    });
    return;
  }

  if (defAmbushCards.length > 0 && defPlayer.seatKind === 'ai') {
    // AI defender plays ambush if attacker has <= 3 warriors or AI has pieces to protect
    const chosenAmbush = defAmbushCards[0]!;
    resolveDefenderAmbushChoice(state, chosenAmbush);
    return;
  }

  resolveBattleRollAndHits(state);
}

export function resolveDefenderAmbushChoice(state: GameState, cardIdOrDecline: string): void {
  const battle = state.activeBattle;
  if (!battle) return;

  if (cardIdOrDecline === 'decline') {
    resolveBattleRollAndHits(state);
    return;
  }

  const defPlayer = state.players[battle.defender];
  const attPlayer = state.players[battle.attacker];
  if (!defPlayer || !attPlayer) return;

  const idx = defPlayer.hand.indexOf(cardIdOrDecline);
  if (idx >= 0) defPlayer.hand.splice(idx, 1);
  battle.defenderAmbushed = cardIdOrDecline;
  battle.step = 'foilAmbush';

  addLog(state, battle.defender, `${FACTIONS[battle.defender].shortName} played ${ALL_CARDS[cardIdOrDecline]?.name ?? 'Ambush!'} in clearing ${battle.clearingId}!`);

  // Check if Attacker can Foil Ambush (4.3.1.I)
  const attAmbushCards = attPlayer.hand.filter((cid) => {
    const def = ALL_CARDS[cid];
    return def && def.kind === 'ambush' && (def.suit === 'bird' || getClearingSuits(state, battle.clearingId).includes(def.suit));
  });

  if (attAmbushCards.length > 0 && attPlayer.seatKind === 'human') {
    state.pendingPrompts.push({
      id: `foil_${battle.clearingId}_${state.log.length}`,
      kind: 'attackerFoilAmbush',
      faction: battle.attacker,
      clearingId: battle.clearingId,
      promptText: `${FACTIONS[battle.defender].shortName} played an Ambush! Play your own Ambush card to foil it?`,
      options: [
        ...attAmbushCards.map((cid) => ({ key: cid, label: `Foil with ${ALL_CARDS[cid]!.name}` })),
        { key: 'decline', label: 'Take the Ambush hits' },
      ],
    });
    return;
  }

  if (attAmbushCards.length > 0 && attPlayer.seatKind === 'ai') {
    resolveAttackerFoilChoice(state, attAmbushCards[0]!);
    return;
  }

  resolveAttackerFoilChoice(state, 'decline');
}

export function resolveAttackerFoilChoice(state: GameState, cardIdOrDecline: string): void {
  const battle = state.activeBattle;
  if (!battle) return;
  const attPlayer = state.players[battle.attacker];

  if (cardIdOrDecline !== 'decline' && attPlayer) {
    const idx = attPlayer.hand.indexOf(cardIdOrDecline);
    if (idx >= 0) attPlayer.hand.splice(idx, 1);
    discardCard(state, cardIdOrDecline);
    if (battle.defenderAmbushed) discardCard(state, battle.defenderAmbushed);
    addLog(state, battle.attacker, `${FACTIONS[battle.attacker].shortName} foiled the Ambush with ${ALL_CARDS[cardIdOrDecline]?.name ?? 'Ambush!'}!`);
    resolveBattleRollAndHits(state);
    return;
  }

  // 4.3.1.II Resolve Ambush: Defender deals 2 hits immediately
  if (battle.defenderAmbushed) {
    discardCard(state, battle.defenderAmbushed);
  }
  let ambushHits = 2;

  // Keepers Devout Knights (15.2.4) / Stubborn (14.7.7) / Skirmish (18.5.1.IV.c) ignore first hit taken
  if (doesSideIgnoreFirstHit(state, battle.clearingId, battle.attacker, battle)) {
    ambushHits = Math.max(0, ambushHits - 1);
    battle.attackerIgnoreHits = 0; // consumed first-hit ignore
  }

  applyHitsToSide(state, battle, battle.attacker, battle.defender, ambushHits, false);

  // Check if any attacking warriors or pawns remain (4.3.1.II)
  const c = state.clearings[battle.clearingId]!;
  const attackerRemaining =
    battle.attacker === 'vagabond' || battle.attacker === 'vagabond2'
      ? countVagabondUndamagedSwords(state.players[battle.attacker])
      : countFactionWarriorsInClearing(c, battle.attacker) +
        (battle.alliedFactionWithVagabond ? countFactionWarriorsInClearing(c, battle.alliedFactionWithVagabond) : 0);

  if (attackerRemaining <= 0) {
    addLog(state, battle.defender, `Ambush wiped out all attacking forces in clearing ${battle.clearingId}! Battle ended immediately.`);
    finishBattle(state);
    return;
  }

  resolveBattleRollAndHits(state);
}

function doesSideIgnoreFirstHit(
  state: GameState,
  clearingId: number,
  side: FactionId,
  battle: BattleContext,
): boolean {
  const c = state.clearings[clearingId];
  const p = state.players[side];
  if (!c || !p) return false;

  if (side === battle.attacker && battle.attackerIgnoreHits > 0) return true;

  // 14.7.7 Stubborn (Lord of the Hundreds): in battle in Warlord's clearing, ignore first hit
  if (side === 'hundreds' && p.mood === 'stubborn' && c.warlord) return true;

  // 15.2.4 Devout Knights (Keepers in Iron): if clearing has >=1 relic and >=1 Keeper warrior, ignore first hit
  if (
    side === 'keepers' &&
    (c.warriors.keepers ?? 0) > 0 &&
    c.tokens.some((t) => t.type === 'relic')
  ) {
    return true;
  }

  // Badger Bodyguards / Stoic Protector hirelings
  if (
    state.hirelings.some(
      (h) =>
        h.controller === side &&
        h.demoted &&
        ((h.id === 'furiousProtector' && side === battle.defender) ||
          (h.id === 'vaultKeepers' && c.buildings.some((b) => b.owner === side))),
    )
  ) {
    return true;
  }

  return false;
}

export function resolveBattleRollAndHits(state: GameState): void {
  const battle = state.activeBattle;
  if (!battle) return;
  const c = state.clearings[battle.clearingId];
  if (!c) return;

  const attPlayer = state.players[battle.attacker];
  const defPlayer = state.players[battle.defender];
  if (!attPlayer || !defPlayer) return;

  // Step 2: Before-Roll Effects (4.3.2)
  // 14.7.1 Bitter (Hundreds): in Warlord's clearing, remove adjacent/here mobs to place warriors
  if (
    (battle.attacker === 'hundreds' || battle.defender === 'hundreds') &&
    state.players.hundreds?.mood === 'bitter' &&
    c.warlord
  ) {
    const hPlayer = state.players.hundreds;
    const mobIdx = c.tokens.findIndex((t) => t.type === 'mob');
    if (mobIdx >= 0 && hPlayer.warriorsInSupply > 0) {
      c.tokens.splice(mobIdx, 1);
      hPlayer.mobsInSupply += 1;
      c.warriors.hundreds = (c.warriors.hundreds ?? 0) + 1;
      hPlayer.warriorsInSupply -= 1;
      addLog(state, 'hundreds', `Bitter Mood: removed mob in clearing ${c.id} to place 1 warrior.`);
    }
  }

  // Step 3: Roll Dice (4.3.3)
  const { high, low, rngState } = rollBattleDice(state.rngState);
  state.rngState = rngState;
  battle.rolledHigh = high;
  battle.rolledLow = low;

  // 8.2.2 Guerrilla War: As defender in battle, the Woodland Alliance deals hits equal to the higher roll,
  // and the attacker deals hits equal to the lower roll.
  const defenderGetsHigherRoll = battle.defender === 'alliance' && defPlayer.seatKind !== 'bot';
  const rawAttackerRoll = defenderGetsHigherRoll ? low : high;
  const rawDefenderRoll = defenderGetsHigherRoll ? high : low;

  // Count attacking and defending warriors (including Mercenaries, Allied warriors, Peacekeepers, Enclave Defense)
  const attackerMaxRoll = getMaxRolledHits(state, battle, battle.attacker, true);
  const defenderMaxRoll = getMaxRolledHits(state, battle, battle.defender, false);

  // 14.2.5 Looters: if Hundreds declared Looters, they deal 0 rolled hits
  let attackerRolledHits = battle.lootingDeclared ? 0 : Math.min(rawAttackerRoll, attackerMaxRoll);
  let defenderRolledHits = Math.min(rawDefenderRoll, defenderMaxRoll);

  // 17.6.1.I Banish (Twilight Council): attacker ignores rolled hits taken
  if (battle.banishMode) {
    defenderRolledHits = 0;
  }

  // Step 4 & 5: Extra Hits & Ignored Hits (4.3.4, 4.3.5)
  let attackerExtra = battle.attackerExtraHits;
  let defenderExtra = battle.defenderExtraHits;

  // 4.3.5.II Defenseless: If defender has no defending warriors (or 0 undamaged Swords for Vagabond), attacker deals +1 extra hit
  if (defenderMaxRoll === 0) {
    attackerExtra += 1;
  }

  // 7.8.3 Eyrie Commander Leader: +1 extra hit as attacker
  if (battle.attacker === 'eyrie' && attPlayer.eyrieLeader === 'commander') {
    attackerExtra += 1;
  }

  // 14.7.8 Hundreds Wrathful Mood: +1 extra hit as attacker in Warlord's clearing
  if (battle.attacker === 'hundreds' && attPlayer.mood === 'wrathful' && c.warlord) {
    attackerExtra += 1;
  }

  // 7.2.4 Vagabot 12th item: +1 extra hit as attacker
  if (
    (battle.attacker === 'vagabond' || battle.attacker === 'vagabond2') &&
    attPlayer.seatKind === 'bot' &&
    attPlayer.vagabondItems.filter((it) => !it.damaged).length >= 12
  ) {
    attackerExtra += 1;
  }

  // 10.7.1 Drillbit Duchy Captain Minister: +1 extra hit as attacker in tunnel clearing
  if (
    battle.attacker === 'duchy' &&
    attPlayer.seatKind === 'bot' &&
    attPlayer.swayedMinisters.includes('captain') &&
    c.tokens.some((t) => t.type === 'tunnel')
  ) {
    attackerExtra += 1;
  }

  // 13.2.5 Corvid Embedded Agents: As defender, if Corvids have a facedown plot token in the clearing, +1 extra hit
  if (
    battle.defender === 'corvid' &&
    c.tokens.some((t) => t.owner === 'corvid' && t.type === 'plot' && !t.faceUp)
  ) {
    defenderExtra += 1;
  }

  // 6.2.2 Automated Alliance Automated Ambush: As defender with >=1 warrior, +1 extra hit
  if (
    battle.defender === 'alliance' &&
    defPlayer.seatKind === 'bot' &&
    (c.warriors.alliance ?? 0) > 0
  ) {
    defenderExtra += 1;
  }

  // Crafted Persistent Battle Effects:
  // Brutal Tactics (attacker: +1 extra hit, defender scores 1 VP)
  if (
    (attPlayer.playArea.includes('std_brutal_1') || attPlayer.playArea.includes('std_brutal_2')) &&
    !battle.banishMode
  ) {
    attackerExtra += 1;
    scoreVp(state, battle.defender, 1, 'Brutal Tactics');
  }

  // Sappers (defender: discard to deal +1 extra hit)
  const sappersIdx = defPlayer.playArea.findIndex((id) => id === 'std_sappers_1' || id === 'std_sappers_2');
  if (sappersIdx >= 0) {
    const [sapCard] = defPlayer.playArea.splice(sappersIdx, 1);
    if (sapCard) discardCard(state, sapCard);
    defenderExtra += 1;
    addLog(state, battle.defender, `${FACTIONS[battle.defender].shortName} discarded Sappers for +1 extra hit!`);
  }

  // Armorers (discard to ignore all rolled hits taken)
  if (defenderRolledHits >= 2) {
    const armAttIdx = attPlayer.playArea.findIndex((id) => id === 'std_armorers_1' || id === 'std_armorers_2');
    if (armAttIdx >= 0) {
      const [armCard] = attPlayer.playArea.splice(armAttIdx, 1);
      if (armCard) discardCard(state, armCard);
      defenderRolledHits = 0;
      addLog(state, battle.attacker, `${FACTIONS[battle.attacker].shortName} discarded Armorers to ignore all rolled hits!`);
    }
  }
  if (attackerRolledHits >= 2) {
    const armDefIdx = defPlayer.playArea.findIndex((id) => id === 'std_armorers_1' || id === 'std_armorers_2');
    if (armDefIdx >= 0) {
      const [armCard] = defPlayer.playArea.splice(armDefIdx, 1);
      if (armCard) discardCard(state, armCard);
      attackerRolledHits = 0;
      addLog(state, battle.defender, `${FACTIONS[battle.defender].shortName} discarded Armorers to ignore all rolled hits!`);
    }
  }

  // Knave Captains battle abilities:
  // K.5.2 Arbiter: In Assault battles, take 1 extra hit to deal 1 extra hit
  if (battle.attacker === 'knaves' && battle.assaultMode && attPlayer.actingCaptain === 'arbiter') {
    attackerExtra += 1;
    defenderExtra += 1;
  }
  // K.12.2 Jailor: In Nab battles, deal 1 less hit to ignore 1 rolled hit taken
  if (battle.attacker === 'knaves' && battle.nabMode && attPlayer.actingCaptain === 'jailor' && defenderRolledHits > 0) {
    if (attackerRolledHits > 0) attackerRolledHits -= 1;
    else if (attackerExtra > 0) attackerExtra -= 1;
    defenderRolledHits = Math.max(0, defenderRolledHits - 1);
  }

  let totalHitsToDefender = attackerRolledHits + attackerExtra;
  let totalHitsToAttacker = defenderRolledHits + defenderExtra;

  if (doesSideIgnoreFirstHit(state, battle.clearingId, battle.defender, battle)) {
    totalHitsToDefender = Math.max(0, totalHitsToDefender - 1);
  }
  if (doesSideIgnoreFirstHit(state, battle.clearingId, battle.attacker, battle)) {
    totalHitsToAttacker = Math.max(0, totalHitsToAttacker - 1);
  }

  addLog(
    state,
    battle.attacker,
    `Battle in clearing ${battle.clearingId} (${FACTIONS[battle.attacker].shortName} vs ${FACTIONS[battle.defender].shortName}): rolled ${high}-${low} → Attacker deals ${totalHitsToDefender} hit(s), Defender deals ${totalHitsToAttacker} hit(s).`,
  );

  const buildingsAndTokensBefore =
    c.buildings.filter((b) => b.owner === battle.defender).length +
    c.tokens.filter((t) => t.owner === battle.defender).length;

  // Step 6: Deal Hits simultaneously (4.3.6)
  applyHitsToSide(state, battle, battle.defender, battle.attacker, totalHitsToDefender, true);
  applyHitsToSide(state, battle, battle.attacker, battle.defender, totalHitsToAttacker, false);

  const buildingsAndTokensAfter =
    c.buildings.filter((b) => b.owner === battle.defender).length +
    c.tokens.filter((t) => t.owner === battle.defender).length;

  // 7.8.4 Eyrie Despot Leader: Whenever you remove at least one enemy building or token in battle, score +1 extra VP
  if (
    buildingsAndTokensAfter < buildingsAndTokensBefore &&
    battle.attacker === 'eyrie' &&
    attPlayer.eyrieLeader === 'despot'
  ) {
    scoreVp(state, 'eyrie', 1, 'Despot Leader bonus');
  }
  if (
    buildingsAndTokensAfter < buildingsAndTokensBefore &&
    battle.defender === 'eyrie' &&
    defPlayer.eyrieLeader === 'despot'
  ) {
    scoreVp(state, 'eyrie', 1, 'Despot Leader bonus');
  }

  // 14.2.5 Looters resolution at end of battle
  if (
    battle.lootingDeclared &&
    battle.attacker === 'hundreds' &&
    getClearingRuler(state, battle.clearingId) === 'hundreds' &&
    defPlayer.craftedItems.length > 0
  ) {
    const stolen = defPlayer.craftedItems.shift()!;
    const isCmd = stolen === 'boot' || stolen === 'bag' || stolen === 'coins';
    const track = isCmd ? attPlayer.hoardCommand : attPlayer.hoardProwess;
    if (track.length < 4 && !track.includes(stolen)) track.push(stolen);
    else scoreVp(state, 'hundreds', 1, 'Looted Hoard overflow');
    addLog(state, 'hundreds', `Looters! Hundreds stole ${stolen} from ${FACTIONS[battle.defender].shortName}.`);
  }

  // 18.2.6 Have at Thee (Knaves): At end of battle where Captain attacked, place acclaim if Acting Captain is there
  if (
    battle.attacker === 'knaves' &&
    attPlayer.actingCaptain &&
    c.captains.includes(attPlayer.actingCaptain) &&
    attPlayer.acclaimInSupply > 0 &&
    !c.tokens.some((t) => t.type === 'acclaim')
  ) {
    c.tokens.push({
      id: `acclaim_${c.id}_${state.log.length}`,
      owner: 'knaves',
      type: 'acclaim',
    });
    attPlayer.acclaimInSupply -= 1;
    addLog(state, 'knaves', `Have at Thee! Knaves placed Acclaim in clearing ${c.id}.`);
    // K.7.2 Adventurer Captain: After you place acclaim at a ruin, draw 1 card
    if (attPlayer.actingCaptain === 'adventurer' && c.ruinItems.length > 0) {
      drawCards(state, 'knaves', 1);
    }
  }

  // 16.2.5 Fears Come to Pass (Lilypad Diaspora):
  // After a battle where an enemy attacks a defending Peaceful enclave, flip all Peaceful enclaves with that enemy's pieces to Militant and place 1 warrior at each
  if (
    battle.defender === 'diaspora' &&
    c.tokens.some((t) => t.type === 'enclave_peaceful')
  ) {
    triggerFearsComeToPass(state, battle.attacker);
  }

  finishBattle(state);
}

function getMaxRolledHits(
  state: GameState,
  battle: BattleContext,
  side: FactionId,
  isAttacker: boolean,
): number {
  const c = state.clearings[battle.clearingId]!;
  const p = state.players[side]!;

  if (side === 'vagabond' || side === 'vagabond2') {
    let total = countVagabondUndamagedSwords(p);
    if (isAttacker && battle.alliedFactionWithVagabond) {
      total += countFactionWarriorsInClearing(c, battle.alliedFactionWithVagabond);
    }
    return total;
  }

  let warriors = countFactionWarriorsInClearing(c, side);

  // Riverfolk Mercenaries (11.2.7.III)
  const activeFaction = state.factions[state.activePlayerIndex];
  if (
    side === activeFaction &&
    p.hasMercenariesThisTurn &&
    (state.turnPhase === 'daylight' || state.turnPhase === 'evening') &&
    battle.attacker !== 'riverfolk' &&
    battle.defender !== 'riverfolk'
  ) {
    warriors += c.warriors.riverfolk ?? 0;
  }

  // 17.2.5 Peacekeepers (Twilight Council):
  // When an enemy chooses another enemy as defender at an assembly, Council adds Council warriors as defending warriors
  if (
    !isAttacker &&
    side !== 'council' &&
    battle.attacker !== 'council' &&
    c.tokens.some((t) => t.type === 'assembly_closed' || t.type === 'assembly_governing')
  ) {
    warriors += c.warriors.council ?? 0;
  }

  // 16.2.2.Ia Enclave Defense (Frog Dominance):
  // When Diaspora is defending at an enclave, player with Frog Dominance adds their warriors as defending warriors
  if (
    !isAttacker &&
    side === 'diaspora' &&
    c.tokens.some((t) => t.type === 'enclave_peaceful' || t.type === 'enclave_militant')
  ) {
    const frogDomHolder = state.factions.find(
      (f) => f !== battle.attacker && state.players[f]?.activatedDominance === 'frog',
    );
    if (frogDomHolder) {
      warriors += countFactionWarriorsInClearing(c, frogDomHolder);
    }
  }

  return warriors;
}

function applyHitsToSide(
  state: GameState,
  battle: BattleContext,
  targetSide: FactionId,
  dealingSide: FactionId,
  hits: number,
  isTargetDefender: boolean,
): void {
  if (hits <= 0) return;
  const c = state.clearings[battle.clearingId]!;
  const targetPlayer = state.players[targetSide]!;

  // 17.6.1.I Banish (Twilight Council):
  // Defending warriors are not removed when hit; instead, force them to move to an adjacent clearing ignoring rule.
  // Cannot hit buildings or tokens.
  if (battle.banishMode && isTargetDefender) {
    if (targetSide === 'vagabond' || targetSide === 'vagabond2') return;
    const regularW = c.warriors[targetSide] ?? 0;
    const movedCount = Math.min(regularW, hits);
    if (movedCount > 0) {
      const adj = Object.values(state.clearings).find((other) => other.id !== c.id);
      if (adj) {
        c.warriors[targetSide] = regularW - movedCount;
        adj.warriors[targetSide] = (adj.warriors[targetSide] ?? 0) + movedCount;
        addLog(
          state,
          'council',
          `Banish! Forced ${movedCount} ${FACTIONS[targetSide].shortName} warrior(s) to move from clearing ${c.id} to clearing ${adj.id}.`,
        );
      }
    }
    return;
  }

  // Vagabond taking hits (9.2.7 & 9.2.9.IId)
  if (targetSide === 'vagabond' || targetSide === 'vagabond2') {
    let remaining = hits;
    if (battle.alliedFactionWithVagabond) {
      const ally = battle.alliedFactionWithVagabond;
      const allyW = c.warriors[ally] ?? 0;
      const allyTake = Math.min(allyW, Math.floor(remaining / 2));
      if (allyTake > 0) {
        removeWarriorsFromClearing(state, c.id, ally, allyTake, dealingSide, { inBattle: true });
        remaining -= allyTake;
      }
    }
    damageVagabondItems(state, targetSide, remaining);
    return;
  }

  let remaining = hits;

  // 18.2.6 Have at Thee & 18.5.1.IV.b Assault (Knaves):
  // When a Captain attacks a faction in battle, take 1 defending warrior hit (or all in Assault) as Prisoner into adjacent forest with no Prisoners
  if (
    dealingSide === 'knaves' &&
    isTargetDefender &&
    c.captains.length > 0 &&
    (c.warriors[targetSide] ?? 0) > 0
  ) {
    const maxPrisonersToTake = battle.assaultMode ? remaining : 1;
    const availableW = c.warriors[targetSide] ?? 0;
    const emptyForests = Object.values(state.forests).filter(
      (f) =>
        f.adjacentClearings.includes(c.id) &&
        Object.values(f.prisoners).reduce((acc, v) => acc + (v ?? 0), 0) === 0,
    );
    const prisonerCount = Math.min(maxPrisonersToTake, availableW, emptyForests.length);
    for (let i = 0; i < prisonerCount; i++) {
      const forest = emptyForests[i]!;
      c.warriors[targetSide] = (c.warriors[targetSide] ?? 0) - 1;
      forest.prisoners[targetSide] = (forest.prisoners[targetSide] ?? 0) + 1;
      remaining -= 1;
    }
    if (prisonerCount > 0) {
      addLog(state, 'knaves', `Knaves captured ${prisonerCount} ${FACTIONS[targetSide].shortName} warrior(s) as Prisoner(s)!`);
    }
  }

  // 18.5.1.IV.d Nab (Knaves): If Acting Captain is hit, move it to an adjacent forest instead of removing it
  if (targetSide === 'knaves' && battle.nabMode) {
    const skunksHere = c.warriors.knaves ?? 0;
    const skunkLoss = Math.min(skunksHere, remaining);
    if (skunkLoss > 0) {
      removeWarriorsFromClearing(state, c.id, 'knaves', skunkLoss, dealingSide, { inBattle: true });
      remaining -= skunkLoss;
    }
    if (remaining > 0 && targetPlayer.actingCaptain && c.captains.includes(targetPlayer.actingCaptain)) {
      const adjForest = Object.values(state.forests).find((f) => f.adjacentClearings.includes(c.id));
      if (adjForest) {
        c.captains = c.captains.filter((cap) => cap !== targetPlayer.actingCaptain);
        adjForest.captains.push(targetPlayer.actingCaptain);
        remaining -= 1;
        addLog(state, 'knaves', `Nab! Acting Captain escaped into ${adjForest.name}.`);
      }
    }
  }

  // 11.2.7.IIIa Mercenaries hit splitting
  const activeFaction = state.factions[state.activePlayerIndex];
  const usingMercs =
    targetSide === activeFaction &&
    targetPlayer.hasMercenariesThisTurn &&
    (state.turnPhase === 'daylight' || state.turnPhase === 'evening') &&
    dealingSide !== 'riverfolk' &&
    (c.warriors.riverfolk ?? 0) > 0;

  if (usingMercs && remaining > 0) {
    const mercCount = c.warriors.riverfolk ?? 0;
    const ownCount = countFactionWarriorsInClearing(c, targetSide);
    const totalW = mercCount + ownCount;
    const totalToRemove = Math.min(totalW, remaining);
    const ownRemove = Math.min(ownCount, Math.ceil(totalToRemove / 2));
    const mercRemove = Math.min(mercCount, totalToRemove - ownRemove);
    if (ownRemove > 0) {
      removeWarriorsFromClearing(state, c.id, targetSide, ownRemove, dealingSide, {
        isDefendingInBattle: isTargetDefender,
        inBattle: true,
      });
    }
    if (mercRemove > 0) {
      // 11.2.7.IIIb: Vagabond removing mercenaries does not make Riverfolk Hostile
      c.warriors.riverfolk = mercCount - mercRemove;
      state.players.riverfolk.warriorsInSupply += mercRemove;
    }
    remaining -= ownRemove + mercRemove;
  } else if (remaining > 0) {
    const wRemoved = removeWarriorsFromClearing(state, c.id, targetSide, remaining, dealingSide, {
      isDefendingInBattle: isTargetDefender,
      inBattle: true,
    });
    remaining -= wRemoved;
  }

  // 17.2.5 Peacekeepers: Council warriors take hits after defender's own warriors are removed
  if (
    remaining > 0 &&
    isTargetDefender &&
    targetSide !== 'council' &&
    dealingSide !== 'council' &&
    c.tokens.some((t) => t.type === 'assembly_closed' || t.type === 'assembly_governing') &&
    (c.warriors.council ?? 0) > 0
  ) {
    const councilRemoved = removeWarriorsFromClearing(state, c.id, 'council', remaining, dealingSide, {
      isDefendingInBattle: true,
      inBattle: true,
    });
    remaining -= councilRemoved;
  }

  // 4.3.6 Remove tokens and buildings after all warriors are removed
  // (Clockwork 1.2.1: bots remove tokens before buildings; in general tokens before buildings preserves building tracks)
  while (remaining > 0) {
    const tokIdx = c.tokens.findIndex((t) => t.owner === targetSide && t.type !== 'keep');
    if (tokIdx >= 0) {
      removeTokenFromClearing(state, c.id, tokIdx, dealingSide, { inBattle: true });
      remaining -= 1;
      continue;
    }
    const bldIdx = c.buildings.findIndex((b) => b.owner === targetSide);
    if (bldIdx >= 0) {
      removeBuildingFromClearing(state, c.id, bldIdx, dealingSide, true);
      remaining -= 1;
      continue;
    }
    const keepIdx = c.tokens.findIndex((t) => t.owner === targetSide && t.type === 'keep');
    if (keepIdx >= 0) {
      removeTokenFromClearing(state, c.id, keepIdx, dealingSide, { inBattle: true });
      remaining -= 1;
      continue;
    }
    break;
  }
}

export function finishBattle(state: GameState): void {
  state.activeBattle = null;
}
