import React, { useState } from 'react';
import { ALL_CARDS } from '@/game/cards';
import type {
  BaseSuit,
  PlotType,
} from '@/game/types';
import type { FactionActionProps } from './types';

const PLOTS: PlotType[] = ['bomb', 'snare', 'extortion', 'raid'];
const STEP_LABEL = { craft: 'Craft', flip: 'Flip Plots', recruit: 'Recruit' } as const;

/** Corvid Conspiracy: Birdsong Craft -> Flip -> Recruit (13.4), Daylight actions (13.5), Evening Exert (13.6.1). */
export const CorvidActions: React.FC<FactionActionProps> = (props) => {
  const {
    game,
    p,
    activeFaction,
    curClearingId,
    effectiveCardId,
    onDispatch,
  } = props;
  const [selectedPlotType, setSelectedPlotType] = useState<PlotType>('bomb');
  const [recruitSuit, setRecruitSuit] = useState<BaseSuit>('fox');
  const [trickA, setTrickA] = useState<number | ''>('');
  const [trickB, setTrickB] = useState<number | ''>('');
  if (activeFaction !== 'corvid') return null;

  const plotClearings = Object.values(game.clearings).filter((c) => c.tokens.some((t) => t.owner === 'corvid' && t.type === 'plot'));
  const plotLabel = (cid: number) => {
    const t = game.clearings[cid]?.tokens.find((x) => x.owner === 'corvid' && x.type === 'plot');
    return `#${cid} ${t?.faceUp ? t.plotType : `(${t?.plotType ?? '?'}, face down)`}`;
  };
  const a = trickA !== '' ? trickA : plotClearings[0]?.id;
  const b = trickB !== '' ? trickB : plotClearings.find((c) => c.id !== a)?.id;
  const inSupply = PLOTS.filter((t) => p.plotsInSupply.includes(t));
  const plotType = inSupply.includes(selectedPlotType) ? selectedPlotType : inSupply[0];
  const actionsOpen = game.turnPhase === 'daylight' || (game.turnPhase === 'evening' && p.exertedThisTurn && p.actionsRemaining > 0);
  const isBird = ALL_CARDS[effectiveCardId]?.suit === 'bird';

  return (
    <div className="action-box">
      <h4>
        Corvid Conspiracy
        {game.turnPhase === 'birdsong' ? ` · Step: ${STEP_LABEL[p.corvidBirdsongStep ?? 'craft']}` : ''}
        {actionsOpen ? ` · Actions: ${p.actionsRemaining}` : ''}
      </h4>
      {game.turnPhase === 'birdsong' && (
        <div className="action-row">
          <button
            className="btn btn-sm btn-primary"
            disabled={p.corvidBirdsongStep === 'recruit'}
            onClick={() => onDispatch({ type: 'corvidFlipPlot', faction: 'corvid', clearingId: curClearingId })}
          >
            Flip Plot in #{curClearingId}
          </button>
          {effectiveCardId && !p.corvidRecruitedThisTurn && (
            <>
              {isBird && (
                <select value={recruitSuit} onChange={(e) => setRecruitSuit(e.target.value as BaseSuit)}>
                  <option value="fox">fox</option>
                  <option value="rabbit">rabbit</option>
                  <option value="mouse">mouse</option>
                </select>
              )}
              <button
                className="btn btn-sm"
                onClick={() =>
                  onDispatch({ type: 'corvidRecruit', faction: 'corvid', cardId: effectiveCardId, chosenSuit: isBird ? recruitSuit : undefined })
                }
              >
                Recruit: spend {ALL_CARDS[effectiveCardId]?.name ?? 'card'}
              </button>
            </>
          )}
          <span className="muted-text">Order: Craft, Flip, Recruit</span>
        </div>
      )}
      {actionsOpen && (
        <div className="action-row">
          <select value={plotType ?? ''} onChange={(e) => setSelectedPlotType(e.target.value as PlotType)}>
            {inSupply.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <button
            className="btn btn-sm btn-primary"
            disabled={!plotType}
            onClick={() => plotType && onDispatch({ type: 'corvidPlot', faction: 'corvid', clearingId: curClearingId, plotType })}
          >
            Plot in #{curClearingId} (remove {1 + p.plotsPlacedThisTurn} warrior{p.plotsPlacedThisTurn > 0 ? 's' : ''})
          </button>
          {plotClearings.length >= 2 && (
            <>
              <select value={a ?? ''} onChange={(e) => setTrickA(Number(e.target.value))}>
                {plotClearings.map((c) => (
                  <option key={c.id} value={c.id}>{plotLabel(c.id)}</option>
                ))}
              </select>
              <select value={b ?? ''} onChange={(e) => setTrickB(Number(e.target.value))}>
                {plotClearings.filter((c) => c.id !== a).map((c) => (
                  <option key={c.id} value={c.id}>{plotLabel(c.id)}</option>
                ))}
              </select>
              <button
                className="btn btn-sm"
                disabled={a === undefined || b === undefined}
                onClick={() => a !== undefined && b !== undefined && onDispatch({ type: 'corvidTrick', faction: 'corvid', clearingA: a, clearingB: b })}
              >
                Trick (swap)
              </button>
            </>
          )}
          {game.turnPhase === 'evening' && <span className="muted-text">Exert: one action (Move/Battle bar works too)</span>}
        </div>
      )}
      {game.turnPhase === 'evening' && !p.exertedThisTurn && (
        <div className="action-row">
          <button className="btn btn-sm btn-accent" onClick={() => onDispatch({ type: 'corvidExert', faction: 'corvid' })}>
            Exert (1 Daylight action, no Evening draw)
          </button>
        </div>
      )}
    </div>
  );
};
