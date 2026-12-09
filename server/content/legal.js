// Versão dos Termos de Uso e da Política de Privacidade (public/js/views/legal.js, constante UPDATED).
// Mude as duas juntas sempre que o texto mudar: o cadastro grava qual versão a pessoa aceitou.
export const LEGAL_VERSION = '2026-11-24';
export const MIN_AGE = 18;

// Termos e Política ainda são RASCUNHO (campos [PREENCHER] e sem revisão jurídica). Enquanto for true:
//  - o aviso de texto provisório aparece nas páginas legais e no app (piloto);
//  - o envio de arquivos de documentos fica DESLIGADO no servidor (passaporte, atestados, antecedentes
//    ficam com o estudante; na plataforma só o checklist e o status).
// Só mude para false com o texto final revisado por advogado e sem nenhum [PREENCHER]
// (tests/piloto-2026-12-09.test.js confere isso).
export const LEGAL_DRAFT = true;

/**
 * O envio de arquivos de documentos está ligado? Nunca com o texto legal em rascunho.
 * Única exceção: a suíte de testes (node --test define NODE_TEST_CONTEXT; scripts/test.mjs pede o envio
 * para testar a cifragem), e nunca com NODE_ENV=production.
 */
export function documentUploadsEnabled(env = process.env) {
  if (!LEGAL_DRAFT) return true;
  return Boolean(env.NODE_TEST_CONTEXT) && env.ESTUVIA_TEST_DOCUMENT_UPLOADS === 'on' && env.NODE_ENV !== 'production';
}

export const UPLOADS_OFF_MESSAGE = 'O envio de arquivos está desligado no piloto: os Termos de Uso e a Política de Privacidade ainda são provisórios. Guarde seus documentos com você e marque aqui só o andamento de cada um.';
