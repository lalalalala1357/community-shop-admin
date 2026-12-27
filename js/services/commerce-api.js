import { getFunctions, httpsCallable, connectFunctionsEmulator } from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-functions.js';
import { initializeAppCheck, ReCaptchaV3Provider } from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-app-check.js';
import { app } from '../firebase.js';
import { commerceConfig, useEmulators } from '../commerce-config.js';

const functions = getFunctions(app, commerceConfig.region);
if (useEmulators) connectFunctionsEmulator(functions, '127.0.0.1', 5008);
else if (commerceConfig.enabled && commerceConfig.appCheckSiteKey) {
  initializeAppCheck(app, { provider: new ReCaptchaV3Provider(commerceConfig.appCheckSiteKey), isTokenAutoRefreshEnabled: true });
}
export async function commerceCall(name, data = {}) {
  if (!useEmulators && (!commerceConfig.enabled || !commerceConfig.appCheckSiteKey)) {
    const error = new Error('安全預訂與查詢服務尚未啟用，請聯絡店家。');
    error.code = 'failed-precondition'; throw error;
  }
  try { return (await httpsCallable(functions, name, { timeout: 60000 })(data)).data; }
  catch (error) {
    const friendly = new Error(error.message || '連線失敗，請稍後重試。');
    friendly.code = String(error.code || '').replace('functions/', '');
    throw friendly;
  }
}
export const authorizeAdmin = () => commerceCall('adminAuthorize');
export const updateAdminOrder = (order, patch) => commerceCall('adminUpdateOrder', { orderId: order.orderId, expectedVersion: Number(order.version || 0), patch });
export const issueOrderAccess = orderId => commerceCall('adminIssueOrderAccess', { orderId });
export const reconcileOrder = orderId => commerceCall('adminReconcileOrder', { orderId });
export const cashReport = () => commerceCall('adminCashReport');
export const cashOperation = (order, operation, requestId, details) => commerceCall('adminUpdateOrder', { orderId: order.orderId, expectedVersion: Number(order.version || 0), operation, requestId, ...details });
export const listPublicWishesPage = ({ cursor = null, sort = 'popular', pageSize = 10, storeId = 'main' } = {}) => commerceCall('listPublicWishes', { cursor, sort, pageSize, storeId });
export async function listPublicWishes(options = {}) { return (await listPublicWishesPage(options)).items; }
