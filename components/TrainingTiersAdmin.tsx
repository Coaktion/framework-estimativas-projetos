'use client';

/**
 * Admin › Biblioteca › Treinamentos: os três níveis de treinamento da
 * estimativa (ver lib/training-tiers.ts).
 *
 *  - Handover: horas padrão das duas linhas fixas (admin e agente);
 *  - Enablement e Ownership: hora de cada item em cada nível (vazio = o item
 *    não é oferecido naquele nível);
 *  - incluir um item da categoria de treinamento, criar um item novo ou tirar
 *    um item dos níveis (o item continua na biblioteca).
 *
 * A Calculadora AE soma os itens de cada módulo (admin + agente) por nível:
 * o quadro "Calculadora AE" mostra o resultado antes de salvar.
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GraduationCap, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { packageName } from '@/lib/localized-names';
import { saveTrainingTiersAction, type NewTrainingItemInput, type TrainingLibraryItem } from '@/app/admin/training_actions';
import {
  CALCULATOR_TRAINING_KEYS, CALCULATOR_TRAINING_MODULE_KEYS, TRAINING_MODULES, calculatorTrainingNumbers,
  normalizeTrainingModule, type TrainingAudience, type TrainingModule, type TrainingTiersConfig,
} from '@/lib/training-tiers';

type Props = {
  initialConfig: TrainingTiersConfig;
  library: TrainingLibraryItem[];
  /** Já existe configuração salva (senão, são os valores de fábrica). */
  saved: boolean;
};

type PendingItem = NewTrainingItemInput & { tempId: string };

const INPUT = 'h-9 bg-white dark:bg-[color:var(--bg-input-solid)] border border-slate-300 dark:border-[color:var(--border-main)] rounded-lg px-2 text-label text-brand-dark outline-none focus:border-brand-primary';
const TH = 'px-3 py-2 text-left text-caption font-medium text-slate-500 whitespace-nowrap';

const parseHours = (value: string): number | null => {
  const text = value.trim().replace(',', '.');
  if (!text) return null;
  const n = parseFloat(text);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};
const hoursText = (value: number | null | undefined) => (value === null || value === undefined ? '' : String(value));

/** Palpite de módulo e público pelo nome do item ("Voice - agente" → Voice, agente). */
function guessFromName(name: string): { module: TrainingModule; audience: TrainingAudience } {
  const folded = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const module = (TRAINING_MODULES.find((m) => folded.startsWith(m.toLowerCase())) || normalizeTrainingModule(name)) as TrainingModule;
  return { module, audience: /agent/.test(folded) ? 'agent' : 'admin' };
}

const moduleRank = (m: string) => {
  const i = (TRAINING_MODULES as readonly string[]).indexOf(m);
  return i === -1 ? 99 : i;
};

export default function TrainingTiersAdmin({ initialConfig, library: initialLibrary, saved: initialSaved }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const [config, setConfig] = useState<TrainingTiersConfig>(initialConfig);
  const [baseline, setBaseline] = useState<string>(JSON.stringify(initialConfig));
  const [library, setLibrary] = useState<TrainingLibraryItem[]>(initialLibrary);
  const [saved, setSaved] = useState(initialSaved);
  const [pending, setPending] = useState<PendingItem[]>([]);
  const [addId, setAddId] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [draftNew, setDraftNew] = useState<PendingItem | null>(null);

  const dirty = JSON.stringify(config) !== baseline || pending.length > 0;
  const nameOf = (id: number) => {
    const item = library.find((i) => i.id === id);
    return item ? packageName(item as any, language) : `#${id}`;
  };

  const rows = useMemo(
    () => [...config.items].sort((a, b) =>
      moduleRank(a.module) - moduleRank(b.module) || a.audience.localeCompare(b.audience) || nameOf(a.packageId).localeCompare(nameOf(b.packageId))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [config.items, library, language],
  );
  const available = library.filter((i) => !config.items.some((c) => c.packageId === i.id));

  // Prévia do que a Calculadora AE vai somar por módulo (inclui os itens novos ainda não salvos).
  const calculatorPreview = useMemo(() => {
    const preview: TrainingTiersConfig = {
      ...config,
      items: [
        ...config.items,
        ...pending.map((p, i) => ({ packageId: -1 - i, module: normalizeTrainingModule(p.module), audience: p.audience, enablement: p.enablement, ownership: p.ownership })),
      ],
    };
    return calculatorTrainingNumbers(preview);
  }, [config, pending]);

  const updateItem = (packageId: number, patch: Partial<TrainingTiersConfig['items'][number]>) =>
    setConfig((c) => ({ ...c, items: c.items.map((i) => (i.packageId === packageId ? { ...i, ...patch } : i)) }));
  const removeItem = (packageId: number) => {
    if (!confirm(t('trainingTiers.removeConfirm', { name: nameOf(packageId) }))) return;
    setConfig((c) => ({ ...c, items: c.items.filter((i) => i.packageId !== packageId) }));
  };
  const addExisting = () => {
    const id = Number(addId);
    const item = library.find((i) => i.id === id);
    if (!item) return;
    const guess = guessFromName(item.name);
    setConfig((c) => ({ ...c, items: [...c.items, { packageId: id, module: guess.module, audience: guess.audience, enablement: null, ownership: null }] }));
    setAddId('');
  };
  const startNew = () => setDraftNew({ tempId: String(Date.now()), name: '', nameEn: '', nameEs: '', module: 'Support', audience: 'admin', enablement: null, ownership: null });
  const confirmNew = () => {
    if (!draftNew || !draftNew.name.trim()) return;
    setPending((p) => [...p, draftNew]);
    setDraftNew(null);
  };

  const save = async () => {
    setBusy(true);
    setMessage(null);
    const res = await saveTrainingTiersAction({ config, newItems: pending.map(({ tempId: _tempId, ...rest }) => rest) }).catch(() => null);
    setBusy(false);
    if (!res || !res.ok) {
      const error = res && !res.ok ? res.error : '';
      setMessage({ tone: 'error', text: error.startsWith('duplicate:') ? t('trainingTiers.duplicateName', { name: error.slice(10) }) : t('trainingTiers.saveError') });
      return;
    }
    setConfig(res.config);
    setBaseline(JSON.stringify(res.config));
    setLibrary(res.library);
    setPending([]);
    setSaved(true);
    setMessage({ tone: 'ok', text: t('trainingTiers.saved') });
  };

  const hoursInput = (value: number | null, onChange: (v: number | null) => void, label: string) => (
    <input
      type="text"
      inputMode="decimal"
      defaultValue={hoursText(value)}
      key={`${label}-${hoursText(value)}`}
      onBlur={(e) => onChange(parseHours(e.target.value))}
      placeholder="—"
      aria-label={label}
      className={`${INPUT} w-20 text-right tabular-nums`}
    />
  );

  return (
    <div className="bg-white dark:bg-[color:var(--bg-card)] rounded-3xl border border-slate-200 dark:border-[color:var(--border-main)] shadow-sm p-8 space-y-8">
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
        <div className="max-w-3xl">
          <h3 className="text-title font-bold text-brand-dark flex items-center gap-2"><GraduationCap className="w-5 h-5" />{t('trainingTiers.adminTitle')}</h3>
          <p className="text-label text-slate-500 mt-1">{t('trainingTiers.adminIntro')}</p>
          {!saved && <p className="text-caption text-amber-700 mt-2">{t('trainingTiers.factoryNotice')}</p>}
        </div>
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy || (!dirty && saved)}
          className="inline-flex items-center gap-2 h-10 px-5 rounded-full bg-brand-dark text-[color:var(--bg-main)] text-label font-medium disabled:opacity-40"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {t('common.save')}
        </button>
      </div>
      {message && (
        <p className={`text-label ${message.tone === 'ok' ? 'text-emerald-700' : 'text-red-600'}`}>{message.text}</p>
      )}

      {/* Handover */}
      <section className="space-y-3">
        <h4 className="text-body font-bold text-brand-dark">{t('trainingTiers.tier_handover')}</h4>
        <p className="text-caption text-slate-500">{t('trainingTiers.handoverAdminHint')}</p>
        <div className="flex flex-wrap gap-6">
          {(['admin', 'agent'] as const).map((audience) => (
            <label key={audience} className="flex items-center gap-2 text-label text-brand-dark">
              <span>{t(`trainingTiers.audience_${audience}`)}</span>
              {hoursInput(config.handover[audience], (v) => setConfig((c) => ({ ...c, handover: { ...c.handover, [audience]: v ?? 0 } })), t(`trainingTiers.audience_${audience}`))}
              <span className="text-caption text-slate-400">h</span>
            </label>
          ))}
        </div>
      </section>

      {/* Itens */}
      <section className="space-y-3">
        <h4 className="text-body font-bold text-brand-dark">{t('trainingTiers.itemsTitle')}</h4>
        <p className="text-caption text-slate-500">{t('trainingTiers.itemsHint')}</p>
        <div className="overflow-x-auto border border-slate-200 dark:border-[color:var(--border-main)] rounded-2xl">
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[color:var(--border-main)]">
                <th className={TH}>{t('common.item')}</th>
                <th className={TH}>{t('trainingTiers.module')}</th>
                <th className={TH}>{t('trainingTiers.audience')}</th>
                <th className={`${TH} text-right`}>{t('trainingTiers.tier_enablement')}</th>
                <th className={`${TH} text-right`}>{t('trainingTiers.tier_ownership')}</th>
                <th className={TH} />
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => (
                <tr key={item.packageId} className="border-b border-slate-100 dark:border-[color:var(--border-main)] last:border-0">
                  <td className="px-3 py-2 text-label text-brand-dark">{nameOf(item.packageId)}</td>
                  <td className="px-3 py-2">
                    <select value={item.module} onChange={(e) => updateItem(item.packageId, { module: normalizeTrainingModule(e.target.value) })} className={INPUT}>
                      {TRAINING_MODULES.map((m) => <option key={m} value={m}>{m === 'Other' ? t('trainingTiers.moduleOther') : m}</option>)}
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <select value={item.audience} onChange={(e) => updateItem(item.packageId, { audience: e.target.value === 'agent' ? 'agent' : 'admin' })} className={INPUT}>
                      <option value="admin">{t('trainingTiers.audience_admin')}</option>
                      <option value="agent">{t('trainingTiers.audience_agent')}</option>
                    </select>
                  </td>
                  <td className="px-3 py-2 text-right">{hoursInput(item.enablement, (v) => updateItem(item.packageId, { enablement: v }), `${nameOf(item.packageId)} · Enablement`)}</td>
                  <td className="px-3 py-2 text-right">{hoursInput(item.ownership, (v) => updateItem(item.packageId, { ownership: v }), `${nameOf(item.packageId)} · Ownership`)}</td>
                  <td className="px-3 py-2 text-right">
                    <button type="button" onClick={() => removeItem(item.packageId)} title={t('trainingTiers.remove')} aria-label={t('trainingTiers.remove')} className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {pending.map((p) => (
                <tr key={p.tempId} className="border-b border-slate-100 bg-emerald-50/50 dark:bg-emerald-900/10">
                  <td className="px-3 py-2 text-label text-brand-dark">{p.name} <span className="text-caption text-emerald-700">({t('trainingTiers.newBadge')})</span></td>
                  <td className="px-3 py-2 text-label">{p.module === 'Other' ? t('trainingTiers.moduleOther') : p.module}</td>
                  <td className="px-3 py-2 text-label">{t(`trainingTiers.audience_${p.audience}`)}</td>
                  <td className="px-3 py-2 text-right text-label tabular-nums">{hoursText(p.enablement) || '—'}</td>
                  <td className="px-3 py-2 text-right text-label tabular-nums">{hoursText(p.ownership) || '—'}</td>
                  <td className="px-3 py-2 text-right">
                    <button type="button" onClick={() => setPending((list) => list.filter((x) => x.tempId !== p.tempId))} aria-label={t('trainingTiers.remove')} className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && pending.length === 0 && (
                <tr><td colSpan={6} className="px-3 py-8 text-center text-label text-slate-500">{t('trainingTiers.noItems')}</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {available.length > 0 && (
            <>
              <select value={addId} onChange={(e) => setAddId(e.target.value)} className={`${INPUT} min-w-[240px]`} aria-label={t('trainingTiers.addExisting')}>
                <option value="">{t('trainingTiers.addExisting')}</option>
                {available.map((i) => <option key={i.id} value={i.id}>{packageName(i as any, language)}</option>)}
              </select>
              <button type="button" onClick={addExisting} disabled={!addId} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full border border-slate-300 text-label font-medium text-brand-dark disabled:opacity-40">
                <Plus className="w-4 h-4" />{t('trainingTiers.add')}
              </button>
            </>
          )}
          {!draftNew && (
            <button type="button" onClick={startNew} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full border border-slate-300 text-label font-medium text-brand-dark">
              <Plus className="w-4 h-4" />{t('trainingTiers.createNew')}
            </button>
          )}
        </div>

        {draftNew && (
          <div className="border border-slate-200 dark:border-[color:var(--border-main)] rounded-2xl p-4 space-y-3">
            <p className="text-label font-medium text-brand-dark">{t('trainingTiers.createNew')}</p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input className={INPUT} placeholder={t('trainingTiers.namePt')} value={draftNew.name} onChange={(e) => setDraftNew({ ...draftNew, name: e.target.value })} />
              <input className={INPUT} placeholder={t('trainingTiers.nameEn')} value={draftNew.nameEn || ''} onChange={(e) => setDraftNew({ ...draftNew, nameEn: e.target.value })} />
              <input className={INPUT} placeholder={t('trainingTiers.nameEs')} value={draftNew.nameEs || ''} onChange={(e) => setDraftNew({ ...draftNew, nameEs: e.target.value })} />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <select value={draftNew.module} onChange={(e) => setDraftNew({ ...draftNew, module: e.target.value })} className={INPUT} aria-label={t('trainingTiers.module')}>
                {TRAINING_MODULES.map((m) => <option key={m} value={m}>{m === 'Other' ? t('trainingTiers.moduleOther') : m}</option>)}
              </select>
              <select value={draftNew.audience} onChange={(e) => setDraftNew({ ...draftNew, audience: e.target.value === 'agent' ? 'agent' : 'admin' })} className={INPUT} aria-label={t('trainingTiers.audience')}>
                <option value="admin">{t('trainingTiers.audience_admin')}</option>
                <option value="agent">{t('trainingTiers.audience_agent')}</option>
              </select>
              <label className="flex items-center gap-2 text-label">Enablement {hoursInput(draftNew.enablement, (v) => setDraftNew((d) => (d ? { ...d, enablement: v } : d)), 'Enablement')}</label>
              <label className="flex items-center gap-2 text-label">Ownership {hoursInput(draftNew.ownership, (v) => setDraftNew((d) => (d ? { ...d, ownership: v } : d)), 'Ownership')}</label>
              <button type="button" onClick={confirmNew} disabled={!draftNew.name.trim()} className="h-9 px-4 rounded-full bg-brand-dark text-[color:var(--bg-main)] text-label font-medium disabled:opacity-40">{t('trainingTiers.add')}</button>
              <button type="button" onClick={() => setDraftNew(null)} className="h-9 px-4 rounded-full border border-slate-300 text-label font-medium text-brand-dark">{t('common.cancel')}</button>
            </div>
            <p className="text-caption text-slate-500">{t('trainingTiers.createNewHint')}</p>
          </div>
        )}
      </section>

      {/* O que a Calculadora AE vai somar */}
      <section className="space-y-3">
        <h4 className="text-body font-bold text-brand-dark">{t('trainingTiers.calculatorTitle')}</h4>
        <p className="text-caption text-slate-500">{t('trainingTiers.calculatorHint')}</p>
        <div className="overflow-x-auto border border-slate-200 dark:border-[color:var(--border-main)] rounded-2xl">
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[color:var(--border-main)]">
                <th className={TH}>{t('trainingTiers.module')}</th>
                <th className={`${TH} text-right`}>{t('trainingTiers.tier_enablement')}</th>
                <th className={`${TH} text-right`}>{t('trainingTiers.tier_ownership')}</th>
              </tr>
            </thead>
            <tbody>
              {CALCULATOR_TRAINING_KEYS.map((key) => {
                const module = (Object.keys(CALCULATOR_TRAINING_MODULE_KEYS) as TrainingModule[]).find((m) => CALCULATOR_TRAINING_MODULE_KEYS[m] === key) || key;
                return (
                  <tr key={key} className="border-b border-slate-100 dark:border-[color:var(--border-main)] last:border-0">
                    <td className="px-3 py-2 text-label text-brand-dark">{module}</td>
                    <td className="px-3 py-2 text-right text-label tabular-nums">{calculatorPreview.enablement[key]}h</td>
                    <td className="px-3 py-2 text-right text-label tabular-nums">{calculatorPreview.ownership[key]}h</td>
                  </tr>
                );
              })}
              <tr>
                <td className="px-3 py-2 text-label text-brand-dark">{t('trainingTiers.tier_handover')}</td>
                <td colSpan={2} className="px-3 py-2 text-right text-label tabular-nums">
                  {calculatorPreview.handover.admin + calculatorPreview.handover.agent}h ({t('trainingTiers.handoverFlat')})
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
