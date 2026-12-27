export function createVerificationFlow({ enabled, provider, queryOrders }) {
  function requireProvider() {
    if (!enabled || typeof provider?.send !== 'function' || typeof provider?.confirm !== 'function') throw new Error('手機簡訊驗證尚未啟用，請使用訂單查詢碼。');
  }
  return {
    async send(phone, container) {
      requireProvider();
      const digits = String(phone || '').replace(/\D/g, '');
      if (!/^09\d{8}$/.test(digits)) throw new Error('請輸入有效的台灣手機號碼');
      return provider.send(`+886${digits.slice(1)}`, container);
    },
    async confirm(challenge, code) {
      requireProvider();
      if (!/^\d{6}$/.test(String(code || ''))) throw new Error('請輸入六位數驗證碼');
      await provider.confirm(challenge, String(code));
      // The server still requires a Firebase-signed phone claim; client success is insufficient.
      return queryOrders();
    }
  };
}
