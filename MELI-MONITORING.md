# Decargo Sync v0.2 — authorized read-only monitoring

Source: schema-only report supplied by operator from normal panel responses. Exact status/substatus values and scan event semantics are not yet verified.

- Extension observes normal get-routes-list responses, never issues MELI calls, and sends only a narrow allowlist of route data after explicit pairing and scope selection. No MELI cookies or tokens; no buyer addresses, contact info, or raw responses.
- Administrator can create/revoke one write-only connector key. Key hash and facility/carrier scope are stored server-side. Only the existing authenticated Decargo users can read the monitor. Rotating/revoking clears snapshots.
- Route observations are kept separately from operational state, displayed for 24 hours, and marked stale after 3 minutes. Cleanup occurs on receipt of new observations or revocation. Pagination coverage depends on pages actually observed.
- Status/substatus are displayed as provided; no automatic operational status changes or driver release. A plausible epoch first-movement timestamp may be shown, not interpreted as departure.
- In production, pair through Minha conta > Monitoramento MELI > Parear extensão. Select only your authorized facility and carrier in the extension and issue matching key; never share it in chat. Chrome must remain open and authenticated, with monitoring page receiving responses. Render free may sleep or have limits; no SLA.
- Next: validate status enums and actual arrival/dock/departure events and route identities, coverage and timing. Only then enable automatic operational transitions.
- Tests: npm test includes normalized event and snapshot allowlist/auth tests. No actual MELI responses or production DB needed for these unit tests.
