// Keep production activation explicit until Functions, App Check and Rules are reviewed.
export const commerceConfig = Object.freeze({
  enabled: false,
  region: 'asia-east1',
  appCheckSiteKey: '',
  phoneVerificationEnabled: false
});
export const useEmulators = ['127.0.0.1', 'localhost'].includes(location.hostname)
  && new URLSearchParams(location.search).get('emulator') === '1';
