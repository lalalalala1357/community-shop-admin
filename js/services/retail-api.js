import { commerceCall } from './commerce-api.js';
import { auth, onAuthStateChanged } from '../firebase.js';
let ready;
export const authReady = () => ready ||= new Promise(resolve => { const stop = onAuthStateChanged(auth, user => { stop(); resolve(user); }); });
export const retailCall = async (action, data = {}) => { await authReady(); return commerceCall('retail', { action, data }); };
export const escape = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
export const moneyMinor = value => `NT$ ${(Number(value || 0) / 100).toLocaleString('zh-TW', { maximumFractionDigits: 2 })}`;
export const minorInput = value => {
  const number = Number(value), minor = Math.round(number * 100);
  if (!Number.isFinite(number) || number < 0 || !Number.isSafeInteger(minor) || Math.abs(number * 100 - minor) > 0.00001) throw new Error('金額需為有效的非負數，最多兩位小數');
  return minor;
};
const fingerprint = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value))))].map(byte => byte.toString(16).padStart(2, '0')).join('');
export async function safeMutation(action, data, key = action) {
  const storage = `communityShop:operation:${auth.currentUser?.uid || 'guest'}:${data.storeId || 'main'}:${key}`;
  const digest = await fingerprint({ action, data });
  let pending;
  try { pending = JSON.parse(sessionStorage.getItem(storage) || 'null'); }
  catch { throw new Error('無法讀取待確認操作，請確認瀏覽器允許儲存'); }
  if (pending && pending.digest !== digest) throw new Error('上一筆操作結果尚未確認，請先用原內容重試；不要另開一筆收退款。');
  if (!pending) {
    pending = { action, digest, requestId: crypto.randomUUID(), data };
    try { sessionStorage.setItem(storage, JSON.stringify(pending)); } catch { throw new Error('無法保存操作識別碼，請確認瀏覽器允許儲存後再操作'); }
  }
  try {
    const result = await retailCall(action, { ...pending.data, requestId: pending.requestId });
    sessionStorage.removeItem(storage); return result;
  } catch (error) {
    if (['invalid-argument', 'failed-precondition', 'permission-denied', 'unauthenticated', 'not-found', 'aborted', 'resource-exhausted', 'already-exists'].includes(error.code)) sessionStorage.removeItem(storage);
    throw error;
  }
}
export function downloadJSON(value, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
