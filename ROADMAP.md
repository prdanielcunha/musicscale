# MusicScale · plano de evolução

Base de planejamento de 13/12/2026 · [auditoria e evidências](AUDIT.md) · [mapa técnico](ARCHITECTURE.md) · [sistema visual](DESIGN_SYSTEM.md).

**Estado inicial de todos os itens — proposto.** Esta etapa não implementa os itens. Começar pelas decisões de acesso e integridade. Cada entrega deve caber em revisão independente, ter teste de regressão e indicar como desativar a mudança preservando os dados já gravados. A numeração A remete aos achados. A numeração P identifica propostas de produto que precisam de validação.

**Prioridade** combina consequência e evidência. **Impacto** indica a tarefa que melhora. **Dificuldade** é relativa. Baixa indica mudança localizada com contrato conhecido, média envolve mais de uma camada ou superfície, alta exige compatibilidade de dados, decisões de domínio ou validação física. Não há estimativas de prazo sem capacidade da equipe e linha de base de uso.

## 1 · Antes de recomendar uma liberação

| Ordem e item | Prioridade | Impacto | Dificuldade | Entrega e critério de aceite |
|---|---|---|---|---|
| 1. A01 · Alinhar autorização | Crítico | Alto, privacidade organizacional | Alta | Responsáveis do Hub e MusicScale formalizam a expectativa em canal privado. Os dois cenários divergentes e seus controles positivos passam na política aprovada. Testar duas organizações, vínculo revogado e troca de conta. Revisão independente |
| 2. A02a · Corrigir a descrição do backup | Alto | Alto, confiança do administrador | Baixa | O nome de cada opção coincide com o conteúdo exportado. A prévia informa se presença e histórico estão de fora. Remover a promessa absoluta, registrar versões corretas e evitar seleção tácita de dados pessoais |
| 3. A02b · Tornar a restauração verificável | Alto | Alto, integridade do acervo | Alta | Validar formato e IDs antes de gravar. Criar novo ID quando solicitado, reutilizar o mapa para letras, cifras e referências nas escalas. Somente mesclar após confirmação. Apresentar totais aplicados, descartados, pendentes e falhos. Testar 0, 1, 99, 100, 101 e 201 registros, colisão de ID, queda no segundo lote e repetição sem duplicatas |
| 4. A09 · Recuperar confiança na suíte | Alto | Alto, evita aprovar regressões | Média | Substituir o contrato de identidade por testes de conteúdo, origem de cifra, imutabilidade e idempotência, após decisão técnica. Verificar LF e CRLF. Documentar execução Windows e Linux. Garantir cobertura das nove suítes com emulador, coordenando A01 antes de levar detalhes para CI pública |
| 5. A13 · Revisar dependências por alcance | Alto | Alto, redução de risco operacional | Média | Triagem privada do que chega ao cliente, API e Functions. Atualizar lotes pequenos com lockfile e relatório comparativo. Resolver ou registrar justificativa, responsável e data de reavaliação para cada alerta crítico ou alto. Preservar compatibilidade do SDK e sincronizar Playwright com a imagem de CI |

**Saída desta fase.** Nenhuma divergência crítica em aberto. Uma restauração inválida não pode escrever e depois exibir sucesso. A bateria relevante deve passar no mesmo commit. Seguir [Release Guard](docs/RELEASE_GUARD.md) para qualquer decisão posterior. Este plano não solicita promoção.

## 2 · Fazer a jornada central funcionar de ponta a ponta

| Ordem e item | Prioridade | Impacto | Dificuldade | Entrega e critério de aceite |
|---|---|---|---|---|
| 6. A03 · Completar a Biblioteca Viva | Alto | Alto, encontrar uma música | Média | Testar janelas finais de 29, 30, 31, 35, 39, 40, 41, 61, 69 e 70 itens, inclusive arquivados intercalados e empates. Cada ativo surge uma vez. O cursor termina e não perde a sobra. Tratar erro com nova tentativa que mantém o termo. Indicar o limite da busca textual ou permitir continuar |
| 7. A05 · Sincronizar histórico e diálogo | Alto | Alto, sair do evento sem perder contexto | Média | Abrir pela lista, aviso e link profundo. Voltar ou Esc fecha a camada superior, protege rascunho e devolve foco. Avançar no histórico não duplica a folha. Testar também formação e leitor |
| 8. A06a · Remover barreiras imediatas | Alto | Alto, leitura, visão reduzida e teclado | Baixa | Retirar restrições de zoom, afastar Ajuda do texto legal e reservar recuo para a lupa. Verificar placeholder, termo digitado e botão de limpar em 320, 390, 768 e 1440 px com zoom e termos longos |
| 9. A06b · Corrigir semântica e contraste | Alto | Alto, operação assistiva | Média | Nomear os ícones de fechar e adicionar, associar seletores a rótulos, corrigir texto/nome, foco e contraste. Reexecutar axe em estados equivalentes. Confirmar navegação e leitura de tom, presença e erro com teclado e leitor de tela |
| 10. A15 · Garantir o uso em palco | Alto | Alto, continuidade durante o culto | Alta | Provar em iPhone, iPad e Android reais início, interrupção, retomada e parada do áudio. Quando indisponível, explicar e permitir continuar a leitura. Repetir toque de transposição aos 3,0, 3,2 e 3,5 s, com e sem rolagem. Nenhum ajuste duplicado ou perdido |
| 11. A04 · Distinguir conteúdo baixado e partida offline | Alto | Alto, acesso sem sinal | Alta | Primeiro esclarecer a limitação. Prototipar uma entrada local versionada, com leitura limitada ao escopo permitido. Testar abrir com e sem rede, app fechado, expiração, logout, troca de organização, PDF não baixado e atualização de versão. Não reintroduzir HTML obsoleto nem replay de operações legadas |

**Saída desta fase.** Um líder prepara o culto, publica e reconcilia. Um músico recebe, responde, ensaia e volta ao ponto anterior após consultar outra música. O roteiro local informa antecipadamente tudo que depende da rede. Reproduzir com fixtures de líder, músico e observador em duas organizações.

## 3 · Simplificar a interface e reduzir custo recorrente

| Ordem e item | Prioridade | Impacto | Dificuldade | Entrega e critério de aceite |
|---|---|---|---|---|
| 12. A07a · Painel por situação | Médio | Alto, retomada e presença | Média | Na presença de rascunho, continuar é a ação principal. Na convocação pendente, responder aparece antes da lista. Preservar criação, revisão e atalho de palco. Comparar conclusão sem ajuda e erros com o fluxo atual |
| 13. A07b · Acervo e equipe | Médio | Alto, encontrar e convidar | Média | Na amostra de 320 px mostrar busca e ao menos o primeiro resultado antes da barra inferior. Reunir ações avançadas. Validar com líderes a diferença entre integrante, acesso e formação. Conservar URLs e capacidades |
| 14. A07c · Implantar o sistema visual | Médio | Médio, coerência e manutenção | Média | Adotar os tokens de [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) primeiro em botão, campo, linha de música e folha. Depois painel, repertório e editor. Comparar quatro larguras e versões com flags. Conferir marca, foco, zoom e movimento reduzido |
| 15. A10a · Medir e reduzir hidratação | Médio | Alto em acervos grandes | Alta | Capturar linha de base e comparar mapas por ID, projeção normalizada e janelas de dados. Testar usuário novo e recorrente, sem cache, cota esgotada e reconexão. A primeira tela não deve depender de todo o histórico. Preservar busca, agenda passada e disponibilidade offline |
| 16. A10b · Limitar trabalho por aviso | Médio | Médio, memória e leitura | Média | Testar 10, 500 e 5.000 notificações sintéticas. Medir leituras, ordenações, renderizações e contagem não lida. Implementar janela e paginação somente com tratamento de avisos antigos, marcação em massa e contador correto |
| 17. A11 · Provisionar funções uma vez | Médio | Médio, integridade da equipe | Média | Reproduzir abertura simultânea por dois administradores. Tornar a criação idempotente caso necessário, sem depender de nome traduzido. Membros sem gestão não disparam gravações. Não modificar funções preexistentes sem decisão explícita |
| 18. A12 · Minimizar telemetria e dados locais | Médio | Alto, privacidade em aparelhos compartilhados | Média | Trocar fragmentos de mensagem por eventos enumerados, limitar retenção e fornecer resumo sanitizado para suporte. Validar remoção de pacote exclusivo e compartilhado, saída, troca de conta e vencimento. Não eliminar recursos que outra escala autorizada ainda usa |
| 19. A14 · Separar responsabilidades | Médio | Médio, menor risco de manutenção | Alta | Extrair um domínio por vez com testes de contrato. Primeiro biblioteca e backup, depois ciclo do leitor, roteamento e infraestrutura. Ativar análise estática progressiva em módulos tocados. Evitar reorganização ampla sem benefício medido |
| 20. A08 · Plural e linguagem | Baixo | Médio, clareza dos avisos | Baixa | Testar 0, 1, 2 e 7 com i18n real em PT, EN e ES. Cobrir backup, avisos de presença e rótulos de diálogo. Confirmar ausência de texto cortado em telas estreitas |

## 4 · Hipóteses de produto para validar

Não tratar as sugestões como funcionalidades inteiramente ausentes. O produto já possui preparação, alertas, diretório, pacotes offline e mecanismos de comunicação. Validar a lacuna na rotina de uma equipe antes de adicionar controles.

| Item | Prioridade | Impacto | Dificuldade | Experimento e decisão |
|---|---|---|---|---|
| P01 · Conferir a escala antes de sair | Alto | Alto, evita surpresa sem rede | Média | Reunir versão, músicas incompletas, cifras, partituras e estado do pacote em uma verificação acionada pelo músico. Depende de A04. Simular arquivo ausente e alteração de tom após download. Só indicar “Pronta neste aparelho” com evidência de leitura local |
| P02 · Mostrar o que mudou desde a última consulta | Médio | Alto, reduz ensaio com material antigo | Média | Reaproveitar resumo de preparação e revisão da escala. Mostrar mudanças relevantes de ordem, tom, horário e função no ponto de retorno. Validar se os músicos identificam a mudança sem comparar manualmente as versões. Respeitar leitura individual e revisão vigente |
| P03 · Revisar pendências antes de lembrar a equipe | Médio | Médio, reduz trabalho do líder | Média | Partir das respostas e alertas existentes. Oferecer uma prévia agrupada com exclusão dos já respondidos e revisão humana. Simular sem envio. Só seguir se reduzir contatos desnecessários e respeitar deduplicação, autorização e preferências do canal |
| P04 · Manter controles visíveis durante o ensaio | Baixo | Médio, acessibilidade no suporte de instrumento | Baixa | Se A15 confirmar perda de toques, experimentar uma opção local de fixar os controles. Medir erros e área útil em paisagem. Descartar se a recuperação automática resolver o problema |

## Como avaliar resultados

1. **Produto.** Observar em teste moderado a retomada de rascunho, publicação sem duplicar, resposta à presença e abertura do tom correto. Registrar conclusão, tempo, retornos desnecessários e erros de escopo. Separar líder e músico, iniciante e recorrente. Não transformar uma amostra qualitativa em percentual de adoção.
2. **Performance.** Repetir as mesmas tarefas em condições controladas de rede e dispositivo com 100, 500 e 2.500 músicas. Registrar tempo até ação, bytes, leituras, falhas de cache e commits do React Profiler. Medir mediana e p95 em laboratório. Para futura medição de campo, acompanhar p75 de LCP ≤ 2,5 s, INP ≤ 200 ms e CLS ≤ 0,1, segmentado por dispositivo, conforme [Web Vitals](https://web.dev/articles/vitals). Essas são metas, sem medição real nesta etapa.
3. **Qualidade.** Ligar cada correção a um teste que falhe antes e passe depois. Registrar ambiente, SHA, dados fictícios e cenários ignorados. Verificar a trilha de falha e recuperação, além do caminho de sucesso. Guardar resultados sensíveis fora de evidências públicas.
4. **Entrega.** Em cada PR anotar ID, motivo, antes/depois, risco, dependências e forma de reversão. Para UI, anexar apenas capturas sintéticas. Para persistência, demonstrar compatibilidade. Marcar concluído somente após conferir o aceite. A equipe escolhe a próxima entrega a partir da primeira dependência ainda aberta.
