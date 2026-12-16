# MusicScale · sistema visual e de interação

**Proposta para validação, 13/12/2026.** A interface existente permanece intacta. O ponto de partida é o [painel do músico](docs/auditoria/32-musico-390.png), o [repertório](docs/auditoria/08-songs-390.png) e o [leitor](docs/auditoria/40-leitor.png). Os problemas observados estão em [AUDIT.md](AUDIT.md) e as prioridades em [ROADMAP.md](ROADMAP.md).

## Direção de produto

**A escala é o centro da experiência.** Quem abre o MusicScale deve reconhecer em instantes o evento, sua responsabilidade e a ação que falta. Durante o ensaio, a mesma sequência de músicas deve conservar posição, tom e andamento. No palco, a letra e a cifra ocupam o primeiro plano.

A assinatura visual proposta é uma **lista de repertório com ordem, título, tom e BPM alinhados**. O número da música atual recebe uma pequena barra vertical azul e o texto “Agora”. O próximo item mostra “A seguir”. No leitor, a barra acompanha a seção da música. É um motivo funcional que une planejamento, ensaio e execução. Evitar desenhar ondas, equalizadores ou notas como decoração.

| Referência de qualidade pedida | Como aplicar no MusicScale |
|---|---|
| Apple Music | Dar espaço à leitura, usar tipografia firme e controles de reprodução estáveis |
| Spotify | Tornar a sequência e o item em execução reconhecíveis de uma tela para outra |
| Linear | Organizar listas carregadas de informação com alinhamento e ações contextuais |
| Airbnb | Explicar consequência, escopo e confirmação nas decisões de equipe e compartilhamento |
| Vercel | Usar superfícies neutras e estados de sincronização precisos |

São critérios de direção, sem reprodução de interfaces. Preservar a marca multicolorida do MusicScale, o fundo escuro e o dourado das cifras. Reservar o contraste mais alto para música e ação.

## O que já existe

- `contexts/ThemeContext.tsx` fixa o modo escuro e atribui as variáveis `--color-*` e `--app-*`. Os setters de tema são vazios. Não apresentar troca de tema como recurso disponível.
- `index.css:65–92` traz `--ms-*`, escala de superfícies, raios e movimento. `index.html` também injeta estilos para campos. `operational-v2.css`, `performance-v2.css`, `premium-v2-completion.css` e utilitários locais convivem. Verificar as flags de apresentação ao comparar screenshots.
- `components/common/Button.tsx` já trata variantes, link, botão, estados e movimento reduzido. Partir também de `Modal`, `PremiumSheetModal`, `ConfirmationModal`, `layout/BottomNav` e `songs/RepertoireViews`. Consolidar os estilos em cada adoção, sem criar outra coleção paralela.

## Tokens propostos

As cores fixas abaixo servem para testar a hierarquia. Mapear os nomes semânticos para as variáveis atuais na futura implementação. Valores de contraste calculados para sRGB opaco sobre `#121218`, exceto quando indicado. Transparência, imagem de fundo e estados reais exigem nova medição.

| Papel | Valor | Uso | Contraste |
|---|---|---|---|
| Fundo | `#050507` | estrutura e margens, já usado | — |
| Superfície | `#0D0D11` / `#121218` | conteúdo contínuo / folha elevada | — |
| Texto principal | `#F7F7FA` | títulos, letra e dado decisivo | ≥ 17∶1 |
| Texto secundário | `#A6A6B2` | artista, local e legenda | 7,75∶1 |
| Texto discreto | `#92929F` | horário auxiliar e instrução | 6,07∶1 |
| Ação | `#4F8CFF` com texto `#050507` | botão principal sólido | 6,33∶1 no par |
| Link e foco | `#9CBAFF` | texto interativo e contorno | 9,67∶1 |
| Sucesso | `#38D996` | ícone e texto “Confirmado” | 10,25∶1 |
| Atenção e cifra | `#F2B84B` | pendência na organização ou acorde no leitor | 10,43∶1 |
| Perigo | `#FF8585` | recusa, erro ou ação destrutiva identificada | 7,95∶1 |

O texto branco sobre as pontas do degradê primário atual (`#4F8CFF` → `#6F67F8`) resulta em 3,22∶1 e 4,22∶1. Para corpo pequeno, usar o par de ação acima ou branco sobre `#2A59CC` (6,18∶1). Não aplicar a elementos interativos uma redução global de opacidade sem reavaliar contraste. O violeta pode permanecer na marca. Evitar degradês em títulos operacionais.

### Tipografia, espaçamento e densidade

| Estilo | Tamanho / linha em px | Peso | Aplicação |
|---|---|---|---|
| Título de página | 26/32 no telefone, 32/40 no desktop | 700 | Um título principal por tela |
| Evento e seção | 20/26 | 600–700 | Nome do culto ou título da música |
| Corpo e campo | 16/24 | 400–500 | Leitura, valores e entrada de texto |
| Ação e metadado | 14/20 | 500–600 | Botões, artista, horário e estado |
| Legenda curta | 12/16 | 600 | Apenas informação auxiliar |
| Leitor | 20/30 inicial, regulável de 16 a 40 ou mais | 500–600 | Fonte monoespaçada para cifra alinhada, sem ligaturas. Letra isolada pode usar Inter |

- Manter Inter e a pilha de fontes do sistema. Ativar algarismos tabulares para ordem, tempo e BPM. Verificar largura com a fonte local sem conexão. No leitor, preservar acentos, acidentes, acordes extensos, barras, espaços e quebras após transposição.
- Grade de 4 px. Espaços de 4, 8, 12, 16, 24, 32 e 48 px. Margem lateral de 16 px no telefone, 24 no tablet e 32 no desktop. Largura máxima inicial de 1.280 px para o espaço de trabalho. Manter o texto corrido em 60–75 caracteres.
- Raio de 12 px em campos e botões, 16 em painéis e 20 em folhas. Usar separadores para linhas da mesma lista. Reservar bordas de painel a grupos com finalidade distinta. Sombra apenas em elevação real. Ícones Lucide de 20 ou 24 px com caixa de toque maior.

## Comportamento por superfície

1. **Entrada.** Marca, Google e e-mail continuam diretos. Ajuda deve ocupar espaço no fluxo quando a altura disponível diminuir. O teclado virtual não pode cobrir senha, envio ou recuperação. Erros ficam vinculados ao campo e o foco volta ao ponto de correção.
2. **Painel.** Um evento em destaque. Com rascunho, “Continuar preparando” é a ação principal. Sem evento, o líder vê “Criar escala”. O músico pendente vê “Confirmar participação” com as três respostas por extenso, antes da lista em telas curtas. Após a resposta, liberar “Abrir repertório” e “Alterar resposta”. Durante o culto, priorizar “Abrir performance”. Nunca trocar automaticamente um rascunho pelo evento publicado de outro horário.
3. **Escalas.** Oferecer uma lista cronológica com dia, hora, nome, local, estado e pendências. Exibir formação e músicas ao expandir. Manter distintas “Formação fixa” e “Equipe deste evento”. Mostrar o que muda antes de reaplicar a formação. Uma ação destrutiva vai para o menu contextual e pede confirmação com o nome do evento.
4. **Editor.** Conservar Evento → Banda → Repertório → Revisão. O cabeçalho resume data, hora e local. Rodapé único com Voltar e Avançar, mantendo título e posição ao abrir o teclado. Na revisão, separar falta impeditiva de aviso. Antes de publicar, indicar destinatários e revisões sem prometer entrega externa.
5. **Acervo e Biblioteca Viva.** Busca e botão “Adicionar” ficam visíveis. Ordenar e filtrar em uma segunda linha. Transferir, auditar, medley e operações em massa em menu rotulado. Preservar prévia e comparação de duplicatas. Apresentar a origem da versão e o destino antes de confirmar uma importação.
6. **Leitor.** Destaque estável para letra, cifra e seção. Controles de tom, andamento e rolagem sempre na mesma posição. Diferenciar visualmente “Só nesta leitura”, “Nesta escala” e “No repertório”. A cor dourada marca acordes. O estado de conexão combina texto e ícone. Ao fechar a busca temporária, recuperar música, seção, rolagem e foco. Nenhuma animação automática deve mover o texto durante a execução.
7. **Equipe e dados.** Uma entrada “Equipe” com “Pessoas”, “Formações” e “Acesso” conforme capacidade. Manter rotas antigas funcionais. Na restauração, exibir arquivo, organização de destino, itens novos, correspondências, conflitos e descartes. Demonstrar o que ficará de fora antes da confirmação.

## Contratos de componentes

| Componente sugerido ou existente | Regras de interação | Casos de teste |
|---|---|---|
| Botão e botão de ícone | Um primário por decisão. Nome acessível específico, foco visível, ocupado sem dupla ação. Ícone decorativo fora da leitura assistiva | Toque repetido, Enter, Espaço, rede lenta e erro recuperável |
| Campo de busca | Rótulo persistente ou acessível. Reservar 44 px com ícone inicial. Limpar sem roubar foco. Mostrar quantidade após estabilização | Termo longo, vazio, acentos, teclado virtual e resposta anterior atrasada |
| Linha de música | Título ocupa o espaço flexível. Tom e BPM conservam coluna. Ações independentes. Arrastar precisa de alternativa “Mover acima/abaixo” | Título longo, medley, sem tom, ajuste local e transposição |
| Estado de presença | Texto, ícone e momento da última confirmação. Não depender da cor. Descrever alteração após nova publicação | Pendente, confirmado, talvez, recusado e prazo encerrado |
| Folha e diálogo | Título associado, foco inicial, Tab contido, Esc e Voltar consistentes, restauração de foco e proteção de edição | Link direto, retorno ao painel, duas camadas, alteração não salva |
| Erro, vazio e offline | Reservar a geometria no carregamento. Diferenciar sem dados, filtro vazio, sem acesso, timeout e cópia local. Incluir saída útil | Tentar de novo, reconectar, dados desatualizados e conteúdo ausente |
| Avisos | Confirmação breve em região discreta. Erros persistentes próximos à ação. Agrupar eventos semelhantes | Vários avisos, plural em PT/EN/ES e leitor de tela sem duplicação |

### Adaptação e movimento

- **320–767 px.** Uma coluna, navegação inferior preservada e espaço final equivalente à barra mais a área segura. Não empilhar navegação global e ações do diálogo. Exibir o próximo passo antes das ferramentas avançadas.
- **768–1023 px.** Adaptar ao espaço real. No tablet vertical testar coluna única para o editor e leitura integral. Na horizontal experimentar lista ao lado do detalhe com opção de ocultar a lista.
- **A partir de 1024 px.** Barra lateral com nomes quando expandida, dicas por foco e ponteiro quando compacta. Duas colunas apenas onde ajudam a comparar. Modo palco deve ocupar toda a área disponível.
- Pressão de botão em 100–140 ms, mudança de painel em 160–200 ms e folha em até 240 ms. Respeitar `prefers-reduced-motion` inclusive nas transições de Motion. Evitar zoom e impulsos elásticos no palco. A rolagem automática começa por comando, oferece pausa e respeita redução de movimento.

## Critérios para aprovar a primeira implementação

- Verificar [WCAG 2.2](https://www.w3.org/TR/WCAG22/), incluindo [contraste](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) de 4,5∶1 para texto comum e 3∶1 para texto grande. Usar 3∶1 para elementos visuais essenciais da interface. Adotar 44 × 44 px como meta de produto e 48 × 48 no palco. O [mínimo AA de alvo](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) é 24 × 24 CSS px, com exceções.
- Verificar 320 × 640, 390 × 844, 768 × 1024 e 1440 × 900, orientação horizontal, zoom de texto a 200%, teclado, VoiceOver e TalkBack. Não aprovar com base apenas no axe.
- Exercitar cada estado crítico com textos longos nos três idiomas, navegação sem mouse, contraste real, rede interrompida e retorno à tela. Registrar antes/depois sem dados reais.
- Validar primeiro com um líder e um músico em tarefas observadas. Medir conclusão sem ajuda, abertura da versão correta e erros de escopo. Tratar a amostra como qualitativa. Repetir com outros perfis antes de generalizar.
