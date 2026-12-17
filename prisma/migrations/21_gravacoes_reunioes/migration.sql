-- Gravações de reuniões (/gravacoes): só cria uma tabela nova; nada existente muda.
CREATE TABLE "meeting_recordings" (
    "id" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "products" TEXT[],
    "description" TEXT,
    "driveUrl" TEXT NOT NULL,
    "driveFileId" TEXT NOT NULL,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    CONSTRAINT "meeting_recordings_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "meeting_recordings_deletedAt_createdAt_idx" ON "meeting_recordings"("deletedAt", "createdAt");
