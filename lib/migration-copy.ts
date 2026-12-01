import { AE_MIGRATION_DATA_KEY, writeAeMigrationCopy, type AeMigrationCopy } from './migration';

/** Onde o `data` (JSON em texto) da versão do escopo é lido e gravado. */
export interface VersionDataStore {
  read(versionId: number): Promise<string | null | undefined>;
  write(versionId: number, data: string): Promise<void>;
}

/**
 * Grava, no `data` da versão, a cópia do discovery do AE preservando as demais
 * chaves. Lança se o `data` existente estiver ilegível, para não sobrescrevê-lo.
 */
export async function attachAeMigrationCopy(
  store: VersionDataStore,
  versionId: number,
  copy: AeMigrationCopy,
): Promise<void> {
  const raw = await store.read(versionId);
  const data = parseObject(raw);
  if (!data) throw new Error('dados da versão ilegíveis');
  data[AE_MIGRATION_DATA_KEY] = writeAeMigrationCopy(copy);
  await store.write(versionId, JSON.stringify(data));
}

function parseObject(raw: string | null | undefined): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw ?? '');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
