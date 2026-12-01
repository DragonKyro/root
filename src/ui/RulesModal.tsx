import React, { useState } from 'react';
import {
  DUCHY_MINISTERS,
  EYRIE_LEADERS,
  FACTIONS,
  HIRELING_DEFS,
  HUNDREDS_MOODS,
  KNAVE_CAPTAINS,
  LANDMARK_DEFS,
  VAGABOND_CHARACTERS,
} from '@/game/cards';
import { MAP_SPECS } from '@/game/maps';
import { FactionEmblem } from './svgArt';

interface RulesModalProps {
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({ onClose }) => {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'core' | 'factions' | 'maps' | 'expansions'>('core');

  const q = search.trim().toLowerCase();

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>The Law of Root — Official Rules Reference (Oct 2025 Edition)</h2>
          <button className="btn btn-sm" onClick={onClose}>
            Close ✕
          </button>
        </div>

        <div className="modal-toolbar">
          <div className="modal-tabs">
            {(['core', 'factions', 'maps', 'expansions'] as const).map((t) => (
              <button
                key={t}
                className={`btn btn-sm ${tab === t ? 'btn-primary' : ''}`}
                onClick={() => setTab(t)}
              >
                {t.toUpperCase()}
              </button>
            ))}
          </div>
          <input
            type="search"
            placeholder="Search rules, factions, characters, landmarks..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rules-search-input"
          />
        </div>

        <div className="modal-body">
          {(tab === 'core' || q) && (
            <section className="rules-section">
              <h3>1–4. Core Rules (Victory, Rule, Move, Battle, Craft, Dominance)</h3>
              <ul>
                <li>
                  <strong>Victory (Law 3.1):</strong> The first player to reach <strong>30 Victory Points</strong> immediately wins, or win at the start of Birdsong via an activated <strong>Dominance Card</strong> (rule 3 clearings of matching suit, 2 opposite corners for Bird Dominance, or 2 river enclaves for Frog Dominance).
                </li>
                <li>
                  <strong>Scoring VP (Law 3.2):</strong> Removing any enemy building or token scores <strong>+1 VP</strong> (+2 VP for Keepers Relics via Prized Trophies). Crafting an item scores the VP listed on the card.
                </li>
                <li>
                  <strong>Rule (Law 2.5):</strong> A player rules a clearing if they have strictly more combined <strong>warriors + buildings</strong> than each other player. Tokens and Vagabond pawns do not contribute to rule. On a tie, no one rules (except Eyrie <em>Lords of the Forest</em>, or Lizard Cult <em>Pilgrims</em> who automatically rule any clearing with a Garden).
                </li>
                <li>
                  <strong>Move (Law 4.2):</strong> Move any number of your warriors/pawns along a path to an adjacent clearing. You must <strong>rule the origin clearing, destination clearing, or both</strong> (unless Nimble: Vagabond, Corvid, Knaves; or Swimmers along a river: Riverfolk, Lilypad Diaspora).
                </li>
                <li>
                  <strong>Battle (Law 4.3):</strong>
                  <ol>
                    <li><strong>Step 1: Defender May Ambush (4.3.1)</strong> — Play a matching Ambush card for 2 immediate hits (unless foiled by attacker Ambush). If no attacking warriors remain, battle ends immediately.</li>
                    <li><strong>Step 2–3: Roll Dice (4.3.3)</strong> — Roll two 0–3 dice. Attacker takes higher roll, Defender takes lower roll (reversed when Woodland Alliance defends via <em>Guerrilla War</em>). Max rolled hits is capped by your warriors in the clearing (or undamaged Swords for Vagabond).</li>
                    <li><strong>Step 4–5: Extra Hits &amp; Defenseless (4.3.5)</strong> — If Defender has 0 warriors (or 0 undamaged Swords for Vagabond), Attacker deals <strong>+1 extra hit (Defenseless)</strong>. Extra hits are not capped by warriors.</li>
                    <li><strong>Step 6: Deal Hits (4.3.6)</strong> — Warriors must be removed before buildings or tokens.</li>
                  </ol>
                </li>
                <li>
                  <strong>Craft (Law 4.1):</strong> Activate unactivated crafting pieces whose clearings match the suits in the card's bottom-left corner. Each crafting piece can be activated once per turn.
                </li>
              </ul>
            </section>
          )}

          {(tab === 'factions' || q) && (
            <section className="rules-section">
              <h3>6–18. All 13 Factions &amp; Abilities</h3>
              {Object.values(FACTIONS)
                .filter(
                  (f) =>
                    !q ||
                    f.name.toLowerCase().includes(q) ||
                    f.summary.toLowerCase().includes(q) ||
                    f.expansion.toLowerCase().includes(q),
                )
                .map((f) => (
                  <div key={f.id} className="rules-card">
                    <div className="rules-card-title">
                      <FactionEmblem faction={f.id} size={24} />
                      <strong>
                        {f.name} ({f.expansion.toUpperCase()}) — Reach {f.reach} ({f.isMilitant ? 'Militant' : 'Insurgent'})
                      </strong>
                    </div>
                    <p>{f.summary}</p>
                    <div className="muted-text">Crafting Piece: {f.craftingPieceLabel}</div>
                  </div>
                ))}

              <h4>Eyrie Leaders (Law 7.8)</h4>
              {Object.values(EYRIE_LEADERS).map((l) => (
                <div key={l.id} className="rules-subitem">
                  <strong>{l.name}:</strong> {l.description}
                </div>
              ))}

              <h4>All 12 Vagabond Characters (Law Appendix V) &amp; Knave Captains (Appendix K)</h4>
              {Object.values(VAGABOND_CHARACTERS).map((vc) => (
                <div key={vc.id} className="rules-subitem">
                  <strong>{vc.name} ({vc.expansion}):</strong> Starts with [{vc.startingItems.join(', ')}] ·{' '}
                  <em>{vc.specialName}:</em> {vc.specialText} ·{' '}
                  <em>Knave Captain:</em> {KNAVE_CAPTAINS[vc.id].abilityText}
                </div>
              ))}

              <h4>Underground Duchy Ministers (Law 12.5.2)</h4>
              {Object.values(DUCHY_MINISTERS).map((m) => (
                <div key={m.id} className="rules-subitem">
                  <strong>{m.name} ({m.rank}, {m.cardsRequired} cards, +{m.crownVp} VP):</strong> {m.text}
                </div>
              ))}

              <h4>Lord of the Hundreds Moods (Law 14.7)</h4>
              {Object.values(HUNDREDS_MOODS).map((m) => (
                <div key={m.id} className="rules-subitem">
                  <strong>{m.name} {m.blockedByItem ? `(Blocked by ${m.blockedByItem})` : '(No item)'}:</strong> {m.text}
                </div>
              ))}
            </section>
          )}

          {(tab === 'maps' || q) && (
            <section className="rules-section">
              <h3>Appendix M. All 6 Official Woodland Maps</h3>
              {Object.values(MAP_SPECS).map((m) => (
                <div key={m.id} className="rules-card">
                  <strong>{m.name} ({m.expansion})</strong>
                  <p>{m.description}</p>
                </div>
              ))}
            </section>
          )}

          {(tab === 'expansions' || q) && (
            <section className="rules-section">
              <h3>Appendices A, H, L &amp; Clockwork Expansion</h3>
              <h4>Landmarks (Appendix L &amp; Homeland)</h4>
              {Object.values(LANDMARK_DEFS).map((lm) => (
                <div key={lm.id} className="rules-subitem">
                  <strong>{lm.name}:</strong> {lm.description}
                </div>
              ))}

              <h4>Hirelings (Appendix H — Marauder, Riverfolk, Underworld, Homeland)</h4>
              {Object.values(HIRELING_DEFS).map((h) => (
                <div key={h.id} className="rules-subitem">
                  <strong>{h.promotedName} / {h.demotedName}:</strong> Promoted: {h.promotedText} · Demoted: {h.demotedText}
                </div>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
