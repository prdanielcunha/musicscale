# MusicScale · mapa de engenharia

Referência de 13/12/2026 · [código examinado](https://github.com/prdanielcunha/musicscale/tree/43e3fc39a83fe50229e4df9381cc4b0bf6db470c) · pacote `0.11.5-beta.0`. Este mapa complementa [a documentação histórica](docs/ARCHITECTURE_CURRENT.md). As versões efetivas estão nos dois lockfiles npm. Para investigar uma mudança, comece pelo fluxo envolvido e confirme os símbolos na revisão atual.

[Auditoria](AUDIT.md) · [Plano de trabalho](ROADMAP.md) · [Design](DESIGN_SYSTEM.md) · [Regras do projeto](AGENTS.md)

## Para quem e para quê

O líder de louvor precisa preparar uma celebração, convidar a equipe certa, definir ordem, tom e andamento, publicar e resolver pendências. O músico ou vocalista precisa responder ao convite, estudar a versão certa e continuar tocando sob pressão, inclusive com rede instável. O responsável pela organização configura acesso, locais e formação. O curador global trabalha no catálogo compartilhado. Esses perfis derivam de permissões, textos de interface e cenários de teste. Não houve entrevistas ou acesso à atividade das igrejas.

O objeto que une essas tarefas é a **escala musical de um evento**. A música do acervo é reutilizável. A interpretação dessa música no domingo pode ter outro tom. A equipe fixa é um modelo que pode ser reaplicado. A presença é uma resposta à atribuição de uma pessoa em um evento. Manter essas quatro noções distintas evita alterações acidentais.

## Visão em execução

```mermaid
flowchart TD
  Web["React 19 · Router 7 · Vite 6 · Tailwind 4"] --> Auth["Firebase Auth"]
  Web --> R["Repositórios do aplicativo"]
  R --> Rules["Firestore Rules"]
  Rules --> DB[(Cloud Firestore)]
  Web --> API["Express 5 · server.ts"]
  API --> A["Autorização e comandos de domínio"]
  A --> Admin["Firebase Admin"]
  Admin --> DB
  A --> Hub["MillionsNest · acesso, convites e plano"]
  A --> Ext["NestAI, provedores e Connect"]
  DB --> Triggers["Functions · músicas e avisos"]
  Web --> Cache["localStorage, Dexie e Cache Storage"]
```

- **Inicialização.** `index.html` e `index.tsx` montam React, controle de versão e recuperação. `App.tsx` mantém `/login` independente da hidratação privada. A página de diagnóstico de IA tem entrada própria. `PrivateApp.tsx` é carregado sob demanda e concentra as rotas, permissões e imports por página. `DeferredPwaRegistration` espera prontidão e visibilidade antes de registrar o worker do build.
- **Contexto.** Em `PrivateApp.tsx:465–510` a sequência é Ecosystem → Theme → Auth → Toast → Offline → Api → Notification. A área de trabalho acrescenta MusicData → Suggestion → Modal. O provedor de modais sobrevive à mudança entre páginas. Ao tratar um link profundo, conferir tanto a URL quanto a pilha visual.
- **Dados.** `contexts/ApiContext.tsx` instancia `ReuseAwareMusicRepository` por organização e usuário e posterga parte das leituras conforme o cache. `services/MusicRepository.ts` e `lib/BaseRepository.ts` delegam a consultas por organização em `lib/firestore-utils.ts`. Há ainda chamadas diretas, listeners e handlers em `services/firestoreService.ts`. Nem toda gravação passa pelo mesmo caminho.
- **Backend.** `server.ts` executa Express e o middleware Vite em desenvolvimento. O build produz SPA em `dist` e servidor CommonJS em `dist/server.cjs`. `firebase.json` serve a SPA e encaminha `/api/**` ao Cloud Run. `api/index.ts` e `vercel.json` representam outro adaptador. A existência das configurações não identifica qual versão está servindo tráfego.
- **Processamento assíncrono.** `functions/src/index.ts` registra alterações de músicas locais e globais. `functions/src/notifications.ts` trata mudanças na banda e sugestões. Publicação de escala também gera notificações pelo comando do servidor. Evitar um segundo produtor para o mesmo evento.
- **Idiomas e estilo.** `lib/i18n.ts` combina dicionários PT, EN e ES com módulos de domínio, sincroniza o idioma do documento e registra chaves ausentes. `contexts/ThemeContext.tsx` força escuro nesta versão. As apresentações alternativas dependem das flags em `vite.config.ts`. Ver [inventário de estilos](DESIGN_SYSTEM.md).

## Mapa de entrada e rotas

| Tarefa | Caminhos | Primeiros arquivos |
|---|---|---|
| Entrar, trocar conta, ingressar | `/login`, `/start`, `/join`, `/join/:organizationId`, `/invite` | `LoginPage`, `StartGateway`, `JoinPage`, `contexts/EcosystemContext.tsx`, `services/ecosystem` |
| Preparar e acompanhar | `/`, `/dashboard` redireciona, `/scales`, `/scales/:scaleId` | `DashboardPage`, `hooks/useHomeExperience.ts`, `ScalesPage`, `components/scales/ModernScaleForm.tsx`, `components/scales/ScaleDetailModal.tsx` |
| Reutilizar pessoas | `/band-scales`, `/band-scales/:scaleId` | `BandScalesPage`, `components/database/FixedBandScaleFormModal.tsx`, `services/server/bandScale`. A rota com ID também resolve registros antigos e vínculos |
| Preparar conteúdo | `/songs`, `/chords`, `/lyrics`, `/library`, `/suggestions` | respectivas páginas em `pages`, `services/globalLibraryService.ts`, `utils/searchEngine.ts`, `utils/scaleSongSettings.ts` |
| Tocar e conduzir | leitor aberto a partir de música ou escala, `/stage-tools`, `/stage-tools/tuner` | `ChordsViewerModal`, `hooks/useLiveWorshipSession.ts`, `hooks/useLiveDirectionFollow.ts`, `components/stage`, `components/nesttuner` |
| Gerir equipe | `/band`, `/users`, `/roles`, `/database` | `BandPage`, `UsersPage`, `RolesPage`, `DatabasePage`. Diretório musical, acesso e cadastros têm permissões diferentes |
| Consultar conta | `/profile`, `/notifications`, `/updates`, `/plans`, `/plan-usage`, `/backup` | páginas homônimas em `pages`, `NotificationContext`, `services/backupService.ts` |
| Operar ambientes especializados | `/curation`, `/curation/:candidateId`, `/debug/session`, `/admin/finops-diagnostics`, `/diagnostics/ai-connection` | guardas específicos em `App.tsx` e `PrivateApp.tsx`, `CurationPage`, `DebugSessionPage` e páginas de diagnóstico |

`TenantOnboarding` depende do estado de acesso. O leitor, o criador global, a importação, o estúdio de medley e os editores abrem dentro da aplicação. Um inventário só por URL perde esses estados.

## Fronteiras e contratos

### Identidade e organização

1. Login nativo ou handoff do Hub fornecem identidade Firebase. A seleção de organização é contexto de trabalho. A autoridade vem de vínculo canônico, contrato do aplicativo e permissões verificadas. Tratar troca de usuário, organização e vencimento como mudanças de contexto.
2. `services/ecosystem/accessContextResolver.ts` e `/api/v1/ecosystem/access-context` participam da resolução. `services/server/organizationAuthorization.ts` e módulos de domínio verificam o acesso no servidor. Os guardas visuais controlam a experiência. As requisições diretas ao Firestore passam pelas Rules. Chamadas Admin exigem validação no backend.
3. Vínculo organizacional, perfil ministerial, especialidade musical e papel de sistema têm finalidades distintas. Convites, solicitações e remoções possuem adaptadores do Hub e camadas de compatibilidade em `services/server/hub*` e `musicScale*Compatibility.ts`. Preservar o escopo de cada vínculo durante a transição de dados legados.
4. Contratos comerciais, cobrança e elegibilidade pertencem ao MillionsNest. Conferir `services/effectiveEntitlements.ts`, `services/server/ecosystemEntitlements.ts` e `hubTrial*`. IA e biblioteca têm controles próprios de uso. Distinguir cota esgotada, ausência de plano e provedor indisponível. Nenhuma ação comercial faz parte desta auditoria.

### Onde os dados vivem

| Fonte | Responsabilidade e cuidados |
|---|---|
| `users`, `organizations/{org}/members/{uid}`, `organization_members` | Identidade, vínculo canônico e projeções compatíveis com dados anteriores. Mudanças de vínculo pertencem ao fluxo do Hub |
| `organizations/{org}/musicscale_members/{uid}`, `roles`, `instruments` | Atribuição interna e referências musicais. Uma especialidade não concede administração |
| `songs`, `scales`, `bandScales`, `fixedBandScales` | Coleções de raiz identificadas por `organizationId`. Respeitar filtro e autoridade por organização mesmo quando um documento é buscado por ID |
| `scales/{id}/responses` e `responseHistory` | Resposta por atribuição, revisão e histórico. Uma cópia do documento pai não inclui essas coleções |
| `eventTypes`, `eventNames`, `locations`, `tags` | Taxonomias para preparar eventos e filtrar músicas |
| `organizations/{org}/notifications` | Avisos por destinatário, leitura e arquivamento. `NotificationContext` acompanha os não arquivados |
| `globalSongs`, `globalLibraryCandidates`, ocorrências | Biblioteca compartilhada, índices de busca, métricas e curadoria. A importação cria ou reconcilia material local |
| `liveSessions` e `medleyTemplates` | Estado da direção e modelos de sequência. Preservar escolha de seguir, alterações locais e ordem persistida |
| Recibos, histórico e outbox | Conservar deduplicação, origem, revisão e destinatário em novas tentativas. Ver [Connect](docs/CONNECT_DURABLE_SCALE_OUTBOX.md) |

A topologia mistura documentos de raiz e subcoleções. `firestore.rules`, `firestore.indexes.json`, consultas e testes de emulador devem evoluir juntos. O catálogo de índices versionado não atesta o estado remoto.

### Caminhos críticos para manutenção

| Fluxo | Contrato que deve sobreviver a uma alteração | Onde validar |
|---|---|---|
| Salvar e publicar | Evento → banda → repertório → revisão. O comando de publicação trata estado, reconciliação, notificações e recibo em transação. Repetir a mesma intenção não deve duplicar avisos | `services/server/scale/musicScaleCommandService.ts`, `services/server/bandScale/idempotencyService.ts`, E2E 10 e 11 |
| Responder | Escala publicada, atribuição ativa, prazo e revisão. `accepted`, `maybe` e `declined` atualizam a resposta e o histórico. Reaplicar uma formação exige reconciliar atribuições | `/api/v1/music-scales/:musicScaleId/my-response`, `musicScaleResponseService.ts` e E2E 11 |
| Tocar na tonalidade certa | Destino segue ajuste da escala → `selectedKey` → `key` → `originalKey`. A origem escrita da cifra é verificada separadamente. O leitor trabalha sobre cópia. Salvar o padrão do acervo é decisão explícita | `utils/scaleSongSettings.ts`, `utils/chordEngine.ts`, `tests/unit/performance-song-key.test.ts` e E2E 10, 14 e 15 |
| Improvisar | Busca local e leitura temporária conservam o roteiro. Inclusão autorizada permite próxima posição ou final, valida âncora, escopo e publicação, e registra recibo | `services/liveScaleInsertApi.ts`, `services/server/scale/liveScaleInsert*.ts` e E2E 14 |
| Importar e curar | Busca no catálogo, prévia, tratamento de duplicatas e importação local. IA passa pelo servidor. Manter limites, normalização e tratamento de indisponibilidade | `/api/library/import`, `/api/ai-import`, `services/server/nestAiProxy.ts`, `functions/src` e E2E 04 e 12 |

### Inicialização, rede e armazenamento

- `hooks/useMusicData.ts` controla gerações, watchdog, tentativas e restauração do cache. Músicas, escalas, formações, tipos e locais compõem o lote crítico. Diretório e taxonomias enriquecem a interface. `/api/v1/music-data/bootstrap` é caminho de recuperação autenticado. `refreshData` volta a chamar o carregamento.
- `lib/musicDataCache.ts` mantém envelope por usuário e organização, fresco por 15 min e reaproveitável até 24 h. Há regras específicas para avaliação do Hub. O cache não concede acesso.
- `services/firebase.ts` usa persistência do navegador no fluxo normal. O modo explícito do emulador pode usar memória. `contexts/MusicDataContext.tsx` coordena a leitura de contingência com `services/offline/stageReadCache.ts`, com limite de 14 dias. `resourcePackManager.ts` grava pacotes e revisões em transações Dexie. Partituras e pads locais têm tabelas distintas. `syncQueue` é legado inerte.
- `vite.config.ts`, `public/sw-migration-rescue.js` e `index.tsx` priorizam atualização do documento inicial. Há pré-cache de ativos e cache em uso do leitor PDF. Distinguir continuar com uma tela já aberta, baixar conteúdo e iniciar o aplicativo sem rede.

## Checklist de navegação para a próxima tarefa

Localizar a rota ou modal → identificar usuário, organização, contrato e capacidade → seguir hook, repositório ou endpoint até o dado → verificar efeitos em avisos, offline e idiomas → abrir os testes do mesmo domínio. Consultar [protocolo de mudança](docs/AI_CHANGE_PROTOCOL.md), [QA](docs/QA_AUTOMATION.md) e [Release Guard](docs/RELEASE_GUARD.md). Atualizar este mapa quando mudar um contrato e preservar no [relatório](AUDIT.md) o resultado histórico da auditoria.
