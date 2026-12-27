import { retailCall } from './retail-api.js';
import { useEmulators } from '../commerce-config.js';
const query = new URLSearchParams(location.search);
export function currentStore() {
  let id = query.get('store');
  if (!id) { try { id = localStorage.getItem('communityShop:store'); } catch {} }
  return /^[A-Za-z0-9_-]{1,128}$/.test(id || '') ? id : 'main';
}
export function setStore(id) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('門市設定不正確');
  try { localStorage.setItem('communityShop:store', id); } catch {}
  const url = new URL(location.href); url.searchParams.set('store', id); location.href = url.href;
}
export function shopHref(path) {
  const url = new URL(path, location.href); url.searchParams.set('store', currentStore());
  if (useEmulators) url.searchParams.set('emulator', '1');
  return url.pathname + url.search + url.hash;
}
let profilePromise;
export const loadProfile = () => profilePromise ||= retailCall('public.profile', { storeId: currentStore() });
document.addEventListener('click', event => {
  const anchor = event.target.closest('a[href]'); if (!anchor) return;
  const url = new URL(anchor.href, location.href);
  if (url.origin === location.origin && url.pathname.endsWith('.html')) anchor.href = shopHref(anchor.getAttribute('href'));
}, true);
