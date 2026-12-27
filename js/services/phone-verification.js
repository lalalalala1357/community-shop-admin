import { commerceConfig } from '../commerce-config.js';
import { commerceCall } from './commerce-api.js';
import { createVerificationFlow } from './phone-verification-core.js';

// A real provider may be injected after Firebase Phone Auth and SMS costs are approved.
export function createPhoneVerification(provider) {
  return createVerificationFlow({ enabled: commerceConfig.phoneVerificationEnabled, provider, queryOrders: () => commerceCall('ordersByVerifiedPhone') });
}
