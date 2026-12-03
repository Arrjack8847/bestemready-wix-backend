// Isolated development-only HitPay sandbox receiver.
import { handleSandboxWebhook } from 'backend/hitpay-sandbox-webhook';
import { cloudHealth } from 'backend/v2/cloud-health';
export async function post_hitpaySandbox(request) { return handleSandboxWebhook(request); }
export function get_v2CloudHealth() { return cloudHealth(); }
