-- Estimativas: opção "outros só podem clonar" em projetos públicos.
-- Só ACRESCENTA uma coluna com padrão true: todo projeto existente continua
-- colaborativo como hoje, e o código em produção (que não conhece a coluna)
-- segue funcionando no mesmo banco.
ALTER TABLE "Project" ADD COLUMN "othersCanEdit" BOOLEAN NOT NULL DEFAULT true;
