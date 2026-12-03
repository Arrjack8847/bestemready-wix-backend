// Isolated development-only HitPay sandbox receiver.
import { handleSandboxWebhook } from 'backend/hitpay-sandbox-webhook';
import { cloudHealth } from 'backend/v2/cloud-health';
import { runtimeProbe } from 'backend/v2/cloud-runtime-probe';
import { nativeBusiness } from 'backend/v2/cloud-business-endpoint';
export async function post_v2Business(request) { return nativeBusiness(request); }
export async function post_v2RuntimeProbe(request) { return runtimeProbe(request); }
export async function post_hitpaySandbox(request) { return handleSandboxWebhook(request); }
export function get_v2CloudHealth() { return cloudHealth(); }
