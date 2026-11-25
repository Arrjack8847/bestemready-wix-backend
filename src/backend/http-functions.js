// Isolated development-only HitPay sandbox receiver.
import { handleSandboxWebhook } from 'backend/hitpay-sandbox-webhook';
export async function post_hitpaySandbox(request) { return handleSandboxWebhook(request); }
