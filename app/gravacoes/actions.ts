'use server';

/**
 * Gravações de reuniões: criar, editar e excluir — só com nível Total na área
 * `recordings`. Excluir é só na tela (deletedAt); o vídeo continua no Drive.
 */
import { revalidatePath } from 'next/cache';
import prisma from '@/lib/prisma';
import { cleanRecordingInput, type RecordingInput } from '@/lib/recordings';
import { requireRecordingsUser } from '@/lib/recordings-server';

type Result = { ok: true; id: string } | { ok: false; error: string };

export async function saveRecordingAction(id: string | null, input: RecordingInput): Promise<Result> {
  try {
    const u = await requireRecordingsUser('escrita');
    const parsed = cleanRecordingInput(input);
    if (parsed.ok === false) return { ok: false, error: (parsed as { error: string }).error };
    if (id) {
      const existing = await prisma.meetingRecording.findFirst({ where: { id: String(id), deletedAt: null }, select: { id: true } });
      if (!existing) return { ok: false, error: 'not_found' };
      await prisma.meetingRecording.update({ where: { id: existing.id }, data: parsed.value });
      revalidatePath('/gravacoes');
      return { ok: true, id: existing.id };
    }
    const row = await prisma.meetingRecording.create({ data: { ...parsed.value, createdBy: u.id } });
    revalidatePath('/gravacoes');
    return { ok: true, id: row.id };
  } catch (error: any) {
    if (error?.message === 'forbidden') return { ok: false, error: 'forbidden' };
    console.error('[gravacoes] falha ao salvar:', error);
    return { ok: false, error: 'generic' };
  }
}

export async function deleteRecordingAction(id: string): Promise<Result> {
  try {
    await requireRecordingsUser('escrita');
    const res = await prisma.meetingRecording.updateMany({
      where: { id: String(id), deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (!res.count) return { ok: false, error: 'not_found' };
    revalidatePath('/gravacoes');
    return { ok: true, id: String(id) };
  } catch (error: any) {
    if (error?.message === 'forbidden') return { ok: false, error: 'forbidden' };
    console.error('[gravacoes] falha ao excluir:', error);
    return { ok: false, error: 'generic' };
  }
}
