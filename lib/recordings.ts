/**
 * Gravações de reuniões (/gravacoes): regras puras (sem banco), usadas no
 * servidor e na tela. O vídeo fica no Google Drive do Workspace — o próprio
 * Google restringe quem assiste às contas da empresa.
 */

/** Produtos Zendesk que podem ser marcados numa gravação (nomes oficiais, iguais nos 3 idiomas). */
export const RECORDING_PRODUCTS = [
  'Support',
  'Messaging',
  'Help Center',
  'Community',
  'AI Agents',
  'Copilot',
  'Voice',
  'Analytics',
  'QA',
  'WFM',
  'ADPP',
  'Employee Service',
] as const;

export type RecordingProduct = (typeof RECORDING_PRODUCTS)[number];

const DRIVE_HOSTS = new Set(['drive.google.com', 'docs.google.com']);
const FILE_ID = /^[A-Za-z0-9_-]{10,}$/;

/**
 * Id do arquivo a partir de um link do Google Drive. Aceita os formatos
 * comuns: /file/d/<id>/view, /file/d/<id>/preview, open?id=<id>, uc?id=<id>.
 * Devolve null para qualquer outro host ou formato.
 */
export function driveFileIdFrom(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(String(rawUrl || '').trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !DRIVE_HOSTS.has(url.hostname)) return null;
  const fromPath = url.pathname.match(/\/file\/d\/([^/]+)/)?.[1];
  const id = fromPath || url.searchParams.get('id') || '';
  return FILE_ID.test(id) ? id : null;
}

/** URL do player embutido do Drive. */
export function drivePreviewUrl(fileId: string): string {
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
}

/** Link para abrir no Drive (nova aba). */
export function driveViewUrl(fileId: string): string {
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;
}

export type RecordingInput = {
  clientName: unknown;
  products: unknown;
  description?: unknown;
  driveUrl: unknown;
};

export type CleanRecording = {
  clientName: string;
  products: RecordingProduct[];
  description: string | null;
  driveUrl: string;
  driveFileId: string;
};

/** Valida e normaliza o formulário. Erros são códigos (a tela traduz). */
export function cleanRecordingInput(input: RecordingInput): { ok: true; value: CleanRecording } | { ok: false; error: string } {
  const clientName = String(input.clientName ?? '').trim().slice(0, 160);
  if (clientName.length < 2) return { ok: false, error: 'client_required' };
  const wanted = new Set(Array.isArray(input.products) ? input.products.map((p) => String(p)) : []);
  const products = RECORDING_PRODUCTS.filter((p) => wanted.has(p));
  if (!products.length) return { ok: false, error: 'products_required' };
  const description = String(input.description ?? '').trim().slice(0, 2000) || null;
  const driveUrl = String(input.driveUrl ?? '').trim();
  const driveFileId = driveFileIdFrom(driveUrl);
  if (!driveFileId) return { ok: false, error: 'drive_url_invalid' };
  return { ok: true, value: { clientName, products, description, driveUrl, driveFileId } };
}
