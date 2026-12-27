export function moneyCents(value) {
  const cents = Math.round(value * 100);
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || !Number.isSafeInteger(cents) || Math.abs(value * 100 - cents) > 0.00001) throw new RangeError('金額需為有效的非負數，最多兩位小數');
  return cents;
}
export function cashChange(amount, tendered) {
  const due = moneyCents(amount), received = moneyCents(tendered);
  return { due: due / 100, received: received / 100, sufficient: received >= due, change: Math.max(received - due, 0) / 100, shortfall: Math.max(due - received, 0) / 100 };
}
export function paymentLabel(order) {
  return ({ '未收款': '未付款', '已收款': '已付款', '部分退款': '部分退款', '需退款': '待退款', '已退款': '已退款', '未記錄': '未記錄' })[order?.paymentStatus] || '未記錄';
}
export function paymentMethodLabel(order) {
  return order?.paymentMethod === '現金' && order.paymentStatus === '未收款' ? '到店付現' : order?.paymentMethod || '未記錄';
}
export function dayKey(value) {
  if (!value) return '';
  const date = value?.toDate ? value.toDate() : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date).replaceAll('-', '');
}
export function cashStatistics(orders, events, today) {
  const totals = { todayOrderAmount: 0, todayCollected: 0, unpaidAmount: 0, pendingRefundAmount: 0, todayRefunded: 0, unrecordedCount: 0, dataGaps: 0 };
  const paymentOrders = new Set(), refundOrders = new Set();
  const add = (key, value) => {
    try {
      const next = totals[key] + moneyCents(value);
      if (!Number.isSafeInteger(next)) throw new RangeError('統計金額過大');
      totals[key] = next;
    } catch { totals.dataGaps++; }
  };
  const record = (kind, amount, method, at) => {
    if (method !== '現金') return;
    if (!dayKey(at)) { totals.dataGaps++; return; }
    if (dayKey(at) === today) add(kind === 'payment' ? 'todayCollected' : 'todayRefunded', amount);
  };
  for (const event of events) {
    if (event.kind === 'payment') paymentOrders.add(event.orderId);
    else if (event.kind === 'refund') refundOrders.add(event.orderId);
    else continue;
    record(event.kind, event.amount, event.method, event.eventAt);
  }
  for (const order of orders) {
    const id = order.orderId || order.id;
    if (dayKey(order.createdAt) === today) add('todayOrderAmount', order.totalAmount);
    if (!order.paymentStatus || order.paymentStatus === '未記錄') totals.unrecordedCount++;
    if (['已下單', '可取貨', '未取貨'].includes(order.status) && order.paymentStatus === '未收款') add('unpaidAmount', order.totalAmount);
    if (order.paymentStatus === '需退款') add('pendingRefundAmount', order.paidAmount);
    // Legacy receipts remain counted after cancellation; never infer them from totalAmount.
    if (!paymentOrders.has(id) && ['已收款', '部分退款', '需退款', '已退款'].includes(order.paymentStatus)) {
      if (order.paidAmount === undefined || !order.paymentMethod || !dayKey(order.paymentAt)) totals.dataGaps++;
      else record('payment', order.paidAmount, order.paymentMethod, order.paymentAt);
    }
    if (!refundOrders.has(id) && order.paymentStatus === '已退款') {
      if (order.refundAmount === undefined || !order.refundMethod || !dayKey(order.refundAt)) totals.dataGaps++;
      else record('refund', order.refundAmount, order.refundMethod, order.refundAt);
    }
    if (order.paymentAuditId && !paymentOrders.has(id)) totals.dataGaps++;
    if (order.refundAuditId && !refundOrders.has(id)) totals.dataGaps++;
  }
  for (const key of ['todayOrderAmount', 'todayCollected', 'unpaidAmount', 'pendingRefundAmount', 'todayRefunded']) totals[key] /= 100;
  totals.todayNetCash = Math.round((totals.todayCollected - totals.todayRefunded) * 100) / 100;
  return totals;
}
