# MELI monitoring — staged foundation

Not connected to MELI or deployed. The module accepts internal normalized events only, not actual MELI payloads. No secrets, credentials or real driver data belong in this public repository.

## Required provider access
Request read-only authorized access for Decargo's assigned station and drivers: unique route/driver identifiers, arrival scan, dock scan, departure scan, delivery outcomes, totals, timestamps, closure and optionally ETA/location. Confirm scope, event schemas, auth, webhook signatures or polling rate limits, retention and costs. Public shipment/RTT documentation does not establish access to these internal scans.

## Next implementation
1. Verify authorized sample events (redacted), identity mapping and event semantics, including failure retries and returns.
2. Implement authenticated provider adapter, persistent unique event IDs and route bindings, and transactional ingestion. Store minimal operational data, not buyer addresses. Keep access credentials server-side. Reject ambiguous matches; do not alter manual status on outage or unverified events.
3. Expose authenticated monitoring projection via existing sync/API; show last source update and stale/unknown state. Compare with manual operation before enabling automatic status changes and driver release.
4. Prefer official webhook delivery with reconciliation; otherwise authorized polling within rate limits. Free Render sleeps after inactivity; continuous polling is not guaranteed. Do not add paid infrastructure without approval.

## Tests
Run `npm test` or `node --test tests/meli-monitoring.test.js`. Test payloads are synthetic only. No production data or integration is claimed.
