import { describe, it, expect, vi, afterEach } from 'vitest';
vi.mock('../../services/nestAiBrowser', () => ({ nestAiProtectedHeaders: async () => ({ authorization: 'Bearer test-user', 'x-firebase-appcheck': 'test-appcheck', 'content-type': 'application/json' }) }));
import { requestChordRepair } from '../../services/chordRepairClient';
const input = { organizationId: 'org1', chords: 'C G Am F', instructions: 'Review key and capo' };
afterEach(() => vi.unstubAllGlobals());
describe('chord repair App Check regression', () => {
  it('sends both identity and App Check and returns only a valid draft', async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ fixedChords: 'C G Am F' }) });
    vi.stubGlobal('fetch', fetcher);
    expect(await requestChordRepair(input)).toBe('C G Am F');
    expect(fetcher).toHaveBeenCalledWith('/api/fix-chords', expect.objectContaining({ headers: expect.objectContaining({ authorization: 'Bearer test-user', 'x-firebase-appcheck': 'test-appcheck' }), body: JSON.stringify(input) }));
  });
  it('accepts harmony changes while preserving sung lines and inline chords', async () => {
    const source = '[Refrão]\n[C]Cantamos juntos\nG\nUma nova canção';
    const candidate = '[Refrão]\n[D]Cantamos juntos\nA\nUma nova canção';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ fixedChords: candidate }) }));
    expect(await requestChordRepair({ ...input, chords: source })).toBe(candidate);
  });
  it.each([
    '[Refrão]\nC\nCantamos juntos\nG\nUma nova canção',
    '[Refrão]\nC\nUma nova canção\nG\nCantamos juntos\nF\nCantamos juntos',
    '[Refrão]\nC\nCantamos juntos\nG\nCantamos juntos\nF\nUma letra inventada',
  ])('rejects lost repetitions, reordered or altered lyrics', async candidate => {
    const source = '[Refrão]\nC\nCantamos juntos\nG\nCantamos juntos\nF\nUma nova canção';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ fixedChords: candidate }) }));
    await expect(requestChordRepair({ ...input, chords: source })).rejects.toThrow('aiIntegrityError');
  });
  it('rejects a repair that retains vocals but removes harmonic tokens in a section', async () => {
    const source = '[Verso]\nC G\nCantamos juntos\n[Refrão]\nAm F\nUma nova canção';
    const candidate = '[Verso]\nD G Am F\nCantamos juntos\n[Refrão]\nUma nova canção';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ fixedChords: candidate }) }));
    await expect(requestChordRepair({ ...input, chords: source })).rejects.toThrow('aiIntegrityError');
  });
  it('rejects lost tablature and section content', async () => {
    const source = '[Solo]\nC G\ne|--3-5--|\n[Refrão]\nCantamos juntos';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ fixedChords: '[Solo]\nC G\n[Refrão]\nCantamos juntos' }) }));
    await expect(requestChordRepair({ ...input, chords: source })).rejects.toThrow('aiIntegrityError');
  });
  it.each([[429, 'aiLimitError'], [401, 'aiAccessError'], [403, 'aiAccessError'], [503, 'aiFixError']])('handles HTTP %i', async (status, code) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status }));
    await expect(requestChordRepair(input)).rejects.toThrow(code as string);
  });
  it.each([null, '', {}, { fixedChords: '' }])('rejects invalid responses without saving', async data => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => data }));
    await expect(requestChordRepair(input)).rejects.toThrow();
  });
});
