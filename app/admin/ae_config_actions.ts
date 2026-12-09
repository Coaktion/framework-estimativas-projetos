'use server';

import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getServerT } from "@/app/i18n/server";
import { DEFAULT_AE_CONFIG, applyTrainingTiers, normalizeAEConfig, suggestBindings, syncBoundNumbers, validateAEConfig, type AEConfigIssue } from "@/lib/ae-config";
import { getAeLibrary, getAeTrainingTiers } from "@/lib/ae-config-server";
import { recordAdminChange } from "@/lib/admin-audit";

type SaveResult =
  | { success: true; id: number }
  | { success: false; error: string; issues?: AEConfigIssue[] };

/**
 * Salva uma nova versão da configuração da Calculadora AE (números, fórmulas
 * e vínculos com a biblioteca). Nunca altera uma versão existente: estimativas
 * já salvas guardam o id da configuração com que foram calculadas.
 */
export async function saveAeConfigAction(raw: any, note?: string, resetToFactory = false): Promise<SaveResult> {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!user || !user.isAdmin) return { success: false, error: getServerT()('errors.notAuthorized') };

  const library = await getAeLibrary();
  // Padrão de fábrica continua governado pela biblioteca: vínculos sugeridos por nome.
  const source = resetToFactory ? { ...DEFAULT_AE_CONFIG, bindings: suggestBindings(library) } : raw;
  // As horas vinculadas são gravadas com o valor atual da biblioteca (reserva
  // em dia caso o item deixe de existir).
  // Treinamento por nível: valores dos níveis da estimativa no momento (reserva).
  const config = syncBoundNumbers(applyTrainingTiers(normalizeAEConfig(source), library, await getAeTrainingTiers()), library);
  const issues = validateAEConfig(config);
  if (issues.length) {
    return { success: false, error: getServerT()('aeConfig.invalidConfig'), issues };
  }

  try {
    const row = await prisma.aeConfig.create({
      data: {
        data: JSON.stringify(config),
        note: String(note || '').trim().slice(0, 300) || null,
        createdBy: user.id ? parseInt(user.id) : null,
      },
    });
    await recordAdminChange({
      userId: user.id ? parseInt(user.id) : null,
      area: 'aeCalculator',
      action: resetToFactory ? 'reset' : 'save',
      summary: `Calculadora AE: versão #${row.id} salva${resetToFactory ? ' (padrão de fábrica)' : ''}${row.note ? ` — ${row.note}` : ''}`,
      details: { id: row.id },
    });
    revalidatePath('/admin');
    revalidatePath('/ae');
    return { success: true, id: row.id };
  } catch (error: any) {
    console.error('[ae-config] erro ao salvar:', error);
    return { success: false, error: `${getServerT()('aeConfig.saveFailed')}: ${error?.message || String(error)}` };
  }
}
