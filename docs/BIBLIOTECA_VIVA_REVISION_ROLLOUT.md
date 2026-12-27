# Biblioteca Viva — rollout seguro de revisões

## Contratos implementados

- A curadoria restaura uma revisão autorizada como **nova** versão; preserva a revisão anterior, identidade e cópias locais.
- Uma escala publicada pode referenciar conteúdo local imutável, identificado por SHA-256 canônico (organização, música, origem e conteúdo). O servidor cria os registros; clientes não podem criar ou modificar ponteiros.
- A publicação, edição por comando e inserção ao vivo preservam revisões já vinculadas. A leitura do aplicativo e Connect resolve o ponteiro exato; ausência, corrupção ou restrição conhecida não geram fallback para outra cifra.
- Cache de escala não sobrescreve o cache compartilhado do repertório. Material privado segue a duração normal do cache; material com origem global exige autorização de direitos sem expiração para receber uma licença offline de até 24h. O servidor revalida restrições a cada leitura online; não há capacidade de revogar instantaneamente um aparelho desconectado. Revogações conhecidas prevalecem sobre snapshots.
- A migração simula, calcula um plano vinculado ao conteúdo corrente, e só grava os novos ponteiros e recibo em transação. Escalas concluídas sem evidência histórica são encaminhadas para revisão: não se atribui a elas uma execução histórica não comprovada.

## Flags (default OFF)

- `MUSICSCALE_LIBRARY_REVISION_PUBLICATION_ENABLED`: curadoria de revisões e restauração com declaração e referência de direitos especificadas.
- `MUSICSCALE_SCALE_READER_PINNING_ENABLED`: criação de pins nas operações de escala.
- `MUSICSCALE_SCALE_READER_MIGRATION_ENABLED`: backfill controlado de escalas publicadas.
- `MUSICSCALE_LIBRARY_VERIFIED_BACKUP_REF`: referência do backup efetivamente verificado pelo operador.
- `MUSICSCALE_LIBRARY_SYNC_FOR_PINNED_SCALES_ENABLED`: aceita revisão global para música usada numa escala apenas quando todos os vínculos consultados têm pin íntegro, autorizado e do mesmo tenant. Limite conservador de 50 referências; acima disso, revisão manual.

Não ativar as flags de escrita apenas para demonstrar a interface. Testar em ambiente não produtivo, com dados sintéticos e organizações isoladas.

## Gates antes de produção

1. QA no SHA exato, Rules Emulator e testes Firestore/Functions/Cloud Run, incluindo prévia e restauração, publicação, edição, inserção, Connect, expiração offline e isolamento de organização.
2. Inventário e exportação do Firestore por operador autorizado; conferir possibilidade de recuperação e registrar backup, sem exportar conteúdo privado publicamente.
3. Dry-run paginado `GET /api/curation/scale-reader-migration/dry-run?limit=10[&after=...]`, revisar manualmente anomalias, sem inferir revisão histórica.
4. Homologação com dados sintéticos e organizações piloto autorizadas, medir tamanho de payload, latência e custo. Nenhuma mudança de conteúdo ou permissão de cliente.
5. Aplicar planos revisados com `POST /api/curation/scale-reader-migration/apply` (scaleId, planToken, backupRef), checkpoint por recibo e revalidação após aplicação.
6. Ativar somente flags aprovadas após validar cobertura, autorização e política de cache. Smoke tests de produção e conferência de SHAs em main/production, Firebase Hosting, Cloud Run, Functions e Rules.
7. Rollback operacional: desativar flags de criação/aplicação e sincronização. Pins existentes seguem verificáveis; não removê-los nem apagar versões/recibos. Caso a aplicação exija retrocesso de um ponteiro, revisar o recibo e executar via operador com backup, autorização e comparação de estado corrente.

Este documento descreve contratos e gates, não é evidência de que a migração ou deploy tenham sido executados.
