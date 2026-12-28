import { currentStore } from '../services/site-context.js';
import { commerceCall } from '../services/commerce-api.js';

let acceptingOrders = false;
let serviceAvailable = false;
let initialCheck = true;
const banner = document.createElement('div');
banner.id = 'commerceStatus';
banner.className = 'notice commerce-status';
banner.setAttribute('role', 'status');
banner.setAttribute('aria-live', 'polite');
const main = document.querySelector('main');
main?.prepend(banner);
const isAdmin = document.querySelector('.logoutBtn') !== null;
function render() {
  if (main?.isConnected && banner.parentNode !== main) main.prepend(banner);
  banner.hidden = initialCheck || (acceptingOrders && !isAdmin);
  const message = !serviceAvailable ? '預訂與查詢服務目前無法連線，請稍後重試；若已送出預訂，請先確認原訂單結果。' : acceptingOrders ? '預訂服務正常，正在接受新訂單。' : '目前暫停接受新訂單；既有訂單仍可查詢。請稍後再試或聯絡店家。';
  if (banner.textContent !== message) banner.textContent = message;
  for (const button of document.querySelectorAll('#openOrderModalBtn, #orderSubmitBtn, .product-sticky-order')) {
    if (!acceptingOrders && !button.disabled) { button.dataset.maintenanceDisabled = 'true'; button.disabled = true; }
    else if (acceptingOrders && button.dataset.maintenanceDisabled) { delete button.dataset.maintenanceDisabled; button.disabled = false; }
  }
}
async function refresh() {
  try { acceptingOrders = (await commerceCall('commerceStatus', { storeId: currentStore() })).acceptingOrders === true; serviceAvailable = true; }
  catch { acceptingOrders = false; serviceAvailable = false; }
  initialCheck = false;
  render();
}
new MutationObserver(render).observe(document.body, { childList: true, subtree: true });
render();
refresh();
setInterval(() => { if (!document.hidden) refresh(); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
