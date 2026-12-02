# Synthetic live Wix reconciliation evidence
Predecessor: 01f0b11908e92e8599e4079e52f4eb8437a327d5
Site: 09d613aa-3a95-42ff-9ee3-2aa0c706c447
Collection: V2ProviderAcceptance
Record: v2-provider-reconcile-01f0b119-01
Insert HTTP 200; conditional update HTTP 200. The acknowledgement payload was excluded from the reconciliation decision (simulated loss, not a real transport failure).
Consistent read recovered exact version 1 and expected serialized operation record: synthetic-operation-01, synthetic-student, synthetic-increment, expected version 0, result 1.
Decision RETURN_RECORDED_RESULT_WITHOUT_WRITE. Operation count 1, mutation count 1, final version 1, unchanged true.
No duplicate update submitted. No business data changed. Synthetic record retained.
This is an equivalent connector experiment, not execution of the published Node probe or integrated V2 service. The test did not explicitly assert top-level dataCollectionId in its reconciliation decision; collection isolation and full identity binding remain mandatory in production.
Production must bind operation identity, request fingerprint, authoritative version and recorded outcome, preserve durable evidence across subsequent writes, and hold unknown outcomes without blind retry. Missing evidence is not proof of noncommit.
Pending: real transport interruption, delayed commit, conflicting operation identity, runtime credential scope, special permissions, local regression and independent integrated acceptance. Phase 2 HOLD.
