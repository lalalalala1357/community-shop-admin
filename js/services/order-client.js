import { settledMap } from './batch-core.js';
import { commerceCall } from './commerce-api.js';
import { useEmulators } from '../commerce-config.js';

const storageKey = useEmulators ? 'communityShopDemoReceipts' : 'communityShopPrivateReceipts';
const pendingKey = `${storageKey}:pending`;
export function newSecret() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
const digest = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(byte => byte.toString(16).padStart(2, '0')).join('');
const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback)); }
  catch { throw new Error('無法讀取本機查詢資料，請先確認瀏覽器儲存空間。'); }
};
const save = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { throw new Error('無法保存查詢碼，請確認瀏覽器允許儲存後再預訂。'); }
};
export function rememberAccess(orderId, accessToken, phoneHash = '') {
  const receipts = read(storageKey, {});
  receipts[orderId] = { accessToken, phoneHash: phoneHash || receipts[orderId]?.phoneHash || '', savedAt: new Date().toISOString() };
  save(storageKey, receipts);
}
export function accessFor(orderId) {
  const token = new URLSearchParams(location.hash.slice(1)).get('key');
  if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) {
    history.replaceState(null, '', location.pathname + location.search);
    return token;
  }
  return read(storageKey, {})[orderId]?.accessToken || '';
}
export function privateOrderHref(orderId, accessToken = accessFor(orderId)) {
  const query = new URLSearchParams({ id: orderId });
  if (useEmulators) query.set('emulator', '1');
  return `order-detail.html?${query}${accessToken ? `#key=${encodeURIComponent(accessToken)}` : ''}`;
}
export async function submitOrder(payload) {
  const fingerprint = await digest(JSON.stringify(payload));
  let pending = read(pendingKey, null);
  if (pending && pending.fingerprint !== fingerprint) throw new Error('上一筆預訂結果尚未確認，請先用原內容重試，避免重複下單。');
  if (!pending) {
    pending = { requestId: crypto.randomUUID(), accessToken: newSecret(), fingerprint, payload };
    save(pendingKey, pending);
  }
  let result;
  try { result = await commerceCall('createOrder', { ...payload, requestId: pending.requestId, accessToken: pending.accessToken }); }
  catch (error) {
    if (['invalid-argument', 'failed-precondition', 'resource-exhausted', 'permission-denied', 'unauthenticated'].includes(error.code)) localStorage.removeItem(pendingKey);
    throw error;
  }
  const phoneHash = await digest(String(payload.phone).replace(/\D/g, ''));
  rememberAccess(result.orderId, pending.accessToken, phoneHash);
  localStorage.removeItem(pendingKey);
  return { ...result, accessToken: pending.accessToken };
}
export function pendingOrderFor(productId) {
  const pending = read(pendingKey, null);
  return pending?.payload?.productId === productId ? pending.payload : null;
}
export async function recoverPendingOrder() {
  const pending = read(pendingKey, null);
  if (!pending) throw new Error('目前沒有待確認的預訂');
  const result = await commerceCall('resolveOrderRequest', { requestId: pending.requestId, accessToken: pending.accessToken });
  if (!result.orderId) throw new Error('尚未確認送出結果，請用原內容重試預訂。');
  rememberAccess(result.orderId, pending.accessToken, await digest(String(pending.payload.phone).replace(/\D/g, '')));
  localStorage.removeItem(pendingKey);
  return { ...result, accessToken: pending.accessToken };
}
export async function retryPendingOrder() {
  const pending = read(pendingKey, null);
  if (!pending?.payload) throw new Error('目前沒有待確認的預訂');
  return submitOrder(pending.payload);
}
export async function queryOrder(orderId, accessToken = accessFor(orderId)) {
  if (!accessToken) throw new Error('請輸入訂單查詢碼；舊訂單可向店家確認身分後取得查詢碼。');
  const order = await commerceCall('getOrder', { orderId, accessToken });
  rememberAccess(orderId, accessToken);
  return order;
}
export async function querySavedOrders(phone, { offset = 0, pageSize = 20 } = {}) {
  const phoneHash = await digest(String(phone).replace(/\D/g, ''));
  const receipts = Object.entries(read(storageKey, {})).filter(([, receipt]) => receipt.phoneHash === phoneHash)
    .sort((a, b) => String(b[1].savedAt || '').localeCompare(String(a[1].savedAt || '')) || a[0].localeCompare(b[0]));
  if (!receipts.length) throw new Error('此裝置沒有已保存的訂單。跨裝置或舊訂單請使用查詢碼，或向店家核對身分後取得查詢碼。');
  const size = Math.min(20, Math.max(1, Number(pageSize) || 20));
  const selected = receipts.slice(offset, offset + size);
  const results = await settledMap(selected, ([orderId, receipt]) => queryOrder(orderId, receipt.accessToken), 3);
  return {
    orders: results.filter(row => row.status === 'fulfilled').map(row => row.value),
    failures: results.flatMap((row, index) => row.status === 'rejected' ? [{ orderId: selected[index][0], message: row.reason?.message || '查詢失敗，請稍後重試' }] : []),
    nextOffset: offset + selected.length < receipts.length ? offset + selected.length : null
  };
}

export function forgetSavedAccess() { localStorage.removeItem(storageKey); }
