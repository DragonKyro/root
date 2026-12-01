import React, { useState } from 'react';
import { ALL_CARDS, FACTIONS, KNAVE_CAPTAINS } from '@/game/cards';
import { canInitiateBattle } from '@/game/combat';
import { hasFactionPieceInClearing } from '@/game/rules';
import { KNAVES_ITEM_ACTION, knavesCaptainLocation, knavesStepTargets } from '@/game/factions/knaves';
import type { KnavesItemKind } from '@/game/factions/knaves';
import type { FactionId, GameState } from '@/game/types';
import type { FactionActionProps } from './types';

const ITEM_KINDS: KnavesItemKind[] = ['dash', 'assault', 'skirmish', 'nab', 'revel', 'gift', 'serve'];

const locLabel = (game: GameState, loc: string) => (game.forests[loc] ? game.forests[loc]!.name : `#${loc}`);

const LocSelect: React.FC<{ game: GameState; value: string; onChange: (v: string) => void; options: string[]; placeholder: string }> = ({
  game,
  value,
  onChange,
  options,
  placeholder,
}) => (
  <select value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">{placeholder}</option>
    {options.map((o) => (
      <option key={o} value={o}>
        {locLabel(game, o)}
      </option>
    ))}
  </select>
);

export const KnavesActions: React.FC<FactionActionProps> = (props) => {
  const { game, p, activeFaction, curClearingId, effectiveCardId, onDispatch } = props;
  const [forestId, setForestId] = useState('');
  const [moveTo, setMoveTo] = useState('');
  const [skunks, setSkunks] = useState(0);
  const [itemId, setItemId] = useState('');
  const [kind, setKind] = useState<KnavesItemKind | ''>('');
  const [to1, setTo1] = useState('');
  const [to2, setTo2] = useState('');
  const [to3, setTo3] = useState('');
  const [secondItem, setSecondItem] = useState('');
  const [defender, setDefender] = useState('');
  if (activeFaction !== 'knaves') return null;

  const cap = p.actingCaptain;
  const loc = cap ? knavesCaptainLocation(game, cap) : null;
  const capClearing = loc && !game.forests[loc] ? game.clearings[Number(loc)] : undefined;
  const allLocs = [...Object.keys(game.clearings), ...Object.keys(game.forests)];
  const faceUp = p.stashItems.filter((it) => it.faceUp);
  const item = faceUp.find((it) => it.id === itemId) ?? faceUp[0];
  const itemKind: KnavesItemKind | '' = kind || (item ? KNAVES_ITEM_ACTION[item.type] ?? '' : '');
  const battleDefenders = (cid: number | undefined) =>
    cid === undefined ? [] : game.factions.filter((f) => f !== 'knaves' && canInitiateBattle(game, 'knaves', f, cid));
  const stealTargets = capClearing
    ? game.factions.filter(
        (f) => f !== 'knaves' && hasFactionPieceInClearing(game, f, capClearing.id) && game.players[f].craftedItems.length > 0,
      )
    : [];
  const skunksHere = loc ? game.forests[loc]?.skunks ?? game.clearings[Number(loc)]?.warriors.knaves ?? 0 : 0;

  const doItem = () => {
    if (!item || !itemKind) return;
    const ok = onDispatch({
      type: 'knavesItemAct',
      faction: 'knaves',
      itemId: item.id,
      kind: itemKind,
      toClearingOrForest: to1 || undefined,
      secondTo: to2 || undefined,
      thirdTo: to3 || undefined,
      defender: (defender || undefined) as FactionId | undefined,
      skunksCount: skunks || undefined,
      secondItemId: secondItem || undefined,
      craftCardIds: itemKind === 'serve' && effectiveCardId && capClearing?.tokens.some((t) => t.type === 'acclaim') ? [effectiveCardId] : undefined,
    });
    if (ok) {
      setTo1('');
      setTo2('');
      setTo3('');
      setSecondItem('');
    }
  };

  return (
    <div className="action-box">
      <h4>
        Knaves of the Deepwood (Acting Captain: {cap ? KNAVE_CAPTAINS[cap].name : 'None'}
        {loc ? ` at ${locLabel(game, loc)}` : ''})
      </h4>
      {game.turnPhase === 'birdsong' && !cap && (
        <div className="action-row">
          <LocSelect game={game} value={forestId} onChange={setForestId} options={Object.keys(game.forests)} placeholder="Forest (if off map)…" />
          {p.chosenCaptains
            .filter((c) => !p.retiredCaptains.includes(c))
            .map((c) => (
              <button
                key={c}
                className="btn btn-sm btn-primary"
                title={KNAVE_CAPTAINS[c].abilityText}
                onClick={() => onDispatch({ type: 'knavesReady', faction: 'knaves', captain: c, forestId: forestId || undefined })}
              >
                Ready {KNAVE_CAPTAINS[c].name}
                {knavesCaptainLocation(game, c) ? '' : ' (off map)'}
              </button>
            ))}
        </div>
      )}
      {game.turnPhase === 'daylight' && cap && loc && (
        <>
          <div className="action-row">
            <LocSelect game={game} value={moveTo} onChange={setMoveTo} options={knavesStepTargets(game, loc)} placeholder="Move to…" />
            <label>
              Skunks
              <input type="number" min={0} max={skunksHere} value={skunks} onChange={(e) => setSkunks(Math.max(0, Number(e.target.value)))} style={{ width: 44 }} />
            </label>
            <button
              className="btn btn-sm"
              disabled={!moveTo}
              onClick={() => onDispatch({ type: 'knavesMove', faction: 'knaves', to: moveTo, skunks })}
            >
              {p.knavesBonusMove ? `Free Move (${p.knavesBonusMove})` : 'Move'}
            </button>
            {battleDefenders(capClearing?.id).map((f) => (
              <button
                key={f}
                className="btn btn-sm btn-danger"
                onClick={() => onDispatch({ type: 'battle', faction: 'knaves', clearingId: capClearing!.id, defender: f })}
              >
                Battle {FACTIONS[f].shortName}
              </button>
            ))}
          </div>
          {!p.filchedThisTurn && capClearing && (
            <div className="action-row">
              {stealTargets.flatMap((f) =>
                [...new Set(game.players[f].craftedItems)].map((itemType) => (
                  <button
                    key={`${f}_${itemType}`}
                    className="btn btn-sm"
                    onClick={() => onDispatch({ type: 'knavesFilch', faction: 'knaves', mode: 'steal', targetFaction: f, itemType })}
                  >
                    Filch {itemType} from {FACTIONS[f].shortName}
                  </button>
                )),
              )}
              {effectiveCardId && (
                <button className="btn btn-sm" onClick={() => onDispatch({ type: 'knavesFilch', faction: 'knaves', mode: 'craft', cardId: effectiveCardId })}>
                  Filch: craft {ALL_CARDS[effectiveCardId]?.name} (no VP)
                </button>
              )}
            </div>
          )}
          {faceUp.length > 0 && (
            <div className="action-row">
              <select value={item?.id ?? ''} onChange={(e) => { setItemId(e.target.value); setKind(''); }}>
                {faceUp.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.type}
                  </option>
                ))}
              </select>
              <select value={itemKind} onChange={(e) => setKind(e.target.value as KnavesItemKind)}>
                {ITEM_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              {(itemKind === 'dash' || itemKind === 'skirmish' || itemKind === 'assault') && (
                <LocSelect game={game} value={to1} onChange={setTo1} options={allLocs} placeholder={itemKind === 'assault' ? 'Ronin: move first…' : 'to…'} />
              )}
              {itemKind === 'dash' && <LocSelect game={game} value={to2} onChange={setTo2} options={allLocs} placeholder="then…" />}
              {itemKind === 'dash' && cap === 'harrier' && <LocSelect game={game} value={to3} onChange={setTo3} options={allLocs} placeholder="then…" />}
              {(itemKind === 'assault' || itemKind === 'skirmish' || itemKind === 'nab') && (
                <select value={defender} onChange={(e) => setDefender(e.target.value)}>
                  <option value="">Defender (auto)</option>
                  {game.factions
                    .filter((f) => f !== 'knaves')
                    .map((f) => (
                      <option key={f} value={f}>
                        {FACTIONS[f].shortName}
                      </option>
                    ))}
                </select>
              )}
              {cap === 'cheat' && (
                <select value={secondItem} onChange={(e) => setSecondItem(e.target.value)}>
                  <option value="">Cheat: 2nd item…</option>
                  {faceUp
                    .filter((it) => it.id !== item?.id)
                    .map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.type}
                      </option>
                    ))}
                </select>
              )}
              <button className="btn btn-sm btn-primary" disabled={!item || !itemKind} onClick={doItem}>
                {itemKind === 'serve' && capClearing?.tokens.some((t) => t.type === 'acclaim') && effectiveCardId
                  ? `Serve: craft ${ALL_CARDS[effectiveCardId]?.name}`
                  : `Item Action: ${itemKind}`}
              </button>
            </div>
          )}
        </>
      )}
      {game.turnPhase === 'evening' && effectiveCardId && game.clearings[curClearingId]?.tokens.some((t) => t.type === 'acclaim') && (
        <div className="action-row">
          <button
            className="btn btn-sm btn-primary"
            onClick={() => onDispatch({ type: 'knavesProtect', faction: 'knaves', clearingId: curClearingId, cardId: effectiveCardId })}
          >
            Protect the Weak at #{curClearingId} (spend {ALL_CARDS[effectiveCardId]?.name})
          </button>
        </div>
      )}
    </div>
  );
};
