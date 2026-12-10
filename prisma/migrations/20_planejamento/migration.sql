-- Pre Sales Ops › Planejamento: kanban de iniciativas internas do time
CREATE TABLE "psops_planejamento" (
    "id" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "descricao" TEXT,
    "categoria" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BACKLOG',
    "responsavelId" TEXT,
    "criadoPor" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,
    "concluidoEm" TIMESTAMP(3),
    CONSTRAINT "psops_planejamento_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "psops_planejamento_status_idx" ON "psops_planejamento"("status");
CREATE INDEX "psops_planejamento_responsavelId_idx" ON "psops_planejamento"("responsavelId");
