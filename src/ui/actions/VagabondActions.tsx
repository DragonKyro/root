import React, { useState } from 'react';
import {
  ALL_CARDS,
  ALL_QUESTS,
  FACTIONS,
  VAGABOND_CHARACTERS,
} from '@/game/cards';
import { canInitiateBattle } from '@/game/combat';
import {
  areEnemies,
  cardMatchesClearing,
  hasFactionPieceInClearing,
} from '@/game/rules';
import { vagabondCanSlipTo, vagabondExplorableItems, vagabondItemLoad } from '@/game/factions/vagabond';
import type { Action, CraftableItemType, FactionId, ItemType } from '@/game/types';
import type { FactionActionProps } from './types';

export const VagabondActions: React.FC<FactionActionProps> = (props) => {
  const {
    game,
    p,
    activeFaction,
    curClearingId,
    effectiveCardId,
    onDispatch,
  } = props;
  const [ally, setAlly] = useState<string>('');
  const [allyCount, setAllyCount] = useState<number>(1);
  const [useFerry, setUseFerry] = useState(false);
  const [coerce, setCoerce] = useState(false);
  const [aidItem, setAidItem] = useState<string>('');
  const [takeItem, setTakeItem] = useState<string>('first');
  const [strikeKind, setStrikeKind] = useState<'warrior' | 'building' | 'token'>('warrior');
  const [questPick, setQuestPick] = useState<[string, string]>(['', '']);
  const [reward, setReward] = useState<'vp' | 'cards'>('vp');
  const [exploreItem, setExploreItem] = useState<string>('');
  const [specialTarget, setSpecialTarget] = useState<string>('');
  const [specialSecond, setSpecialSecond] = useState<string>('');
  const [specialCard, setSpecialCard] = useState<string>('');
  const [specialItems, setSpecialItems] = useState<string[]>([]);
  if (activeFaction !== 'vagabond' && activeFaction !== 'vagabond2') return null;

  const faction = activeFaction;
  const loc = p.vagabondClearingOrForest;
  const cid = loc.startsWith('F') ? null : Number(loc);
  const c = cid !== null ? game.clearings[cid] : undefined;
  const ready = p.vagabondItems.filter((it) => !it.damaged && !it.exhausted);
  const damaged = p.vagabondItems.filter((it) => it.damaged);
  const others = game.factions.filter((f) => f !== faction);
  const load = vagabondItemLoad(p);
  const char = p.vagabondCharacter ? VAGABOND_CHARACTERS[p.vagabondCharacter] : null;
  // Jailor Coerce (V.12.2): the selected hand card stands in for one item.
  const coerceCardId =
    coerce && p.vagabondCharacter === 'jailor' && effectiveCardId && cid !== null && cardMatchesClearing(game, ALL_CARDS[effectiveCardId]!.suit, cid, true)
      ? effectiveCardId
      : undefined;
  const allyOptions = others.filter((f) => p.relationships[f] === 3 && cid !== null && (game.clearings[cid]?.warriors[f] ?? 0) > 0);
  const allyFaction = allyOptions.includes(ally as FactionId) ? (ally as FactionId) : undefined;
  const send = (a: Action) => onDispatch(a);
  const itemLabel = (it: (typeof p.vagabondItems)[number]) =>
    `${it.type}${it.damaged ? ' (dmg)' : ''}${it.exhausted ? ' (exh)' : ''}`;

  const birdsong = () => {
    if (p.slippedThisTurn) return <span className="muted-text">Already slipped this turn.</span>;
    const clearingTargets = Object.values(game.clearings).filter((cl) => vagabondCanSlipTo(game, p, String(cl.id)));
    const forestTargets = Object.values(game.forests).filter((f) => vagabondCanSlipTo(game, p, f.id));
    return (
      <div className="action-row">
        <span>Slip (9.4.2):</span>
        {clearingTargets.map((cl) => (
          <button key={cl.id} className="btn btn-xs" onClick={() => send({ type: 'vagabondSlip', faction, toId: String(cl.id) })}>
            #{cl.id}
          </button>
        ))}
        {forestTargets.map((f) => (
          <button key={f.id} className="btn btn-xs" onClick={() => send({ type: 'vagabondSlip', faction, toId: f.id })}>
            {f.id}
          </button>
        ))}
      </div>
    );
  };

  const daylight = () => {
    const destId = curClearingId;
    const aidTargets = cid !== null ? others.filter((f) => hasFactionPieceInClearing(game, f, cid)) : [];
    const battleTargets = cid !== null ? others.filter((f) => canInitiateBattle(game, faction, f, cid)) : [];
    const strikeTargets = cid !== null ? others.filter((f) => areEnemies(game, faction, f) && hasFactionPieceInClearing(game, f, cid)) : [];
    const ruinItems = c ? vagabondExplorableItems(p, c.ruinItems) : [];
    const explore: ItemType | undefined = ruinItems.includes(exploreItem as ItemType) ? (exploreItem as ItemType) : undefined;
    return (
      <>
        <div className="action-row">
          <button
            className="btn btn-sm"
            onClick={() =>
              send({
                type: 'vagabondMove',
                faction,
                toClearingId: destId,
                alliedFaction: allyFaction,
                alliedCount: allyFaction ? allyCount : undefined,
                useFerry: useFerry || undefined,
                coerceCardId,
              })
            }
          >
            Move to #{destId} (Boot)
          </button>
          {allyOptions.length > 0 && (
            <>
              <select value={allyFaction ?? ''} onChange={(e) => setAlly(e.target.value)}>
                <option value="">no Allied warriors</option>
                {allyOptions.map((f) => (
                  <option key={f} value={f}>
                    with {FACTIONS[f].shortName}
                  </option>
                ))}
              </select>
              {allyFaction && (
                <input type="number" min={1} value={allyCount} onChange={(e) => setAllyCount(Math.max(1, Number(e.target.value)))} style={{ width: 48 }} />
              )}
            </>
          )}
          {game.ferryClearingId !== null && cid === game.ferryClearingId && (
            <label>
              <input type="checkbox" checked={useFerry} onChange={(e) => setUseFerry(e.target.checked)} /> Ferry
            </label>
          )}
          {p.vagabondCharacter === 'jailor' && (
            <label title="V.12.2 Coerce: spend the selected card (matching your clearing) instead of one item, then lose 1 VP">
              <input type="checkbox" checked={coerce} disabled={p.specialUsedThisTurn} onChange={(e) => setCoerce(e.target.checked)} /> Coerce with
              selected card
            </label>
          )}
        </div>
        {c && (
          <div className="action-row">
            {c.ruinItems.length > 0 && (
              <>
                {c.ruinItems.length > 1 && (
                  <select value={explore ?? ''} onChange={(e) => setExploreItem(e.target.value)}>
                    <option value="">first allowed item</option>
                    {ruinItems.map((t, i) => (
                      <option key={`${t}_${i}`} value={t}>
                        take {t}
                      </option>
                    ))}
                  </select>
                )}
                <button className="btn btn-sm" onClick={() => send({ type: 'vagabondExplore', faction, itemType: explore, coerceCardId })}>
                  Explore Ruin (Torch)
                </button>
              </>
            )}
            {battleTargets.map((f) => (
              <button
                key={f}
                className="btn btn-sm btn-danger"
                onClick={() =>
                  send({ type: 'battle', faction, clearingId: cid!, defender: f, alliedFaction: allyFaction && allyFaction !== f ? allyFaction : undefined })
                }
              >
                Battle {FACTIONS[f].shortName}
                {allyFaction && allyFaction !== f ? ` (+${FACTIONS[allyFaction].shortName})` : ''}
              </button>
            ))}
          </div>
        )}
        {c && aidTargets.length > 0 && (
          <div className="action-row">
            <span>Aid with selected card, exhausting</span>
            <select value={aidItem} onChange={(e) => setAidItem(e.target.value)}>
              <option value="">any item</option>
              {ready.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.type}
                </option>
              ))}
            </select>
            <select value={takeItem} onChange={(e) => setTakeItem(e.target.value)}>
              <option value="first">take first crafted item</option>
              <option value="none">take no item</option>
              {(['boot', 'bag', 'crossbow', 'hammer', 'sword', 'tea', 'coins'] as const).map((t) => (
                <option key={t} value={t}>
                  take {t}
                </option>
              ))}
            </select>
            {aidTargets.map((f) => (
              <button
                key={f}
                className="btn btn-sm btn-primary"
                disabled={!effectiveCardId}
                onClick={() =>
                  send({
                    type: 'vagabondAid',
                    faction,
                    targetFaction: f,
                    cardId: effectiveCardId,
                    exhaustItemId: ready.some((it) => it.id === aidItem) ? aidItem : '',
                    takeItem: takeItem !== 'first' && takeItem !== 'none' ? (takeItem as CraftableItemType) : undefined,
                    declineItem: takeItem === 'none' || undefined,
                    coerceCardId: coerceCardId && coerceCardId !== effectiveCardId ? coerceCardId : undefined,
                  })
                }
              >
                Aid {FACTIONS[f].shortName} ({p.relationships[f] ?? '—'})
              </button>
            ))}
          </div>
        )}
        {c && strikeTargets.length > 0 && (
          <div className="action-row">
            <span>Strike (Crossbow):</span>
            <select value={strikeKind} onChange={(e) => setStrikeKind(e.target.value as 'warrior' | 'building' | 'token')}>
              <option value="warrior">warrior</option>
              <option value="building">building</option>
              <option value="token">token</option>
            </select>
            {strikeTargets.map((f) => (
              <button
                key={f}
                className="btn btn-sm btn-danger"
                onClick={() => send({ type: 'vagabondStrike', faction, targetFaction: f, pieceKind: strikeKind, coerceCardId })}
              >
                Strike {FACTIONS[f].shortName}
              </button>
            ))}
          </div>
        )}
        {damaged.length > 0 && (
          <div className="action-row">
            <span>Repair (Hammer):</span>
            {damaged.map((it) => (
              <button key={it.id} className="btn btn-xs" onClick={() => send({ type: 'vagabondRepair', faction, damagedItemId: it.id, coerceCardId })}>
                {itemLabel(it)}
              </button>
            ))}
          </div>
        )}
        {c && (
          <div className="action-row">
            <span>Quest items:</span>
            {[0, 1].map((slot) => (
              <select
                key={slot}
                value={questPick[slot]}
                onChange={(e) => {
                  const next: [string, string] = [...questPick];
                  next[slot] = e.target.value;
                  setQuestPick(next);
                }}
              >
                <option value="">{slot === 1 && coerceCardId ? 'Coerce card' : 'listed item'}</option>
                {ready.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.type}
                  </option>
                ))}
              </select>
            ))}
            <select value={reward} onChange={(e) => setReward(e.target.value as 'vp' | 'cards')}>
              <option value="vp">score VP</option>
              <option value="cards">draw 2</option>
            </select>
            {game.activeQuests
              .filter((qid) => cardMatchesClearing(game, ALL_QUESTS[qid]!.suit, cid!, false))
              .map((qid) => {
                const q = ALL_QUESTS[qid]!;
                const pickIds = (): [string, string] => {
                  const chosen = questPick.map((id) => (ready.some((it) => it.id === id) ? id : ''));
                  const i1 = chosen[0] || ready.find((it) => it.type === q.items[0])?.id || '';
                  const i2 =
                    chosen[1] || (coerceCardId ? '' : ready.find((it) => it.type === q.items[1] && it.id !== i1)?.id || '');
                  return [i1, i2];
                };
                return (
                  <button
                    key={qid}
                    className="btn btn-xs btn-primary"
                    onClick={() => {
                      const ok = send({ type: 'vagabondQuest', faction, questId: qid, itemIds: pickIds(), reward, coerceCardId });
                      if (ok) setQuestPick(['', '']);
                    }}
                  >
                    Quest: {q.name} ({q.items.join('+')})
                  </button>
                );
              })}
          </div>
        )}
        {char && (
          <div className="action-row">
            <span>
              {char.specialName}: <span className="muted-text">{char.specialText}</span>
            </span>
            {(p.vagabondCharacter === 'thief' || p.vagabondCharacter === 'gladiator' || p.vagabondCharacter === 'vagrant') && (
              <select value={specialTarget} onChange={(e) => setSpecialTarget(e.target.value)}>
                <option value="">{p.vagabondCharacter === 'vagrant' ? 'attacker: you' : 'auto target'}</option>
                {(p.vagabondCharacter === 'vagrant' ? game.factions : others).map((f) => (
                  <option key={f} value={f}>
                    {FACTIONS[f].shortName}
                  </option>
                ))}
              </select>
            )}
            {p.vagabondCharacter === 'vagrant' && (
              <select value={specialSecond} onChange={(e) => setSpecialSecond(e.target.value)}>
                <option value="">defender: auto</option>
                {game.factions.map((f) => (
                  <option key={f} value={f}>
                    vs {FACTIONS[f].shortName}
                  </option>
                ))}
              </select>
            )}
            {p.vagabondCharacter === 'tinker' && (
              <select value={specialCard} onChange={(e) => setSpecialCard(e.target.value)}>
                <option value="">first matching discard</option>
                {[...new Set(game.discardPile)]
                  .filter((id) => cid !== null && ALL_CARDS[id] && cardMatchesClearing(game, ALL_CARDS[id]!.suit, cid, true))
                  .map((id) => (
                    <option key={id} value={id}>
                      {ALL_CARDS[id]?.name} ({ALL_CARDS[id]?.suit})
                    </option>
                  ))}
              </select>
            )}
            {p.vagabondCharacter === 'gladiator' && (
              <select value={specialItems[0] ?? ''} onChange={(e) => setSpecialItems(e.target.value ? [e.target.value] : [])}>
                <option value="">damage: first item</option>
                {ready.map((it) => (
                  <option key={it.id} value={it.id}>
                    damage {it.type}
                  </option>
                ))}
              </select>
            )}
            {p.vagabondCharacter === 'ranger' &&
              damaged.map((it) => (
                <label key={it.id}>
                  <input
                    type="checkbox"
                    checked={specialItems.includes(it.id)}
                    onChange={(e) =>
                      setSpecialItems(e.target.checked ? [...specialItems, it.id].slice(-3) : specialItems.filter((x) => x !== it.id))
                    }
                  />{' '}
                  {it.type}
                </label>
              ))}
            {['thief', 'tinker', 'ranger', 'vagrant', 'scoundrel', 'harrier', 'gladiator'].includes(p.vagabondCharacter ?? '') && (
              <button
                className="btn btn-sm btn-accent"
                onClick={() => {
                  const ok = send({
                    type: 'vagabondSpecial',
                    faction,
                    targetFaction: (specialTarget || undefined) as FactionId | undefined,
                    secondFaction: (specialSecond || undefined) as FactionId | undefined,
                    cardId: specialCard || undefined,
                    clearingId: p.vagabondCharacter === 'harrier' ? curClearingId : undefined,
                    itemId: p.vagabondCharacter === 'gladiator' ? specialItems[0] : undefined,
                    itemIds: p.vagabondCharacter === 'ranger' && specialItems.length > 0 ? specialItems : undefined,
                  });
                  if (ok) setSpecialItems([]);
                }}
              >
                {char.specialName}
                {p.vagabondCharacter === 'harrier' ? ` to #${curClearingId}` : ''}
              </button>
            )}
          </div>
        )}
      </>
    );
  };

  return (
    <div className="action-box">
      <h4>
        {FACTIONS[faction].name} ({char?.name ?? p.vagabondCharacter}) at {loc.startsWith('F') ? `forest ${loc}` : `#${loc}`} — items{' '}
        {load.count}/{load.limit}
      </h4>
      <div className="action-row">
        {p.vagabondItems.map((it) => (
          <span key={it.id} className="tag-chip">
            {itemLabel(it)}
          </span>
        ))}
      </div>
      {game.turnPhase === 'birdsong' && birdsong()}
      {game.turnPhase === 'daylight' && daylight()}
    </div>
  );
};
