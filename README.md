# Root — A Game of Woodland Might and Right

Play **Root** and its expansions in the browser — solo against Heuristic AI or Clockwork Bots, local hot-seat, or online multiplayer via Firebase Realtime Database. Built with TypeScript, Vite, React, and Zustand, following **The Law of Root (October 13, 2025 edition)** and all expansion rulebooks in `docs/`.

**Play it:** https://dragonkyro.github.io/root/

```bash
npm install
npm run dev          # http://localhost:5173/root/
npm run test:run     # vitest suite (engine, expansions, AI self-play, network, UI)
npm run typecheck    # tsc --noEmit
npm run build        # tsc && vite build -> dist/
npm run deploy:rules # merge + deploy Firebase RTDB rules under /root
```

## Checklist / Roadmap

### 1. Core Engine & Shared Systems (`src/game/`)

- [x] Deterministic seeded engine (`createGame`, `applyAction`, `waitingForFaction`, `rng.ts`)
- [x] **Rule (Law 2.5)** — combined warriors + buildings majority, tie returns no ruler, Eyrie *Lords of the Forest*, Lizard Cult *Pilgrims* (Gardens override *Lords of the Forest*), Underground Duchy *The Burrow*, Riverfolk *Mercenaries*, controlled *Hirelings*, and *Soup Kitchens*
- [x] **Move (Law 4.2)** — origin or destination rule requirement, path adjacency, *Nimble* (Vagabond, Corvid, Knaves), *Swimmers* along rivers (Riverfolk, Lilypad Diaspora), *Boat Builders*, *Corvid Planners*, *Tunnels*, *Foxburrow*, Lake *Ferry*, and *Snare* / *Scorched Earth* restrictions
- [x] **Battle (Law 4.3)** — Step 1 Defender Ambush & Attacker Foil Ambush, Step 2 Before-Roll effects (*Bitter*, *Arbiter Protector*), Step 3 0–3 Battle Dice roll with warrior/Sword cap, Woodland Alliance *Guerrilla War* (higher die as defender), Lord of the Hundreds *Looters*, Step 4–5 Extra Hits & *Defenseless* (+1 hit if 0 defending warriors / Swords) & Ignored Hits (*Armorers*, *Sappers*, *Brutal Tactics*, *Stubborn*, *Devout Knights*, *Skirmish*, *Jailor*), Step 6 Deal Hits (warriors before buildings/tokens, +1 VP per enemy building/token removed, *Despot* bonus, *Prized Trophies* +2 VP)
- [x] **Crafting (Law 4.1)** — faction-specific crafting pieces & timing phases, once-per-turn activation, item supply checks, immediate effects (*Favor of the Foxes/Rabbits/Mice*, item crafting), persistent effects (no duplicate names in play area)
- [x] **Victory & Dominance (Law 3.1–3.3)** — immediate 30 VP win, Fox/Rabbit/Mouse Dominance (rule 3 matching clearings at start of Birdsong), Bird Dominance (rule 2 opposite corners), Frog Dominance (rule 2 river enclaves + *Enclave Defense*), discarded Dominance cards available to take in Daylight, and Vagabond Coalitions in 4+ player games
- [x] **Standard Deck (54 cards)** & **Exiles and Partisans Deck (54 cards)** & **Homeland Frog Deck (14 cards)**
- [x] **Advanced Setup (Appendix A / ADSET)** & **Standard Setup (Law 5.1)** with Reach calculator

### 2. All 6 Official Woodland Maps (Law Appendix M, `src/game/maps.ts`)

- [x] **Autumn Map (Base Game)** — 12 fixed-suit clearings, winding river (`5–10–11–7–4`), 4 ruins, 6 enclosed forests
- [x] **Winter Map (Base Game)** — randomized clearing suit markers and the *Raging River* dividing forests
- [x] **Lake Map (Underworld Expansion)** — central Lake linking all 4 coastal clearings (`1, 10, 11, 12`) as rivers, coastal forest adjacency, and **The Ferry** piece (+1 card on move)
- [x] **Mountain Map (Underworld Expansion)** — 6 excavated **Closed Paths** (spend 1 card in Daylight with an adjacent piece to open permanently for +1 VP) and central **Pass / Tower** (+1 VP at end of Evening if ruled)
- [x] **Marsh Map (Homeland Expansion)** — braided river channels, flood markers / unsuited landmark slots
- [x] **Gorge Map (Homeland Expansion)** — canyon river, North Dam separating upper forests, South Bridge with connected under-bridge forest

### 3. Base Game Factions (Law Sections 6–9)

- [x] **Marquise de Cat (Law 6)** — *The Keep* (blocks enemy placement), *Field Hospitals* (spend matching card to rescue removed warriors to Keep), Birdsong wood generation at Sawmills, Daylight crafting with Workshops + 3 actions (+1 per Bird card spent: *Build* via connected ruled wood, *Recruit* once/turn, *March* up to 2 moves, *Battle*, *Overwork*), Evening card draw
- [x] **Eyrie Dynasties (Law 7)** — *Lords of the Forest*, *Disdain for Trade*, all 4 Leaders (*Builder*, *Charismatic*, *Commander*, *Despot*), Loyal Viziers, Birdsong (*Emergency Orders*, *Add 1–2 to Decree* max 1 Bird, *A New Roost*), Daylight (*Craft* with Roosts, *Resolve Decree* Recruit → Move → Battle → Build or fall into *Turmoil*: Humiliate, Purge, Depose, Rest), Evening Roosts scoring
- [x] **Woodland Alliance (Law 8)** — *Guerrilla War*, *Outrage* (moving into or removing Sympathy gives matching card from hand or deck draw to Supporters), *Supporters* stack (5 capacity without Base, unlimited with Base), Base removal penalties, Birdsong (*Revolt*, *Spread Sympathy* with *Martial Law* +1 cost when >=3 enemy warriors present), Daylight (*Craft* with Sympathy, *Mobilize*, *Train* Officer), Evening (*Military Operations* up to Officers: Move, Battle, Recruit, Organize)
- [x] **Vagabond (Law 9 & Appendix V)** — *Lone Wanderer* (not a warrior, cannot rule or be removed, damages 3 items on full clearing removal), *Nimble*, Satchel & Tea/Coins/Bag tracks & Damaged box, Relationships chart (Indifferent → Allied +2 VP per Aid, Move/Battle with Allied warriors; or Hostile on removing a warrior, *Infamy* +1 VP in battle on your turn, +1 Boot to move into Hostile clearing), 15 Quest cards, Ruins exploration, and all **12 official Vagabond Characters**:
  - [x] Base Game: *Thief* (Steal), *Tinker* (Day Labor), *Ranger* (Hideout)
  - [x] Riverfolk Expansion: *Vagrant* (Instigate), *Arbiter* (Protector), *Scoundrel* (Scorched Earth) + **Second Vagabond** rules (Law 9.7)
  - [x] Vagabond Pack: *Adventurer* (Improvise), *Harrier* (Glide), *Ronin* (Swift Strike)
  - [x] Homeland Expansion: *Cheat* (Con), *Gladiator* (Duel), *Jailor* (Coerce)

### 4. The Riverfolk Expansion (Law Sections 10–11)

- [x] **Lizard Cult (Law 10)** — *Pilgrims* (Gardens automatically rule their clearing), *Hatred of Birds* (Birds not wild for rituals), *Revenge* (defending warriors removed in battle become Acolytes), *Fear of the Faithful* (discard random card when Garden removed), *Lost Souls* pile, Birdsong (*Adjust Outcast* & *Hated Outcast*, *Discard Lost Souls*, *Perform Conspiracies*: Crusade, Convert, Sanctify), Daylight (*Reveal cards for Rituals*: Build, Recruit, Score once/suit, Sacrifice Bird), Evening (return revealed cards, craft with Outcast Gardens)
- [x] **Riverfolk Company (Law 11)** — *Public Hand*, *Swimmers*, *Funds* (Payments, Funds, Committed boxes), *Trade Disruption*, *Services* bought by other players at start of Birdsong (*Hand Card*, *Riverboats*, *Mercenaries* with hit splitting), Birdsong (*Protectionism* +2 if Payments empty, *Score Dividends* 1 VP per 2 Funds if Trade Post on map, *Gather Funds*), Daylight (Commit/Spend Funds to Move, Battle, Craft/Export, Draw, Recruit on river, Establish Trade Post with Garrison using ruler's funds), Evening (set service costs 1–4)

### 5. The Underworld Expansion (Law Sections 12–13)

- [x] **Underground Duchy (Law 12)** — *The Burrow* (unsuited clearing always ruled by Duchy, adjacent to all Tunnels), *The Price of Failure* (lose highest-rank swayed Minister, permanently remove its crown, discard random card when Duchy building removed), all **9 Ministers** (*Foremole*, *Captain*, *Marshal*, *Brigadier*, *Banker*, *Mayor*, *Duchess of Mud*, *Baron of Dirt*, *Earl of Stone*), Birdsong Burrow recruitment, Daylight (2 Assembly actions: Build, Recruit, Move, Battle, Dig + Parliament actions + Sway 1 Minister), Evening (discard revealed Birds, return other revealed cards, craft with Citadels/Markets)
- [x] **Corvid Conspiracy (Law 13)** — 8 *Plot Tokens* (2 *Bomb*, 2 *Snare*, 2 *Extortion*, 2 *Raid*), *Nimble*, *Embedded Agents* (+1 hit defending with face-down plot), *Exposure* (enemy guesses face-down plot with matching card), Birdsong (Craft with any plot, *Flip Plots* with Corvid warrior for 1 VP per face-up plot, *Recruit* once/turn), Daylight (3 actions: Move, Plot costing 1 + plots placed this turn warriors, Battle, Trick), Evening (*Exert* or Draw 1 + face-up Extortions)

### 6. The Marauder Expansion (Law Sections 14–15, Appendices A, H, L)

- [x] **Lord of the Hundreds (Law 14)** — *The Warlord*, *Contempt for Trade*, *The Hoard* (Command track: Boots, Bags, Coins; Prowess track: Hammers, Tea, Swords, Crossbows), *Looters*, all **8 Moods** (*Bitter*, *Grandiose*, *Jubilant*, *Lavish*, *Relentless*, *Rowdy*, *Stubborn*, *Wrathful*), Birdsong (*Raze* at Mobs + roll Mob Die to spread Mob, *Recruit* Prowess at Warlord + 1 per Stronghold, *Anoint* Warlord, *Choose Mood*), Daylight (Craft with Strongholds, *Command the Hundreds* up to Command, *Advance the Warlord* up to Prowess), Evening (*Incite* Mobs, *Oppress* scoring 1–4 VP for 1–6+ ruled clearings with no enemy pieces, Draw + *Rowdy*)
- [x] **Keepers in Iron (Law 15)** — 12 *Relics* (Figures, Tablets, Jewelry with values 1, 2, 3, 3 in forests), 3 double-sided *Waystations*, *Devout Knights* (ignore first hit in battle with Relic + Keeper warrior; move 1 Relic per moving warrior), *Prized Trophies*, *Retinue* (3 columns starting with 3 Faithful Retainers), Birdsong (*Encamp*, *Decamp*, *Recruit*), Daylight (Craft with Waystations, *Act with Retinue*: Move, Battle then Delve checking forest rule count, Move or Recover scoring relic value + 2 VP per full column), Evening (*Live Off the Land*, *Gather Retinue*)
- [x] **Hirelings (Appendix H)** — 4 / 8 / 12 VP score track thresholds, Control Die rolls (gold pips for leader, total pips for others), Promoted & Demoted sides, end-of-turn control marker decay and handoff
- [x] **Landmarks (Appendix L)** — *The Tower*, *The Ferry*, *Lost City*, *Black Market*, *Legendary Forge*, *Elder Treetop*, *Foxburrow*, *Rabbittown*, *Mousehold*

### 7. The Homeland Expansion (Law Sections 16–18, Appendix K)

- [x] **Lilypad Diaspora (Law 16)** — 12 double-sided *Enclaves* (Peaceful adds Frog suit; Militant replaces clearing suit with Frog suit), 14 Frog cards & **The Pond** face-up discard pile, *Swimmers*, *Fears Come to Pass*, *Negotiations*, Birdsong (Craft with Enclaves, *Rally* or *Reconcile*), Daylight (up to 3 *Settle* or *Provoke* actions), Evening (*Retaliate* battles at Militant enclaves, *Integrate* scoring 1 VP per matching Peaceful enclave, Draw 1–4 cards)
- [x] **Twilight Council (Law 17)** — 6 *Assemblies* (Closed / Governing), 4 *Loyalists* on player board, *Governors* (enemies at Governing assemblies cannot craft or place/remove/take/flip pieces outside battle), *Entreating*, *Peacekeepers* (Council warriors defend alongside non-Vagabond enemies at assemblies), Birdsong (Reveal cards to Move, Recruit, Battle, or Assemble), Daylight (*Sleep*: flip enemy-ruled assemblies to Closed), Evening (*Convene Woodfolk* to Banish, Agitate, or Empower; *Inspire*; *Adjourn*; *Oversee* scoring 1–4 VP)
- [x] **Knaves of the Deepwood (Law 18 & Appendix K)** — Exclusive with Vagabond, 3 Captains chosen from all **12 Knave Captains** (*Thief*, *Tinker*, *Ranger*, *Vagrant*, *Arbiter*, *Scoundrel*, *Adventurer*, *Harrier*, *Ronin*, *Cheat*, *Gladiator*, *Jailor*), 10 *Skunks*, 8 *Acclaim* tokens, 6-item *Stash*, *Deepwood Runners*, *Follow Me*, *Have at Thee* (capture hit warrior as Prisoner into adjacent empty forest + place Acclaim), *Run Away*, Birdsong (*Ready* Acting Captain), Daylight (Captain Acts: Move, Battle, Filch, Item Actions: *Dash*, *Assault*, *Skirmish*, *Nab*, *Revel*, *Gift*, *Serve*; then *Retire*), Evening (*Mock the Powerful*: 1 VP per 2 Prisoners + 1 VP per 2 Acclaim; *Protect the Weak*; *Take It Easy*)

### 8. Clockwork Expansion 1 & 2 (Law of Rootbotics, `src/game/bots.ts`)

- [x] *Poor Manual Dexterity* & *Hates Surprises* bot rules, clearing priority marker targeting (`1–12`)
- [x] **Mechanical Marquise 2.0**, **Electric Eyrie**, **Automated Alliance**, **Vagabot**, **Logical Lizards**, **Riverfolk Robots**, **Drillbit Duchy**, and **Cogwheel Corvids**
- [x] Heuristic AI player (`src/game/ai.ts`) supporting all 13 factions (+ Second Vagabond) and in-game Auto-Step AI helper

### 9. Multiplayer, UI & Polish (`src/net/`, `src/store/`, `src/ui/`)

- [x] Firebase Realtime Database multiplayer prefixed under `/root` (`src/net/firebaseRoom.ts`, `database.rules.json`, `scripts/merge-db-rules.mjs`)
- [x] Interactive SVG Woodland Map (`src/ui/WoodlandBoard.tsx`), Faction Boards (`src/ui/FactionBoardsPanel.tsx`), Action & Prompt Bar (`src/ui/ActionPanel.tsx`), searchable Law of Root Rulebook (`src/ui/RulesModal.tsx`), and VP Progression Chart (`src/ui/MatchCharts.tsx`)
- [x] GitHub Actions workflow (`.github/workflows/deploy.yml`) for automatic deployment to GitHub Pages

### 10. Future Enhancements (TODO)

- [ ] Fine-grained interactive multi-step sub-selectors for complex compound actions (e.g., choosing exact wood token clearings when multiple ruled chains exist, or choosing exact piece removal order when multiple building types exist in the same clearing)
- [ ] Full Clockwork Trait Cards & Difficulty Modifiers selector per bot in the setup screen
- [ ] Squires & Disciples deck (C.9) card definitions (once card list is added to `docs/`)
- [ ] Post-game step-by-step action log scrubber & replay viewer
