import React, { useState } from 'react';
import { chooseAction } from '@/game/ai';
import {
  ALL_CARDS,
  ALL_QUESTS,
  ALLIANCE_SYMPATHY_COST,
  DUCHY_MINISTERS,
  FACTIONS,
  HUNDREDS_MOODS,
  KNAVE_CAPTAINS,
} from '@/game/cards';
import { canInitiateBattle } from '@/game/combat';
import { canCraftCard } from '@/game/engine';
import {
  canMoveBetween,
  cardMatchesClearing,
  getAdjacentClearings,
  getEyrieCurrentDecreeColumn,
} from '@/game/rules';
import type {
  Action,
  BaseSuit,
  DecreeColumn,
  GameState,
  MinisterId,
  MoodId,
  PlotType,
  RelicType,
  RetinueColumn,
} from '@/game/types';
import { FactionEmblem, ItemIcon, SuitIcon } from './svgArt';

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
  const [decreeCol, setDecreeCol] = useState<DecreeColumn>('recruit');
  const [ retinueCol, setRetinueCol] = useState<RetinueColumn>('battleDelve');
  const [selectedPlotType, setSelectedPlotType] = useState<PlotType>('bomb');
  const [selectedRelicType, setSelectedRelicType] = useState<RelicType>('figure');

  const curClearingId = selectedClearingId ?? 1;
  const effectiveCardId = p.hand.includes(selectedCardId) ? selectedCardId : p.hand[0] ?? '';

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
            <h4>Move &amp; Battle (Clearing #{curClearingId})</h4>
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
                  {getAdjacentClearings(game, moveFrom, activeFaction).map((toId) => (
                    <option key={toId} value={toId}>
                      #{toId}
                    </option>
                  ))}
                </select>
              </label>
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
              <button
                className="btn btn-sm"
                disabled={!canMoveBetween(game, activeFaction, moveFrom, moveTo)}
                onClick={() =>
                  onDispatch({
                    type: 'move',
                    faction: activeFaction,
                    fromClearingId: moveFrom,
                    toClearingId: moveTo,
                    count: moveCount,
                  })
                }
              >
                Move
              </button>
            </div>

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
          </div>
        )}

        {/* MARQUISE DE CAT */}
        {activeFaction === 'marquise' && game.turnPhase === 'daylight' && (
          <div className="action-box">
            <h4>Marquise Daylight Actions (Clearing #{curClearingId})</h4>
            <div className="action-row">
              {(['sawmill', 'workshop', 'recruiter'] as const).map((bType) => (
                <button
                  key={bType}
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'marquiseBuild',
                      faction: 'marquise',
                      clearingId: curClearingId,
                      buildingType: bType,
                    })
                  }
                >
                  Build {bType} (#{curClearingId})
                </button>
              ))}
              <button
                className="btn btn-sm"
                disabled={p.recruitedThisTurn}
                onClick={() => onDispatch({ type: 'marquiseRecruit', faction: 'marquise' })}
              >
                Recruit All
              </button>
              {effectiveCardId && (
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'marquiseOverwork',
                      faction: 'marquise',
                      clearingId: curClearingId,
                      cardId: effectiveCardId,
                    })
                  }
                >
                  Overwork (#{curClearingId})
                </button>
              )}
              {effectiveCardId && ALL_CARDS[effectiveCardId]?.suit === 'bird' && (
                <button
                  className="btn btn-sm btn-accent"
                  onClick={() =>
                    onDispatch({
                      type: 'marquiseSpendBird',
                      faction: 'marquise',
                      cardId: effectiveCardId,
                    })
                  }
                >
                  Spend Bird (+1 Action)
                </button>
              )}
            </div>
          </div>
        )}

        {/* EYRIE DYNASTIES */}
        {activeFaction === 'eyrie' && (
          <div className="action-box">
            <h4>Eyrie Decree ({getEyrieCurrentDecreeColumn(p) ?? 'Birdsong Add'})</h4>
            {game.turnPhase === 'birdsong' && (
              <div className="action-row">
                <select
                  value={decreeCol}
                  onChange={(e) => setDecreeCol(e.target.value as DecreeColumn)}
                >
                  <option value="recruit">Recruit</option>
                  <option value="move">Move</option>
                  <option value="battle">Battle</option>
                  <option value="build">Build</option>
                </select>
                <button
                  className="btn btn-sm btn-primary"
                  disabled={!effectiveCardId || p.decreeCardsAddedThisTurn >= 2}
                  onClick={() =>
                    onDispatch({
                      type: 'eyrieAddToDecree',
                      faction: 'eyrie',
                      cardId: effectiveCardId,
                      column: decreeCol,
                    })
                  }
                >
                  Add Selected Card to [{decreeCol.toUpperCase()}] ({p.decreeCardsAddedThisTurn}/2)
                </button>
              </div>
            )}
            {game.turnPhase === 'daylight' && (() => {
              const curCol = getEyrieCurrentDecreeColumn(p);
              if (!curCol) return <span>All Decree columns resolved!</span>;
              const nextCard = p.decree[curCol].find((cid) => !p.decreeResolved[curCol].includes(cid));
              if (!nextCard) return null;
              return (
                <div className="action-row">
                  <span>
                    Resolving <strong>{curCol.toUpperCase()}</strong> with{' '}
                    <strong>{ALL_CARDS[nextCard]?.name}</strong> ({ALL_CARDS[nextCard]?.suit}):
                  </span>
                  <button
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      const def = game.factions.find(
                        (f) => f !== 'eyrie' && canInitiateBattle(game, 'eyrie', f, curClearingId),
                      );
                      onDispatch({
                        type: 'eyrieResolveDecree',
                        faction: 'eyrie',
                        column: curCol,
                        cardId: nextCard,
                        clearingId: curClearingId,
                        toClearingId: moveTo,
                        count: moveCount,
                        defender: def,
                      });
                    }}
                  >
                    Resolve in Clearing #{curClearingId}
                  </button>
                </div>
              );
            })()}
          </div>
        )}

        {/* WOODLAND ALLIANCE */}
        {activeFaction === 'alliance' && (
          <div className="action-box">
            <h4>Woodland Alliance ({p.supporters.length} Supporters, {p.officers} Officers)</h4>
            {game.turnPhase === 'birdsong' && (
              <div className="action-row">
                <button
                  className="btn btn-sm btn-danger"
                  onClick={() => {
                    const matchSups = p.supporters.filter((sid) =>
                      cardMatchesClearing(game, ALL_CARDS[sid]!.suit, curClearingId, true),
                    );
                    if (matchSups.length >= 2) {
                      onDispatch({
                        type: 'allianceRevolt',
                        faction: 'alliance',
                        clearingId: curClearingId,
                        supporterIds: [matchSups[0]!, matchSups[1]!],
                      });
                    }
                  }}
                >
                  Revolt in #{curClearingId}
                </button>
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    const baseCost = ALLIANCE_SYMPATHY_COST[p.sympathyPlaced] ?? 1;
                    const c = game.clearings[curClearingId];
                    const martial =
                      c &&
                      game.factions.some(
                        (f) => f !== 'alliance' && (c.warriors[f] ?? 0) >= 3,
                      );
                    const total = baseCost + (martial ? 1 : 0);
                    const matchSups = p.supporters.filter((sid) =>
                      cardMatchesClearing(game, ALL_CARDS[sid]!.suit, curClearingId, true),
                    );
                    onDispatch({
                      type: 'allianceSpreadSympathy',
                      faction: 'alliance',
                      clearingId: curClearingId,
                      supporterIds: matchSups.slice(0, total),
                    });
                  }}
                >
                  Spread Sympathy to #{curClearingId}
                </button>
              </div>
            )}
            {game.turnPhase === 'daylight' && effectiveCardId && (
              <div className="action-row">
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'allianceMobilize',
                      faction: 'alliance',
                      cardId: effectiveCardId,
                    })
                  }
                >
                  Mobilize Card to Supporters
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'allianceTrain',
                      faction: 'alliance',
                      cardId: effectiveCardId,
                    })
                  }
                >
                  Train Officer
                </button>
              </div>
            )}
            {game.turnPhase === 'evening' && (
              <div className="action-row">
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'allianceRecruit',
                      faction: 'alliance',
                      clearingId: curClearingId,
                    })
                  }
                >
                  Recruit at Base (#{curClearingId})
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'allianceOrganize',
                      faction: 'alliance',
                      clearingId: curClearingId,
                    })
                  }
                >
                  Organize Sympathy (#{curClearingId})
                </button>
              </div>
            )}
          </div>
        )}

        {/* VAGABOND */}
        {(activeFaction === 'vagabond' || activeFaction === 'vagabond2') && (
          <div className="action-box">
            <h4>
              {FACTIONS[activeFaction].name} ({p.vagabondCharacter}) at {p.vagabondClearingOrForest}
            </h4>
            {game.turnPhase === 'birdsong' && (
              <div className="action-row">
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'vagabondSlip',
                      faction: activeFaction,
                      toId: String(curClearingId),
                    })
                  }
                >
                  Slip to Clearing #{curClearingId}
                </button>
                {Object.values(game.forests).map((f) => (
                  <button
                    key={f.id}
                    className="btn btn-xs"
                    onClick={() =>
                      onDispatch({
                        type: 'vagabondSlip',
                        faction: activeFaction,
                        toId: f.id,
                      })
                    }
                  >
                    Slip {f.id}
                  </button>
                ))}
              </div>
            )}
            {game.turnPhase === 'daylight' && (
              <div className="action-row">
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'vagabondMove',
                      faction: activeFaction,
                      toClearingId: curClearingId,
                    })
                  }
                >
                  Move to #{curClearingId} (Boot)
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => onDispatch({ type: 'vagabondExplore', faction: activeFaction })}
                >
                  Explore Ruin (Torch)
                </button>
                {game.activeQuests.map((qid) => {
                  const q = ALL_QUESTS[qid]!;
                  return (
                    <button
                      key={qid}
                      className="btn btn-xs btn-primary"
                      onClick={() => {
                        const ready = p.vagabondItems.filter((it) => !it.damaged && !it.exhausted);
                        const i1 = ready.find((it) => it.type === q.items[0]);
                        const i2 = ready.find((it) => it.type === q.items[1] && it.id !== i1?.id);
                        if (i1 && i2) {
                          onDispatch({
                            type: 'vagabondQuest',
                            faction: activeFaction,
                            questId: qid,
                            itemIds: [i1.id, i2.id],
                            reward: 'vp',
                          });
                        }
                      }}
                    >
                      Quest: {q.name} ({q.suit})
                    </button>
                  );
                })}
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'vagabondSpecial',
                      faction: activeFaction,
                      clearingId: curClearingId,
                    })
                  }
                >
                  Special Action
                </button>
              </div>
            )}
          </div>
        )}

        {/* LIZARD CULT */}
        {activeFaction === 'lizard' && (
          <div className="action-box">
            <h4>
              Lizard Cult (Outcast: {p.outcastHated ? 'HATED ' : ''}
              {p.outcastSuit.toUpperCase()} · Acolytes: {p.acolytes})
            </h4>
            {game.turnPhase === 'birdsong' && (
              <div className="action-row">
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    const target = game.factions.find(
                      (f) => f !== 'lizard' && (game.clearings[curClearingId]?.warriors[f] ?? 0) > 0,
                    );
                    if (target) {
                      onDispatch({
                        type: 'lizardConspiracy',
                        faction: 'lizard',
                        kind: 'convert',
                        clearingId: curClearingId,
                        targetFaction: target,
                      });
                    }
                  }}
                >
                  Convert in #{curClearingId}
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    const target = game.clearings[curClearingId]?.buildings.find(
                      (b) => b.owner !== 'lizard',
                    )?.owner;
                    onDispatch({
                      type: 'lizardConspiracy',
                      faction: 'lizard',
                      kind: 'sanctify',
                      clearingId: curClearingId,
                      targetFaction: target,
                    });
                  }}
                >
                  Sanctify in #{curClearingId}
                </button>
              </div>
            )}
            {game.turnPhase === 'daylight' && effectiveCardId && (
              <div className="action-row">
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'lizardRitual',
                      faction: 'lizard',
                      kind: 'build',
                      cardId: effectiveCardId,
                      clearingId: curClearingId,
                    })
                  }
                >
                  Ritual: Build Garden (#{curClearingId})
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'lizardRitual',
                      faction: 'lizard',
                      kind: 'recruit',
                      cardId: effectiveCardId,
                      clearingId: curClearingId,
                    })
                  }
                >
                  Ritual: Recruit (#{curClearingId})
                </button>
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() =>
                    onDispatch({
                      type: 'lizardRitual',
                      faction: 'lizard',
                      kind: 'score',
                      cardId: effectiveCardId,
                    })
                  }
                >
                  Ritual: Score Gardens
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'lizardRitual',
                      faction: 'lizard',
                      kind: 'sacrifice',
                      cardId: effectiveCardId,
                    })
                  }
                >
                  Ritual: Sacrifice Bird (+1 Acolyte)
                </button>
              </div>
            )}
          </div>
        )}

        {/* RIVERFOLK COMPANY */}
        {activeFaction === 'riverfolk' && game.turnPhase === 'daylight' && (
          <div className="action-box">
            <h4>Riverfolk Company ({p.funds.length} Funds Available)</h4>
            <div className="action-row">
              <button
                className="btn btn-sm btn-primary"
                onClick={() =>
                  onDispatch({
                    type: 'riverfolkTradePost',
                    faction: 'riverfolk',
                    clearingId: curClearingId,
                  })
                }
              >
                Establish Trade Post (#{curClearingId})
              </button>
              <button
                className="btn btn-sm"
                onClick={() =>
                  onDispatch({
                    type: 'riverfolkRecruit',
                    faction: 'riverfolk',
                    clearingId: curClearingId,
                  })
                }
              >
                Recruit on River (#{curClearingId})
              </button>
              <button
                className="btn btn-sm"
                onClick={() => onDispatch({ type: 'riverfolkDraw', faction: 'riverfolk' })}
              >
                Commit 1 Fund to Draw Card
              </button>
            </div>
          </div>
        )}

        {/* UNDERGROUND DUCHY */}
        {activeFaction === 'duchy' && game.turnPhase === 'daylight' && (
          <div className="action-box">
            <h4>Underground Duchy (Burrow: {p.burrowWarriors}w)</h4>
            <div className="action-row">
              <button
                className="btn btn-sm"
                onClick={() => onDispatch({ type: 'duchyRecruit', faction: 'duchy' })}
              >
                Recruit (+1 in Burrow)
              </button>
              {effectiveCardId && (
                <>
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      onDispatch({
                        type: 'duchyDig',
                        faction: 'duchy',
                        clearingId: curClearingId,
                        cardId: effectiveCardId,
                        count: 4,
                      })
                    }
                  >
                    Dig Tunnel (#{curClearingId})
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      onDispatch({
                        type: 'duchyBuild',
                        faction: 'duchy',
                        clearingId: curClearingId,
                        buildingType: 'market',
                        cardId: effectiveCardId,
                      })
                    }
                  >
                    Build Market (#{curClearingId})
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      onDispatch({
                        type: 'duchyBuild',
                        faction: 'duchy',
                        clearingId: curClearingId,
                        buildingType: 'citadel',
                        cardId: effectiveCardId,
                      })
                    }
                  >
                    Build Citadel (#{curClearingId})
                  </button>
                </>
              )}
              {!p.swayedThisTurn &&
                (Object.keys(DUCHY_MINISTERS) as MinisterId[])
                  .filter((m) => !p.swayedMinisters.includes(m))
                  .slice(0, 3)
                  .map((m) => (
                    <button
                      key={m}
                      className="btn btn-xs btn-primary"
                      onClick={() =>
                        onDispatch({
                          type: 'duchySway',
                          faction: 'duchy',
                          ministerId: m,
                          cardIds: p.hand.slice(0, DUCHY_MINISTERS[m].cardsRequired),
                        })
                      }
                    >
                      Sway {DUCHY_MINISTERS[m].name}
                    </button>
                  ))}
            </div>
          </div>
        )}

        {/* CORVID CONSPIRACY */}
        {activeFaction === 'corvid' && (
          <div className="action-box">
            <h4>Corvid Conspiracy</h4>
            {game.turnPhase === 'birdsong' && (
              <div className="action-row">
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() =>
                    onDispatch({
                      type: 'corvidFlipPlot',
                      faction: 'corvid',
                      clearingId: curClearingId,
                    })
                  }
                >
                  Flip Plot in #{curClearingId}
                </button>
                {effectiveCardId && !p.corvidRecruitedThisTurn && (
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      onDispatch({
                        type: 'corvidRecruit',
                        faction: 'corvid',
                        cardId: effectiveCardId,
                        chosenSuit: 'fox',
                      })
                    }
                  >
                    Recruit with Selected Card
                  </button>
                )}
              </div>
            )}
            {game.turnPhase === 'daylight' && (
              <div className="action-row">
                <select
                  value={selectedPlotType}
                  onChange={(e) => setSelectedPlotType(e.target.value as PlotType)}
                >
                  <option value="bomb">Bomb</option>
                  <option value="snare">Snare</option>
                  <option value="extortion">Extortion</option>
                  <option value="raid">Raid</option>
                </select>
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() =>
                    onDispatch({
                      type: 'corvidPlot',
                      faction: 'corvid',
                      clearingId: curClearingId,
                      plotType: selectedPlotType,
                    })
                  }
                >
                  Place Plot in #{curClearingId}
                </button>
              </div>
            )}
          </div>
        )}

        {/* LORD OF THE HUNDREDS */}
        {activeFaction === 'hundreds' && (
          <div className="action-box">
            <h4>Lord of the Hundreds (Mood: {HUNDREDS_MOODS[p.mood].name})</h4>
            {game.turnPhase === 'birdsong' && (
              <div className="action-row">
                {(Object.keys(HUNDREDS_MOODS) as MoodId[]).map((m) => (
                  <button
                    key={m}
                    className="btn btn-xs"
                    disabled={m === p.mood}
                    onClick={() =>
                      onDispatch({
                        type: 'hundredsChooseMood',
                        faction: 'hundreds',
                        mood: m,
                      })
                    }
                  >
                    Mood: {HUNDREDS_MOODS[m].name}
                  </button>
                ))}
              </div>
            )}
            {game.turnPhase === 'daylight' && (
              <div className="action-row">
                {effectiveCardId && (
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      onDispatch({
                        type: 'hundredsBuild',
                        faction: 'hundreds',
                        clearingId: curClearingId,
                        cardId: effectiveCardId,
                      })
                    }
                  >
                    Build Stronghold (#{curClearingId})
                  </button>
                )}
                <button
                  className="btn btn-sm btn-danger"
                  onClick={() => {
                    const warlordC = Object.values(game.clearings).find((c) => c.warlord);
                    const def =
                      warlordC &&
                      game.factions.find(
                        (f) => f !== 'hundreds' && canInitiateBattle(game, 'hundreds', f, warlordC.id),
                      );
                    onDispatch({
                      type: 'hundredsAdvance',
                      faction: 'hundreds',
                      toClearingId: curClearingId,
                      moveCount: moveCount,
                      defender: def,
                    });
                  }}
                >
                  Advance Warlord to #{curClearingId}
                </button>
              </div>
            )}
            {game.turnPhase === 'evening' && effectiveCardId && (
              <div className="action-row">
                <button
                  className="btn btn-sm btn-danger"
                  onClick={() =>
                    onDispatch({
                      type: 'hundredsIncite',
                      faction: 'hundreds',
                      clearingId: curClearingId,
                      cardId: effectiveCardId,
                    })
                  }
                >
                  Incite Mob (#{curClearingId})
                </button>
              </div>
            )}
          </div>
        )}

        {/* KEEPERS IN IRON */}
        {activeFaction === 'keepers' && (
          <div className="action-box">
            <h4>Keepers in Iron</h4>
            {game.turnPhase === 'birdsong' && (
              <div className="action-row">
                <select
                  value={selectedRelicType}
                  onChange={(e) => setSelectedRelicType(e.target.value as RelicType)}
                >
                  <option value="figure">Figure</option>
                  <option value="tablet">Tablet</option>
                  <option value="jewelry">Jewelry</option>
                </select>
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'keepersEncamp',
                      faction: 'keepers',
                      clearingId: curClearingId,
                      relicType: selectedRelicType,
                    })
                  }
                >
                  Encamp Waystation (#{curClearingId})
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'keepersDecamp',
                      faction: 'keepers',
                      clearingId: curClearingId,
                    })
                  }
                >
                  Decamp (#{curClearingId})
                </button>
                {effectiveCardId && (
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      onDispatch({
                        type: 'keepersRecruit',
                        faction: 'keepers',
                        clearingId: curClearingId,
                        cardId: effectiveCardId,
                      })
                    }
                  >
                    Recruit 2 Warriors (#{curClearingId})
                  </button>
                )}
              </div>
            )}
            {game.turnPhase === 'daylight' && (
              <div className="action-row">
                <select
                  value={retinueCol}
                  onChange={(e) => setRetinueCol(e.target.value as RetinueColumn)}
                >
                  <option value="move">Move</option>
                  <option value="battleDelve">Battle then Delve</option>
                  <option value="moveRecover">Move or Recover</option>
                </select>
                {p.retinue[retinueCol]
                  .filter((cid) => !p.retinueUsedThisTurn[retinueCol].includes(cid))
                  .map((cid) => (
                    <button
                      key={cid}
                      className="btn btn-xs btn-primary"
                      onClick={() =>
                        onDispatch({
                          type: 'keepersRetinueAct',
                          faction: 'keepers',
                          column: retinueCol,
                          cardId: cid,
                          clearingId: curClearingId,
                        })
                      }
                    >
                      Use {ALL_CARDS[cid]?.name} in #{curClearingId}
                    </button>
                  ))}
              </div>
            )}
          </div>
        )}

        {/* LILYPAD DIASPORA */}
        {activeFaction === 'diaspora' && (
          <div className="action-box">
            <h4>Lilypad Diaspora ({p.enclavesInSupply} Enclaves in Supply)</h4>
            {game.turnPhase === 'birdsong' && !p.ralliedOrReconciledThisTurn && (
              <div className="action-row">
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() =>
                    onDispatch({
                      type: 'diasporaRallyOrReconcile',
                      faction: 'diaspora',
                      mode: 'rally',
                    })
                  }
                >
                  Rally (+1 Warrior at Militant Enclaves)
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'diasporaRallyOrReconcile',
                      faction: 'diaspora',
                      mode: 'reconcile',
                    })
                  }
                >
                  Reconcile (Flip Militant → Peaceful)
                </button>
              </div>
            )}
            {game.turnPhase === 'daylight' && (
              <div className="action-row">
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() =>
                    onDispatch({
                      type: 'diasporaSettle',
                      faction: 'diaspora',
                      clearingId: curClearingId,
                      fromClearings: [],
                      followUp: 'enclave',
                    })
                  }
                >
                  Settle Peaceful Enclave (#{curClearingId})
                </button>
                <button
                  className="btn btn-sm btn-danger"
                  onClick={() =>
                    onDispatch({
                      type: 'diasporaProvoke',
                      faction: 'diaspora',
                      clearingId: curClearingId,
                    })
                  }
                >
                  Provoke Militant Enclave (#{curClearingId})
                </button>
              </div>
            )}
            {game.turnPhase === 'evening' && effectiveCardId && !p.integratedThisTurn && (
              <div className="action-row">
                {(['fox', 'rabbit', 'mouse'] as BaseSuit[]).map((s) => (
                  <button
                    key={s}
                    className="btn btn-xs btn-primary"
                    onClick={() =>
                      onDispatch({
                        type: 'diasporaIntegrate',
                        faction: 'diaspora',
                        cardId: effectiveCardId,
                        suit: s,
                      })
                    }
                  >
                    Integrate {s.toUpperCase()}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TWILIGHT COUNCIL */}
        {activeFaction === 'council' && (
          <div className="action-box">
            <h4>Twilight Council (Loyalists: {p.loyalists}/4)</h4>
            {game.turnPhase === 'birdsong' && effectiveCardId && (
              <div className="action-row">
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() =>
                    onDispatch({
                      type: 'councilBirdsongAct',
                      faction: 'council',
                      cardId: effectiveCardId,
                      kind: 'assemble',
                      clearingId: curClearingId,
                    })
                  }
                >
                  Reveal to Assemble (#{curClearingId})
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'councilBirdsongAct',
                      faction: 'council',
                      cardId: effectiveCardId,
                      kind: 'recruit',
                      clearingId: curClearingId,
                    })
                  }
                >
                  Reveal to Recruit (#{curClearingId})
                </button>
              </div>
            )}
            {game.turnPhase === 'evening' && p.revealedCards.length > 0 && (
              <div className="action-row">
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() =>
                    onDispatch({
                      type: 'councilConvene',
                      faction: 'council',
                      cardId: p.revealedCards[0]!,
                      kind: 'agitate',
                      clearingId: curClearingId,
                    })
                  }
                >
                  Convene: Agitate (#{curClearingId})
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'councilConvene',
                      faction: 'council',
                      cardId: p.revealedCards[0]!,
                      kind: 'skip',
                    })
                  }
                >
                  Return Revealed Card to Hand
                </button>
              </div>
            )}
          </div>
        )}

        {/* KNAVES OF THE DEEPWOOD */}
        {activeFaction === 'knaves' && (
          <div className="action-box">
            <h4>
              Knaves of the Deepwood (Acting Captain:{' '}
              {p.actingCaptain ? KNAVE_CAPTAINS[p.actingCaptain].name : 'None'})
            </h4>
            {game.turnPhase === 'birdsong' && !p.actingCaptain && (
              <div className="action-row">
                {p.chosenCaptains
                  .filter((c) => !p.retiredCaptains.includes(c))
                  .map((c) => (
                    <button
                      key={c}
                      className="btn btn-sm btn-primary"
                      onClick={() =>
                        onDispatch({
                          type: 'knavesReady',
                          faction: 'knaves',
                          captain: c,
                        })
                      }
                    >
                      Ready Captain: {KNAVE_CAPTAINS[c].name}
                    </button>
                  ))}
              </div>
            )}
            {game.turnPhase === 'daylight' && p.actingCaptain && (
              <div className="action-row">
                {p.stashItems
                  .filter((it) => it.faceUp)
                  .slice(0, 4)
                  .map((it) => {
                    const kind =
                      it.type === 'boot'
                        ? 'dash'
                        : it.type === 'sword'
                          ? 'assault'
                          : it.type === 'crossbow'
                            ? 'skirmish'
                            : it.type === 'bag'
                              ? 'nab'
                              : it.type === 'tea'
                                ? 'revel'
                                : it.type === 'coins'
                                  ? 'gift'
                                  : 'serve';
                    return (
                      <button
                        key={it.id}
                        className="btn btn-xs btn-primary"
                        onClick={() =>
                          onDispatch({
                            type: 'knavesItemAct',
                            faction: 'knaves',
                            itemId: it.id,
                            kind,
                            toClearingOrForest: String(curClearingId),
                          })
                        }
                      >
                        {kind.toUpperCase()} ({it.type})
                      </button>
                    );
                  })}
              </div>
            )}
          </div>
        )}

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
