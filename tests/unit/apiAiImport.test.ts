import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../../server';

vi.hoisted(() => {
  process.env.VERCEL = 'true';
});

// Create a state object that we can mutate in tests.
// The AI contract is metadata-only: the deterministic parser owns chords/lyrics.
const nestAiMockState = vi.hoisted(() => ({
  text: JSON.stringify({
    capitalizedTitle: "Test Song",
    capitalizedArtist: "Test Artist",
    originalKey: "F#",
    sections: ["Intro", "Verso"]
  })
}));

// Mock dependencies
vi.mock('../../services/server/nestAiProxy', () => ({
  createMusicScaleNestAiClient: vi.fn(() => ({
    run: vi.fn().mockImplementation(async () => ({
      requestId: 'test-nestai-request',
      task: 'musicscale.song.import.enrich',
      version: 1,
      result: JSON.parse(nestAiMockState.text),
      meta: { providerClass: 'free', cached: false, fallbackUsed: false, retries: 0 },
    })),
  })),
  normalizeNestAiLocale: vi.fn(() => 'pt-BR'),
  nestAiHttpStatus: vi.fn(() => 503),
}));

vi.mock('../../services/server/aiRequestSecurity', async () => {
  const actual = await vi.importActual('../../services/server/aiRequestSecurity') as any;
  return {
    ...actual,
    authorizeAiRequest: vi.fn().mockResolvedValue({
      ok: true,
      context: { uid: 'test-uid' }
    })
  };
});

vi.mock('../../services/firebaseAdmin', async () => {
  const actual = await vi.importActual('../../services/firebaseAdmin') as any;
  return {
    ...actual,
    adminAuth: {
      verifyIdToken: vi.fn().mockResolvedValue({
        uid: 'test-uid',
        email: 'test@example.com'
      })
    },
    adminDb: {
      collection: vi.fn().mockReturnThis(),
      doc: vi.fn().mockReturnThis(),
      get: vi.fn().mockResolvedValue({
        exists: true,
        data: () => ({ role: 'ecosystem_owner', organizationId: 'test-org' })
      })
    }
  };
});

const canonicalFSharpInput = `Tom: F#\nCapotraste: 2\nForma dos acordes no tom de E\n\n[Intro]\nE  B/D#  C#m  A\n\n[Verso]\nE\nHello world\nB/D#\nAnother line`;

describe('AI Import API Backend Normalization', () => {
  beforeEach(() => {
    // Reset mock state to the metadata-only contract.
    nestAiMockState.text = JSON.stringify({
      capitalizedTitle: "Test Song",
      capitalizedArtist: "Test Artist",
      originalKey: "F#",
      sections: ["Intro", "Verso"]
    });
  });

  it('should process the request and preserve provenance metadata', async () => {
    const res = await request(app)
      .post('/api/ai-import')
      .set('Authorization', 'Bearer fake-token')
      .send({
        rawText: canonicalFSharpInput,
        orgId: 'test-org',
        userId: 'test-uid'
      });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);

    // Validate metadata in song
    expect(res.body.song.metadata).toBeDefined();
    expect(res.body.song.metadata.declaredKey).toBe("F#");
    expect(res.body.song.metadata.shapeKey).toBe("E");
    expect(res.body.song.metadata.capo).toBe(2);
    expect(res.body.song.metadata.transpositionSemitones).toBe(2);
    expect(res.body.song.metadata.normalizedToConcertKey).toBe(false);
    expect(res.body.song.metadata.chordContentKey).toBe("E");
    expect(res.body.song.metadata.chordContentKeyValidationStatus).toBe("MATCH");

    // Validate metadata in result
    expect(res.body.result.metadata).toBeDefined();
    expect(res.body.result.metadata.declaredKey).toBe("F#");
    expect(res.body.result.metadata.shapeKey).toBe("E");
    expect(res.body.result.metadata.capo).toBe(2);
    expect(res.body.result.metadata.transpositionSemitones).toBe(2);
    expect(res.body.result.metadata.normalizedToConcertKey).toBe(false);
    expect(res.body.result.metadata.chordContentKey).toBe("E");
    expect(res.body.result.metadata.chordContentKeyValidationStatus).toBe("MATCH");

    // Validate keys and canonical body
    expect(res.body.song.key).toBe("E");
    expect(res.body.song.originalKey).toBe("F#");
    expect(res.body.song.selectedKey).toBe("E");
    expect(res.body.song.chords).toContain('E  B/D#  C#m  A');
    expect(res.body.song.lyrics).toContain('Hello world');
  });

  it('should ignore a conflicting AI chart body and keep the deterministic chart authoritative', async () => {
    // Deliberately emulate a legacy/malicious model response that tries to replace
    // the body with chords in another key. The server must ignore these fields.
    nestAiMockState.text = JSON.stringify({
      capitalizedTitle: "Test Song",
      capitalizedArtist: "Test Artist",
      originalKey: "F#",
      cleanChords: "[Intro] G  D/F#  Em  C",
      cleanLyrics: "Fabricated AI lyric",
      sections: ["Intro"]
    });

    const res = await request(app)
      .post('/api/ai-import')
      .set('Authorization', 'Bearer fake-token')
      .send({
        rawText: canonicalFSharpInput,
        orgId: 'test-org',
        userId: 'test-uid'
      });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.song.metadata.chordContentKeyValidationStatus).toBe("MATCH");
    expect(res.body.song.metadata.chordContentKey).toBe("E");
    expect(res.body.song.chords).not.toContain("[Intro] G  D/F#  Em  C");
    expect(res.body.song.lyrics).not.toContain("Fabricated AI lyric");
    expect(res.body.song.chords).toContain('E  B/D#  C#m  A');
    expect(res.body.song.lyrics).toContain('Hello world');
  });

  it('should return INDETERMINATE when deterministic key evidence is genuinely insufficient', async () => {
    nestAiMockState.text = JSON.stringify({
      capitalizedTitle: "Test Song",
      capitalizedArtist: "Test Artist",
      originalKey: "C",
      cleanChords: "[Intro] F  G",
      cleanLyrics: "This legacy AI body must be ignored",
      sections: ["Intro", "Verso"]
    });

    // Two physical chord tokens are intentionally insufficient for a confident
    // key confirmation after capo normalization, while the lyric keeps the
    // document valid as a real song import.
    const inputText = `Tom: C\nCapotraste: 5\nForma dos acordes no tom de G\n\n[Intro]\nG  D\n\n[Verso]\nUma canção de teste`;

    const res = await request(app)
      .post('/api/ai-import')
      .set('Authorization', 'Bearer fake-token')
      .send({
        rawText: inputText,
        orgId: 'test-org',
        userId: 'test-uid'
      });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);

    // Validate metadata in song
    expect(res.body.song.metadata.declaredKey).toBe("C");
    expect(res.body.song.metadata.shapeKey).toBe("G");
    expect(res.body.song.metadata.capo).toBe(5);
    expect(res.body.song.metadata.transpositionSemitones).toBe(5);
    expect(res.body.song.metadata.normalizedToConcertKey).toBe(false);
    expect(res.body.song.metadata.chordContentKeyValidationStatus).toBe("INDETERMINATE");
    expect(res.body.song.metadata.chordContentKey).toBeUndefined();

    // Validate metadata in result
    expect(res.body.result.metadata.declaredKey).toBe("C");
    expect(res.body.result.metadata.shapeKey).toBe("G");
    expect(res.body.result.metadata.capo).toBe(5);
    expect(res.body.result.metadata.transpositionSemitones).toBe(5);
    expect(res.body.result.metadata.normalizedToConcertKey).toBe(false);
    expect(res.body.result.metadata.chordContentKeyValidationStatus).toBe("INDETERMINATE");
    expect(res.body.result.metadata.chordContentKey).toBeUndefined();

    expect(res.body.song.chords).not.toContain('[Intro] F  G');
    expect(res.body.song.lyrics).not.toContain('This legacy AI body must be ignored');

    // Check warnings
    expect(Array.isArray(res.body.result.warnings)).toBe(true);
    expect(res.body.result.warnings.includes("Confira o tom da cifra com capotraste antes de salvar.")).toBe(true);
  });

  it('preserves Em-shaped chords when the source declares Fm at capo 1', async () => {
    const rawText = `500 Graus
Cassiane
Tom: Fm (com forma de Em)
Capotraste: 1ª casa

[Intro] C#m  F#m/C#  C#m  F#m/C#  C#m
Em  G#  Em  G#  Em

[Primeira Parte]
Em
Uma chuva diferente
D
Agora está se formando no céu
Em
Temporal de bênção e poder
B7
Quinhentos graus de puro fogo santo e poder`;
    const res = await request(app)
      .post('/api/ai-import')
      .set('Authorization', 'Bearer fake-token')
      .send({ rawText, orgId: 'test-org', userId: 'test-uid' });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.song.originalKey).toBe('Fm');
    expect(res.body.song.selectedKey).toBe('Em');
    expect(res.body.song.key).toBe('Em');
    expect(res.body.song.metadata.capo).toBe(1);
    expect(res.body.song.metadata.shapeKey).toBe('Em');
    expect(res.body.song.metadata.normalizedToConcertKey).toBe(false);
    expect(res.body.song.chords).toContain('C#m');
    expect(res.body.song.chords).toContain('Em');
    expect(res.body.song.chords).toContain('B7');
    expect(res.body.song.chords).not.toContain('Ebm');
    const { transposeChordDocument } = await import('../../utils/chordEngine');
    const shifted = transposeChordDocument(res.body.song.chords, 'Em', 'Gm');
    expect(shifted.chords).toContain('Gm');
    expect(shifted.chords).toContain('F');
    expect(shifted.chords).toContain('D7');
    expect(shifted.chords).toContain('Uma chuva diferente');
  });

  it('should split concatenated title and artist when evident, and use explicit values when provided', async () => {
    nestAiMockState.text = JSON.stringify({
      capitalizedTitle: "Toda Terra",
      capitalizedArtist: "Gabriela Rocha",
      originalKey: "E",
      sections: ["Intro", "Verso"]
    });

    const inputText = `Toda TerraGabriela Rocha\nTom: E\n[Intro]\nE  B  C#m  A\n\n[Verso]\nToda Terra canta ao Senhor`;

    // First, test without explicit title/artist
    const res1 = await request(app)
      .post('/api/ai-import')
      .set('Authorization', 'Bearer fake-token')
      .send({
        rawText: inputText,
        orgId: 'test-org',
        userId: 'test-uid'
      });

    expect(res1.status).toBe(200);
    expect(res1.body.ok).toBe(true);
    expect(res1.body.song.title).toBe("Toda Terra");
    expect(res1.body.song.artist).toBe("Gabriela Rocha");
    expect(res1.body.result.title).toBe("Toda Terra");
    expect(res1.body.result.artist).toBe("Gabriela Rocha");
    expect(res1.body.song.lyrics).toContain('Toda Terra canta ao Senhor');

    // Second, test WITH explicit title/artist overriding AI
    const res2 = await request(app)
      .post('/api/ai-import')
      .set('Authorization', 'Bearer fake-token')
      .send({
        rawText: inputText,
        title: "Explicit Title",
        artist: "Explicit Artist",
        orgId: 'test-org',
        userId: 'test-uid'
      });

    expect(res2.status).toBe(200);
    expect(res2.body.ok).toBe(true);
    expect(res2.body.song.title).toBe("Explicit Title");
    expect(res2.body.song.artist).toBe("Explicit Artist");
    expect(res2.body.result.title).toBe("Explicit Title");
    expect(res2.body.result.artist).toBe("Explicit Artist");
  });
});
