# Migração de dados dentro do escopo do SC — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a cotação de migração passa a ser feita no escopo do SC, como o módulo "Migração de dados", preenchido pelo "levar para Estimativa" a partir do discovery do AE; a avaliação separada sai.

**Architecture:** uma migration do Prisma cria o módulo na biblioteca (categoria + 9 itens). Funções puras em `lib/migration.ts` transformam o discovery em linhas do escopo e leem/gravam a cópia do discovery no `data` da versão. `createEstimateFromAEAction` usa essas funções; o editor de escopo mostra o resumo e um aviso. Todo o código da avaliação separada (tabela, telas, fila, fator) é removido.

**Tech Stack:** Next.js 14, React 18, TypeScript, Prisma 5 + PostgreSQL, node:test via tsx, i18next (pt/en/es), Tailwind.

**Spec:** `docs/superpowers/specs/2026-11-30-migracao-no-escopo-design.md`

> **Revisão (2026-11-30, após a execução):** a pedido do usuário, o módulo ficou só com a estimativa técnica e a carga delta. Os 7 itens de exceção citados nas Tasks 1–3 saíram; as exceções ficam só no discovery do AE.

## Global Constraints

- Categoria: `name` `Migração de dados`, `displayName` `Migração de dados`, `displayNameEn` `Data migration`, `displayNameEs` `Migración de datos`, `implementationPhase` `SETUP`, sem plano mínimo.
- Itens: skill `Desenvolvimento`, `excludedFromVariables` `["SD_DRN_DEVOPS_PERCENT"]`, `isActive` true. Nomes e horas exatamente como na tabela da Task 2.
- Estimativa técnica entra com quantidade 1 e 0h; delta (2h) e cada exceção (4h) com quantidade 1 só quando o AE marcou.
- Lado do AE intocado: Calculadora, máscara, sim/não por entidade, guias PT/EN, "Requer SC".
- Aviso de horas em aberto só no editor, sem bloquear o salvamento. Tela Estimativas (`/sc`) volta a ser como na base `19789ad`.
- Commits em português, Conventional Commits, assunto ≤ 72 caracteres, com o trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Sem push.
- Banco: só o Postgres local `toolcenter-migracao-pg` (`DATABASE_URL=postgresql://dev:dev@127.0.0.1:55432/toolcenter_dev`). Nunca o Neon do `.env`.
- Antes de cada commit: `npm test`, `npm run lint` (igual à base), `npx tsc --noEmit` (55 erros, os da base), prettier nos arquivos que já eram formatados, e o revisor `code-quality-reviewer`.

## Ordem de execução

Task 1 → Tasks 2 e 5 (juntas, um commit: o schema sem `MigrationAssessment` só compila sem o código da avaliação) → Task 3 → Task 4 → Task 6.

## Review Focus

1. Item do módulo renomeado/desativado no Admin → a conversão não quebra; o nome volta em `unmapped` e a tela já mostra (teste na Task 1).
2. Versão de escopo salva de novo pelo editor (nova versão ou atualização) → a cópia do discovery continua lá (verificação manual na Task 4).
3. "Levar para Estimativa" em **projeto existente** → mesmo resultado do projeto novo (verificação manual na Task 3).
4. Estimativa do AE sem migração → nada do módulo entra no escopo e nenhuma cópia é gravada (teste na Task 1, verificação na Task 3).
5. `data` da versão com a cópia corrompida (JSON inválido) → o editor abre sem resumo e sem erro (teste na Task 1).

---

### Task 1: Linhas do escopo e cópia do discovery (lib pura)

**Files:**
- Modify: `lib/migration.ts`
- Test: `lib/__tests__/migration.test.ts`

**Interfaces:**
- Produces:
  - `MIGRATION_SCOPE_CATEGORY = 'Migração de dados'`
  - `MIGRATION_SCOPE_ITEMS: { technical: string; delta: string; exceptions: Record<MigrationException, string> }` com os nomes pt da tabela da Task 2.
  - `migrationScopeLines(m: MigrationDiscovery, packageIdByName: Record<string, number>): { items: { id: number; quantity: number }[]; unmapped: string[] }`
  - `AE_MIGRATION_DATA_KEY = 'ae_migration'`
  - `type AeMigrationCopy = { estimateId: number; version: number; discovery: MigrationDiscovery }`
  - `writeAeMigrationCopy(copy: AeMigrationCopy): string` (JSON) e `readAeMigrationCopy(data: Record<string, unknown> | null | undefined): AeMigrationCopy | null` (normaliza o discovery; JSON inválido ou `enabled` false → `null`).
  - `isMigrationHoursMissing(data: Record<string, unknown>, technicalItemId: number | null): boolean` — true quando `check_area_Migração de dados` é `on` e a linha técnica não tem `item_override_check_<id>` `on` com `item_override_val_<id>` > 0. `technicalItemId` null → false.

- [ ] **Step 1: Testes que falham** em `lib/__tests__/migration.test.ts`:
  - `migrationScopeLines` com discovery sem delta e sem exceções → `items` só com a técnica `{ id, quantity: 1 }`, `unmapped` vazio.
  - com `needsDelta: true` e `exceptions: ['csat', 'sla']` → técnica + delta + CSAT + SLA, todos `quantity: 1`.
  - item ausente do `packageIdByName` (ex.: só a técnica existe, AE marcou delta) → delta vai para `unmapped` com o nome `MIGRATION_SCOPE_ITEMS.delta`.
  - discovery desligado (`enabled: false`) → `{ items: [], unmapped: [] }`.
  - `readAeMigrationCopy({ ae_migration: writeAeMigrationCopy(copy) })` devolve a cópia; `readAeMigrationCopy({ ae_migration: '{x' })` → null; `readAeMigrationCopy({})` → null.
  - `isMigrationHoursMissing`: módulo desmarcado → false; marcado sem override → true; override `on` com `'0'` → true; override `on` com `'40'` → false; `technicalItemId` null → false.
- [ ] **Step 2:** `npx tsx --test lib/__tests__/migration.test.ts` → falha (funções não existem).
- [ ] **Step 3:** implementar em `lib/migration.ts`.
- [ ] **Step 4:** mesmo comando → passa.
- [ ] **Step 5:** commit `feat(migration): linhas do escopo e cópia do discovery do AE`.

### Task 2: Módulo na biblioteca e fim da tabela de avaliação (banco)

**Files:**
- Delete: `prisma/migrations/18_migration_assessments/`
- Create: `prisma/migrations/18_migration_scope_module/migration.sql`
- Modify: `prisma/schema.prisma` (remove `MigrationAssessment` e a relação `migrationAssessment` em `AEEstimate`)

**Interfaces:**
- Produces: categoria e itens com os nomes abaixo (usados pela Task 1 via `MIGRATION_SCOPE_ITEMS`).

| name (pt) | nameEn | nameEs | hours |
|---|---|---|---|
| Migração de dados: estimativa técnica | Data migration: technical estimate | Migración de datos: estimación técnica | 0 |
| Migração: carga delta no go-live | Migration: go-live delta load | Migración: carga delta en el go-live | 2 |
| Migração: CSAT | Migration: CSAT | Migración: CSAT | 4 |
| Migração: side conversations | Migration: side conversations | Migración: side conversations | 4 |
| Migração: SLA | Migration: SLA | Migración: SLA | 4 |
| Migração: problema e incidente | Migration: problem and incident | Migración: problema e incidente | 4 |
| Migração: objetos personalizados | Migration: custom objects | Migración: objetos personalizados | 4 |
| Migração: múltiplos destinos | Migration: multiple destinations | Migración: múltiples destinos | 4 |
| Migração: Help Center multi-idioma | Migration: multilingual Help Center | Migración: Help Center multilingüe | 4 |

- [ ] **Step 1:** SQL idempotente: `INSERT INTO "Skill" ("name") VALUES ('Desenvolvimento') ON CONFLICT ("name") DO NOTHING;` (conferir colunas obrigatórias de `Skill` em `0_init`), `INSERT INTO "Category" (...) ... ON CONFLICT ("name") DO NOTHING;` com `displayOrder` 900, e os 9 `INSERT INTO "Package" (...) ON CONFLICT ("name") DO NOTHING;`. Remover o modelo do schema.
- [ ] **Step 2:** banco local: `DROP TABLE "MigrationAssessment"` e apagar a linha `18_migration_assessments` de `_prisma_migrations`; depois `npx prisma migrate deploy` (com a `DATABASE_URL` local) → aplica só `18_migration_scope_module`. Rodar de novo → "No pending migrations" (idempotência do deploy). Conferir com `psql` que existem 1 categoria e 9 itens com skill e `excludedFromVariables` certos.
- [ ] **Step 3:** `npx prisma migrate diff --from-migrations <cópia ordenada numericamente, como na validação anterior> --to-schema-datamodel prisma/schema.prisma --shadow-database-url <shadow local>` → vazio. `npx prisma generate`.
- [ ] **Step 4:** commit junto com a Task 5 (o schema sem `MigrationAssessment` só compila depois que o código da avaliação sai). Ver Task 5.

### Task 3: "Levar para Estimativa" leva a migração

**Files:**
- Modify: `app/ae/actions.ts` (`createEstimateFromAEAction`)

**Interfaces:**
- Consumes: Task 1 (`migrationScopeLines`, `MIGRATION_SCOPE_CATEGORY`, `writeAeMigrationCopy`, `AE_MIGRATION_DATA_KEY`, `normalizeMigration`), Task 2 (itens no banco).

- [ ] **Step 1:** ler `data.migration` normalizado; se `enabled`, buscar `prisma.package.findMany({ where: { categoryName: MIGRATION_SCOPE_CATEGORY, isActive: true }, select: { id, name } })`, montar `packageIdByName` e chamar `migrationScopeLines`. Acrescentar as linhas em `items`, os nomes em `unmapped` (mesmo formato `{ source, quantity: 1 }` de `AEUnmappedLine`) e `MIGRATION_SCOPE_CATEGORY` em `modules`.
- [ ] **Step 2:** depois de `createEstimateVersion`, gravar a cópia: ler `data` da versão criada, adicionar `[AE_MIGRATION_DATA_KEY]: writeAeMigrationCopy({ estimateId, version, discovery })` e atualizar a versão (`prisma.projectVersion.update`). Sem migração, nada muda.
- [ ] **Step 3:** verificação manual (browser, como SC): estimativa do AE com migração (delta + CSAT) → "levar para Estimativa" em **projeto novo** e em **projeto existente** → módulo marcado, linhas técnica (0h), delta (2h), CSAT (4h); estimativa sem migração → nenhuma linha do módulo.
- [ ] **Step 4:** commit `feat(ae): leva a migração para o escopo no "levar para Estimativa"`.

### Task 4: Resumo do discovery e aviso no editor de escopo

**Files:**
- Modify: `app/sc/project/[id]/ProjectEditorClient.tsx` (perto dos avisos de status, ~linha 2624)
- Modify: `app/i18n/locales/{pt,en,es}/common.json`

**Interfaces:**
- Consumes: Task 1 (`readAeMigrationCopy`, `isMigrationHoursMissing`, `MIGRATION_SCOPE_ITEMS.technical`), `MigrationSummary` sem props de avaliação (Task 5).

- [ ] **Step 1:** `const aeMigration = readAeMigrationCopy(formData)`; quando houver, renderizar `<MigrationSummary migration={aeMigration.discovery} />` com uma linha de origem `t('editor.migrationFromAE', { version, id })`.
- [ ] **Step 2:** id da linha técnica pela lista de itens já carregada no editor (nome = `MIGRATION_SCOPE_ITEMS.technical`); se `isMigrationHoursMissing(formData, id)`, aviso âmbar no mesmo estilo de `editor.legacyTotalMismatch` com `t('editor.migrationHoursMissing')`.
- [ ] **Step 3:** i18n: `editor.migrationFromAE` (pt "Discovery da Calculadora AE (V{{version}}, #{{id}})"; en "Discovery from the AE Calculator (V{{version}}, #{{id}})"; es "Discovery de la Calculadora AE (V{{version}}, #{{id}})") e `editor.migrationHoursMissing` (pt "Migração sem horas: preencha o total na linha \"Migração de dados: estimativa técnica\" (ajuste manual)."; en "Migration without hours: fill in the total on the \"Data migration: technical estimate\" line (manual adjustment)."; es "Migración sin horas: complete el total en la línea \"Migración de datos: estimación técnica\" (ajuste manual).").
- [ ] **Step 4:** verificação manual (browser, SC e DEV, pt/en/es, claro/escuro): resumo aparece; aviso some ao preencher o ajuste manual; salvar nova versão mantém o resumo; o total da versão inclui as horas.
- [ ] **Step 5:** commit `feat(sc): resumo do discovery e aviso de horas no escopo`.

### Task 5: Remove a avaliação separada

**Files:**
- Delete: `app/migrations/` (página, `[id]/page.tsx`, `[id]/MigrationAssessmentForm.tsx`, `actions.ts`), `lib/migration-server.ts`
- Modify: `lib/migration.ts` (remove `canAssessMigration`, `MIGRATION_COMPLEXITY*`, `suggestMigrationComplexity`, `migrationTotalHours`, `normalizeAssessment`, `MigrationAssessmentInput`, `MigrationQueueStatus`, `migrationQueueStatus`, `isMigrationVisibleInScope`, `MigrationListItem`, `toMigrationListItem`, `MIGRATION_CUSTOM_FIELDS_THRESHOLD` se ficar sem uso) e os testes deles
- Modify: `components/MigrationSummary.tsx` (só `migration`; sem selo de status, linha de avaliação, fator sugerido e botão)
- Modify: `app/ae/[id]/page.tsx`, `app/ae/[id]/AEViewClient.tsx` (sem `migrationAssessment` e `assessHref`)
- Restore: `app/sc/page.tsx`, `app/sc/ProjectDashboardClient.tsx` para a versão de `19789ad`
- Modify: i18n pt/en/es (remove chaves sem uso; conferir com o script de paridade)

- [ ] **Step 1:** remover/restaurar; `npx tsc --noEmit` → 55 erros (os da base); `npm test` → verde.
- [ ] **Step 2:** `grep -rn "MigrationAssessment\|/migrations\|canAssessMigration" app components lib` → nada.
- [ ] **Step 3:** commit único com a Task 2: `refactor(migration): troca a avaliação separada pelo módulo do escopo`.

### Task 6: Verificação final

- [ ] `npm run build` com a `DATABASE_URL` local → ok, "No pending migrations".
- [ ] Fluxo ponta a ponta no browser (AE → SC → DEV), pt/en/es, claro/escuro, incluindo os itens da Review Focus.
- [ ] Atualizar o roteiro de testes para o usuário.
