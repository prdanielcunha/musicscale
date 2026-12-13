# MusicScale · auditoria de produto e engenharia

**13 de dezembro de 2026** · [revisão 43e3fc3](https://github.com/prdanielcunha/musicscale/tree/43e3fc39a83fe50229e4df9381cc4b0bf6db470c) · `0.11.5-beta.0` · Ambiente local com dados fictícios.

[Arquitetura](ARCHITECTURE.md) · [Design System proposto](DESIGN_SYSTEM.md) · [Ordem de execução](ROADMAP.md) · [Capturas](docs/auditoria/)

## Decisão executiva

**Recomendo manter a versão sob revisão antes de uma nova liberação.** A equipe pode iniciar imediatamente a correção dos contratos de acesso e de restauração. A experiência central já entrega valor. O líder consegue preparar um culto e publicar uma escala, o músico responde e lê a cifra no tom do evento. A confiança cai quando o usuário precisa recuperar dados, abrir o app sem conexão ou entender por que uma música sumiu da lista.

O melhor investimento visual inicial é colocar a tarefa pendente à frente de ações secundárias. Em uma tela de 320 × 640, abrir o repertório pode consumir toda a primeira área visível com ações de gerenciamento. Para quem sobe ao palco, chegar à música certa vale mais que outra opção de personalização.

| Próxima decisão | Prioridade | Evidência mais forte |
|---|---|---|
| Resolver a divergência de autorização em revisão restrita | **Crítico** | Duas expectativas falharam novamente em projetos isolados do emulador |
| Garantir que o backup descreva, crie e restaure o que promete | **Alto** | A opção de presença lê outra coleção. A restauração simulada aceitou zero itens e terminou em 100% |
| Recuperar a última página da Biblioteca Viva | **Alto** | 39 documentos ativos renderizáveis resultaram em 30 alcançáveis na simulação |
| Tornar previsível o acesso no palco | **Alto** | O build com worker ativo não abriu em outra aba sem rede. O detalhe de escala permaneceu depois de Voltar |
| Corrigir barreiras de leitura antes de redesenhar | **Alto** | Zoom limitado, contraste medido, ícones sem nome e texto de busca sob a lupa |

**Limites da conclusão.** Nenhuma alteração de código funcional, interface, dados reais ou ambiente remoto. Este relatório registra o comportamento de uma revisão local, sem certificação de produção, de conformidade, de disponibilidade de fornecedores ou de ausência de outros problemas. Os perfis e prioridades são inferências do produto e da suíte. Não houve pesquisa com usuários ou medição da frequência real de cada problema.

## O que preservar

1. **A separação entre repertório e execução.** O músico pode ensaiar em outro tom e decidir onde salvar. A busca durante o culto distingue exploração temporária de inclusão persistente. A cifra monoespaçada e os acordes dourados criam uma identidade legível.
2. **O ciclo da escala.** A sequência Evento, Banda, Repertório e Revisão ajuda o líder a distinguir dados do evento, pessoas e músicas. Os cenários da suíte exercitam publicar, responder, reconciliar, consultar e exportar calendário.
3. **O cuidado com dados distribuídos.** Recibos de idempotência, transações, controle de revisão, troca de organização e cache identificado por usuário e organização merecem testes de preservação.
4. **O carregamento progressivo.** Login independente, rotas sob demanda, leituras em lotes, prévia antes de importar e cache separado do leitor de partituras são boas decisões. O ganho seguinte depende de medir o que acontece depois da entrada.
5. **O acervo de testes.** Há cenários reais de interface, dados sintéticos, duas organizações, múltiplas funções e testes de concorrência, além dos contratos por inspeção de código. Manter os testes de comportamento mesmo ao simplificar o visual.

## Critério de classificação

**Crítico** bloqueia a recomendação de liberação por risco de acesso ou integridade de alta consequência. **Alto** compromete uma tarefa central, recuperação ou acessibilidade. **Médio** gera atrito recorrente ou custo crescente. **Baixo** reduz clareza ou consistência com impacto localizado. A gravidade é da ação recomendada. Uma hipótese de alto impacto continua sendo uma hipótese. Cada ID tem dificuldade, ordem e aceite no [roadmap](ROADMAP.md).

## Evidência funcional e técnica

### A01 · Crítico · Contrato de acesso em revisão privada

Duas asserções negativas da bateria ampliada de regras falharam na primeira execução e na repetição independente. O emulador aceitou as operações que os testes esperavam recusar. Isso confirma divergência entre comportamento e expectativa. Não estabelece por si só a política vigente nem comprova incidente real. Revisar a matriz de autoridade com o responsável pelo Hub, decidir o contrato e exigir prova automatizada para os dois sentidos. Detalhes operacionais são tratados fora do repositório público conforme [SECURITY.md](SECURITY.md).

### A02 · Alto · Backup e restauração

A [tela](docs/auditoria/22-backup-390.png) promete “reinserção perfeita”. A rota de restauração não oferece essa garantia. Para verificar a lógica sem gravar no banco, o serviço TypeScript da revisão foi executado em memória com identidade, perfil, referências, lotes, download e relógio substituídos por objetos de teste. As observações abaixo descrevem o que o serviço solicitou. Não se inferem permissões de escrita remota nem perda real.

| Caso | Resultado observado | Origem |
|---|---|---|
| Exportar escalas e “Respostas de Escalas” | Consultas a `scales` e `bandScales`. As respostas e o histórico estão sob cada escala. O arquivo indica `appVersion: "1.0"` | `pages/BackupPage.tsx:28,286`, `services/backupService.ts:83–92,138–157`, `services/server/scale/musicScaleResponseService.ts:186,236` |
| Escolher “Criar nova música” para o ID sintético `s` | Música, letra e cifra foram endereçadas a `songs/s` com combinação de campos. Não foi gerado novo ID. Uma coincidência de ID pode atualizar o destino | `pages/BackupPage.tsx:738–746` e `services/backupService.ts:327–396` |
| Forçar erro no segundo lote de 101 itens | Primeiro lote de 100 concluído no simulador, segundo rejeitado. A tela tem erro genérico, sem resumo de itens efetivados ou retomada | `services/backupService.ts:322–401`, `pages/BackupPage.tsx:173–200` |
| Restaurar um objeto sem identificador | Zero escritas e progresso de 10 a 100. O serviço resolve normalmente. O chamador trata a resolução como sucesso e agenda recarga | `services/backupService.ts:169–190,329–333` e final da função, `pages/BackupPage.tsx:189–198` |

Antes da escrita, validar versão, organização, estrutura e referências. Exibir simulação com destinos, conflitos e exclusões. Separar exportação de repertório da recuperação administrativa. Definir explicitamente quais dados pessoais entram no arquivo e quais não podem ser restaurados localmente. Testar as relações entre música, tom, escala e presença depois de restaurar em uma organização descartável.

### A03 · Alto · Últimos resultados da Biblioteca Viva

`pages/LibraryPage.tsx:373–420,467–481` pede 30 itens e só continua se `hasMore` for verdadeiro. Sem termo de busca, `services/globalLibraryService.ts:208–237` busca até 40, filtra os ativos e retorna até 30. A decisão de continuar exige 40 documentos lidos. Se houver 31–39 ativos na janela final, os excedentes são omitidos. O cursor existe, mas o consumidor deixa de avançar.

O teste isolado executou `getGlobalSongs` com um adaptador determinístico para `getDocs`, `limit` e `startAfter`. Todos os documentos eram ativos e ordenados. A contagem para quando o serviço sinaliza fim.

| Disponíveis | 29 | 30 | 31 | 35 | 39 | 40 | 41 | 61 | 69 | 70 |
|---|---|---|---|---|---|---|---|---|---|---|
| Alcançáveis | 29 | 30 | 30 | 30 | 30 | 40 | 41 | 60 | 60 | 70 |

Os 19 testes de busca com emulador passaram. O caso de limite acima complementa esses testes e deve ser reproduzido com Firestore antes da correção. Em pesquisas com texto, a função também limita a saída e informa fim. Validar se isso é uma escolha intencional de relevância. Na falha de carregamento, o bloco de captura registra o erro sem oferecer nova tentativa local. Um catálogo vazio e uma leitura interrompida precisam de mensagens diferentes.

### A04 · Alto · Iniciar sem conexão

Uma página de controle local registrou o `dist/sw.js` original do build em uma origem descartável. Com o worker em `activated`, a entrada exibiu “MusicScale” online. Depois de desligar o servidor e ativar o modo offline no Chromium, outra aba recebeu `ERR_INTERNET_DISCONNECTED` em `/login`, `/` e `/scales`. Duas tentativas anteriores de observar diretamente o cache durante a migração não produziram resultado confiável e foram descartadas.

`vite.config.ts` exclui HTML do pré-cache e define `navigateFallback: null`. `public/sw-migration-rescue.js` remove documentos antigos por uma razão válida, a atualização da versão. `tests/ui/pwa-release-freshness.test.ts` protege essa intenção. A prova cobre inicialização do documento, sem autenticação real. Não demonstra que um leitor já aberto perde conteúdo. Testar separadamente PWA instalado, sessão autorizada, escala baixada e perda de rede. Até lá, explicar que abrir o leitor antes de desconectar é a opção prudente. Avaliar uma entrada offline versionada e restrita a leitura, preservando renovação, expiração e troca de conta.

### A05 · Alto · Voltar e fechar detalhe

A partir do painel, a navegação interna usada pela suíte abriu `/scales/scale_a_published`. Escape não fechou o detalhe. O comando Voltar do navegador mudou o caminho para `/` e o título de fundo para “Olá, Líder.”, mas o botão de editar e a [folha do evento](docs/auditoria/35-voltar-390.png) continuaram visíveis. O fechamento explícito e o clique no fundo são caminhos diferentes.

`pages/ScalesPage.tsx:706–732` abre o detalhe pelo ID. `contexts/ModalContext.tsx:406–425,627,1072` mantém o estado acima das rotas. Sincronizar saída e retorno usando a origem do diálogo. Proteger edições não salvas e devolver o foco ao acionador. Repetir também por link de convite, notificação e histórico nativo em telefone.

### A06 · Alto · Busca, leitura e acessibilidade

- **Busca sobreposta.** Em `/songs` a 390 px, o campo começa em x=36, tem 16 px de recuo e a lupa ocupa x=52–72. A 1440 px são 221, 16 e 237–257. O texto começa sobre a lupa nas duas larguras. `pages/SongsPage.tsx:778–790` pede `pl-11`, mas `index.html:124–136` aplica recuo global de 16 px. A [mesma aparência](docs/auditoria/09-chords-390.png) ocorre em Cifras e Letras.
- **Zoom.** `index.html:6` limita a escala e solicita desativação do zoom. O navegador pode ignorar a restrição. Removê-la e testar ampliação e rolagem com barras fixas.
- **Nome e foco.** O botão de fechar em `components/scales/ScaleDetailModal.tsx:738` não tem nome acessível. O axe marcou sete botões em Banco de Dados e seletores em cinco estados. A paleta transferiu o foco para “Fechar” e oito Tab permaneceram no editor de escala. Esse trecho não prova contenção completa. Escape com foco em campo não fechou o formulário no ensaio.
- **Contraste.** Texto legal do login 3,65∶1, artista no detalhe 3,81∶1, texto do convite 4,18∶1. Todos pequenos. O par branco e azul claro também precisa ser revisto no componente de botão. Em [320 × 640](docs/auditoria/01-login-320.png), “Ajuda” flutua sobre o trecho legal. Medir a área clicável com zoom e teclado virtual.
- **Amostra automatizada.** axe em 32 estados do Chromium a 390 px, regras com etiquetas WCAG A e AA até 2.2. Houve sinalização de viewport em 32, divergência entre texto e nome em 28, contraste em 8, seletor sem nome em 5, botão sem nome em 4, atributo ARIA inadequado em 1 e lista em 1. As contagens são por estado, com repetição do cabeçalho. Não equivalem a 81 defeitos distintos. Conferir diferenças de nome manualmente com leitor de tela e comando por voz.

### A07 · Médio · Prioridade operacional e navegação

O [painel do líder](docs/auditoria/03-inicio-390.png) avisa que há um rascunho enquanto oferece criar outro antes de retomá-lo. `pages/DashboardPage.tsx:638–640,669–675` permite o atalho nesse estado e `components/dashboard/HomeFocusCard.tsx:550` apresenta a continuação mais abaixo. O painel do músico coloca a presença depois do repertório. No celular, avisos transitórios cobrem parte do cabeçalho. Medir abandonos antes de concluir que isso causa perda de respostas.

Em [Músicas a 320 px](docs/auditoria/08-songs-320.png), as ações ocupam a primeira tela sem exibir uma música. No desktop, a lateral recolhida é econômica, mas depende de reconhecimento de ícones. Integrantes, Usuários, Equipe e Permissões e Funções misturam termos de pessoa e acesso. Simplificar a entrada e conservar a distinção entre competência musical e autoridade administrativa.

### A08 · Baixo · Plural e localização

A [caixa do músico](docs/auditoria/33-avisos-390.png) mostrou “Você tem 7 notificação não lida”. `pages/NotificationsPage.tsx:226–227` usa contagem com `defaultValue_plural` e `locales/pt.json:1720–1721` usa o sufixo antigo. `tests/setup.ts` simula traduções. Cobrir 0, 1 e vários com o motor real. Há textos fixos em português na restauração e mistura de idiomas no diagnóstico interno. Conferir PT, EN e ES nas jornadas críticas.

### A09 · Alto · Previsibilidade do QA

O teste de revisão de tom compara identidade de objeto em `scripts/test_ms_scale_review_02.ts:120–123`. `utils/scaleSongSettings.ts:68–98` cria cópia, resolve a origem da cifra e normaliza o tom de destino. Para o caso D/C/B do teste, o objeto de entrada deve permanecer intacto. O contrato por identidade é incompatível com a implementação. A falha não comprova transposição errada. Conferir conteúdo, não mutação, idempotência e persistência local antes de atualizar o contrato.

A suíte padrão pula os casos dependentes do emulador. Os passos explícitos de `.github/workflows/musicscale-qa.yml` não cobrem todos os nove arquivos condicionados. Os contratos textuais também dependem de quebra de linha e ambiente Unix. Separar execução de evidência de comportamento de inspeções de fonte. Evitar que um resultado parcial pareça aprovação completa.

### A10 · Médio · Inicialização, consultas e renderização

`hooks/useMusicData.ts:286–368` solicita seis listas críticas, três secundárias e dois enriquecimentos. `contexts/ApiContext.tsx` posterga leituras e `lib/firestore-utils.ts` restringe por organização. Adiar a leitura melhora a disputa inicial por recursos, mas nessas chamadas não há janela por data nem paginação. A recuperação em `services/server/musicDataBootstrap.ts:38–47,89–105` lê o conjunto crítico inteiro e pode acrescentar duas consultas sequenciais. `contexts/NotificationContext.tsx:79–118` acompanha todos os avisos não arquivados do destinatário, reconstrói e ordena o conjunto a cada snapshot.

Entre as linhas 420–713 do hook há junções repetidas por `find` dentro de `map`, seguidas de novas projeções e gravação de músicas avulsas e aninhadas. `MusicDataContext` distribui muitas coleções no mesmo valor. Há potencial de atualizações de componentes não relacionados. Não há contagem de commits React, leituras faturadas ou latência de clientes nesta auditoria.

**Experimento reproduzível.** Foi usado `writeMusicDataCache` da revisão com `setItem` em memória, 1.000 caracteres ASCII de cifra e 500 de letra por música, seis referências por escala, listas auxiliares vazias e uma escala para cada dez músicas. A coluna comparativa omite apenas `populatedScales`. Tempo mediano de 21 repetições após quatro aquecimentos no Node 22. Bytes UTF-8 do JSON. Não inclui disco, custo da recomposição, Firestore ou interface.

| Músicas / escalas | Envelope com projeção | Sem projeção duplicada | Tempo em ms com / sem |
|---|---:|---:|---:|
| 100 / 10 | 259.956 B | 162.306 B | 0,42 / 0,32 |
| 500 / 50 | 1.300.436 B | 811.506 B | 2,34 / 1,28 |
| 2.500 / 250 | 6.508.936 B | 4.061.356 B | 11,95 / 6,25 |

A representação alternativa ocupou cerca de 38% menos bytes nesse modelo. O ganho líquido no aparelho depende da reconstrução e das consultas. `lib/musicDataCache.ts:96–101` absorve falhas de escrita. Uma exceção de cota simulada retornou o mesmo `undefined` de uma gravação bem-sucedida. Não afirmar sucesso de download com base nessa chamada. Medir tamanho, taxa de acerto, descarte por cota e tempo até primeira ação sem coletar conteúdo. Avaliar mapas por ID e [paginação por cursor](https://firebase.google.com/docs/firestore/query-data/query-cursors) antes de mudar o modelo do banco.

### A11 · Médio · Escrita durante a leitura e integridade de funções

`hooks/useMusicData.ts:562–615` identifica funções-padrão por texto e tenta criar as ausentes em segundo plano. `lib/BaseRepository.ts:99–114` usa nova referência de documento. Os erros dessa etapa retornam `null` para não bloquear o diretório. Uma inicialização simultânea pode produzir trabalho duplicado. Ainda falta reproduzir duplicação efetiva. Testar duas sessões autorizadas simultâneas, funções renomeadas e troca de organização antes de decidir como provisionar funções por identidade estável.

### A12 · Médio · Privacidade, diagnóstico e recursos

`contexts/ToastContext.tsx:73–79` classifica sucesso como “delight” e envia o início do texto da mensagem ao rastreador. `services/emotionTelemetry.ts` mantém uma lista crescente na sessão, programa requisições e ignora falhas. `server.ts:3380` registra contexto. O ensaio local registrou mensagens sintéticas. Não se mediu memória em uma sessão longa, retenção remota ou ocorrência de dados pessoais reais. Substituir texto livre por códigos de operação e resultado, limitar o histórico e validar descarte e amostragem. Sucesso de uma operação não mede satisfação do usuário.

A página de diagnóstico exibe objetos brutos e identificadores. Evitar compartilhar capturas dessa tela. Antes de orientar suporte a solicitar um diagnóstico, criar resumo sanitizado. Inventariar ainda o que permanece no dispositivo ao sair, trocar de organização ou remover um pacote. `removeOfflineResourcePack` apaga o manifesto. Conteúdos compartilhados exigem política de referência e expiração. Isso não comprova leitura entre usuários.

### A13 · Alto · Dependências e reprodução do build

- `npm outdated --json` listou 37 entradas na raiz e 5 em Functions. Em 29 e 2 respectivamente, a versão instalada difere da permitida pelo intervalo. Exemplos da raiz, instalado → permitido nesta consulta, são React 19.2.5 → 19.3.1, Vite 6.4.3 → 6.4.6, React Router DOM 7.18.2 → 7.18.7 e i18next 26.2.0 → 26.7.2. Firebase 12.13.0 está fixo. Não atualizar automaticamente entre versões principais.
- `npm audit --omit=dev --json` reportou na raiz 43 entradas, sendo 3 críticas, 16 altas, 22 moderadas e 2 baixas. Functions teve 16, sendo 2 críticas, 3 altas e 11 moderadas. São árvores com sobreposição. Não somar como falhas independentes. A severidade vem do registro e não comprova exposição em produção. Triagem de alcance deve ser privada e separar pacote instalado, artefato servido e código executável.
- Há lockfiles de npm e Bun. O fluxo principal usa npm, com `npm install` no primeiro job e `npm ci` em outros. O Playwright está vinculado à imagem de CI. Atualizar cliente, imagem e navegadores juntos. A árvore de Functions declara Node 22 e uma versão principal de `firebase-functions` diferente da raiz. Validar ambas. Referências de interpretação dos relatórios em [npm outdated](https://docs.npmjs.com/cli/v11/commands/npm-outdated/) e [npm audit](https://docs.npmjs.com/cli/v11/commands/npm-audit/).

### A14 · Médio · Organização do código

`server.ts` tem 6.139 linhas, `UsersPage.tsx` 2.172, `ChordsViewerModal.tsx` 2.115, `components/scales/ModernScaleForm.tsx` 1.974 e `ModalContext.tsx` 1.281. Tamanho é um indicador de revisão, sem provar defeito. O problema concreto é a concentração de ciclos de vida distintos, como rotas, estado do editor, áudio, atalhos e persistência. A pasta `services/server/scale` já demonstra separação por comando. Extrair por comportamento coberto, começando por paginação e restauração. `npm run lint` chama apenas TypeScript. Não usar seu sucesso como evidência de análise estática abrangente.

### A15 · Alto · Validação de palco em WebKit

O Chromium completou as provas de pad e metrônomo. No WebKit móvel do Windows o metrônomo relatou `WEB_AUDIO_UNSUPPORTED` e o pad permaneceu parado. Uma página local independente retornou `undefined` para o construtor de áudio no WebKit instalado e `function` no Chromium. Ver `components/common/Metronome.tsx:77–84`, `services/stagePadEngine.ts:200` e `tests/e2e/13-stage-tools-audio.spec.ts`. Esta limitação do ambiente não comprova falha do Safari em aparelho Apple.

No primeiro WebKit móvel, a prova de leitor excedeu 60 s. O trace registra perda do controle “Subir 1 semitom” durante a tentativa de clique. Há ocultação intencional após 3.200 ms em `components/songs/ChordsViewerModal.tsx:153,382–403`. A relação causal permanece pendente. Medir o primeiro toque depois da inatividade e considerar manter os controles durante foco e interação.

## Cobertura visual por tarefa

[Galeria dos originais](docs/auditoria/) · Os números dos arquivos identificam capturas. Os sufixos 320, 390, 768 e 1440 indicam a largura CSS nas capturas complementares. A suíte também gerou originais em densidade nativa. Os registros de 25 e 27 foram retidos fora da galeria por serem, respectivamente, redirecionamento repetido e diagnóstico com identificadores.

| Entrada estreita | Rascunho do líder | Resposta do músico | Leitor no palco |
|---|---|---|---|
| <img src="docs/auditoria/01-login-320.png" width="190" alt="Ajuda cobrindo parte do aviso legal"> | <img src="docs/auditoria/03-inicio-390.png" width="190" alt="Criar aparece acima do rascunho"> | <img src="docs/auditoria/32-musico-390.png" width="190" alt="Ações de presença abaixo da lista de músicas"> | <img src="docs/auditoria/40-leitor.png" width="190" alt="Cifra em dourado com seção, tablatura recolhida e controles"> |

| Passo | Evidência | Avaliação e ação |
|---|---|---|
| 1. Entrar e aceitar convite | [Login](docs/auditoria/01-login-1440.png), [e-mail](docs/auditoria/02-email-390.png), [convite](docs/auditoria/28-join-org_a-390.png) | Direto, com ressalva alta de zoom e contraste. Passagem por `/start` observada. Sem aceite externo |
| 2. Retomar trabalho | [Líder](docs/auditoria/03-inicio-1440.png), [músico](docs/auditoria/32-musico-390.png), [paleta](docs/auditoria/30-criar-390.png) | Boa diferenciação de perfis. Prioridade média para reorganizar a ação inicial |
| 3. Preparar o culto | [Escalas](docs/auditoria/04-scales-390.png), [editor](docs/auditoria/31-form-390.png), [tablet](docs/auditoria/51-editor-tablet.png), [detalhe](docs/auditoria/52-escalas-tablet.png) | Sequência clara. Prioridade alta para fechar e voltar sem manter uma folha residual |
| 4. Montar a banda | [Fixas](docs/auditoria/06-band-scales-390.png), [vínculo](docs/auditoria/07-formacao-390.png), [editar](docs/auditoria/47-editar.png), [excluir](docs/auditoria/48-excluir.png) | Boa separação de formação e evento. Manter cancelamento explícito e melhorar o nome dos controles |
| 5. Encontrar material | [Músicas](docs/auditoria/08-songs-320.png), [cifras](docs/auditoria/09-chords-390.png), [letras](docs/auditoria/10-lyrics-390.png), [música](docs/auditoria/37-musica.png) | Alta para colisão na busca. Média para excesso de ações e variação de alinhamento entre abas |
| 6. Ampliar acervo | [Biblioteca vazia](docs/auditoria/11-library-390.png), [prévia](docs/auditoria/36-biblioteca.png), [indicações](docs/auditoria/12-suggestions-390.png) | Prévia informativa antes de importar. Alta para paginação e recuperação de erros |
| 7. Responder à convocação | [Aviso](docs/auditoria/15-notifications-390.png), [vários](docs/auditoria/33-avisos-390.png), [presença](docs/auditoria/34-presenca-390.png) | A jornada funciona. Mostrar participação mais cedo e corrigir plural |
| 8. Ensaiar e tocar | [PDF](docs/auditoria/38-pdf.png), [texto](docs/auditoria/39-texto.png), [leitor WebKit](docs/auditoria/50-leitor-webkit.png), [transposta](docs/auditoria/53-transposta.png), [letra](docs/auditoria/54-letra.png) | Boa leitura e alinhamento na amostra. Alta para validação em aparelho e retorno offline |
| 9. Improvisar | [Ferramentas](docs/auditoria/41-ferramentas.png), [busca](docs/auditoria/42-busca.png), [inclusão](docs/auditoria/43-inclusao.png), [tom](docs/auditoria/44-tom.png) | Preservar a distinção entre experimentar, inserir e salvar. Validar a clareza do destino com músicos |
| 10. Usar ferramentas de palco | [Palco](docs/auditoria/13-stage-tools-390.png), [metrônomo](docs/auditoria/45-metronomo.png), [pad](docs/auditoria/46-pad.png), [contingência](docs/auditoria/14-tuner-390.png) | Estados de áudio claros no Chromium. Afinador externo bloqueado no ensaio. Só a recuperação após 15 s foi avaliada |
| 11. Administrar | [Integrantes](docs/auditoria/17-band-390.png), [usuários](docs/auditoria/18-users-390.png), [busca vazia](docs/auditoria/49-vazio.png), [funções](docs/auditoria/19-roles-390.png), [cadastros](docs/auditoria/20-database-390.png) | Média para a duplicidade de entradas e alta para o nome acessível de ações de cadastro |
| 12. Gerir conta e continuidade | [Perfil](docs/auditoria/21-profile-390.png), [backup](docs/auditoria/22-backup-390.png), [planos](docs/auditoria/23-plans-390.png), [uso](docs/auditoria/24-plan-usage-390.png), [novidades](docs/auditoria/16-updates-390.png) | Restauração exige revisão de alta prioridade. Hierarquia de novidades ocupa boa parte da tela antes do primeiro recurso. Catálogo remoto isolado |
| 13. Consultar diagnósticos | [IA](docs/auditoria/29-ia-390.png), [acesso restrito](docs/auditoria/26-admin-finops-diagnostics-390.png) | Estados iniciais e de restrição compreensíveis. A curadoria redirecionou ao painel. O diagnóstico de sessão requer cuidado com privacidade |

O catálogo visual cobre as rotas encontradas e os principais estados alcançados com as contas sintéticas. Não cobre todas as combinações de modais, planos e flags. Não foi possível avaliar o interior da curadoria, detalhe de candidato, FinOps autorizado, afinador externo, onboarding de uma organização sem vínculo, cobrança, entrega de notificações externas ou serviços reais de IA. Não foram exercitados microfone, leitor de tela, áudio físico, atualização sobre instalação antiga nem sessões longas em aparelhos reais. As fontes externas foram simuladas pela suíte e as métricas tipográficas podem variar.

## Protocolo e resultados de QA

### Ambiente

- Revisão fixa no Windows, instalação dos dois lockfiles com `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline` na raiz e com `--prefix functions`. Na instalação, Node 24.11.1 e npm 11.6.2 geraram aviso de versão do motor. Para os testes foi selecionado Node 22.24.0 conforme a linha da CI e das Functions. Vitest 4.1.10, Playwright 1.62.1, Java 21 e emulador Firestore 1.22.0.
- Projeto descartável `demo-musicscale`. Auth em `127.0.0.1:9099` e Firestore em `127.0.0.1:8080`, servidor de desenvolvimento em `127.0.0.1:3000` com modo E2E, restrição local de rede e simulações da suíte. Sem arquivo de ambiente de produção. O setup prepara sete usuários fictícios e duas organizações. Repetir apenas em emuladores próprios e descartáveis porque o setup limpa a base.
- Capturas em português, fuso de São Paulo. Inspeção de login, líder e músico, com cenários adicionais de acesso pela suíte. Janelas de 1440 × 900 e 390 × 844 px, amostras a 768 × 1024 e 320 × 640 px. Verificação de geometria, navegação, foco e contraste, inclusive busca e estados vazios. O percurso automatizado acrescenta perfis Pixel 5, iPhone 12 e iPad Mini simulados. Uma janela estreita de desktop não reproduz o teclado, as áreas seguras nem as permissões de um telefone.
- Instrumentação temporária fora do código rastreado. Adaptadores em memória para A02, A03 e A10, origem de teste para A04. Somente evidências visuais revisadas integram a galeria. Logs, arquivos de sessão e dados de diagnóstico foram excluídos da publicação.

### Resultados por bateria

| Verificação | Resultado local | Interpretação |
|---|---|---|
| `npm run lint` e `npm run build` | Ambos passaram | TypeScript e empacotamento. A existência de alerta de tamanho permanece relevante |
| `npm --prefix functions run lint`, `npm --prefix functions run build` e `npm run test:functions` | Passaram | Inclui os quatro scripts de teste do pacote. Sem implantação |
| `npm run test:release:core`, `npm run test:song-discovery`, `npm run test:perf:shell-split` e `npm run test:perf:login-deferral` | Passaram | Exercitam contratos específicos, inclusive divisão de código e adiamento do login |
| `node --test scripts/release-guard.nodecheck.mjs` | 4/4 | Testes locais do mecanismo. Não equivalem à aprovação de uma promoção |
| `npm run test:release:scale-review` | Primeiro bloco 21/21, segundo 33/34 | Divergência de identidade no cenário 10, A09 |
| `npm run test:ui -- --maxWorkers=5` | 310 arquivos, 2.300 passaram, 40 falharam, 175 pulados na primeira execução | Abaixo, a reconciliação por caso e ambiente |
| Nove arquivos com Firestore local | 186/188 após repetição | Incluem 13 casos já contados na bateria geral. Duas divergências permanecem, A01 |

**Vitest consolidado · 2.513 de 2.515 casos passaram após repetições dirigidas.** As 40 falhas iniciais passaram em ambiente ajustado. Em 33 casos era necessário permitir servidor HTTP em loopback (`EACCES`). Cinco comparações de texto passaram ao extrair a mesma revisão com LF em lugar de CRLF. Dois casos de integração de shell passaram com Git Bash e Python, usando o simulador de linha de comando do repositório. Não houve chamada operacional à nuvem.

Na bateria com emulador, a primeira execução em série passou em 131 casos, registrou duas falhas e deixou 55 sem executar por tempo de preparação. Os 55 passaram com `hookTimeout` de 60 s e `testTimeout` de 30 s. Os dois resultados divergentes persistiram inclusive na cópia com LF. A contagem consolidada substitui o resultado anterior de cada caso. Não houve execução única inteiramente verde. Não foi medida cobertura percentual por linha, função ou ramo.

### Peso do build

O processo indicou 148 entradas no pré-cache, 4.385,75 KiB, além do relatório específico dos três recursos de marca. O maior pacote abaixo ultrapassa o limiar de aviso do build.

| Arquivo JavaScript | kB | kB em gzip |
|---|---:|---:|
| `firebase` | 647,94 | 152,26 |
| `ScoreReader` | 449,33 | 132,02 |
| `PrivateApp` | 433,66 | 128,16 |

O leitor tem carregamento sob demanda. Não somar esses valores para estimar a primeira visita. Distinguir a transferência para a rota em uso, o preenchimento de cache pelo worker e o custo de execução. Medir com cache frio e quente antes de dividir pacotes ou alterar o Firebase. A duração dos testes locais não é uma medida de latência de um músico em uso real.


### Playwright · 136 combinações de cenário e perfil

| Perfil | Passaram após repetição | Pulados por perfil | Falhas remanescentes |
|---|---:|---:|---:|
| Desktop Chromium | 32 | 2 | 0 |
| Celular Chromium | 34 | 0 | 0 |
| Celular WebKit | 32 | 0 | 2 |
| Tablet WebKit | 30 | 2 | 2 |
| **Total** | **128** | **4** | **4** |

`npm run test:e2e:run -- --max-failures=6`, um trabalhador e sem repetição automática. Em 29,4 minutos, 119 passaram, quatro foram pulados por desenho da suíte, seis falharam e sete ficaram sem executar. Os pulos correspondem à navegação inferior e à criação central em perfis que não usam a versão de celular. Os quatro resultados de áudio correspondem a metrônomo e pad nos dois perfis WebKit, conforme A15.

Uma nova execução direcionada pelos nomes dos testes, com a base sintética reinicializada e limite de 90 s, concluiu os sete pendentes e aprovou duas repetições em 3,4 minutos. O teste de persistência de tom e BPM no desktop coincidiu antes com uma recarga do servidor de desenvolvimento durante a preparação de uma cópia de teste. O leitor WebKit móvel passou em 21,3 s na repetição. Não se demonstrou defeito determinístico nesses dois casos. Repetir em ambiente sem escrita concorrente no diretório observado e conferir o leitor após inatividade.

### Decisões que ainda precisam de evidência

| Hipótese | Prioridade | Próxima prova que muda a decisão |
|---|---|---|
| A inicialização sem rede atende quem baixou a escala | Alto | Abrir o app instalado depois de encerrar o processo. Separar entrada, sessão e acesso aos arquivos, A04 |
| A interface esconde o primeiro toque após pausa ou dificulta confirmar presença | Alto para o leitor, médio para o painel | Observar músicos em ensaio, incluir suporte de instrumento, teclado e ampliação, A06, A07 e A15 |
| A carga de catálogos grandes prejudica a primeira ação | Médio | Medir tempo, memória, consultas e renderizações em aparelho intermediário antes e depois de uma alteração isolada, A10 |
| O provisionamento em paralelo duplica funções e o histórico local cresce demais | Médio | Ensaios independentes de duas sessões e de sessão longa, com troca de conta, quota e remoção de pacote, A11 e A12 |

As demais decisões de acesso, recuperação e dependências têm critérios próprios no [plano de evolução](ROADMAP.md). Ver também a [proposta de componentes, cores e interação](DESIGN_SYSTEM.md).

<details>
<summary>Comparar a mesma superfície em diferentes larguras</summary>

Cada link abre o PNG original. Um traço indica que não há captura publicada nesse tamanho. As vistas adicionais do leitor e das ferramentas estão na tabela por tarefa e na [galeria](docs/auditoria/).

| Tela | 320 | 390 | 768 | 1440 |
|---|---|---|---|---|
| 01 · Entrada | [Ver](docs/auditoria/01-login-320.png) | [Ver](docs/auditoria/01-login-390.png) | — | [Ver](docs/auditoria/01-login-1440.png) |
| 02 · E-mail | — | [Ver](docs/auditoria/02-email-390.png) | — | [Ver](docs/auditoria/02-email-1440.png) |
| 03 · Início do líder | [Ver](docs/auditoria/03-inicio-320.png) | [Ver](docs/auditoria/03-inicio-390.png) | [Ver](docs/auditoria/03-inicio-768.png) | [Ver](docs/auditoria/03-inicio-1440.png) |
| 04 · Escalas | [Ver](docs/auditoria/04-scales-320.png) | [Ver](docs/auditoria/04-scales-390.png) | [Ver](docs/auditoria/04-scales-768.png) | [Ver](docs/auditoria/04-scales-1440.png) |
| 05 · Evento publicado | — | [Ver](docs/auditoria/05-scales-scale_a_published-390.png) | — | [Ver](docs/auditoria/05-scales-scale_a_published-1440.png) |
| 06 · Escalas de banda | — | [Ver](docs/auditoria/06-band-scales-390.png) | — | [Ver](docs/auditoria/06-band-scales-1440.png) |
| 07 · Formação | — | [Ver](docs/auditoria/07-formacao-390.png) | — | [Ver](docs/auditoria/07-formacao-1440.png) |
| 08 · Músicas | [Ver](docs/auditoria/08-songs-320.png) | [Ver](docs/auditoria/08-songs-390.png) | [Ver](docs/auditoria/08-songs-768.png) | [Ver](docs/auditoria/08-songs-1440.png) |
| 09 · Cifras | — | [Ver](docs/auditoria/09-chords-390.png) | — | [Ver](docs/auditoria/09-chords-1440.png) |
| 10 · Letras | — | [Ver](docs/auditoria/10-lyrics-390.png) | — | [Ver](docs/auditoria/10-lyrics-1440.png) |
| 11 · Biblioteca Viva | — | [Ver](docs/auditoria/11-library-390.png) | — | [Ver](docs/auditoria/11-library-1440.png) |
| 12 · Sugestões | — | [Ver](docs/auditoria/12-suggestions-390.png) | — | [Ver](docs/auditoria/12-suggestions-1440.png) |
| 13 · Palco | [Ver](docs/auditoria/13-stage-tools-320.png) | [Ver](docs/auditoria/13-stage-tools-390.png) | [Ver](docs/auditoria/13-stage-tools-768.png) | [Ver](docs/auditoria/13-stage-tools-1440.png) |
| 14 · Afinador sem serviço | — | [Ver](docs/auditoria/14-tuner-390.png) | — | [Ver](docs/auditoria/14-tuner-1440.png) |
| 15 · Avisos | — | [Ver](docs/auditoria/15-notifications-390.png) | — | [Ver](docs/auditoria/15-notifications-1440.png) |
| 16 · Novidades | — | [Ver](docs/auditoria/16-updates-390.png) | — | [Ver](docs/auditoria/16-updates-1440.png) |
| 17 · Integrantes | — | [Ver](docs/auditoria/17-band-390.png) | — | [Ver](docs/auditoria/17-band-1440.png) |
| 18 · Usuários | [Ver](docs/auditoria/18-users-320.png) | [Ver](docs/auditoria/18-users-390.png) | [Ver](docs/auditoria/18-users-768.png) | [Ver](docs/auditoria/18-users-1440.png) |
| 19 · Funções | — | [Ver](docs/auditoria/19-roles-390.png) | — | [Ver](docs/auditoria/19-roles-1440.png) |
| 20 · Cadastros | — | [Ver](docs/auditoria/20-database-390.png) | — | [Ver](docs/auditoria/20-database-1440.png) |
| 21 · Perfil | — | [Ver](docs/auditoria/21-profile-390.png) | — | [Ver](docs/auditoria/21-profile-1440.png) |
| 22 · Backup | — | [Ver](docs/auditoria/22-backup-390.png) | — | [Ver](docs/auditoria/22-backup-1440.png) |
| 23 · Planos | — | [Ver](docs/auditoria/23-plans-390.png) | — | — |
| 24 · Uso do plano | — | [Ver](docs/auditoria/24-plan-usage-390.png) | — | [Ver](docs/auditoria/24-plan-usage-1440.png) |
| 26 · FinOps restrito | — | [Ver](docs/auditoria/26-admin-finops-diagnostics-390.png) | — | [Ver](docs/auditoria/26-admin-finops-diagnostics-1440.png) |
| 28 · Convite | — | [Ver](docs/auditoria/28-join-org_a-390.png) | — | [Ver](docs/auditoria/28-join-org_a-1440.png) |
| 29 · IA | — | [Ver](docs/auditoria/29-ia-390.png) | — | [Ver](docs/auditoria/29-ia-1440.png) |
| 30 · Criação global | — | [Ver](docs/auditoria/30-criar-390.png) | — | — |
| 31 · Editor de escala | — | [Ver](docs/auditoria/31-form-390.png) | — | [Ver](docs/auditoria/31-form-1440.png) |
| 32 · Início do músico | — | [Ver](docs/auditoria/32-musico-390.png) | — | [Ver](docs/auditoria/32-musico-1440.png) |
| 33 · Avisos do músico | — | [Ver](docs/auditoria/33-avisos-390.png) | — | — |
| 34 · Presença | — | [Ver](docs/auditoria/34-presenca-390.png) | — | [Ver](docs/auditoria/34-presenca-1440.png) |
| 35 · Voltar no navegador | — | [Ver](docs/auditoria/35-voltar-390.png) | — | — |

</details>
