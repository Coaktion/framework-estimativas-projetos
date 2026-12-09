'use client';
/**
 * Resumo do discovery de migração (somente leitura). Aparece na estimativa do
 * AE (/ae/[id]) e no escopo do SC, para o SC e o Dev cotarem a migração.
 */
import { useTranslation } from 'react-i18next';
import { Database, ExternalLink } from 'lucide-react';
import {
  MIGRATION_GUIDE_LANGUAGE_NAME_KEY,
  MIGRATION_GUIDE_LANGUAGES,
  migrationGuideFor,
  migrationGuideLanguage,
  migrationHasAttachments,
  migrationHasCustomFields,
  migrationHasMessages,
  migrationPlatform,
  missingMigrationFields,
  normalizeMigration,
} from '@/lib/migration';

type Props = {
  migration: unknown;
  /** Linha de origem abaixo do título (ex.: de qual estimativa do AE veio). */
  subtitle?: string;
};

/** Linha do resumo que só aparece quando a pergunta se aplica às entidades marcadas. */
function optionalRow(show: boolean, label: string, value: string): [string, string][] {
  return show ? [[label, value]] : [];
}

export default function MigrationSummary({ migration, subtitle }: Props) {
  const { t, i18n } = useTranslation();
  const m = normalizeMigration(migration);
  if (!m.enabled) return null;

  const platform = migrationPlatform(m.platform);
  const guide = migrationGuideFor(m.platform);
  const missing = missingMigrationFields(m);
  const fmt = (v: number | null, unit = '') =>
    v === null ? '—' : `${v.toLocaleString(i18n.language)}${unit}`;

  const rows: [string, string][] = [
    [
      t('migration.fields.platform'),
      platform
        ? m.platform === 'other'
          ? `${t(`migration.platforms.${platform.key}`)}: ${m.platformOther || '—'}`
          : t(`migration.platforms.${platform.key}`)
        : '—',
    ],
    [t('migration.fields.access'), t(`migration.access.${m.access}`)],
    [
      t('migration.fields.entities'),
      m.entities.map((e) => t(`migration.entities.${e}`)).join(', ') || '—',
    ],
    ...(m.entities.includes('tickets')
      ? [[t('migration.fields.tickets'), fmt(m.tickets)] as [string, string]]
      : []),
    ...(m.entities.includes('users')
      ? [[t('migration.fields.users'), fmt(m.users)] as [string, string]]
      : []),
    ...(m.entities.includes('organizations')
      ? [[t('migration.fields.organizations'), fmt(m.organizations)] as [string, string]]
      : []),
    ...(m.entities.includes('articles')
      ? [[t('migration.fields.articles'), fmt(m.articles)] as [string, string]]
      : []),
    [t('migration.fields.period'), m.period || '—'],
    ...optionalRow(
      migrationHasCustomFields(m.entities),
      t('migration.fields.customFields'),
      fmt(m.customFields),
    ),
    ...optionalRow(
      migrationHasAttachments(m.entities),
      t('migration.summary.attachments'),
      m.hasAttachments === null
        ? '—'
        : m.hasAttachments
          ? fmt(m.attachmentsGb, ' GB')
          : t('common.no'),
    ),
    ...optionalRow(
      migrationHasMessages(m.entities),
      t('migration.summary.conversations'),
      m.migratesConversations
        ? t('migration.summary.conversationsYes', { avg: fmt(m.avgMessagesPerTicket) })
        : t('common.no'),
    ),
    [
      t('migration.fields.dataQuality'),
      m.dataQuality ? t(`migration.dataQuality.${m.dataQuality}`) : '—',
    ],
    [t('migration.fields.testCycles'), fmt(m.testCycles)],
    [t('migration.fields.needsDelta'), m.needsDelta ? t('common.yes') : t('common.no')],
    [
      t('migration.summary.extras'),
      m.exceptions.map((x) => t(`migration.exceptions.${x}`)).join(', ') || '—',
    ],
    [t('migration.fields.guideStatus'), t(`migration.guideStatus.${m.guideStatus}`)],
  ];

  return (
    <div className="bg-white rounded-3xl border border-slate-200 p-8 shadow-xl shadow-slate-200/50 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-50 pb-4">
        <div className="flex items-center gap-3">
          <div className="bg-brand-primary/10 p-2.5 rounded-2xl text-brand-primary">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-brand-dark tracking-tight">
              {t('migration.sectionTitle')}
            </h2>
            {subtitle && <p className="text-caption text-slate-400">{subtitle}</p>}
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 border-b border-slate-50 pb-2">
            <dt className="text-caption text-slate-400">{k}</dt>
            <dd className="text-caption font-bold text-brand-dark text-right">{v}</dd>
          </div>
        ))}
      </dl>

      {m.notes && (
        <div className="space-y-1">
          <p className="text-caption text-slate-400">{t('migration.fields.notes')}</p>
          <p className="text-caption text-brand-dark whitespace-pre-wrap">{m.notes}</p>
        </div>
      )}

      {missing.length > 0 && (
        <p className="text-caption p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30">
          {t('migration.missing', {
            fields: missing.map((k) => t(`migration.fields.${k}`)).join(', '),
          })}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {guide && (
          <span className="inline-flex flex-wrap items-center gap-3 text-caption">
            <span className="text-slate-500">
              {guide[migrationGuideLanguage(i18n.language)].title}
            </span>
            {MIGRATION_GUIDE_LANGUAGES.map((lang) => (
              <a
                key={lang}
                href={guide[lang].url}
                target="_blank"
                rel="noopener noreferrer"
                title={t('migration.guideLanguageHint', {
                  lang: t(MIGRATION_GUIDE_LANGUAGE_NAME_KEY[lang]),
                })}
                className="inline-flex items-center gap-1 font-medium text-brand-primary hover:opacity-80"
              >
                {lang.toUpperCase()} <ExternalLink className="w-3 h-3" />
              </a>
            ))}
          </span>
        )}
      </div>
    </div>
  );
}
