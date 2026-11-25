import { response } from 'wix-http-functions';
import { members } from 'wix-members.v2';

// Never trust a caller-supplied member ID. Wix supplies authenticated context.
function json(status, body) {
  return response({
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    },
    body: JSON.stringify(body)
  });
}

// Public connectivity probe: no student information.
export function get_lmsHealth() {
  return json(200, { service: 'bestemready-lms', version: 1 });
}

// Call with Wix member OAuth authentication context, not an administrator key.
export async function get_lmsIdentity() {
  let member;
  try {
    member = await members.getCurrentMember();
  } catch {
    return json(401, { error: 'MEMBER_AUTH_REQUIRED' });
  }
  if (!member || typeof member._id !== 'string' || !member._id) {
    return json(401, { error: 'MEMBER_AUTH_REQUIRED' });
  }
  if (member.status !== 'APPROVED') {
    return json(403, { error: 'MEMBER_NOT_APPROVED' });
  }
  return json(200, { memberId: member._id });
}
