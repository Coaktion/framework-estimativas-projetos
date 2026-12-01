'use client';
/**
 * Seção "Migração de dados" da Calculadora AE: o discovery que o AE registra
 * para o time técnico estimar a migração (perguntas do Playbook do AE).
 *
 * Componente controlado: o estado vive no AEClient e é salvo em
 * `data.migration` junto com a estimativa. Nada aqui entra no total de horas
 * da Calculadora; as horas da migração vêm da avaliação do time técnico.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Database, ExternalLink, AlertTriangle, CheckCircle2 } from 'lucide-react';
import {
  MIGRATION_DATA_QUALITY,
  MIGRATION_ENTITIES,
  MIGRATION_EXCEPTIONS,
  MIGRATION_GUIDE_STATUS,
  MIGRATION_PLATFORMS,
  MIGRATION_GUIDE_LANGUAGE_NAME_KEY,
  MIGRATION_GUIDE_LANGUAGES,
  migrationGuideFor,
  migrationGuideLanguage,
  migrationHasAttachments,
  migrationHasCustomFields,
  migrationHasMessages,
  migrationPlaybookUrl,
  migrationPlatform,
  missingMigrationFields,
  type MigrationDiscovery,
} from '@/lib/migration';
import { formatNumberInput, parseNumberInput } from '@/lib/number-input';
import { useLanguage } from '@/components/LanguageProvider';

const inputClass =
  'w-full bg-slate-50 border border-slate-200 rounded-2xl px-6 py-4 text-body font-bold outline-none focus:ring-2 focus:ring-brand-primary transition-all';
const labelClass = 'text-label font-medium text-slate-400 ml-1';
const chip = (on: boolean) =>
  `px-4 py-2 rounded-xl border text-caption font-medium transition-all ${
    on
      ? 'bg-brand-primary border-brand-primary text-brand-ink shadow-lg'
      : 'bg-white border-slate-200 text-slate-400 hover:border-brand-primary/30'
  }`;

type Props = {
  value: MigrationDiscovery;
  onChange: (next: MigrationDiscovery) => void;
};

type MaskedNumberInputProps = {
  value: number | null;
  onChange: (next: number | null) => void;
  locale: string;
  decimals?: boolean;
};

/**
 * Enquanto o campo está em foco, mostra o texto como foi digitado (o cursor
 * não pula); ao sair, mostra o número formatado no idioma da tela.
 */
function MaskedNumberInput({ value, onChange, locale, decimals = false }: MaskedNumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const formatted = formatNumberInput(value, locale, { decimals });
  return (
    <input
      type="text"
      inputMode={decimals ? 'decimal' : 'numeric'}
      value={draft ?? formatted}
      onFocus={() => setDraft(formatted)}
      onChange={(e) => {
        setDraft(e.target.value);
        onChange(parseNumberInput(e.target.value, locale, { decimals }));
      }}
      onBlur={() => setDraft(null)}
      className={inputClass}
    />
  );
}

export default function AEMigrationSection({ value: m, onChange }: Props) {
  const { t, i18n } = useTranslation();
  const { dateLocale } = useLanguage();
  const set = <K extends keyof MigrationDiscovery>(key: K, v: MigrationDiscovery[K]) =>
    onChange({ ...m, [key]: v });
  const toggleIn = <T extends string>(list: T[], item: T) =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

  const platform = migrationPlatform(m.platform);
  const guide = migrationGuideFor(m.platform);
  const missing = missingMigrationFields(m);

  const numberField = (
    key:
      | 'tickets'
      | 'users'
      | 'organizations'
      | 'articles'
      | 'avgMessagesPerTicket'
      | 'attachmentsGb'
      | 'customFields'
      | 'testCycles',
    decimals = false,
  ) => (
    <div className="space-y-2" key={key}>
      <label className={labelClass}>
        {t(`migration.fields.${key}`)}
        {missing.includes(key) && <span className="ml-2 text-amber-500">*</span>}
      </label>
      <MaskedNumberInput
        value={m[key]}
        onChange={(v) => set(key, v)}
        locale={dateLocale}
        decimals={decimals}
      />
    </div>
  );

  /** Pergunta sim/não que, no "sim", abre o campo do valor. "Não" limpa o valor. */
  const yesNoField = (
    flag: 'hasAttachments' | 'migratesConversations',
    valueKey: 'attachmentsGb' | 'avgMessagesPerTicket',
  ) => (
    <div className="space-y-4" key={flag}>
      <div className="space-y-2">
        <label className={labelClass}>
          {t(`migration.fields.${flag}`)}
          {missing.includes(flag) && <span className="ml-2 text-amber-500">*</span>}
        </label>
        <div className="flex gap-2">
          {[true, false].map((answer) => (
            <button
              key={String(answer)}
              type="button"
              onClick={() => {
                const next: MigrationDiscovery = { ...m, [flag]: answer };
                if (!answer) next[valueKey] = null;
                onChange(next);
              }}
              className={chip(m[flag] === answer)}
            >
              {t(answer ? 'common.yes' : 'common.no')}
            </button>
          ))}
        </div>
      </div>
      {m[flag] && numberField(valueKey, true)}
    </div>
  );

  return (
    <div className="bg-white rounded-3xl border border-slate-200 p-10 shadow-xl shadow-slate-200/50 space-y-8">
      <div className="flex items-center justify-between border-b border-slate-50 pb-6 gap-4">
        <div className="flex items-center space-x-4">
          <div className="bg-brand-primary/10 p-3 rounded-2xl text-brand-primary">
            <Database className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-brand-dark tracking-tight">
              {t('migration.sectionTitle')}
            </h2>
            <p className="text-caption text-slate-400">{t('migration.sectionHint')}</p>
          </div>
        </div>
        <label className="flex items-center gap-3 cursor-pointer shrink-0">
          <span className="text-caption font-medium text-slate-500">{t('migration.enable')}</span>
          <input
            type="checkbox"
            checked={m.enabled}
            onChange={(e) => set('enabled', e.target.checked)}
            className="w-5 h-5 rounded border-slate-300 text-brand-primary focus:ring-brand-primary"
          />
        </label>
      </div>

      {m.enabled && (
        <div className="space-y-8 animate-in fade-in slide-in-from-top-2">
          {/* Plataforma e guia */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <label className={labelClass}>
                {t('migration.fields.platform')}
                {missing.includes('platform') && <span className="ml-2 text-amber-500">*</span>}
              </label>
              <select
                value={m.platform}
                onChange={(e) =>
                  onChange({
                    ...m,
                    platform: e.target.value as MigrationDiscovery['platform'],
                    access: migrationPlatform(e.target.value)?.access ?? 'tbd',
                  })
                }
                className={inputClass}
              >
                <option value="">{t('migration.selectPlatform')}</option>
                {MIGRATION_PLATFORMS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {t(`migration.platforms.${p.key}`)}
                  </option>
                ))}
              </select>
            </div>
            {m.platform === 'other' ? (
              <div className="space-y-2">
                <label className={labelClass}>
                  {t('migration.fields.platformOther')}
                  {missing.includes('platformOther') && (
                    <span className="ml-2 text-amber-500">*</span>
                  )}
                </label>
                <input
                  type="text"
                  value={m.platformOther}
                  onChange={(e) => set('platformOther', e.target.value)}
                  className={inputClass}
                />
              </div>
            ) : (
              <div className="space-y-2">
                <label className={labelClass}>{t('migration.fields.access')}</label>
                <div className={`${inputClass} text-slate-500`}>
                  {t(`migration.access.${m.access}`)}
                </div>
              </div>
            )}
            {m.platform === 'other' && (
              <div className="space-y-2">
                <label className={labelClass}>{t('migration.fields.access')}</label>
                <select
                  value={m.access}
                  onChange={(e) => set('access', e.target.value as MigrationDiscovery['access'])}
                  className={inputClass}
                >
                  {(['api', 'file', 'documents', 'tbd'] as const).map((a) => (
                    <option key={a} value={a}>
                      {t(`migration.access.${a}`)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {guide && (
            <div className="p-6 rounded-3xl border border-brand-primary/30 bg-brand-primary/5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-caption font-bold text-brand-dark">
                    {t('migration.guideTitle')}
                  </p>
                  <p className="text-caption text-slate-500">
                    {platform && !platform.hasConnector
                      ? t('migration.guideNoConnector')
                      : t('migration.guideHint')}
                  </p>
                </div>
                <div className="flex flex-col items-start sm:items-end gap-2 shrink-0">
                  <span className="text-caption font-medium text-slate-500">
                    {guide[migrationGuideLanguage(i18n.language)].title}
                  </span>
                  <div className="flex gap-2">
                    {MIGRATION_GUIDE_LANGUAGES.map((lang) => (
                      <a
                        key={lang}
                        href={guide[lang].url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={t('migration.guideLanguageHint', {
                          lang: t(MIGRATION_GUIDE_LANGUAGE_NAME_KEY[lang]),
                        })}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-primary text-brand-ink text-caption font-bold hover:opacity-90"
                      >
                        {lang.toUpperCase()}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-caption text-slate-500 mr-2">
                  {t('migration.fields.guideStatus')}
                </span>
                {MIGRATION_GUIDE_STATUS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => set('guideStatus', s)}
                    className={chip(m.guideStatus === s)}
                  >
                    {t(`migration.guideStatus.${s}`)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Bloco A: volumetria */}
          <div className="space-y-4">
            <p className="text-body font-bold text-brand-dark">{t('migration.blockA')}</p>
            <div className="space-y-2">
              <label className={labelClass}>
                {t('migration.fields.entities')}
                {missing.includes('entities') && <span className="ml-2 text-amber-500">*</span>}
              </label>
              <div className="flex flex-wrap gap-2">
                {MIGRATION_ENTITIES.map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => set('entities', toggleIn(m.entities, e))}
                    className={chip(m.entities.includes(e))}
                  >
                    {t(`migration.entities.${e}`)}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              {m.entities.includes('tickets') && numberField('tickets')}
              {m.entities.includes('users') && numberField('users')}
              {m.entities.includes('organizations') && numberField('organizations')}
              {m.entities.includes('articles') && numberField('articles')}
              <div className="space-y-2">
                <label className={labelClass}>
                  {t('migration.fields.period')}
                  {missing.includes('period') && <span className="ml-2 text-amber-500">*</span>}
                </label>
                <input
                  type="text"
                  value={m.period}
                  placeholder={t('migration.periodPlaceholder')}
                  onChange={(e) => set('period', e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          {/* Bloco B: as perguntas que mudam o esforço */}
          <div className="space-y-4">
            <p className="text-body font-bold text-brand-dark">{t('migration.blockB')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              {migrationHasCustomFields(m.entities) && numberField('customFields')}
              {numberField('testCycles')}
              {migrationHasAttachments(m.entities) && yesNoField('hasAttachments', 'attachmentsGb')}
              {migrationHasMessages(m.entities) &&
                yesNoField('migratesConversations', 'avgMessagesPerTicket')}
              <div className="space-y-2">
                <label className={labelClass}>
                  {t('migration.fields.dataQuality')}
                  {missing.includes('dataQuality') && (
                    <span className="ml-2 text-amber-500">*</span>
                  )}
                </label>
                <select
                  value={m.dataQuality}
                  onChange={(e) =>
                    set('dataQuality', e.target.value as MigrationDiscovery['dataQuality'])
                  }
                  className={inputClass}
                >
                  <option value="">{t('migration.select')}</option>
                  {MIGRATION_DATA_QUALITY.map((q) => (
                    <option key={q} value={q}>
                      {t(`migration.dataQuality.${q}`)}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center justify-between p-4 rounded-xl border cursor-pointer bg-slate-50 border-slate-200 self-end">
                <span className="text-caption font-medium text-slate-600">
                  {t('migration.fields.needsDelta')}
                </span>
                <input
                  type="checkbox"
                  checked={m.needsDelta}
                  onChange={(e) => set('needsDelta', e.target.checked)}
                  className="w-5 h-5 rounded border-slate-300 text-brand-primary focus:ring-brand-primary"
                />
              </label>
            </div>
          </div>

          {/* Bloco C: exceções */}
          <div className="space-y-4">
            <div>
              <p className="text-body font-bold text-brand-dark">{t('migration.blockC')}</p>
              <p className="text-caption text-slate-400">{t('migration.blockCHint')}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {MIGRATION_EXCEPTIONS.map((x) => (
                <button
                  key={x}
                  type="button"
                  title={t(`migration.exceptionHints.${x}`)}
                  onClick={() => set('exceptions', toggleIn(m.exceptions, x))}
                  className={chip(m.exceptions.includes(x))}
                >
                  {t(`migration.exceptions.${x}`)}
                </button>
              ))}
            </div>
            <textarea
              value={m.notes}
              onChange={(e) => set('notes', e.target.value)}
              placeholder={t('migration.notesPlaceholder')}
              className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-6 py-4 text-body font-medium focus:ring-2 focus:ring-brand-primary focus:bg-white outline-none transition-all h-24 resize-none"
            />
          </div>

          <div
            className={`flex items-start gap-3 p-4 rounded-2xl border text-caption ${
              missing.length
                ? 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30'
                : 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30'
            }`}
          >
            {missing.length ? (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>
              {missing.length
                ? t('migration.missing', {
                    fields: missing.map((k) => t(`migration.fields.${k}`)).join(', '),
                  })
                : t('migration.ready')}{' '}
              <a
                href={migrationPlaybookUrl(i18n.language)}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-medium"
              >
                {t('migration.playbookLink')}
              </a>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
