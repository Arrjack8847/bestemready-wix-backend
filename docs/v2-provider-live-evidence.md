# V2 provider live evidence — 2026-12-02 UTC
Probe source checkpoint: 71328d2deb2077ba90689a33bba70b90640e7194.
Site: 09d613aa-3a95-42ff-9ee3-2aa0c706c447. Synthetic collection V2ProviderAcceptance, all four collection-level permissions ADMIN, stateVersion and stateJson TEXT.
Record: v2-provider-race-71328d2-01 (retained for evidence).
Authenticated connector executed equivalent REST operations, not the Node probe itself.
Insert HTTP 200 at 2026-12-02T14:24:15.056Z; consistent read version 0.
Two competing PUT requests with condition.filter.stateVersion.$eq = "0": revocation version 1 HTTP 200; protected-write version 2 HTTP 428 WDE0193, request 1796221456.164837497811468.
Consistent read: version 1, stateJson {"marker":"revocation","audit":["revocation"]}, updated 2026-12-02T14:24:15.819Z.
Stale replay version 3 HTTP 428 WDE0193, request 1796221456.9351481014811474.
Final consistent read unchanged.
One observed race, not proof of all interleavings. No real business records or payments. No deployment.
Pending: actual V2 service integration, runtime credential scopes, special permissions, ambiguous-write reconciliation, bounded retries, independent acceptance. No local regression execution. Phase 2 HOLD.
