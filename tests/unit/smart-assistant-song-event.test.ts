import { describe, expect, it, vi } from 'vitest';
import type { BandScale, Scale, Song } from '../../types';
import {
  assessEventOnlyAssignmentEligibility,
  buildEventOnlyAssignmentPlan,
  buildSongTranspositionPlan,
  diagnoseOrganizationSong,
  executeEventOnlyAssignmentPlan,
  executeSongTranspositionPlan,
  normalizeAssistantSearchText,
  previewSongTransposition,
  searchOrganizationSongs,
  type EventOnlyAssignmentActions,
  type SongAndEventAssistantContext,
  type SongTranspositionActions,
} from '../../lib/smartAssistant/songAndEvent';

const context: SongAndEventAssistantContext = {
  organizationId: 'org-1',
  actorUid: 'leader-1',
  permissions: { manageSongs: true, manageChords: true, manageScales: true },
};

const makeSong = (overrides: Partial<Song> = {}): Song => ({
  id: 'song-1',
  organizationId: 'org-1',
  title: 'Águas Purificadoras',
  artist: 'Diante do Trono',
  key: 'C',
  selectedKey: 'C',
  originalKey: 'C',
  status: 'active',
  tagIds: [],
  lyrics: 'Existe um rio, Senhor',
  chords: 'C G Am F C G Am F',
  chordsUrl: '',
  videoUrl: '',
  createdAt: '2026-12-24T00:00:00.000Z',
  lastPlayed: null,
  createdBy: { uid: 'leader-1', displayName: 'Líder', photoURL: null },
  metadata: {},
  ...overrides,
});

const makeScale = (overrides: Partial<Scale> = {}): Scale => ({
  id: 'scale-1',
  organizationId: 'org-1',
  date: '2026-12-27',
  time: '18:00',
  status: 'draft',
  observations: '',
  songIds: ['song-1'],
  eventTypeId: 'culto',
  locationId: 'templo',
  bandScaleId: 'band-1',
  createdBy: { uid: 'leader-1', displayName: 'Líder', photoURL: null },
  createdAt: '2026-12-24T00:00:00.000Z',
  ...overrides,
});

const makeBandScale = (overrides: Partial<BandScale> = {}): BandScale => ({
  id: 'band-1',
  organizationId: 'org-1',
  musicScaleId: 'scale-1',
  assignments: [{ userId: 'joao', instrumentId: 'keyboard' }],
  createdBy: { uid: 'leader-1', displayName: 'Líder', photoURL: null },
  createdAt: '2026-12-24T00:00:00.000Z',
  ...overrides,
});

describe('smart assistant song search and diagnosis', () => {
  it('normalizes accents and searches title/artist only inside the organization', () => {
    expect(normalizeAssistantSearchText('  Águas   Purificadoras! ')).toBe('aguas purificadoras');
    const mine = makeSong();
    const otherOrg = makeSong({ id: 'song-2', organizationId: 'org-2' });
    const byTitleAndArtist = searchOrganizationSongs({
      organizationId: 'org-1',
      query: 'aguas diante',
      songs: [otherOrg, mine],
    });
    expect(byTitleAndArtist).toHaveLength(1);
    expect(byTitleAndArtist[0].song.id).toBe('song-1');
    expect(byTitleAndArtist[0].matchedOn).toEqual(['title', 'artist']);
    expect(searchOrganizationSongs({
      organizationId: 'org-1', query: 'inexistente', songs: [mine],
    })).toEqual([]);
  });

  it('diagnoses a healthy song without inventing a key mismatch', () => {
    const diagnosis = diagnoseOrganizationSong({ organizationId: 'org-1', song: makeSong() });
    expect(diagnosis.healthy).toBe(true);
    expect(diagnosis.issues).toEqual([]);
    expect(diagnosis.effectiveKey).toBe('C');
    expect(diagnosis.hasChords).toBe(true);
    expect(diagnosis.hasLyrics).toBe(true);
  });

  it('diagnoses missing chords, missing lyrics and missing key', () => {
    const diagnosis = diagnoseOrganizationSong({
      organizationId: 'org-1',
      song: makeSong({ chords: '', lyrics: '  ', key: '', selectedKey: '', originalKey: '' }),
    });
    expect(diagnosis.issues).toEqual(expect.arrayContaining([
      'missing_chords', 'missing_lyrics', 'missing_key',
    ]));
    expect(diagnosis.healthy).toBe(false);
  });

  it('diagnoses invalid key and organization mismatch', () => {
    const diagnosis = diagnoseOrganizationSong({
      organizationId: 'org-1',
      song: makeSong({ organizationId: 'org-2', key: 'H', selectedKey: 'H', originalKey: 'H' }),
    });
    expect(diagnosis.issues).toEqual(expect.arrayContaining([
      'organization_mismatch', 'invalid_key',
    ]));
  });

  it('diagnoses strong key/chords divergence using the chord engine', () => {
    const diagnosis = diagnoseOrganizationSong({
      organizationId: 'org-1',
      song: makeSong({ key: 'F#', selectedKey: 'F#', originalKey: 'F#' }),
    });
    expect(diagnosis.issues).toContain('key_chords_mismatch');
    expect(diagnosis.keyConsistency?.status).toBe('MISMATCH');
  });
});

describe('smart assistant song transposition preview and plan', () => {
  it('previews a safe transposition without mutating the song', () => {
    const song = makeSong();
    const before = JSON.stringify(song);
    const preview = previewSongTransposition({
      organizationId: 'org-1', song, targetKey: 'D',
    });
    expect(preview.ok).toBe(true);
    if (!preview.ok) throw new Error('expected safe preview');
    expect(preview.sourceKey).toBe('C');
    expect(preview.targetKey).toBe('D');
    expect(preview.patch).toMatchObject({ key: 'D', selectedKey: 'D' });
    expect(preview.patch.chords).toBe('D A Bm G D A Bm G');
    expect(preview.previewSong.chords).toBe('D A Bm G D A Bm G');
    expect(JSON.stringify(song)).toBe(before);
  });

  it('returns an honest review error for mismatch and unconfirmed capo shape', () => {
    expect(previewSongTransposition({
      organizationId: 'org-1',
      song: makeSong({ key: 'F#', selectedKey: 'F#', originalKey: 'F#' }),
      targetKey: 'G',
    })).toMatchObject({ ok: false, errorCode: 'chord_key_review_required' });

    expect(previewSongTransposition({
      organizationId: 'org-1',
      song: makeSong({ metadata: { shapeKey: 'G', capo: 3 } }),
      targetKey: 'D',
    })).toMatchObject({ ok: false, errorCode: 'chord_key_review_required' });
  });

  it('rejects invalid target/source keys and other organizations', () => {
    expect(previewSongTransposition({
      organizationId: 'org-1', song: makeSong(), targetKey: 'unknown',
    })).toMatchObject({ ok: false, errorCode: 'invalid_target_key' });
    expect(previewSongTransposition({
      organizationId: 'org-1',
      song: makeSong({ key: '', selectedKey: '', originalKey: '' }),
      targetKey: 'D',
    })).toMatchObject({ ok: false, errorCode: 'missing_source_key' });
    expect(previewSongTransposition({
      organizationId: 'org-1',
      song: makeSong({ organizationId: 'org-2' }),
      targetKey: 'D',
    })).toMatchObject({ ok: false, errorCode: 'organization_mismatch' });
  });

  it('requires manageSongs or manageChords to build a write plan', () => {
    const noPermission = buildSongTranspositionPlan({
      context: { ...context, permissions: { manageScales: true } },
      song: makeSong(),
      targetKey: 'D',
    });
    expect(noPermission).toMatchObject({ ok: false, errorCode: 'permission_missing' });

    for (const permissions of [{ manageSongs: true }, { manageChords: true }]) {
      const result = buildSongTranspositionPlan({
        context: { ...context, permissions },
        song: makeSong(),
        targetKey: 'D',
      });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.plan.requiredPermission).toBe('manageSongs_or_manageChords');
        expect(result.plan.changes).toEqual([
          'set_repertoire_key', 'transpose_repertoire_chords',
        ]);
        expect(result.plan.confirmationToken).toContain('song-transposition:v1:');
      }
    }
  });

  it('does not write without the exact confirmation token', async () => {
    const song = makeSong();
    const built = buildSongTranspositionPlan({ context, song, targetKey: 'D' });
    if (!built.ok) throw new Error('expected plan');
    const actions: SongTranspositionActions = {
      updateSong: vi.fn(async () => undefined),
      listSongs: vi.fn(async () => [song]),
    };
    const result = await executeSongTranspositionPlan({
      context, plan: built.plan, confirmationToken: 'wrong', song, actions,
    });
    expect(result).toMatchObject({
      ok: false, verified: false, writeAttempted: false, errorCode: 'confirmation_required',
    });
    expect(actions.updateSong).not.toHaveBeenCalled();
    expect(actions.listSongs).not.toHaveBeenCalled();
  });

  it('writes through the callback and verifies by listing songs', async () => {
    const song = makeSong();
    const built = buildSongTranspositionPlan({ context, song, targetKey: 'D' });
    if (!built.ok) throw new Error('expected plan');
    let songs = [song];
    const actions: SongTranspositionActions = {
      updateSong: vi.fn(async (songId, patch) => {
        songs = songs.map((item) => (item.id === songId ? { ...item, ...patch } : item));
      }),
      listSongs: vi.fn(async () => songs),
    };
    const result = await executeSongTranspositionPlan({
      context,
      plan: built.plan,
      confirmationToken: built.plan.confirmationToken,
      song,
      actions,
    });
    expect(result).toMatchObject({ ok: true, verified: true, writeAttempted: true });
    expect(actions.updateSong).toHaveBeenCalledWith('song-1', built.plan.patch);
    expect(songs[0]).toMatchObject({ key: 'D', selectedKey: 'D', chords: 'D A Bm G D A Bm G' });
  });

  it('verifies directly by id and tolerates a briefly stale read', async () => {
    const song = makeSong();
    const built = buildSongTranspositionPlan({ context, song, targetKey: 'D' });
    if (!built.ok) throw new Error('expected plan');
    let saved = song;
    let reads = 0;
    const actions: SongTranspositionActions = {
      updateSong: vi.fn(async (_songId, patch) => { saved = { ...saved, ...patch }; }),
      listSongs: vi.fn(async () => [song]),
      getSong: vi.fn(async () => {
        reads += 1;
        return reads === 1 ? song : saved;
      }),
    };
    const result = await executeSongTranspositionPlan({
      context,
      plan: built.plan,
      confirmationToken: built.plan.confirmationToken,
      song,
      actions,
    });
    expect(result).toMatchObject({ ok: true, verified: true, writeAttempted: true });
    expect(actions.getSong).toHaveBeenCalledTimes(2);
    expect(actions.listSongs).not.toHaveBeenCalled();
  });

  it('refuses a stale plan when the song changed after the preview', async () => {
    const song = makeSong();
    const built = buildSongTranspositionPlan({ context, song, targetKey: 'D' });
    if (!built.ok) throw new Error('expected plan');
    const changed = makeSong({ chords: 'C F G C F G C' });
    const actions: SongTranspositionActions = {
      updateSong: vi.fn(async () => undefined),
      listSongs: vi.fn(async () => [changed]),
    };
    const result = await executeSongTranspositionPlan({
      context,
      plan: built.plan,
      confirmationToken: built.plan.confirmationToken,
      song: changed,
      actions,
    });
    expect(result).toMatchObject({ ok: false, writeAttempted: false, errorCode: 'stale_plan' });
    expect(actions.updateSong).not.toHaveBeenCalled();
  });

  it('reports verification failure honestly after a write attempt', async () => {
    const song = makeSong();
    const built = buildSongTranspositionPlan({ context, song, targetKey: 'D' });
    if (!built.ok) throw new Error('expected plan');
    const actions: SongTranspositionActions = {
      updateSong: vi.fn(async () => undefined),
      listSongs: vi.fn(async () => [song]),
    };
    const result = await executeSongTranspositionPlan({
      context,
      plan: built.plan,
      confirmationToken: built.plan.confirmationToken,
      song,
      actions,
    });
    expect(result).toMatchObject({
      ok: false, verified: false, writeAttempted: true, errorCode: 'verification_failed',
    });
  });
});

describe('smart assistant event-only assignment', () => {
  it('is eligible only for a draft scale with its linked band scale', () => {
    const eligibility = assessEventOnlyAssignmentEligibility({
      context,
      scale: makeScale(),
      bandScales: [makeBandScale()],
      userId: 'maria',
      instrumentId: 'voice.vocal',
    });
    expect(eligibility.eligible).toBe(true);
    expect(eligibility.reasons).toEqual([]);
    expect(eligibility.bandScale?.id).toBe('band-1');
  });

  it.each([
    ['published', 'scale_published_requires_republish_flow'],
    ['cancelled', 'scale_terminal'],
    ['completed', 'scale_terminal'],
  ] as const)('refuses %s scales', (status, errorCode) => {
    const result = buildEventOnlyAssignmentPlan({
      context,
      scale: makeScale({ status }),
      bandScales: [makeBandScale()],
      userId: 'maria',
      instrumentId: 'voice.vocal',
    });
    expect(result).toMatchObject({ ok: false, errorCode });
  });

  it('refuses missing status, missing link and missing band scale', () => {
    expect(buildEventOnlyAssignmentPlan({
      context,
      scale: makeScale({ status: undefined }),
      bandScales: [makeBandScale()],
      userId: 'maria',
      instrumentId: 'voice.vocal',
    })).toMatchObject({ ok: false, errorCode: 'scale_status_missing' });

    expect(buildEventOnlyAssignmentPlan({
      context,
      scale: makeScale({ bandScaleId: null }),
      bandScales: [makeBandScale()],
      userId: 'maria',
      instrumentId: 'voice.vocal',
    })).toMatchObject({ ok: false, errorCode: 'band_scale_not_linked' });

    expect(buildEventOnlyAssignmentPlan({
      context,
      scale: makeScale(),
      bandScales: [],
      userId: 'maria',
      instrumentId: 'voice.vocal',
    })).toMatchObject({ ok: false, errorCode: 'band_scale_not_found' });
  });

  it('refuses divergent organization, other-event band and duplicate assignment', () => {
    expect(buildEventOnlyAssignmentPlan({
      context,
      scale: makeScale({ organizationId: 'org-2' }),
      bandScales: [makeBandScale()],
      userId: 'maria',
      instrumentId: 'voice.vocal',
    })).toMatchObject({ ok: false, errorCode: 'organization_mismatch' });

    expect(buildEventOnlyAssignmentPlan({
      context,
      scale: makeScale(),
      bandScales: [makeBandScale({ organizationId: 'org-2' })],
      userId: 'maria',
      instrumentId: 'voice.vocal',
    })).toMatchObject({ ok: false, errorCode: 'organization_mismatch' });

    expect(buildEventOnlyAssignmentPlan({
      context,
      scale: makeScale(),
      bandScales: [makeBandScale({ musicScaleId: 'scale-2' })],
      userId: 'maria',
      instrumentId: 'voice.vocal',
    })).toMatchObject({ ok: false, errorCode: 'band_scale_linked_to_other_event' });

    expect(buildEventOnlyAssignmentPlan({
      context,
      scale: makeScale(),
      bandScales: [makeBandScale({
        assignments: [{ userId: 'maria', instrumentId: 'voice.vocal' }],
      })],
      userId: 'maria',
      instrumentId: 'voice.vocal',
    })).toMatchObject({ ok: false, errorCode: 'already_assigned' });
  });

  it('requires manageScales', () => {
    const result = buildEventOnlyAssignmentPlan({
      context: { ...context, permissions: { manageSongs: true, manageChords: true } },
      scale: makeScale(),
      bandScales: [makeBandScale()],
      userId: 'maria',
      instrumentId: 'voice.vocal',
    });
    expect(result).toMatchObject({ ok: false, errorCode: 'permission_missing' });
  });

  it('plans only the event band scale assignments, preserving existing ones', () => {
    const result = buildEventOnlyAssignmentPlan({
      context,
      scale: makeScale(),
      bandScales: [makeBandScale()],
      userId: 'maria',
      instrumentId: 'voice.vocal',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected plan');
    expect(result.plan.scope).toBe('this_event_only');
    expect(result.plan.bandScaleId).toBe('band-1');
    expect(result.plan.nextAssignments).toEqual([
      { userId: 'joao', instrumentId: 'keyboard' },
      { userId: 'maria', instrumentId: 'voice.vocal' },
    ]);
    expect(result.plan.confirmationToken).toContain('event-only-assignment:v1:');
  });

  it('does not write without the exact confirmation token', async () => {
    const scale = makeScale();
    const bandScales = [makeBandScale()];
    const built = buildEventOnlyAssignmentPlan({
      context, scale, bandScales, userId: 'maria', instrumentId: 'voice.vocal',
    });
    if (!built.ok) throw new Error('expected plan');
    const actions: EventOnlyAssignmentActions = {
      updateBandScaleAssignments: vi.fn(async () => undefined),
      listBandScales: vi.fn(async () => bandScales),
    };
    const result = await executeEventOnlyAssignmentPlan({
      context, plan: built.plan, confirmationToken: 'wrong', scale, bandScales, actions,
    });
    expect(result).toMatchObject({
      ok: false, verified: false, writeAttempted: false, errorCode: 'confirmation_required',
    });
    expect(actions.updateBandScaleAssignments).not.toHaveBeenCalled();
    expect(actions.listBandScales).not.toHaveBeenCalled();
  });

  it('writes only through the band-scale callback and verifies by listing', async () => {
    const scale = makeScale();
    let bandScales = [makeBandScale()];
    const built = buildEventOnlyAssignmentPlan({
      context, scale, bandScales, userId: 'maria', instrumentId: 'voice.vocal',
    });
    if (!built.ok) throw new Error('expected plan');
    const actions: EventOnlyAssignmentActions = {
      updateBandScaleAssignments: vi.fn(async (bandScaleId, assignments) => {
        bandScales = bandScales.map((item) => (
          item.id === bandScaleId ? { ...item, assignments } : item
        ));
      }),
      listBandScales: vi.fn(async () => bandScales),
    };
    const result = await executeEventOnlyAssignmentPlan({
      context,
      plan: built.plan,
      confirmationToken: built.plan.confirmationToken,
      scale,
      bandScales,
      actions,
    });
    expect(result).toMatchObject({ ok: true, verified: true, writeAttempted: true });
    expect(actions.updateBandScaleAssignments).toHaveBeenCalledWith(
      'band-1', built.plan.nextAssignments,
    );
    expect(bandScales[0].assignments).toContainEqual({
      userId: 'maria', instrumentId: 'voice.vocal',
    });
  });

  it('refuses execution if the scale was published after the preview', async () => {
    const scale = makeScale();
    const bandScales = [makeBandScale()];
    const built = buildEventOnlyAssignmentPlan({
      context, scale, bandScales, userId: 'maria', instrumentId: 'voice.vocal',
    });
    if (!built.ok) throw new Error('expected plan');
    const actions: EventOnlyAssignmentActions = {
      updateBandScaleAssignments: vi.fn(async () => undefined),
      listBandScales: vi.fn(async () => bandScales),
    };
    const result = await executeEventOnlyAssignmentPlan({
      context,
      plan: built.plan,
      confirmationToken: built.plan.confirmationToken,
      scale: makeScale({ status: 'published' }),
      bandScales,
      actions,
    });
    expect(result).toMatchObject({
      ok: false,
      writeAttempted: false,
      errorCode: 'scale_published_requires_republish_flow',
    });
    expect(actions.updateBandScaleAssignments).not.toHaveBeenCalled();
  });

  it('refuses a stale plan when assignments changed after the preview', async () => {
    const scale = makeScale();
    const bandScales = [makeBandScale()];
    const built = buildEventOnlyAssignmentPlan({
      context, scale, bandScales, userId: 'maria', instrumentId: 'voice.vocal',
    });
    if (!built.ok) throw new Error('expected plan');
    const changedBandScales = [makeBandScale({
      assignments: [
        { userId: 'joao', instrumentId: 'keyboard' },
        { userId: 'pedro', instrumentId: 'drums' },
      ],
    })];
    const actions: EventOnlyAssignmentActions = {
      updateBandScaleAssignments: vi.fn(async () => undefined),
      listBandScales: vi.fn(async () => changedBandScales),
    };
    const result = await executeEventOnlyAssignmentPlan({
      context,
      plan: built.plan,
      confirmationToken: built.plan.confirmationToken,
      scale,
      bandScales: changedBandScales,
      actions,
    });
    expect(result).toMatchObject({ ok: false, writeAttempted: false, errorCode: 'stale_plan' });
    expect(actions.updateBandScaleAssignments).not.toHaveBeenCalled();
  });

  it('reports verification failure honestly after a write attempt', async () => {
    const scale = makeScale();
    const bandScales = [makeBandScale()];
    const built = buildEventOnlyAssignmentPlan({
      context, scale, bandScales, userId: 'maria', instrumentId: 'voice.vocal',
    });
    if (!built.ok) throw new Error('expected plan');
    const actions: EventOnlyAssignmentActions = {
      updateBandScaleAssignments: vi.fn(async () => undefined),
      listBandScales: vi.fn(async () => bandScales),
    };
    const result = await executeEventOnlyAssignmentPlan({
      context,
      plan: built.plan,
      confirmationToken: built.plan.confirmationToken,
      scale,
      bandScales,
      actions,
    });
    expect(result).toMatchObject({
      ok: false, verified: false, writeAttempted: true, errorCode: 'verification_failed',
    });
  });
});
