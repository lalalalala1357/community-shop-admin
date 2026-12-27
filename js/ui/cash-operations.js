import { cashOperation } from '../services/commerce-api.js';
import { cashChange, paymentLabel } from '../services/payment-core.js';

const money = value => `NT$ ${Number(value).toLocaleString('zh-TW')}`;
const escape = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
export function paymentBadge(order) {
  const color = ({ '已收款': 'green', '未收款': 'orange', '需退款': 'red', '已退款': 'gray' })[order.paymentStatus] || 'gray';
  return `<span class="status status-${color}">${paymentLabel(order)}</span>`;
}

export function cashActions(order) {
  if (order.status === '可取貨' && ['未收款', '未記錄'].includes(order.paymentStatus || '未記錄')) return order.paymentAt || order.paymentAuditId || order.paidAmount > 0 ? '<p class="notice">付款狀態與既有收款資料不一致，請先核對原始紀錄，勿重複收款。</p>' : '<button class="btn" id="cashPickupBtn" type="button">現金收款並完成取貨</button>';
  if (order.status === '已取消' && order.paymentStatus === '需退款') return typeof order.paidAmount === 'number' && Number.isFinite(order.paidAmount) && order.paidAmount >= 0 ? '<button class="btn danger" id="cashRefundBtn" type="button">確認現金退款</button>' : '<p class="notice">原始收款金額未記錄，請先核對收款紀錄，不可推定退款金額。</p>';
  return '';
}

export function openCashDialog(order, { operation = 'cashPickup', onComplete } = {}) {
  if (document.querySelector('#cashModal')) return;
  if (!document.querySelector('link[data-cash-styles]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = 'css/cash.css'; link.dataset.cashStyles = 'true';
    document.head.append(link);
  }
  const refund = operation === 'cashRefund';
  const amount = refund ? order.paidAmount : order.totalAmount;
  const returnFocus = document.activeElement;
  const modal = document.createElement('div');
  modal.id = 'cashModal'; modal.className = 'modal open cash-modal';
  modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true'); modal.setAttribute('aria-labelledby', 'cashTitle');
  modal.innerHTML = `<div class="card modal-panel cash-panel">
    <button class="modal-close" type="button" aria-label="關閉">×</button>
    <h2 id="cashTitle">${refund ? '確認現金退款' : '現金收款與取貨'}</h2>
    <div class="info-list"><div class="info-row"><span>訂單編號</span><strong>${escape(order.orderId)}</strong></div><div class="info-row"><span>客人</span><strong>${escape(order.customerName)}</strong></div><div class="info-row"><span>商品／數量</span><strong>${escape(order.productName)} · ${escape(order.quantity)} 份</strong></div><div class="info-row"><span>付款狀態</span><strong>${escape(paymentLabel(order))}</strong></div></div>
    <p class="cash-amount"><span>${refund ? '應退現金' : '應收金額'}</span><strong>${money(amount)}</strong></p>
    ${!refund && (!order.paymentStatus || order.paymentStatus === '未記錄') ? '<p class="notice">舊訂單沒有付款紀錄。請先核對是否曾收款，避免重複向客人收費。</p>' : ''}
    <form class="form" id="cashForm">
      ${refund ? '<p class="notice">此操作不會刪除原收款紀錄。請實際退還現金後才確認。</p>' : '<div class="field"><label for="cashTendered">客人交付現金</label><input id="cashTendered" name="cashTendered" type="number" min="0" step="0.01" inputmode="decimal" required></div><p class="cash-change" id="cashChange" aria-live="polite">請輸入客人交付的現金。</p>'}
      <label class="cash-confirm"><input id="cashConfirmed" type="checkbox" required><span>${refund ? `我已實際退還 ${money(amount)} 現金，並核對此訂單。` : '我已核對商品、實際收取足額現金，並完成找零及交貨。'}</span></label>
      <p id="cashError" class="notice" role="alert" hidden></p>
      <button class="btn" id="cashSubmit" type="submit" disabled>${refund ? '確認已退還現金' : '確認收款並完成取貨'}</button>
    </form>
  </div>`;
  document.body.append(modal);
  const form = modal.querySelector('#cashForm');
  const tendered = modal.querySelector('#cashTendered');
  const confirmed = modal.querySelector('#cashConfirmed');
  const submit = modal.querySelector('#cashSubmit');
  const error = modal.querySelector('#cashError');
  const requestId = crypto.randomUUID();
  let busy = false;
  let submittedDetails;
  const close = () => { if (busy) return; modal.remove(); document.removeEventListener('keydown', keyboard); returnFocus?.focus(); };
  const keyboard = event => {
    if (event.key === 'Escape') close();
    if (event.key === 'Tab') {
      const focusable = [...modal.querySelectorAll('button:not(:disabled), input:not(:disabled)')];
      const first = focusable[0], last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  };
  const refresh = () => {
    let sufficient = refund;
    if (!refund) {
      try {
        const result = cashChange(amount, Number(tendered.value));
        sufficient = tendered.value !== '' && result.sufficient;
        modal.querySelector('#cashChange').textContent = tendered.value === '' ? '請輸入客人交付的現金。' : result.sufficient ? `找零 ${money(result.change)}` : `現金不足，尚差 ${money(result.shortfall)}`;
      } catch { modal.querySelector('#cashChange').textContent = '請輸入有效的現金金額。'; }
    }
    submit.disabled = busy || !sufficient || !confirmed.checked;
  };
  modal.querySelector('.modal-close').addEventListener('click', close);
  document.addEventListener('keydown', keyboard);
  tendered?.addEventListener('input', refresh);
  confirmed.addEventListener('change', refresh);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || submit.disabled) return;
    submittedDetails ??= refund ? { confirmCashReturned: true } : { cashTendered: Number(tendered.value), confirmCashReceived: true };
    busy = true; error.hidden = true; refresh();
    tendered && (tendered.readOnly = true); confirmed.disabled = true;
    submit.textContent = '處理中…';
    try {
      await cashOperation(order, operation, requestId, submittedDetails);
      busy = false; close(); await onComplete?.();
    } catch (failure) {
      busy = false; error.hidden = false;
      error.textContent = `${failure.message} 若結果尚未確認，請重新查詢訂單，或以相同資料重試；勿重複收取或退還現金。`;
      submit.textContent = '以相同資料重試'; confirmed.disabled = false; refresh();
    }
  });
  (tendered || confirmed).focus();
}
