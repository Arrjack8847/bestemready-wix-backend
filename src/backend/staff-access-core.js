// J2.8: private staff authorization core. No HTTP endpoints are mounted.
// Design proposal: reuse Wix Members sign-in and a separate server-maintained
// Staff allowlist, rather than build another password or OTP system.
// Wix collaborators are not automatically Wix members or Lab staff.
// Staff rows are provisioned only by an authorized Wix CMS administrator.
// Parent signup never provisions Staff. Roles are proposed: staff and admin.
// No default or automatic admin, no browser role trust, no shared credentials.
// Identity adapter must use verified Wix identity, not a supplied body or header ID.
// Storage adapter must do consistent reads and detect duplicates, not silently truncate.
// Errors from adapters must be handled by the eventual HTTP boundary with a generic
// refusal/unavailable response; do not disclose internal details.
// Future privileged writes need a fresh role check, server-derived actor ID and
// durable audit trail; this module alone is not an admin dashboard.
export function createStaffAccess({identity,staff}) {
  // Only a verified Wix member identity (not a caller-supplied ID or parent cookie).
  const allowedRoles=new Set(["staff","admin"]);
  const denied=()=>({ok:false,error:"STAFF_ACCESS_DENIED"});
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const validId=id=>typeof id==="string"&&uuid.test(id);
  async function resolve(context) {
    const member=await identity.resolveApprovedWixMember(context);
    if(!member||member.status!=="APPROVED"||!validId(member.accountId))return null;
    // Strong read on EVERY request. Return all matching rows, not the first;
    // duplicate mappings fail closed. Adapter must not trust browser claims.
    const matches=await staff.findByAccountIdStrong(member.accountId);
    if(!Array.isArray(matches)||matches.length!==1)return null;
    const row=matches[0];
    if(!row||row.accountId!==member.accountId||!validId(row.staffId)||
      row.accountStatus!=="Active"||!allowedRoles.has(row.role)||
      typeof row.displayName!=="string"||!row.displayName.trim())return null;
    return {staffId:row.staffId,displayName:row.displayName,role:row.role};
  }
  async function current(context) {
    const actor=await resolve(context);
    return actor?{ok:true,staff:actor}:denied();
  }
  // Future sensitive routes MUST perform this check before loading data
  // or mutating a booking/payment. This helper does not implement those actions.
  async function requireRole(context,roles) {
    if(!Array.isArray(roles)||roles.length===0||!roles.every(role=>allowedRoles.has(role)))return denied();
    const actor=await resolve(context);
    return actor&&roles.includes(actor.role)?{ok:true,actor}:denied();
  }
  return {current,requireRole};
}
