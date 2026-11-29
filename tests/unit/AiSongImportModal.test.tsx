import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import AiSongImportModal, { mergeAiImportResponse } from '../../components/songs/AiSongImportModal';

// Mock contexts
vi.mock('../../contexts/ApiContext', () => ({  useApi: () => ({})}));
vi.mock('../../contexts/AuthContext', () => ({  useAuth: () => ({    userProfile: { uid: 'user1' },    permissions: { manageSongs: true },    organization: { id: 'org1' }  })}));
vi.mock('../../contexts/MusicDataContext', () => ({  useMusic: () => ({ refreshData: vi.fn(), songs: [] })}));
vi.mock('../../hooks/useEcosystemAdmin', () => ({  useEcosystemAdmin: () => ({ isEcosystemAdmin: false })}));
vi.mock('../../contexts/ToastContext', () => ({  useToast: () => ({ success: vi.fn(), error: vi.fn(), feedbackToast: vi.fn() })}));
vi.mock('../../contexts/ModalContext', () => ({  useModals: () => ({ openFeedback: vi.fn() })}));
vi.mock('../../hooks/useMusicScaleEntitlements', () => ({  useMusicScaleFeature: () => true}));
vi.mock('../../services/nestAiBrowser', () => ({
  nestAiProtectedHeaders: vi.fn().mockResolvedValue({
    'Content-Type': 'application/json',
    Authorization: 'Bearer test-token',
    'x-firebase-appcheck': 'test-app-check',
  }),
}));

// Mock components that might be problematic in tests
vi.mock('../common/Modal', () => ({  default: ({ children }: any) => <div>{children}</div>}));
vi.mock('./DuplicateSongModal', () => ({  DuplicateSongModal: () => <div data-testid="duplicate-modal" />}));

// Mock translations
vi.mock('react-i18next', () => ({  useTranslation: () => ({    t: (key: string, fallback: string) => fallback  })}));

describe('AiSongImportModal Fixes', () => {
  it('does not render URL input and does not render SOURCE_BLOCKED or assisted_paste', () => {
    render(<AiSongImportModal isOpen={true} onClose={() => {}} />);
    // URL input should not exist
    expect(screen.queryByLabelText(/URL/i)).toBeNull();
    expect(screen.queryByPlaceholderText(/https/i)).toBeNull();
    // No "SOURCE_BLOCKED" mention in the document
    expect(screen.queryByText(/SOURCE_BLOCKED/i)).toBeNull();
  });

  it('shows error if rawText is empty and prevents backend call', () => {
    render(<AiSongImportModal isOpen={true} onClose={() => {}} />);
    const button = screen.getByText('Processar com IA');
    fireEvent.click(button);
    // Shows visible error message
    expect(screen.getByText('Cole a letra ou cifra para continuar.')).toBeDefined();
    // Ensure the textarea is focused
    const textarea = screen.getByPlaceholderText('Cole aqui a letra, a cifra ou o conteúdo completo da música...');
    expect(document.activeElement).toBe(textarea);
  });

  it('correctly merges AI import response when song has no metadata', () => {
    const mockData = {
      song: {
        title: "Test Song",
        artist: "Test Artist",
        key: "F#",
        chords: "F# C#/E# D#m B"
      },
      result: {
        metadata: {
          declaredKey: "F#",
          shapeKey: "E",
          capo: 2,
          transpositionSemitones: 2,
          normalizedToConcertKey: true,
          chordContentKey: "F#"
        }
      }
    };

    const merged = mergeAiImportResponse(mockData) as any;
    expect(merged.title).toBe("Test Song");
    expect(merged.artist).toBe("Test Artist");
    
    expect(merged.metadata).toBeDefined();
    expect(merged.metadata.declaredKey).toBe("F#");
    expect(merged.metadata.shapeKey).toBe("E");
    expect(merged.metadata.capo).toBe(2);
    expect(merged.metadata.transpositionSemitones).toBe(2);
    expect(merged.metadata.normalizedToConcertKey).toBe(true);
    expect(merged.metadata.chordContentKey).toBe("F#");
  });

  it('correctly overrides specific metadata fields from song', () => {
    const mockData = {
      song: {
        metadata: {
          chordContentKey: "F#"
        }
      },
      result: {
        metadata: {
          declaredKey: "F#",
          shapeKey: "E",
          capo: 2,
          transpositionSemitones: 2,
          normalizedToConcertKey: true,
          chordContentKey: "E"
        }
      }
    };

    const merged = mergeAiImportResponse(mockData) as any;
    expect(merged.metadata).toBeDefined();
    expect(merged.metadata.declaredKey).toBe("F#");
    expect(merged.metadata.shapeKey).toBe("E");
    expect(merged.metadata.capo).toBe(2);
    expect(merged.metadata.transpositionSemitones).toBe(2);
    expect(merged.metadata.normalizedToConcertKey).toBe(true);
    expect(merged.metadata.chordContentKey).toBe("F#");
  });

  it('handles defensive inputs correctly', () => {
    expect(mergeAiImportResponse(null)).toBeNull();

    const defensiveData = {
      song: "invalid",
      result: []
    };
    
    const merged1 = mergeAiImportResponse(defensiveData) as any;
    expect(merged1).toBeDefined();
    expect(Object.keys(merged1).every(k => isNaN(Number(k)))).toBe(true);
    expect(merged1.metadata).toEqual({});

    const stringMetadataData = {
      song: { metadata: "invalid string metadata" },
      result: { metadata: ["invalid", "array", "metadata"] }
    };
    const merged2 = mergeAiImportResponse(stringMetadataData) as any;
    expect(merged2.metadata).toEqual({});
  });

  describe('Transposition and Normalization', () => {
    beforeEach(() => {
       global.fetch = vi.fn();
    });

    it('sets initial physical chord key correctly and separates title/artist', async () => {
      const mockResponse = {
        ok: true,
        song: {
          title: "Toda Terra",
          artist: "Gabriela Rocha",
          originalKey: "E",
          chords: "[Intro] E\n\n[Primeira Parte]\nE\nEu ouvi uma vez\nE7M\nEu li no Teu Livro\nA\nO que o Senhor fez\nA7M\nFaz mais uma vez",
          metadata: {
            chordContentKey: "E",
            chordContentKeyValidationStatus: "MATCH"
          }
        },
        result: {}
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        headers: { get: () => "application/json" },
        json: async () => mockResponse
      });

      render(<AiSongImportModal isOpen={true} onClose={() => {}} />);
      
      // Paste something and click process
      const textarea = screen.getByPlaceholderText('Cole aqui a letra, a cifra ou o conteúdo completo da música...');
      fireEvent.change(textarea, { target: { value: 'some content' } });
      fireEvent.click(screen.getByText('Processar com IA'));

      // Wait for preview step
      const applyBtn = await screen.findByText('Aplicar tom');
      expect(applyBtn).toBeDefined();

      // Check title and artist inputs
      const titleInput = screen.getByDisplayValue("Toda Terra");
      expect(titleInput).toBeDefined();
      const artistInput = screen.getByDisplayValue("Gabriela Rocha");
      expect(artistInput).toBeDefined();

      // Check keys
      const eSpans = screen.getAllByText("E", { selector: 'span.font-bold.text-slate-500' });
      expect(eSpans.length).toBeGreaterThan(0);

      // Change target key without applying
      const selectTarget = screen.getByRole('combobox', { name: "Tom para tocar" });
      fireEvent.change(selectTarget, { target: { value: 'G' } });
      
      // Chords should remain E before apply
      const initialChordsTextarea = screen.getByDisplayValue(/\[Intro\] E/i);
      expect(initialChordsTextarea).toBeDefined();

      console.log("CHORDS BEFORE APPLY:", (initialChordsTextarea as HTMLTextAreaElement).value);
      
      const currentChordKeySpan = screen.getAllByText("E", { selector: 'span.font-bold.text-slate-500' });
      console.log("current chord key span:", currentChordKeySpan.map(s => s.textContent));

      // Now apply
      fireEvent.click(applyBtn);

      // Wait for chords to change
      await waitFor(() => {
        const textboxes = screen.getAllByRole('textbox');
        const chordsBox = textboxes.find(t => (t as HTMLTextAreaElement).value.includes('[Intro]\nG'));
        if (!chordsBox) {
           console.log("CURRENT CHORDS:", (textboxes[textboxes.length-1] as HTMLTextAreaElement).value);
        }
        expect(chordsBox).toBeDefined();
      });

      // Find again to perform assertions
      const textboxes = screen.getAllByRole('textbox');
      const chordsTextarea = textboxes.find(t => (t as HTMLTextAreaElement).value.includes('[Intro]\nG')) as HTMLTextAreaElement;
      
      expect(chordsTextarea.value).toContain("\nG\nEu ouvi uma vez");
      expect((chordsTextarea as HTMLTextAreaElement).value).toContain("\nG7M\nEu li no Teu Livro");
      expect((chordsTextarea as HTMLTextAreaElement).value).toContain("\nC\nO que o Senhor fez");

      // Success message should appear only once (aria-live polite)
      const successMsgs = screen.getAllByText(/A cifra foi atualizada de/i);
      expect(successMsgs.length).toBe(1);

      // Current chord key should now be G
      const gSpans = screen.getAllByText("G");
      expect(gSpans.length).toBeGreaterThan(0);
    });

    it('offers only minor keys for Em capo notation and does not transpose Em to itself', async () => {
      const source = `[Intro] Em C G D
[Primeira Parte]
Em
Uma chuva diferente
D
Agora está se formando no céu`;
      (global.fetch as any).mockResolvedValue({
        ok: true,
        headers: { get: () => "application/json" },
        json: async () => ({
          ok: true,
          song: {
            title: "500 Graus", artist: "Cassiane", originalKey: "Fm", selectedKey: "Em", chords: source,
            metadata: { declaredKey: "Fm", shapeKey: "Em", capo: 1, normalizedToConcertKey: false,
              chordContentKey: "Em", chordContentKeyValidationStatus: "MATCH" }
          }
        })
      });
      render(<AiSongImportModal isOpen={true} onClose={() => {}} />);
      fireEvent.change(screen.getByPlaceholderText('Cole aqui a letra, a cifra ou o conteúdo completo da música...'), { target: { value: 'chords ' + source } });
      fireEvent.click(screen.getByText('Processar com IA'));
      const selectTarget = await screen.findByRole('combobox', { name: "Tom para tocar" }) as HTMLSelectElement;
      const options = Array.from(selectTarget.options).filter(option => option.value);
      expect(options).toHaveLength(12);
      expect(options.every(option => option.value.endsWith('m'))).toBe(true);
      expect(selectTarget.value).toBe('Em');
      // Compare the actual preview body before/after the no-op, because the
      // import normalizer may split [Intro] from chord tokens on its own line.
      const displayedChordBody = () => Array.from(document.querySelectorAll('textarea'))
        .map(field => field.value)
        .find(value => value.includes('[Intro]') && value.includes('Em'));
      const beforeNoOp = displayedChordBody();
      expect(beforeNoOp).toContain('Uma chuva diferente');
      fireEvent.click(screen.getByText('Aplicar tom'));
      expect(await screen.findByText('A cifra já está neste tom.')).toBeDefined();
      expect(displayedChordBody()).toBe(beforeNoOp);
    });

    it('does not transpose if no chords are present and does not change state', async () => {
       const mockResponse = {
        ok: true,
        song: {
          title: "Toda Terra",
          originalKey: "E",
          chords: "No chords here",
          metadata: { chordContentKey: "E" }
        },
        result: {}
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        headers: { get: () => "application/json" },
        json: async () => mockResponse
      });

      render(<AiSongImportModal isOpen={true} onClose={() => {}} />);
      fireEvent.change(screen.getByPlaceholderText('Cole aqui a letra, a cifra ou o conteúdo completo da música...'), { target: { value: 'some content' } });
      fireEvent.click(screen.getByText('Processar com IA'));

      const applyBtn = await screen.findByText('Aplicar tom');
      const selectTarget = screen.getByRole('combobox', { name: "Tom para tocar" });
      fireEvent.change(selectTarget, { target: { value: 'G' } });
      
      fireEvent.click(applyBtn);

      const errorMsg = await screen.findByText("Não há acordes para transpor.");
      expect(errorMsg).toBeDefined();

      // Chords remain the same
      const chordsTextareaNoChords = screen.getByDisplayValue("No chords here");
      expect(chordsTextareaNoChords).toBeDefined();
    });
  });
});

  describe('Paste Identity Recovery', () => {
    beforeEach(() => {
       global.fetch = vi.fn();
    });

    it('repairs the CifraClub mobile clipboard before the AI button is pressed', async () => {
      render(<AiSongImportModal isOpen={true} onClose={() => {}} />);
      const textarea = screen.getByPlaceholderText(
        'Cole aqui a letra, a cifra ou o conteúdo completo da música...',
      ) as HTMLTextAreaElement;
      const corrupted = `[Intro] G#m7  E9  B\n">F#4\n\n[Primeira Parte]\n\n">F#4\n\n[Primeira Parte]\n\nG#m7\n    Deus de Abraão\n">E9\n    Deus de Abraão`;
      const pasteEvent = new Event('paste', { bubbles: true }) as any;
      pasteEvent.clipboardData = {
        getData: (type: string) => type === 'text/plain' ? corrupted : '',
      };
      Object.assign(pasteEvent, { preventDefault: vi.fn() });

      fireEvent(textarea, pasteEvent);

      await waitFor(() => {
        expect(textarea.value).not.toContain('">');
        expect(textarea.value.match(/\[Primeira Parte\]/g)).toHaveLength(1);
        expect(textarea.value.match(/Deus de Abraão/g)).toHaveLength(1);
        expect(textarea.value).toContain('G#m7    E9\n    Deus de Abraão');
      });
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('preserves rich clipboard chord columns before the AI button is pressed', async () => {
      render(<AiSongImportModal isOpen={true} onClose={() => {}} />);
      const textarea = screen.getByPlaceholderText(
        'Cole aqui a letra, a cifra ou o conteúdo completo da música...',
      ) as HTMLTextAreaElement;
      const corrupted = `[Primeira Parte]\nG#m7\n    Deus de Abraão\n">E9\n    Deus de Abraão\nSei que nunca quebrará\n">B\nSei que nunca quebrará`;
      const exactChart = `[Primeira Parte]\n\nG#m7             E9\n    Deus de Abraão\n                     B\nSei que nunca quebrará`;
      const pasteEvent = new Event('paste', { bubbles: true }) as any;
      pasteEvent.clipboardData = {
        getData: (type: string) => {
          if (type === 'text/plain') return corrupted;
          if (type === 'text/html') return `<pre>${exactChart}</pre>`;
          return '';
        },
      };
      Object.assign(pasteEvent, { preventDefault: vi.fn() });

      fireEvent(textarea, pasteEvent);

      await waitFor(() => {
        expect(textarea.value).toContain('G#m7             E9\n    Deus de Abraão');
        expect(textarea.value).not.toContain('G#m7    E9');
      });
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('reads rich HTML when the dedicated clipboard button is used', async () => {
      const originalClipboard = navigator.clipboard;
      const corrupted = `[Verso]\nAm7\nGrace will lead me home\n">F/C\nGrace will lead me home`;
      const exactChart = `[Verso]\n\nAm7                 F/C\nGrace will lead me home\n       G/B\nI will follow`;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          read: vi.fn().mockResolvedValue([{
            types: ['text/plain', 'text/html'],
            getType: vi.fn(async (type: string) => ({
              text: async () => type === 'text/html' ? `<pre>${exactChart}</pre>` : corrupted,
            })),
          }]),
          readText: vi.fn().mockResolvedValue(corrupted),
        },
      });

      try {
        render(<AiSongImportModal isOpen={true} onClose={() => {}} />);
        fireEvent.click(screen.getByText('Colar da área de transferência'));
        const textarea = screen.getByPlaceholderText(
          'Cole aqui a letra, a cifra ou o conteúdo completo da música...',
        ) as HTMLTextAreaElement;

        await waitFor(() => {
          expect(textarea.value).toContain('Am7                 F/C\nGrace will lead me home');
          expect(textarea.value).toContain('       G/B\nI will follow');
        });
      } finally {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: originalClipboard,
        });
      }
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('should recover title and artist from HTML and fill the form', async () => {
      render(<AiSongImportModal isOpen={true} onClose={() => {}} />);
      
      const textarea = screen.getByPlaceholderText('Cole aqui a letra, a cifra ou o conteúdo completo da música...');
      
      const htmlFixture = `
        <article>
          <header>
            <h1>Toda Terra</h1>
            <a href="/gabriela-rocha/">Gabriela Rocha</a>
          </header>
          <div>Tom: E</div>
        </article>
      `;
      const plainText = `Toda TerraGabriela Rocha\nTom: E\n[Intro] E`;

      // Mock paste event
      const pasteEvent = new Event('paste', { bubbles: true }) as any;
      pasteEvent.clipboardData = {
        getData: (type: string) => {
          if (type === 'text/plain') return plainText;
          if (type === 'text/html') return htmlFixture;
          return '';
        }
      };
      
      Object.assign(pasteEvent, { preventDefault: vi.fn() });
      
      fireEvent(textarea, pasteEvent);
      
      await waitFor(() => {
         expect((textarea as HTMLTextAreaElement).value).toContain('Toda Terra\nGabriela Rocha');
      });
      
      (global.fetch as any).mockResolvedValue({
        ok: true,
        headers: { get: () => "application/json" },
        json: async () => ({ song: {}, result: {} })
      });

      const button = screen.getByText('Processar com IA');
      fireEvent.click(button);
      
      await waitFor(() => {
         expect((global.fetch as any).mock.calls.length).toBeGreaterThan(0);
      });
      
      const fetchCall = (global.fetch as any).mock.calls[0];
      const fetchBody = JSON.parse(fetchCall[1].body);
      
      expect(fetchBody.title).toBe('Toda Terra');
      expect(fetchBody.artist).toBe('Gabriela Rocha');
      expect(fetchBody.rawText).toContain('Toda Terra\nGabriela Rocha\nTom: E');
    });
    
    it('should not overwrite manual values with pasted identity', async () => {
      render(<AiSongImportModal isOpen={true} onClose={() => {}} />);
      
      const titleInput = screen.getByLabelText('Título') as HTMLInputElement;
      const artistInput = screen.getByLabelText('Artista') as HTMLInputElement;
      const textarea = screen.getByPlaceholderText('Cole aqui a letra, a cifra ou o conteúdo completo da música...') as HTMLTextAreaElement;
      
      fireEvent.change(titleInput, { target: { value: 'Título Corrigido' } });
      fireEvent.change(artistInput, { target: { value: 'Artista Corrigido' } });

      const htmlFixture = `
        <article>
          <header>
            <h1>Toda Terra</h1>
            <a href="/art/gabriela-rocha/">Gabriela Rocha</a>
          </header>
          <div>Tom: E</div>
          <pre>[Intro] E</pre>
        </article>
      `;
      const plainText = `Toda TerraGabriela Rocha\nTom: E\n[Intro] E`;

      const pasteEvent = new Event('paste', { bubbles: true }) as any;
      pasteEvent.clipboardData = {
        getData: (type: string) => type === 'text/plain' ? plainText : htmlFixture
      };
      
      textarea.selectionStart = 0;
      textarea.selectionEnd = 0;
      Object.assign(pasteEvent, { preventDefault: vi.fn() });
      fireEvent(textarea, pasteEvent);
      
      await waitFor(() => {
         expect(textarea.value).toContain('Toda Terra');
         expect(textarea.value).toContain('Gabriela Rocha');
         expect(textarea.value).toContain('Tom: E');
         expect(textarea.value).toContain('[Intro] E');
      });

      (global.fetch as any).mockResolvedValue({
        ok: true,
        headers: { get: () => "application/json" },
        json: async () => ({ song: {}, result: {} })
      });

      fireEvent.click(screen.getByText('Processar com IA'));
      
      await waitFor(() => {
         expect((global.fetch as any).mock.calls.length).toBeGreaterThan(0);
      });
      
      const fetchCall = (global.fetch as any).mock.calls[0];
      const fetchBody = JSON.parse(fetchCall[1].body);
      
      expect(fetchBody.title).toBe('Título Corrigido');
      expect(fetchBody.artist).toBe('Artista Corrigido');
      expect(fetchBody.rawText).toContain('Toda Terra\nGabriela Rocha\nTom: E\n[Intro] E');
    });
  });
