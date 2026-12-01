import React, { useState } from 'react';
import { chooseAction } from '@/game/ai';
import {
  ALL_CARDS,
  FACTIONS,
} from '@/game/cards';
import { canInitiateBattle } from '@/game/combat';
import { canCraftCard } from '@/game/engine';
import { factionModuleFor } from '@/game/factions';
import {
  canMoveBetween,
  getAdjacentClearings,
  isFerryMove,
} from '@/game/rules';
import type {
  Action,
  GameState,
} from '@/game/types';
import { FactionEmblem, ItemIcon, SUIT_COLORS, SuitIcon } from './svgArt';
import type { FactionActionProps } from './actions/types';
import { MarquiseActions } from './actions/MarquiseActions';
import { EyrieActions } from './actions/EyrieActions';
import { AllianceActions } from './actions/AllianceActions';
import { VagabondActions } from './actions/VagabondActions';
import { LizardActions } from './actions/LizardActions';
import { RiverfolkActions } from './actions/RiverfolkActions';
import { DuchyActions } from './actions/DuchyActions';
import { CorvidActions } from './actions/CorvidActions';
import { HundredsActions } from './actions/HundredsActions';
import { KeepersActions } from './actions/KeepersActions';
import { DiasporaActions } from './actions/DiasporaActions';
import { CouncilActions } from './actions/CouncilActions';
import { KnavesActions } from './actions/KnavesActions';
import { CrossFactionActions } from './actions/CrossFactionActions';
import { CoreCardsPanel } from './CoreCardsPanel';

interface ActionPanelProps {
  game: GameState;
  selectedClearingId: number | null;
  onDispatch: (action: Action) => boolean;
}

export const ActionPanel: React.FC<ActionPanelProps> = ({
  game,
  selectedClearingId,
  onDispatch,
}) => {
  const activeFaction = game.factions[game.activePlayerIndex]!;
  const p = game.players[activeFaction]!;

  const [moveFrom, setMoveFrom] = useState<number>(1);
  const [moveTo, setMoveTo] = useState<number>(2);
  const [moveCount, setMoveCount] = useState<number>(1);
  const [selectedCardId, setSelectedCardId] = useState<string>('');
  // M.3.5 Ferry / Foxburrow (landmarks agent): extra move destinations in the shared Move bar.
  const [moveByFerry, setMoveByFerry] = useState(false);
  const ferryTargets = Object.values(game.clearings).filter((c) => isFerryMove(game, moveFrom, c.id)).map((c) => c.id);
  const moveTargets = [...new Set([...getAdjacentClearings(game, moveFrom, activeFaction, { moving: true }), ...(moveByFerry ? ferryTargets : [])])].filter((id) => id !== moveFrom);
  const useFerryNow = moveByFerry && ferryTargets.includes(moveTo);

  const curClearingId = selectedClearingId ?? 1;
  const effectiveCardId = p.hand.includes(selectedCardId) ? selectedCardId : p.hand[0] ?? '';
  const actionProps: FactionActionProps = { game, p, activeFaction, curClearingId, effectiveCardId, onDispatch, moveFrom, moveTo, moveCount };
  // Generic Move / Battle exist only for factions whose module pays for them (others move/battle via their own actions).
  const factionMod = factionModuleFor(activeFaction);
  const genericMove = Boolean(factionMod?.payForMove);
  const genericBattle = Boolean(factionMod?.payForBattle);

  // Pending Prompt Bar (Interrupts: Ambush, Outrage, Field Hospitals, Discard down to 5, Hireling pick)
  if (game.pendingPrompts.length > 0) {
    const prompt = game.pendingPrompts[0]!;
    return (
      <div className="prompt-banner">
        <div className="prompt-header">
          <FactionEmblem faction={prompt.faction} size={26} />
          <strong>{FACTIONS[prompt.faction].name} Decision Required:</strong>
          <span>{prompt.promptText}</span>
        </div>
        <div className="prompt-options">
          {(prompt.options ?? []).map((opt) => (
            <button
              key={opt.key}
              className="btn btn-primary"
              onClick={() =>
                onDispatch({
                  type: 'answerPrompt',
                  faction: prompt.faction,
                  choice: opt.key,
                })
              }
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const handleAiMove = () => {
    const suggested = chooseAction(game, activeFaction);
    if (suggested) onDispatch(suggested);
  };

  return (
    <div className="action-panel">
      {/* Turn Header & Phase Controls */}
      <div className="turn-header-bar">
        <div className="turn-actor">
          <FactionEmblem faction={activeFaction} size={30} />
          <div>
            <div className="turn-title">
              Turn {game.turnNumber} · {FACTIONS[activeFaction].name} ({p.name})
            </div>
            <div className="turn-phase-pills">
              {(['birdsong', 'daylight', 'evening'] as const).map((ph) => (
                <span
                  key={ph}
                  className={`phase-pill ${game.turnPhase === ph ? 'active' : ''}`}
                >
                  {ph.toUpperCase()}
                </span>
              ))}
              {activeFaction === 'marquise' && game.turnPhase === 'daylight' && (
                <span className="action-badge">Actions: {p.actionsRemaining}</span>
              )}
              {activeFaction === 'alliance' && game.turnPhase === 'evening' && (
                <span className="action-badge">Military Ops: {p.militaryOpsRemaining}</span>
              )}
              {activeFaction === 'corvid' && game.turnPhase === 'daylight' && (
                <span className="action-badge">Actions: {p.actionsRemaining}</span>
              )}
              {activeFaction === 'duchy' && game.turnPhase === 'daylight' && (
                <span className="action-badge">Assembly Actions: {p.actionsRemaining}</span>
              )}
              {activeFaction === 'hundreds' && game.turnPhase === 'daylight' && (
                <span className="action-badge">
                  Command: {p.commandRemaining} · Prowess: {p.advanceRemaining}
                </span>
              )}
              {activeFaction === 'diaspora' && game.turnPhase === 'daylight' && (
                <span className="action-badge">Actions: {p.actionsRemaining}</span>
              )}
              {activeFaction === 'knaves' && game.turnPhase === 'daylight' && (
                <span className="action-badge">Captain Actions: {p.actionsRemaining}</span>
              )}
            </div>
          </div>
        </div>

        <div className="turn-header-actions">
          <button className="btn btn-secondary" onClick={handleAiMove} title="Let AI play one step">
            Auto-Step AI
          </button>
          <button
            className="btn btn-accent"
            onClick={() => onDispatch({ type: 'endPhase', faction: activeFaction })}
          >
            End {game.turnPhase.charAt(0).toUpperCase() + game.turnPhase.slice(1)} →
          </button>
        </div>
      </div>

      {/* Active Player's Hand & Crafting */}
      <div className="hand-strip">
        <div className="hand-strip-label">
          Hand ({p.hand.length}):
        </div>
        {p.hand.length === 0 && <span className="muted-text">No cards in hand</span>}
        {p.hand.map((cid) => {
          const cDef = ALL_CARDS[cid];
          if (!cDef) return null;
          const isSelected = effectiveCardId === cid;
          const craftable = canCraftCard(game, activeFaction, cid);
          return (
            <div
              key={cid}
              className={`hand-card ${isSelected ? 'selected' : ''}`}
              style={{ '--suit': SUIT_COLORS[cDef.suit]?.bg } as React.CSSProperties}
              onClick={() => setSelectedCardId(cid)}
            >
              <div className="hand-card-top">
                <SuitIcon suit={cDef.suit} size={16} />
                <span className="hand-card-name">{cDef.name}</span>
              </div>
              {cDef.craftCost.length > 0 && (
                <div className="hand-card-cost">
                  Cost:{' '}
                  {cDef.craftCost.map((s, idx) => (
                    <SuitIcon key={idx} suit={s} size={13} />
                  ))}
                  {cDef.craftItem && (
                    <span className="craft-reward">
                      → <ItemIcon item={cDef.craftItem} size={16} /> +{cDef.craftVp}VP
                    </span>
                  )}
                </div>
              )}
              <div className="hand-card-text">{cDef.text}</div>
              <div className="hand-card-buttons">
                {craftable && (
                  <button
                    className="btn btn-xs btn-primary"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDispatch({ type: 'craftCard', faction: activeFaction, cardId: cid });
                    }}
                  >
                    Craft
                  </button>
                )}
                {cDef.kind === 'dominance' && game.turnPhase === 'daylight' && (
                  <button
                    className="btn btn-xs btn-accent"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDispatch({ type: 'activateDominance', faction: activeFaction, cardId: cid });
                    }}
                  >
                    {activeFaction === 'vagabond' || activeFaction === 'vagabond2'
                      ? 'Form Coalition'
                      : 'Activate Dominance'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Shared Move & Battle Bar + Faction-Specific Actions */}
      <div className="action-groups-grid">
        {/* Standard Move & Battle Group */}
        {activeFaction !== 'vagabond' && activeFaction !== 'vagabond2' && (
          <div className="action-box">
            <h4>{genericMove || genericBattle ? 'Move & Battle' : 'Move selection'} (Clearing #{curClearingId})</h4>
            <div className="action-row">
              <label>
                From
                <select value={moveFrom} onChange={(e) => setMoveFrom(Number(e.target.value))}>
                  {Object.values(game.clearings).map((c) => (
                    <option key={c.id} value={c.id}>
                      #{c.id} ({c.warriors[activeFaction] ?? 0}w)
                    </option>
                  ))}
                </select>
              </label>
              <label>
                To
                <select value={moveTo} onChange={(e) => setMoveTo(Number(e.target.value))}>
                  {moveTargets.map((toId) => (
                    <option key={toId} value={toId}>
                      #{toId}
                    </option>
                  ))}
                </select>
              </label>
              {ferryTargets.length > 0 && (
                <label className="checkbox-label" title="M.3.5: once per turn, move with the Ferry to a clearing it reaches and draw a card">
                  <input type="checkbox" checked={moveByFerry} onChange={(e) => setMoveByFerry(e.target.checked)} /> Ferry
                </label>
              )}
              <label>
                Warriors
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={moveCount}
                  onChange={(e) => setMoveCount(Math.max(1, Number(e.target.value)))}
                  style={{ width: 52 }}
                />
              </label>
              {genericMove && (
                <button
                  className="btn btn-sm"
                  disabled={!canMoveBetween(game, activeFaction, moveFrom, moveTo, { useFerry: useFerryNow })}
                  onClick={() =>
                    onDispatch({
                      type: 'move',
                      faction: activeFaction,
                      fromClearingId: moveFrom,
                      toClearingId: moveTo,
                      count: moveCount,
                      ...(useFerryNow ? { useFerry: true } : {}),
                    })
                  }
                >
                  Move
                </button>
              )}
            </div>

            {genericBattle && (
            <div className="action-row" style={{ marginTop: 6 }}>
              <span>Battle in #{curClearingId}:</span>
              {game.factions
                .filter((f) => f !== activeFaction && canInitiateBattle(game, activeFaction, f, curClearingId))
                .map((def) => (
                  <button
                    key={def}
                    className="btn btn-sm btn-danger"
                    onClick={() =>
                      onDispatch({
                        type: 'battle',
                        faction: activeFaction,
                        clearingId: curClearingId,
                        defender: def,
                      })
                    }
                  >
                    Battle {FACTIONS[def].shortName}
                  </button>
                ))}
            </div>
            )}
          </div>
        )}

        <MarquiseActions {...actionProps} />

        <EyrieActions {...actionProps} />

        <AllianceActions {...actionProps} />

        <VagabondActions {...actionProps} />

        <LizardActions {...actionProps} />

        <RiverfolkActions {...actionProps} />

        <DuchyActions {...actionProps} />

        <CorvidActions {...actionProps} />

        <HundredsActions {...actionProps} />

        <KeepersActions {...actionProps} />

        <DiasporaActions {...actionProps} />

        <CouncilActions {...actionProps} />

        <KnavesActions {...actionProps} />
        <CrossFactionActions {...actionProps} />
        <CoreCardsPanel {...actionProps} />

        {/* Mountain Map Closed Path Excavation */}
        {game.closedPaths.length > 0 && game.turnPhase === 'daylight' && !game.usedClosedPathThisTurn && effectiveCardId && (
          <div className="action-box">
            <h4>Mountain Map Closed Paths (+1 VP)</h4>
            <div className="action-row">
              {game.closedPaths.map(([a, b], idx) => (
                <button
                  key={idx}
                  className="btn btn-xs"
                  onClick={() =>
                    onDispatch({
                      type: 'removeClosedPath',
                      faction: activeFaction,
                      clearingA: a,
                      clearingB: b,
                      cardId: effectiveCardId,
                    })
                  }
                >
                  Open Path #{a}–#{b}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
