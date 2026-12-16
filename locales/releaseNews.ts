export const releaseNewsTranslations = {
  pt: {
    operationalFixesBeta0131: {
      refinements: {
        title: "Localização e carregamento",
        items: [
          { date: '16/12', text: "A Biblioteca Viva e a lista de escalas usam rótulos e contagens nos três idiomas; uma música aparece no singular." },
          { date: '16/12', text: "O carregamento usa índices locais para evitar buscas repetidas de músicas, equipes e classificações." },
          { date: '16/12', text: "Em Perfil, alterne Claro e Escuro independentemente da cor ambiente. O leitor de palco mantém a superfície escura; a revisão de escalas usa o idioma selecionado." },
          { date: '16/12', text: "No Black, a cor ambiente fica mais contida e o menu lateral usa vidro escuro. O fundo do documento acompanha a cor ambiente para a barra de status do navegador." },
        ],
      },
    },
    stageNavigationBeta013: {
      "title": "Palco sempre à mão",
      "description": "Uma navegação translúcida que se adapta à rolagem e controles de cifra que você pode manter visíveis durante a apresentação.",
      "stage": {
        "how": "Abra uma cifra em Performance e ative Fixar controles de palco em Ferramentas. Nas páginas gerais, a navegação se compacta ao rolar e volta ao repousar."
      },
      "refinements": {
        "title": "Navegação e palco",
        "items": [
          {
            "date": "16/12",
            "text": "A barra inferior usa vidro localizado e retorna ao tamanho completo após a rolagem nas páginas gerais."
          },
          {
            "date": "16/12",
            "text": "Os controles fixados permanecem visíveis durante a sessão; a ordem da escala e os controles em foco também suspendem o ocultamento automático."
          }
        ]
      }
    },
    readerBeta012: {
      "title": "Sua cifra, do seu jeito",
      "description": "Personalize fontes, cores e notação musical com prévia instantânea. As tablaturas mantêm a base harmônica visível para toda a banda.",
      "appearance": {
        "how": "Abra uma música em Performance, toque em Ferramentas e expanda Aparência. Confira a prévia antes de voltar à cifra."
      },
      "refinements": {
        "title": "Integridade musical e navegação",
        "items": [
          {
            "date": "15/12",
            "text": "A importação preserva versos e acordes após marcadores de tablatura."
          },
          {
            "date": "15/12",
            "text": "Sugestões de reparo por IA são rejeitadas quando a verificação detecta perda de conteúdo protegido."
          },
          {
            "date": "15/12",
            "text": "Formações preservam o rascunho ao cancelar a confirmação de saída."
          }
        ]
      }
    },
    recoveryBeta0116: {
      refinements: {
        title: "Restauração e equipe",
        items: [{ date: '15/12', text: "Retome uma importação interrompida e encontre integrantes com menos rolagem no celular." }],
      },
    },
    libraryStabilityBeta0115: {
      refinements: {
        title: "Estabilidade da Biblioteca Viva",
        items: [{ date: '08/12', text: "Melhor estabilidade ao sair da Biblioteca Viva enquanto uma pesquisa ou o carregamento inicial de métricas está em andamento." }],
      },
    },
    operationalFixesBeta0114: {
      refinements: {
        title: "Estabilidade e ajustes operacionais",
        items: [
          { date: '07/12', text: "A opção de duração personalizada da escala permanece editável, inclusive quando o valor coincide com uma opção pronta." },
          { date: '07/12', text: "Gestos da Biblioteca Viva evitam ações involuntárias e preservam o acesso por teclado e mouse." },
          { date: '07/12', text: "Falhas de importação e exclusão ficam visíveis; confirmações e busca de usuários recebem melhorias de acessibilidade." },
          { date: '07/12', text: "O diretório usa a organização ativa correta e descarta respostas desatualizadas ao trocar de organização." },
        ],
      },
    },
    label: 'Novidades',
    currentVersion: 'Versão instalada',
    view: 'Conhecer novidades',
    later: 'Dispensar aviso',
    close: 'Fechar',
    how: 'Como funciona',
    badge: 'Novidade relevante',
    viewFeature: 'Ver novidade',
    pinned: {
      eyebrow: 'Novidades em destaque',
      title: 'O que há de mais especial no MusicScale',
      description: 'Conheça os recursos que mudam sua rotina musical. Eles ficam aqui para você explorar quando quiser — mesmo depois de novas versões.',
      tuner: 'Afinador NestTuner',
      pad: 'Pad para o palco',
      medley: 'Medleys inteligentes',
      otherUpdates: 'Outras atualizações, ajustes e hotfixes',
      otherDescription: 'Correções, refinamentos e melhorias menores, organizados separadamente dos grandes lançamentos.',
    },
    nestTunerBeta010: {
      title: 'Seu palco agora tem um afinador profissional.',
      description: 'O NestTuner chegou ao MusicScale com leitura em tempo real, afinações por instrumento e um modo Fino preparado para ajustes precisos.',
      stageTools: {
        title: 'NestTuner dentro do MusicScale',
        body: 'Abra o afinador direto pelas Ferramentas de Palco como uma tela nativa do MusicScale, sem quadro ou rolagem interna. A mesma tecnologia também vive em nesttuner.millionsnest.com.',
        how: 'Abra Ferramentas de Palco e toque em NestTuner. Escolha o instrumento, a afinação e permita o microfone apenas quando for começar a afinar.',
      },
      deviceAudio: {
        title: 'Leitura musical em tempo real',
        body: 'Nota, frequência, cents, clareza, estabilidade e histórico do pitch reagem ao áudio real do aparelho — pelo microfone ou por uma interface de áudio compatível conectada ao celular.',
        how: 'Toque uma corda isolada e deixe a nota sustentar. Em Entrada, use o microfone ou selecione uma interface compatível quando o sistema a disponibilizar. Use Cromático, Fino ou Palco conforme a necessidade.',
      },
      updates: {
        title: 'Do violão ao baixo de 6 cordas',
        body: 'Guitarra, violão, baixo, ukulele, violino, viola, violoncelo e cavaquinho têm presets próprios, além de afinações personalizadas e microajuste por corda.',
        how: 'Escolha um preset pronto ou crie sua própria afinação com até 12 cordas e offsets em cents. As preferências ficam salvas neste aparelho.',
      },
      refinements: {
        summary: 'Leia mais — precisão, privacidade e compatibilidade',
        title: 'Precisão, privacidade e compatibilidade',
        items: [
          { date: '04/10', text: 'O áudio do microfone ou de uma interface compatível é processado localmente no dispositivo e não é enviado ao servidor.' },
          { date: '04/10', text: 'A integração no MusicScale agora usa o componente nativo versionado do NestTuner, sem iframe e sem uma segunda rolagem dentro da página.' },
          { date: '04/10', text: 'O motor usa janelas adaptativas para graves, proteção contra erros de oitava e testes sintéticos em 44,1 kHz e 48 kHz.' },
          { date: '04/10', text: 'O modo Fino mostra maior resolução visual, mas a certificação física de ±0,5 cent continua bloqueada até validação em aparelhos reais.' },
          { date: '04/10', text: 'Hotfix: leituras críticas e contexto da organização agora recuperam automaticamente falhas transitórias de conexão, sem relaxar permissões.' },
          { date: '06/10', text: 'Hotfix: escalas fixas agora participam da recuperação autenticada; uma falha nessa leitura não faz mais funções e instrumentos dos integrantes desaparecerem da interface.' },
        ],
      },
    },
    canonicalInvitesBeta09: {
      title: 'Convidar pessoas ficou muito mais simples.',
      description: 'Agora o MusicScale usa o fluxo canônico do MillionsNest para convidar por e-mail ou link, com o nível de acesso certo para a organização.',
      stageTools: {
        title: 'E-mail ou link, no mesmo lugar',
        body: 'Na área de Usuários você escolhe o canal do convite sem precisar sair do MusicScale.',
        how: 'Abra Usuários, toque em “Convidar pessoa” e escolha Por e-mail ou Por link.',
      },
      deviceAudio: {
        title: 'Acesso com função definida',
        body: 'Administrador, Gestor, Membro e Visualizador seguem a hierarquia oficial do MillionsNest e as permissões de quem está convidando.',
        how: 'Escolha o nível de acesso antes de gerar ou enviar o convite.',
      },
      updates: {
        title: 'Uma única fonte de verdade',
        body: 'O MillionsNest continua responsável pela organização e pelos convites; o MusicScale apenas usa esse fluxo de forma integrada.',
        how: 'Convites por e-mail podem manter a função musical escolhida. Links compartilháveis aplicam o acesso da organização e a função musical pode ser ajustada depois.',
      },
      refinements: {
        summary: 'Leia mais — segurança e compatibilidade',
        title: 'Segurança e compatibilidade',
        items: [
          { date: '02/10', text: 'Convites por link são de uso único e expiram conforme a política do MillionsNest.' },
          { date: '02/10', text: 'A experiência de Usuários foi ajustada para celular e mantém “Adicionar existente” separado de “Convidar pessoa”.' },
          { date: '02/10', text: 'PT, EN e ES usam o mesmo fluxo canônico de convite.' },
        ],
      },
    },
    intelligentMedleysBeta08: {
      title: 'Seu repertório agora pode virar um medley.',
      description: 'Junte trechos de músicas em uma única escala, ensaie uma versão aprovada e conduza a banda pelo mesmo roteiro.',
      stageTools: {
        title: 'Monte do seu jeito',
        body: 'Escolha músicas inteiras, seções ou linhas da cifra, mesmo quando a música não tem marcações. Repita e ordene os trechos sem alterar a biblioteca.',
        how: 'Adicione as músicas à escala e toque em “Juntar em medley”. Confira os trechos antes de publicar.',
      },
      deviceAudio: {
        title: 'Palco em sintonia',
        body: 'O condutor envia o trecho e a volta atual. Cada músico pode seguir ou navegar livremente; pad e clique só tocam quando iniciados no próprio aparelho.',
        how: 'Abra o roteiro na escala publicada. Use “Enviar trecho atual” para iniciar a condução e abra o áudio local somente no dispositivo desejado.',
      },
      updates: {
        title: 'Versão ensaiada protegida',
        body: 'A cifra e as tabs aprovadas ficam registradas na escala. Mudanças posteriores na biblioteca exigem comparação antes de atualizar o medley.',
        how: 'Revise as diferenças ao editar. Salve um modelo para reutilizar e exporte uma apresentação offline quando precisar.',
      },
      refinements: {
        summary: 'Leia mais — detalhes e proteção', title: 'Detalhes e proteção',
        items: [
          { date: '26/09', text: 'Músicas sem seções aceitam seleção manual de linhas e música inteira.' },
          { date: '26/09', text: 'Tom por trecho só transpõe acordes quando a origem é verificável; tabs e mudança maior/menor não são adivinhadas.' },
          { date: '26/09', text: 'O roteiro exportado funciona sem scripts ou recursos remotos.' },
        ],
      },
    },
    stageToolsBeta02: {
      title: 'O palco ganhou seu próprio espaço.',
      description: 'Pad e metrônomo agora ficam disponíveis sem abrir uma cifra, com áudio decidido localmente em cada aparelho.',
      stageTools: {
        title: 'Ferramentas de Palco',
        body: 'Pad e metrônomo reunidos em um espaço dedicado, pronto para ensaio, passagem de som e culto.',
        how: 'Abra Ferramentas de Palco pelo menu e use cada ferramenta de forma independente do repertório.',
      },
      deviceAudio: {
        title: 'Áudio por dispositivo',
        body: 'Cada celular, tablet ou computador decide se aquele aparelho será uma saída do Pad.',
        how: 'Ative “Reproduzir o Pad neste dispositivo” no aparelho desejado. O som só começa depois que você tocar em Play.',
      },
      updates: {
        title: 'Atualizações mais claras',
        body: 'Recursos importantes ficam em destaque e correções pequenas passam a viver em uma seção discreta.',
        how: 'Abra Novidades sempre que quiser rever os destaques e expanda as correções somente quando precisar.',
      },
      refinements: {
        summary: 'Leia mais — correções e refinamentos',
        title: 'Correções e refinamentos',
        items: [
          { date: '15/09', text: 'Reutilização de formações de banda vinculadas ficou mais segura.' },
          { date: '15/09', text: 'Importação de cifras recebeu normalização mais robusta de seções e formatação.' },
          { date: '15/09', text: 'Fluxos de salvamento e autorização receberam ajustes de estabilidade.' },
        ],
      },
    },
    stageToolsBeta03: {
      title: 'O palco ficou pronto para funcionar de verdade.',
      description: 'Ferramentas de Palco agora se adaptam melhor ao celular, ganham Pads mais ricos e permitem preparar repertório para uso offline.',
      stageTools: {
        title: 'Palco no celular',
        body: 'O layout foi reconstruído para respeitar a largura do aparelho, áreas seguras e navegação inferior, sem controles escondidos fora da tela.',
        how: 'Abra Ferramentas de Palco no celular: controles, tons e ações permanecem dentro da tela e com alvos de toque claros.',
      },
      deviceAudio: {
        title: 'Pad V2 e Meu Pad',
        body: 'Worship, Warm, Air e Deep trazem texturas locais mais ricas. Você também pode usar seu próprio áudio de Pad neste aparelho.',
        how: 'Escolha um preset ou Meu Pad, defina o tom e toque. O áudio pessoal permanece local no dispositivo e não exige uma API paga.',
      },
      updates: {
        title: 'Recursos offline',
        body: 'Prepare a próxima escala, uma escala específica ou a biblioteca inteira para tocar mesmo quando a internet estiver ruim.',
        how: 'Baixe o pacote que precisa. Se a biblioteca já estiver disponível offline, o MusicScale reaproveita essas músicas nas escalas em vez de duplicá-las.',
      },
      refinements: {
        summary: 'Leia mais — correções e refinamentos',
        title: 'Correções e refinamentos',
        items: [
          { date: '17/09', text: 'Overflow horizontal e áreas de toque das Ferramentas de Palco foram corrigidos para telas móveis.' },
          { date: '17/09', text: 'Downloads de biblioteca e escalas agora compartilham o mesmo repertório local com deduplicação por versão.' },
          { date: '17/09', text: 'Cache offline e Pads pessoais permanecem isolados por usuário, organização e dispositivo.' },
        ],
      },
    },
    intelligentPartsBeta04: {
      title: 'Cada músico agora enxerga o que realmente precisa tocar.',
      description: 'O MusicScale ganhou Partes Inteligentes, foco pela função real da escala e navegação contextual dentro do Performance Mode.',
      stageTools: {
        title: 'Partes Inteligentes',
        body: 'Solos, riffs, instrumentais e outras partes técnicas passam a nascer da própria cifra canônica, sem criar cópias separadas da música.',
        how: 'Abra Partes na música para ver os trechos detectados, transpor conteúdo harmônico quando for seguro e manter tablaturas com a digitação original.',
      },
      deviceAudio: {
        title: 'Meu Foco por escala',
        body: 'O MusicScale usa a função atribuída naquele culto para priorizar as partes realmente relevantes para cada músico.',
        how: 'Se você estiver escalado na guitarra, baixo, teclado ou outro instrumento compatível, Meu Foco aparece primeiro; Todas continua disponível a qualquer momento.',
      },
      updates: {
        title: 'Performance contextual',
        body: 'O Performance Mode agora destaca suas partes e permite saltar diretamente para elas sem esconder a cifra completa.',
        how: 'Use Meu Foco no navegador de seções para ir aos seus trechos. Cabeçalhos personalizados seguros são reconhecidos sem confundir acordes ChordPro.',
      },
      refinements: {
        summary: 'Leia mais — correções e refinamentos',
        title: 'Correções e refinamentos',
        items: [
          { date: '18/09', text: 'Partes e Performance agora compartilham o mesmo parser canônico de seções.' },
          { date: '18/09', text: 'Tablaturas preservam a digitação original e acordes continuam transponíveis quando apropriado.' },
          { date: '18/09', text: 'Reconhecimento de seções recebeu proteção contra falsos positivos em ChordPro, tom, capo e marcadores numéricos.' },
        ],
      },
    },
    personalPreparationBeta05: {
      title: 'Seu preparo ficou mais pessoal — e o repertório mais seguro.',
      description: 'O MusicScale agora mostra o que você precisa praticar na próxima escala e trata músicas duplicadas com uma decisão clara antes de salvar.',
      stageTools: {
        title: 'Praticar meu foco',
        body: 'O Dashboard usa sua função real na escala para destacar somente as músicas e partes que precisam da sua atenção, preservando a ordem do repertório.',
        how: 'Abra sua próxima escala pelo Dashboard e toque em “Praticar meu foco” para começar pela primeira música que tem uma parte relevante para você.',
      },
      deviceAudio: {
        title: 'Duplicatas sob controle',
        body: 'Ao criar ou importar uma música já existente, o MusicScale mostra a correspondência antes de salvar e deixa você escolher entre cancelar, criar uma nova cópia ou substituir a existente.',
        how: 'Revise a música encontrada e escolha a ação desejada. A substituição exige uma confirmação adicional antes de alterar qualquer conteúdo.',
      },
      updates: {
        title: 'Substituição sem quebrar escalas',
        body: 'Quando você substitui uma música, o mesmo ID e os vínculos com escalas existentes são preservados, enquanto os novos dados musicais assumem o lugar da versão anterior.',
        how: 'Título, artista, tom, BPM, letra, cifra, seções, solos, partes, tabs e metadados são atualizados juntos; dados antigos de arranjo que não existem na nova versão são limpos.',
      },
      refinements: {
        summary: 'Leia mais — correções e refinamentos',
        title: 'Correções e refinamentos',
        items: [
          { date: '18/09', text: 'Criação manual e importação por IA agora compartilham o mesmo fluxo de decisão para músicas semelhantes.' },
          { date: '18/09', text: 'A substituição preserva identidade, vínculos e histórico operacional da música, com atualização auditável do conteúdo.' },
          { date: '18/09', text: 'O preparo pessoal reutiliza as Partes Inteligentes e a função atribuída na escala, sem inventar um foco técnico para quem não possui parte compatível.' },
        ],
      },
    },
    fixedBandWorkflowBeta07: {
      title: 'Escala fixa agora é formação — e o evento fica onde deve ficar.',
      description: 'Escalas Fixas da Banda agora guardam somente nome, integrantes e funções. Data, horário, culto, local, notificações e presença pertencem à Escala de Músicas.',
      stageTools: {
        title: 'Formação fixa de verdade',
        body: 'Cadastre a equipe uma vez com nome, integrantes e funções, sem transformar a formação em um evento.',
        how: 'Abra Escalas da Banda para criar a formação fixa. Ao montar uma Escala de Músicas, selecione essa formação no passo Banda.',
      },
      deviceAudio: {
        title: 'Cada culto define seu próprio contexto',
        body: 'A Escala de Músicas define data, horário, culto e local. A formação escolhida é copiada internamente para preservar o histórico daquele evento.',
        how: 'Escolha a formação na Escala de Músicas. Presença, notificações e histórico continuam ligados ao evento real, não ao modelo fixo.',
      },
      updates: {
        title: 'Criação mais simples e coerente',
        body: 'Criar uma nova escala da banda agora abre diretamente o cadastro de formação fixa, sem pedir data, horário, culto ou local.',
        how: 'Dê um nome à formação, escolha integrantes e funções e pronto. O contexto do evento será definido quando essa formação for usada em uma Escala de Músicas.',
      },
      refinements: {
        summary: 'Leia mais — correções e refinamentos',
        title: 'Correções e refinamentos',
        items: [
          { date: '20/09', text: 'Novas Escalas da Banda passam a ser somente formações fixas e reutilizáveis.' },
          { date: '20/09', text: 'Data, horário, culto e local foram removidos do conceito de Escala Fixa da Banda.' },
          { date: '19/09', text: 'Registros antigos de Escala da Banda continuam compatíveis sem contaminar o novo fluxo.' },
        ],
      },
    },
  },
  en: {
    operationalFixesBeta0131: {
      refinements: {
        title: "Localization and loading",
        items: [
          { date: '16/12', text: "The Live Library and schedule list use localized labels and counts in all three languages, including singular song counts." },
          { date: '16/12', text: "Loading uses local indexes to avoid repeated lookups of songs, teams and classifications." },
          { date: '16/12', text: "In Profile, switch between Light and Dark independently of the ambient tint. Stage reading retains its dark surface; schedule review follows the selected language." },
          { date: '16/12', text: "Black uses a smaller ambient accent and dense sidebar glass. The document background follows the ambient tint for browser chrome." },
        ],
      },
    },
    stageNavigationBeta013: {
      "title": "Stage controls at your fingertips",
      "description": "Translucent navigation adapts to scrolling, and you can keep chord reader controls visible during a performance.",
      "stage": {
        "how": "Open a chart in Performance and enable Pin stage controls in Tools. On general pages, navigation compacts during scrolling and expands at rest."
      },
      "refinements": {
        "title": "Navigation and stage",
        "items": [
          {
            "date": "16/12",
            "text": "The bottom bar uses bounded glass and returns to full size after scrolling on general pages."
          },
          {
            "date": "16/12",
            "text": "Pinned controls remain visible during the session; setlist order and focused controls also suspend automatic hiding."
          }
        ]
      }
    },
    readerBeta012: {
      "title": "Your chart, your way",
      "description": "Customize fonts, colors and musical notation with a live preview. Tablature keeps harmonic accompaniment visible for the entire band.",
      "appearance": {
        "how": "Open a song in Performance, choose Tools and expand Appearance. Check the preview before returning to the chart."
      },
      "refinements": {
        "title": "Musical integrity and navigation",
        "items": [
          {
            "date": "15/12",
            "text": "Import preserves sung lines and chords following tablature markers."
          },
          {
            "date": "15/12",
            "text": "AI repair suggestions are rejected when the integrity check detects lost protected content."
          },
          {
            "date": "15/12",
            "text": "Band formations retain the draft when the exit confirmation is cancelled."
          }
        ]
      }
    },
    recoveryBeta0116: {
      refinements: {
        title: "Restore and team search",
        items: [{ date: '15/12', text: "Resume an interrupted import and find team members with less scrolling on mobile." }],
      },
    },
    libraryStabilityBeta0115: {
      refinements: {
        title: "Live Library stability",
        items: [{ date: '08/12', text: "Improved stability when leaving the Live Library while a search or the initial metrics request is still running." }],
      },
    },
    operationalFixesBeta0114: {
      refinements: {
        title: "Stability and operational fixes",
        items: [
          { date: '07/12', text: "Custom schedule duration remains editable, including when the value matches a preset." },
          { date: '07/12', text: "Living Library gestures avoid unintended actions and preserve keyboard and mouse access." },
          { date: '07/12', text: "Import and deletion failures are visible; confirmations and user search are more accessible." },
          { date: '07/12', text: "The directory uses the correct active organization and discards stale responses when switching organizations." },
        ],
      },
    },
    label: 'What’s new',
    currentVersion: 'Installed version',
    view: 'Explore what’s new',
    later: 'Dismiss announcement',
    close: 'Close',
    how: 'How it works',
    badge: 'Meaningful update',
    viewFeature: 'Open feature',
    pinned: {
      eyebrow: 'Featured product updates',
      title: 'The biggest improvements in MusicScale',
      description: 'Discover features that transform your music workflow. These highlights stay here, even after new versions arrive.',
      tuner: 'NestTuner',
      pad: 'Stage Pad',
      medley: 'Smart medleys',
      otherUpdates: 'Other updates, refinements & hotfixes',
      otherDescription: 'Smaller improvements, fixes and compatibility notes, separate from major launches.',
    },
    nestTunerBeta010: {
      title: 'Your stage now has a professional tuner.',
      description: 'NestTuner is now part of MusicScale with real-time pitch tracking, instrument-specific tunings and a Fine mode built for precise adjustments.',
      stageTools: {
        title: 'NestTuner inside MusicScale',
        body: 'Open the tuner from Stage Tools as a native MusicScale surface, without a framed mini-site or nested scrolling. The same technology also lives at nesttuner.millionsnest.com.',
        how: 'Open Stage Tools and select NestTuner. Choose the instrument and tuning, then allow microphone access only when you are ready to tune.',
      },
      deviceAudio: {
        title: 'Real-time musical feedback',
        body: 'Note, frequency, cents, clarity, stability and pitch history respond to the device’s real audio input — from the microphone or a compatible audio interface connected to the phone.',
        how: 'Play one isolated string and let it sustain. Under Input, use the microphone or select a compatible interface when the system exposes it. Use Chromatic, Fine or Stage as needed.',
      },
      updates: {
        title: 'From acoustic guitar to 6-string bass',
        body: 'Guitar, acoustic guitar, bass, ukulele, violin, viola, cello and cavaquinho include dedicated presets, plus custom tunings and per-string micro offsets.',
        how: 'Pick a preset or build your own tuning with up to 12 strings and cent offsets. Preferences stay on this device.',
      },
      refinements: {
        summary: 'Read more — precision, privacy and compatibility',
        title: 'Precision, privacy and compatibility',
        items: [
          { date: 'Oct 4', text: 'Microphone or compatible-interface audio is processed locally on the device and is not uploaded to the server.' },
          { date: 'Oct 4', text: 'MusicScale now uses the versioned native NestTuner component, with no iframe and no second scroll area inside the page.' },
          { date: 'Oct 4', text: 'The engine uses adaptive low-note windows, octave-error protection and synthetic tests at 44.1 kHz and 48 kHz.' },
          { date: 'Oct 4', text: 'Fine mode exposes greater visual resolution, while ±0.5 cent physical certification remains disabled until real-device validation is complete.' },
          { date: 'Oct 4', text: 'Hotfix: critical reads and organization context now recover automatically from transient connection failures without relaxing permissions.' },
          { date: 'Oct 6', text: 'Hotfix: fixed band scales now use authenticated recovery; a failed read no longer makes member roles and instruments disappear from the interface.' },
        ],
      },
    },
    canonicalInvitesBeta09: {
      title: 'Inviting people is now much easier.',
      description: 'MusicScale now uses the canonical MillionsNest flow for email or link invitations with the correct organization access level.',
      stageTools: {
        title: 'Email or link in one place',
        body: 'From Users, choose the invitation channel without leaving MusicScale.',
        how: 'Open Users, select “Invite person”, then choose By email or By link.',
      },
      deviceAudio: {
        title: 'Access with the right role',
        body: 'Administrator, Manager, Member and Viewer follow the official MillionsNest hierarchy and the inviter’s permissions.',
        how: 'Choose the access level before generating or sending the invitation.',
      },
      updates: {
        title: 'One source of truth',
        body: 'MillionsNest remains responsible for organization membership and invitations; MusicScale uses that flow directly.',
        how: 'Email invitations can preserve the selected music role. Shareable links apply organization access and the music role can be adjusted afterward.',
      },
      refinements: {
        summary: 'Read more — security and compatibility',
        title: 'Security and compatibility',
        items: [
          { date: 'Oct 2', text: 'Shareable links are single-use and expire according to MillionsNest policy.' },
          { date: 'Oct 2', text: 'Users is mobile-friendly and keeps “Add existing” separate from “Invite person”.' },
          { date: 'Oct 2', text: 'PT, EN and ES use the same canonical invitation flow.' },
        ],
      },
    },
    intelligentMedleysBeta08: {
      title: 'Your setlist can now become a medley.',
      description: 'Combine excerpts in one schedule, rehearse an approved version, and guide the band through the same arrangement.',
      stageTools: {
        title: 'Build your arrangement',
        body: 'Choose whole songs, sections or chart lines even without section markers. Repeat and reorder excerpts without changing the library.',
        how: 'Add the songs to a schedule and select “Join as medley”. Review the excerpts before publishing.',
      },
      deviceAudio: {
        title: 'A shared stage',
        body: 'The conductor sends the current excerpt and round. Musicians can follow or navigate freely; pad and click play only after starting them on their own device.',
        how: 'Open the arrangement in a published schedule. Send the current excerpt to begin direction; open local audio only on the intended device.',
      },
      updates: {
        title: 'Protect the rehearsed version',
        body: 'Approved charts and tabs stay with the schedule. Later library changes require comparison before refreshing a medley.',
        how: 'Review differences when editing. Save a reusable template and export an offline presentation when needed.',
      },
      refinements: {
        summary: 'Read more — details and safeguards', title: 'Details and safeguards',
        items: [
          { date: '09/26', text: 'Unmarked songs support manual line selection and whole-song excerpts.' },
          { date: '09/26', text: 'Per-excerpt key transposes chords only from a verified source; tabs and major/minor changes are never guessed.' },
          { date: '09/26', text: 'The exported presentation works without scripts or remote assets.' },
        ],
      },
    },
    stageToolsBeta02: {
      title: 'The stage now has its own workspace.',
      description: 'Pad and metronome are available without opening a chord chart, with audio controlled locally on each device.',
      stageTools: {
        title: 'Stage Tools',
        body: 'Pad and metronome now live together in a dedicated space for rehearsal, soundcheck and worship.',
        how: 'Open Stage Tools from the menu and use either tool independently from the repertoire.',
      },
      deviceAudio: {
        title: 'Per-device audio',
        body: 'Each phone, tablet or computer decides whether that device will output the Pad.',
        how: 'Enable “Play the Pad on this device” on the device you want. Audio still starts only after you press Play.',
      },
      updates: {
        title: 'Clearer updates',
        body: 'Important features stay prominent while small fixes move into a quieter details section.',
        how: 'Open What’s new whenever you want to revisit highlights and expand fixes only when you need them.',
      },
      refinements: {
        summary: 'Read more — fixes and refinements',
        title: 'Fixes and refinements',
        items: [
          { date: 'Sep 15', text: 'Reusing linked band formations is now safer.' },
          { date: 'Sep 15', text: 'Chord imports received more robust section and formatting normalization.' },
          { date: 'Sep 15', text: 'Save and authorization flows received reliability refinements.' },
        ],
      },
    },
    stageToolsBeta03: {
      title: 'The stage is now ready for real-world use.',
      description: 'Stage Tools now fit mobile screens properly, deliver richer Pads and let teams prepare repertoire for offline use.',
      stageTools: {
        title: 'Stage-ready mobile layout',
        body: 'The layout now respects device width, safe areas and bottom navigation so controls no longer disappear beyond the viewport.',
        how: 'Open Stage Tools on a phone: controls, keys and actions stay within the screen with clear touch targets.',
      },
      deviceAudio: {
        title: 'Pad V2 and My Pad',
        body: 'Worship, Warm, Air and Deep provide richer local textures. You can also use your own Pad audio on this device.',
        how: 'Choose a preset or My Pad, select the key and play. Personal audio stays local to the device and needs no paid API.',
      },
      updates: {
        title: 'Offline resources',
        body: 'Prepare the next schedule, a specific schedule or the entire library so worship resources remain available on poor connections.',
        how: 'Download only what you need. If the library is already offline, MusicScale reuses those songs in schedules instead of storing duplicates.',
      },
      refinements: {
        summary: 'Read more — fixes and refinements',
        title: 'Fixes and refinements',
        items: [
          { date: 'Sep 17', text: 'Horizontal overflow and Stage Tools touch targets were corrected for mobile screens.' },
          { date: 'Sep 17', text: 'Library and schedule downloads now share the same local repertoire with revision-aware deduplication.' },
          { date: 'Sep 17', text: 'Offline cache and personal Pads stay isolated by user, organization and device.' },
        ],
      },
    },
    intelligentPartsBeta04: {
      title: 'Every musician now sees what they actually need to play.',
      description: 'MusicScale now brings Intelligent Parts, assignment-aware focus and contextual navigation directly into Performance Mode.',
      stageTools: {
        title: 'Intelligent Parts',
        body: 'Solos, riffs, instrumentals and other technical parts are derived from the canonical chart instead of creating separate copies of the song.',
        how: 'Open Parts on a song to review detected sections, transpose harmonic content when safe and keep tablature fingering exactly as written.',
      },
      deviceAudio: {
        title: 'My Focus for each set',
        body: 'MusicScale uses the role assigned for that specific service to prioritize the parts that matter to each musician.',
        how: 'If you are assigned to guitar, bass, keys or another supported instrument, My Focus opens first; All remains available at any time.',
      },
      updates: {
        title: 'Contextual Performance',
        body: 'Performance Mode now highlights your parts and lets you jump directly to them without hiding the complete chart.',
        how: 'Use My Focus in the section rail to jump to your sections. Safe custom headings are supported without mistaking ChordPro chords for sections.',
      },
      refinements: {
        summary: 'Read more — fixes and refinements',
        title: 'Fixes and refinements',
        items: [
          { date: 'Sep 18', text: 'Parts and Performance now share the same canonical section parser.' },
          { date: 'Sep 18', text: 'Tablature keeps original fingering while harmonic content remains transposable when appropriate.' },
          { date: 'Sep 18', text: 'Section recognition now guards against false positives from ChordPro, key, capo and numeric markers.' },
        ],
      },
    },
    personalPreparationBeta05: {
      title: 'Preparation is now more personal — and the repertoire is safer.',
      description: 'MusicScale now shows what you need to practice for the next schedule and handles duplicate songs with a clear decision before saving.',
      stageTools: {
        title: 'Practice my focus',
        body: 'The Dashboard uses your actual assignment in the schedule to highlight only the songs and parts that need your attention, while preserving setlist order.',
        how: 'Open your next schedule from the Dashboard and choose “Practice my focus” to start with the first song that contains a relevant part for you.',
      },
      deviceAudio: {
        title: 'Duplicates under control',
        body: 'When creating or importing a song that already exists, MusicScale shows the match before saving and lets you cancel, create a new copy or replace the existing song.',
        how: 'Review the matched song and choose the action you want. Replacement requires an additional confirmation before any content is changed.',
      },
      updates: {
        title: 'Replace without breaking schedules',
        body: 'When you replace a song, the same ID and existing schedule links are preserved while the new musical data replaces the previous version.',
        how: 'Title, artist, key, BPM, lyrics, chords, sections, solos, parts, tabs and metadata are updated together; stale arrangement data that is absent from the new version is cleared.',
      },
      refinements: {
        summary: 'Read more — fixes and refinements',
        title: 'Fixes and refinements',
        items: [
          { date: 'Sep 18', text: 'Manual creation and AI import now share the same decision flow for similar songs.' },
          { date: 'Sep 18', text: 'Replacement preserves song identity, links and operational history while applying an auditable content update.' },
          { date: 'Sep 18', text: 'Personal preparation reuses Intelligent Parts and the actual schedule assignment without inventing a technical focus for unsupported roles.' },
        ],
      },
    },
    fixedBandWorkflowBeta07: {
      title: 'A fixed band is now a formation — while the event stays where it belongs.',
      description: 'Fixed Band Scales now store only a name, members and roles. Date, time, event type, location, notifications and attendance belong to the Music Scale.',
      stageTools: {
        title: 'A true fixed formation',
        body: 'Create the team once with a name, members and roles, without turning the formation itself into an event.',
        how: 'Open Band Scales to create the fixed formation. When building a Music Scale, select that formation in the Band step.',
      },
      deviceAudio: {
        title: 'Each service defines its own context',
        body: 'The Music Scale defines date, time, event type and location. The selected formation is copied internally so that event history remains stable.',
        how: 'Choose the formation in the Music Scale. Attendance, notifications and history remain tied to the real event, not to the reusable template.',
      },
      updates: {
        title: 'Simpler, coherent creation',
        body: 'Creating a new band scale now opens the fixed-formation editor directly, without asking for date, time, event type or location.',
        how: 'Name the formation, choose members and roles, and you are done. Event context is defined later when the formation is used by a Music Scale.',
      },
      refinements: {
        summary: 'Read more — fixes and refinements',
        title: 'Fixes and refinements',
        items: [
          { date: 'Sep 20', text: 'New Band Scales are now reusable fixed formations only.' },
          { date: 'Sep 20', text: 'Date, time, event type and location were removed from the Fixed Band Scale concept.' },
          { date: 'Sep 19', text: 'Legacy event-specific Band Scales remain compatible without leaking into the new creation flow.' },
        ],
      },
    },
  },
  es: {
    operationalFixesBeta0131: {
      refinements: {
        title: "Localización y carga",
        items: [
          { date: '16/12', text: "La Biblioteca Viva y la lista de escalas usan etiquetas y cantidades en los tres idiomas, incluido el singular." },
          { date: '16/12', text: "La carga usa índices locales para evitar búsquedas repetidas de canciones, equipos y clasificaciones." },
          { date: '16/12', text: "En Perfil, cambia entre Claro y Oscuro independientemente del color ambiental. El lector de escenario conserva su superficie oscura; la revisión de escalas usa el idioma elegido." },
          { date: '16/12', text: "Black usa un acento ambiental más pequeño y vidrio oscuro en el menú lateral. El fondo del documento sigue el color ambiental para la barra del navegador." },
        ],
      },
    },
    stageNavigationBeta013: {
      "title": "El escenario al alcance de tu mano",
      "description": "La navegación translúcida se adapta al desplazamiento y puedes mantener visibles los controles del cifrado durante la presentación.",
      "stage": {
        "how": "Abre un cifrado en Performance y activa Fijar controles de escenario en Herramientas. En páginas generales, la navegación se compacta al desplazarse y se expande en reposo."
      },
      "refinements": {
        "title": "Navegación y escenario",
        "items": [
          {
            "date": "16/12",
            "text": "La barra inferior usa vidrio localizado y recupera su tamaño completo al terminar el desplazamiento en páginas generales."
          },
          {
            "date": "16/12",
            "text": "Los controles fijados permanecen visibles durante la sesión; el orden de la lista y los controles enfocados también suspenden la ocultación automática."
          }
        ]
      }
    },
    readerBeta012: {
      "title": "Tu cifrado, a tu manera",
      "description": "Personaliza fuentes, colores y notación musical con vista previa instantánea. Las tablaturas mantienen visible la base armónica para toda la banda.",
      "appearance": {
        "how": "Abre una canción en Performance, entra en Herramientas y expande Apariencia. Revisa la vista previa antes de volver al cifrado."
      },
      "refinements": {
        "title": "Integridad musical y navegación",
        "items": [
          {
            "date": "15/12",
            "text": "La importación conserva versos y acordes después de marcadores de tablatura."
          },
          {
            "date": "15/12",
            "text": "Se rechazan las sugerencias de IA cuando la comprobación detecta pérdida de contenido protegido."
          },
          {
            "date": "15/12",
            "text": "Las formaciones conservan el borrador al cancelar la confirmación de salida."
          }
        ]
      }
    },
    recoveryBeta0116: {
      refinements: {
        title: "Restauración y equipo",
        items: [{ date: '15/12', text: "Reanuda una importación interrumpida y encuentra integrantes con menos desplazamiento en el móvil." }],
      },
    },
    libraryStabilityBeta0115: {
      refinements: {
        title: "Estabilidad de la Biblioteca Viva",
        items: [{ date: '08/12', text: "Mayor estabilidad al salir de la Biblioteca Viva mientras se realiza una búsqueda o la carga inicial de métricas." }],
      },
    },
    operationalFixesBeta0114: {
      refinements: {
        title: "Estabilidad y ajustes operativos",
        items: [
          { date: '07/12', text: "La duración personalizada de la programación sigue siendo editable, incluso si coincide con un valor predefinido." },
          { date: '07/12', text: "Los gestos de la Biblioteca Viva evitan acciones involuntarias y conservan el acceso por teclado y ratón." },
          { date: '07/12', text: "Los errores de importación y eliminación son visibles; las confirmaciones y la búsqueda de usuarios mejoran su accesibilidad." },
          { date: '07/12', text: "El directorio usa la organización activa correcta y descarta respuestas obsoletas al cambiar de organización." },
        ],
      },
    },
    label: 'Novedades',
    currentVersion: 'Versión instalada',
    view: 'Conocer novedades',
    later: 'Descartar aviso',
    close: 'Cerrar',
    how: 'Cómo funciona',
    badge: 'Novedad relevante',
    viewFeature: 'Ver novedad',
    pinned: {
      eyebrow: 'Novedades destacadas',
      title: 'Las grandes novedades de MusicScale',
      description: 'Descubre funciones que transforman tu rutina musical. Estos destacados permanecen aquí incluso después de nuevas versiones.',
      tuner: 'Afinador NestTuner',
      pad: 'Pad para el escenario',
      medley: 'Medleys inteligentes',
      otherUpdates: 'Otras actualizaciones, ajustes y correcciones',
      otherDescription: 'Mejoras menores, correcciones y notas de compatibilidad, separadas de los grandes lanzamientos.',
    },
    nestTunerBeta010: {
      title: 'Tu escenario ahora tiene un afinador profesional.',
      description: 'NestTuner llega a MusicScale con lectura de tono en tiempo real, afinaciones por instrumento y un modo Fino preparado para ajustes precisos.',
      stageTools: {
        title: 'NestTuner dentro de MusicScale',
        body: 'Abre el afinador desde Herramientas de Escenario como una superficie nativa de MusicScale, sin una web enmarcada ni desplazamiento interno. La misma tecnología también está en nesttuner.millionsnest.com.',
        how: 'Abre Herramientas de Escenario y selecciona NestTuner. Elige el instrumento y la afinación y permite el micrófono solo cuando vayas a afinar.',
      },
      deviceAudio: {
        title: 'Respuesta musical en tiempo real',
        body: 'Nota, frecuencia, cents, claridad, estabilidad e historial del tono reaccionan a la entrada de audio real del dispositivo — desde el micrófono o una interfaz compatible conectada al teléfono.',
        how: 'Toca una cuerda aislada y deja sostener la nota. En Entrada, usa el micrófono o selecciona una interfaz compatible cuando el sistema la ofrezca. Usa Cromático, Fino o Escenario según necesites.',
      },
      updates: {
        title: 'De la guitarra acústica al bajo de 6 cuerdas',
        body: 'Guitarra, guitarra acústica, bajo, ukulele, violín, viola, violonchelo y cavaquinho tienen presets dedicados, además de afinaciones personalizadas y microajuste por cuerda.',
        how: 'Elige un preset o crea tu propia afinación con hasta 12 cuerdas y offsets en cents. Las preferencias quedan guardadas en este dispositivo.',
      },
      refinements: {
        summary: 'Leer más — precisión, privacidad y compatibilidad',
        title: 'Precisión, privacidad y compatibilidad',
        items: [
          { date: '04/10', text: 'El audio del micrófono o de una interfaz compatible se procesa localmente en el dispositivo y no se envía al servidor.' },
          { date: '04/10', text: 'MusicScale ahora usa el componente nativo versionado de NestTuner, sin iframe ni una segunda área de desplazamiento dentro de la página.' },
          { date: '04/10', text: 'El motor usa ventanas adaptativas para graves, protección contra errores de octava y pruebas sintéticas a 44,1 kHz y 48 kHz.' },
          { date: '04/10', text: 'El modo Fino ofrece mayor resolución visual, pero la certificación física de ±0,5 cent sigue desactivada hasta completar la validación en dispositivos reales.' },
          { date: '04/10', text: 'Hotfix: las lecturas críticas y el contexto de la organización ahora se recuperan automáticamente de fallos transitorios sin relajar permisos.' },
          { date: '06/10', text: 'Hotfix: las escalas fijas ahora usan recuperación autenticada; un fallo de lectura ya no hace desaparecer las funciones ni los instrumentos de los integrantes.' },
        ],
      },
    },
    canonicalInvitesBeta09: {
      title: 'Invitar personas ahora es mucho más sencillo.',
      description: 'MusicScale ahora usa el flujo canónico de MillionsNest para invitar por e-mail o enlace con el nivel de acceso correcto.',
      stageTools: {
        title: 'E-mail o enlace en un solo lugar',
        body: 'Desde Usuarios puedes elegir el canal de invitación sin salir de MusicScale.',
        how: 'Abre Usuarios, toca “Invitar persona” y elige Por e-mail o Por enlace.',
      },
      deviceAudio: {
        title: 'Acceso con la función correcta',
        body: 'Administrador, Gestor, Miembro y Visualizador siguen la jerarquía oficial de MillionsNest y los permisos de quien invita.',
        how: 'Elige el nivel de acceso antes de generar o enviar la invitación.',
      },
      updates: {
        title: 'Una sola fuente de verdad',
        body: 'MillionsNest sigue siendo responsable de la organización y las invitaciones; MusicScale usa ese flujo de forma integrada.',
        how: 'Las invitaciones por e-mail pueden conservar la función musical elegida. Los enlaces compartibles aplican el acceso de la organización y la función musical puede ajustarse después.',
      },
      refinements: {
        summary: 'Leer más — seguridad y compatibilidad',
        title: 'Seguridad y compatibilidad',
        items: [
          { date: '02/10', text: 'Los enlaces compartibles son de un solo uso y vencen según la política de MillionsNest.' },
          { date: '02/10', text: 'Usuarios fue ajustado para móvil y mantiene “Agregar existente” separado de “Invitar persona”.' },
          { date: '02/10', text: 'PT, EN y ES usan el mismo flujo canónico de invitación.' },
        ],
      },
    },
    intelligentMedleysBeta08: {
      title: 'Tu repertorio ahora puede convertirse en un medley.',
      description: 'Une fragmentos en una escala, ensaya una versión aprobada y dirige a la banda con el mismo arreglo.',
      stageTools: {
        title: 'Crea tu arreglo',
        body: 'Elige canciones completas, secciones o líneas incluso sin marcadores. Repite y ordena fragmentos sin cambiar la biblioteca.',
        how: 'Agrega las canciones a la escala y pulsa “Unir en medley”. Revisa los fragmentos antes de publicar.',
      },
      deviceAudio: {
        title: 'Escenario compartido',
        body: 'El director envía el fragmento y la vuelta actual. Cada músico puede seguir o navegar libremente; pad y clic solo suenan tras iniciarlos en su dispositivo.',
        how: 'Abre el arreglo en una escala publicada. Envía el fragmento actual para dirigir y abre el audio local solo en el dispositivo deseado.',
      },
      updates: {
        title: 'Versión ensayada protegida',
        body: 'Los acordes y tabs aprobados quedan en la escala. Los cambios posteriores de la biblioteca exigen comparar antes de actualizar el medley.',
        how: 'Revisa las diferencias al editar. Guarda un modelo reutilizable y exporta una presentación sin conexión cuando lo necesites.',
      },
      refinements: {
        summary: 'Leer más — detalles y protección', title: 'Detalles y protección',
        items: [
          { date: '26/09', text: 'Las canciones sin secciones admiten selección manual de líneas y canción completa.' },
          { date: '26/09', text: 'El tono por fragmento transpone acordes solo desde una fuente verificada; no se adivinan tabs ni cambios mayor/menor.' },
          { date: '26/09', text: 'La presentación exportada funciona sin scripts ni recursos remotos.' },
        ],
      },
    },
    stageToolsBeta02: {
      title: 'El escenario ahora tiene su propio espacio.',
      description: 'Pad y metrónomo están disponibles sin abrir una cifra, con el audio controlado localmente en cada dispositivo.',
      stageTools: {
        title: 'Herramientas de Escenario',
        body: 'Pad y metrónomo reunidos en un espacio dedicado para ensayo, prueba de sonido y culto.',
        how: 'Abre Herramientas de Escenario desde el menú y usa cada herramienta de forma independiente del repertorio.',
      },
      deviceAudio: {
        title: 'Audio por dispositivo',
        body: 'Cada teléfono, tableta u ordenador decide si ese dispositivo reproducirá el Pad.',
        how: 'Activa “Reproducir el Pad en este dispositivo” en el equipo deseado. El audio solo comienza cuando presionas Play.',
      },
      updates: {
        title: 'Actualizaciones más claras',
        body: 'Las funciones importantes quedan destacadas y las pequeñas correcciones pasan a una sección más discreta.',
        how: 'Abre Novedades cuando quieras revisar los destacados y expande las correcciones solo cuando las necesites.',
      },
      refinements: {
        summary: 'Leer más — correcciones y refinamientos',
        title: 'Correcciones y refinamientos',
        items: [
          { date: '15/09', text: 'La reutilización de formaciones de banda vinculadas ahora es más segura.' },
          { date: '15/09', text: 'La importación de acordes recibió una normalización más robusta de secciones y formato.' },
          { date: '15/09', text: 'Los flujos de guardado y autorización recibieron ajustes de estabilidad.' },
        ],
      },
    },
    stageToolsBeta03: {
      title: 'El escenario ahora está listo para el uso real.',
      description: 'Herramientas de Escenario ahora se adapta mejor al móvil, ofrece Pads más ricos y permite preparar repertorio para usar sin conexión.',
      stageTools: {
        title: 'Escenario en el móvil',
        body: 'El diseño respeta el ancho del dispositivo, las áreas seguras y la navegación inferior para que ningún control quede fuera de la pantalla.',
        how: 'Abre Herramientas de Escenario en el móvil: controles, tonos y acciones permanecen visibles con áreas de toque claras.',
      },
      deviceAudio: {
        title: 'Pad V2 y Mi Pad',
        body: 'Worship, Warm, Air y Deep ofrecen texturas locales más ricas. También puedes usar tu propio audio de Pad en este dispositivo.',
        how: 'Elige un preset o Mi Pad, selecciona el tono y reproduce. El audio personal queda local en el dispositivo y no necesita una API de pago.',
      },
      updates: {
        title: 'Recursos sin conexión',
        body: 'Prepara la próxima escala, una escala específica o la biblioteca completa para seguir tocando con una conexión deficiente.',
        how: 'Descarga solo lo necesario. Si la biblioteca ya está disponible sin conexión, MusicScale reutiliza esas canciones en las escalas sin duplicarlas.',
      },
      refinements: {
        summary: 'Leer más — correcciones y refinamientos',
        title: 'Correcciones y refinamientos',
        items: [
          { date: '17/09', text: 'Se corrigieron el desbordamiento horizontal y las áreas de toque de Herramientas de Escenario en móviles.' },
          { date: '17/09', text: 'Las descargas de biblioteca y escalas comparten el mismo repertorio local con deduplicación por revisión.' },
          { date: '17/09', text: 'La caché sin conexión y los Pads personales quedan aislados por usuario, organización y dispositivo.' },
        ],
      },
    },
    intelligentPartsBeta04: {
      title: 'Cada músico ahora ve lo que realmente necesita tocar.',
      description: 'MusicScale incorpora Partes Inteligentes, foco según la función real de la escala y navegación contextual dentro del Modo Performance.',
      stageTools: {
        title: 'Partes Inteligentes',
        body: 'Solos, riffs, instrumentales y otras partes técnicas nacen de la cifra canónica, sin crear copias separadas de la canción.',
        how: 'Abre Partes en la canción para revisar los fragmentos detectados, transponer contenido armónico cuando sea seguro y conservar la digitación original de las tablaturas.',
      },
      deviceAudio: {
        title: 'Mi Foco por escala',
        body: 'MusicScale usa la función asignada en ese culto para priorizar las partes realmente relevantes para cada músico.',
        how: 'Si estás asignado a guitarra, bajo, teclado u otro instrumento compatible, Mi Foco aparece primero; Todas sigue disponible en cualquier momento.',
      },
      updates: {
        title: 'Performance contextual',
        body: 'El Modo Performance ahora destaca tus partes y permite saltar directamente a ellas sin ocultar la cifra completa.',
        how: 'Usa Mi Foco en el navegador de secciones para ir a tus fragmentos. Los encabezados personalizados seguros se reconocen sin confundir acordes ChordPro.',
      },
      refinements: {
        summary: 'Leer más — correcciones y refinamientos',
        title: 'Correcciones y refinamientos',
        items: [
          { date: '18/09', text: 'Partes y Performance ahora comparten el mismo parser canónico de secciones.' },
          { date: '18/09', text: 'Las tablaturas conservan la digitación original y el contenido armónico sigue siendo transponible cuando corresponde.' },
          { date: '18/09', text: 'El reconocimiento de secciones evita falsos positivos de ChordPro, tono, capo y marcadores numéricos.' },
        ],
      },
    },
    personalPreparationBeta05: {
      title: 'Tu preparación ahora es más personal — y el repertorio más seguro.',
      description: 'MusicScale ahora muestra lo que necesitas practicar para la próxima escala y trata las canciones duplicadas con una decisión clara antes de guardar.',
      stageTools: {
        title: 'Practicar mi foco',
        body: 'El Dashboard usa tu función real en la escala para destacar solo las canciones y partes que necesitan tu atención, conservando el orden del repertorio.',
        how: 'Abre tu próxima escala desde el Dashboard y elige “Practicar mi foco” para comenzar por la primera canción que tenga una parte relevante para ti.',
      },
      deviceAudio: {
        title: 'Duplicados bajo control',
        body: 'Al crear o importar una canción que ya existe, MusicScale muestra la coincidencia antes de guardar y permite cancelar, crear una copia nueva o sustituir la existente.',
        how: 'Revisa la canción encontrada y elige la acción deseada. La sustitución exige una confirmación adicional antes de cambiar cualquier contenido.',
      },
      updates: {
        title: 'Sustituir sin romper escalas',
        body: 'Cuando sustituyes una canción, se conservan el mismo ID y los vínculos con las escalas existentes, mientras los nuevos datos musicales reemplazan la versión anterior.',
        how: 'Título, artista, tono, BPM, letra, acordes, secciones, solos, partes, tabs y metadatos se actualizan juntos; los datos antiguos de arreglo que no existan en la nueva versión se eliminan.',
      },
      refinements: {
        summary: 'Leer más — correcciones y refinamientos',
        title: 'Correcciones y refinamientos',
        items: [
          { date: '18/09', text: 'La creación manual y la importación con IA ahora comparten el mismo flujo de decisión para canciones similares.' },
          { date: '18/09', text: 'La sustitución conserva identidad, vínculos e historial operativo de la canción con una actualización auditable del contenido.' },
          { date: '18/09', text: 'La preparación personal reutiliza Partes Inteligentes y la función asignada en la escala sin inventar un foco técnico para roles no compatibles.' },
        ],
      },
    },
    fixedBandWorkflowBeta07: {
      title: 'La escala fija ahora es una formación — y el evento queda donde corresponde.',
      description: 'Las Escalas Fijas de Banda ahora guardan solo nombre, integrantes y funciones. Fecha, hora, tipo de evento, lugar, notificaciones y asistencia pertenecen a la Escala Musical.',
      stageTools: {
        title: 'Una formación fija de verdad',
        body: 'Crea el equipo una vez con nombre, integrantes y funciones, sin convertir la formación en un evento.',
        how: 'Abre Escalas de la Banda para crear la formación fija. Al preparar una Escala Musical, selecciona esa formación en el paso Banda.',
      },
      deviceAudio: {
        title: 'Cada culto define su propio contexto',
        body: 'La Escala Musical define fecha, hora, tipo de evento y lugar. La formación elegida se copia internamente para preservar el historial de ese evento.',
        how: 'Elige la formación en la Escala Musical. La asistencia, las notificaciones y el historial siguen ligados al evento real, no al modelo fijo.',
      },
      updates: {
        title: 'Creación más simple y coherente',
        body: 'Crear una nueva escala de banda ahora abre directamente el editor de formación fija, sin pedir fecha, hora, tipo de evento o lugar.',
        how: 'Ponle un nombre a la formación, elige integrantes y funciones y listo. El contexto del evento se define después, cuando esa formación se usa en una Escala Musical.',
      },
      refinements: {
        summary: 'Leer más — correcciones y refinamientos',
        title: 'Correcciones y refinamientos',
        items: [
          { date: '20/09', text: 'Las nuevas Escalas de Banda pasan a ser únicamente formaciones fijas y reutilizables.' },
          { date: '20/09', text: 'Fecha, hora, tipo de evento y lugar fueron eliminados del concepto de Escala Fija de Banda.' },
          { date: '19/09', text: 'Los registros antiguos de Escala de Banda siguen siendo compatibles sin contaminar el nuevo flujo.' },
        ],
      },
    },
  },
} as const;
