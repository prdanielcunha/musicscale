# Regras Obrigatórias para Agentes de IA

Este documento contém regras fundamentais, inegociáveis e serve como manual operacional permanente para qualquer agente de inteligência artificial (como OpenAI Codex, Gemini ou equivalentes) operando no repositório **MusicScale**. O não cumprimento destas regras resultará em bloqueio da tarefa ou falha na integração.

## 1. Project Purpose
O **MusicScale (music-scale-manager)** é uma aplicação PWA offline-first focada em gestão de ministérios de louvor, parte do ecossistema e hub central de usuários chamado **MillionsNest**. Fornece interfaces para escalas musicais, biblioteca de repertórios, visualizador ao vivo de cifras, além de gestão de presença e integrações de IA musical.

## 2. Mandatory Reading
Antes de executar qualquer modificação, o agente DEVE incondicionalmente:
1. Ler este `AGENTS.md`;
2. Ler o arquivo `README.md`;
3. Verificar a documentação arquitetural no arquivo `/docs/ARCHITECTURE_CURRENT.md` e os protocolos de IA em `/docs/AI_CHANGE_PROTOCOL.md`;
4. Localizar a implementação existente na base do código;
5. Verificar os testes relacionados;
6. Somente depois intervir ou alterar o código fonte.

## 3. Source of Truth
No caso de conflito, siga a seguinte prioridade (do mais alto para o mais baixo):
1. Testes de segurança E2E e Vitest (`/tests/`);
2. Comportamento já implementado em código funcional;
3. Documentação arquitetural (`/docs/ARCHITECTURE_CURRENT.md`);
4. Regras do Firebase Security (`firestore.rules`).
*Sempre investigue se o código é intencional antes de refatorar.*

## 4. Architecture Overview
* **Frontend:** SPA PWA operada via Vite + React 19 + TailwindCSS v4.
* **Backend:** Express Server acoplado em `server.ts`.
* **Banco:** Firebase Cloud Firestore distribuído (offline-first).
* **Autenticação:** Firebase Auth e contexto Hub/MillionsNest.
* **Autorização:** Validada e persistida via Firestore Security Rules; não dependa cegamente do payload enviado pelo Frontend.

## 5. Critical Architectural Boundaries
* **Multi-tenant (Organizations):** Todo documento sensível reside e é validado na sub-árvore do `organizationId`. A segurança das `firestore.rules` proíbe o vazamento de locatários. É terminantemente proibido tentar criar *bypasses* (como hardcoding de UIDs).
* **Entitlements e Billing:** Operações financeiras nascem e morrem na Stripe, vinculadas e verificadas via `server.ts` e `firestore.rules`.
* **Segredos e IA:** A API da Inteligência Artificial (Google Gemini e afins) não existe na Web/Frontend. Todo tráfego de chaves confidenciais obrigatoriamente passa pela camada Node (backend `server.ts`).

## 6. Development Principles
* **Escopo Estrito:** Mantenha suas alterações apenas no que foi expressamente solicitado. Não faça refatorações de perfumaria, reordenações cosméticas ou correções oportunistas que quebrem os contratos de testes atuais.
* **Mobile First:** Preservar a experiência responsiva em todas as entregas e alterações usando as predefinições utilitárias do TailwindCSS.
* **Idiomas:** Toda string legível adicionada deve suportar internacionalização. Utilize a base já existente do `react-i18next`.

## 7. Repository Structure
* `/components/`: Componentes visuais.
* `/pages/`: Componentes de escopo de rotas.
* `/services/`: Pontes de conexão para o Firebase e recursos web locais (PWA, IndexedDB).
* `/tests/`: Raiz de QA do software contendo unit tests e End-To-End (E2E) em Playwright.
* `/docs/`: Manuais e especificações.
* `server.ts`: Raiz do Backend Node.js.

## 8. Commands
Você deve validar as implementações usando os comandos de desenvolvimento existentes:
* **Install:** `npm install`
* **Development:** `npm run dev`
* **Typecheck (Lint):** `npm run lint`
* **Tests (Unitários):** `npm run test:ui`
* **Build:** `npm run build`
* **Testes Extensivos/Integração:** `npm run test:e2e` ou `npm run test:release`

*NÃO invente comandos adicionais que não constem no `package.json` real.*

## 9. Testing Requirements
Nenhuma tarefa deve ser finalizada se houver introdução de quebras ou se dependências críticas forem ignoradas. Para alterações significativas:
1. Execute `npm run lint`;
2. Execute o Build: `npm run build`;
3. Se tocar na área afetada por eles, acione o `npm run test:release` ou testes diretos mapeados.

## 10. Definition of Done
Sua alteração é considerada concluída quando:
* O escopo do pedido principal estiver finalizado;
* O comportamento incidental alheio estiver mantido (sem alterações fantasmas);
* Testes/Lint passarem, se executados;
* Você fornecer um relatório que descreve arquivos alterados e confirmados.

## 11. Security Rules
* NUNCA adicione segredos, JWTs, Stripe Tokens, ou API keys em qualquer documentação ou arquivo exposto.
* NUNCA crie `.env` em repositório rastreado, preserve o `.env.example`.
* NUNCA modifique a lógica do `server.ts` para abrir rotas cegas que driblem checagem de autorização baseada em tokens / cookies.

## 12. Environment Variables
Veja o `.env.example` para referências. Variáveis client side começam com `VITE_`. Todo o restante fica no servidor Node. Jamais gere valores reais nesses arquivos na base do código.

## 13. Database and Persistence Rules
O Firestore é NoSQL mas possui uma topologia rigorosa (`collections` / `subcollections`).
* Não desidrate ou altere esquemas de salvamento sem alinhar ao `firestore.rules` associado.
* Dados prévios de produção existem. Pense na retro-compatibilidade dos modelos antigos.

## 14. Authentication and Authorization
Tudo inicia via `Firebase Auth` (gerenciado por MillionsNest).
* Para frontend, `contexts/AuthContext` (ou similares) fornece o usuário.
* Para backend e banco, o token é sempre revalidado (seja via Express Token Validation ou Firestore Rules).

## 15. Cross-Project Dependencies
O **MillionsNest** é o *Source of Truth* de Hub. Qualquer criação de novas roles, sistemas de faturamento independentes, planos próprios desvinculados do hub são expressamente proibidos nesta aplicação satélite. (Status: A VALIDAR sobre endpoint exato de sincronização de Auth/Sessão se houver dúvidas em alterações profundas).

## 16. UI / UX Rules
* Dark Premium / Visual focado e minimalista.
* Utilize `lucide-react` para os ícones.
* TailwindCSS utilitário sem incluir pacotes cosméticos adicionais não requisitados.
* Responsividade móvel total e controles via toques com espaçamentos otimizados (Mobile First & Desktop Excellent).

## 17. High-Risk Files and Areas
* `/firestore.rules`: Controla os acessos de todo o banco de dados. Um erro aqui destrói o Multi-tenant.
* `server.ts`: O pilar da comunicação backend e integração com Inteligência artificial, Stripes e Billing.
* `/services/firebase.ts` e afins: Núcleo das comunicações de socket/dados client.

## 18. Known Risks
* Operações no modelo do `firestore.rules` costumam quebrar testes unitários locais não atualizados adequadamente no Firebase Emulator.
* Modificações de Server ESM Modules para CommonJS no build (`esbuild`) requerem cautela quanto a *imports* absolutos e extensões dependentes.

## 19. Known Technical Debt
* (A VALIDAR) Testes end-to-end do Playwright dependentes fortemente das portas dinâmicas ou da performance do Firebase Emulator que podem sofrer em ambientes de CI pesados.

## 20. Change Discipline
* Evitar ampliação do escopo.
* Não apague comportamentos sem compreensão da real dependência dele para outros usuários.
* Altere no modo cirúrgico. Pequenos incrementos validáveis e funcionais.

## 21. Documentation Discipline
Qualquer grande alteração de banco, fluxo de Auth, novas dependências críticas ou variáveis de ambiente devem ser registradas atualizando os respectivos arquivos de `/docs`, `.env.example` ou `AGENTS.md`.

## 22. When Uncertain
Quando a solicitação não for clara, as regras do projeto forem conflitantes ou o teste indicar que você quebrou algo grave e não entender a origem:
* **NÃO CHUTE E NÃO INVENTE.** 
* Avalie os arquivos próximos e o histórico se possível, mas no limite informe ao usuário a divergência de forma explícita e pare para obter confirmações em vez de produzir arquitetura não funcional ou falsa.


## Canonical app entry and authentication

The ecosystem-wide source of truth is `prdanielcunha/millionsnest/docs/ECOSYSTEM_APP_ENTRY_AUTH_STANDARD.md`.

Permanent rule: this standalone app must be usable from its own domain/PWA without requiring a manual Hub round-trip just to restore authentication. When unauthenticated it must offer a product-native Google entry (unless a documented security exception exists), while Hub handoff remains supported.

Google/Firebase authenticates identity only. MillionsNest canonical organization, membership, entitlement and RBAC data authorizes access. Never use client-provided organization IDs, local/session storage, e-mail, UID aliases or UI roles as authorization. Direct entry and Hub handoff must converge on the same authorization truth, support wrong-account recovery, multi-organization handling, safe return paths and PT/EN/ES.

Current conformance: MusicScale already provides native Google entry. Preserve it and ensure direct login and Hub handoff converge on canonical MillionsNest organization, entitlement and RBAC resolution.

## 23. Protocolo permanente Release Guard (2026-10-10)

- Desenvolver em branch de trabalho e abrir PR para `main`; `production` permanece protegida.
- Ler `docs/RELEASE_GUARD.md`; nunca usar force push, reset/rebase destrutivo, migração de dados ou rollback para igualar branches.
- Exigir QA completo no SHA exato, confirmação de ancestry, arquivos críticos e integridade de refs; release crítica exige revisão específica.
- Confirmar SHAs idênticos após promoção. Mesmo SHA em Git não certifica deploy Firebase/Cloud Run.
- Restrições técnicas dependem de rulesets/ambientes/permissões do GitHub; este AGENTS.md é somente instrução para agentes.

## Connect source recovery
The independent worker is `services/server/connect/runIndependentScaleRecovery.ts`, bundled into the Cloud Run image. Only the protected production workflow may invoke its IAM-authenticated job; copy approved source-only configuration from the exact Ready serving revision. Never enable the source flag, install credentials, broaden IAM or infer operator mappings as a side effect. Tenant receipt cursor and event leases must stay durable. GitHub cron is best effort; OFF/no-op and synthetic tests are not evidence of live recovery.

## Autoridade comercial MillionsNest — leitura obrigatória

Antes de modificar preços, produtos, serviços, planos, promoções, vitrine, orçamento, checkout ou atendimento comercial, leia a [norma comercial permanente do Hub](https://github.com/prdanielcunha/millionsnest/blob/main/docs/ECOSYSTEM_COMMERCIAL_CATALOG_STANDARD.md). O MusicScale ainda utiliza o catálogo SaaS do Hub em `prdanielcunha/millionsnest/src/lib/pricingCatalog.ts` e a configuração Stripe efetiva. Para alterar planos, adicionais ou promoções, coordene a mudança no Hub/Stripe e valide checkout, assinatura e entitlements. Não edite apenas a landing page ou um preço local. A migração para a Central Comercial Firestore não foi realizada; não altere assinaturas existentes.

Não crie tabelas comerciais paralelas. Preserve contratos existentes, regras de segurança e release deste repositório; valide a fonte vigente e a paridade dos canais. Esta diretriz não autoriza novas cobranças ou mudanças de infraestrutura.

## 24. Referências de produto, engenharia e QA

- [ARCHITECTURE.md](ARCHITECTURE.md) localiza fluxos, contratos, persistência e testes. Complemente a leitura obrigatória da seção 2 com o trecho do fluxo em questão. Na revisão de dezembro de 2026, `App.tsx` separa a entrada pública e `PrivateApp.tsx` contém a maior parte das rotas. Confirme os imports ativos antes de editar um componente homônimo.
- [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) separa a base existente da proposta visual. [AUDIT.md](AUDIT.md) contém evidências datadas e [ROADMAP.md](ROADMAP.md) organiza decisões e critérios de aceite. Estes documentos não autorizam implementação, alteração comercial, migração ou publicação.
- Ao retomar um item, cite seu ID, confira a revisão em uso e reproduza o comportamento com dados fictícios. Registre resultado, teste de regressão e restrições restantes no plano. Preserve o diagnóstico histórico com sua revisão de origem.
- No Firestore há tanto coleções raiz delimitadas por `organizationId` quanto subcoleções. Verifique a consulta e a autoridade em cada caminho. Nunca suponha que exportar um documento inclui suas subcoleções. Mantenha distintos vínculo do Hub, função ministerial, formação fixa, atribuição do evento e resposta.
- Para QA local, prefira a versão Node da CI e os lockfiles npm. Verifique `package.json` e `playwright.config.ts` antes de iniciar. O setup E2E limpa dados dos emuladores. Use somente instâncias descartáveis locais dedicadas ao projeto `demo-musicscale`. Um teste pulado por falta de emulador não constitui validação. Registre separadamente falhas de ambiente, de contrato e de comportamento.
- Em evidências públicas, use somente dados sintéticos revisados. Não publique trace bruto, credenciais, informações de conta, relatórios internos ou detalhes de vulnerabilidade. Siga [SECURITY.md](SECURITY.md) e [Release Guard](docs/RELEASE_GUARD.md).
