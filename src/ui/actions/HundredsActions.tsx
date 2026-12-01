import React, { useState } from 'react';
import {
  FACTIONS,
  HUNDREDS_MOODS,
} from '@/game/cards';
import { canInitiateBattle } from '@/game/combat';
import { countFactionPiecesInClearing, getAdjacentClearings } from '@/game/rules';
import type {
  FactionId,
  ItemType,
  MoodId,
} from '@/game/types';
import type { FactionActionProps } from './types';

export const HundredsActions: React.FC<FactionActionProps> = (props) => {
  const {
    game,
    p,
    activeFaction,
    curClearingId,
    effectiveCardId,
    onDispatch,
    moveFrom,
    moveTo,
    moveCount,
  } = props;
  const [lavishSel, setLavishSel] = useState<string[]>([]);
  const [advTo, setAdvTo] = useState<number | ''>('');
  const [advCount, setAdvCount] = useState<number>(0);
  const [advDefender, setAdvDefender] = useState<FactionId | ''>('');
  const [loot, setLoot] = useState<boolean>(false);
  const [useFerry, setUseFerry] = useState<boolean>(false);

  if (activeFaction !== 'hundreds') return null;

  const hoard = [
    ...p.hoardCommand.map((it, i) => ({ key: `c${i}`, item: it })),
    ...p.hoardProwess.map((it, i) => ({ key: `p${i}`, item: it })),
  ];
  const isBlocked = (m: MoodId) => {
    const it = HUNDREDS_MOODS[m].blockedByItem;
    return Boolean(it && (p.hoardCommand.includes(it) || p.hoardProwess.includes(it)));
  };
  const warlordC = Object.values(game.clearings).find((c) => c.warlord);
  const adjacent = warlordC ? getAdjacentClearings(game, warlordC.id, 'hundreds') : [];
  const dest = advTo !== '' && (advTo === warlordC?.id || adjacent.includes(advTo)) ? advTo : warlordC?.id;
  // Enemies with pieces at the destination (the warlord battles after moving)
  const defenders = dest === undefined
    ? []
    : game.factions.filter(
        (f) =>
          f !== 'hundreds' &&
          (dest === warlordC?.id
            ? canInitiateBattle(game, 'hundreds', f, dest)
            : countFactionPiecesInClearing(game, dest, f) > 0),
      );
  const bonusDefenders = warlordC
    ? game.factions.filter((f) => f !== 'hundreds' && canInitiateBattle(game, 'hundreds', f, warlordC.id))
    : [];
  const order = p.mood === 'grandiose' ? 'Craft, Advance, Command (Grandiose)' : 'Craft, Command, Advance';
  const lavishOpen = game.turnPhase === 'birdsong' && p.mood === 'lavish' && p.moodChosenThisTurn && !p.lavishUsedThisTurn;

  return (
    <div className="action-box">
      <h4>Lord of the Hundreds (Mood: {HUNDREDS_MOODS[p.mood].name})</h4>
      {game.turnPhase === 'birdsong' && !p.moodChosenThisTurn && (
        <div className="action-row">
          {(Object.keys(HUNDREDS_MOODS) as MoodId[]).map((m) => (
            <button
              key={m}
              className="btn btn-xs"
              disabled={m === p.mood || isBlocked(m)}
              title={HUNDREDS_MOODS[m].text}
              onClick={() => onDispatch({ type: 'hundredsChooseMood', faction: 'hundreds', mood: m })}
            >
              Mood: {HUNDREDS_MOODS[m].name}
            </button>
          ))}
        </div>
      )}
      {lavishOpen && (
        <div className="action-row">
          <span className="muted-text">Lavish: remove items (2 warriors each)</span>
          {hoard.map(({ key, item }) => (
            <button
              key={key}
              className={`btn btn-xs ${lavishSel.includes(key) ? 'btn-accent' : ''}`}
              onClick={() => setLavishSel((s) => (s.includes(key) ? s.filter((x) => x !== key) : [...s, key]))}
            >
              {item}
            </button>
          ))}
          <button
            className="btn btn-sm btn-primary"
            disabled={lavishSel.length === 0}
            onClick={() => {
              const itemTypes = hoard.filter((h) => lavishSel.includes(h.key)).map((h) => h.item as ItemType);
              if (onDispatch({ type: 'hundredsLavish', faction: 'hundreds', itemTypes })) setLavishSel([]);
            }}
          >
            Lavish ({lavishSel.length})
          </button>
        </div>
      )}
      {game.turnPhase === 'daylight' && (
        <>
          <div className="action-row">
            {effectiveCardId && (
              <button
                className="btn btn-sm"
                onClick={() =>
                  onDispatch({ type: 'hundredsBuild', faction: 'hundreds', clearingId: curClearingId, cardId: effectiveCardId })
                }
              >
                Build Stronghold (#{curClearingId})
              </button>
            )}
            {warlordC?.id === moveFrom && (
              <button
                className="btn btn-sm"
                onClick={() =>
                  onDispatch({
                    type: 'move',
                    faction: 'hundreds',
                    fromClearingId: moveFrom,
                    toClearingId: moveTo,
                    count: moveCount,
                    moveWarlord: true,
                  })
                }
              >
                Command Move with Warlord (#{moveFrom} to #{moveTo})
              </button>
            )}
            <span className="muted-text">Order: {order}</span>
          </div>
          {warlordC && (
            <div className="action-row">
              <label>
                Warlord to
                <select value={dest ?? ''} onChange={(e) => setAdvTo(Number(e.target.value))}>
                  <option value={warlordC.id}>stay (#{warlordC.id})</option>
                  {adjacent.map((id) => (
                    <option key={id} value={id}>
                      #{id}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                with
                <input
                  type="number"
                  min={0}
                  max={25}
                  value={advCount}
                  onChange={(e) => setAdvCount(Math.max(0, Number(e.target.value)))}
                  style={{ width: 48 }}
                />
              </label>
              <label>
                then battle
                <select value={advDefender} onChange={(e) => setAdvDefender(e.target.value as FactionId | '')}>
                  <option value="">no battle</option>
                  {defenders.map((f) => (
                    <option key={f} value={f}>
                      {FACTIONS[f].shortName}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <input type="checkbox" checked={loot} onChange={(e) => setLoot(e.target.checked)} /> Loot
              </label>
              {game.ferryClearingId === warlordC.id && (
                <label>
                  <input type="checkbox" checked={useFerry} onChange={(e) => setUseFerry(e.target.checked)} /> Ferry
                </label>
              )}
              <button
                className="btn btn-sm btn-danger"
                onClick={() =>
                  onDispatch({
                    type: 'hundredsAdvance',
                    faction: 'hundreds',
                    toClearingId: dest,
                    moveCount: advCount,
                    defender: advDefender && defenders.includes(advDefender) ? advDefender : undefined,
                    loot: loot || undefined,
                    useFerry: useFerry || undefined,
                  })
                }
              >
                Advance the Warlord
              </button>
            </div>
          )}
          {p.relentlessBonusStep && warlordC && (
            <div className="action-row">
              <span className="muted-text">Relentless:</span>
              {dest !== undefined && dest !== warlordC.id && (
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    onDispatch({
                      type: 'hundredsAdvance',
                      faction: 'hundreds',
                      toClearingId: dest,
                      moveCount: advCount,
                      useFerry: useFerry || undefined,
                      relentless: true,
                    })
                  }
                >
                  Move Warlord to #{dest}
                </button>
              )}
              {bonusDefenders.map((f) => (
                <button
                  key={f}
                  className="btn btn-sm btn-danger"
                  onClick={() =>
                    onDispatch({ type: 'hundredsAdvance', faction: 'hundreds', defender: f, loot: loot || undefined, relentless: true })
                  }
                >
                  Battle {FACTIONS[f].shortName}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {game.turnPhase === 'evening' && effectiveCardId && (
        <div className="action-row">
          <button
            className="btn btn-sm btn-danger"
            onClick={() =>
              onDispatch({ type: 'hundredsIncite', faction: 'hundreds', clearingId: curClearingId, cardId: effectiveCardId })
            }
          >
            Incite Mob (#{curClearingId})
          </button>
        </div>
      )}
    </div>
  );
};
