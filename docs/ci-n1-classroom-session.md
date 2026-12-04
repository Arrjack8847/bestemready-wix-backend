# CI-N1 classroom session engine

Internal server-only lifecycle foundation. Wix scheduling aggregate remains the sole authority. One Robotics classroom per current MYT booked-hour slot. Staff with schedule:attendance permission can open or close it. Repeated open/close is idempotent; reopening creates a fresh session ID. Closing or reaching the slot end makes the classroom unavailable for new joins. Known CAS conflicts retry; uncertain commits are not blindly replayed. Expired rows are pruned on subsequent opens; this is not an attendance audit.

Existing individual check-in remains unchanged. No route, code, student enrollment, attendance write, learning grant, QR, or UI is enabled in this step. CI-N2 adds server-generated shared codes and their digest/rotation policy; CI-N3/N4 must implement per-student rate limiting and atomic attendance/grants against the same authoritative snapshot. Closing a classroom must not revoke a completed attendance or learning grant. Do not enable in live Wix before integration acceptance.

Tests: node --experimental-default-type=module --test tests/m1-classroom-session.test.mjs
