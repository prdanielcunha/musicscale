import React from 'react';
import { act, fireEvent, render, screen, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LibrarySongCard } from '../../components/library/LibrarySongCard';
import type { GlobalSong } from '../../types';

const song = { id: 'gesture-fixture', title: 'Canção', artist: 'Banda', key: 'D', lyrics: 'Letra', chords: 'D G' } as GlobalSong;

describe('Biblioteca Viva pointer intent', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  function setup() {
    const onImport = vi.fn();
    const onClick = vi.fn();
    render(<LibrarySongCard song={song} isImported={false} isImporting={false} onImport={onImport} onClick={onClick} />);
    const card = screen.getByRole('article');
    // jsdom may lack PointerEvent. React receives the native event fields
    // through a regular bubbling event; no production handlers are mocked.
    const pointer = (type: string, x: number, y: number, pointerId = 1, isPrimary = true, pointerType = 'touch') => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        pointerId: { value: pointerId }, pointerType: { value: pointerType },
        isPrimary: { value: isPrimary }, clientX: { value: x }, clientY: { value: y },
      });
      fireEvent(card, event);
    };
    return { card, pointer, onImport, onClick };
  }

  it('imports exactly once on a committed left swipe and suppresses its click', () => {
    const { card, pointer, onImport, onClick } = setup();
    pointer('pointerdown', 180, 100);
    pointer('pointermove', 80, 100);
    expect(card).toHaveAttribute('data-library-gesture', 'add');
    pointer('pointerup', 80, 100);
    fireEvent.click(card, { detail: 1 });
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(onImport.mock.calls[0][0]).toBe(song);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('previews once on hold and never suppresses keyboard or a new mouse gesture', () => {
    const { card, pointer, onImport, onClick } = setup();
    pointer('pointerdown', 180, 100);
    act(() => vi.advanceTimersByTime(450));
    expect(onClick).toHaveBeenCalledTimes(1);
    pointer('pointerup', 180, 100);
    fireEvent.click(screen.getByRole('button', { name: 'Canção' }), { detail: 0 });
    expect(onClick).toHaveBeenCalledTimes(2);
    pointer('pointerdown', 180, 100);
    act(() => vi.advanceTimersByTime(450));
    pointer('pointerup', 180, 100);
    pointer('pointerdown', 180, 100, 1, true, 'mouse');
    fireEvent.click(card, { detail: 1 });
    expect(onClick).toHaveBeenCalledTimes(4);
    expect(onImport).not.toHaveBeenCalled();
  });

  it('cancels on multi-touch, pointercancel and vertical movement without importing or opening preview', () => {
    const { card, pointer, onImport, onClick } = setup();
    pointer('pointerdown', 180, 100);
    pointer('pointerdown', 200, 100, 2, false);
    act(() => vi.advanceTimersByTime(500));
    pointer('pointerup', 80, 100);
    fireEvent.click(card, { detail: 1 });
    pointer('pointerdown', 180, 100);
    pointer('pointermove', 80, 100);
    pointer('pointercancel', 80, 100);
    act(() => vi.advanceTimersByTime(500));
    pointer('pointerdown', 180, 100);
    pointer('pointermove', 170, 180);
    pointer('pointerup', 170, 180);
    fireEvent.click(card, { detail: 1 });
    expect(card).toHaveAttribute('data-library-gesture', 'idle');
    expect(onImport).not.toHaveBeenCalled();
    expect(onClick).not.toHaveBeenCalled();
  });
});
