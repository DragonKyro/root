import React, { useState } from 'react';
import { ALL_CARDS, FACTIONS, HIRELING_DEFS } from '@/game/cards';
import { availableCraftedItems, describeHirelingPieces, hirelingActionReady, hirelingTiming } from '@/game/hirelings';
import { hirelingHasPiecesIn, isHirelingEnemyOf } from '@/game/hirelingPieces';
import type { Action, ActiveHireling, FactionId, HirelingId } from '@/game/types';
import type { FactionActionProps } from './types';

/**
 * Hireling actions for the hirelings the active player controls (Appendix H), plus battling enemy
 * hirelings in the selected clearing. Uses the selected board clearing, the shared Move bar
 * (From / To / Warriors) and the selected hand card. Owner: Hirelings agent.
 */
export const HirelingsPanel: React.FC<FactionActionProps> = (props) => {
  const { game, activeFaction, curClearingId, onDispatch } = props;
  const [target, setTarget] = useState<string>('');
  const [second, setSecond] = useState<string>('');
  if (game.hirelings.length === 0 || game.phase === 'gameOver') return null;

  const mine = game.hirelings.filter((h) => h.controller === activeFaction);
  const enemyHere = game.hirelings.filter((h) => isHirelingEnemyOf(game, h, activeFaction) && hirelingHasPiecesIn(game, h, curClearingId));
  if (mine.length === 0 && enemyHere.length === 0) return null;

  // Target choices in the selected clearing: other factions with pieces, and hirelings with pieces.
  const factionTargets = game.factions.filter((f) => f !== activeFaction);
  const hirelingTargets = game.hirelings.filter((h) => hirelingHasPiecesIn(game, h, curClearingId));
  const parseTarget = (v: string): { targetFaction?: FactionId; targetHireling?: HirelingId } =>
    v.startsWith('h:') ? { targetHireling: v.slice(2) as HirelingId } : v ? { targetFaction: v as FactionId } : {};

  const targetSelect = (label: string, value: string, set: (v: string) => void, withHirelings = true) => (
    <label>
      {label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">—</option>
        {factionTargets.map((f) => (
          <option key={f} value={f}>
            {FACTIONS[f].shortName}
          </option>
        ))}
        {withHirelings &&
          hirelingTargets.map((h) => (
            <option key={h.id} value={`h:${h.id}`}>
              {h.name}
            </option>
          ))}
      </select>
    </label>
  );

  return (
    <div className="action-box">
      <h4>Hirelings (Clearing #{curClearingId})</h4>
      <div className="action-row">
        {targetSelect('Target', target, setTarget)}
        {mine.some((h) => h.id === 'warmSunProphets' && !h.demoted) && targetSelect('Defender', second, setSecond)}
      </div>
      {mine.map((h) => (
        <HirelingRow key={h.id} h={h} {...props} tgt={parseTarget(target)} second={second} />
      ))}
      {enemyHere.length > 0 && (
        <div className="action-row" style={{ marginTop: 6 }}>
          <span className="muted-text">Battle enemy hirelings in #{curClearingId}:</span>
          {enemyHere.map((h) => (
            <button
              key={h.id}
              className="btn btn-sm btn-danger"
              onClick={() => onDispatch({ type: 'battleHireling', faction: activeFaction, clearingId: curClearingId, hirelingId: h.id })}
            >
              Battle {h.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const HirelingRow: React.FC<
  FactionActionProps & { h: ActiveHireling; tgt: { targetFaction?: FactionId; targetHireling?: HirelingId }; second: string }
> = ({ game, h, activeFaction, curClearingId, effectiveCardId, onDispatch, moveFrom, moveTo, moveCount, tgt, second }) => {
  const def = HIRELING_DEFS[h.id];
  const ready = hirelingActionReady(game, h);
  const timing = hirelingTiming(h);
  const base = { type: 'useHireling' as const, faction: activeFaction, hirelingId: h.id };
  const go = (extra: Partial<Extract<Action, { type: 'useHireling' }>>) => onDispatch({ ...base, ...extra });
  const hasTarget = Boolean(tgt.targetFaction || tgt.targetHireling);
  const tName = tgt.targetHireling ? game.hirelings.find((x) => x.id === tgt.targetHireling)?.name : tgt.targetFaction ? FACTIONS[tgt.targetFaction].shortName : '';
  const card = effectiveCardId ? ALL_CARDS[effectiveCardId] : undefined;
  const key = `${h.id}:${h.demoted ? 'D' : 'P'}`;

  const btn = (label: string, extra: Partial<Extract<Action, { type: 'useHireling' }>>, disabled = false, danger = false) => (
    <button key={label} className={`btn btn-sm${danger ? ' btn-danger' : ''}`} disabled={!ready || disabled} onClick={() => go(extra)}>
      {label}
    </button>
  );

  const buttons: React.ReactNode[] = [];
  switch (key) {
    case 'forestPatrol:P':
      buttons.push(btn(`Move #${moveFrom}→#${moveTo} ×${moveCount}`, { clearingId: moveFrom, toClearingId: moveTo, count: moveCount }));
      buttons.push(btn(`Move #${moveFrom}→#${moveTo} & battle ${tName}`, { clearingId: moveFrom, toClearingId: moveTo, count: moveCount, ...tgt }, !hasTarget, true));
      buttons.push(btn(`Battle ${tName} at #${curClearingId}`, { clearingId: curClearingId, ...tgt }, !hasTarget, true));
      break;
    case 'lastDynasty:P':
      buttons.push(btn(`Place 2 at #${curClearingId}`, { clearingId: curClearingId }));
      buttons.push(btn(`Place at #${curClearingId} & battle ${tName}`, { clearingId: curClearingId, ...tgt }, !hasTarget, true));
      buttons.push(btn(`Place at #${curClearingId}, move to #${moveTo} & battle ${tName}`, { clearingId: curClearingId, toClearingId: moveTo, ...tgt }, !hasTarget, true));
      break;
    case 'springUprising:P':
      buttons.push(btn('Roll uprising die', {}));
      break;
    case 'theExile:P': {
      const first = !h.usedDaylightThisTurn;
      const count = first ? Math.max(1, Math.min(moveCount, availableCraftedItems(game, activeFaction))) : undefined;
      buttons.push(btn(`${first ? `Exhaust ${count} item(s): ` : ''}move Exile to #${curClearingId}`, { count, toClearingId: curClearingId }));
      buttons.push(btn(`${first ? `Exhaust ${count} item(s): ` : ''}remove ${tName} warrior`, { count, ...tgt, pieceKind: 'warrior' }, !hasTarget, true));
      if (!first) buttons.push(<span key="steps" className="tag-chip">{h.stepsRemaining ?? 0} step(s) left</span>);
      break;
    }
    case 'theExile:D':
      buttons.push(btn('Exhaust 1 item: draw 1', {}, availableCraftedItems(game, activeFaction) <= 0));
      break;
    case 'riverfolkFlotilla:P':
      buttons.push(btn(`Sail to #${curClearingId}`, { toClearingId: curClearingId }));
      buttons.push(btn(`Sail to #${curClearingId} & battle ${tName}`, { toClearingId: curClearingId, ...tgt }, !hasTarget, true));
      buttons.push(btn(`Battle ${tName} here`, { ...tgt }, !hasTarget, true));
      break;
    case 'warmSunProphets:P':
      buttons.push(btn(`Place Prophet at #${curClearingId}`, { clearingId: curClearingId }));
      buttons.push(
        btn(
          `Place & force ${tName} to battle ${second ? (second.startsWith('h:') ? second.slice(2) : FACTIONS[second as FactionId]?.shortName) : '?'}`,
          {
            clearingId: curClearingId,
            targetFaction: tgt.targetFaction,
            defender: second && !second.startsWith('h:') ? (second as FactionId) : undefined,
            targetHireling: second.startsWith('h:') ? (second.slice(2) as HirelingId) : undefined,
          },
          !tgt.targetFaction || !second,
          true,
        ),
      );
      break;
    case 'warmSunProphets:D':
      buttons.push(btn(`Reveal ${card?.name ?? 'card'}: place warrior at #${curClearingId}`, { cardId: effectiveCardId, clearingId: curClearingId }, !effectiveCardId));
      break;
    case 'highwayBandits:P':
      buttons.push(btn(`Bandit on path #${moveFrom}–#${moveTo}`, { clearingId: moveFrom, toClearingId: moveTo }));
      break;
    case 'highwayBandits:D':
      buttons.push(btn(`Move #${moveFrom}→#${moveTo} ×${moveCount}`, { clearingId: moveFrom, toClearingId: moveTo, count: moveCount }));
      buttons.push(btn(`Battle ${tName} at #${curClearingId}`, { clearingId: curClearingId, ...tgt }, !hasTarget, true));
      break;
    case 'sunwardExpedition:P':
      buttons.push(btn(`Place Expedition at #${curClearingId}`, { clearingId: curClearingId }));
      break;
    case 'corvidSpies:P':
      buttons.push(btn(`Place Spy at #${curClearingId}`, { clearingId: curClearingId }));
      buttons.push(btn(`Place at #${curClearingId} & move Spy #${moveFrom}→#${moveTo}`, { clearingId: curClearingId, fromClearingId: moveFrom, toClearingId: moveTo }));
      break;
    case 'furiousProtector:P':
      buttons.push(btn(`Move Protector to #${curClearingId}`, { toClearingId: curClearingId }));
      break;
    case 'flameBearers:P':
      buttons.push(btn(`Move #${moveFrom}→#${moveTo} & burn ${tName || 'enemy'}`, { clearingId: moveFrom, toClearingId: moveTo, count: moveCount, ...tgt }));
      buttons.push(btn(`Burn ${tName || 'enemy'} piece at #${curClearingId}`, { clearingId: curClearingId, ...tgt }, false, true));
      break;
    case 'flameBearers:D':
      buttons.push(btn(`Exhaust item: move #${moveFrom}→#${moveTo}`, { mode: 'move', clearingId: moveFrom, toClearingId: moveTo, count: moveCount }, availableCraftedItems(game, activeFaction) <= 0));
      buttons.push(btn(`Exhaust item: battle ${tName} at #${curClearingId}`, { mode: 'battle', clearingId: curClearingId, ...tgt }, !hasTarget || availableCraftedItems(game, activeFaction) <= 0, true));
      break;
    case 'vaultKeepers:P':
      buttons.push(btn(`Vault + Keeper at #${curClearingId}`, { clearingId: curClearingId }));
      break;
    case 'popularBand:P':
      buttons.push(btn(`Place Band at #${curClearingId}`, { clearingId: curClearingId }));
      break;
    case 'popularBand:D':
      buttons.push(btn(`Give ${card?.name ?? 'card'} to ${tName}, draw 1`, { cardId: effectiveCardId, targetFaction: tgt.targetFaction }, !effectiveCardId || !tgt.targetFaction));
      break;
    default:
      break;
  }

  const timingLabel = timing === 'birdsong' ? 'Start of Birdsong' : timing === 'daylight' ? 'Once in Daylight' : 'Ability';
  return (
    <div className="action-row" style={{ marginTop: 6, flexWrap: 'wrap' }}>
      <span className="tag-chip" title={h.demoted ? def.demotedText : def.promotedText}>
        {h.name} · {h.controlMarkers} ctrl · {timingLabel}
        {timing !== 'ability' && !ready ? ' (used / not now)' : ''}
      </span>
      {buttons}
      <span className="muted-text" style={{ fontSize: '0.8em' }}>
        {describeHirelingPieces(game, h) || (h.demoted ? def.demotedText : def.promotedText)}
      </span>
    </div>
  );
};
