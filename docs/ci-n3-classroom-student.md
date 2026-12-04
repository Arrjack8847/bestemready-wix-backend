# CI-N3 student classroom validation

Private QA nickname-auth action nickname-classroom-validate accepts exactly action and a six-digit string. Uses the authenticated child's current Robotics booking automatically. Verifies owner, membership/holds, current classroom, and the latest shared code. Uses existing strong-store student rate limits: five attempts per child per five minutes, plus 120 comparisons per minute globally. Limits are independent of PIN login and survive classroom code rotation, reopening and device changes. No raw code or identity is logged. No attendance, booking, or grant mutation happens here. A successful CLASSROOM_CODE_VALIDATED response is not an authorization receipt; never trust it for learning or later attendance.

CI-N4 must combine server-side code validation and attendance/grant mutation in one canonical CAS operation, with fresh authoritative eligibility and no reliance on this preflight response. Student UI stays on the existing flow until that integration is ready. No additional email or OTP.

Tests: node --experimental-default-type=module --test tests/m1-classroom*.test.mjs
