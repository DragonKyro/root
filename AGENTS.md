# AGENTS.md

Context for agents working in this repository.

## Project Overview

Web implementation of **Root** and its expansions (Base Game, The Riverfolk Expansion, The Underworld Expansion, The Marauder Expansion, The Homeland Expansion, and The Clockwork Expansion 1 & 2), hosted on GitHub Pages (`https://dragonkyro.github.io/root/`) with Firebase Realtime Database multiplayer prefixed under `/root` on the shared `github-games-e7c7d` project.

Canonical rules live in `docs/`:
- `docs/Root Law.pdf` (The Law of Root, October 13, 2025 edition)
- `docs/Root Base.pdf`
- `docs/Root Riverfolk.pdf`
- `docs/Root Underworld.pdf`
- `docs/Root Marauder.pdf`
- `docs/Root Homeland.pdf`
- `docs/Root Clockwork.pdf` (The Law of Rootbotics)

## Commands

```bash
npm install          # Use DRW Artifactory mirror if registry.npmjs.org is unreachable, then sanitize package-lock.json
npm run dev          # http://localhost:5173/root/
npm run typecheck    # tsc --noEmit
npm run test:run     # vitest run
npm run build        # tsc && vite build
npm run deploy:rules # merge + deploy database.rules.json into shared Firebase RTDB
```

## Architecture

- `src/game/` — Pure TypeScript deterministic game engine (no React/DOM/network imports):
  - `rng.ts` — Seeded mulberry32 PRNG + battle/mob/control dice
  - `types.ts` — Core types, faction states, prompts, and action union
  - `maps.ts` — All 6 maps (`autumn`, `winter`, `lake`, `mountain`, `marsh`, `gorge`)
  - `cards.ts` — Faction metadata, Standard (54), Exiles & Partisans (54), and Frog (14) decks, Quests, Leaders, Characters, Captains, Ministers, Moods, Landmarks, Hirelings
  - `rules.ts` — Rule calculation, suit matching, adjacency, movement/placement legality, connected wood, card draw/discard, VP & Dominance checks
  - `combat.ts` — Battle as a resumable step machine (Law 4.3): ambush/foil, before/after-roll effects, dice, extra/ignored hits, defenseless, hit allocation chosen by the side taking hits. Human decisions pause the battle with a `battleChoice` prompt; `startBattle(..., { continuation })` + `FactionModule.afterBattle` resume compound actions
  - `engine.ts` — generic engine: `createGame`, `startTurnPhase`/`handleEndPhase`, `applyAction` (generic actions only), crafting (`craftCardFromHand`, `canCraftCard`), dominance, prompts, `moveWarriors` (every warrior move: Ferry, Outrage, hireling tolls), phase-window policy (`advancePhaseUnlessOptional`, `hasOptionalWindowActions`), `waitingForFaction`
  - `factions/<id>.ts` — one `FactionModule` per faction (`vagabond.ts` serves both Vagabonds): its actions plus hooks (`setup`, `birdsong`/`daylight`/`evening`, `endBirdsong`/`endDaylight`/`endEvening`, `payForMove`/`payForBattle` — a faction without these cannot use the generic move/battle —, `answerPrompt`, `afterBattle`). Actions are routed by action-type prefix (`factions/index.ts`), so e.g. `corvidExposure` reaches the Corvid module even when an enemy sends it
  - `cardEffects.ts` — crafted persistent / immediate card effects and their timing windows
  - `setup.ts`, `factionSetups.ts` — setup sequence (standard and Advanced Setup draft) with a prompt for every player choice (`interactiveSetup`; otherwise defaults are applied)
  - `landmarks.ts`, `hirelings.ts`, `hirelingPieces.ts` — landmarks and hirelings (Appendix H/L)
  - `bots.ts` + `bots/<bot>.ts` — Clockwork bots (Law of Rootbotics) as resumable step queues
  - `ai.ts` + `ai/<id>.ts` — deterministic heuristic AI (`chooseAction`); answers prompts with `prompt.defaultChoice`
  - `selfplay.ts` — all-AI self-play harness with invariant checks (no exceptions/stalls, warrior conservation); used by `selfplay.test.ts` and `tests/*.test.ts`
- `src/net/` — Firebase Realtime Database room transport (`DB_ROOT = 'root'`) + in-memory `fakeTransport.ts` for tests
- `src/store/` — Zustand `gameStore`, `networkStore`, and `actionSync`
- `src/ui/` — React UI: `GameScreen.tsx`, `WoodlandBoard.tsx` (layered board: static terrain, water shimmer, interactive pieces, transient FX, ambient particles), `ActionPanel.tsx` (prompts, hand, shared Move/Battle bar) rendering `actions/<Faction>Actions.tsx` and `actions/CrossFactionActions.tsx` (Exposure, Entreat, Negotiate, Riverfolk services, hirelings, landmarks), `CoreCardsPanel.tsx`, `FactionBoardsPanel.tsx`, `MenuScreen.tsx`, `LobbyScreen.tsx`, `RulesModal.tsx`, `MatchCharts.tsx`
  - `art/` — procedural SVG art (`ArtDefs.tsx` shared gradients mounted once in `App`, `pieces.tsx` faction crests/warriors/buildings/tokens/items, `MapTerrain.tsx`, `BoardFx.tsx`, `MenuHeroArt.tsx`, `fxPrefs.ts` FX toggle); `src/theme.css` holds the theme and all animations (transform/opacity only; disabled by `.fx-off` and `prefers-reduced-motion`)
