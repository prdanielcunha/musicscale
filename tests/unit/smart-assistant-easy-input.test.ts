import { describe, expect, it } from 'vitest';
import {
  analyzePastedText,
  MAX_PASTED_TEXT_LENGTH,
  MAX_SCREENSHOT_BYTES,
  problemOptionsForRoute,
  summarizeCombinedInput,
  validateScreenshot,
} from '../../lib/smartAssistant/easyInput';
import { buildHumanHandoffPacket } from '../../lib/smartAssistant/engine';

describe('smart assistant easy input', () => {
  it('orders problem options by the current screen without requiring writing', () => {
    expect(problemOptionsForRoute('/scales')[0]).toBe('vocal_missing');
    expect(problemOptionsForRoute('/songs')[0]).toBe('songs');
    expect(problemOptionsForRoute('/users')[0]).toBe('invite');
    expect(problemOptionsForRoute('/plans')[0]).toBe('plan');
    expect(problemOptionsForRoute('/unknown')).toContain('other');
  });

  it('classifies pasted content and masks email and phone in previews', () => {
    const error = analyzePastedText('Erro: permissão negada para maria.silva@example.com');
    expect(error.kind).toBe('error_message');
    expect(error.maskedPreview).not.toContain('maria.silva@example.com');

    const contact = analyzePastedText('Fala comigo em +55 43 99999-1234');
    expect(contact.kind).toBe('email_or_phone');
    expect(contact.maskedPreview).not.toContain('99999');
    expect(contact.maskedPreview).toContain('1234');

    expect(analyzePastedText('https://example.com/convite').kind).toBe('link');
    expect(analyzePastedText('Maria Silva').kind).toBe('person_name');
  });

  it('detects chord charts and suggests the repertoire sector', () => {
    const analysis = analyzePastedText('[C] Santo [G] santo\n[Am] Deus [F] forte');
    expect(analysis.kind).toBe('chord_chart');
    expect(analysis.suggestedProblem).toBe('songs');
  });

  it('limits very long pasted text without losing the beginning', () => {
    const analysis = analyzePastedText(`Maria não aparece como vocal ${'x'.repeat(MAX_PASTED_TEXT_LENGTH + 500)}`);
    expect(analysis.truncated).toBe(true);
    expect(analysis.cleanedText.length).toBeLessThanOrEqual(MAX_PASTED_TEXT_LENGTH);
    expect(analysis.suggestedProblem).toBe('vocal_missing');
  });

  it('accepts only bounded local screenshot images', () => {
    expect(validateScreenshot({ name: 'print da tela.png', type: 'image/png', size: 120_000 }))
      .toMatchObject({ ok: true, meta: { localOnly: true, delivery: 'not_sent_adapter_disabled' } });
    expect(validateScreenshot({ name: 'arquivo.pdf', type: 'application/pdf', size: 1000 }))
      .toEqual({ ok: false, errorCode: 'unsupported_type' });
    expect(validateScreenshot({ name: 'grande.png', type: 'image/png', size: MAX_SCREENSHOT_BYTES + 1 }))
      .toEqual({ ok: false, errorCode: 'too_large' });
    expect(validateScreenshot({ name: 'vazio.png', type: 'image/png', size: 0 }))
      .toEqual({ ok: false, errorCode: 'empty_file' });
  });

  it('summarizes combined selector, voice, paste and screenshot input', () => {
    const summary = summarizeCombinedInput({
      selectedProblem: 'vocal_missing',
      text: 'A Maria Silva não aparece como vocal',
      hasScreenshot: true,
      usedVoice: true,
    });
    expect(summary).toMatchObject({
      selectedProblem: 'vocal_missing',
      hasText: true,
      hasScreenshot: true,
      usedVoice: true,
      missing: [],
    });
  });

  it('asks only for what is missing', () => {
    expect(summarizeCombinedInput({
      selectedProblem: 'vocal_missing', text: '', hasScreenshot: false, usedVoice: false,
    }).missing).toEqual(['person_name']);
    expect(summarizeCombinedInput({
      text: '', hasScreenshot: true, usedVoice: false,
    }).missing).toEqual(['problem']);
    expect(summarizeCombinedInput({
      selectedProblem: 'other', text: '', hasScreenshot: true, usedVoice: false,
    }).missing).toEqual([]);
  });

  it('puts only local screenshot metadata in the human packet and masks the request', () => {
    const packet = buildHumanHandoffPacket({
      context: {
        organizationId: 'org-1', actorUid: 'leader-1', route: '/scales',
        canManageMembers: true, canManageScales: true,
      },
      request: 'Erro para maria.silva@example.com',
      diagnosisCode: 'not_diagnosed',
      attempted: [],
      selectedProblem: 'vocal_missing',
      inputSources: ['problem_selector', 'paste', 'screenshot'],
      pastedKind: 'error_message',
      screenshot: {
        name: 'print.png', type: 'image/png', size: 1234,
        localOnly: true, delivery: 'not_sent_adapter_disabled',
      },
    });
    expect(packet.request).not.toContain('maria.silva@example.com');
    expect(packet.screenshot).toMatchObject({ name: 'print.png', localOnly: true });
    expect(JSON.stringify(packet)).not.toContain('data:image');
    expect(packet.delivery).toBe('not_sent_adapter_disabled');
  });
});
