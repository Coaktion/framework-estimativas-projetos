'use client';

/**
 * Guia de configuração do OAuth (Client Credentials) para cadastrar um ambiente
 * Zendesk. Acordeão INTERNO do passo 4 do "Como usar"; o link do formulário de
 * ambiente abre o "Como usar" com este guia já aberto.
 */
import { forwardRef } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyRound } from 'lucide-react';
import { detail, muted } from './ui';

/** Passos: chave i18n (zdcfg.oauthGuide.*) e texto padrão em português. */
const PASSOS: [string, string][] = [
  ['admin', 'No Zendesk, entre com um usuário administrador e abra a Central de administração > Aplicativos e integrações > APIs > API do Zendesk, aba "Clientes OAuth".'],
  ['adicionar', 'Clique em "Adicionar cliente OAuth" e preencha o nome (ex.: Tool Center - Auto Config), a descrição e a empresa.'],
  ['tipo', 'Em "Tipo de cliente", escolha "Confidencial". Em "URLs de redirecionamento", informe qualquer endereço https, por exemplo https://localhost: o campo é obrigatório, mas o Auto Config não usa.'],
  ['identificador', 'O campo "Identificador" é o Client ID: anote. Ao salvar, o Zendesk mostra o "Segredo" uma única vez: copie na hora. Ele é o Client Secret.'],
  ['ambiente', 'No Tool Center, em "Ambiente Zendesk", clique em + (Novo ambiente). Preencha o nome, o subdomínio (só a parte antes de .zendesk.com) e escolha "OAuth — Client Credentials" em Autenticação.'],
  ['credenciais', 'Cole o Client ID e o Client Secret. Marque "Compartilhar com o time" se outras pessoas forem usar o ambiente. Salve.'],
  ['permissoes', 'O acesso usa leitura e escrita e age com as permissões de administrador: a demo cria marca, grupos, campos, gatilhos, macros e Help Center.'],
  ['segredo', 'Perdeu ou vazou o segredo? Gere um novo no mesmo cliente OAuth do Zendesk e edite o ambiente no Tool Center com o segredo novo.'],
];

type Props = { aberto: boolean; onAlternar: () => void };

const GuiaOAuth = forwardRef<HTMLDivElement, Props>(function GuiaOAuth({ aberto, onAlternar }, ref) {
  const { t } = useTranslation();
  return (
    <div ref={ref} className="mt-3 scroll-mt-6 rounded-2xl border border-slate-200 dark:border-[color:var(--border-main)] bg-slate-50 dark:bg-[color:var(--bg-input-solid)]">
      <button type="button" aria-expanded={aberto} onClick={onAlternar}
        className="w-full px-4 py-3 text-left text-label font-bold text-brand-dark dark:text-[color:var(--text-main)] flex items-center gap-2">
        <span className={`text-brand-primary transition-transform ${aberto ? 'rotate-90' : ''}`}>▸</span>
        <KeyRound className="w-4 h-4 text-brand-primary dark:text-[color:var(--primary)]" />
        {t('zdcfg.oauthGuideLink', 'Como configurar o OAuth no Zendesk')}
      </button>
      {aberto && (
        <div className="px-4 pb-4 space-y-3">
          <p className={muted}>{t('zdcfg.oauthGuideIntro', 'Faça uma vez por conta Zendesk. Depois o ambiente fica salvo no Tool Center.')}</p>
          <ol className="space-y-2.5">
            {PASSOS.map(([k, padrao], n) => (
              <li key={k} className="flex gap-2.5">
                <span className="w-5 h-5 shrink-0 rounded-full border border-brand-primary text-brand-primary dark:border-[color:var(--primary)] dark:text-[color:var(--primary)] text-caption font-bold flex items-center justify-center">
                  {String.fromCharCode(97 + n)}
                </span>
                <span className={`${detail} !text-label`}>{t(`zdcfg.oauthGuide.${k}`, padrao)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
});

export default GuiaOAuth;
