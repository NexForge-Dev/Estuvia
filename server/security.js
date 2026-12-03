import crypto from 'node:crypto';
import { promisify } from 'node:util';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { mfaRequired } from './mfa.js';
import { config, supportHint } from './config.js';
import { users } from './store.js';

/** @type {(senha: string | Buffer, sal: Buffer, tamanho: number, opcoes?: crypto.ScryptOptions) => Promise<Buffer>} */
const scrypt = promisify(crypto.scrypt);
export const COOKIE = 'tv_session';

// ---------- Senhas (scrypt + sal individual + comparação em tempo constante) ----------
// Parâmetros atuais: N=2^15, r=8, p=3 — uma das combinações mínimas da OWASP (Password Storage Cheat Sheet),
// escolhida por usar 32 MiB por hash (cabe com folga numa função da Vercel) em vez dos 128 MiB de N=2^17, p=1.
// Formato novo: scrypt$ln=15,r=8,p=3$<sal>$<hash>. O formato antigo, scrypt$<sal>$<hash>, é N=2^14, r=8, p=1:
// continua sendo aceito e é refeito com os parâmetros atuais no próximo login (needsRehash).
const CURRENT = { ln: 15, r: 8, p: 3 };
const LEGACY = { ln: 14, r: 8, p: 1 };
const MAXMEM = 128 * 1024 * 1024;
const scryptOpts = ({ ln, r, p }) => ({ N: 2 ** ln, r, p, maxmem: MAXMEM });

function parseHash(stored) {
  const parts = String(stored).split('$');
  if (parts[0] !== 'scrypt') return null;
  if (parts.length === 3) return { params: LEGACY, saltHex: parts[1], hashHex: parts[2] };
  if (parts.length !== 4) return null;
  const m = /^ln=(\d{1,2}),r=(\d{1,2}),p=(\d{1,2})$/.exec(parts[1]);
  if (!m) return null;
  const params = { ln: Number(m[1]), r: Number(m[2]), p: Number(m[3]) };
  // Limites para um hash adulterado no banco não travar o servidor.
  if (params.ln < 10 || params.ln > 17 || params.r < 1 || params.r > 16 || params.p < 1 || params.p > 16) return null;
  return { params, saltHex: parts[2], hashHex: parts[3] };
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64, scryptOpts(CURRENT));
  return `scrypt$ln=${CURRENT.ln},r=${CURRENT.r},p=${CURRENT.p}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const parsed = parseHash(stored);
  if (!parsed || !parsed.saltHex || !parsed.hashHex) return false;
  const expected = Buffer.from(parsed.hashHex, 'hex');
  if (!expected.length) return false;
  const actual = await scrypt(password, Buffer.from(parsed.saltHex, 'hex'), expected.length, scryptOpts(parsed.params));
  return crypto.timingSafeEqual(expected, actual);
}

// true quando o hash guardado usa parâmetros diferentes dos atuais (refazer depois de um login correto).
export function needsRehash(stored) {
  const parsed = parseHash(stored);
  if (!parsed) return false;
  const { ln, r, p } = parsed.params;
  return ln !== CURRENT.ln || r !== CURRENT.r || p !== CURRENT.p;
}

// Hash fixo para gastar o mesmo tempo quando o e-mail não existe (evita enumeração por tempo).
// Calculado em segundo plano (o scrypt roda no pool de threads): a partida não espera por ele, e o login aguarda
// a mesma promessa, já resolvida muito antes da primeira tentativa.
const dummyHashPromise = hashPassword(crypto.randomBytes(16).toString('hex'));
export const dummyHash = () => dummyHashPromise;

// ---------- Sessão (JWT em cookie httpOnly) ----------

export function issueSession(res, user) {
  // sid identifica esta sessão: "Sair" encerra só ela (o token copiado deixa de valer), sem derrubar os outros aparelhos.
  const token = jwt.sign({ sub: user.id, v: user.tokenVersion, sid: crypto.randomUUID() }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: `${config.sessionHours}h`,
  });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'strict',
    maxAge: config.sessionHours * 3600 * 1000,
    path: '/',
  });
}

export function clearSession(res) {
  res.clearCookie(COOKIE, { httpOnly: true, secure: config.isProd, sameSite: 'strict', path: '/' });
}

// "Sair": invalida no servidor a sessão deste cookie, para que uma cópia do token não continue valendo até expirar.
// Guarda só o id da sessão até a data em que o token expiraria (depois disso ele já não vale mesmo).
const MAX_ENCERRADAS = 50;
export async function revokeSession(req) {
  const token = req.cookies?.[COOKIE];
  if (!token) return;
  let payload;
  try { payload = /** @type {import('jsonwebtoken').JwtPayload} */ (jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] })); } catch { return; }
  if (!payload?.sid || !payload.sub || !users.findById(payload.sub)) return;
  const now = Date.now();
  const ate = (payload.exp || 0) * 1000;
  if (ate <= now) return;
  await users.update(payload.sub, (u) => {
    const vivas = (u.sessoesEncerradas || []).filter((s) => s.ate > now && s.sid !== payload.sid);
    u.sessoesEncerradas = [...vivas, { sid: payload.sid, ate }].slice(-MAX_ENCERRADAS);
  });
}

export function requireAuth(req, res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) return res.status(401).json({ error: 'Faça login para continuar.' });
  try {
    const payload = /** @type {import('jsonwebtoken').JwtPayload} */ (jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }));
    const user = users.findById(payload.sub);
    // tokenVersion permite invalidar todas as sessões (logout geral / troca de senha).
    if (!user || user.tokenVersion !== payload.v) throw new Error('sessão inválida');
    if (payload.mfa) throw new Error('desafio de MFA não é sessão'); // defesa extra (o desafio usa outra chave)
    if (payload.sid && user.sessoesEncerradas?.some((s) => s.sid === payload.sid)) throw new Error('sessão encerrada');
    if (user.blocked) {
      clearSession(res);
      return res.status(403).json({ error: `Sua conta está suspensa. ${supportHint()}` });
    }
    req.user = user;
    trackActivity(req, user);
    next();
  } catch {
    clearSession(res);
    res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });
  }
}

// ---------- Atividade (painel admin: quem está acessando) ----------

export const clientInfo = (req) => ({
  ip: String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '').slice(0, 64),
  ua: String(req.get('User-Agent') || '').slice(0, 200),
});

// Grava no máximo uma vez por minuto por usuário (evita escrever na base a cada requisição).
const TOUCH_MS = 60 * 1000;
function trackActivity(req, user) {
  const now = Date.now();
  if (user.lastSeenAt && now - Date.parse(user.lastSeenAt) < TOUCH_MS) return;
  const { ip, ua } = clientInfo(req);
  const today = new Date(now).toISOString().slice(0, 10);
  users.touch(user.id, (u) => {
    // Nova "visita" quando volta após 30 min sem atividade.
    if (!u.lastSeenAt || now - Date.parse(u.lastSeenAt) > 30 * 60 * 1000) u.visits = (u.visits || 0) + 1;
    u.lastSeenAt = new Date(now).toISOString();
    u.lastIp = ip;
    u.lastUserAgent = ua;
    u.activeDays = [...new Set([...(u.activeDays || []), today])].slice(-60);
  }).catch(() => {});
}

// Papéis vêm do campo `role` gravado no servidor. O cadastro não verifica e-mail, então conceder
// privilégio só porque o e-mail bate com o .env deixaria qualquer um se cadastrar com o e-mail da
// equipe e virar admin/moderador. A conta ADMIN_EMAIL recebe role "admin" em admin-seed.js.
export const ROLES = ['estudante', 'moderador', 'radar', 'admin'];
export const isAdmin = (user) => user?.role === 'admin';

export function requireAdmin(req, res, next) {
  if (!isAdmin(req.user)) return res.status(403).json({ error: 'Área restrita ao administrador.' });
  // Produção: o painel (dados de todos os alunos) só abre com o segundo fator ativo; as rotas que o ativam ficam livres.
  if (mfaRequired(req.user) && !/^\/api\/admin\/mfa(\/|$)/.test(req.originalUrl.split('?')[0])) {
    return res.status(403).json({ error: 'Ative a verificação em duas etapas para usar o painel.', codigo: 'mfa-obrigatorio' });
  }
  next();
}

// Moderação da comunidade: papel "moderador" ou "admin" (ou e-mail em MODERATOR_EMAILS, só fora de produção).
// O e-mail só vale enquanto o admin não definiu um papel: "estudante" gravado pelo painel revoga de verdade.
export const isModerator = (user) => (user?.role ? ['moderador', 'admin'].includes(user.role) : Boolean(config.emailRoles && config.moderatorEmails.includes(user?.email)));

export function requireModerator(req, res, next) {
  if (!isModerator(req.user)) return res.status(403).json({ error: 'Área restrita à moderação.' });
  next();
}

// ---------- Proteção CSRF ----------
// Cookie SameSite=Strict + exigência de cabeçalho customizado em métodos que alteram estado
// (formulários de outros sites não conseguem enviar cabeçalhos customizados) + checagem de Origin.

export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Requested-With') !== 'travessia') {
    return res.status(403).json({ error: 'Requisição bloqueada (CSRF).' });
  }
  const origin = req.get('Origin');
  if (origin) {
    const expected = config.allowedOrigin || `${req.protocol}://${req.get('host')}`;
    if (origin !== expected) return res.status(403).json({ error: 'Origem não permitida.' });
  }
  next();
}

// ---------- Cabeçalhos de segurança ----------

export const securityHeaders = helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'"],
      // Miniaturas dos vídeos do YouTube (pesquisa do Mentor) e o player sem cookies, só quando o estudante toca.
      'img-src': ["'self'", 'data:', 'https://i.ytimg.com'],
      'frame-src': ['https://www.youtube-nocookie.com'],
      'connect-src': ["'self'"],
      'frame-ancestors': ["'none'"],
      'form-action': ["'self'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  referrerPolicy: { policy: 'no-referrer' },
  hsts: config.isProd ? undefined : false,
});

// ---------- Limites de taxa ----------

// RATE_LIMIT_SCALE (padrão 1) existe só para suítes de teste que fazem muitas chamadas seguidas.
const SCALE = Math.max(1, Number(process.env.RATE_LIMIT_SCALE) || 1);
const limiter = (windowMin, limit, message, opts = {}) =>
  rateLimit({ windowMs: windowMin * 60 * 1000, limit: limit * SCALE, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: message }, ...opts });
// Rotas autenticadas: limite por conta (várias pessoas atrás do mesmo IP não se bloqueiam; trocar de IP não burla).
const perUser = { keyGenerator: (req) => (req.user ? `u:${req.user.id}` : `ip:${req.ip}`) };

// Rotas sem login (cadastro, login, recuperação): por IP, com folga para redes compartilhadas
// (Wi-Fi de universidade, NAT de operadora). O login ainda tem o bloqueio por conta (routes/auth.js).
export const authLimiter = limiter(15, 60, 'Muitas tentativas. Aguarde alguns minutos e tente de novo.');
// Ações sensíveis de quem já está logado (trocar senha, excluir conta): por conta.
export const authUserLimiter = limiter(15, 20, 'Muitas tentativas. Aguarde alguns minutos e tente de novo.', perUser);
export const assistantLimiter = limiter(60, 40, 'Você atingiu o limite de perguntas por hora. Volte daqui a pouco!', perUser);
export const communityWriteLimiter = limiter(10, 60, 'Você está publicando rápido demais. Aguarde alguns minutos.', perUser);
// Respostas do estudante que gravam no registro de atividade: cota por conta.
export const journeyWriteLimiter = limiter(10, 120, 'Muitas alterações seguidas. Aguarde alguns minutos.', perUser);
export const documentUploadLimiter = limiter(10, 30, 'Muitos envios de arquivo seguidos. Aguarde alguns minutos.', perUser);
// Limite geral, antes da autenticação (por IP): alto o bastante para várias pessoas no mesmo IP,
// já que cada tela faz várias chamadas; as escritas sensíveis têm limites próprios por conta.
export const apiLimiter = limiter(1, 600, 'Muitas requisições. Respire fundo e tente de novo em instantes.');
