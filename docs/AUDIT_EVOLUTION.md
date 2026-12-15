# MusicScale · evolução de dezembro de 2026

Base da aplicação em 43e3fc3. Estas propostas não ativam recursos nem autorizam publicação. Usar somente organizações e perfis fictícios em ambiente isolado. Comparar com a experiência atual, alternando a ordem dos cenários entre participantes. Registrar conclusão sem ajuda, tempo e erros de cada tarefa por dispositivo. Não coletar conteúdo, identificadores pessoais ou gravações.

## P01 · Conferir a escala antes de sair

Hipótese — uma checagem local antes de sair reduz as músicas que o músico descobre estarem incompletas durante o ensaio. Comparar a escala baixada com a revisão vigente e verificar leitura das letras, cifras, tom, partitura e leitor de PDF. Simular um PDF ausente e uma alteração de tom após o download. Repetir após expiração e troca de organização.

Métrica principal — número de indicações de prontidão incorretas. Qualquer falso positivo ou leitura fora de escopo invalida o experimento. Medir também o tempo para localizar e corrigir a falta.

Decisão — aguardar A04 e a validação do ciclo local de A12. Um manifesto existente não comprova leitura nem partida offline. Manter a orientação de abrir o leitor antes de desconectar.

## P02 · Mudanças desde a última consulta

Hipótese — destacar mudanças no retorno à escala melhora a identificação de tom, ordem, horário e função. As comparações já existem em utils/preparationIntelligence.ts. Usar o estado individual de services/preparationStateService.ts. Apresentar revisões fictícias A e B a dois músicos, um com leitura anterior e outro novo. Repetir após uma nova edição C antes de confirmar B.

Métrica principal — alterações identificadas corretamente sem comparação manual. Registrar falsos avisos, tempo até abrir a música certa e qualquer confirmação indevida da revisão C ou de outro músico.

Decisão — testar primeiro o resumo existente. Só desenhar outra apresentação se houver falha observada no retorno. Preservar a revisão individual e descartar a proposta se não melhorar a identificação.

## P03 · Revisar pendências

Hipótese — uma lista revisável de pendências reduz lembretes desnecessários. Em uma simulação sem envio, incluir um confirmado, uma recusa, um músico com duas atribuições, uma resposta tardia, um canal desativado e um organizador sem autorização. Recalcular elegibilidade imediatamente antes da decisão simulada.

Métrica principal — contatos indevidos ou duplicados por convocação. Comparar com a seleção manual e medir também pendências válidas omitidas.

Decisão — não integrar a canais de envio. Avançar somente com melhora observada, revisão humana, nenhum destinatário inelegível e nenhuma omissão nova. Reutilizar respostas e deduplicação existentes.

## P04 · Controles no ensaio

Hipótese — fixar controles pode reduzir toques perdidos durante uma pausa. No leitor atual, transpor uma vez aos 3,0, 3,2 e 3,5 segundos, com e sem rolagem. Alternar retrato e paisagem. Conferir tom e estado da cifra antes e depois de cada gesto.

Métrica principal — ajustes perdidos ou duplicados por tentativa. Medir linhas visíveis e tempo para recuperar controles. Registrar modelo, sistema e navegador separando emulação de hardware.

Decisão — aguardar a matriz física de A15. Se o comportamento atual recuperar todos os gestos, descartar a opção. Somente com perda reproduzida comparar uma preferência local isolada, sem mudar o padrão.
