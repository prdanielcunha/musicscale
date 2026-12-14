# Validação local da auditoria

Use Node 22, Java 21, npm ci na raiz e em functions, e somente emuladores descartáveis. No Linux e no Windows com Git Bash, use um checkout isolado com git -c core.autocrlf=false clone e execute npm run test:release:scale-review. O cenário 10 cobre cifras LF e CRLF, compara conteúdo, origem e imutabilidade e reaplica a projeção. A identidade do objeto não é contrato de persistência.

Para a matriz de regras, inicie Firestore local dedicado ao projeto demo-musicscale e ajuste a porta de loopback. No Bash, a partir da raiz, execute

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:18787 npm run test:ui -- --no-file-parallelism --hookTimeout=60000 --testTimeout=30000 $(git grep -l FIRESTORE_EMULATOR_HOST -- 'tests/server/*.test.ts')
```

Confira os nove arquivos e registre falhas em ambiente privado. Execução sem emulador pula estes contratos. Execute também lint, build e test:release. A validação de Windows depende de um host Windows.

Para reproduzir os contratos de texto em Linux sem alterar o checkout de desenvolvimento, use duas cópias descartáveis com `git -c core.autocrlf=false clone` e `git -c core.autocrlf=true clone`. Confirme os finais de linha com `git ls-files --eol`. Os scripts Bash precisam de LF em ambas. Execute `npm run test:ui` em cada cópia com o mesmo Node. A conversão de finais de linha não cobre permissões, caminhos ou processos nativos do Windows.

O comando `npm run lint` inclui `npm run lint:domains`. O segundo aplica TypeScript estrito aos módulos de cursor, cache e restauração listados em `tsconfig.domains.json`. Amplie a lista ao isolar outros domínios e acompanhe cada alteração com os respectivos testes de contrato.
