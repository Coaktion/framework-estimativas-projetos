# Migração de dados dentro do escopo de estimativa do SC

Data: 2026-11-30 · Branch: `feature/ae-modulo-migracao` · Status: aprovado e implementado

## Intenção e porquê

A cotação de uma migração de dados precisa acontecer **dentro do escopo de estimativa do SC**
(tela Estimativas, `/sc`), e não numa etapa à parte. Hoje a branch tem uma tela própria de
avaliação (`/migrations/[id]`, horas-base × fator + adicionais, gravada em
`MigrationAssessment`). Isso quebra o fluxo do SC: ele estima o setup Zendesk num lugar e a
migração em outro, com dois totais. Um mesmo cliente pode ter **setup Zendesk e migração
juntos**, e isso tem que sair numa estimativa só.

Na prática, o Dev passa ao SC **um total de horas** de migração, e o SC trabalha com esse
montante. Não há interesse, por ora, em pulverizar as horas por tipo de carga. Mas o desenho
precisa permitir isso no futuro sem mudar código.

## Metas

1. **O lado do AE continua como está.** O AE preenche o discovery de migração na Calculadora
   (plataforma, guias de levantamento PT/EN, volumetria, perguntas, exceções e observações).
   A estimativa com migração continua "Requer SC".
2. **O SC leva a migração para o escopo.** No botão "levar para Estimativa" que já existe na
   estimativa do AE (`AEToEstimateButton` → `createEstimateFromAEAction`), a versão de escopo
   criada já traz o módulo **"Migração de dados"** marcado, com as linhas da tabela abaixo.
3. **O SC e o Dev veem tudo o que o AE informou**, dentro do escopo: o resumo completo do
   discovery (o mesmo conteúdo do `MigrationSummary` de hoje, sem a parte de avaliação).
4. **Um total só.** As horas de migração entram no total da versão, no GP, discovery e
   validação, no PDF/Excel e nos demais lugares onde o escopo já aparece, sem tratamento especial.

## Não-metas

- Detalhar as horas da migração por tipo de carga (tickets, usuários, anexos…).
- Mudar a Calculadora do AE (campos, regras de visibilidade, guias, "Requer SC").
- Levar o discovery de migração para o prompt de escopo técnico ou para o PDF nesta entrega.
- Calcular horas automaticamente a partir da volumetria.

## Anti-metas

- O SC ter que sair do editor de escopo para cotar a migração.
- A migração ter mecânica própria dentro do editor (fórmula, fator), diferente dos outros módulos.
- Perder o discovery do AE ao salvar uma nova versão do escopo.

## Abordagens consideradas

| | Abordagem | Trade-off |
|---|---|---|
| **A (escolhida)** | **Migração como módulo da biblioteca.** Categoria "Migração de dados" com poucos itens. O "levar para Estimativa" marca o módulo e preenche as quantidades. | O SC trabalha como em qualquer módulo e tudo entra no total e nas exportações sem código novo. Exige cadastrar o módulo uma vez. |
| B | Bloco "Migração" próprio no editor, com horas-base × fator + adicionais. | Mecânica diferente do resto do escopo (o que quebra o fluxo); mexe no editor de 4.500 linhas, no cálculo de paridade e nas exportações. |
| C | Só itens personalizados criados no "levar para Estimativa". | Sem cadastro, mas cada SC chuta as horas, sem padrão. |

O usuário escolheu A e simplificou os itens: em vez de itens por tipo de carga, um item de
total e um item para a carga delta. (Revisão de 2026-11-30: os itens de exceção saíram do módulo; as
exceções ficam só no discovery que o SC vê no escopo.)

## O módulo "Migração de dados"

Categoria raiz na biblioteca (`Category`):

- `name`: `Migração de dados` · `displayNameEn`: `Data migration` · `displayNameEs`: `Migración de datos`
- `implementationPhase`: `SETUP` · sem restrição de plano.

Itens (`Package`). Skill: `Desenvolvimento` (é o Dev quem executa a migração), **sem DRN**:
todos os itens do módulo têm `excludedFromVariables = ["SD_DRN_DEVOPS_PERCENT"]`
(decisão do usuário). Consequências que continuam valendo, por serem do cálculo de qualquer
hora de Desenvolvimento: as horas ligam as "Premissas de Desenvolvimento" no texto do escopo
e, num escopo sem Solution Design, o discovery calculado passa a aparecer em Solution Design
(`discoveryMode = 'dev'`). GP, discovery e validação incidem normalmente.

| Item (pt / en / es) | Horas unitárias | Quantidade no "levar para Estimativa" |
|---|---|---|
| Migração de dados: estimativa técnica / Data migration: technical estimate / Migración de datos: estimación técnica | **0** | 1, sempre que há migração. O SC ou o Dev preenche o total pelo **ajuste manual** da linha. |
| Migração: carga delta no go-live / Migration: go-live delta load / Migración: carga delta en el go-live | **2** | 1, se o AE marcou delta |

As horas da delta (2h) são editáveis: no Admin, para todos os escopos
futuros, e no ajuste manual da linha, caso a caso. Os textos de escopo incluído/excluído dos
itens ficam vazios (o SC preenche no Admin se quiser).

**Como o módulo chega à produção:** por uma migration do Prisma que insere a categoria e os
itens (idempotente, `ON CONFLICT (name) DO NOTHING`). A mesma migration garante a skill
`Desenvolvimento` em `Skill` (também `ON CONFLICT DO NOTHING`), porque num banco novo as skills
só entram depois, pela seed, e o item a referencia (decisão do implementador). Assim ele existe em produção no deploy,
sem passo manual. Num banco criado do zero, o Prisma aplica as pastas em ordem alfabética
(`18_…` antes de `2_…`) e a criação já falha antes, em `15_radar_melhorias` (problema que existe
na main); renomear as migrations fica para um trabalho separado. A migration 18 atual
(`18_migration_assessments`, que cria `MigrationAssessment`) nunca foi para produção: ela é
**substituída** por essa migration de dados, com nome novo.

**Como o código acha os itens:** por nome, como `lib/ae-to-framework.ts` já faz com canais e
treinamentos. Item que não existir (renomeado ou desativado no Admin) vai para a lista
`unmapped` que a tela do "levar para Estimativa" já mostra, sem quebrar a conversão.

## O discovery do AE dentro do escopo

- No "levar para Estimativa", a versão criada grava uma cópia do discovery normalizado
  (`normalizeMigration`) e o id/versão da estimativa do AE em chaves próprias do `data` da
  versão (string JSON, como `marketplace_apps`). O editor preserva chaves desconhecidas ao
  salvar (`mergedFormData = { ...formData }`), então a cópia sobrevive a novas versões.
- O editor de escopo mostra o **resumo do discovery** quando a versão tem essa cópia. É o mesmo
  componente `MigrationSummary`, sem status de avaliação, sem fator sugerido e sem botão
  "Estimar". O Dev, que já acessa Estimativas, vê o mesmo resumo.
- É uma **cópia**: se o AE gerar uma nova versão da estimativa dele, o SC leva de novo para o
  escopo (como já acontece com o resto da Calculadora).

## Aviso de horas em aberto

O item "estimativa técnica" entra com 0h até o SC ou o Dev preencher o total. **Só o editor
avisa** (decisão do usuário): quando o módulo "Migração de dados" está marcado e a linha da
estimativa técnica não tem ajuste manual com valor maior que zero, o editor mostra um aviso
âmbar ("Migração sem horas: preencha o total da estimativa técnica"), visível ao abrir o escopo
e lembrado ao salvar, **sem bloquear** o salvamento. A tela Estimativas não muda: a passagem SC → Dev
acontece fora da ferramenta.

## O que sai da branch

- Tabela e modelo `MigrationAssessment` e a migration 18 atual.
- Tela de avaliação `/migrations/[id]`, o formulário, a action e o redirecionamento `/migrations`.
- As linhas de migração na tela Estimativas (`/sc`) e o que existe só para elas
  (`migrationQueueStatus`, `isMigrationVisibleInScope`, `toMigrationListItem`, `listMigrationItems`).
- Fator de complexidade e fórmula (`suggestMigrationComplexity`, `MIGRATION_COMPLEXITY*`,
  `migrationTotalHours`, `normalizeAssessment`, `canAssessMigration`).
- Na estimativa do AE (`/ae/[id]`): o selo "Aguardando estimativa / Xh estimadas", a linha da
  avaliação e o botão "Estimar". O resumo do discovery continua.
- Chaves i18n que ficarem sem uso.

## O que fica

- Tudo do lado do AE: seção da Calculadora, máscara, sim/não por entidade, guias PT/EN,
  exceções, "Requer SC" (`needsSCWithMigration`).
- `MigrationSummary` (só leitura) na estimativa do AE e no escopo.

## Restrições

- Stack e padrões do repositório (Next 14, React 18, TS, Prisma, node:test, i18n pt/en/es,
  tema claro e escuro).
- O cálculo do editor e o de `lib/framework-estimate.ts` precisam continuar iguais
  (`scripts/framework-parity.ts`). Como a migração vira itens comuns, nenhuma regra nova de
  cálculo é necessária.
- Mudança de schema (remover `MigrationAssessment`, inserir o módulo) só com aprovação, e já
  aprovada neste desenho se ele for aprovado.

## Testes

- Tier A: a função pura que transforma o discovery em linhas do escopo (quais itens, que
  quantidades, o que fica em `unmapped`), e a leitura e escrita da cópia do discovery.
- Tier C: editor e telas, validados no browser como AE, SC e DEV, em pt/en/es e nos dois temas.
- Validação manual do fluxo completo: AE com migração → "levar para Estimativa" (novo projeto e
  projeto existente) → módulo marcado, linhas certas, resumo visível → SC preenche o total →
  total da versão inclui a migração → nova versão mantém o resumo.

## Fora do repositório

O Playbook do AE (Google Doc) descreve o fluxo antigo (menu Migrações, fórmula e fator) e
precisa ser atualizado depois desta entrega.

## Deixado para quem implementa

- Onde exatamente o resumo do discovery aparece no editor (topo da página ou dentro do card do
  módulo), desde que fique visível sem trocar de tela.
- Nome das chaves da cópia no `data` da versão.
- Nome da nova migration do Prisma. Atenção: o Prisma aplica as pastas em ordem alfabética
  (`18_…` roda antes de `1_…` num banco novo; problema que já existe na main). A migration só
  usa tabelas criadas em `0_init`, então a ordem não a quebra.
