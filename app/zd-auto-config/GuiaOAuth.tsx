'use client';

/**
 * Guia de configuração do OAuth (Client Credentials) para cadastrar um ambiente
 * Zendesk. Acordeão da lateral, aberto pelo link do tutorial e pelo link do
 * formulário de ambiente; vale para as duas origens (biblioteca e planilha).
 */
import { forwardRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, KeyRound } from 'lucide-react';
import { card, cardHead, detail, h2, iconBox, muted } from './ui';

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

const GuiaOAuth = forwardRef<HTMLElement, Props>(function GuiaOAuth({ aberto, onAlternar }, ref) {
  const { t } = useTranslation();
  return (
    <section ref={ref} className={`${card} scroll-mt-6`}>
      <button type="button" aria-expanded={aberto} onClick={onAlternar}
        className={`${cardHead} w-full text-left ${aberto ? '' : '!border-b-0'}`}>
        <div className={iconBox}><KeyRound className="w-5 h-5" /></div>
        <h2 className={`${h2} flex-1`}>{t('zdcfg.oauthGuideTitle', 'Configuração do OAuth')}</h2>
        <ChevronDown className={`w-5 h-5 text-slate-400 transition-transform ${aberto ? 'rotate-180' : ''}`} />
      </button>
      {aberto && (
        <div className="p-6 space-y-4">
          <p className={muted}>{t('zdcfg.oauthGuideIntro', 'Faça uma vez por conta Zendesk. Depois o ambiente fica salvo no Tool Center.')}</p>
          <ol className="space-y-3">
            {PASSOS.map(([k, padrao], n) => (
              <li key={k} className="flex gap-3">
                <span className="w-6 h-6 shrink-0 rounded-full brand-bg-primary text-brand-ink text-caption font-bold flex items-center justify-center">{n + 1}</span>
                <span className={detail}>{t(`zdcfg.oauthGuide.${k}`, padrao)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
});

export default GuiaOAuth;
