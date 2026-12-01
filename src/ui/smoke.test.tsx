import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useGameStore } from '@/store/gameStore';
import { App } from './App';

describe('Root UI Smoke Tests', () => {
  it('renders MenuScreen and starts a local game into GameScreen with WoodlandBoard and FactionBoardsPanel', () => {
    useGameStore.setState({ screen: 'menu', game: null });
    render(<App />);
    expect(screen.getByText('ROOT')).toBeTruthy();

    act(() => {
      useGameStore.getState().startLocalGame({
        seed: 42,
        mapId: 'autumn',
        deckId: 'standard',
        seats: [
          { faction: 'marquise', name: 'Marquise de Cat', seatKind: 'human' },
          { faction: 'eyrie', name: 'Eyrie Dynasties', seatKind: 'human' },
          { faction: 'alliance', name: 'Woodland Alliance', seatKind: 'human' },
          { faction: 'vagabond', name: 'Vagabond', seatKind: 'human' },
        ],
      });
    });

    expect(screen.getAllByText(/Autumn Map/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Marquise/i).length).toBeGreaterThan(0);
  });
});
