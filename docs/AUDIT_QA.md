# Validação local da auditoria

Use Node 22, Java 21, npm ci na raiz e em functions, e somente emuladores descartáveis. No Linux e no Windows com Git Bash, use um checkout isolado com git -c core.autocrlf=false clone e execute npm run test:release:scale-review. O cenário 10 cobre cifras LF e CRLF, compara conteúdo, origem e imutabilidade e reaplica a projeção. A identidade do objeto não é contrato de persistência.

Para a matriz de regras, inicie Firestore local dedicado ao projeto demo-musicscale e ajuste a porta de loopback. No Bash, a partir da raiz, execute

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:18787 npm run test:ui -- --no-file-parallelism --hookTimeout=60000 --testTimeout=30000 $(git grep -l FIRESTORE_EMULATOR_HOST -- 'tests/server/*.test.ts')
```

Confira os nove arquivos e registre falhas em ambiente privado. Execução sem emulador pula estes contratos. Execute também lint, build e test:release. A validação de Windows depende de um host Windows.

Para reproduzir os contratos de texto em Linux sem alterar o checkout de desenvolvimento, use duas cópias descartáveis com `git -c core.autocrlf=false clone` e `git -c core.autocrlf=true clone`. Confirme os finais de linha com `git ls-files --eol`. Os scripts Bash precisam de LF em ambas. Execute `npm run test:ui` em cada cópia com o mesmo Node. A conversão de finais de linha não cobre permissões, caminhos ou processos nativos do Windows.

O comando `npm run lint` inclui `npm run lint:domains`. O segundo aplica TypeScript estrito aos módulos de cursor, cache e restauração listados em `tsconfig.domains.json`. Amplie a lista ao isolar outros domínios e acompanhe cada alteração com os respectivos testes de contrato.

## Retomar uma importação

Se a importação parar com a página aberta, use a opção de nova tentativa. Após recarregar a mesma aba, autentique a mesma conta, escolha a mesma organização e selecione novamente o arquivo original. Repita a seleção das coleções e destinos. Revise as correspondências de músicas e confira o total já gravado na confirmação antes de continuar. Se o total não aparecer ou os destinos mudarem, cancele e confira o acervo antes de iniciar outra importação.

A retomada após recarga depende do armazenamento da aba e vale por até 24 horas desde o último registro de progresso. A aba guarda o identificador aleatório da operação, contagem, vencimento e resumos criptográficos. O arquivo continua com o usuário. Fechar a aba, trocar de dispositivo ou bloquear o armazenamento pode impedir a retomada. Os lotes são independentes e a interrupção não desfaz gravações já confirmadas.

## Verificação da jornada

Com Auth e Firestore descartáveis do projeto `demo-musicscale`, execute `npm run test:e2e:chromium` para a suíte completa. Para verificar apenas a jornada desta auditoria em Bash, a partir da raiz e sem servidores existentes nas portas dos emuladores, execute

```bash
GCLOUD_PROJECT=demo-musicscale GOOGLE_CLOUD_PROJECT=demo-musicscale \
  node_modules/.bin/firebase emulators:exec --project demo-musicscale --only auth,firestore \
  "node_modules/.bin/playwright test --project=desktop-chromium tests/e2e/29-audit-journey.spec.ts"
```

O teste de recarga faz login novamente porque a autenticação do emulador é temporária. Compare o total final e os horários de alteração das primeiras 100 músicas. A verificação de zoom usa o Chromium e mede a escala da área visível. A validação de toque, leitor de tela e áudio em aparelhos físicos continua separada.

## Notificações e diagnóstico

A tela exibe até 50 notificações por página. A seleção geral e o total de não lidas abrangem todas as páginas. A consulta continua lendo o histórico disponível. Confira no teste `tests/ui/music-scale-notification-contract.test.tsx` o intervalo mais antigo, a seleção e os IDs processados em massa. Para suporte, compartilhe apenas o resumo de versão e contadores. Os detalhes privados permanecem recolhidos por padrão.
