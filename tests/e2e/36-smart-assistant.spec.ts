import admin from 'firebase-admin';
import { test, expect } from './helpers/base';
import type { Page } from '@playwright/test';
import {
  loginAsLeaderA,
  loginAsLeaderB,
  loginAsMusicianA,
  loginAsObserverA,
} from './helpers/auth';

/**
 * Teste logado do motor inteligente somente contra os emuladores locais.
 *
 * Segurança: este arquivo recusa qualquer ambiente que não seja o projeto
 * demo-musicscale nos emuladores 127.0.0.1. Todos os nomes, igrejas,
 * músicas e respostas são fictícios. Nenhum WhatsApp, e-mail, IA paga ou
 * serviço externo faz parte do fluxo.
 */

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
);

function getDb() {
  if (process.env.GCLOUD_PROJECT !== 'demo-musicscale') {
    throw new Error('Smart assistant E2E requires GCLOUD_PROJECT=demo-musicscale');
  }
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) {
    throw new Error('Smart assistant E2E requires a local Firestore emulator');
  }
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST || '')) {
    throw new Error('Smart assistant E2E requires a local Auth emulator');
  }
  if (admin.apps.length === 0) {
    admin.initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  }
  return admin.firestore();
}

function ids(project: string) {
  const suffix = project.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
  return {
    suffix,
    mariaSilva: `user_maria_silva_${suffix}`,
    mariaSouza: `user_maria_souza_${suffix}`,
    mariaSegredo: `user_maria_segredo_${suffix}`,
    formation: `fixed_sunday_${suffix}`,
    song: `song_assistant_${suffix}`,
    songB: `song_assistant_b_${suffix}`,
    publishedScale: `scale_assistant_published_${suffix}`,
    publishedBand: `band_assistant_published_${suffix}`,
    draftScale: `scale_assistant_draft_${suffix}`,
    draftBand: `band_assistant_draft_${suffix}`,
  };
}

function futureDate(days: number) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().split('T')[0];
}

async function ensureAuthUser(uid: string, email: string, displayName: string) {
  const auth = admin.auth();
  try {
    await auth.createUser({ uid, email, password: 'password', displayName });
  } catch (error: any) {
    if (error?.code !== 'auth/uid-already-exists' && error?.code !== 'auth/email-already-exists') {
      throw error;
    }
  }
}

async function seedMember(params: {
  uid: string;
  email: string;
  displayName: string;
  organizationId: string;
  specialtyIds: string[];
}) {
  const db = getDb();
  await ensureAuthUser(params.uid, params.email, params.displayName);
  await db.doc(`users/${params.uid}`).set({
    uid: params.uid,
    email: params.email,
    displayName: params.displayName,
    activeOrganizationId: params.organizationId,
    primaryOrganizationId: params.organizationId,
    specialtyIds: params.specialtyIds,
  });
  await db.doc(`organizations/${params.organizationId}/members/${params.uid}`).set({
    uid: params.uid,
    userId: params.uid,
    organizationId: params.organizationId,
    status: 'active',
    role: 'member',
    organizationRole: 'member',
    email: params.email,
    displayName: params.displayName,
    specialtyIds: params.specialtyIds,
  });
  await db.doc(`organization_members/${params.uid}_${params.organizationId}`).set({
    uid: params.uid,
    userId: params.uid,
    organizationId: params.organizationId,
    status: 'active',
    role: 'member',
    organizationRole: 'member',
  });
  await db.doc(`organizations/${params.organizationId}/musicscale_members/${params.uid}`).set({
    uid: params.uid,
    userId: params.uid,
    organizationId: params.organizationId,
    status: 'active',
    specialtyIds: params.specialtyIds,
    musicscaleRole: 'member',
  });
}

async function seedAssistantFixtures(project: string) {
  const db = getDb();
  const id = ids(project);
  const now = new Date().toISOString();

  await seedMember({
    uid: id.mariaSilva,
    email: `maria.silva.${id.suffix}@orga.test`,
    displayName: 'Maria Silva',
    organizationId: 'org_a',
    specialtyIds: [],
  });
  await seedMember({
    uid: id.mariaSouza,
    email: `maria.souza.${id.suffix}@orga.test`,
    displayName: 'Maria Souza',
    organizationId: 'org_a',
    specialtyIds: ['instrument_vocal'],
  });
  await seedMember({
    uid: id.mariaSegredo,
    email: `maria.segredo.${id.suffix}@orgb.test`,
    displayName: 'Maria Segredo',
    organizationId: 'org_b',
    specialtyIds: [],
  });

  await db.doc(`fixedBandScales/${id.formation}`).set({
    organizationId: 'org_a',
    name: 'Formação de Domingo Teste',
    assignments: [{ userId: 'user_musician_a2', instrumentId: 'instrument_guitar' }],
    createdBy: { uid: 'user_leader_a', displayName: 'Líder A', photoURL: null },
    createdAt: now,
    updatedAt: now,
  });

  const song = {
    organizationId: 'org_a',
    title: 'Canção do Assistente Teste',
    artist: 'Equipe Fictícia A',
    key: 'C',
    originalKey: 'C',
    selectedKey: 'C',
    bpm: 72,
    status: 'active',
    tagIds: [],
    lyrics: 'Uma canção fictícia para conferir o tom',
    chords: 'C  G  Am  F\nC  G  F  C',
    chordsUrl: '',
    videoUrl: '',
    language: 'pt',
    createdAt: now,
    lastPlayed: null,
    createdBy: { uid: 'user_leader_a', displayName: 'Líder A', photoURL: null },
  };
  await db.doc(`songs/${id.song}`).set(song);
  await db.doc(`songs/${id.songB}`).set({
    ...song,
    organizationId: 'org_b',
    title: 'Canção do Assistente Teste',
    artist: 'Equipe Fictícia B',
    createdBy: { uid: 'user_leader_b', displayName: 'Líder B', photoURL: null },
  });

  const publishedDate = futureDate(3);
  const draftDate = futureDate(4);
  const eventAssignments = [
    {
      eventAssignmentId: `assign_vocal_${id.suffix}`,
      sourceBandScaleId: id.publishedBand,
      sourceAssignmentId: `source_vocal_${id.suffix}`,
      userId: 'user_musician_a',
      functionId: 'instrument_vocal',
      functionName: 'Vocal',
      functionCategory: 'vocal',
      active: true,
      assignmentRevision: 1,
    },
    {
      eventAssignmentId: `assign_guitar_${id.suffix}`,
      sourceBandScaleId: id.publishedBand,
      sourceAssignmentId: `source_guitar_${id.suffix}`,
      userId: 'user_musician_a2',
      functionId: 'instrument_guitar',
      functionName: 'Violão',
      functionCategory: 'musical_instrument',
      active: true,
      assignmentRevision: 1,
    },
    {
      eventAssignmentId: `assign_maria_${id.suffix}`,
      sourceBandScaleId: id.publishedBand,
      sourceAssignmentId: `source_maria_${id.suffix}`,
      userId: id.mariaSouza,
      functionId: 'instrument_vocal',
      functionName: 'Vocal',
      functionCategory: 'vocal',
      active: true,
      assignmentRevision: 1,
    },
  ];

  await db.doc(`bandScales/${id.publishedBand}`).set({
    organizationId: 'org_a',
    date: publishedDate,
    time: '19:00',
    assignments: [
      { userId: 'user_musician_a', instrumentId: 'instrument_vocal' },
      { userId: 'user_musician_a2', instrumentId: 'instrument_guitar' },
      { userId: id.mariaSouza, instrumentId: 'instrument_vocal' },
    ],
    eventTypeId: 'type_a',
    locationId: 'loc_a',
    musicScaleId: id.publishedScale,
    createdBy: { uid: 'user_leader_a', displayName: 'Líder A', photoURL: null },
    createdAt: now,
    updatedAt: now,
  });
  await db.doc(`scales/${id.publishedScale}`).set({
    organizationId: 'org_a',
    title: 'Culto Fictício do Assistente',
    date: publishedDate,
    time: '19:00',
    startTime: '19:00',
    status: 'published',
    publishRevision: 1,
    songIds: [id.song],
    songSettings: { [id.song]: { key: 'C', bpm: 72, scope: 'global' } },
    eventTypeId: 'type_a',
    locationId: 'loc_a',
    bandScaleId: id.publishedBand,
    eventAssignments,
    observations: 'Organização fictícia de teste',
    createdAt: now,
    createdBy: { uid: 'user_leader_a', displayName: 'Líder A', photoURL: null },
  });

  const responsesRef = db.collection(`scales/${id.publishedScale}/responses`);
  const oldResponses = await responsesRef.get();
  await Promise.all(oldResponses.docs.map((doc) => doc.ref.delete()));
  await responsesRef.doc(`response_guitar_${id.suffix}`).set({
    organizationId: 'org_a',
    musicScaleId: id.publishedScale,
    eventAssignmentId: `assign_guitar_${id.suffix}`,
    userId: 'user_musician_a2',
    functionId: 'instrument_guitar',
    functionName: 'Violão',
    status: 'accepted',
    reason: null,
    respondedAt: now,
    respondedBy: 'user_musician_a2',
    active: true,
    assignmentRevision: 1,
    respondedAgainstRevision: 1,
    responseRevision: 1,
    createdAt: now,
    updatedAt: now,
    override: null,
  });
  await responsesRef.doc(`response_maria_${id.suffix}`).set({
    organizationId: 'org_a',
    musicScaleId: id.publishedScale,
    eventAssignmentId: `assign_maria_${id.suffix}`,
    userId: id.mariaSouza,
    functionId: 'instrument_vocal',
    functionName: 'Vocal',
    status: 'maybe',
    reason: null,
    respondedAt: now,
    respondedBy: id.mariaSouza,
    active: true,
    assignmentRevision: 1,
    respondedAgainstRevision: 1,
    responseRevision: 1,
    createdAt: now,
    updatedAt: now,
    override: null,
  });

  await db.doc(`bandScales/${id.draftBand}`).set({
    organizationId: 'org_a',
    date: draftDate,
    time: '18:00',
    assignments: [{ userId: 'user_musician_a2', instrumentId: 'instrument_guitar' }],
    eventTypeId: 'type_a',
    locationId: 'loc_a',
    musicScaleId: id.draftScale,
    createdBy: { uid: 'user_leader_a', displayName: 'Líder A', photoURL: null },
    createdAt: now,
    updatedAt: now,
  });
  await db.doc(`scales/${id.draftScale}`).set({
    organizationId: 'org_a',
    title: 'Ensaio Fictício em Rascunho',
    date: draftDate,
    time: '18:00',
    startTime: '18:00',
    status: 'draft',
    publishRevision: 0,
    songIds: [id.song],
    songSettings: { [id.song]: { key: 'C', bpm: 72, scope: 'global' } },
    eventTypeId: 'type_a',
    locationId: 'loc_a',
    bandScaleId: id.draftBand,
    eventAssignments: [],
    observations: 'Rascunho fictício para alerta e só neste culto',
    createdAt: now,
    createdBy: { uid: 'user_leader_a', displayName: 'Líder A', photoURL: null },
  });

  return id;
}

async function capture(page: Page, project: string, name: string) {
  if (process.env.CAPTURE_SMART_ASSISTANT !== '1') return;
  if (project !== 'mobile-chromium' && !name.includes('webkit')) return;
  await page.screenshot({
    path: `../your_files/motor-inteligente-musicscale-logado-${name}.png`,
    fullPage: false,
  });
}

async function openAssistant(page: Page) {
  const open = page.getByRole('button', { name: 'Assistente — ajuda', exact: true });
  await expect(open).toBeVisible({ timeout: 20_000 });
  await open.click();
  // Botão recolhido: o primeiro toque expande, o segundo abre. Na primeira
  // vez ele já aparece expandido e um toque abre direto.
  const panelEarly = page.getByRole('region', { name: 'Como posso ajudar?' });
  if (!(await panelEarly.isVisible().catch(() => false))) {
    await page.waitForTimeout(400);
    if (!(await panelEarly.isVisible().catch(() => false))) await open.click();
  }
  const panel = page.getByRole('region', { name: 'Como posso ajudar?' });
  await expect(panel).toBeVisible();
  await expect(panel.getByText('Como posso ajudar?')).toBeVisible();
  // Reabrir após navegar mantém o passo anterior; voltar ao início para
  // conferir a primeira tela redesenhada.
  const startOver = panel.getByRole('button', { name: 'Começar de novo' });
  if (await startOver.isVisible().catch(() => false)) await startOver.click();
  await expect(panel.getByPlaceholder(/Me conta o que aconteceu/)).toBeVisible();
  await expect(panel.getByRole('button', { name: /Não sei o que está acontecendo/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Falar com uma pessoa' })).toBeVisible();
  // Beta.7: atalhos novos visíveis na primeira tela do assistente.
  await expect(panel.getByRole('button', { name: /Domingo pronto em 1 minuto/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: /Saúde da equipe/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: /Relatório do ministro/ })).toBeVisible();
  return panel;
}

async function selectAssistantFormationIfNeeded(panel: ReturnType<Page['getByRole']>) {
  // The full E2E suite runs against shared emulator state: earlier specs
  // legitimately create other fixed formations in org_a. When that happens,
  // the assistant correctly asks which formation to use instead of guessing.
  // Select this spec's own fixture; in an isolated run there is only one
  // formation and the assistant goes straight to the scope choices.
  const formation = panel.getByRole('button', { name: /Formação de Domingo Teste/ });
  const scope = panel.getByRole('button', {
    name: /Resolver tudo para mim|Só me mostra onde faz/,
  }).first();
  await expect.poll(async () => {
    if (await formation.isVisible().catch(() => false)) return 'formation';
    if (await scope.isVisible().catch(() => false)) return 'scope';
    return 'waiting';
  }, { timeout: 20_000 }).not.toBe('waiting');
  if (await formation.isVisible().catch(() => false)) {
    await formation.click();
  }
}

async function chooseProblemAndContinue(page: Page, title: string) {
  const panel = page.getByRole('region', { name: 'Como posso ajudar?' });
  await panel.getByRole('button', { name: new RegExp(title) }).first().click();
  await panel.getByRole('button', { name: 'Conferir comigo' }).click();
  await expect(panel.getByText('Entendi assim')).toBeVisible();
  await panel.getByRole('button', { name: 'Isso mesmo, continuar' }).click();
  return panel;
}

async function installFakeVoice(page: Page, transcript: string) {
  await page.addInitScript((spokenText) => {
    class FakeSpeechRecognition {
      lang = '';
      interimResults = false;
      continuous = false;
      onresult: any = null;
      onerror: any = null;
      onend: any = null;
      start() {
        window.setTimeout(() => {
          this.onresult?.({
            results: [{ 0: { transcript: spokenText }, isFinal: true }],
          });
          this.onend?.();
        }, 30);
      }
      stop() {
        this.onend?.();
      }
    }
    Object.defineProperty(window, 'SpeechRecognition', {
      configurable: true,
      value: FakeSpeechRecognition,
    });
    Object.defineProperty(window, 'webkitSpeechRecognition', {
      configurable: true,
      value: FakeSpeechRecognition,
    });
  }, transcript);
}

async function removeVoice(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechRecognition', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(window, 'webkitSpeechRecognition', {
      configurable: true,
      value: undefined,
    });
  });
}

async function pasteText(page: Page, text: string) {
  const textarea = page.locator('#smart-assistant-request');
  await textarea.evaluate((element, pastedText) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [],
        getData: (type: string) => (type === 'text' ? pastedText : ''),
      },
    });
    element.dispatchEvent(event);
  }, text);
}

test.describe('motor inteligente logado no emulador', () => {
  test.describe.configure({ mode: 'serial', retries: 0 });

  test('líder usa entrada fácil, desambigua Maria, confirma e verifica', async ({ page }, testInfo) => {
    const project = testInfo.project.name;
    const id = await seedAssistantFixtures(project);
    const externalRequests: string[] = [];
    page.on('request', (request) => {
      const url = request.url();
      if (!/^https?:\/\/(localhost|127\.0\.0\.1)(?::\d+)?\//.test(url)) {
        externalRequests.push(url);
      }
    });

    await installFakeVoice(page, 'A Maria não aparece como vocal');
    await loginAsLeaderA(page);
    const panel = await openAssistant(page);

    await panel.getByRole('button', { name: /Alguém não aparece na escala/ }).click();
    await panel.locator('input[type="file"]').setInputFiles({
      name: 'print-ficticio.png',
      mimeType: 'image/png',
      buffer: PNG_1X1,
    });
    await expect(panel.getByText(/Print anexado neste aparelho/)).toBeVisible();

    await panel.getByRole('button', { name: 'Falar', exact: true }).click();
    await expect(panel.locator('#smart-assistant-request')).toHaveValue(
      'A Maria não aparece como vocal',
    );

    await pasteText(page, 'A Maria não aparece como vocal');
    await expect(panel.getByText(/Texto colado recebido/)).toBeVisible();
    await capture(page, project, project === 'mobile-webkit' ? 'entrada-webkit' : 'entrada-facil');

    await panel.getByRole('button', { name: 'Conferir comigo' }).click();
    await expect(panel.getByText('Entendi assim')).toBeVisible();
    await expect(panel.getByText(/Print anexado só neste aparelho/)).toBeVisible();
    await expect(panel.getByText(/Veio por áudio transcrito no aparelho/)).toBeVisible();
    await capture(page, project, 'entendi-assim');
    await panel.getByRole('button', { name: 'Isso mesmo, continuar' }).click();

    await expect(panel.getByText(/Encontrei mais de uma pessoa com esse nome/)).toBeVisible();
    await expect(panel.getByRole('button', { name: /Maria Silva.*sem especialidade Vocal/ })).toBeVisible();
    await expect(panel.getByRole('button', { name: /Maria Souza.*especialidade Vocal marcada/ })).toBeVisible();
    await expect(panel).not.toContainText('Maria Segredo');
    await expect(panel).not.toContainText(`maria.silva.${id.suffix}@orga.test`);
    await capture(page, project, 'desambiguacao');

    await panel.getByRole('button', { name: /Maria Silva.*sem especialidade Vocal/ }).click();
    await expect(panel.getByText(/falta marcar a especialidade Vocal/)).toBeVisible();
    await selectAssistantFormationIfNeeded(panel);
    await panel.getByRole('button', { name: /Resolver tudo para mim/ }).click();

    await expect(panel.getByText('Confira antes de eu fazer')).toBeVisible();
    await expect(panel.getByText(/Marcar a especialidade Vocal no cadastro de Maria Silva/)).toBeVisible();
    await expect(panel.getByText(/Adicionar Maria Silva como Vocal na formação Formação de Domingo Teste/)).toBeVisible();
    await expect(panel.getByText(/A escala do culto não será publicada/)).toBeVisible();
    await capture(page, project, 'previa');

    await panel.getByRole('button', { name: 'Pode fazer' }).click();
    await expect(panel.getByText(/Pronto, fiz e conferi/)).toBeVisible({ timeout: 20_000 });
    await capture(page, project, 'concluido');

    const db = getDb();
    const projection = await db.doc(`organizations/org_a/musicscale_members/${id.mariaSilva}`).get();
    expect(projection.data()?.specialtyIds).toContain('instrument_vocal');
    const formation = await db.doc(`fixedBandScales/${id.formation}`).get();
    expect(formation.data()?.assignments).toContainEqual({
      userId: id.mariaSilva,
      instrumentId: 'instrument_vocal',
    });
    const published = await db.doc(`scales/${id.publishedScale}`).get();
    expect(published.data()?.status).toBe('published');
    expect(published.data()?.publishRevision).toBe(1);

    expect(externalRequests.filter((url) => /whatsapp|millionsnest-connect|nestai/i.test(url))).toEqual([]);
  });

  test('líder confere presença, transpõe música e vê alertas', async ({ page }, testInfo) => {
    const project = testInfo.project.name;
    const id = await seedAssistantFixtures(project);
    await loginAsLeaderA(page);
    let panel = await openAssistant(page);

    panel = await chooseProblemAndContinue(page, 'Quem ainda não confirmou presença');
    await expect(panel.getByText('Presença da próxima escala')).toBeVisible();
    await expect(panel.getByText(/1 confirmado\(s\) · 1 aguardando · 1 ainda não sabe\(m\) · 0 não poderá/)).toBeVisible();
    await expect(panel.getByText(/Funções que merecem atenção: Vocal/)).toBeVisible();
    await expect(panel.getByText(/Eu não cobro ninguém nem respondo por outra pessoa/)).toBeVisible();
    await capture(page, project, 'presenca');

    await panel.getByRole('button', { name: 'Começar de novo' }).click();
    await panel.getByRole('button', { name: /Não consigo mudar o tom da música/ }).click();
    await panel.locator('#smart-assistant-request').fill('Canção do Assistente Teste');
    await panel.getByRole('button', { name: 'Conferir comigo' }).click();
    await expect(panel.getByText('Entendi assim')).toBeVisible();
    await panel.getByRole('button', { name: 'Isso mesmo, continuar' }).click();

    await expect(panel.getByRole('button', { name: /Canção do Assistente Teste.*Equipe Fictícia A/ })).toBeVisible();
    await expect(panel).not.toContainText('Equipe Fictícia B');
    await panel.getByRole('button', { name: /Canção do Assistente Teste.*Equipe Fictícia A/ }).click();
    await expect(panel.getByText(/Tom cadastrado: C · cifra: tem · letra: tem/)).toBeVisible();
    await panel.getByRole('button', { name: 'D', exact: true }).click();
    await expect(panel.getByText('Prévia em D')).toBeVisible();
    await expect(panel.locator('pre')).toContainText('D');
    await capture(page, project, 'transposicao-previa');
    await panel.getByRole('button', { name: 'Salvar no repertório' }).click();
    await expect(panel.getByText(/Pronto, salvei e conferi o tom/)).toBeVisible({ timeout: 20_000 });

    const song = await getDb().doc(`songs/${id.song}`).get();
    expect(['D', 'D major']).toContain(song.data()?.key);
    expect(String(song.data()?.chords || '')).toContain('D');
    expect(String(song.data()?.chords || '')).not.toContain('Am');

    await panel.getByRole('button', { name: 'Começar de novo' }).click();
    panel = await chooseProblemAndContinue(page, 'Algo está errado na próxima escala');
    await expect(panel.getByText('Notei algumas coisas para conferir')).toBeVisible();
    // O full-e2e compartilha estado: pode haver mais de um alerta calmo ao mesmo tempo.
    await expect(panel.getByText(/Presença ainda pendente|Formação próxima sem vocal|Alguém informou/).first()).toBeVisible();
    await capture(page, project, 'alertas');
  });

  test('convite guia com destaque e ajuda humana abre WhatsApp com mensagem pronta, sem enviar nada', async ({ page }, testInfo) => {
    const project = testInfo.project.name;
    await seedAssistantFixtures(project);
    const externalRequests: string[] = [];
    page.on('request', (request) => {
      const url = request.url();
      if (!/^https?:\/\/(localhost|127\.0\.0\.1)(?::\d+)?\//.test(url)) {
        externalRequests.push(url);
      }
    });

    await loginAsLeaderA(page);
    let panel = await openAssistant(page);
    panel = await chooseProblemAndContinue(page, 'Quero convidar alguém da equipe');
    await expect(panel.getByText(/Configurações → Usuários → Convidar integrante/)).toBeVisible();
    await expect(panel.getByText(/não lista convites pendentes/)).toBeVisible();
    await capture(page, project, 'convite');

    await panel.getByRole('button', { name: 'Abrir Usuários' }).click();
    await page.waitForURL('**/users');
    await expect.poll(async () => page.evaluate(() => {
      const elements = Array.from(document.querySelectorAll('button, a, [role="button"]')) as HTMLElement[];
      const target = elements.find((element) =>
        element.textContent?.trim().toLowerCase().includes('convidar integrante'));
      return target ? `${target.style.outlineWidth}|${target.style.outlineStyle}|${target.style.outlineColor}` : '';
    }), { timeout: 10_000 }).toContain('3px');
    await capture(page, project, 'guia-destaque');

    panel = await openAssistant(page);
    await capture(page, project, 'primeira-tela-beta3');
    await panel.getByRole('button', { name: /Ver outras ajudas/ }).click();
    await expect(panel.getByText('Escala e equipe')).toBeVisible();
    await expect(panel.getByRole('button', { name: /Não consigo entrar na minha conta/ })).toBeVisible();
    await capture(page, project, 'outras-ajudas');
    // Beta.4: assistente liberado para todos os logados, mas métricas e fila
    // de aprendizado são só do administrador global/CEO — líder não vê.
    await expect(panel.getByText('Criar com inteligência')).toBeVisible();
    await expect(panel.getByRole('button', { name: /Montar um medley/ })).toBeVisible();
    await expect(panel.getByRole('button', { name: /Preparar direção ao vivo/ })).toBeVisible();
    await expect(panel.getByRole('button', { name: /Montar o ensaio/ })).toBeVisible();
    await expect(panel.getByRole('button', { name: /Convidar integrante/ })).toBeVisible();
    await expect(panel.getByRole('button', { name: /Métricas do assistente/ })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /Aprendizado/ })).toHaveCount(0);
    await capture(page, project, 'sem-metricas-nao-admin');
    await panel.getByRole('button', { name: 'Falar com uma pessoa' }).click();
    await expect(panel.getByText(/Vamos abrir seu WhatsApp com essa mensagem pronta/)).toBeVisible();
    await expect(panel.locator('pre')).toContainText('Olá! Preciso de ajuda no MusicScale.');
    await expect(panel.locator('pre')).not.toContainText('print-ficticio.png');
    const whatsAppLink = panel.getByRole('link', { name: 'Abrir meu WhatsApp' });
    await expect(whatsAppLink).toBeVisible();
    const href = await whatsAppLink.getAttribute('href');
    expect(href).toContain('https://wa.me/5543999907071?text=');
    expect(decodeURIComponent(href!.split('?text=')[1])).toContain('Preciso de ajuda no MusicScale');
    await capture(page, project, 'ajuda-humana');
    // Nada é enviado pelo aplicativo: sem clique no link, nenhuma chamada externa.
    expect(externalRequests.filter((url) => /whatsapp|millionsnest-connect|nestai/i.test(url))).toEqual([]);
  });

  test('músico responde só a própria presença e voz indisponível tem fallback', async ({ page }, testInfo) => {
    const project = testInfo.project.name;
    const id = await seedAssistantFixtures(project);
    await removeVoice(page);
    await loginAsMusicianA(page);
    const panel = await openAssistant(page);

    await panel.getByRole('button', { name: 'Falar', exact: true }).click();
    await expect(panel.getByText(/microfone do navegador não está disponível/)).toBeVisible();
    await capture(page, project, 'voz-fallback');

    await chooseProblemAndContinue(page, 'Quem ainda não confirmou presença');
    await expect(panel.getByText(/Sua resposta atual: aguardando resposta/)).toBeVisible();
    await panel.getByRole('button', { name: 'Confirmo minha presença' }).click();
    await expect(panel.getByText(/somente para você/)).toBeVisible();
    await panel.getByRole('button', { name: 'Pode fazer' }).click();
    await expect(panel.getByText(/registrei e conferi sua resposta/)).toBeVisible({ timeout: 20_000 });

    const responses = await getDb().collection(`scales/${id.publishedScale}/responses`).get();
    const own = responses.docs
      .map((doc) => doc.data())
      .find((response) => response.userId === 'user_musician_a' && response.active === true);
    expect(own?.status).toBe('accepted');
  });

  test('observador sem permissão só recebe guia, sem ação executável', async ({ page }, testInfo) => {
    const project = testInfo.project.name;
    const id = await seedAssistantFixtures(project);
    await loginAsObserverA(page);
    const panel = await openAssistant(page);

    await panel.getByRole('button', { name: /Alguém não aparece na escala/ }).click();
    await panel.locator('#smart-assistant-request').fill('A Maria não aparece como vocal');
    await panel.getByRole('button', { name: 'Conferir comigo' }).click();
    await panel.getByRole('button', { name: 'Isso mesmo, continuar' }).click();
    await panel.getByRole('button', { name: /Maria Silva.*sem especialidade Vocal/ }).click();
    await selectAssistantFormationIfNeeded(panel);

    await expect(panel.getByText(/seu acesso atual não permite alterar/)).toBeVisible();
    await expect(panel.getByRole('button', { name: /Resolver tudo para mim/ })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /Só na formação fixa/ })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /Só marcar a especialidade/ })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /Só me mostra onde faz/ })).toBeVisible();
    await capture(page, project, 'sem-permissao');

    const projection = await getDb().doc(`organizations/org_a/musicscale_members/${id.mariaSilva}`).get();
    expect(projection.data()?.specialtyIds || []).not.toContain('instrument_vocal');
  });

  test('organização B não vê Maria nem música da organização A', async ({ page }, testInfo) => {
    const project = testInfo.project.name;
    await seedAssistantFixtures(project);
    await loginAsLeaderB(page);
    const panel = await openAssistant(page);

    await panel.getByRole('button', { name: /Alguém não aparece na escala/ }).click();
    await panel.locator('#smart-assistant-request').fill('A Maria não aparece como vocal');
    await panel.getByRole('button', { name: 'Conferir comigo' }).click();
    await panel.getByRole('button', { name: 'Isso mesmo, continuar' }).click();

    await expect(panel.getByText(/Como você quer deixar/)).toBeVisible();
    await expect(panel).not.toContainText('Maria Silva');
    await expect(panel).not.toContainText('Maria Souza');
    await expect(panel).not.toContainText('Encontrei mais de uma pessoa');

    await panel.getByRole('button', { name: 'Começar de novo' }).click();
    await panel.getByRole('button', { name: /Não consigo mudar o tom da música/ }).click();
    await panel.locator('#smart-assistant-request').fill('Canção do Assistente Teste');
    await panel.getByRole('button', { name: 'Conferir comigo' }).click();
    await panel.getByRole('button', { name: 'Isso mesmo, continuar' }).click();
    await expect(panel.getByRole('button', { name: /Canção do Assistente Teste.*Equipe Fictícia B/ })).toBeVisible();
    await expect(panel).not.toContainText('Equipe Fictícia A');
    await capture(page, project, 'isolamento-org-b');
  });

  test('beta.5: porta de criação acha a fixa da pessoa, prévia e salva rascunho sem publicar', async ({ page }, testInfo) => {
    const project = testInfo.project.name;
    const id = await seedAssistantFixtures(project);
    const db = getDb();
    // Maria Souza já está numa fixa como vocal (regra central da beta.5).
    await db.doc(`fixedBandScales/fixed_create_${id.suffix}`).set({
      organizationId: 'org_a',
      name: 'Equipe Criação Teste',
      assignments: [
        { userId: id.mariaSouza, instrumentId: 'instrument_vocal' },
        { userId: 'user_musician_a2', instrumentId: 'instrument_guitar' },
      ],
      createdBy: { uid: 'user_leader_a', displayName: 'Líder A', photoURL: null },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const before = await db.collection('scales')
      .where('organizationId', '==', 'org_a').get();

    await loginAsLeaderA(page);
    const panel = await openAssistant(page);
    await expect(panel.getByText('O que vamos criar?')).toBeVisible();
    await expect(panel.getByRole('button', { name: /Criar uma escala/ })).toBeVisible();
    await expect(panel.getByRole('button', { name: /Adicionar uma música/ })).toBeVisible();
    await expect(panel.getByRole('button', { name: /Me sugere músicas/ })).toBeVisible();
    // Métricas continuam invisíveis para líder (só administrador global).
    await expect(panel.getByRole('button', { name: /Métricas do assistente/ })).toHaveCount(0);
    await capture(page, project, 'beta5-porta-criacao');

    await panel.locator('#smart-assistant-request')
      .fill('monta a escala de domingo com a Maria Souza no vocal');
    await panel.getByRole('button', { name: 'Conferir comigo' }).click();
    await panel.getByRole('button', { name: 'Isso mesmo, continuar' }).click();

    await expect(panel.getByText('Achei nas escalas fixas')).toBeVisible({ timeout: 20_000 });
    await expect(panel.getByText(/Equipe Criação Teste/)).toBeVisible();
    await capture(page, project, 'beta5-fixa-encontrada');
    await panel.getByRole('button', { name: 'Usar esta formação' }).click();

    await expect(panel.getByText('Qual culto é esse?')).toBeVisible();
    await panel.getByRole('button', { name: 'Escolher as músicas' }).click();
    await expect(panel.getByText('Quais músicas vão entrar?')).toBeVisible();
    await panel.getByRole('button', { name: /Canção do Assistente Teste/ }).first().click();
    await panel.getByRole('button', { name: /Confira antes de salvar/ }).click();

    await expect(panel.getByText('Confira antes de salvar')).toBeVisible();
    await expect(panel.getByText(/salvar como rascunho\. Ninguém é avisado/)).toBeVisible();
    await capture(page, project, 'beta5-previa');
    await panel.getByRole('button', { name: 'Salvar assim' }).click();

    await expect(panel.getByText(/Pronto, salvei como rascunho/)).toBeVisible({ timeout: 20_000 });
    await expect(panel.getByRole('button', { name: /Publicar e avisar a equipe/ })).toBeVisible();
    await capture(page, project, 'beta5-rascunho-salvo');

    const after = await db.collection('scales')
      .where('organizationId', '==', 'org_a').get();
    const created = after.docs.filter((doc) => !before.docs.some((old) => old.id === doc.id));
    expect(created).toHaveLength(1);
    expect(created[0].data()?.status).toBe('draft');
    expect(created[0].data()?.songIds).toContain(id.song);
    const band = await db.doc(`bandScales/${created[0].data()?.bandScaleId}`).get();
    expect(band.data()?.assignments).toContainEqual({
      userId: id.mariaSouza,
      instrumentId: 'instrument_vocal',
    });
    // Caso de criação registrado sem nome de pessoa no resumo.
    const cases = await db.collection('assistant_cases')
      .where('problemId', '==', 'create_scale_event').get();
    expect(cases.docs.length).toBeGreaterThan(0);
    for (const item of cases.docs) {
      expect(String(item.data()?.summary || '')).not.toContain('Maria');
    }
  });
});
