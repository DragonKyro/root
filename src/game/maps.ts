import type { BaseSuit, ClearingState, ForestState, LandmarkId, MapId } from './types';

export interface MapClearingSpec {
  id: number; // 1..12 matching Priority Markers (Marsh flood spaces: 13..15)
  name: string;
  x: number; // 0..1000 SVG space
  y: number; // 0..800 SVG space
  priority: number;
  printedSuit: BaseSuit | null;
  suggestedSuit: BaseSuit;
  slots: number;
  hasRuinSlot: boolean;
  isCorner: boolean;
  oppositeCornerId?: number;
  /** G.15 Map Edge: on the single closed loop of clearings and paths bounding the map. */
  isEdge: boolean;
  isRiver: boolean;
  isCoastal: boolean;
  /** Marsh (M.5.1): number printed in this clearing's "R" slot (0 = an "R" slot with no number). */
  ruinNumber?: number;
  /** Marsh (M.5.1): unsuited flooding clearing space (flood marker with 1-4 players, landmark with 5+). */
  floodSpace?: boolean;
}

export interface MapForestSpec {
  id: string;
  name: string;
  x: number;
  y: number;
  /** Clearings touching the forest without crossing a printed path (2.4.1). May list Marsh flood spaces. */
  adjacentClearings: number[];
  /** Forests separated by only one printed path (2.4.1), or neighbouring coastal forests on the Lake (M.3.4). */
  adjacentForests: string[];
}

/** Marsh flooding clearing space (M.5.1-M.5.2). */
export interface FloodSpaceSpec {
  id: number;
  color: 'lightGreen' | 'darkGreen' | 'brown';
  /**
   * Pairs of clearings linked through the flood marker's non-flooded paths (M.5.2: "Clearings
   * linked by any number of non-flooded paths in these clearings are adjacent"). Every other
   * path touching the space becomes a flooded path: it links nothing but still divides forests.
   */
  links: [number, number][];
  /** Suited landmark placed in this space with 5+ players (M.5.1.II). */
  landmark: LandmarkId;
}

export interface MapSpec {
  id: MapId;
  name: string;
  expansion: string;
  description: string;
  randomSuits: boolean;
  clearings: MapClearingSpec[];
  /** Printed paths (closed paths on the Mountain included). */
  paths: [number, number][];
  closedPaths: [number, number][];
  /** Clearing pairs linked by a river (or the Lake, M.3.2). */
  riverLinks: [number, number][];
  forests: MapForestSpec[];
  ferryStartClearingId?: number;
  passTowerClearingId?: number;
  floodSpaces?: FloodSpaceSpec[];
}

// Graphs verified against the map schematics printed in the Law of Rootbotics priority charts
// (Fall, Winter, Lake, Mountain) and the Underworld / Homeland learning guides (Lake, Mountain,
// Marsh, Gorge). Forests are the faces enclosed by printed paths and clearings (2.4); rivers do
// not divide forests (2.3) except on Winter (M.2.1); the Lake divides forests (M.3.2).
export const MAP_SPECS: Record<MapId, MapSpec> = {
  autumn: {
    id: 'autumn',
    name: 'Autumn Map',
    expansion: 'Base Game',
    description: 'The classic Woodland map with 12 fixed-suit clearings and a winding river.',
    randomSuits: false,
    clearings: [
      { id: 1, name: 'North-West Peak', x: 145, y: 120, priority: 1, printedSuit: 'fox', suggestedSuit: 'fox', slots: 1, hasRuinSlot: false, isCorner: true, oppositeCornerId: 3, isEdge: true, isRiver: false, isCoastal: false },
      { id: 2, name: 'North-East Ridge', x: 855, y: 175, priority: 2, printedSuit: 'mouse', suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 4, isEdge: true, isRiver: false, isCoastal: false },
      { id: 3, name: 'South-East Glade', x: 840, y: 675, priority: 3, printedSuit: 'rabbit', suggestedSuit: 'rabbit', slots: 1, hasRuinSlot: false, isCorner: true, oppositeCornerId: 1, isEdge: true, isRiver: false, isCoastal: false },
      { id: 4, name: 'South-West Bend', x: 145, y: 645, priority: 4, printedSuit: 'rabbit', suggestedSuit: 'rabbit', slots: 1, hasRuinSlot: false, isCorner: true, oppositeCornerId: 2, isEdge: true, isRiver: true, isCoastal: false },
      { id: 5, name: 'Northern Ford', x: 565, y: 115, priority: 5, printedSuit: 'rabbit', suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: true, isCoastal: false },
      { id: 6, name: 'Eastern Ruins', x: 810, y: 420, priority: 6, printedSuit: 'fox', suggestedSuit: 'fox', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 7, name: 'River Crossing', x: 605, y: 635, priority: 7, printedSuit: 'mouse', suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: true, isCoastal: false },
      { id: 8, name: 'Southern Hollow', x: 390, y: 690, priority: 8, printedSuit: 'fox', suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 9, name: 'Western Meadow', x: 145, y: 375, priority: 9, printedSuit: 'mouse', suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 10, name: 'Old Mill Ruins', x: 425, y: 245, priority: 10, printedSuit: 'rabbit', suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: true, isCoastal: false },
      { id: 11, name: 'Central Market Ruins', x: 615, y: 415, priority: 11, printedSuit: 'mouse', suggestedSuit: 'mouse', slots: 3, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: true, isCoastal: false },
      { id: 12, name: 'Crossroads Ruins', x: 345, y: 470, priority: 12, printedSuit: 'fox', suggestedSuit: 'fox', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: false, isCoastal: false },
    ],
    // 18 paths (there is no 12-8 or 11-7 path on the Fall map).
    paths: [
      [1, 5], [1, 10], [1, 9],
      [5, 2],
      [2, 10], [2, 6],
      [9, 12], [9, 4],
      [10, 12],
      [12, 11], [12, 4], [12, 7],
      [11, 6], [11, 3],
      [6, 3],
      [4, 8],
      [8, 7],
      [7, 3],
    ],
    closedPaths: [],
    riverLinks: [
      [5, 10], [10, 11], [11, 7], [7, 4],
    ],
    forests: [
      { id: 'F1', name: 'North Woods', x: 500, y: 180, adjacentClearings: [1, 5, 2, 10], adjacentForests: ['F2', 'F4'] },
      { id: 'F2', name: 'West Pine', x: 265, y: 300, adjacentClearings: [1, 10, 12, 9], adjacentForests: ['F1', 'F3', 'F4'] },
      { id: 'F3', name: 'Western Thicket', x: 215, y: 500, adjacentClearings: [9, 12, 4], adjacentForests: ['F2', 'F7'] },
      { id: 'F4', name: 'Heartwood', x: 660, y: 300, adjacentClearings: [10, 2, 6, 11, 12], adjacentForests: ['F1', 'F2', 'F5', 'F6'] },
      { id: 'F5', name: 'Southern Copse', x: 590, y: 525, adjacentClearings: [12, 11, 3, 7], adjacentForests: ['F4', 'F6', 'F7'] },
      { id: 'F6', name: 'Eastern Grove', x: 755, y: 505, adjacentClearings: [11, 6, 3], adjacentForests: ['F4', 'F5'] },
      { id: 'F7', name: 'Southwest Hollow', x: 370, y: 585, adjacentClearings: [12, 7, 8, 4], adjacentForests: ['F3', 'F5'] },
    ],
  },

  winter: {
    id: 'winter',
    name: 'Winter Map',
    expansion: 'Base Game',
    description: 'Random clearing suits and the Raging River, which divides forests like a path.',
    randomSuits: true,
    clearings: [
      { id: 1, name: 'Frozen Crag', x: 145, y: 125, priority: 1, printedSuit: null, suggestedSuit: 'fox', slots: 1, hasRuinSlot: false, isCorner: true, oppositeCornerId: 3, isEdge: true, isRiver: false, isCoastal: false },
      { id: 2, name: 'Icefall Point', x: 855, y: 135, priority: 2, printedSuit: null, suggestedSuit: 'mouse', slots: 1, hasRuinSlot: false, isCorner: true, oppositeCornerId: 4, isEdge: true, isRiver: false, isCoastal: false },
      { id: 3, name: 'Snowdrift Corner', x: 850, y: 665, priority: 3, printedSuit: null, suggestedSuit: 'rabbit', slots: 1, hasRuinSlot: false, isCorner: true, oppositeCornerId: 1, isEdge: true, isRiver: false, isCoastal: false },
      { id: 4, name: 'Frostbite Dell', x: 145, y: 655, priority: 4, printedSuit: null, suggestedSuit: 'rabbit', slots: 1, hasRuinSlot: false, isCorner: true, oppositeCornerId: 2, isEdge: true, isRiver: false, isCoastal: false },
      { id: 5, name: 'North Watch', x: 390, y: 130, priority: 5, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 6, name: 'Timberline', x: 635, y: 155, priority: 6, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 7, name: 'East Rapids', x: 865, y: 425, priority: 7, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: true, isCoastal: false },
      { id: 8, name: 'South-East Ruin', x: 625, y: 625, priority: 8, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 9, name: 'South-West Ruin', x: 400, y: 675, priority: 9, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 10, name: 'West Bank', x: 145, y: 375, priority: 10, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: true, isCoastal: false },
      { id: 11, name: 'West River Ruin', x: 405, y: 395, priority: 11, printedSuit: null, suggestedSuit: 'rabbit', slots: 3, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: true, isCoastal: false },
      { id: 12, name: 'East River Ruin', x: 655, y: 395, priority: 12, printedSuit: null, suggestedSuit: 'mouse', slots: 3, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: true, isCoastal: false },
    ],
    paths: [
      [1, 5], [5, 6], [6, 2],
      [1, 10], [1, 11],
      [2, 12], [2, 7],
      [10, 4],
      [11, 4], [11, 9],
      [12, 8], [12, 3],
      [7, 3],
      [4, 9], [9, 8], [8, 3],
    ],
    closedPaths: [],
    riverLinks: [
      [10, 11], [11, 12], [12, 7],
    ],
    // M.2.1: the Raging River (10-11-12-7) divides forests, splitting three faces in two.
    forests: [
      { id: 'F1', name: 'North-West Drift', x: 240, y: 290, adjacentClearings: [1, 10, 11], adjacentForests: ['F2', 'F4'] },
      { id: 'F2', name: 'West Riverbank', x: 235, y: 480, adjacentClearings: [10, 4, 11], adjacentForests: ['F1', 'F3'] },
      { id: 'F3', name: 'South-West Drift', x: 310, y: 580, adjacentClearings: [4, 11, 9], adjacentForests: ['F2', 'F5'] },
      { id: 'F4', name: 'Northern Basin', x: 515, y: 255, adjacentClearings: [1, 5, 6, 2, 12, 11], adjacentForests: ['F1', 'F5', 'F6'] },
      { id: 'F5', name: 'Southern Basin', x: 520, y: 530, adjacentClearings: [11, 12, 8, 9], adjacentForests: ['F3', 'F4', 'F8'] },
      { id: 'F6', name: 'North-East Drift', x: 780, y: 290, adjacentClearings: [2, 7, 12], adjacentForests: ['F4', 'F7'] },
      { id: 'F7', name: 'East Riverbank', x: 780, y: 490, adjacentClearings: [12, 7, 3], adjacentForests: ['F6', 'F8'] },
      { id: 'F8', name: 'South-East Drift', x: 720, y: 575, adjacentClearings: [12, 8, 3], adjacentForests: ['F5', 'F7'] },
    ],
  },

  lake: {
    id: 'lake',
    name: 'Lake Map',
    expansion: 'The Underworld Expansion',
    description: 'Features a central Lake linking all 4 coastal clearings as rivers, plus the Ferry piece.',
    randomSuits: true,
    ferryStartClearingId: 1,
    clearings: [
      { id: 2, name: 'North-West Bluff', x: 145, y: 135, priority: 2, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 1, isEdge: true, isRiver: false, isCoastal: false },
      { id: 7, name: 'North Crest', x: 465, y: 120, priority: 7, printedSuit: null, suggestedSuit: 'mouse', slots: 1, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 6, name: 'North-East Glen', x: 675, y: 185, priority: 6, printedSuit: null, suggestedSuit: 'fox', slots: 1, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 4, name: 'East-North Corner', x: 860, y: 165, priority: 4, printedSuit: null, suggestedSuit: 'rabbit', slots: 1, hasRuinSlot: false, isCorner: true, oppositeCornerId: 3, isEdge: true, isRiver: false, isCoastal: false },
      { id: 8, name: 'Western Trail', x: 145, y: 390, priority: 8, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 10, name: 'North-West Shore', x: 350, y: 300, priority: 10, printedSuit: null, suggestedSuit: 'mouse', slots: 3, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: true, isCoastal: true },
      { id: 11, name: 'North-East Shore', x: 645, y: 375, priority: 11, printedSuit: null, suggestedSuit: 'rabbit', slots: 3, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: true, isCoastal: true },
      { id: 5, name: 'Eastern Outpost', x: 855, y: 450, priority: 5, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 3, name: 'South-West Corner', x: 150, y: 650, priority: 3, printedSuit: null, suggestedSuit: 'mouse', slots: 1, hasRuinSlot: false, isCorner: true, oppositeCornerId: 4, isEdge: true, isRiver: false, isCoastal: false },
      { id: 12, name: 'South-West Shore', x: 360, y: 525, priority: 12, printedSuit: null, suggestedSuit: 'rabbit', slots: 3, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: true, isCoastal: true },
      { id: 9, name: 'Southern Marsh', x: 460, y: 685, priority: 9, printedSuit: null, suggestedSuit: 'fox', slots: 1, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 1, name: 'Ferry Harbor', x: 840, y: 650, priority: 1, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: true, isCorner: true, oppositeCornerId: 2, isEdge: true, isRiver: true, isCoastal: true },
    ],
    paths: [
      [2, 7], [2, 10], [2, 8],
      [7, 6], [7, 10], [7, 11],
      [6, 4], [6, 11],
      [4, 5],
      [8, 10], [8, 3],
      [11, 5],
      [5, 1],
      [3, 12], [3, 9],
      [12, 9],
      [9, 1],
    ],
    closedPaths: [],
    // M.3.2 The Lake is treated as rivers linking each coastal clearing to each other coastal clearing
    riverLinks: [
      [10, 11], [10, 12], [10, 1],
      [11, 12], [11, 1],
      [12, 1],
    ],
    // 9 forests. The lake divides forests; the 4 coastal forests (F5 10-11, F9 11-1, F8 1-12,
    // F6 12-10) are each adjacent to their two neighbouring coastal forests (M.3.4).
    forests: [
      { id: 'F1', name: 'North-West Woods', x: 310, y: 195, adjacentClearings: [2, 7, 10], adjacentForests: ['F2', 'F5'] },
      { id: 'F2', name: 'Western Hollow', x: 215, y: 275, adjacentClearings: [2, 10, 8], adjacentForests: ['F1', 'F6'] },
      { id: 'F3', name: 'North Ridge Woods', x: 600, y: 230, adjacentClearings: [7, 6, 11], adjacentForests: ['F4', 'F5'] },
      { id: 'F4', name: 'East Woods', x: 765, y: 300, adjacentClearings: [6, 4, 5, 11], adjacentForests: ['F3', 'F9'] },
      { id: 'F5', name: 'Northern Lakeshore', x: 485, y: 270, adjacentClearings: [7, 10, 11], adjacentForests: ['F1', 'F3', 'F6', 'F9'] },
      { id: 'F6', name: 'Western Lakeshore', x: 240, y: 470, adjacentClearings: [8, 10, 12, 3], adjacentForests: ['F2', 'F7', 'F5', 'F8'] },
      { id: 'F7', name: 'South-West Woods', x: 315, y: 620, adjacentClearings: [3, 12, 9], adjacentForests: ['F6', 'F8'] },
      { id: 'F8', name: 'Southern Lakeshore', x: 560, y: 645, adjacentClearings: [12, 1, 9], adjacentForests: ['F7', 'F6', 'F9'] },
      { id: 'F9', name: 'Eastern Lakeshore', x: 790, y: 525, adjacentClearings: [11, 5, 1], adjacentForests: ['F4', 'F5', 'F8'] },
    ],
  },

  mountain: {
    id: 'mountain',
    name: 'Mountain Map',
    expansion: 'The Underworld Expansion',
    description: 'Features 6 Closed Paths that can be excavated for 1 VP, and the central Pass with the Tower (+1 VP in Evening).',
    randomSuits: true,
    passTowerClearingId: 10,
    clearings: [
      { id: 1, name: 'North-West Crag', x: 145, y: 135, priority: 1, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 3, isEdge: true, isRiver: false, isCoastal: false },
      { id: 5, name: 'Northern Summit', x: 560, y: 130, priority: 5, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 2, name: 'North-East Peak', x: 850, y: 155, priority: 2, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 4, isEdge: true, isRiver: true, isCoastal: false },
      { id: 9, name: 'West Ridge Ruin', x: 335, y: 265, priority: 9, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 10, name: 'The Pass (Tower)', x: 505, y: 320, priority: 10, printedSuit: null, suggestedSuit: 'fox', slots: 3, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: true, isCoastal: false },
      { id: 8, name: 'Western Ledge', x: 145, y: 420, priority: 8, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 12, name: 'South-West Gorge Ruin', x: 410, y: 505, priority: 12, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 11, name: 'South-East Gorge Ruin', x: 660, y: 490, priority: 11, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: false, isCoastal: false },
      { id: 6, name: 'Eastern Cliff', x: 860, y: 405, priority: 6, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 4, name: 'South-West Base', x: 155, y: 655, priority: 4, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 2, isEdge: true, isRiver: true, isCoastal: false },
      { id: 7, name: 'Southern Foothills', x: 575, y: 685, priority: 7, printedSuit: null, suggestedSuit: 'rabbit', slots: 1, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 3, name: 'South-East Base', x: 845, y: 645, priority: 3, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 1, isEdge: true, isRiver: false, isCoastal: false },
    ],
    paths: [
      [1, 9], [1, 8],
      [9, 10], [9, 12],
      [8, 4],
      [4, 12],
      [12, 10], [12, 7],
      [5, 10], [5, 11],
      [10, 11],
      [2, 11], [2, 6],
      [6, 3],
      [11, 3],
      // The 6 excavated paths (also listed in closedPaths at game start)
      [5, 9], [5, 2], [8, 9], [12, 11], [11, 6], [7, 3],
    ],
    closedPaths: [
      [5, 9], [5, 2], [8, 9], [12, 11], [11, 6], [7, 3],
    ],
    // The river runs from the north-east corner through the Pass to the south-west corner.
    riverLinks: [
      [2, 10], [10, 4],
    ],
    // 10 forests (M.4.5: every enclosed area is a forest, trees or not). Closed paths divide forests.
    forests: [
      { id: 'F1', name: 'North-West Slope', x: 210, y: 275, adjacentClearings: [1, 9, 8], adjacentForests: ['F8'] },
      { id: 'F2', name: 'Summit Woods', x: 465, y: 240, adjacentClearings: [9, 5, 10], adjacentForests: ['F3', 'F6'] },
      { id: 'F3', name: 'Bare Scree', x: 562, y: 245, adjacentClearings: [5, 10, 11], adjacentForests: ['F2', 'F4', 'F7'] },
      { id: 'F4', name: 'High Rocks', x: 700, y: 240, adjacentClearings: [5, 2, 11], adjacentForests: ['F3', 'F5'] },
      { id: 'F5', name: 'Eastern Scree', x: 795, y: 335, adjacentClearings: [2, 6, 11], adjacentForests: ['F4', 'F9'] },
      { id: 'F6', name: 'Pass Woods', x: 415, y: 370, adjacentClearings: [9, 10, 12], adjacentForests: ['F2', 'F7', 'F8'] },
      { id: 'F7', name: 'Gorge Woods', x: 525, y: 440, adjacentClearings: [10, 11, 12], adjacentForests: ['F3', 'F6', 'F10'] },
      { id: 'F8', name: 'West Valley', x: 255, y: 465, adjacentClearings: [8, 9, 12, 4], adjacentForests: ['F1', 'F6'] },
      { id: 'F9', name: 'Eastern Cliffs', x: 790, y: 515, adjacentClearings: [11, 6, 3], adjacentForests: ['F5', 'F10'] },
      { id: 'F10', name: 'Southern Pass Forest', x: 615, y: 590, adjacentClearings: [12, 11, 3, 7], adjacentForests: ['F7', 'F9'] },
    ],
  },

  marsh: {
    id: 'marsh',
    name: 'Marsh Map',
    expansion: 'The Homeland Expansion',
    description: 'Wetland channels with 12 suited clearings and 3 flooding spaces: flood markers with 1-4 players, Mousehold / Foxburrow / Rabbittown with 5+.',
    randomSuits: true,
    // 15 clearing spaces: 12 suited (suit markers) + 3 unsuited flooding spaces (13-15).
    // No official priority chart exists for the Marsh; priorities follow the other maps (corners 1-4).
    clearings: [
      { id: 1, name: 'North-West Fen', x: 150, y: 115, priority: 1, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 3, isEdge: true, isRiver: false, isCoastal: false },
      { id: 5, name: 'North Bog', x: 410, y: 110, priority: 5, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 13, name: 'Drowned Hamlet', x: 630, y: 128, priority: 13, printedSuit: null, suggestedSuit: 'mouse', slots: 1, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: true, isCoastal: false, floodSpace: true },
      { id: 2, name: 'North-East Reedbed', x: 868, y: 174, priority: 2, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 4, isEdge: true, isRiver: false, isCoastal: false },
      { id: 14, name: 'Sunken Warren', x: 300, y: 270, priority: 14, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: true, ruinNumber: 1, isCorner: false, isEdge: false, isRiver: false, isCoastal: false, floodSpace: true },
      { id: 10, name: 'Upper Marsh Island', x: 534, y: 298, priority: 10, printedSuit: null, suggestedSuit: 'fox', slots: 3, hasRuinSlot: true, ruinNumber: 0, isCorner: false, isEdge: false, isRiver: true, isCoastal: false },
      { id: 6, name: 'East Marshland', x: 777, y: 345, priority: 6, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: true, ruinNumber: 3, isCorner: false, isEdge: false, isRiver: false, isCoastal: false },
      { id: 9, name: 'West Bayou', x: 135, y: 444, priority: 9, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 11, name: 'Central Delta', x: 394, y: 426, priority: 11, printedSuit: null, suggestedSuit: 'mouse', slots: 3, hasRuinSlot: true, ruinNumber: 0, isCorner: false, isEdge: false, isRiver: true, isCoastal: false },
      { id: 15, name: 'Flooded Den', x: 633, y: 522, priority: 15, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: true, ruinNumber: 2, isCorner: false, isEdge: false, isRiver: false, isCoastal: false, floodSpace: true },
      { id: 7, name: 'East-South Fen', x: 870, y: 526, priority: 7, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 12, name: 'Lower Marsh Island', x: 352, y: 615, priority: 12, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: true, ruinNumber: 4, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 4, name: 'South-West Mire', x: 140, y: 679, priority: 4, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 2, isEdge: true, isRiver: true, isCoastal: false },
      { id: 8, name: 'South Estuary', x: 500, y: 697, priority: 8, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: true, isCoastal: false },
      { id: 3, name: 'South-East Bog', x: 800, y: 690, priority: 3, printedSuit: null, suggestedSuit: 'fox', slots: 1, hasRuinSlot: false, isCorner: true, oppositeCornerId: 1, isEdge: true, isRiver: false, isCoastal: false },
    ],
    paths: [
      [1, 5], [5, 13], [13, 2],
      [1, 14], [1, 9],
      [5, 10],
      [14, 10], [14, 11],
      [2, 6], [2, 7],
      [10, 6],
      [9, 11],
      [11, 15], [6, 15],
      [9, 4],
      [11, 12],
      [12, 4], [12, 8],
      [15, 3], [7, 3],
      [8, 3],
    ],
    closedPaths: [],
    riverLinks: [
      [13, 10], [10, 11], [11, 4], [11, 8],
    ],
    floodSpaces: [
      // Dark green marker: one west-east path (5 - 2).
      { id: 13, color: 'darkGreen', links: [[5, 2]], landmark: 'mousehold' },
      // Brown marker: one north-west / south-east path (1 - 11); the path to 10 is flooded.
      { id: 14, color: 'brown', links: [[1, 11]], landmark: 'rabbittown' },
      // Light green marker: three linked paths (11 - 6 - 3).
      { id: 15, color: 'lightGreen', links: [[11, 6], [11, 3], [6, 3]], landmark: 'foxburrow' },
    ],
    forests: [
      { id: 'F1', name: 'North-West Reeds', x: 345, y: 195, adjacentClearings: [1, 5, 10, 14], adjacentForests: ['F2', 'F3', 'F4'] },
      { id: 'F2', name: 'North-East Cypress', x: 690, y: 240, adjacentClearings: [5, 13, 2, 6, 10], adjacentForests: ['F1', 'F4', 'F5'] },
      { id: 'F3', name: 'Western Mangrove', x: 225, y: 330, adjacentClearings: [1, 14, 11, 9], adjacentForests: ['F1', 'F4', 'F6'] },
      { id: 'F4', name: 'Central Swamp', x: 545, y: 405, adjacentClearings: [14, 10, 6, 15, 11], adjacentForests: ['F1', 'F2', 'F3', 'F5', 'F7'] },
      { id: 'F5', name: 'Eastern Swamp Woods', x: 805, y: 440, adjacentClearings: [2, 7, 3, 15, 6], adjacentForests: ['F2', 'F4', 'F7'] },
      { id: 'F6', name: 'South-West Bog Woods', x: 245, y: 545, adjacentClearings: [9, 11, 12, 4], adjacentForests: ['F3', 'F7'] },
      { id: 'F7', name: 'Southern Delta Woods', x: 560, y: 610, adjacentClearings: [11, 15, 3, 8, 12], adjacentForests: ['F4', 'F5', 'F6'] },
    ],
  },

  gorge: {
    id: 'gorge',
    name: 'Gorge Map',
    expansion: 'The Homeland Expansion',
    description: 'Split by a central canyon: the dam under the top bridge separates forests (M.6.1) while the bottom bridge does not (M.6.2).',
    randomSuits: true,
    clearings: [
      { id: 1, name: 'North-West Rim', x: 150, y: 125, priority: 1, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 3, isEdge: true, isRiver: false, isCoastal: false },
      { id: 5, name: 'North-East Rim', x: 610, y: 115, priority: 5, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 2, name: 'East-North Bluff', x: 860, y: 150, priority: 2, printedSuit: null, suggestedSuit: 'fox', slots: 1, hasRuinSlot: false, isCorner: true, oppositeCornerId: 4, isEdge: true, isRiver: true, isCoastal: false },
      { id: 10, name: 'North Dam Overlook', x: 490, y: 235, priority: 10, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: true, isCoastal: false },
      { id: 9, name: 'West Canyon Ledge', x: 180, y: 325, priority: 9, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: true, isRiver: true, isCoastal: false },
      { id: 6, name: 'East Canyon Ledge', x: 780, y: 315, priority: 6, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 8, name: 'West Bridgehead', x: 160, y: 505, priority: 8, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 11, name: 'Central Bridge Ruin', x: 515, y: 520, priority: 11, printedSuit: null, suggestedSuit: 'rabbit', slots: 3, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: false, isCoastal: false },
      { id: 7, name: 'East Ridge', x: 865, y: 495, priority: 7, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 4, name: 'South-West Rim', x: 180, y: 690, priority: 4, printedSuit: null, suggestedSuit: 'mouse', slots: 1, hasRuinSlot: false, isCorner: true, oppositeCornerId: 2, isEdge: true, isRiver: false, isCoastal: false },
      { id: 12, name: 'South Gorge Mouth', x: 450, y: 680, priority: 12, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: true, isCoastal: false },
      { id: 3, name: 'South-East Rim', x: 725, y: 700, priority: 3, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 1, isEdge: true, isRiver: false, isCoastal: false },
    ],
    paths: [
      [1, 5], [1, 10], [1, 9],
      [5, 10], [5, 6], [5, 2],
      [2, 6],
      [9, 6], // Top bridge across the gorge (passes over the 10-11 path at the dam)
      [9, 8],
      [10, 11],
      [6, 7],
      [8, 4], [8, 12],
      [11, 12], [11, 3],
      [7, 3],
      [4, 12],
      [12, 3],
    ],
    closedPaths: [],
    // The river flows from the east edge past 2 into the dam under 10, then west past 9 and down the gorge to 12.
    riverLinks: [
      [2, 10], [10, 9], [10, 12],
    ],
    // 8 forests. The top bridge (9-6) crosses the 10-11 path; the bottom bridge and its orange
    // path do not split forests (M.6.2), nor do the gorge sides (M.6.3).
    forests: [
      { id: 'F1', name: 'Upper Gorge Rim', x: 420, y: 165, adjacentClearings: [1, 5, 10], adjacentForests: ['F2', 'F3'] },
      { id: 'F2', name: 'North-West Terrace', x: 300, y: 250, adjacentClearings: [1, 10, 9], adjacentForests: ['F1', 'F3', 'F5'] },
      { id: 'F3', name: 'North-East Terrace', x: 630, y: 240, adjacentClearings: [5, 10, 6], adjacentForests: ['F1', 'F2', 'F4', 'F6'] },
      { id: 'F4', name: 'Bluff Thicket', x: 755, y: 195, adjacentClearings: [5, 2, 6], adjacentForests: ['F3'] },
      { id: 'F5', name: 'Western Gorge Floor', x: 330, y: 450, adjacentClearings: [9, 11, 12, 8], adjacentForests: ['F2', 'F6', 'F7', 'F8'] },
      { id: 'F6', name: 'Eastern Bluff Woods', x: 690, y: 440, adjacentClearings: [6, 7, 3, 11], adjacentForests: ['F3', 'F5', 'F7'] },
      { id: 'F7', name: 'Gorge Mouth Woods', x: 565, y: 640, adjacentClearings: [11, 12, 3], adjacentForests: ['F5', 'F6'] },
      { id: 'F8', name: 'South-West Rim Woods', x: 265, y: 630, adjacentClearings: [8, 4, 12], adjacentForests: ['F5'] },
    ],
  },
};

/** Ids of the Marsh flooding spaces that are flooded (not clearings) for this player count (M.5.1). */
export function floodedSpaceIds(mapId: MapId, playerCount: number): number[] {
  const spec = MAP_SPECS[mapId];
  if (!spec.floodSpaces || playerCount >= 5) return [];
  return spec.floodSpaces.map((f) => f.id);
}

const pathCache = new Map<string, { paths: [number, number][]; rivers: [number, number][] }>();

/**
 * The paths and river links actually in play: paths touching a flooded Marsh space are flooded
 * (they link nothing, M.5.2.I) and are replaced by the links through its flood marker.
 */
export function effectiveMapLinks(
  mapId: MapId,
  flooded: readonly number[] = [],
): { paths: [number, number][]; rivers: [number, number][] } {
  const key = flooded.length === 0 ? mapId : `${mapId}|${flooded.join(',')}`;
  const hit = pathCache.get(key);
  if (hit) return hit;
  const spec = MAP_SPECS[mapId];
  const isFlooded = (id: number) => flooded.includes(id);
  const paths: [number, number][] = spec.paths.filter(([a, b]) => !isFlooded(a) && !isFlooded(b));
  for (const fs of spec.floodSpaces ?? []) {
    if (!isFlooded(fs.id)) continue;
    for (const [a, b] of fs.links) {
      if (!paths.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) paths.push([a, b]);
    }
  }
  const rivers = spec.riverLinks.filter(([a, b]) => !isFlooded(a) && !isFlooded(b));
  const res = { paths, rivers };
  pathCache.set(key, res);
  return res;
}

/** Marsh ruins (M.5.1): 2 in the unnumbered "R" slots and 2 in the lowest-numbered showing "R" slots. */
function marshRuinIds(spec: MapSpec, present: (id: number) => boolean): Set<number> {
  const rSlots = spec.clearings.filter((c) => c.ruinNumber !== undefined && present(c.id));
  const unnumbered = rSlots.filter((c) => c.ruinNumber === 0).map((c) => c.id);
  const numbered = rSlots
    .filter((c) => (c.ruinNumber ?? 0) > 0)
    .sort((a, b) => a.ruinNumber! - b.ruinNumber!)
    .slice(0, 4 - unnumbered.length)
    .map((c) => c.id);
  return new Set([...unnumbered, ...numbered]);
}

const LANDMARK_SUIT: Partial<Record<LandmarkId, BaseSuit>> = { mousehold: 'mouse', foxburrow: 'fox', rabbittown: 'rabbit' };

export function createMapGraph(
  mapId: MapId,
  suitAssignment?: Record<number, BaseSuit>,
  opts: { playerCount?: number } = {},
): {
  clearings: Record<number, ClearingState>;
  forests: Record<string, ForestState>;
  closedPaths: [number, number][];
  ferryClearingId: number | null;
  passClearingId: number | null;
  floodedClearingIds: number[];
} {
  const spec = MAP_SPECS[mapId];
  const flooded = floodedSpaceIds(mapId, opts.playerCount ?? 4);
  const present = (id: number) => !flooded.includes(id);
  const marshRuins = spec.floodSpaces ? marshRuinIds(spec, present) : null;
  const clearings: Record<number, ClearingState> = {};
  for (const c of spec.clearings) {
    if (!present(c.id)) continue;
    const floodLandmark = c.floodSpace ? spec.floodSpaces?.find((f) => f.id === c.id)?.landmark : undefined;
    // M.5.1.II: an unsuited space holds a suited landmark (its only suit) instead of a suit marker.
    const suit = floodLandmark ? LANDMARK_SUIT[floodLandmark]! : c.printedSuit ?? suitAssignment?.[c.id] ?? c.suggestedSuit;
    clearings[c.id] = {
      id: c.id,
      name: c.name,
      x: c.x,
      y: c.y,
      priority: c.priority,
      printedSuit: c.printedSuit,
      suitMarker: c.printedSuit ? null : suit,
      slots: c.slots,
      ruinItems: [],
      hasRuinSlot: marshRuins ? marshRuins.has(c.id) : c.hasRuinSlot,
      isCorner: c.isCorner,
      oppositeCornerId: c.oppositeCornerId,
      isEdge: c.isEdge,
      isRiver: c.isRiver,
      isCoastal: c.isCoastal,
      landmarks: [
        ...(spec.ferryStartClearingId === c.id ? (['ferry'] as const) : []),
        ...(spec.passTowerClearingId === c.id ? (['tower'] as const) : []),
        ...(floodLandmark ? [floodLandmark] : []),
      ],
      warriors: {},
      captains: [],
      buildings: [],
      tokens: [],
      hirelingWarriors: {},
    };
  }

  const forests: Record<string, ForestState> = {};
  for (const f of spec.forests) {
    forests[f.id] = {
      id: f.id,
      name: f.name,
      x: f.x,
      y: f.y,
      adjacentClearings: f.adjacentClearings.filter(present),
      adjacentForests: [...f.adjacentForests],
      relics: [],
      captains: [],
      skunks: 0,
      prisoners: {},
    };
  }

  return {
    clearings,
    forests,
    closedPaths: spec.closedPaths.map(([a, b]) => [a, b]),
    ferryClearingId: spec.ferryStartClearingId ?? null,
    passClearingId: spec.passTowerClearingId ?? null,
    floodedClearingIds: flooded,
  };
}
