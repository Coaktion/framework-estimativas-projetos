-- Módulo "Migração de dados" na biblioteca do framework: a cotação de migração
-- é feita no escopo do SC, como qualquer outro módulo. O "levar para Estimativa"
-- marca o módulo e cria as linhas a partir do discovery do AE (lib/migration.ts,
-- MIGRATION_SCOPE_ITEMS: os nomes abaixo precisam ser os mesmos).
-- Idempotente: não altera nada que já exista com o mesmo nome.

-- A skill existe nas bases criadas pela seed; num banco novo a seed roda depois.
INSERT INTO "Skill" ("name", "nameEn", "nameEs")
VALUES ('Desenvolvimento', 'Development', 'Desarrollo')
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "Category" ("name", "displayName", "displayNameEn", "displayNameEs", "displayOrder", "implementationPhase")
VALUES ('Migração de dados', 'Migração de dados', 'Data migration', 'Migración de datos', 900, 'SETUP')
ON CONFLICT ("name") DO NOTHING;

-- Horas de Desenvolvimento sem DRN (SD_DRN_DEVOPS_PERCENT). A estimativa técnica
-- entra com 0h: o SC ou o Dev preenche o total pelo ajuste manual da linha.
INSERT INTO "Package" ("name", "nameEn", "nameEs", "hours", "categoryName", "skillName", "excludedFromVariables")
VALUES
  ('Migração de dados: estimativa técnica', 'Data migration: technical estimate', 'Migración de datos: estimación técnica', 0, 'Migração de dados', 'Desenvolvimento', '["SD_DRN_DEVOPS_PERCENT"]'),
  ('Migração: carga delta no go-live', 'Migration: go-live delta load', 'Migración: carga delta en el go-live', 2, 'Migração de dados', 'Desenvolvimento', '["SD_DRN_DEVOPS_PERCENT"]')
ON CONFLICT ("name") DO NOTHING;
