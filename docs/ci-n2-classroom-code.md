# CI-N2 shared classroom codes

The internal staff-authorized code engine shares the canonical Wix scheduling repository. It issues a cryptographically random six-digit string once per class, reusable by eligible students until the class closes or its scheduled end. Staff can explicitly rotate using the current code generation (0 for initial issuance). Only keyed HMAC digests are stored, including bounded history to prevent reissuing the same digits within a classroom session. The maximum is 20 issues per session, after which staff may close and reopen. A lost display can be replaced but not recovered as plaintext. No plaintext or digest is exposed by lifecycle summary; only the confirmed issue response contains the code. Known CAS conflicts can retry; uncertain writes require a fresh state read before rotation.

This internal foundation does not add a public route, student joins, attendance, UI, or learning grants. The predicate is not an authorization endpoint. CI-N3/N4 must enforce student authentication, membership, current booking, rate limiting and atomic attendance/grants; never treat a shared code as proof of physical presence. Staff approval remains necessary before learning. Existing individual code check-in is unchanged.

Tests: node --experimental-default-type=module --test tests/m1-classroom*.test.mjs
