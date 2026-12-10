import { getServerT } from '@/app/i18n/server';
import { Planejamento } from '@/components/psops/Planejamento';

export const dynamic = 'force-dynamic';

export default async function PaginaPlanejamento() {
  const t = getServerT();

  // Mesma largura e cabeçalho do Radar: o kanban tem três colunas densas.
  return (
    <div className="psops relative left-1/2 w-[min(1600px,calc(100vw-3rem))] -translate-x-1/2 space-y-8">
      <div className="space-y-2">
        <h1 className="font-heading text-page leading-none text-brand-dark dark:text-[color:var(--text-main)]">
          <span className="text-brand-primary dark:text-[color:var(--primary)]">{t('psops.planejamento.titulo')}</span>
        </h1>
        <p className="text-label font-medium text-slate-500 dark:text-[color:var(--text-muted)]">
          {t('psops.planejamento.subtitulo')}
        </p>
      </div>
      <Planejamento />
    </div>
  );
}
