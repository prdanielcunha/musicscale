import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RehearsalReferenceCard } from '../../components/songs/RehearsalReferenceCard';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('rehearsal clip controls', () => {
  it('loads on demand, leaves the original accessible and stops on close', () => {
    const url = 'https://youtu.be/abcdef12345?t=72';
    const view = render(<RehearsalReferenceCard videoUrl={url} />);
    expect(view.container.querySelector('iframe')).toBeNull();
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByTitle('rehearsalClip.play')).toHaveAttribute('src', expect.stringContaining('start=72'));
    expect(screen.getByRole('link')).toHaveAttribute('href', url);
    fireEvent.click(screen.getByRole('button'));
    expect(view.container.querySelector('iframe')).toBeNull();
  });
  it('removes playback when the next song has a different reference', () => {
    const view = render(<RehearsalReferenceCard videoUrl="https://example.org/music.mp4" />);
    fireEvent.click(screen.getByRole('button'));
    expect(view.container.querySelector('video')).toBeTruthy();
    view.rerender(<RehearsalReferenceCard videoUrl="https://example.org/another.mp4" />);
    expect(view.container.querySelector('video')).toBeNull();
  });
});
