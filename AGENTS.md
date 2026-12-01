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
  - `combat.ts` — Battle resolution (Ambush, Foil Ambush, Dice Roll, Extra/Ignored Hits, Defenseless, Deal Hits)
  - `bots.ts` — Clockwork Expansion automated bots (Law of Rootbotics)
  - `engine.ts` — `createGame`, `applyAction`, `canCraftCard`, `waitingForFaction`
  - `ai.ts` — Deterministic heuristic AI (`chooseAction`) for all 13 factions
- `src/net/` — Firebase Realtime Database room transport (`DB_ROOT = 'root'`) + in-memory `fakeTransport.ts` for tests
- `src/store/` — Zustand `gameStore`, `networkStore`, and `actionSync`
- `src/ui/` — React UI + custom inline SVG artwork (`svgArt.tsx`, `WoodlandBoard.tsx`, `ActionPanel.tsx`, `FactionBoardsPanel.tsx`, `RulesModal.tsx`, `MatchCharts.tsx`, `MenuScreen.tsx`, `LobbyScreen.tsx`, `GameScreen.tsx`)
