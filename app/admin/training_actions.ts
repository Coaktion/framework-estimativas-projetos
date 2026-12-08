'use server';

/**
 * Admin › Biblioteca › Treinamentos: horas de cada item nos níveis Enablement
 * e Ownership, horas padrão do Handover, e incluir/tirar itens dos níveis.
 *
 * A configuração mora em app_settings (`training_tiers`). Tirar um item dos
 * níveis NÃO apaga o item da biblioteca: o main (mesmo banco) ainda usa os
 * treinamentos como itens comuns. Item novo é criado na categoria de
 * treinamento, com skill e tags de não incidência dos itens que já existem.
 */
import { getServerSession } from 'next-auth';
import { revalidatePath } from 'next/cache';
import prisma from '@/lib/prisma';
import { authOptions } from '@/lib/auth';
import { recordAdminChange } from '@/lib/admin-audit';
import { loadFrameworkCatalog } from '@/lib/framework-catalog';
import {
  TRAINING_TIERS_SETTING_KEY, normalizeTrainingModule, normalizeTrainingTiers, trainingCategoriesOf, trainingPackagesOf,
  type TrainingAudience, type TrainingTiersConfig,
} from '@/lib/training-tiers';

async function requireAdmin() {
  const session: any = await getServerSession(authOptions);
  if (!session?.user?.isAdmin) throw new Error('forbidden');
  return Number(session.user.id) || null;
}

export interface NewTrainingItemInput {
  name: string;
  nameEn?: string;
  nameEs?: string;
  module: string;
  audience: TrainingAudience;
  enablement: number | null;
  ownership: number | null;
}

export interface SaveTrainingTiersInput {
  config: TrainingTiersConfig;
  newItems?: NewTrainingItemInput[];
}

export type TrainingLibraryItem = { id: number; name: string; nameEn: string; nameEs: string };

const fmt = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${n}h`);

export async function saveTrainingTiersAction(
  input: SaveTrainingTiersInput,
): Promise<{ ok: true; config: TrainingTiersConfig; library: TrainingLibraryItem[] } | { ok: false; error: string }> {
  try {
    const adminId = await requireAdmin();
    const catalog = await loadFrameworkCatalog();
    const before = catalog.trainingTiers || null;
    const trainingCategory = trainingCategoriesOf(catalog)[0];
    if (!trainingCategory) return { ok: false, error: 'no_training_category' };

    const config = normalizeTrainingTiers(input.config) || { v: 1 as const, handover: { admin: 2, agent: 1 }, items: [] };
    const trainingIds = new Set(trainingPackagesOf(catalog).map((p: any) => Number(p.id)));
    // Só itens ativos da categoria de treinamento entram nos níveis.
    config.items = config.items.filter((i) => trainingIds.has(i.packageId));

    // Itens novos: criados na categoria de treinamento, copiando skill, tags
    // e plano mínimo de um item do mesmo módulo (ou de qualquer treinamento).
    const created: string[] = [];
    const library = trainingPackagesOf(catalog);
    for (const raw of input.newItems || []) {
      const name = String(raw?.name || '').trim().slice(0, 120);
      if (!name) continue;
      const exists = await prisma.package.findUnique({ where: { name } });
      if (exists) return { ok: false, error: `duplicate:${name}` };
      const module = normalizeTrainingModule(raw.module);
      const sameModule = config.items.find((i) => i.module === module);
      const ref = library.find((p: any) => Number(p.id) === sameModule?.packageId) || library[0] || null;
      const enablement = raw.enablement === null || raw.enablement === undefined ? null : Math.max(0, Number(raw.enablement) || 0);
      const ownership = raw.ownership === null || raw.ownership === undefined ? null : Math.max(0, Number(raw.ownership) || 0);
      const pkg = await prisma.package.create({
        data: {
          name,
          nameEn: String(raw.nameEn || '').trim().slice(0, 120),
          nameEs: String(raw.nameEs || '').trim().slice(0, 120),
          // Hora da biblioteca (o main usa): a maior dos níveis.
          hours: Math.max(ownership ?? 0, enablement ?? 0),
          categoryName: trainingCategory,
          skillName: ref?.skillName || null,
          excludedFromVariables: ref?.excludedFromVariables || '["DISCOVERY_STANDARD","VALIDATION_STANDARD"]',
          minPlanCS: sameModule ? ref?.minPlanCS || '' : '',
          minPlanES: sameModule ? ref?.minPlanES || '' : '',
          isActive: true,
        },
      });
      config.items.push({ packageId: pkg.id, module, audience: raw.audience === 'agent' ? 'agent' : 'admin', enablement, ownership });
      created.push(name);
    }

    await prisma.appSetting.upsert({
      where: { key: TRAINING_TIERS_SETTING_KEY },
      create: { key: TRAINING_TIERS_SETTING_KEY, value: config as any, updatedBy: adminId },
      update: { value: config as any, updatedBy: adminId },
    });

    // Registro do que mudou, em português (como as demais alterações do painel).
    const nameOf = (id: number) => String(library.find((p: any) => Number(p.id) === id)?.name || `#${id}`);
    const changes: string[] = [];
    if (before) {
      (['admin', 'agent'] as const).forEach((a) => {
        if (before.handover[a] !== config.handover[a]) changes.push(`Handover ${a === 'admin' ? 'admin' : 'agente'}: ${fmt(before.handover[a])} → ${fmt(config.handover[a])}`);
      });
      config.items.forEach((item) => {
        const prev = before.items.find((i) => i.packageId === item.packageId);
        if (!prev) {
          if (!created.includes(nameOf(item.packageId))) changes.push(`incluído: ${nameOf(item.packageId)}`);
          return;
        }
        const diffs: string[] = [];
        if (prev.enablement !== item.enablement) diffs.push(`Enablement ${fmt(prev.enablement)} → ${fmt(item.enablement)}`);
        if (prev.ownership !== item.ownership) diffs.push(`Ownership ${fmt(prev.ownership)} → ${fmt(item.ownership)}`);
        if (prev.module !== item.module) diffs.push(`módulo ${prev.module} → ${item.module}`);
        if (prev.audience !== item.audience) diffs.push(`público ${prev.audience} → ${item.audience}`);
        if (diffs.length) changes.push(`${nameOf(item.packageId)}: ${diffs.join(', ')}`);
      });
      before.items.forEach((prev) => {
        if (!config.items.some((i) => i.packageId === prev.packageId)) changes.push(`retirado dos níveis: ${nameOf(prev.packageId)}`);
      });
    }
    created.forEach((n) => changes.push(`item novo: ${n}`));
    await recordAdminChange({
      userId: adminId,
      area: 'trainingTiers',
      action: 'update',
      summary: `Níveis de treinamento${changes.length ? ` — ${changes.join('; ')}` : ''}`,
      details: { items: config.items.length, created },
    });

    revalidatePath('/admin');
    revalidatePath('/sc');
    revalidatePath('/ae');
    const fresh = await loadFrameworkCatalog();
    return {
      ok: true,
      config: fresh.trainingTiers || config,
      library: trainingPackagesOf(fresh).map((p: any) => ({ id: Number(p.id), name: String(p.name || ''), nameEn: String(p.nameEn || ''), nameEs: String(p.nameEs || '') })),
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
