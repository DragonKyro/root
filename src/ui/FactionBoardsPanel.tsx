import React from 'react';
import {
  ALL_CARDS,
  ALL_QUESTS,
  DUCHY_MINISTERS,
  EYRIE_LEADERS,
  FACTIONS,
  HUNDREDS_MOODS,
  KNAVE_CAPTAINS,
  VAGABOND_CHARACTERS,
} from '@/game/cards';
import { getHundredsCommand, getHundredsProwess } from '@/game/rules';
import type { FactionId, GameState } from '@/game/types';
import { FactionEmblem, ItemIcon, SuitIcon } from './svgArt';
import { VpFloat } from './art/VpFloat';

/** Electric Eyrie (RB 5): the four Decree columns are suits, stored under the human column keys. */
const BOT_DECREE_LABELS = { recruit: 'fox', move: 'mouse', battle: 'rabbit', build: 'bird' } as const;

interface FactionBoardsPanelProps {
  game: GameState;
  viewingFaction: FactionId;
  onSelectFaction: (faction: FactionId) => void;
}

export const FactionBoardsPanel: React.FC<FactionBoardsPanelProps> = ({
  game,
  viewingFaction,
  onSelectFaction,
}) => {
  const p = game.players[viewingFaction] ?? game.players[game.factions[0]!]!;
  const meta = FACTIONS[p.faction];

  return (
    <div className="faction-boards-panel">
      {/* Scoreboard & Faction Tabs */}
      <div className="faction-tabs">
        {game.factions.map((f) => {
          const pl = game.players[f]!;
          const fm = FACTIONS[f];
          const isTurn = game.factions[game.activePlayerIndex] === f;
          const isSelected = p.faction === f;
          return (
            <button
              key={f}
              className={`faction-tab ${isSelected ? 'selected' : ''} ${isTurn ? 'active-turn' : ''}`}
              onClick={() => onSelectFaction(f)}
              style={{ borderColor: fm.color }}
            >
              <FactionEmblem faction={f} size={22} />
              <VpFloat vp={pl.vp} />
              <div className="faction-tab-info">
                <div className="faction-tab-name">
                  {fm.shortName}
                  {pl.seatKind !== 'human' ? ` (${pl.seatKind.toUpperCase()})` : ''}
                </div>
                <div className="faction-tab-vp">
                  {pl.activatedDominance
                    ? `DOM: ${pl.activatedDominance.toUpperCase()}`
                    : pl.coalitionWith
                      ? `ALLY: ${FACTIONS[pl.coalitionWith].shortName}`
                      : `${pl.vp} / 30 VP`}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Faction Detailed Board */}
      <div className="faction-mat" style={{ borderTopColor: meta.color }}>
        <div className="faction-mat-header">
          <FactionEmblem faction={p.faction} size={32} />
          <div>
            <h3>
              {meta.name} — {p.name}
            </h3>
            <p className="muted-text">{meta.summary}</p>
          </div>
          <div className="faction-mat-stats">
            <span>Supply Warriors: <strong>{p.warriorsInSupply}</strong></span>
            <span>Hand: <strong>{p.hand.length}</strong></span>
            <span>Crafting: <strong>{meta.craftingPieceLabel}</strong></span>
          </div>
        </div>

        {/* Crafted Items & Persistent Play Area */}
        {(p.craftedItems.length > 0 || p.playArea.length > 0) && (
          <div className="faction-mat-row">
            {p.craftedItems.length > 0 && (
              <div>
                <strong>Crafted Items: </strong>
                {p.craftedItems.map((it, idx) => (
                  <ItemIcon key={idx} item={it} size={22} />
                ))}
              </div>
            )}
            {p.playArea.length > 0 && (
              <div>
                <strong>Crafted Persistent Effects: </strong>
                {p.playArea.map((cid) => (
                  <span key={cid} className="tag-chip">
                    {ALL_CARDS[cid]?.name ?? cid}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Faction-Specific Board Sections */}
        {p.faction === 'marquise' && (
          <div className="faction-specific-grid">
            <div className="mat-card">
              <strong>Sawmills Built:</strong> {p.sawmillsBuilt} / 6
            </div>
            <div className="mat-card">
              <strong>Workshops Built:</strong> {p.workshopsBuilt} / 6
            </div>
            <div className="mat-card">
              <strong>Recruiters Built:</strong> {p.recruitersBuilt} / 6
            </div>
            <div className="mat-card">
              <strong>Wood in Supply:</strong> {p.woodInSupply} / 8 · Keep: #{p.keepClearingId ?? 'Removed'}
            </div>
          </div>
        )}

        {p.faction === 'eyrie' && (
          <div className="faction-specific-grid">
            <div className="mat-card">
              <strong>Leader:</strong>{' '}
              {p.eyrieLeader ? EYRIE_LEADERS[p.eyrieLeader].name : 'Bot'} —{' '}
              <span className="muted-text">
                {p.eyrieLeader ? EYRIE_LEADERS[p.eyrieLeader].description : ''}
              </span>
            </div>
            <div className="mat-card">
              <strong>Roosts on Map:</strong> {p.roostsBuilt} / 7
            </div>
            <div className="decree-columns">
              {(['recruit', 'move', 'battle', 'build'] as const).map((col) => (
                <div key={col} className="decree-col">
                  <div className="decree-col-title">
                    {(p.seatKind === 'bot' ? BOT_DECREE_LABELS[col] : col).toUpperCase()} ({p.decree[col].length})
                  </div>
                  {p.decree[col].map((cid, idx) => {
                    const cDef = ALL_CARDS[cid];
                    const resolved = p.decreeResolved[col].includes(cid);
                    return (
                      <div key={`${cid}_${idx}`} className={`decree-card-chip ${resolved ? 'resolved' : ''}`}>
                        {cDef && <SuitIcon suit={cDef.suit} size={14} />}
                        <span>{cDef?.name ?? cid}</span>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}

        {p.faction === 'alliance' && (
          <div className="faction-specific-grid">
            <div className="mat-card">
              <strong>Supporters Stack ({p.supporters.length}):</strong>{' '}
              {p.supporters.map((sid, idx) => (
                <SuitIcon key={idx} suit={ALL_CARDS[sid]?.suit ?? 'bird'} size={16} />
              ))}
            </div>
            <div className="mat-card">
              <strong>Officers:</strong> {p.officers} · <strong>Sympathy Placed:</strong> {p.sympathyPlaced} / 10
            </div>
            <div className="mat-card">
              <strong>Bases Built:</strong>{' '}
              {(['fox', 'rabbit', 'mouse'] as const).map((s) => (
                <span key={s} className={`tag-chip ${p.basesBuilt[s] ? 'built' : ''}`}>
                  {s.toUpperCase()}: {p.basesBuilt[s] ? 'On Map' : 'On Track'}
                </span>
              ))}
            </div>
          </div>
        )}

        {(p.faction === 'vagabond' || p.faction === 'vagabond2') && (
          <div className="faction-specific-grid">
            <div className="mat-card">
              <strong>Character:</strong>{' '}
              {p.vagabondCharacter ? VAGABOND_CHARACTERS[p.vagabondCharacter].name : 'Thief'} —{' '}
              {p.vagabondCharacter ? VAGABOND_CHARACTERS[p.vagabondCharacter].specialName : ''}:{' '}
              <span className="muted-text">
                {p.vagabondCharacter ? VAGABOND_CHARACTERS[p.vagabondCharacter].specialText : ''}
              </span>
            </div>
            <div className="mat-card">
              <strong>Satchel &amp; Tracks ({p.vagabondItems.length} items): </strong>
              {p.vagabondItems.map((it) => (
                <ItemIcon
                  key={it.id}
                  item={it.type}
                  size={24}
                  exhausted={it.exhausted}
                  damaged={it.damaged}
                />
              ))}
            </div>
            <div className="mat-card">
              <strong>Relationships: </strong>
              {Object.entries(p.relationships).map(([fac, rel]) => (
                <span key={fac} className="tag-chip">
                  {FACTIONS[fac as FactionId].shortName}:{' '}
                  {rel === 'hostile' ? 'HOSTILE' : rel === 3 ? 'ALLIED' : `Lvl ${rel}`}
                </span>
              ))}
            </div>
            {p.seatKind === 'bot' && p.bot?.quest && ALL_QUESTS[p.bot.quest] && (
              <div className="mat-card">
                <strong>Vagabot Quest: </strong>
                <span className="tag-chip">
                  <SuitIcon suit={ALL_QUESTS[p.bot.quest]!.suit} size={14} /> {ALL_QUESTS[p.bot.quest]!.name}
                </span>
              </div>
            )}
            <div className="mat-card">
              <strong>Active Quests: </strong>
              {game.activeQuests.map((qid) => {
                const q = ALL_QUESTS[qid]!;
                return (
                  <span key={qid} className="tag-chip">
                    <SuitIcon suit={q.suit} size={14} /> {q.name} ({q.items[0]} + {q.items[1]})
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {p.faction === 'lizard' && (
          <div className="faction-specific-grid">
            <div className="mat-card">
              <strong>Outcast Suit:</strong>{' '}
              <SuitIcon suit={p.outcastSuit} size={18} />{' '}
              {p.outcastHated ? 'HATED OUTCAST' : 'OUTCAST'}
            </div>
            <div className="mat-card">
              <strong>Acolytes:</strong> {p.acolytes} · <strong>Lost Souls Pile:</strong>{' '}
              {game.lostSoulsPile.length} cards
            </div>
            <div className="mat-card">
              <strong>Gardens on Map:</strong> Fox: {p.gardensBuilt.fox}/5 · Rabbit:{' '}
              {p.gardensBuilt.rabbit}/5 · Mouse: {p.gardensBuilt.mouse}/5
            </div>
          </div>
        )}

        {p.faction === 'riverfolk' && (
          <div className="faction-specific-grid">
            <div className="mat-card">
              <strong>Funds:</strong> {p.funds.length} · <strong>Payments:</strong> {p.payments.length} ·{' '}
              <strong>Committed:</strong> {p.committed.length}
            </div>
            <div className="mat-card">
              {p.seatKind === 'bot' ? (
                <>
                  <strong>Service Price (RB 9.2.3):</strong> 2 below 10 VP · 3 at 10–19 VP · 4 at 20+ VP (by the buyer&apos;s score)
                </>
              ) : (
                <>
                  <strong>Service Prices:</strong> Hand Card: {p.serviceCosts.handCard} · Riverboats:{' '}
                  {p.serviceCosts.riverboats} · Mercenaries: {p.serviceCosts.mercenaries}
                </>
              )}
            </div>
            <div className="mat-card">
              <strong>Public Hand:</strong>{' '}
              {p.hand.map((cid) => ALL_CARDS[cid]?.name ?? cid).join(', ') || 'Empty'}
            </div>
          </div>
        )}

        {p.faction === 'duchy' && (
          <div className="faction-specific-grid">
            <div className="mat-card">
              <strong>The Burrow:</strong> {p.burrowWarriors} warriors · <strong>Tunnels left:</strong>{' '}
              {p.tunnelsInSupply}/3
            </div>
            <div className="mat-card">
              <strong>Citadels:</strong> {p.citadelsBuilt}/3 · <strong>Markets:</strong> {p.marketsBuilt}/3
            </div>
            <div className="mat-card">
              <strong>Swayed Ministers ({p.swayedMinisters.length}):</strong>{' '}
              {p.swayedMinisters.map((m) => DUCHY_MINISTERS[m].name).join(', ') || 'None'}
            </div>
          </div>
        )}

        {p.faction === 'corvid' && (
          <div className="faction-specific-grid">
            <div className="mat-card">
              <strong>Plots in Supply ({p.plotsInSupply.length}):</strong> {p.plotsInSupply.join(', ')}
            </div>
            <div className="mat-card">
              <strong>Plots on Map:</strong>{' '}
              {Object.values(game.clearings)
                .flatMap((c) =>
                  c.tokens
                    .filter((t) => t.owner === 'corvid' && t.type === 'plot')
                    .map((t) => `#${c.id}: ${t.plotType} (${t.faceUp ? 'Face Up' : 'Hidden'})`),
                )
                .join(' · ') || 'None'}
            </div>
          </div>
        )}

        {p.faction === 'hundreds' && (
          <div className="faction-specific-grid">
            <div className="mat-card">
              <strong>Warlord Mood:</strong> {HUNDREDS_MOODS[p.mood].name} —{' '}
              <span className="muted-text">{HUNDREDS_MOODS[p.mood].text}</span>
            </div>
            <div className="mat-card">
              <strong>Hoard Command ({getHundredsCommand(p)}):</strong>{' '}
              {p.hoardCommand.map((it, idx) => (
                <ItemIcon key={idx} item={it} size={20} />
              ))}
              {' · '}
              <strong>Hoard Prowess ({getHundredsProwess(p)}):</strong>{' '}
              {p.hoardProwess.map((it, idx) => (
                <ItemIcon key={idx} item={it} size={20} />
              ))}
            </div>
            <div className="mat-card">
              <strong>Strongholds Built:</strong> {p.strongholdsBuilt}/6 · <strong>Mobs Left:</strong>{' '}
              {p.mobsInSupply}/5
            </div>
          </div>
        )}

        {p.faction === 'keepers' && (
          <div className="faction-specific-grid">
            <div className="mat-card">
              <strong>Retinue:</strong> Move ({p.retinue.move.length}) · Battle &amp; Delve (
              {p.retinue.battleDelve.length}) · Move or Recover ({p.retinue.moveRecover.length})
            </div>
            <div className="mat-card">
              <strong>Recovered Relics:</strong> Figures: {p.recoveredRelics.figure.length}/4 · Tablets:{' '}
              {p.recoveredRelics.tablet.length}/4 · Jewelry: {p.recoveredRelics.jewelry.length}/4
            </div>
          </div>
        )}

        {p.faction === 'diaspora' && (
          <div className="faction-specific-grid">
            <div className="mat-card">
              <strong>Enclaves in Supply:</strong> {p.enclavesInSupply}/12 ·{' '}
              <strong>The Pond Pile:</strong> {game.pondPile.length} Frog cards
            </div>
          </div>
        )}

        {p.faction === 'council' && (
          <div className="faction-specific-grid">
            <div className="mat-card">
              <strong>Loyalists on Board:</strong> {p.loyalists}/4 ·{' '}
              <strong>Assemblies in Supply:</strong> {p.assembliesInSupply}/6
            </div>
          </div>
        )}

        {p.faction === 'knaves' && (
          <div className="faction-specific-grid">
            <div className="mat-card">
              <strong>Captains:</strong>{' '}
              {p.chosenCaptains
                .map(
                  (c) =>
                    `${KNAVE_CAPTAINS[c].name}${
                      p.actingCaptain === c ? ' (ACTING)' : p.retiredCaptains.includes(c) ? ' (Retired)' : ''
                    }`,
                )
                .join(' · ')}
            </div>
            <div className="mat-card">
              <strong>Stash ({p.stashItems.length}):</strong>{' '}
              {p.stashItems.map((it) => (
                <ItemIcon key={it.id} item={it.type} size={20} exhausted={!it.faceUp} />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
