// Minimal client for monobank acquiring (https://api.monobank.ua/docs/acquiring.html) and webhook signature check.
// No SDK on purpose: the whole thing fits on one screen and there is nothing to update.
import { createPublicKey, verify } from 'node:crypto';

const API = 'https://api.monobank.ua/api/merchant';
export const UAH = 980;

export async function mono(method, path, body) {
  const token = process.env.MONO_ACQUIRING_TOKEN;
  if (!token) throw new Error('MONO_ACQUIRING_TOKEN is not set');
  const res = await fetch(API + path, {
    method,
    headers: { 'X-Token': token, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`monobank ${method} ${path.split('?')[0]}: ${json.errText || json.errCode || `HTTP ${res.status}`}`);
  return json;
}

/** Amounts are whole numbers in kopiykas everywhere: 4200 is 42.00 UAH. */
export const createInvoice = (invoice) => mono('POST', '/invoice/create', { ccy: UAH, ...invoice });
export const invoiceStatus = (invoiceId) => mono('GET', `/invoice/status?invoiceId=${encodeURIComponent(invoiceId)}`);
/** Gives the money back: the whole payment, or only `amount`. `extRef` is your own id of the refund. */
export const refund = (invoiceId, { amount, extRef, items } = {}) => mono('POST', '/invoice/cancel', { invoiceId, amount, extRef, items });

/** True when X-Sign (base64, ECDSA over SHA-256) belongs to these RAW body bytes. */
export function signatureFits(rawBody, xSign, publicKeyBase64) {
  if (!xSign || !publicKeyBase64) return false;
  try {
    const key = createPublicKey(Buffer.from(publicKeyBase64, 'base64').toString('utf8'));
    return verify('sha256', rawBody, key, Buffer.from(String(xSign), 'base64'));
  } catch { return false; }
}

/**
 * Checks webhooks. monobank asks to keep its public key and to load it again only when a signature stops fitting,
 * so a wrong signature reloads the key, at most once a minute (or anyone could make this server call the bank all day).
 */
export function webhookVerifier(loadKey = async () => (await mono('GET', '/pubkey')).key, now = Date.now) {
  let key = null;
  let loadedAt = -Infinity;
  const load = async () => { loadedAt = now(); key = await loadKey(); };
  return async function check(rawBody, xSign) {
    if (!key) await load();
    if (signatureFits(rawBody, xSign, key)) return true;
    if (now() - loadedAt < 60_000) return false;
    await load();
    return signatureFits(rawBody, xSign, key);
  };
}
