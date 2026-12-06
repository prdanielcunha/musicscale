import { afterEach, describe, expect, it, vi } from 'vitest';
import { StagePadEngine } from '../../services/stagePadEngine';
import type { CustomPadAssetRow } from '../../services/offline/database';

describe('StagePadEngine cancellation', () => {
  afterEach(() => vi.unstubAllGlobals());

  function installContext(initialState: 'suspended' | 'running') {
    let resolveResume!: () => void;
    let resolveDecode!: (buffer: AudioBuffer) => void;
    const createOscillator = vi.fn();
    const createBufferSource = vi.fn();
    const decodeAudioData = vi.fn(() => new Promise<AudioBuffer>(resolve => { resolveDecode = resolve; }));
    class AudioContextStub {
      state: 'suspended' | 'running' = initialState;
      currentTime = 0;
      destination = {};
      createGain() { return { gain: { value: 0 }, connect: vi.fn() }; }
      createDynamicsCompressor() {
        return { threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 },
          attack: { value: 0 }, release: { value: 0 }, connect: vi.fn() };
      }
      createOscillator = createOscillator;
      createBufferSource = createBufferSource;
      decodeAudioData = decodeAudioData;
      resume() {
        return new Promise<void>(resolve => {
          resolveResume = () => { this.state = 'running'; resolve(); };
        });
      }
    }
    vi.stubGlobal('AudioContext', AudioContextStub);
    return { createOscillator, createBufferSource, decodeAudioData,
      resume: () => resolveResume(),
      decode: () => resolveDecode({ duration: 1 } as AudioBuffer),
    };
  }

  it('does not create a synth voice when stopped during audio unlock', async () => {
    const audio = installContext('suspended');
    const engine = new StagePadEngine();
    const pending = engine.start('C');
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    engine.stop();
    audio.resume();
    await rejected;
    expect(audio.createOscillator).not.toHaveBeenCalled();
    expect(engine.isPlaying()).toBe(false);
  });

  it('does not create a custom voice after a stop during sample decoding', async () => {
    const audio = installContext('running');
    const engine = new StagePadEngine();
    const asset = { id: 'test', updatedAt: 1, size: 4, baseKey: 'C',
      blob: { arrayBuffer: async () => new ArrayBuffer(4) },
    } as unknown as CustomPadAssetRow;
    const pending = engine.start('C', 'custom', asset);
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(audio.decodeAudioData).toHaveBeenCalled());
    engine.stop();
    audio.decode();
    await rejected;
    expect(audio.createBufferSource).not.toHaveBeenCalled();
    expect(engine.isPlaying()).toBe(false);
  });
});
