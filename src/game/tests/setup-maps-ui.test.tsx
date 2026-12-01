import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { applyAction, createGame } from '@/game/engine';
import { useGameStore } from '@/store/gameStore';
import { App } from '@/ui/App';
import { LandmarksPanel } from '@/ui/actions/LandmarksPanel';

describe('Setup & landmark UI', () => {
  it('interactive setup shows setup choices as prompt buttons and starts the game after the last one', () => {
    useGameStore.setState({ screen: 'menu', game: null });
    render(<App />);
    act(() => {
      useGameStore.getState().startLocalGame({
        seed: 9,
        mapId: 'marsh',
        interactiveSetup: true,
        seats: [
          { faction: 'marquise', name: 'Cats', seatKind: 'human' },
          { faction: 'eyrie', name: 'Birds', seatKind: 'human' },
        ],
      });
    });
    expect(useGameStore.getState().game!.phase).toBe('setup');
    expect(screen.getAllByText(/Place the keep in a corner clearing/).length).toBeGreaterThan(0);
    // Answer every setup prompt through the banner buttons.
    for (let i = 0; i < 20 && useGameStore.getState().game!.phase === 'setup'; i++) {
      const g = useGameStore.getState().game!;
      const label = g.pendingPrompts[0]!.options![0]!.label;
      act(() => {
        fireEvent.click(screen.getAllByText(label)[0]!);
      });
    }
    expect(useGameStore.getState().game!.phase).toBe('playing');
  });

  it('LandmarksPanel offers the Black Market swap in Daylight', () => {
    let g = createGame({ seed: 4, mapId: 'autumn', useLandmarks: ['blackMarket'], seats: [{ faction: 'marquise', name: 'c', seatKind: 'human' }, { faction: 'eyrie', name: 'b', seatKind: 'human' }] });
    g.turnPhase = 'daylight';
    const cid = g.blackMarketClearingId!;
    g.clearings[cid]!.warriors.marquise = 1;
    let dispatched = 0;
    render(
      <LandmarksPanel
        game={g}
        p={g.players.marquise}
        activeFaction="marquise"
        curClearingId={cid}
        effectiveCardId={g.players.marquise.hand[0]!}
        onDispatch={(a) => {
          g = applyAction(g, a);
          dispatched += 1;
          return true;
        }}
        moveFrom={1}
        moveTo={2}
        moveCount={1}
      />,
    );
    fireEvent.click(screen.getByText('Face-down card 2'));
    expect(dispatched).toBe(1);
    expect(g.landmarkUses?.blackMarket).toBeDefined();
  });
});
