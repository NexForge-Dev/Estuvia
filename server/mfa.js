// Verificação em duas etapas do administrador: TOTP (RFC 6238, 6 dígitos, 30 s), compatível com
// Google Authenticator, Microsoft Authenticator, 1Password, Authy etc. Sem dependências.
//
// O painel admin vê os dados de todos os alunos e gera links de troca de senha: em produção ele só
// abre depois que o admin ativa o segundo fator (docs/26, item de MFA). Emergência (celular perdido):
// ADMIN_MFA_OFF=1 na Vercel libera o painel sem o código até o admin ativar de novo.
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from './config.js';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_S = 30;

export function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(str) {
  const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export const newSecret = () => base32Encode(crypto.randomBytes(20));

/** Código TOTP de 6 dígitos para o passo `counter` (padrão: agora). */
export function totp(secret, counter = Math.floor(Date.now() / 1000 / STEP_S)) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = crypto.createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const off = mac[mac.length - 1] & 15;
  const n = ((mac[off] & 127) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

/** Confere o código aceitando 1 passo de diferença no relógio (±30 s). Devolve o passo usado ou null. */
export function verifyTotp(secret, code, now = Date.now()) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c) || !secret) return null;
  const cur = Math.floor(now / 1000 / STEP_S);
  for (const d of [0, -1, 1]) {
    const a = Buffer.from(totp(secret, cur + d)), b = Buffer.from(c);
    if (crypto.timingSafeEqual(a, b)) return cur + d;
  }
  return null;
}

export const otpauthUrl = (secret, email) =>
  `otpauth://totp/${encodeURIComponent(`Estuvia:${email}`)}?secret=${secret}&issuer=Estuvia&algorithm=SHA1&digits=6&period=${STEP_S}`;

// Desafio entre a senha correta e o código: vale 5 min e NÃO é sessão. É assinado com uma chave
// derivada (não a das sessões), então nunca passa em requireAuth mesmo se alguém o puser no cookie.
const CHALLENGE_KEY = crypto.createHmac('sha256', config.jwtSecret).update('estuvia:mfa-desafio:v1').digest();
export const mfaChallenge = (user) => jwt.sign({ sub: user.id, v: user.tokenVersion, mfa: 1 }, CHALLENGE_KEY, { algorithm: 'HS256', expiresIn: '5m' });
export function readChallenge(token) {
  try {
    const p = /** @type {import('jsonwebtoken').JwtPayload} */ (jwt.verify(String(token || ''), CHALLENGE_KEY, { algorithms: ['HS256'] }));
    return p.mfa === 1 ? p : null;
  } catch { return null; }
}

export const mfaActive = (user) => Boolean(user?.mfa?.ativo && user.mfa.segredo);
// No login: com ADMIN_MFA_OFF=1 (emergência) a senha basta, mesmo com o segundo fator ativo.
export const mfaAtLogin = (user) => mfaActive(user) && process.env.ADMIN_MFA_OFF !== '1';
// Em produção o painel admin exige o segundo fator ativo (exceto as rotas que o ativam).
export const mfaRequired = (user) => config.isProd && process.env.ADMIN_MFA_OFF !== '1' && !mfaActive(user);
