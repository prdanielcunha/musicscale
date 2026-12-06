import { test, expect } from './helpers/base';
import { captureFullPage } from './helpers/visualHelper';
import { loginAsLeaderA } from './helpers/auth';
import type { Page } from '@playwright/test';

// Observe real oscillator scheduling without replacing the AudioContext, its
// state, native start/stop calls or audio graph. No microphone or live account.
async function observeNativeAudio(page: Page) {
  await page.addInitScript(() => {
    const audit = { runningStarts: 0, stops: 0 };
    const w = window as Window & {
      __stageAudioAudit?: typeof audit;
      webkitAudioContext?: typeof AudioContext;
    };
    w.__stageAudioAudit = audit;
    const Context = window.AudioContext || w.webkitAudioContext;
    if (!Context) return;
    const create = Context.prototype.createOscillator;
    Context.prototype.createOscillator = function (this: AudioContext) {
      const oscillator = create.call(this);
      const start = oscillator.start.bind(oscillator);
      const stop = oscillator.stop.bind(oscillator);
      oscillator.start = (...args: Parameters<OscillatorNode['start']>) => {
        start(...args);
        if (this.state === 'running') audit.runningStarts += 1;
      };
      oscillator.stop = (...args: Parameters<OscillatorNode['stop']>) => {
        stop(...args);
        audit.stops += 1;
      };
      return oscillator;
    };
  });
}

async function audioCounts(page: Page) {
  return page.evaluate(() => {
    const w = window as Window & {
      __stageAudioAudit?: { runningStarts: number; stops: number };
    };
    return w.__stageAudioAudit || { runningStarts: 0, stops: 0 };
  });
}

test.describe('Stage Tools browser evidence', () => {
  test('opens the stage workspace and starts/stops native metronome audio', async ({ page }, testInfo) => {
    await observeNativeAudio(page);
    await loginAsLeaderA(page);
    await page.goto('/stage-tools');
    await expect(page.locator('main').getByRole('heading', { name: 'Ferramentas de Palco', level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Abrir afinador' })).toBeVisible();
    await captureFullPage(page, testInfo, 'stage-tools-overview');

    const metro = page.locator('#ms-stage-tool-metronome');
    const start = metro.getByRole('button', { name: 'Iniciar metrônomo', exact: true });
    await start.scrollIntoViewIfNeeded();
    await expect(start).toHaveAttribute('aria-pressed', 'false');
    const bpm = metro.getByRole('slider', { name: 'Ajustar BPM' });
    await bpm.fill('120');
    await expect(bpm).toHaveValue('120');
    const signature = metro.getByRole('button', { name: '3 por compasso' });
    await signature.click();
    await expect(signature).toHaveAttribute('aria-pressed', 'true');
    const before = await audioCounts(page);
    await start.click();
    const stop = metro.getByRole('button', { name: 'Parar metrônomo', exact: true });
    await expect(stop).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await audioCounts(page)).runningStarts).toBeGreaterThan(before.runningStarts);
    await captureFullPage(page, testInfo, 'stage-metronome-playing');
    await stop.click();
    await expect(start).toHaveAttribute('aria-pressed', 'false');
    await expect(metro.getByText('Pronto para iniciar o metrônomo')).toBeVisible();
  });

  test('starts a real pad, changes key and preset, and stops output on this device', async ({ page }, testInfo) => {
    await observeNativeAudio(page);
    await loginAsLeaderA(page);
    await page.goto('/stage-tools?tool=pads');
    const pad = page.locator('#ms-stage-tool-pads');
    const output = pad.getByTestId('stage-pad-device-output');
    const play = pad.getByTestId('stage-pad-play');
    await expect(output).toHaveAttribute('aria-checked', 'true');
    await expect(play).toHaveAttribute('aria-pressed', 'false');
    await play.scrollIntoViewIfNeeded();
    await captureFullPage(page, testInfo, 'stage-pad-ready');
    const before = await audioCounts(page);
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await audioCounts(page)).runningStarts).toBeGreaterThan(before.runningStarts);

    const beforeKey = await audioCounts(page);
    await pad.getByRole('button', { name: 'Selecionar tom D', exact: true }).click();
    await expect(pad.getByTestId('stage-pad-display-key')).toHaveText('D');
    await expect.poll(async () => (await audioCounts(page)).runningStarts).toBeGreaterThan(beforeKey.runningStarts);
    const beforePreset = await audioCounts(page);
    const warm = pad.getByTestId('stage-pad-preset-warm');
    await warm.click();
    await expect(warm).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await audioCounts(page)).runningStarts).toBeGreaterThan(beforePreset.runningStarts);
    await play.scrollIntoViewIfNeeded();
    await captureFullPage(page, testInfo, 'stage-pad-playing');

    const beforeStop = await audioCounts(page);
    await output.click();
    await expect(output).toHaveAttribute('aria-checked', 'false');
    await expect(play).toBeDisabled();
    await expect(play).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(async () => (await audioCounts(page)).stops).toBeGreaterThan(beforeStop.stops);
    await captureFullPage(page, testInfo, 'stage-pad-output-disabled');
    await output.click();
    await expect(output).toHaveAttribute('aria-checked', 'true');
    await expect(play).toBeEnabled();
    await expect(play).toHaveAttribute('aria-pressed', 'false');
  });
});
