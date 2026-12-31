import { auth, onAuthStateChanged, signOut } from '../firebase.js';
import { retailCall, safeMutation, escape as e, moneyMinor, minorInput, downloadJSON, authReady } from '../services/retail-api.js';
import { uploadProductImages, resizeDataUrl } from '../services/image-client.js';
import { useEmulators, commerceConfig } from '../commerce-config.js';
import { csvCell } from '../services/csv-core.js';

const root = document.querySelector('#retailWorkspace');
const params = new URLSearchParams(location.search);
let orderStatus = '已下單';
let storeId = params.get('store') || 'main', user, stores = [], tab = params.get('view') || 'orders', rows = [], cursor = null, generation = 0;
const can = cap => user?.capabilities.includes('*') || user?.capabilities.includes(cap);
const context = data => ({ storeId, ...data });
const tabs = [
  ['orders', '訂單', 'orders.read'], ['requests', '客人異動申請', 'requests.manage'], ['products', '商品', 'products.manage'],
  ['campaigns', '開團批次', 'campaigns.manage'], ['announcements', '門市公告', 'announcements.manage'], ['wishes', '願望處理', 'wishes.manage'], ['stock', '實物庫存', 'inventory.manage'], ['purchases', '進貨', 'purchases.manage'],
  ['suppliers', '供應商', 'suppliers.manage'], ['shifts', '交班', 'shifts.manage'], ['notifications', '通知待辦', 'notifications.manage'],
  ['reports', '營運報表', 'reports.read'], ['coupons', '優惠活動', 'coupons.manage'], ['customers', '會員資料', 'staff.manage'],
  ['privacy', '個資申請', 'staff.manage'], ['staff', '帳號與權限', 'staff.manage'], ['settings', '店家資訊與接單', 'settings.manage'],
  ['stores', '門市管理', 'stores.manage'], ['tools', '備份與資料檢查', 'backup.export']
];
const descriptions = {
  orders: '先備好商品，客人來了再收現金、交貨。', products: '上架好物、設定售價與取貨時間。',
  purchases: '記下進貨品項，到貨後再核對入庫。', shifts: '開始收銀、核對現金，結束時完成交班。',
  requests: '查看客人提出的修改或取消，核對後再回覆。', stock: '核對實際商品數量，記錄盤點與異動。',
  notifications: '查看需要聯絡的客人，聯絡完成後留下紀錄。', reports: '查看收款、退款與銷售情況。',
  settings: '更新客人看到的店家資訊，調整是否接受新訂單。', tools: '備份與資料檢查，建議由店主操作。'
};
const navPaths = {
  orders: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  products: '<path d="m3 7 9-4 9 4v10l-9 4-9-4ZM3 7l9 4 9-4M12 11v10"/>',
  purchases: '<path d="M3 6h11v12H3zM14 10h4l3 4v4h-7M7 20h.01M18 20h.01"/>',
  shifts: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 10h18M8 15h2M15 15h2"/>'
};
function navIcon(id) { return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${navPaths[id] || ''}</svg>`; }
function syncWorkspaceHeading() {
  root.querySelector('#workspaceTitle').textContent = tabs.find(item => item[0] === tab)?.[1] || '店家後台';
  root.querySelector('#workspaceDescription').textContent = descriptions[tab] || '選擇資料，查看詳情或進行管理。';
  document.title = `${tabs.find(item => item[0] === tab)?.[1] || '店家後台'}｜社區團購站店家後台`;
  root.querySelectorAll('[data-tab]').forEach(button => { button.classList.toggle('active', button.dataset.tab === tab); if (button.dataset.tab === tab) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current'); });
  root.querySelector('#workspaceSearchForm').hidden = ['settings', 'stores', 'reports', 'tools'].includes(tab);
  root.querySelector('#orderFilters').hidden = tab !== 'orders';
  root.querySelector('#workspaceSearch').placeholder = tab === 'orders' ? '客人姓名、手機或訂單編號' : '輸入名稱或關鍵字';
  root.querySelector('#workspaceSearchLabel').textContent = tab === 'orders' ? '找客人的訂單' : '搜尋目前資料';
  root.querySelectorAll('[data-order-status]').forEach(button => { button.classList.toggle('active', button.dataset.orderStatus === orderStatus); button.setAttribute('aria-pressed', String(button.dataset.orderStatus === orderStatus)); });
}
function message(value, bad = false) { const node = document.querySelector('#workspaceNotice'); if (node) { node.textContent = value; node.classList.toggle('danger', bad); } }
function localDate(value) { if (!value) return ''; const date = new Date(value); if (!Number.isFinite(date.getTime())) return ''; date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); return date.toISOString().slice(0, 16); }
function field(name, label, type = 'text', value = '', options = {}) {
  const id = `retail-${name}`, required = options.required ? 'required' : '';
  if (type === 'checkbox') return `<label class="retail-check"><input id="${id}" name="${name}" type="checkbox" ${value ? 'checked' : ''}>${e(label)}</label>`;
  if (type === 'textarea') return `<label for="${id}">${e(label)}<textarea id="${id}" name="${name}" maxlength="${options.max || 5000}" ${required}>${e(value)}</textarea></label>`;
  if (type === 'select') return `<label for="${id}">${e(label)}<select id="${id}" name="${name}" ${required}>${(options.items || []).map(item => `<option value="${e(item.value)}" ${String(item.value) === String(value) ? 'selected' : ''}>${e(item.label)}</option>`).join('')}</select></label>`;
  return `<label for="${id}">${e(label)}<input id="${id}" name="${name}" type="${type}" value="${e(type === 'datetime-local' ? localDate(value) : value)}" ${type === 'number' ? `step="${options.step || 1}" min="${options.min ?? 0}"` : ''} ${options.readonly ? 'readonly' : ''} ${required} ${options.max ? `maxlength="${options.max}"` : ''}></label>`;
}
function dialog(title, body, saveLabel = '儲存') {
  document.querySelector('#retailDialog')?.remove();
  const focus = document.activeElement, node = document.createElement('div'); node.id = 'retailDialog'; node.className = 'retail-dialog';
  node.setAttribute('role', 'dialog'); node.setAttribute('aria-modal', 'true'); node.setAttribute('aria-labelledby', 'retailDialogTitle');
  node.innerHTML = `<section class="card retail-dialog-panel"><div class="section-head"><h2 id="retailDialogTitle">${e(title)}</h2><button class="btn secondary inline" type="button" data-close-dialog>關閉</button></div><form id="retailDialogForm" class="form retail-form">${body}<p id="retailDialogError" class="notice" role="alert"></p>${saveLabel ? `<button class="btn" type="submit">${e(saveLabel)}</button>` : ''}</form></section>`;
  document.body.append(node); document.body.classList.add('retail-modal-open');
  const form = node.querySelector('form'); let busy = false;
  const close = () => { if (busy) return; node.remove(); document.body.classList.remove('retail-modal-open'); focus?.focus?.(); };
  node.querySelector('[data-close-dialog]').addEventListener('click', close);
  node.addEventListener('keydown', event => {
    if (event.key === 'Escape') close();
    if (event.key === 'Tab') {
      const controls = [...node.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]')].filter(control => !control.closest('[hidden]'));
      if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
      else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0]?.focus(); }
    }
  });
  setTimeout(() => node.querySelector('input, select, textarea, button')?.focus(), 0);
  return { form, node, close, error(value) { node.querySelector('#retailDialogError').textContent = value; }, submit(callback) {
    form.addEventListener('submit', async event => {
      event.preventDefault(); if (busy) return; busy = true;
      form.querySelector('button[type="submit"]')?.setAttribute('disabled', '');
      node.querySelector('#retailDialogError').textContent = '';
      try { await callback(Object.fromEntries(new FormData(form)), form); busy = false; close(); await load(true); message('已完成。'); }
      catch (error) { node.querySelector('#retailDialogError').textContent = error.message || '操作失敗，請稍後重試'; }
      finally { busy = false; form.querySelector('button[type="submit"]')?.removeAttribute('disabled'); }
    });
  } };
}
async function all(entity, targetStore = storeId) {
  const result = []; let cursor = null;
  do {
    const page = await retailCall('entity.list', { storeId: targetStore, entity, cursor }); result.push(...page.items); cursor = page.cursor;
    if (result.length > 1000) throw new Error('選項較多，請先用搜尋縮小資料範圍');
  } while (cursor);
  return result;
}
const optionRows = (items, blank = '請選擇') => [{ value: '', label: blank }, ...items.map(item => ({ value: item.id, label: item.name || item.productName || item.id }))];
function lineEditor(form, products, { costs = false } = {}) {
  const wrapper = form.querySelector('[data-lines]'), button = form.querySelector('[data-add-line]');
  function add(value = {}) {
    if (wrapper.children.length >= 20) throw new Error('每張採購單最多 20 項');
    const row = document.createElement('div'); row.className = 'retail-line-editor';
    row.innerHTML = `<label>商品<select data-product required>${optionRows(products).map(item => `<option value="${e(item.value)}" ${item.value === value.productId ? 'selected' : ''}>${e(item.label)}</option>`).join('')}</select></label><label>數量<input data-quantity type="number" min="1" step="1" value="${value.quantity || 1}" required></label>${costs ? `<label>採購單價<input data-cost type="number" min="0" step="0.01" value="${value.unitCostMinor === undefined ? '' : value.unitCostMinor / 100}" required></label>` : ''}<button class="btn secondary inline" type="button" data-remove-line>移除</button>`;
    row.querySelector('[data-remove-line]').addEventListener('click', () => row.remove()); wrapper.append(row);
  }
  button.addEventListener('click', () => { try { add(); } catch (error) { message(error.message, true); } });
  add();
  return { add, clear() { wrapper.replaceChildren(); }, values() { return [...wrapper.children].map(row => ({ productId: row.querySelector('[data-product]').value, quantity: Number(row.querySelector('[data-quantity]').value), ...(costs ? { unitCostMinor: minorInput(row.querySelector('[data-cost]').value) } : {}) })); } };
}
async function editEntity(entity, record) {
  const old = record ? await retailCall('entity.get', context({ entity, id: record.id })) : {};
  let body = '';
  if (entity === 'products') {
    const [campaigns, products] = await Promise.all([all('campaigns'), all('products')]);
    body = '<fieldset><legend>商品基本資料</legend>' + field('name', '商品名稱', 'text', old.name, { required: true }) +
      field('price', '售價（元）', 'number', old.price ?? '', { required: true, step: '0.01' }) +
      field('category', '分類', 'text', old.category || '其他', { required: true }) + field('spec', '規格（例如：一盒 6 入）', 'text', old.spec) +
      '<label>商品圖片（最多 4 張）<input name="images" type="file" accept="image/jpeg,image/png,image/webp" multiple></label>' +
      (old.imageUrls?.length ? `<p class="form-help">已保留 ${old.imageUrls.length} 張圖片。不選新檔案就保留原圖。</p>` : '') + '</fieldset><fieldset><legend>預訂與取貨</legend>' +
      field('deadline', '收單截止時間', 'datetime-local', old.deadline, { required: true }) + field('pickupTime', '可以取貨的時間', 'datetime-local', old.pickupTime, { required: true }) +
      field('pickupLocation', '取貨地點', 'text', old.pickupLocation, { required: true }) + field('stockLimit', '可預訂數量（0 表示不限量）', 'number', old.stockLimit || 0) + '</fieldset>' +
      '<details class="checkout-optional"><summary>商品說明、其他規格與進階設定</summary><div class="retail-stack">' +
      field('description', '商品說明', 'textarea', old.description) + field('sku', '商品編號', 'text', old.sku) +
      field('variantLabel', '本規格名稱（例如：大包、原味）', 'text', old.variantLabel) +
      field('parentProductId', '同系列商品（選填）', 'select', old.parentProductId, { items: optionRows(products.filter(item => item.id !== old.id), '獨立商品') }) +
      field('campaignId', '加入開團批次（選填）', 'select', old.campaignId, { items: optionRows(campaigns, '不指定批次') }) +
      field('saleStart', '提早排定開賣時間（選填）', 'datetime-local', old.saleStart) + field('saleEnd', '排定停售時間（選填）', 'datetime-local', old.saleEnd) +
      '</div></details>' + field('isActive', '現在上架，讓客人看得到', 'checkbox', old.isActive === true);

  } else if (entity === 'campaigns') {
    body = field('name', '開團名稱', 'text', old.name, { required: true }) + field('description', '開團說明', 'textarea', old.description) + field('startsAt', '開始販售時間（選填）', 'datetime-local', old.startsAt) + field('deadline', '截單時間', 'datetime-local', old.deadline, { required: true }) + field('pickupTime', '取貨時間', 'datetime-local', old.pickupTime, { required: true }) + field('pickupLocation', '取貨地點', 'text', old.pickupLocation, { required: true }) + field('enabled', '開放本團預訂', 'checkbox', old.enabled === true);
  } else if (entity === 'suppliers') {
    body = field('name', '供應商名稱', 'text', old.name, { required: true }) + field('contact', '聯絡方式', 'textarea', old.contact) + field('note', '備註', 'textarea', old.note) + field('enabled', '可使用', 'checkbox', old.enabled !== false);
  } else if (entity === 'announcements') {
    body = field('title', '公告標題（選填）', 'text', old.title) + field('content', '公告內容', 'textarea', old.content, { required: true }) + field('isActive', '公開此公告', 'checkbox', old.isActive === true);
  } else if (entity === 'wishes') {
    const products = await all('products');
    body = `<p>${e(old.title)}／${old.votes || 0} 票</p><p>${e(old.description || '')}</p>` + field('adminReply', '店家回覆', 'textarea', old.adminReply || old.reply) + field('isAccepted', '已採納此願望', 'checkbox', old.isAccepted === true) + field('productId', '對應已開團商品（選填）', 'select', old.productId, { items: optionRows(products, '尚未開團') }) + field('isActive', '公開此願望', 'checkbox', old.isActive !== false);
  } else {
    body = '<p>優惠只調整到店應付現金，不會啟用線上付款。</p>' + field('code', '優惠碼（英文、數字、連字號）', 'text', old.code, { required: true, readonly: Boolean(old.id) }) + field('kind', '優惠方式', 'select', old.kind || 'fixed', { items: [{ value: 'fixed', label: '折抵固定金額' }, { value: 'percent', label: '依比例折抵' }] }) + field('value', '固定折抵金額／折抵百分比（例如 10 為折抵 10%）', 'number', old.value === undefined ? '' : old.kind === 'percent' ? old.value / 100 : old.value / 100, { required: true, step: '0.01' }) + field('minimum', '最低商品金額', 'number', (old.minimumMinor || 0) / 100, { step: '0.01' }) + field('maximum', '最高折抵金額（0 不另設上限）', 'number', (old.maximumMinor || 0) / 100, { step: '0.01' }) + field('usageLimit', '總使用次數上限（0 不另設上限）', 'number', old.usageLimit || 0) + field('startsAt', '開始時間（選填）', 'datetime-local', old.startsAt) + field('expiresAt', '結束時間', 'datetime-local', old.expiresAt, { required: true }) + field('memberOnly', '僅限已驗證信箱的會員使用', 'checkbox', old.memberOnly === true) + field('restoreOnUnpaidCancel', '未收款整單取消後恢復使用名額', 'checkbox', old.restoreOnUnpaidCancel === true) + field('enabled', '啟用優惠碼', 'checkbox', old.enabled === true);
  }
  const entityName = ({ products: '商品', campaigns: '開團', suppliers: '供應商', coupons: '優惠活動', announcements: '公告', wishes: '願望' })[entity] || '資料';
  const modal = dialog(`${record ? '編輯' : '新增'}${entityName}`, body, record ? '儲存變更' : `新增${entityName}`);
  modal.submit(async (data, form) => {
    const value = { ...data };
    for (const key of ['isActive', 'isAccepted', 'enabled', 'memberOnly', 'restoreOnUnpaidCancel']) if (modal.form.elements.namedItem(key)) value[key] = data[key] === 'on';
    for (const key of ['deadline', 'pickupTime', 'saleStart', 'saleEnd', 'startsAt', 'expiresAt']) if (value[key]) value[key] = new Date(value[key]).toISOString();
    if (entity === 'products') {
      value.priceMinor = minorInput(data.price); value.stockLimit = Number(data.stockLimit || 0);
      const files = [...form.elements.namedItem('images').files];
      if (files.length) { value.imageUrls = await uploadProductImages(files); value.thumbnail = await resizeDataUrl(value.imageUrls[0]); }
      delete value.images;
    }
    if (entity === 'coupons') { value.value = minorInput(data.value); value.minimumMinor = minorInput(data.minimum); value.maximumMinor = minorInput(data.maximum); value.usageLimit = Number(data.usageLimit || 0); }
    await safeMutation('entity.save', context({ entity, ...(old.id ? { id: old.id } : {}), expectedVersion: old.version || 0, value }), `save:${entity}:${old.id || 'new'}`);
  });
}
async function purchaseDialog(record) {
  if (record && record.status !== 'ordered') { message('此採購單已入庫，原始紀錄保留。'); return; }
  const [suppliers, products] = await Promise.all([all('suppliers'), all('products')]);
  const modal = dialog('採購單', field('supplierId', '供應商', 'select', record?.supplierId, { required: true, items: optionRows(suppliers.filter(item => item.enabled !== false)) }) + '<div data-lines class="retail-stack"></div><button class="btn secondary" type="button" data-add-line>新增採購品項</button>' + field('note', '採購備註', 'textarea', record?.note));
  const editor = lineEditor(modal.form, products, { costs: true }); if (record?.lines) { editor.clear(); record.lines.forEach(editor.add); }
  modal.submit(async data => { await safeMutation('purchase.save', context({ ...(record ? { id: record.id } : {}), expectedVersion: record?.version || 0, supplierId: data.supplierId, note: data.note, lines: editor.values() }), `purchase:${record?.id || 'new'}`); });
}
async function stockDialog(record) {
  const products = await all('products'); let version = record?.version || 0;
  const modal = dialog('實物盤點／庫存異動', '<p>這裡記錄實際拿得到的商品數量，不會直接覆寫預訂數量。</p>' + field('productId', '商品', 'select', record?.productId, { required: true, items: optionRows(products) }) + '<p id="stockCurrent" class="notice"></p>' + field('operation', '記錄方式', 'select', 'count', { items: [{ value: 'count', label: '盤點：設定實際現存量' }, { value: 'adjust', label: '異動：填入增減量，減少請填負數' }] }) + field('quantity', '盤點數量／增減量', 'number', record?.onHand ?? '', { required: true, min: '-1000000' }) + field('unitCost', '每件成本（選填，未填不推算）', 'number', record?.unitCostMinor == null ? '' : record.unitCostMinor / 100, { step: '0.01' }) + field('reason', '盤點或異動原因', 'textarea', '', { required: true }) + field('tracking', '交貨時依實物庫存扣帳', 'checkbox', record?.tracking !== false));
  const refresh = async () => {
    const productId = modal.form.elements.namedItem('productId').value; if (!productId) return;
    const current = await retailCall('stock.get', context({ productId })); version = current.version || 0;
    modal.node.querySelector('#stockCurrent').textContent = current.onHand === undefined ? '此商品尚未建立實物盤點。' : `目前紀錄現存 ${current.onHand} 件，請依實物核對後儲存。`;
  };
  modal.form.elements.namedItem('productId').addEventListener('change', () => refresh().catch(error => modal.error(error.message)));
  if (record) await refresh();
  modal.submit(async data => { await safeMutation('stock.adjust', context({ productId: data.productId, expectedVersion: version, operation: data.operation, quantity: Number(data.quantity), ...(data.unitCost ? { unitCostMinor: minorInput(data.unitCost) } : {}), reason: data.reason, tracking: data.tracking === 'on' }), `stock:${data.productId}`); });
}
function orderDetails(order) {
  return `<div class="order-dialog-summary"><div class="order-card-heading"><div><strong>${e(order.customerName || '未填姓名')}</strong><p>${e(order.phone || '')}</p></div><strong>${moneyMinor(Math.round(Number(order.totalAmount) * 100))}</strong></div><p>${e(order.status)}／${e(order.paymentStatus || '未記錄')}</p><p class="order-reference">${e(order.orderId || order.id)}</p>${order.items?.length ? `<div class="order-items-preview">${order.items.map(item => `<div><span>${e(item.name)} ${e(item.variantLabel || '')}</span><span>預訂 ${item.quantity} 件</span></div>`).join('')}</div>` : `<p>${e(order.productName || '')} × ${Number(order.quantity || 0)}</p>`}<p>已收 ${moneyMinor(Math.round(Number(order.paidAmount || 0) * 100))}・已退 ${moneyMinor(Math.round(Number(order.refundAmount || 0) * 100))}</p>${order.note ? `<p>客人備註：${e(order.note)}</p>` : ''}</div>`;
}
async function orderDialog(record) {
  const order = await retailCall('entity.get', context({ entity: 'orders', id: record.id }));
  const cart = order.orderKind === 'cart', options = [];
  if (can('orders.edit') && order.status === '已下單') options.push({ value: 'ready', label: '標記可取貨' });
  if (can('orders.edit') && ['已下單', '可取貨'].includes(order.status) && (!cart || order.paymentStatus === '未收款')) options.push({ value: 'cancel', label: '取消整筆訂單' });
  if (can('cash.collect') && ['可取貨', '部分取貨'].includes(order.status)) options.push({ value: 'pickup', label: order.paymentStatus === '未收款' || order.paymentStatus === '未記錄' ? '現金收款並交貨' : '已收款，只確認交貨' });
  if (can('cash.refund') && (cart && ['已收款', '部分退款'].includes(order.paymentStatus) || !cart && order.paymentStatus === '需退款')) options.push({ value: 'refund', label: cart ? '按品項記錄現金退款' : '確認全額現金退款' });
  if (can('inventory.restock') && (cart && order.items.some(item => Math.min(item.deliveredQuantity, item.refundedQuantity - item.cancelledQuantity) > item.restockedQuantity) || !cart && order.stockDisposition === 'awaiting-return')) options.push({ value: 'restock', label: '確認實物退貨回庫' });
  const preferred = options.find(item => item.value === (order.status === '已下單' ? 'ready' : ['可取貨', '部分取貨'].includes(order.status) ? 'pickup' : ''))?.value || '';
  if (options.length && !preferred) options.unshift({ value: '', label: '只查看，不變更訂單' });
  const taskTitle = preferred === 'ready' ? '商品備好了？' : preferred === 'pickup' ? '收現金，交商品' : '查看與處理訂單';
  const modal = dialog(taskTitle, orderDetails(order) + (options.length ? `<details id="orderOtherActions" class="order-other-actions"><summary>取消、退款與其他處理</summary>${field('operation', '選擇其他處理方式', 'select', preferred, { items: options })}${!cart && can('orders.edit') && order.status !== '已取消' && ['未收款', '已收款'].includes(order.paymentStatus) ? '<button class="text-button" type="button" id="convertOrder">啟用這筆訂單的分批取貨／退款</button>' : ''}</details>` : '<p>這筆訂單目前沒有需要處理的項目。</p>') + '<div id="orderOperationFields"></div>', options.length ? '確認記錄' : '');
  const otherActions = modal.node.querySelector('#orderOtherActions');
  if (otherActions) modal.node.querySelector('#orderOperationFields').after(otherActions);
  function refreshFields() {
    const operation = modal.form.elements.namedItem('operation')?.value;
    modal.node.querySelectorAll('[data-operation]').forEach(button => { button.classList.toggle('active', button.dataset.operation === operation); button.setAttribute('aria-pressed', String(button.dataset.operation === operation)); });
    const save = modal.form.querySelector('button[type="submit"]');
    if (save) save.hidden = !operation;
    if (save) save.textContent = ({ ready: '確認商品備妥，可以取貨', pickup: '完成收款與交貨', refund: '確認已退還現金', restock: '確認商品已退回', cancel: '確認取消這筆訂單' })[operation] || '確認記錄';
    let body = '';
    if (operation === 'ready') body += '<p class="simple-task-hint">確認這筆訂單的商品都已備好。儲存後，客人在訂單裡會看到「可取貨」。</p>';
    if (cart && ['pickup', 'refund', 'restock'].includes(operation)) {
      const lines = order.items.map(item => {
        const max = operation === 'pickup' ? item.quantity - item.deliveredQuantity - item.cancelledQuantity : operation === 'refund' ? item.quantity - item.refundedQuantity : Math.min(item.deliveredQuantity, item.refundedQuantity - item.cancelledQuantity) - item.restockedQuantity;
        return `<label ${max <= 0 ? 'hidden' : ''}>${e(item.name)}（最多 ${Math.max(0, max)} 件）<input data-order-line="${e(item.productId)}" type="number" min="0" max="${Math.max(0, max)}" step="1" value="${Math.max(0, max)}"></label>`;
      }).join('');
      body += operation === 'pickup' ? `<div class="pickup-items"><strong>這次交給客人的商品</strong>${order.items.filter(item => item.quantity - item.deliveredQuantity - item.cancelledQuantity > 0).map(item => `<p>${e(item.name)} <b>× ${item.quantity - item.deliveredQuantity - item.cancelledQuantity}</b></p>`).join('')}</div><details class="partial-pickup"><summary>只交付部分商品？在這裡調整</summary><p class="form-help">第一次取貨仍收整筆訂單金額；之後取貨不會重收。</p><div class="retail-stack">${lines}</div></details>` : lines;
    }
    if (operation === 'pickup' && ['未收款', '未記錄'].includes(order.paymentStatus || '未記錄')) {
      const due = Math.round(Number(order.totalAmount) * 100);
      body += `<div class="cash-due"><span>這筆應收現金</span><strong>${moneyMinor(due)}</strong></div>` + field('cashTendered', '客人拿給你的現金（元）', 'number', '', { required: true, step: '0.01' }) + `<div class="cash-shortcuts" aria-label="快速填入收到的現金">${[due, ...[50000, 100000].filter(value => value > due)].map((value, index) => `<button type="button" data-tender="${value}">${index === 0 ? '剛好 ' : ''}${moneyMinor(value)}</button>`).join('')}</div>`;
    }
    if (operation === 'pickup') body += '<p id="cashPreview" class="notice" aria-live="polite"></p>' + field('confirmCash', ['未收款', '未記錄'].includes(order.paymentStatus || '未記錄') ? '我已收好現金，並把本次商品交給客人' : '這筆已收款；本次商品已交給客人', 'checkbox', false);
    if (operation === 'refund') body += '<p id="refundPreview" class="notice"></p>' + field('confirmCash', '已核對金額，並實際退還現金', 'checkbox', false);
    if (operation === 'restock') body += field('confirmReturn', '商品已實際完整退回', 'checkbox', false) + field('confirmResellable', '已核對可再次販售', 'checkbox', false);
    if (['cancel', 'refund', 'restock'].includes(operation)) body += field('reason', '處理原因與核對結果', 'textarea', '', { required: true });
    modal.node.querySelector('#orderOperationFields').innerHTML = body;
    modal.node.querySelectorAll('[data-tender]').forEach(button => button.addEventListener('click', () => { modal.form.elements.namedItem('cashTendered').value = String(Number(button.dataset.tender) / 100); updateAmounts(); }));
    updateAmounts();
  }
  function updateAmounts() {
    if (!modal.form.querySelector('[type="submit"]')) return;
    const received = modal.form.elements.namedItem('cashTendered')?.value;
    const cash = modal.node.querySelector('#cashPreview');
    if (cash) { const due = ['未收款', '未記錄'].includes(order.paymentStatus || '未記錄') ? Math.round(order.totalAmount * 100) : 0; let tender = 0; try { tender = received ? minorInput(received) : 0; } catch {} cash.textContent = due ? !received ? '填好收到的現金，這裡會算出要找多少。' : tender >= due ? `請找客人 ${moneyMinor(tender - due)}` : `還差 ${moneyMinor(due - tender)}，請先收足金額。` : '這筆已收過款，本次只交貨，不用再收錢。'; }
    const operation = modal.form.elements.namedItem('operation')?.value;
    if (operation === 'pickup') {
      const requiresCash = ['未收款', '未記錄'].includes(order.paymentStatus || '未記錄');
      let sufficient = !requiresCash; try { if (requiresCash && received) sufficient = minorInput(received) >= Math.round(Number(order.totalAmount) * 100); } catch {}
      modal.form.querySelector('[type="submit"]').disabled = !sufficient || !modal.form.elements.namedItem('confirmCash')?.checked;
    } else modal.form.querySelector('[type="submit"]').disabled = false;
    const preview = modal.node.querySelector('#refundPreview');
    if (preview) {
      let amount = Math.round(Number(order.paidAmount || 0) * 100);
      if (cart) amount = [...modal.form.querySelectorAll('[data-order-line]')].reduce((sum, input) => { const item = order.items.find(item => item.productId === input.dataset.orderLine); const qty = Number(input.value); if (!Number.isSafeInteger(qty) || qty < 0 || qty + item.refundedQuantity > item.quantity) return sum; const prefix = n => Number(BigInt(item.totalMinor) * BigInt(n) / BigInt(item.quantity)); return sum + prefix(item.refundedQuantity + qty) - prefix(item.refundedQuantity); }, 0);
      preview.textContent = `本次應退現金：${moneyMinor(amount)}。退款不代表實物已回庫。`;
    }
  }
  modal.node.querySelectorAll('[data-operation]').forEach(button => button.addEventListener('click', () => { modal.form.elements.namedItem('operation').value = button.dataset.operation; refreshFields(); }));
  modal.form.elements.namedItem('operation')?.addEventListener('change', refreshFields); modal.form.addEventListener('input', updateAmounts); refreshFields();
  modal.node.querySelector('#convertOrder')?.addEventListener('click', async event => {
    if (!confirm('轉成明細模式後可分批取貨及退款，原訂單、付款與稽核紀錄會保留。確定繼續？')) return;
    event.target.disabled = true;
    try { await safeMutation('cart.convert', context({ orderId: order.id, expectedVersion: order.version || 0 }), `convert:${order.id}`); modal.close(); await load(true); }
    catch (error) { modal.error(error.message); event.target.disabled = false; }
  });
  if (!options.length) return;
  modal.submit(async data => {
    const operation = data.operation;
    if (['pickup', 'refund'].includes(operation) && data.confirmCash !== 'on') throw new Error('請先核對現金與交付狀況，再勾選確認');
    if (operation === 'restock' && (data.confirmReturn !== 'on' || data.confirmResellable !== 'on')) throw new Error('請先核對實物退回且可再次販售');
    const payload = context({ orderId: order.id, expectedVersion: order.version || 0, operation, reason: data.reason || '' });
    if (cart) {
      if (['pickup', 'refund', 'restock'].includes(operation)) payload.lines = [...modal.form.querySelectorAll('[data-order-line]')].map(input => ({ productId: input.dataset.orderLine, quantity: Number(input.value) })).filter(line => line.quantity > 0);
      Object.assign(payload, { confirmCashReceived: data.confirmCash === 'on', confirmHandedOver: data.confirmCash === 'on', confirmCashReturned: data.confirmCash === 'on', confirmReturnReceived: data.confirmReturn === 'on', confirmResellable: data.confirmResellable === 'on', ...(data.cashTendered ? { cashTendered: Number(data.cashTendered) } : {}) });
      await safeMutation('cart.operate', payload, `order:${order.id}`);
    } else {
      payload.operation = ({ pickup: order.paymentStatus === '已收款' ? 'deliverPaid' : 'cashPickup', refund: 'cashRefund', restock: 'restockReturn' })[operation] || operation;
      Object.assign(payload, { confirmCashReceived: data.confirmCash === 'on', confirmCashReturned: data.confirmCash === 'on', confirmReturnReceived: data.confirmReturn === 'on', confirmResellable: data.confirmResellable === 'on', ...(data.cashTendered ? { cashTendered: Number(data.cashTendered) } : {}) });
      await safeMutation('order.operate', payload, `order:${order.id}`);
    }
  });
}

async function receiveDialog(record) {
  const modal = dialog('核對到貨並入庫', `<p>供應商：${e(record.supplierName || '')}</p>${record.lines.map(item => `<label>${e(item.name)}：採購 ${item.quantity}／已到 ${item.receivedQuantity || 0}<input data-receive-line="${e(item.productId)}" type="number" min="0" max="${item.quantity - (item.receivedQuantity || 0)}" value="${item.quantity - (item.receivedQuantity || 0)}" step="1"></label>`).join('')}<p>採購金額 ${moneyMinor(record.totalMinor)}。入庫不代表已向供應商支付現金。</p>` + field('confirmReceived', '本次填寫數量的商品已實際到貨並核對完成', 'checkbox', false) + field('trackInventory', '啟用這些商品的實物扣帳', 'checkbox', true), '確認入庫');
  modal.submit(async data => { if (data.confirmReceived !== 'on') throw new Error('請先核對實際到貨'); await safeMutation('purchase.receive', context({ id: record.id, expectedVersion: record.version, confirmReceived: true, lines: [...modal.form.querySelectorAll('[data-receive-line]')].map(input => ({productId: input.dataset.receiveLine, quantity: Number(input.value)})).filter(line => line.quantity > 0), trackInventory: data.trackInventory === 'on' }), `receive:${record.id}`); });
}
async function requestDialog(record) {
  const order = await retailCall('entity.get', context({ entity: 'orders', id: record.orderId }));
  const modal = dialog('處理客人異動申請', orderDetails(order) + `<p>申請：${record.type === 'cancel' ? '取消訂單' : '修改資料'}</p><p>原因：${e(record.reason)}</p>${record.patch?.quantity ? `<p>希望數量：${record.patch.quantity}</p>` : ''}${record.patch?.note ? `<p>希望備註：${e(record.patch.note)}</p>` : ''}` + field('decision', '處理結果', 'select', 'rejected', { items: [{ value: 'rejected', label: '不核准並說明原因' }, { value: 'approved', label: '核准並更新訂單' }] }) + field('reason', '處理說明（不核准時必填）', 'textarea', ''));
  modal.submit(async data => { await safeMutation('request.decide', context({ id: record.id, expectedVersion: record.version, expectedOrderVersion: order.version || 0, decision: data.decision, reason: data.reason }), `request:${record.id}`); });
}
async function shiftDialog(record) {
  if (!record) {
    const modal = dialog('開始收銀班次', field('opening', '實際放入收銀處的備用金', 'number', '', { required: true, step: '0.01' }), '開始班次');
    modal.submit(async data => { await safeMutation('shift.operate', context({ operation: 'open', openingMinor: minorInput(data.opening) }), 'shift:open'); }); return;
  }
  const expected = record.openingMinor + record.collectedMinor - record.refundedMinor + (record.adjustmentMinor || 0);
  if (record.status === 'closed') { dialog('交班紀錄', `<p>預期現金 ${moneyMinor(record.expectedMinor)}</p><p>實點現金 ${moneyMinor(record.countedMinor)}</p><p>差異 ${moneyMinor(record.differenceMinor)}</p><p>${e(record.reason || '')}</p>`, ''); return; }
  const modal = dialog('現金交班', `<p>備用金 ${moneyMinor(record.openingMinor)}＋實收 ${moneyMinor(record.collectedMinor)}－退款 ${moneyMinor(record.refundedMinor)}＋現金異動 ${moneyMinor(record.adjustmentMinor || 0)}</p><p><strong>預期現金 ${moneyMinor(expected)}</strong></p>` + field('counted', '實際點收現金', 'number', '', { required: true, step: '0.01' }) + field('reason', '差異說明（有差異時必填）', 'textarea', ''), '確認交班');
  modal.submit(async data => { await safeMutation('shift.operate', context({ operation: 'close', id: record.id, expectedVersion: record.version, countedMinor: minorInput(data.counted), reason: data.reason }), `shift:close:${record.id}`); });
}
async function cashAdjustment(record) {
  const modal = dialog('記錄現金收入／支出', '<p>這是實際移入或移出收銀現金的紀錄。採購到貨不會自動產生現金支出。</p>' + field('direction', '異動方向', 'select', 'out', { items: [{ value: 'out', label: '現金支出' }, { value: 'in', label: '現金收入' }] }) + field('amount', '實際金額', 'number', '', { required: true, step: '0.01' }) + field('reason', '用途與原因', 'textarea', '', { required: true }) + field('confirmCashMoved', '現金已實際移入或移出', 'checkbox', false));
  modal.submit(async data => { if (data.confirmCashMoved !== 'on') throw new Error('請確認實際現金異動'); await safeMutation('shift.operate', context({ operation: 'adjust', id: record.id, expectedVersion: record.version, amountMinor: minorInput(data.amount) * (data.direction === 'out' ? -1 : 1), reason: data.reason, confirmCashMoved: true }), `shift:adjust:${record.id}`); });
}
async function notificationDialog(record) {
  if (!record) {
    const orders = await all('orders');
    const modal = dialog('建立通知待辦', field('orderId', '通知訂單', 'select', '', { required: true, items: [{ value: '', label: '請選擇訂單' }, ...orders.map(order => ({ value: order.id, label: `${order.id} ${order.customerName || ''} ${order.productName || ''}` }))] }) + field('template', '通知內容', 'select', 'ready', { items: [{ value: 'ready', label: '已可取貨' }, { value: 'reminder', label: '提醒取貨' }, { value: 'change', label: '訂單異動' }] }) + '<p>建立後由店員使用既有聯絡方式發送，不會自動寄信或傳送簡訊。</p>');
    modal.submit(async data => { await safeMutation('notification.create', context(data), 'notification:new'); }); return;
  }
  const modal = dialog('通知處理紀錄', `<p>電話：${e(record.phone || '未提供')}／LINE：${e(record.lineId || '未提供')}</p><label>可複製的通知文字<textarea id="notificationText" readonly>${e(record.message)}</textarea></label><button class="btn secondary" id="copyNotification" type="button">複製通知文字</button>` + field('status', '處理結果', 'select', record.status, { items: [{ value: 'pending', label: '待處理' }, { value: 'sent', label: '已人工發送' }, { value: 'failed', label: '未送達／發送失敗' }] }) + field('note', '處理說明（失敗時必填）', 'textarea', record.resultNote || '') + field('confirmSent', '已透過既有聯絡方式實際發送', 'checkbox', false));
  modal.node.querySelector('#copyNotification').addEventListener('click', async () => { try { await navigator.clipboard.writeText(record.message); modal.error('通知文字已複製，尚未標記為發送。'); } catch { modal.error('請選取上方文字手動複製。'); } });
  modal.submit(async data => { await safeMutation('notification.mark', context({ id: record.id, expectedVersion: record.version, status: data.status, note: data.note, confirmSent: data.confirmSent === 'on' }), `notification:${record.id}`); });
}
async function staffDialog(record) {
  const modal = dialog(record ? '設定成員權限' : '加入店員', '<p>請成員先在客人網站的會員頁建立帳號，再以電子郵件加入。這裡不會自動發送邀請或建立密碼。</p>' + field('name', '成員姓名', 'text', record?.name, { required: true }) + field('email', '已建立帳號的電子郵件', 'email', record?.email, { required: !record?.id, readonly: Boolean(record?.id) }) + field('role', '工作角色', 'select', record?.role || 'cashier', { items: [{ value: 'cashier', label: '收銀與取貨' }, { value: 'purchaser', label: '商品與採購' }, { value: 'manager', label: '門市主管' }, { value: 'owner', label: '店主' }] }) + field('scope', '可操作門市', 'select', record?.storeIds?.includes('*') ? '*' : 'current', { items: [{ value: 'current', label: '目前門市' }, ...(user.storeIds.includes('*') ? [{ value: '*', label: '全部門市' }] : [])] }) + field('enabled', '啟用此成員', 'checkbox', record?.enabled !== false));
  modal.submit(async data => { await safeMutation('staff.save', context({ ...(record?.id ? { uid: record.id } : {}), email: data.email || '', name: data.name, role: data.role, storeIds: data.scope === '*' ? ['*'] : [storeId], enabled: data.enabled === 'on', expectedVersion: record?.version || 0 }), `staff:${record?.id || 'new'}`); });
}
async function transferDialog() {
  const sources = await all('products');
  const modal = dialog('門市實物調貨', field('productId', '來源商品', 'select', '', { required: true, items: optionRows(sources) }) + field('targetStoreId', '目的門市', 'select', '', { required: true, items: [{ value: '', label: '請選擇門市' }, ...stores.filter(store => store.id !== storeId).map(store => ({ value: store.id, label: store.name }))] }) + field('targetProductId', '目的門市相同編號商品', 'select', '', { required: true, items: [] }) + field('quantity', '實際調貨數量', 'number', '', { required: true }) + field('reason', '調貨原因', 'textarea', '', { required: true }) + field('confirmTransferred', '實物已完成移交並核對', 'checkbox', false));
  modal.form.elements.namedItem('targetStoreId').addEventListener('change', async event => {
    try { const items = event.target.value ? await all('products', event.target.value) : []; const select = modal.form.elements.namedItem('targetProductId'); select.innerHTML = optionRows(items).map(item => `<option value="${e(item.value)}">${e(item.label)}</option>`).join(''); } catch (error) { modal.error(error.message); }
  });
  modal.submit(async data => { await safeMutation('stock.transfer', context({ ...data, quantity: Number(data.quantity), confirmTransferred: data.confirmTransferred === 'on' }), 'stock:transfer'); });
}
function rowCard(row, index) {
  let title = row.name || row.title || row.productName || row.id, detail = '', actions = [];
  if (tab === 'orders') {
    const next = row.status === '已下單' && can('orders.edit') ? '商品備好了' : ['可取貨', '部分取貨'].includes(row.status) && can('cash.collect') ? (['未收款', '未記錄'].includes(row.paymentStatus || '未記錄') ? '收款交貨' : '確認交貨') : '查看訂單';
    return `<article class="card card-body retail-record"><div class="order-card-heading"><h3>${e(row.customerName || '未填姓名')}</h3><strong class="order-amount">${moneyMinor(Math.round(Number(row.totalAmount || 0) * 100))}</strong></div><div class="order-badges"><span class="order-badge ${['可取貨', '部分取貨'].includes(row.status) ? 'ready' : row.status === '已下單' ? 'waiting' : ''}">${e(row.status)}</span><span class="order-badge">${e(row.paymentStatus || '未記錄')}</span></div><p class="order-reference">${e(row.orderId || row.id)}</p><div class="order-contact"><a href="tel:${e(String(row.phone || '').replace(/[^0-9+]/g, ''))}" aria-label="撥打 ${e(row.customerName || '客人')} 的電話">${e(row.phone || '未留電話')}</a></div><div class="order-items-preview">${row.items?.length ? row.items.slice(0, 3).map(item => `<div><span>${e(item.name)}</span><span>× ${Number(item.quantity || 0)}</span></div>`).join('') + (row.items.length > 3 ? `<div>還有 ${row.items.length - 3} 項商品</div>` : '') : `<div><span>${e(row.productName || '預訂商品')}</span><span>× ${Number(row.quantity || 0)}</span></div>`}</div><div class="pill-row"><button class="btn record-primary" type="button" data-row="${index}" data-action="order">${next}</button></div></article>`;
  }
  else if (['products', 'campaigns', 'suppliers', 'coupons', 'announcements', 'wishes'].includes(tab)) {
    detail = tab === 'announcements' ? `<p>${e(row.content)}</p><p>${row.isActive ? '公開' : '隱藏'}</p>` : tab === 'wishes' ? `<p>${row.votes || 0} 票／${row.isAccepted ? '已採納' : '待評估'}</p><p>${e(row.adminReply || row.description || '')}</p>` : tab === 'products' ? `<p>${e(row.variantLabel || row.spec || '')}／${moneyMinor(Math.round(Number(row.price || 0) * 100))}</p><p>預訂 ${Number(row.soldCount || 0)}／${row.stockLimit ? row.stockLimit : '不限量'}；${row.isActive && !row.archivedAt ? '上架' : '下架／封存'}</p>` : tab === 'coupons' ? `<p>${e(row.code)}／已使用 ${row.usedCount || 0} 次／${row.enabled ? '啟用' : '停用'}</p>` : `<p>${e(row.contact || row.pickupLocation || '')}</p><p>${row.enabled === false ? '停用' : '可使用'}</p>`;
    actions = [['edit', '編輯'], ['archive', tab === 'products' ? '封存' : '停用']];
  } else if (tab === 'stock') { detail = `<p>實物現存 ${row.onHand} 件／${row.tracking ? '交貨會扣帳' : '僅作紀錄'}</p><p>每件成本 ${row.unitCostMinor == null ? '未記錄' : moneyMinor(row.unitCostMinor)}</p>`; actions = [['stock', '盤點／異動']]; }
  else if (tab === 'purchases') { title = row.supplierName || '採購單'; detail = `<p>${row.lines?.length || 0} 項／${moneyMinor(row.totalMinor)}／${row.status === 'received' ? '已入庫' : row.status === 'partial' ? '部分到貨' : '待到貨'}</p>${(row.lines || []).map(line => `<p>${e(line.name)} × ${line.quantity}</p>`).join('')}`; actions = row.status === 'received' ? [] : [...(row.status === 'ordered' ? [['purchase', '編輯']] : []), ['receive', '核對入庫']]; }
  else if (tab === 'requests') { title = row.orderId; detail = `<p>${row.type === 'cancel' ? '取消申請' : '修改申請'}／${e(({ pending: '待處理', approved: '已核准', rejected: '未核准' })[row.status] || row.status)}</p><p>${e(row.reason || '')}</p>`; actions = row.status === 'pending' ? [['request', '核對並處理']] : []; }
  else if (tab === 'shifts') { title = row.status === 'closed' ? '已交班' : '收銀中'; detail = `<p>備用金 ${moneyMinor(row.openingMinor)}／實收 ${moneyMinor(row.collectedMinor)}／退款 ${moneyMinor(row.refundedMinor)}</p>${row.status === 'closed' ? `<p>實點 ${moneyMinor(row.countedMinor)}／差異 ${moneyMinor(row.differenceMinor)}</p>` : ''}`; actions = [['shift', row.status === 'closed' ? '查看紀錄' : '交班'], ...(row.status === 'open' && (can('settings.manage') || user.role === 'manager') ? [['cash-adjust', '現金收入／支出']] : [])]; }
  else if (tab === 'notifications') { title = row.orderId; detail = `<p>${e(({ pending: '待發送', sent: '已人工發送', failed: '未送達／失敗' })[row.status] || row.status)}</p><p>${e(row.message)}</p>`; actions = [['notification', '處理通知']]; }
  else if (tab === 'staff') { detail = `<p>${e(row.email || '')}／${e(({ owner: '店主', manager: '主管', cashier: '收銀取貨', purchaser: '商品採購' })[row.role] || row.role)}／${row.enabled ? '啟用' : '停用'}</p>`; actions = row.id === user.uid ? [] : [['staff', '設定權限']]; }
  else if (tab === 'customers') { detail = `<p>${e(row.phone || '')} ${e(row.lineId || '')}</p>`; }
  else if (tab === 'privacy') { title = '個資處理申請'; detail = `<p>${e(row.status === 'pending' ? '待核對' : '已處理')}</p><p>${e(row.reason || '')}</p>`; actions = row.status === 'pending' ? [['privacy', '記錄處理結果']] : []; }
  return `<article class="card card-body retail-record"><h3>${e(title)}</h3>${detail}<div class="pill-row">${actions.map(([action, label]) => `<button class="btn secondary inline" type="button" data-row="${index}" data-action="${action}">${label}</button>`).join('')}</div></article>`;
}
async function rowAction(action, row) {
  if (action === 'edit') return editEntity(tab, row);
  if (action === 'order') return orderDialog(row);
  if (action === 'purchase') return purchaseDialog(row);
  if (action === 'receive') return receiveDialog(row);
  if (action === 'stock') return stockDialog(row);
  if (action === 'request') return requestDialog(row);
  if (action === 'shift') return shiftDialog(row);
  if (action === 'cash-adjust') return cashAdjustment(row);
  if (action === 'notification') return notificationDialog(row);
  if (action === 'staff') return staffDialog(row);
  if (action === 'archive') { if (!confirm('確認封存或停用？歷史訂單與原始紀錄會保留。')) return; await safeMutation('entity.archive', context({ entity: tab, id: row.id, expectedVersion: row.version || 0 }), `archive:${tab}:${row.id}`); await load(true); return; }
  if (action === 'privacy') {
    const modal = dialog('記錄個資申請處理結果', '<p>請先完成實際核對與必要處理。這裡記錄結果，不會刪除交易、收退款或稽核資料。</p>' + field('status', '處理結果', 'select', 'resolved', { items: [{ value: 'resolved', label: '已核對並處理' }, { value: 'rejected', label: '無法依申請處理' }] }) + field('note', '實際處理內容與說明', 'textarea', '', { required: true }));
    modal.submit(async data => { await safeMutation('privacy.decide', context({ id: row.id, ...data }), `privacy:${row.id}`); });
  }
}
async function newItem() {
  if (['products', 'campaigns', 'suppliers', 'coupons', 'announcements', 'wishes'].includes(tab)) return editEntity(tab);
  if (tab === 'purchases') return purchaseDialog();
  if (tab === 'stock') return stockDialog();
  if (tab === 'shifts') return shiftDialog();
  if (tab === 'notifications') return notificationDialog();
  if (tab === 'staff') return staffDialog();
}
async function settingsPage(node) {
  const value = await retailCall('settings.get', context({}));
  node.innerHTML = `<form id="storeSettings" class="card card-body form retail-form"><h2>店家資訊與規則</h2><p>空白資料不會自動補成示範內容。公開營業前請填妥真實資料。</p>${field('name', '店名', 'text', value.name, { required: true })}${field('contactLabel', '客服管道名稱', 'text', value.contactLabel)}${field('contactUrl', '客服連結或電話（https:// 或 tel:）', 'text', value.contactUrl, { required: true })}${field('openingHours', '營業時間', 'text', value.openingHours, { required: true })}${field('pickupLocation', '取貨地址', 'text', value.pickupLocation, { required: true })}${field('pickupPolicy', '取貨與未取貨規則', 'textarea', value.pickupPolicy, { required: true })}<p class="notice">付款固定為到店現金，不提供線上付款設定。</p>${field('changeAndCancellationPolicy', '修改、取消、退貨與退款規則', 'textarea', value.changeAndCancellationPolicy, { required: true })}${field('privacyNotice', '個資告知', 'textarea', value.privacyNotice, { required: true })}${field('changeDeadlineMinutes', '下單後申請異動期限（分鐘；0 由店家人工核對）', 'number', value.changeDeadlineMinutes || 0)}${field('requireCashShift', '收退款前必須先開收銀班次', 'checkbox', value.requireCashShift === true)}${field('published', '公開這間門市', 'checkbox', value.published === true)}<h3>常見問題</h3><div id="faqRows" class="retail-stack"></div><button class="btn secondary" id="addFaq" type="button">新增常見問題</button><p id="settingsError" class="notice" role="alert"></p><button class="btn" type="submit">儲存店家設定</button></form>
    <section class="card card-body retail-stack"><h2>本門市接單</h2><p>目前設定：${value.acceptingOrders === true ? '接受預訂' : '暫停預訂'}</p><div class="pill-row"><button class="btn" id="openStore" type="button">開放本門市預訂</button><button class="btn secondary" id="closeStore" type="button">暫停本門市預訂</button></div>${user.storeIds.includes('*') ? '<h3>全部門市接單總開關</h3><p>維護或備份時，可暫停全部門市的新訂單；既有訂單仍可查詢。</p><button class="btn danger" id="closeAllStores" type="button">暫停全部門市新訂單</button>' : ''}</section>`;
  const form = node.querySelector('#storeSettings');
  function addFaq(row = {}) { const holder = document.createElement('div'); holder.className = 'retail-faq'; holder.innerHTML = `<label>問題<input data-question value="${e(row.question || '')}" maxlength="200"></label><label>回答<textarea data-answer maxlength="2000">${e(row.answer || '')}</textarea></label><button class="btn secondary inline" type="button">移除</button>`; holder.querySelector('button').addEventListener('click', () => holder.remove()); node.querySelector('#faqRows').append(holder); }
  (value.faqs || []).forEach(addFaq); node.querySelector('#addFaq').addEventListener('click', () => addFaq());
  form.addEventListener('submit', async event => {
    event.preventDefault(); const button = form.querySelector('button[type="submit"]'); button.disabled = true;
    try {
      const fields = Object.fromEntries(new FormData(form));
      Object.assign(fields, { requireCashShift: fields.requireCashShift === 'on', published: fields.published === 'on', changeDeadlineMinutes: Number(fields.changeDeadlineMinutes || 0), faqs: [...node.querySelectorAll('.retail-faq')].map(row => ({ question: row.querySelector('[data-question]').value, answer: row.querySelector('[data-answer]').value })).filter(row => row.question || row.answer) });
      await safeMutation('settings.save', context({ expectedVersion: value.version || 0, value: fields }), 'settings'); message('店家設定已儲存。'); await load(true);
    } catch (error) { node.querySelector('#settingsError').textContent = error.message; } finally { button.disabled = false; }
  });
  for (const [id, enabled] of [['openStore', true], ['closeStore', false]]) node.querySelector(`#${id}`).addEventListener('click', async event => {
    if (!confirm(enabled ? '已完成必要驗收並確認店家資料與規則，確定開放本門市現金預訂？' : '確定暫停本門市的新預訂？')) return;
    event.target.disabled = true;
    try { await safeMutation('settings.checkout', context({ acceptingOrders: enabled, confirmOpen: enabled }), 'checkout'); await load(true); message(enabled ? '本門市已開放預訂。' : '本門市已暫停新預訂。'); } catch (error) { message(error.message, true); event.target.disabled = false; }
  });
  node.querySelector('#closeAllStores')?.addEventListener('click', async () => { if (!confirm('確定暫停全部門市新訂單？')) return; try { await safeMutation('settings.masterCheckout', context({ acceptingOrders: false }), 'master-checkout'); message('全部門市的新接單已暫停。'); } catch (error) { message(error.message, true); } });
}
async function storesPage(node) {
  node.innerHTML = `<section class="card card-body"><h2>門市管理</h2><p>各門市的客人訂單、庫存與權限分開處理。</p><div class="retail-stack">${stores.map(store => `<article class="retail-list-item"><strong>${e(store.name)}</strong><span>門市代號：${e(store.id)}</span></article>`).join('')}</div><button class="btn" id="newStore" type="button">新增門市</button></section>`;
  node.querySelector('#newStore').addEventListener('click', () => {
    const modal = dialog('新增門市', field('name', '真實門市名稱', 'text', '', { required: true }) + field('id', '門市代號（用於網址，限英文、數字、連字號）', 'text', '', { required: true }) + '<p>新門市預設不公開、不接單；請切換到新門市填妥營業資料及商品。</p>');
    modal.submit(async data => { await safeMutation('store.create', context(data), 'store:new'); stores = (await retailCall('stores.listOwned', context({}))).items; updateStoreSelect(); });
  });
}

async function reportsPage(node) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
  node.innerHTML = `<form id="periodReport" class="card card-body form retail-form"><h2>期間營運報表</h2>${field('start', '開始日期', 'date', today.slice(0, 8) + '01', { required: true })}${field('end', '結束日期（含當日）', 'date', today, { required: true })}<button class="btn" type="submit">查詢報表</button></form><div id="reportResult" class="retail-stack"></div>`;
  node.querySelector('#periodReport').addEventListener('submit', async event => {
    event.preventDefault(); const button = event.currentTarget.querySelector('button'); button.disabled = true;
    try {
      const data = Object.fromEntries(new FormData(event.currentTarget)), start = new Date(`${data.start}T00:00:00+08:00`), end = new Date(new Date(`${data.end}T00:00:00+08:00`).getTime() + 86400000);
      const result = await retailCall('reports.period', context({ start: start.toISOString(), end: end.toISOString() }));
      const metrics = [['訂單筆數', result.orderCount], ['訂單金額', moneyMinor(result.orderAmountMinor)], ['實際收現金', moneyMinor(result.collectedMinor)], ['實際退現金', moneyMinor(result.refundedMinor)], ['現金淨收', moneyMinor(result.netCashMinor)], ['到貨採購成本', moneyMinor(result.purchaseCostMinor)], ['有紀錄的交貨成本', moneyMinor(result.knownCostOfGoodsMinor)], ['毛利', result.grossProfitMinor == null ? '待成本與退貨資料核對' : moneyMinor(result.grossProfitMinor)]];
      node.querySelector('#reportResult').innerHTML = `<div class="retail-metrics">${metrics.map(([label, value]) => `<article class="card card-body"><h3>${label}</h3><strong>${e(value)}</strong></article>`).join('')}</div><p class="notice">${e(result.profitNote)}${result.dataGaps ? ` 資料待核對 ${result.dataGaps} 項。` : ''}</p><section class="card card-body"><h2>期間建立訂單的商品統計</h2><p>金額為原始折後預訂額；取消、退款與交貨量為目前累計狀態。期間現金異動以上方收退款為準。</p>${result.products.map(item => `<div class="retail-list-item"><strong>${e(item.name)}</strong><span>原始預訂 ${item.orderedQuantity}／取消 ${item.cancelledQuantity}／已交貨 ${item.deliveredQuantity}／退款 ${item.refundedQuantity} 件；${moneyMinor(item.amountMinor)}</span></div>`).join('') || '<p>此期間沒有訂單。</p>'}<h3>開團批次</h3>${result.campaigns.map(item => `<p>${e(item.campaignId || '未指定批次')}：${item.orderCount} 筆／${moneyMinor(item.amountMinor)}</p>`).join('')}<button class="btn secondary" id="exportPeriodCsv" type="button">匯出商品統計 CSV</button></section>`;
      node.querySelector('#exportPeriodCsv').addEventListener('click', () => {
        const rows = [['商品', '預訂數量', '訂單金額'], ...result.products.map(item => [item.name, item.orderedQuantity, item.amountMinor / 100])];
        const content = '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\n');
        const href = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' })), link = document.createElement('a'); link.href = href; link.download = `商品統計-${data.start}-${data.end}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(href), 1000);
      });
    } catch (error) { message(error.message, true); } finally { button.disabled = false; }
  });
  node.querySelector('#periodReport').requestSubmit();
}
async function pendingOperations() {
  const entries = [];
  for (let index = 0; index < sessionStorage.length; index++) {
    const key = sessionStorage.key(index);
    if (key?.startsWith(`communityShop:operation:${user.uid}:${storeId}:`)) {
      try { const value = JSON.parse(sessionStorage.getItem(key)); entries.push({ key, ...value }); } catch {}
    }
  }
  if (!entries.length) { message('目前沒有這個帳號的待確認操作。'); return; }
  const modal = dialog('待確認操作', '<p>先核對既有操作結果，再決定是否重試；收退款不要另外開一筆。</p><div id="pendingOperations" class="retail-stack"></div>', '');
  const list = modal.node.querySelector('#pendingOperations');
  entries.forEach(entry => {
    const row = document.createElement('article'); row.className = 'retail-list-item';
    row.innerHTML = `<strong>${e(entry.data.orderId || entry.data.id || '待確認資料儲存')}</strong><span>${e(entry.data.reason || '')}</span><button class="btn secondary" type="button" data-check-pending>確認既有結果</button><button class="btn secondary" type="button" data-retry-pending>重試原操作</button><p data-pending-result role="status"></p>`;
    const resultNode = row.querySelector('[data-pending-result]');
    row.querySelector('[data-check-pending]').addEventListener('click', async () => {
      try {
        const result = await retailCall('operation.status', context({ command: entry.action, requestId: entry.requestId, orderId: entry.data.orderId, operation: entry.data.operation }));
        if (result.completed) { sessionStorage.removeItem(entry.key); resultNode.textContent = '此操作已完成，請重新載入最新資料。'; row.querySelectorAll('button').forEach(button => { button.disabled = true; }); }
        else resultNode.textContent = '尚未找到完成紀錄，請稍候或使用原操作重試。';
      } catch (error) { resultNode.textContent = error.message; }
    });
    row.querySelector('[data-retry-pending]').addEventListener('click', async event => {
      event.target.disabled = true;
      try { await retailCall(entry.action, { ...entry.data, requestId: entry.requestId }); sessionStorage.removeItem(entry.key); resultNode.textContent = '原操作已完成。'; row.querySelectorAll('button').forEach(button => { button.disabled = true; }); }
      catch (error) { resultNode.textContent = error.message; event.target.disabled = false; }
    });
    list.append(row);
  });
}
async function toolsPage(node) {
  node.innerHTML = `<section class="card card-body retail-stack"><h2>資料備份</h2><p>備份期間會暫停全部門市新訂單，並鎖定網站內資料變更。請同時停止從其他工具直接修改資料庫。</p><p>備份含客人資料，請存放在受控位置；不包含登入帳號、金鑰與雲端權限設定。</p><button class="btn" id="exportBackup" type="button">暫停接單並匯出備份</button><p id="backupProgress" class="notice" role="status"></p></section>
    <section class="card card-body retail-stack"><h2>資料一致性檢查</h2><p>核對預訂占用量與訂單，不會自動覆寫庫存。</p><button class="btn secondary" id="auditInventory" type="button">檢查下一批商品</button><div id="auditResult" class="retail-stack"></div></section>
    <section class="card card-body retail-stack"><h2>過期限流紀錄</h2><p>僅清理已到期的限流暫存，不刪除訂單、查詢憑證或收退款稽核。</p><button class="btn secondary" id="previewRates" type="button">檢查可清理數量</button><button class="btn secondary" id="pruneRates" type="button">清理一批過期暫存</button></section>
    <section class="card card-body retail-stack"><h2>隔離還原演練</h2>${useEmulators ? `<p>只還原到另一個空白的本機測試資料庫，不能覆蓋來源或正式資料。還原後維持關閉接單。</p><label>選擇備份檔<input id="restoreFile" type="file" accept="application/json,.json"></label><button class="btn secondary" id="restoreBackup" type="button">執行隔離還原</button><p id="restoreProgress" class="notice" role="status"></p>` : '<p>此操作僅在本機隔離測試環境開放。正式還原需另行核對備份、空白目標、登入帳號與金鑰。</p>'}</section>`;
  node.querySelector('#exportBackup').addEventListener('click', async event => {
    if (!confirm('確定暫停全部門市新接單並開始備份？備份完成後接單仍維持暫停。')) return;
    const button = event.target, progress = node.querySelector('#backupProgress'); button.disabled = true;
    let backupId, writable, parts = [], size = 0, count = 0;
    try {
      const filename = `社區團購備份-${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.json`;
      if (typeof window.showSaveFilePicker === 'function') { const handle = await window.showSaveFilePicker({ suggestedName: filename, types: [{ description: '備份 JSON', accept: { 'application/json': ['.json'] } }] }); writable = await handle.createWritable(); }
      await safeMutation('settings.masterCheckout', context({ acceptingOrders: false }), 'backup:pause');
      backupId = crypto.randomUUID();
      const start = await retailCall('backup.begin', context({ requestId: backupId }));
      const write = async text => { size += new TextEncoder().encode(text).length; if (writable) await writable.write(text); else { if (size > 50 * 1024 * 1024) throw new Error('備份超過此瀏覽器的記憶體匯出上限，請改用支援直接存檔的桌面瀏覽器'); parts.push(text); } };
      await write(`{"format":"community-shop-backup-v1","projectId":${JSON.stringify(start.projectId)},"exportedAt":${JSON.stringify(new Date().toISOString())},"authIncluded":false,"secretsIncluded":false,"items":[`);
      for (const collection of start.collections) {
        let cursor = null;
        do {
          const page = await retailCall('backup.page', context({ backupId, collection, cursor }));
          for (const item of page.items) { await write((count ? ',' : '') + JSON.stringify(item)); count++; }
          cursor = page.cursor; progress.textContent = `已匯出 ${count} 筆，正在處理 ${collection}。`;
        } while (cursor);
      }
      await write(`],"count":${count},"complete":true}`);
      if (writable) { await writable.close(); writable = null; }
      else { const url = URL.createObjectURL(new Blob(parts, { type: 'application/json' })), link = document.createElement('a'); link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
      progress.textContent = `備份完成，共 ${count} 筆。接單維持暫停，請核對後至店家設定重新開放。`;
    } catch (error) { progress.textContent = error.name === 'AbortError' ? '已取消存檔。' : `備份未完成：${error.message}`; if (writable) await writable.abort().catch(() => {}); }
    finally { if (backupId) await retailCall('backup.end', context({ backupId })).catch(error => { progress.textContent += ` 備份鎖釋放待確認：${error.message}`; }); button.disabled = false; }
  });
  let auditCursor = null;
  node.querySelector('#auditInventory').addEventListener('click', async event => {
    event.target.disabled = true;
    try {
      const result = await retailCall('inventory.audit', context({ cursor: auditCursor })); auditCursor = result.cursor;
      const holder = node.querySelector('#auditResult');
      result.items.forEach(item => { const row = document.createElement('p'); row.className = item.difference || item.incomplete ? 'notice danger' : 'notice'; row.textContent = item.incomplete ? `${item.name}：資料較多，需分段核對。` : `${item.name}：紀錄占用 ${item.recorded}／訂單計算 ${item.computed}／差異 ${item.difference}；實物現存 ${item.onHand ?? '尚未盤點'}。`; holder.append(row); });
      if (!auditCursor) { event.target.textContent = '已檢查完，可重新開始'; }
    } catch (error) { message(error.message, true); } finally { event.target.disabled = false; }
  });
  node.querySelector('#previewRates').addEventListener('click', async () => { try { const result = await retailCall('maintenance.pruneRates', context({})); message(`這一批可清理 ${result.candidates} 筆過期限流暫存。`); } catch (error) { message(error.message, true); } });
  node.querySelector('#pruneRates').addEventListener('click', async () => { if (!confirm('確定清理一批過期限流暫存？不會刪除交易資料。')) return; try { const result = await retailCall('maintenance.pruneRates', context({ apply: true })); message(`已清理 ${result.deleted} 筆暫存。`); } catch (error) { message(error.message, true); } });
  node.querySelector('#restoreBackup')?.addEventListener('click', async event => {
    const file = node.querySelector('#restoreFile').files[0], progress = node.querySelector('#restoreProgress');
    if (!file) { progress.textContent = '請先選擇備份檔。'; return; }
    if (file.size > 100 * 1024 * 1024) { progress.textContent = '此演練頁支援 100 MB 以內備份，較大資料請使用專用分批工具。'; return; }
    event.target.disabled = true;
    try {
      const backup = JSON.parse(await file.text());
      if (backup.format !== 'community-shop-backup-v1' || backup.complete !== true || !Array.isArray(backup.items) || backup.count !== backup.items.length) throw new Error('備份格式不完整，拒絕還原');
      const targetProjectId = `demo-shop-restore-${Date.now()}`, jobId = crypto.randomUUID();
      await retailCall('backup.restore.start', context({ targetProjectId, requestId: jobId }));
      for (let index = 0; index < backup.items.length; index += 3) {
        await retailCall('backup.restore.chunk', context({ targetProjectId, jobId, requestId: crypto.randomUUID(), items: backup.items.slice(index, index + 3) }));
        progress.textContent = `已還原 ${Math.min(index + 3, backup.items.length)}／${backup.items.length} 筆。`;
      }
      const result = await retailCall('backup.restore.finish', context({ targetProjectId, jobId, expectedCount: backup.items.length }));
      progress.textContent = `隔離演練完成，共 ${result.restored} 筆，目標 ${targetProjectId}。接單關閉；登入帳號與金鑰不在此備份內。`;
    } catch (error) { progress.textContent = `還原未完成：${error.message}`; } finally { event.target.disabled = false; }
  });
}
function updateStoreSelect() {
  const select = root.querySelector('#workspaceStore');
  if (select) select.innerHTML = stores.map(store => `<option value="${e(store.id)}" ${store.id === storeId ? 'selected' : ''}>${e(store.name)}</option>`).join('');
}
async function load(reset = true) {
  const token = ++generation, node = root.querySelector('#workspaceContent');
  if (!node) return;
  if (reset) { rows = []; cursor = null; node.innerHTML = '<p class="notice">資料讀取中…</p>'; }
  try {
    if (tab === 'settings') { await settingsPage(node); return; }
    if (tab === 'stores') { await storesPage(node); return; }
    if (tab === 'reports') { await reportsPage(node); return; }
    if (tab === 'tools') { await toolsPage(node); return; }
    const page = await retailCall('entity.list', context({ entity: tab, cursor: reset ? null : cursor, search: root.querySelector('#workspaceSearch')?.value || '', ...(tab === 'orders' && orderStatus ? { status: orderStatus } : {}) }));
    if (token !== generation) return;
    rows = [...(reset ? [] : rows), ...page.items]; cursor = page.cursor;
    const creatable = ['products', 'campaigns', 'suppliers', 'coupons', 'announcements', 'purchases', 'stock', 'shifts', 'notifications', 'staff'].includes(tab);
    node.innerHTML = `<div class="workspace-list-toolbar"><p>已載入 ${rows.length} 筆${cursor ? '・還有更多資料' : ''}${tab === 'orders' && orderStatus ? `・${e(orderStatus)}` : ''}</p><div class="pill-row">${creatable ? `<button class="btn" id="workspaceNew" type="button">${tab === 'shifts' ? '開始收銀班次' : tab === 'stock' ? '記錄庫存' : ({ products: '＋ 新增商品', campaigns: '＋ 新增開團', suppliers: '＋ 新增供應商', purchases: '＋ 建立進貨單', announcements: '＋ 新增公告', coupons: '＋ 新增優惠', notifications: '＋ 新增通知', staff: '＋ 新增店員' })[tab] || '新增'}</button>` : ''}${tab === 'stock' && stores.length > 1 ? '<button class="btn secondary" id="workspaceTransfer" type="button">門市調貨</button>' : ''}</div></div><div class="retail-records">${rows.map(rowCard).join('') || `<div class="card workspace-empty"><h3>${tab === 'orders' ? orderStatus ? `沒有${e(orderStatus)}的訂單` : '目前沒有訂單' : '目前沒有符合的資料'}</h3><p>${root.querySelector('#workspaceSearch').value ? '可以換個關鍵字，或清空搜尋再試一次。' : tab === 'orders' ? '客人送出預訂後，會顯示在這裡。' : '新增資料後，就能在這裡查看和管理。'}</p></div>`}</div>${cursor ? '<button class="btn secondary" id="workspaceMore" type="button">載入更多／繼續查找</button>' : ''}`;
    node.querySelector('#workspaceNew')?.addEventListener('click', () => newItem().catch(error => message(error.message, true)));
    node.querySelector('#workspaceTransfer')?.addEventListener('click', () => transferDialog().catch(error => message(error.message, true)));
    node.querySelector('#workspaceMore')?.addEventListener('click', event => { event.target.disabled = true; load(false); });
    node.querySelectorAll('[data-row]').forEach(button => button.addEventListener('click', () => rowAction(button.dataset.action, rows[Number(button.dataset.row)]).catch(error => message(error.message, true))));
  } catch (error) { if (token === generation) { node.innerHTML = `<p class="notice" role="alert">${e(error.message || '讀取失敗')}</p><button class="btn secondary" id="retryWorkspace" type="button">重試讀取</button>`; node.querySelector('#retryWorkspace').addEventListener('click', () => load(reset)); } }
}
async function init() {
  const signedIn = await authReady();
  if (!signedIn) { location.replace(`admin-login.html?next=workspace${useEmulators ? '&emulator=1' : ''}`); return; }
  user = await retailCall('session', context({})); storeId = user.activeStoreId;
  stores = (await retailCall('stores.listOwned', context({}))).items;
  const available = tabs.filter(item => can(item[2])); if (!available.some(item => item[0] === tab)) tab = available[0]?.[0] || 'orders';
  const primary = ['orders', 'products'];
  const groups = [
    ['進貨與交班', ['purchases', 'shifts']],
    ['訂單與客人', ['requests', 'notifications', 'customers', 'wishes']],
    ['商品與行銷', ['stock', 'campaigns', 'suppliers', 'announcements', 'coupons']],
    ['報表與設定', ['reports', 'settings', 'staff', 'stores', 'privacy', 'tools']]
  ];
  const navButton = ([id, label], icon = false) => `<button class="workspace-nav-button ${tab === id ? 'active' : ''}" type="button" data-tab="${id}">${icon ? navIcon(id) : ''}<span>${e(label)}</span></button>`;
  root.innerHTML = `<aside class="workspace-sidebar"><label class="workspace-store"><span>目前門市</span><select id="workspaceStore" aria-label="切換門市"></select></label><nav aria-label="店家功能"><div class="workspace-primary-nav">${available.filter(item => primary.includes(item[0])).sort((left, right) => primary.indexOf(left[0]) - primary.indexOf(right[0])).map(item => navButton(item, true)).join('')}</div><details class="workspace-more" ${!primary.includes(tab) ? 'open' : ''}><summary>其他店務</summary>${groups.map(([label, ids]) => { const items = available.filter(item => ids.includes(item[0])); return items.length ? `<div class="workspace-menu-group"><h3>${label}</h3>${items.map(item => navButton(item)).join('')}</div>` : ''; }).join('')}<div class="workspace-account"><span>${e(signedIn.email || '')}<br>${e(({ owner: '店主', manager: '主管', cashier: '收銀取貨', purchaser: '商品採購' })[user.role] || '')}</span><button id="workspacePending" type="button">查找未確認的操作</button><button id="workspaceLogout" type="button">登出後台</button></div></details></nav></aside><section class="workspace-main"><header class="workspace-heading"><div><p class="eyebrow">今天的店務</p><h1 id="workspaceTitle"></h1><p id="workspaceDescription"></p></div><div class="workspace-utilities"><button class="btn secondary" id="workspaceReload" type="button">重新整理</button></div></header><p id="workspaceNotice" class="notice" role="status"></p><form id="workspaceSearchForm" class="retail-search"><label><span id="workspaceSearchLabel">找客人的訂單</span><input id="workspaceSearch" type="search" placeholder="客人姓名、手機或訂單編號"></label><button class="btn" type="submit">搜尋</button></form><div id="orderFilters" class="order-filters" role="group" aria-label="依訂單狀態篩選"><div class="daily-order-tabs">${[['已下單', '要備貨'], ['可取貨', '等客人取貨'], ['', '全部訂單']].map(([status, label]) => `<button type="button" data-order-status="${status}" aria-pressed="${status === orderStatus}">${label}</button>`).join('')}</div><details class="order-history-filters"><summary>找部分取貨、已完成或取消的訂單</summary><div>${[['部分取貨', '部分取貨'], ['已取貨', '已完成'], ['已取消', '已取消']].map(([status, label]) => `<button type="button" data-order-status="${status}" aria-pressed="${status === orderStatus}">${label}</button>`).join('')}</div></details></div><div id="workspaceContent" class="retail-stack"></div></section>`;
  document.querySelector('#ownerShopLink').href = commerceConfig.publicSiteBaseUrl || 'https://lalalalala1357.github.io/community-shop/';
  syncWorkspaceHeading();

  updateStoreSelect();
  root.querySelector('.workspace-store').hidden = stores.length <= 1;
  root.querySelector('#workspaceStore').addEventListener('change', event => { const url = new URL(location.href); url.searchParams.set('store', event.target.value); location.href = url.href; });
  root.querySelector('#workspaceLogout').addEventListener('click', async () => { await signOut(auth); location.replace(`admin-login.html${useEmulators ? '?emulator=1' : ''}`); });
  root.querySelector('#workspacePending').addEventListener('click', () => pendingOperations().catch(error => message(error.message, true)));
  root.querySelector('#workspaceReload').addEventListener('click', () => load(true));
  root.querySelector('#workspaceSearchForm').addEventListener('submit', event => { event.preventDefault(); if (tab === 'orders') { orderStatus = ''; syncWorkspaceHeading(); } load(true); });
  root.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => {
    tab = button.dataset.tab; orderStatus = '已下單'; syncWorkspaceHeading();
    if (matchMedia('(max-width:760px)').matches) root.querySelector('.workspace-more').open = false;
    const url = new URL(location.href); url.searchParams.set('view', tab); url.searchParams.set('store', storeId); history.replaceState(null, '', url);
    root.querySelector('#workspaceSearch').value = ''; message(''); load(true);
  }));
  root.querySelectorAll('[data-order-status]').forEach(button => button.addEventListener('click', () => { orderStatus = button.dataset.orderStatus; syncWorkspaceHeading(); load(true); }));
  await load(true);
}
init().catch(error => { root.innerHTML = `<p class="notice" role="alert">${e(error.message || '無法開啟營運工作台')}</p><a class="btn secondary" href="admin-login.html${useEmulators ? '?emulator=1' : ''}">返回登入</a>`; });
