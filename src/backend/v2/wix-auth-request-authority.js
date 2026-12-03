import { createHmac, timingSafeEqual } from "crypto";
import { createAccountRequestResolver } from "./account-request-context.js";

// Request-scoped authority for the student authentication endpoints. It does
// not authorize parent, payment, centre, or admin operations.
export function createWixAuthRequestAuthority({
  requestId,
  key,
  crypto,
  path,
  body,
  sessionToken,
}) {
  if (
    !Buffer.isBuffer(key) ||
    key.length < 32 ||
    typeof crypto?.sessionDigest !== "function" ||
    typeof crypto?.verifyPin !== "function"
  )
    throw Error("AUTH_AUTHORITY_CONFIGURATION_REQUIRED");
  if (!["/api/v2/auth/sign-in", "/api/v2/auth/sign-out"].includes(path))
    throw Error("AUTH_AUTHORITY_SCOPE_REQUIRED");
  if (
    path.endsWith("sign-in") &&
    (!body ||
      Object.keys(body).sort().join(",") !== "nickname,pin" ||
      typeof body.nickname !== "string" ||
      !/^\d{6}$/.test(body.pin))
  )
    throw Error("INVALID_AUTH_REQUEST");
  if (
    sessionToken !== null &&
    sessionToken !== undefined &&
    (typeof sessionToken !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(sessionToken))
  )
    throw Error("INVALID_AUTH_SESSION");
  const nickname = path.endsWith("sign-in")
    ? body.nickname.normalize("NFKC").trim().toLowerCase()
    : null;
  if (
    nickname !== null &&
    (!nickname || nickname.length > 80 || /[\u0000-\u001f\u007f]/.test(nickname))
  )
    throw Error("INVALID_AUTH_REQUEST");
  const fingerprints = new Map();
  const mac = (domain, value) =>
    createHmac("sha256", key)
      .update(JSON.stringify([domain, value]))
      .digest("hex");
  const equal = (a, b) => {
    if (typeof a !== "string" || typeof b !== "string") return false;
    const x = Buffer.from(a),
      y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
  };
  let resolver;
  const authorizeMutation = async ({ operation, args }) => {
    if (!Array.isArray(args)) return null;
    let allowed = false;
    if (path.endsWith("sign-in") && operation === "sign-in-rate")
      allowed = args.length === 2 && args[0] === nickname && equal(args[1], body.pin);
    if (path.endsWith("sign-in") && operation === "sign-in-session")
      allowed =
        args.length === 4 &&
        typeof args[0] === "string" &&
        typeof args[1] === "string" &&
        args[2] === nickname &&
        equal(args[3], body.pin);
    if (operation === "sign-out" && args.length === 1 && typeof args[0] === "string") {
      allowed = !!sessionToken && equal(args[0], sessionToken);
      if (!allowed && path.endsWith("sign-in"))
        allowed = [...fingerprints.values()].some(
          (x) =>
            x.operation === "sign-in-session" &&
            equal(args[0], resolver.sessionToken(x.args[0], x.args[1])),
        );
    }
    if (!allowed) return null;
    // Keep the identity stable for a request and operation so the storage
    // receipt detects attempts to reuse the same request key with new input.
    const identity = mac("v2-auth-mutation", [requestId, operation]);
    fingerprints.set(identity, { operation, args: [...args] });
    return identity;
  };
  resolver = createAccountRequestResolver({ requestId, key, authorize: authorizeMutation });
  const authorizeAdmission = async ({ identity, operation, snapshot, now }) => {
    const item = fingerprints.get(identity),
      s = snapshot?.state;
    if (
      !item ||
      item.operation !== operation ||
      !s ||
      !Array.isArray(s.students) ||
      !Array.isArray(s.sessions) ||
      !Number.isSafeInteger(now)
    )
      return false;
    const a = item.args;
    if (operation === "sign-in-rate") return true;
    if (operation === "sign-in-session") {
      const student = s.students.find(
        (x) => x.id === a[0] && x.credentialVersion === a[1] && x.normalizedNickname === nickname,
      );
      return !!student && (await crypto.verifyPin(student.id, body.pin, student.pinHash)) === true;
    }
    if (operation === "sign-out") {
      const digest = crypto.sessionDigest(a[0]),
        session = s.sessions.find(
          (x) =>
            x.digest === digest &&
            !x.revoked &&
            Number.isSafeInteger(x.expiresAt) &&
            now < x.expiresAt,
        );
      return (
        !!session &&
        s.students.some(
          (x) => x.id === session.studentId && x.credentialVersion === session.credentialVersion,
        )
      );
    }
    return false;
  };
  return Object.freeze({
    resolveAccountMutation: resolver,
    sessionToken: resolver.sessionToken,
    authorizeAdmission,
  });
}
