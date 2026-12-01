import type { BaseSuit, ClearingState, ForestState, MapId } from './types';

export interface MapClearingSpec {
  id: number; // 1..12 matching Priority Markers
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
  isEdge: boolean;
  isRiver: boolean;
  isCoastal: boolean;
}

export interface MapForestSpec {
  id: string;
  name: string;
  x: number;
  y: number;
  adjacentClearings: number[];
  adjacentForests: string[];
}

export interface MapSpec {
  id: MapId;
  name: string;
  expansion: string;
  description: string;
  randomSuits: boolean;
  clearings: MapClearingSpec[];
  paths: [number, number][];
  closedPaths: [number, number][];
  riverLinks: [number, number][];
  forests: MapForestSpec[];
  ferryStartClearingId?: number;
  passTowerClearingId?: number;
}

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
    paths: [
      [1, 5], [1, 10], [1, 9],
      [5, 2],
      [2, 10], [2, 6],
      [9, 12], [9, 4],
      [10, 12],
      [12, 11], [12, 4], [12, 8], [12, 7],
      [11, 6], [11, 3], [11, 7],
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
      { id: 'F1', name: 'North Woods', x: 420, y: 155, adjacentClearings: [1, 5, 2, 10], adjacentForests: ['F2', 'F3'] },
      { id: 'F2', name: 'West Pine', x: 250, y: 300, adjacentClearings: [1, 9, 12, 10], adjacentForests: ['F1', 'F3', 'F4'] },
      { id: 'F3', name: 'Heartwood', x: 560, y: 310, adjacentClearings: [2, 6, 11, 12, 10], adjacentForests: ['F1', 'F2', 'F5', 'F6'] },
      { id: 'F4', name: 'Southwest Thicket', x: 225, y: 515, adjacentClearings: [9, 4, 12], adjacentForests: ['F2', 'F5'] },
      { id: 'F5', name: 'Southern Copse', x: 430, y: 580, adjacentClearings: [4, 8, 7, 11, 12], adjacentForests: ['F3', 'F4', 'F6'] },
      { id: 'F6', name: 'Southeast Grove', x: 730, y: 515, adjacentClearings: [6, 3, 7, 11], adjacentForests: ['F3', 'F5'] },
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
    forests: [
      { id: 'F1', name: 'North-West Drift', x: 245, y: 270, adjacentClearings: [1, 10, 11], adjacentForests: ['F2', 'F4'] },
      { id: 'F2', name: 'Northern Basin', x: 525, y: 245, adjacentClearings: [1, 5, 6, 2, 11, 12], adjacentForests: ['F1', 'F3', 'F5'] },
      { id: 'F3', name: 'North-East Drift', x: 775, y: 275, adjacentClearings: [2, 12, 7], adjacentForests: ['F2', 'F6'] },
      { id: 'F4', name: 'South-West Drift', x: 245, y: 500, adjacentClearings: [10, 11, 4], adjacentForests: ['F1', 'F5'] },
      { id: 'F5', name: 'Southern Basin', x: 515, y: 525, adjacentClearings: [11, 12, 4, 9, 8], adjacentForests: ['F2', 'F4', 'F6'] },
      { id: 'F6', name: 'South-East Drift', x: 770, y: 515, adjacentClearings: [12, 7, 8, 3], adjacentForests: ['F3', 'F5'] },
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
      { id: 9, name: 'SouthernMarsh', x: 460, y: 685, priority: 9, printedSuit: null, suggestedSuit: 'fox', slots: 1, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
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
    forests: [
      { id: 'F1', name: 'North-West Shore Woods', x: 245, y: 265, adjacentClearings: [2, 8, 10], adjacentForests: ['F2', 'F4'] },
      { id: 'F2', name: 'North Ridge Woods', x: 480, y: 225, adjacentClearings: [2, 7, 6, 10, 11], adjacentForests: ['F1', 'F3', 'F4', 'F5'] },
      { id: 'F3', name: 'East Woods', x: 765, y: 300, adjacentClearings: [6, 4, 5, 11], adjacentForests: ['F2', 'F5'] },
      { id: 'F4', name: 'Western Lake Woods', x: 255, y: 455, adjacentClearings: [8, 10, 12, 3], adjacentForests: ['F1', 'F2', 'F5', 'F6'] },
      { id: 'F5', name: 'Eastern Lake Woods', x: 755, y: 520, adjacentClearings: [11, 5, 1], adjacentForests: ['F2', 'F3', 'F4', 'F6'] },
      { id: 'F6', name: 'South Shore Woods', x: 340, y: 615, adjacentClearings: [3, 12, 9, 1], adjacentForests: ['F4', 'F5'] },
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
      { id: 5, name: 'Northern Summit', x: 560, y: 130, priority: 5, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: true, isCoastal: false },
      { id: 2, name: 'North-East Peak', x: 850, y: 155, priority: 2, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 4, isEdge: true, isRiver: false, isCoastal: false },
      { id: 9, name: 'West Ridge Ruin', x: 335, y: 265, priority: 9, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: false, isCoastal: false },
      { id: 10, name: 'The Pass (Tower)', x: 525, y: 315, priority: 10, printedSuit: null, suggestedSuit: 'fox', slots: 3, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: true, isCoastal: false },
      { id: 8, name: 'Western Ledge', x: 145, y: 420, priority: 8, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 12, name: 'South-West Gorge Ruin', x: 365, y: 505, priority: 12, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: true, isCoastal: false },
      { id: 11, name: 'South-East Gorge Ruin', x: 645, y: 485, priority: 11, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: false, isCoastal: false },
      { id: 6, name: 'Eastern Cliff', x: 860, y: 405, priority: 6, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 4, name: 'South-West Base', x: 155, y: 655, priority: 4, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 2, isEdge: true, isRiver: true, isCoastal: false },
      { id: 7, name: 'Southern Foothills', x: 575, y: 685, priority: 7, printedSuit: null, suggestedSuit: 'rabbit', slots: 1, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 3, name: 'South-East Base', x: 845, y: 645, priority: 3, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 1, isEdge: true, isRiver: false, isCoastal: false },
    ],
    paths: [
      [1, 9], [1, 8],
      [9, 12],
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
    riverLinks: [
      [5, 10], [10, 12], [12, 4],
    ],
    forests: [
      { id: 'F1', name: 'North-West Slope', x: 215, y: 275, adjacentClearings: [1, 9, 8], adjacentForests: ['F2', 'F3'] },
      { id: 'F2', name: 'North Peak Forest', x: 430, y: 225, adjacentClearings: [5, 9, 10, 12], adjacentForests: ['F1', 'F3', 'F4'] },
      { id: 'F3', name: 'West Valley', x: 245, y: 495, adjacentClearings: [8, 9, 12, 4], adjacentForests: ['F1', 'F2', 'F5'] },
      { id: 'F4', name: 'East Ridge scree', x: 685, y: 255, adjacentClearings: [5, 2, 10, 11], adjacentForests: ['F2', 'F5', 'F6'] },
      { id: 'F5', name: 'Southern Pass Forest', x: 510, y: 575, adjacentClearings: [12, 10, 11, 7, 3], adjacentForests: ['F3', 'F4', 'F6'] },
      { id: 'F6', name: 'Eastern Scree', x: 780, y: 455, adjacentClearings: [2, 6, 11, 3], adjacentForests: ['F4', 'F5'] },
    ],
  },

  marsh: {
    id: 'marsh',
    name: 'Marsh Map',
    expansion: 'The Homeland Expansion',
    description: 'Wetland channels and braided rivers with 12 clearings, flooded paths, and central islands.',
    randomSuits: true,
    clearings: [
      { id: 1, name: 'North-West Fen', x: 145, y: 135, priority: 1, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 3, isEdge: true, isRiver: false, isCoastal: false },
      { id: 5, name: 'North Bog', x: 430, y: 120, priority: 5, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 2, name: 'North-East Reedbed', x: 855, y: 185, priority: 2, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 4, isEdge: true, isRiver: false, isCoastal: false },
      { id: 9, name: 'West Bayou', x: 135, y: 470, priority: 9, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 10, name: 'Upper Marsh Island', x: 565, y: 335, priority: 10, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: true, isCoastal: false },
      { id: 11, name: 'Central Delta', x: 415, y: 475, priority: 11, printedSuit: null, suggestedSuit: 'mouse', slots: 3, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: true, isCoastal: false },
      { id: 6, name: 'East Marshland', x: 785, y: 415, priority: 6, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: false, isCoastal: false },
      { id: 4, name: 'South-West Mire', x: 145, y: 660, priority: 4, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 2, isEdge: true, isRiver: true, isCoastal: false },
      { id: 12, name: 'Lower Marsh Island', x: 375, y: 615, priority: 12, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: false, isRiver: true, isCoastal: false },
      { id: 8, name: 'South Estuary', x: 540, y: 690, priority: 8, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: true, isCoastal: false },
      { id: 7, name: 'East-South Fen', x: 865, y: 540, priority: 7, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 3, name: 'South-East Bog', x: 825, y: 685, priority: 3, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 1, isEdge: true, isRiver: false, isCoastal: false },
    ],
    paths: [
      [1, 5], [1, 9], [1, 11],
      [5, 10], [5, 2],
      [2, 10], [2, 6], [2, 7],
      [9, 11], [9, 4],
      [10, 11], [10, 6],
      [11, 12], [11, 8], [11, 6],
      [6, 7], [6, 3],
      [4, 12],
      [12, 8],
      [8, 3],
      [7, 3],
    ],
    closedPaths: [],
    riverLinks: [
      [5, 10], [10, 11], [11, 4], [11, 12], [11, 8],
    ],
    forests: [
      { id: 'F1', name: 'North-West Reed Forest', x: 280, y: 270, adjacentClearings: [1, 5, 10, 11, 9], adjacentForests: ['F2', 'F3'] },
      { id: 'F2', name: 'North-East Cypress', x: 675, y: 250, adjacentClearings: [5, 2, 10, 6], adjacentForests: ['F1', 'F4'] },
      { id: 'F3', name: 'South-West Mangrove', x: 245, y: 560, adjacentClearings: [9, 11, 4, 12], adjacentForests: ['F1', 'F5'] },
      { id: 'F4', name: 'Eastern Swamp Woods', x: 660, y: 495, adjacentClearings: [10, 6, 7, 3, 8, 11], adjacentForests: ['F2', 'F5'] },
      { id: 'F5', name: 'Southern Delta Woods', x: 445, y: 610, adjacentClearings: [11, 12, 8], adjacentForests: ['F3', 'F4'] },
    ],
  },

  gorge: {
    id: 'gorge',
    name: 'Gorge Map',
    expansion: 'The Homeland Expansion',
    description: 'Split by a central canyon with the North Dam (separates forests) and South Bridge (forests pass underneath).',
    randomSuits: true,
    clearings: [
      { id: 1, name: 'North-West Rim', x: 165, y: 135, priority: 1, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 3, isEdge: true, isRiver: true, isCoastal: false },
      { id: 5, name: 'North-East Rim', x: 660, y: 135, priority: 5, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 2, name: 'East-North Bluff', x: 860, y: 155, priority: 2, printedSuit: null, suggestedSuit: 'fox', slots: 1, hasRuinSlot: false, isCorner: true, oppositeCornerId: 4, isEdge: true, isRiver: true, isCoastal: false },
      { id: 10, name: 'North Dam Overlook', x: 525, y: 275, priority: 10, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: true, isCoastal: false },
      { id: 9, name: 'West Canyon Ledge', x: 205, y: 315, priority: 9, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: true, isRiver: true, isCoastal: false },
      { id: 6, name: 'East Canyon Ledge', x: 795, y: 315, priority: 6, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: true, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 8, name: 'West Bridgehead', x: 175, y: 485, priority: 8, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 11, name: 'Central Bridge Ruin', x: 565, y: 495, priority: 11, printedSuit: null, suggestedSuit: 'rabbit', slots: 3, hasRuinSlot: true, isCorner: false, isEdge: false, isRiver: false, isCoastal: false },
      { id: 7, name: 'East Ridge', x: 865, y: 485, priority: 7, printedSuit: null, suggestedSuit: 'mouse', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: false, isCoastal: false },
      { id: 4, name: 'South-West Rim', x: 195, y: 665, priority: 4, printedSuit: null, suggestedSuit: 'mouse', slots: 1, hasRuinSlot: false, isCorner: true, oppositeCornerId: 2, isEdge: true, isRiver: false, isCoastal: false },
      { id: 12, name: 'South Gorge Mouth', x: 495, y: 645, priority: 12, printedSuit: null, suggestedSuit: 'fox', slots: 2, hasRuinSlot: false, isCorner: false, isEdge: true, isRiver: true, isCoastal: false },
      { id: 3, name: 'South-East Rim', x: 775, y: 675, priority: 3, printedSuit: null, suggestedSuit: 'rabbit', slots: 2, hasRuinSlot: false, isCorner: true, oppositeCornerId: 1, isEdge: true, isRiver: false, isCoastal: false },
    ],
    paths: [
      [1, 10], [1, 9],
      [5, 10], [5, 6], [5, 2],
      [2, 6],
      [9, 6], // Upper bridge across gorge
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
    riverLinks: [
      [1, 10], [2, 10], [10, 9], [10, 12],
    ],
    forests: [
      { id: 'F1', name: 'Upper Gorge Forest', x: 415, y: 175, adjacentClearings: [1, 5, 10], adjacentForests: ['F2', 'F3'] },
      { id: 'F2', name: 'North-West Terrace', x: 315, y: 270, adjacentClearings: [1, 9, 10], adjacentForests: ['F1', 'F4'] },
      { id: 'F3', name: 'North-East Terrace', x: 710, y: 235, adjacentClearings: [5, 2, 6, 10], adjacentForests: ['F1', 'F5'] },
      // M.6.2 & M.6.3: The bottom bridge and gorge sides do not separate the central gorge forest
      { id: 'F4', name: 'Central Gorge Floor', x: 380, y: 475, adjacentClearings: [9, 8, 10, 11, 12], adjacentForests: ['F2', 'F5', 'F6'] },
      { id: 'F5', name: 'Eastern Bluff Woods', x: 725, y: 485, adjacentClearings: [6, 7, 3, 11, 10], adjacentForests: ['F3', 'F4'] },
      { id: 'F6', name: 'South-West Rim Woods', x: 290, y: 605, adjacentClearings: [8, 4, 12], adjacentForests: ['F4'] },
    ],
  },
};

export function createMapGraph(
  mapId: MapId,
  suitAssignment?: Record<number, BaseSuit>,
): {
  clearings: Record<number, ClearingState>;
  forests: Record<string, ForestState>;
  closedPaths: [number, number][];
  ferryClearingId: number | null;
  passClearingId: number | null;
} {
  const spec = MAP_SPECS[mapId];
  const clearings: Record<number, ClearingState> = {};
  for (const c of spec.clearings) {
    const suit = c.printedSuit ?? suitAssignment?.[c.id] ?? c.suggestedSuit;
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
      hasRuinSlot: c.hasRuinSlot,
      isCorner: c.isCorner,
      oppositeCornerId: c.oppositeCornerId,
      isEdge: c.isEdge,
      isRiver: c.isRiver,
      isCoastal: c.isCoastal,
      landmarks: [
        ...(spec.ferryStartClearingId === c.id ? (['ferry'] as const) : []),
        ...(spec.passTowerClearingId === c.id ? (['tower'] as const) : []),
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
      adjacentClearings: [...f.adjacentClearings],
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
  };
}
