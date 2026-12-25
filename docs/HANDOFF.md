# MusicScale: guia de continuidade

Retrato de 17/12/2026. Confirme as branches e o build publicado antes de usar estas informações em um novo release.

## Onde começar

Leia [README](../README.md), [AGENTS](../AGENTS.md), [arquitetura](ARCHITECTURE_CURRENT.md) e [protocolo de mudanças](AI_CHANGE_PROTOCOL.md). Para retomar uma entrega, confira o [backlog](https://github.com/prdanielcunha/musicscale/issues) e o [histórico de releases](https://github.com/prdanielcunha/musicscale/pulls?q=is%3Apr+base%3Aproduction). Preserve a licença proprietária e as regras de [divulgação responsável](../SECURITY.md).

## Produto e operação

O MusicScale atende ministérios de louvor: fichas de músicas e Biblioteca Viva, repertórios, escalas, presença e visualizador ao vivo de letras e cifras. É uma PWA com suporte offline. O MusicScale governa a operação musical e o Hub MillionsNest governa identidade, organizações, papéis globais e entitlements. Preserve o isolamento entre organizações, as permissões do contexto autenticado e o funcionamento offline sem transformar cache local em autoridade.

React/TypeScript/Vite no frontend, Express/Node em [server.ts](../server.ts), Firebase Auth e Firestore. [Firebase Hosting](../firebase.json) serve a SPA e encaminha a API ao Cloud Run. A IA roda no servidor. Os textos da interface devem cobrir PT/EN/ES. Para localizar mudanças, comece por [components](../components), [pages](../pages), [contexts](../contexts), [services](../services) e [tests](../tests).

## Estado com evidência

| Evidência | O que comprova |
| --- | --- |
| [PR #642](https://github.com/prdanielcunha/musicscale/pull/642) | Ajuste do repertório temporário integrado: reduzir a área dos controles para que a cifra apareça cedo no celular. Testes simulados não equivalem a aceite em aparelho. |
| [PR #685](https://github.com/prdanielcunha/musicscale/pull/685) e [#686](https://github.com/prdanielcunha/musicscale/pull/686) | Registro da correção visual e da promoção de `0.13.1-beta.2`. Não inferir aceite físico do layout pelo resultado do navegador. |
| [PR #698](https://github.com/prdanielcunha/musicscale/pull/698) e [deploy 50028820825](https://github.com/prdanielcunha/musicscale/actions/runs/50028820825) | `0.13.2-beta.0`, próximas escalas pessoais autorizadas, promovida e verificada pelo workflow de deploy. Cloud Run e Hosting são etapas distintas; o workflow confirmou o smoke do Hosting e a API protegida. |
| [PR #689](https://github.com/prdanielcunha/musicscale/pull/689) e [#697](https://github.com/prdanielcunha/musicscale/pull/697) | Candidatas tratadas separadamente de #698. Consulte o estado atual de cada uma; não inclua no release por inferência. |

## Decisões de continuidade

- **UX ao vivo:** a cifra/letra é o conteúdo principal, não os controles. Testar primeiro viewport, navegação, retorno, rolagem e leitura a uma distância de uso. Quando esconder tablatura do solo, preserve as notas de base necessárias ao teclado; confirme no código antes de assumir que está implementado.
- **Celular e iPhone:** testar tamanhos, áreas seguras e navegação instalada e no navegador; rotular simulador e aparelho físico separadamente. Quando a diferença envolver a barra nativa, uma aprovação em WebKit não certifica a aparência em hardware.
- **Escalas pessoais no Connect:** respeitar identidade, organização, escopo pessoal e permissão no servidor. Um release do MusicScale não prova que um fluxo ponta a ponta do WhatsApp ou uma notificação real foi aceito.
- **Biblioteca e dados musicais:** distinguir repertório local de conteúdo global; preservar permissões, revisão e proveniência. Não disparar operações de migração, backfill ou mudanças no catálogo comercial sem o escopo específico.

## Próximo trabalho e validação

1. Localize a issue/PR mais recente do módulo pedido; não reabra correções já promovidas sem nova evidência. Para Biblioteca Viva, confira primeiro o estado atual de curadoria, busca e permissões; para repertório ao vivo, use o caminho real do músico.
2. Use `npm ci` e os scripts vigentes em [package.json](../package.json). `npm run test:qa` roda lint, build, testes de UI e E2E com emuladores. Para mudanças de escopo ou acesso, inclua testes de isolamento e testes de Firestore Rules.
3. Abra PR de escopo pequeno em `main`. Confirme o SHA que passou em QA. Na promoção autorizada confira Cloud Run, Firebase Hosting, manifesto/versão no domínio, smoke e API; não conclua a partir do número de versão em `package.json` ou apenas do merge. Preserve agendamentos, credenciais, dados de igreja e artefatos privados fora do PR.

**Prompt de continuidade:** Leia AGENTS, este guia e o protocolo de mudanças. Confirme em código, PRs e deploy o que está implementado, homologado e publicado. Continue a entrega pedida sem misturar outras candidatas.
