import React, { useState } from 'react';
import {
  ALL_CARDS,
  DUCHY_MINISTERS,
  FACTIONS,
} from '@/game/cards';
import { canInitiateBattle } from '@/game/combat';
import { BURROW_ID, tunnelClearingIds } from '@/game/rules';
import type {
  FactionId,
  MinisterId,
} from '@/game/types';
import type { FactionActionProps } from './types';

type Route = 'bar' | 'burrowOut' | 'burrowIn';

const STEP_LABEL = { assembly: 'Assembly', parliament: 'Parliament', sway: 'Sway' } as const;

/** Underground Duchy Daylight: Assembly -> Parliament -> Sway (Law 12.5). The Burrow is clearing #0. */
export const DuchyActions: React.FC<FactionActionProps> = (props) => {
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
  const [digCount, setDigCount] = useState(4);
  const [removeTunnel, setRemoveTunnel] = useState<number | ''>('');
  const [route, setRoute] = useState<Route>('bar');
  const [burrowTo, setBurrowTo] = useState<number | ''>('');
  const [burrowCount, setBurrowCount] = useState(1);
  const [defender, setDefender] = useState<FactionId | ''>('');
  const [mayorCopy, setMayorCopy] = useState<MinisterId | ''>('');
  const [bType, setBType] = useState<'market' | 'citadel'>('market');
  const [swayMin, setSwayMin] = useState<MinisterId | ''>('');
  const [selCards, setSelCards] = useState<string[]>([]);
  const [useFerry, setUseFerry] = useState(false);

  if (activeFaction !== 'duchy' || game.turnPhase !== 'daylight') return null;

  const step = p.duchyDaylightStep ?? 'assembly';
  const tunnels = tunnelClearingIds(game);
  const burrowDest = burrowTo !== '' && tunnels.includes(burrowTo) ? burrowTo : tunnels[0];
  const curHasTunnel = tunnels.includes(curClearingId);
  const cards = selCards.filter((c) => p.hand.includes(c));
  const toggleCard = (cid: string) => setSelCards((s) => (s.includes(cid) ? s.filter((x) => x !== cid) : [...s, cid]));
  const enemiesHere = game.factions.filter((f) => f !== 'duchy' && canInitiateBattle(game, 'duchy', f, curClearingId));
  const def = defender && enemiesHere.includes(defender) ? defender : enemiesHere[0];

  // The move chosen in the "Route" selector (shared Move bar, or through the Burrow).
  const routeMove =
    route === 'burrowOut'
      ? burrowDest !== undefined ? { clearingId: BURROW_ID, toClearingId: burrowDest, count: burrowCount } : null
      : route === 'burrowIn'
        ? curHasTunnel ? { clearingId: curClearingId, toClearingId: BURROW_ID, count: moveCount } : null
        : {
            clearingId: moveFrom,
            toClearingId: moveTo,
            count: moveCount,
            useFerry: (game.ferryClearingId === moveFrom && !game.usedFerryThisTurn && useFerry) || undefined,
          };
  const routeLabel = routeMove
    ? `${routeMove.clearingId === BURROW_ID ? 'Burrow' : `#${routeMove.clearingId}`}→${routeMove.toClearingId === BURROW_ID ? 'Burrow' : `#${routeMove.toClearingId}`} ×${routeMove.count}`
    : '—';

  const swayedReady = p.swayedMinisters.filter((m) => !p.usedMinistersThisTurn.includes(m));
  const pending = p.brigadierPending;
  const mayorTargets = p.swayedMinisters.filter((m) => m !== 'mayor' && DUCHY_MINISTERS[m].rank !== 'lord');
  const mayorAs = mayorCopy && mayorTargets.includes(mayorCopy) ? mayorCopy : mayorTargets[0];
  const unswayed = (Object.keys(DUCHY_MINISTERS) as MinisterId[]).filter(
    (m) => !p.swayedMinisters.includes(m) && p.crownsRemaining[DUCHY_MINISTERS[m].rank] > 0,
  );
  const swayChoice = swayMin && unswayed.includes(swayMin) ? swayMin : unswayed[0];

  /** Buttons for one minister (or the Mayor acting as `as`). */
  const ministerButtons = (ministerId: MinisterId, as: MinisterId, prefix: string, second = false) => {
    const base = { type: 'duchyMinister' as const, faction: 'duchy' as const, ministerId, copiedMinister: ministerId === 'mayor' && !second ? as : undefined };
    const name = `${prefix}${DUCHY_MINISTERS[as].name}`;
    switch (as) {
      case 'foremole':
        return (
          <button key={`${ministerId}-f`} className="btn btn-xs" disabled={!effectiveCardId}
            onClick={() => onDispatch({ ...base, clearingId: curClearingId, cardIds: [effectiveCardId], buildingType: bType })}>
            {name}: build {bType} #{curClearingId}
          </button>
        );
      case 'captain':
        return (
          <button key={`${ministerId}-c`} className="btn btn-xs btn-danger" disabled={!def}
            onClick={() => def && onDispatch({ ...base, clearingId: curClearingId, defender: def })}>
            {name}: battle {def ? FACTIONS[def].shortName : '—'} #{curClearingId}
          </button>
        );
      case 'marshal':
        return (
          <button key={`${ministerId}-m`} className="btn btn-xs" disabled={!routeMove}
            onClick={() => routeMove && onDispatch({ ...base, ...routeMove })}>
            {name}: move {routeLabel}
          </button>
        );
      case 'brigadier':
        return (
          <React.Fragment key={`${ministerId}-b`}>
            {(!second || pending?.kind === 'move') && (
              <button className="btn btn-xs" disabled={!routeMove} onClick={() => routeMove && onDispatch({ ...base, ...routeMove })}>
                {name}{second ? ' (2nd)' : ''}: move {routeLabel}
              </button>
            )}
            {(!second || pending?.kind === 'battle') && (
              <button className="btn btn-xs btn-danger" disabled={!def}
                onClick={() => def && onDispatch({ ...base, clearingId: curClearingId, defender: def })}>
                {name}{second ? ' (2nd)' : ''}: battle {def ? FACTIONS[def].shortName : '—'} #{curClearingId}
              </button>
            )}
          </React.Fragment>
        );
      case 'banker':
        return (
          <button key={`${ministerId}-k`} className="btn btn-xs" disabled={cards.length === 0}
            onClick={() => { if (onDispatch({ ...base, cardIds: cards })) setSelCards([]); }}>
            {name}: spend {cards.length} selected card(s)
          </button>
        );
      default:
        return (
          <button key={`${ministerId}-l`} className="btn btn-xs btn-primary" onClick={() => onDispatch(base)}>
            {name}
          </button>
        );
    }
  };

  return (
    <div className="action-box">
      <h4>
        Underground Duchy · Burrow: {p.burrowWarriors}w · Step: {STEP_LABEL[step]}
        {step === 'assembly' ? ` (${p.actionsRemaining} action${p.actionsRemaining === 1 ? '' : 's'})` : ''}
      </h4>

      {/* Shared selectors */}
      <div className="action-row">
        <label>
          Route
          <select value={route} onChange={(e) => setRoute(e.target.value as Route)}>
            <option value="bar">Move bar (#{moveFrom}→#{moveTo} ×{moveCount})</option>
            <option value="burrowOut" disabled={tunnels.length === 0}>Burrow → tunnel clearing</option>
            <option value="burrowIn" disabled={!curHasTunnel}>#{curClearingId} → Burrow</option>
          </select>
        </label>
        {route === 'bar' && game.ferryClearingId === moveFrom && !game.usedFerryThisTurn && (
          <label>
            <input type="checkbox" checked={useFerry} onChange={(e) => setUseFerry(e.target.checked)} /> Ferry
          </label>
        )}
        {route === 'burrowOut' && (
          <>
            <select value={burrowDest ?? ''} onChange={(e) => setBurrowTo(Number(e.target.value))}>
              {tunnels.map((id) => (
                <option key={id} value={id}>#{id}</option>
              ))}
            </select>
            <input type="number" min={1} max={Math.max(1, p.burrowWarriors)} value={burrowCount}
              onChange={(e) => setBurrowCount(Math.max(1, Number(e.target.value)))} style={{ width: 48 }} />
          </>
        )}
        <label>
          Defender
          <select value={def ?? ''} onChange={(e) => setDefender(e.target.value as FactionId)}>
            {enemiesHere.length === 0 && <option value="">none in #{curClearingId}</option>}
            {enemiesHere.map((f) => (
              <option key={f} value={f}>{FACTIONS[f].shortName}</option>
            ))}
          </select>
        </label>
        <label>
          Building
          <select value={bType} onChange={(e) => setBType(e.target.value as 'market' | 'citadel')}>
            <option value="market">Market ({p.marketsBuilt}/3)</option>
            <option value="citadel">Citadel ({p.citadelsBuilt}/3)</option>
          </select>
        </label>
      </div>

      {step === 'assembly' && (
        <div className="action-row">
          <span className="muted-text">Assembly:</span>
          <button className="btn btn-sm" onClick={() => onDispatch({ type: 'duchyRecruit', faction: 'duchy' })}>
            Recruit (+1 Burrow)
          </button>
          <button className="btn btn-sm" disabled={!effectiveCardId}
            onClick={() => onDispatch({ type: 'duchyBuild', faction: 'duchy', clearingId: curClearingId, buildingType: bType, cardId: effectiveCardId })}>
            Build {bType} #{curClearingId}
          </button>
          <input type="number" min={1} max={4} value={digCount} title="Warriors to move from the Burrow"
            onChange={(e) => setDigCount(Math.min(4, Math.max(1, Number(e.target.value))))} style={{ width: 44 }} />
          {p.tunnelsInSupply === 0 && (
            <select value={removeTunnel} onChange={(e) => setRemoveTunnel(e.target.value === '' ? '' : Number(e.target.value))} title="All three tunnels are out: remove one first (12.2.4)">
              <option value="">remove tunnel: auto</option>
              {tunnels.map((id) => (
                <option key={id} value={id}>remove tunnel #{id}</option>
              ))}
            </select>
          )}
          <button className="btn btn-sm" disabled={!effectiveCardId}
            onClick={() =>
              onDispatch({
                type: 'duchyDig',
                faction: 'duchy',
                clearingId: curClearingId,
                cardId: effectiveCardId,
                count: Math.min(digCount, Math.max(1, p.burrowWarriors)),
                removeTunnelClearingId: p.tunnelsInSupply === 0 && removeTunnel !== '' ? removeTunnel : undefined,
              })
            }>
            Dig #{curClearingId} (spend selected card)
          </button>
          {route !== 'bar' && routeMove && (
            <button className="btn btn-sm"
              onClick={() => onDispatch({ type: 'move', faction: 'duchy', fromClearingId: routeMove.clearingId, toClearingId: routeMove.toClearingId, count: routeMove.count })}>
              Move {routeLabel}
            </button>
          )}
        </div>
      )}

      {step !== 'sway' && (pending || swayedReady.length > 0) && (
        <div className="action-row">
          <span className="muted-text">Parliament:</span>
          {pending && ministerButtons(pending.minister, 'brigadier', pending.minister === 'mayor' ? 'Mayor as ' : '', true)}
          {swayedReady.map((m) =>
            m === 'mayor' ? (
              <React.Fragment key="mayor">
                <select value={mayorAs ?? ''} onChange={(e) => setMayorCopy(e.target.value as MinisterId)} title="Mayor copies a swayed noble or squire">
                  {mayorTargets.length === 0 && <option value="">Mayor: nothing to copy</option>}
                  {mayorTargets.map((t) => (
                    <option key={t} value={t}>Mayor as {DUCHY_MINISTERS[t].name}</option>
                  ))}
                </select>
                {mayorAs && ministerButtons('mayor', mayorAs, 'Mayor as ')}
              </React.Fragment>
            ) : (
              ministerButtons(m, m, '')
            ),
          )}
        </div>
      )}

      {!p.swayedThisTurn && unswayed.length > 0 && (
        <div className="action-row">
          <span className="muted-text">Sway:</span>
          <select value={swayChoice ?? ''} onChange={(e) => setSwayMin(e.target.value as MinisterId)}>
            {unswayed.map((m) => (
              <option key={m} value={m}>
                {DUCHY_MINISTERS[m].name} ({DUCHY_MINISTERS[m].rank}, {DUCHY_MINISTERS[m].cardsRequired} cards)
              </option>
            ))}
          </select>
          <button className="btn btn-sm btn-primary"
            disabled={!swayChoice || cards.length !== DUCHY_MINISTERS[swayChoice].cardsRequired}
            onClick={() => { if (swayChoice && onDispatch({ type: 'duchySway', faction: 'duchy', ministerId: swayChoice, cardIds: cards })) setSelCards([]); }}>
            Sway (reveal {cards.length}/{swayChoice ? DUCHY_MINISTERS[swayChoice].cardsRequired : 0})
          </button>
        </div>
      )}

      <div className="action-row">
        <span className="muted-text">Cards for Sway / Banker:</span>
        {p.hand.map((cid) => (
          <button key={cid} className={`btn btn-xs ${cards.includes(cid) ? 'btn-primary' : ''}`} onClick={() => toggleCard(cid)}>
            {ALL_CARDS[cid]?.name ?? cid} ({ALL_CARDS[cid]?.suit})
          </button>
        ))}
      </div>
    </div>
  );
};
