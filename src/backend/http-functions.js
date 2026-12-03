// Isolated development-only HitPay sandbox receiver.
import { handleSandboxWebhook } from 'backend/hitpay-sandbox-webhook';
export async function post_hitpaySandbox(request) { return handleSandboxWebhook(request); }

// M1: public, read-only connectivity probe. No CMS reads/writes, credentials or provider actions.
import { response } from 'wix-http-functions';
export function get_bsrHealth(request) {
  return response({
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff'
    },
    body: JSON.stringify({ ok: true, service: 'be-stem-ready-wix', contract: 'm1-v1' })
  });
}

import { studentAuthOptions, studentAuthPost } from 'backend/m1/student-auth-endpoint';
export function options_bsrStudentAuth(request) { return studentAuthOptions(request); }
export async function post_bsrStudentAuth(request) { return studentAuthPost(request); }

// A1 cloud administrative overview, independently authorized; no public CORS grant.
import { adminOverviewPost } from 'backend/m1/admin-overview-endpoint';
export async function post_bsrAdminOverview(request) { return adminOverviewPost(request); }
