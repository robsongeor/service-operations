# Optional early Job Card meter writer — controlled rollout

> **Superseded as the terminal completion dependency on 8 December 2026.** This checklist still
> governs the optional feature that copies a processed reading to an open Job before all required
> cards are complete. The normal all-cards-processed path now writes the selected Job meter,
> advances the Equipment snapshot when appropriate, and completes the Job in one protected
> transaction using the existing completion identity. Do not enable this optional early writer
> merely to obtain terminal completion behavior.

Reviewed 30 November 2026. **The Job columns and guard capability are deployed, but the meter-writer
identity, role, secure configuration, credentials, and feature flags are not activated.** The technician app remains parked. This checklist covers office-processed
Job meter writes only, not broader application rollout.

## Verified state

| Item | Evidence |
| --- | --- |
| Existing Job reading type and recorded date | Live read-only verification passed: Actual/Estimated Choice and Date Only metadata |
| `gr_hourmeterapprovalreference` | Optional String(100) provisioned, published, and verified in `ServiceOperationsNew` on 30 November 2026 |
| Dedicated meter role/application | Named role absent; no application user or credential provisioned in this work |
| Live access guard | The current `1.0.27.0` assembly retains the 14 access guards; the meter-writer identity/secure configuration remains unactivated |
| Guard capability | The earlier `1.0.2.0` minimum meter-writer guard contract is incorporated into the newer assembly, but its dedicated identity/role/secure-configuration rollout is still incomplete |
| Activation | Both meter flags remain off; no production data writes |

Schema provisioning is complete and changed no business rows. Identity/role/guard configuration,
credentials, feature activation, deployment, and controlled acceptance remain separate approval
gates. Local checks do not substitute for acceptance with actual application and human identities.

### Historical processed-card inventory

`scripts/audit-job-card-meter-backfill.mjs` audited the authoritative yellow-cliff table and current
Dataverse Jobs, then applied only exact approved plan `782a9721…25806`. The migration selected the
latest processed card per Job, used 207 explicit meter dates and 38 submission-date fallbacks,
included 12 operationally Complete Jobs, and saved and verified 245 Job/Azure pairs. Every write
used the planned Job and Table ETags; zero failed. A protected rollback snapshot was created before
the first mutation. Post-write audit found all 245 cards with saved processing evidence.

Eight remaining Jobs and their cards both lack Equipment binding, so no provenance reference can be
formed: 147930, 147323, 147365, 148318, 148169, 147447, 147561 and 148151. TEST1 and 147174 point to
missing source Jobs and have no current Job-number match. These ten records remain unchanged for
manual reconciliation. Three older duplicate cards were retained as history and not applied.

## Security contract

The reviewer is validated with delegated Dataverse identity and direct or team-derived membership
in `System Administrator`, `Service Operations`, or `Service Operations - Office Admin`. These map
to Full Access, Service Coordinator, and Office Admin / Job Card Admin. Every other role is denied.
The submitted reading/date and processing administrator are saved durably in Azure before synchronization.
The existing **Mark complete** office action is the authorization event; there is no separate meter
confirmation, correction, or exception form.
The dedicated server identity can patch exactly these four Job attributes, together:

- `gr_hourmeter` — nonnegative whole hours.
- `gr_hourmeterreadingtype` — Actual (`122830000`).
- `gr_hourmeterrecordeddate` — valid, nonfuture Date Only.
- `gr_hourmeterapprovalreference` — `reviewId|hours|YYYY-MM-DD|equipmentId`.

The reference binds evidence; it is not an authorization token. A missing or invalid submitted
reading date blocks office completion instead of being inferred. Lower or unusual submitted readings
are written only to the Job and remain subject to the existing forecast anomaly/reset rules. The server credential remains
trusted and must not be available to browsers. The backend enforces ETags, source bindings and
Equipment-baseline checks. The plugin checks caller/role/application, exact fields and current Job
state inside PreOperation; it does not inspect HTTP If-Match or verify an Azure approval itself.
No status, equipment, maintenance, WOF, create, delete, assign or share operation is permitted.

Use a new application identity, not the existing GreenTree/general identity. Its only Dataverse
role is the [writer manifest](../dataverse/access/job-card-meter-writer.json), with no Basic User or
other baseline. The six organization-depth privileges are Job read/write, Equipment read and
System User/Role/Team read. Field restriction comes from the guard, not the table-level role.
Neither humans nor teams receive this role. App-user creation and security-role assignment are
separate administration steps. [Microsoft application-user administration](https://learn.microsoft.com/en-us/power-platform/admin/manage-application-users).

The optional secure tuple is `meterrole=<role ID>;meteruser=<systemuser ID>;meterapplication=<client ID>`.
It must appear identically on all 14 access guards alongside the existing human role map. The
configured user or any holder of the role enters the meter policy before the Full/Coordinator
bypass. A mismatched or disabled identity is denied. No guard impersonation is introduced.
See [Microsoft plug-in caller context](https://learn.microsoft.com/en-us/power-apps/developer/data-platform/impersonate-a-user).

## Approved rollout sequence

1. **Capture recovery evidence.** Confirm the authoritative yellow-cliff Job Card backend behind
   the V2 bridge. Its frontend is V3; the preserved backend/storage contract remains authoritative.
   Record the source revision, API/client artifacts, current assembly hash/step configuration,
   human role IDs, setting names/flag states and rollback artifacts. Resolve the existing
   [signing-key recovery gate](unified-job-workflow-signing-key.md). Keep secrets outside Git/output.
2. **Schema — complete 30 November 2026.** `manage-hour-meter-reading-schema.ps1` ran in
   Provision mode with `-IncludeJobCardApproval`; it verified the existing Choice and Date Only
   columns, created only the missing optional String(100) reference, published the Job table, and
   reverified all three definitions. No backfill, existing-value update, or business-row change ran.
3. **Create the dedicated identity/role.** An approved administrator registers a backend-only
   application, creates its enabled Dataverse application user and grants exactly the manifest.
   Do not copy another user's roles or alter the existing GreenTree identity. Record tenant/client,
   application-user and role IDs. Keep credentials unavailable to the app until guard configuration
   is verified. If the six-privilege model fails, stop and investigate; do not add broad roles.
4. **Verify the current signed assembly.** Confirm the deployed newer assembly still contains the
   reviewed meter-writer guard contract and capture its version/hash. Update only if verification
   proves the contract is absent; never create duplicate steps,
   changing step states/filters/images, assigning humans, enabling numbering invariants or invoking
   broad Provision. Reverify the 14 synchronous, enabled, caller-context PreOperation registrations.
   The old four-profile configuration remains supported during this phase.
5. **Inspect, plan, configure.** Run the inspector below with the new client ID. Confirm exclusive
   user/role assignments and exact privilege depths. Run the configuration tool in default Plan mode.
   Only after reviewing that plan, use Apply with both confirmation switches and a new protected
   backup file path. Keep concurrent plugin/role administration stopped through snapshot and Apply.
   The tool preserves the four human maps, retains old secure-config rows, and attaches the new tuple
   to all 14 guards in one transaction. Re-run inspection; require all readiness checks true.
6. **Backend settings and compatible release.** Deploy the reviewed backend compatibly with the
   existing V1 clients/links; install only `JOB_CARD_METER_DATAVERSE_TENANT_ID`,
   `JOB_CARD_METER_DATAVERSE_CLIENT_ID`, `JOB_CARD_METER_DATAVERSE_CLIENT_SECRET` in protected
   server settings. Neither meter flag is enabled yet. Reconciliation status/Assignment reads
   retain their existing separate identity. A meter authentication failure must never reuse it.
7. **Acceptance.** Rehearse the matrix below in nonproduction first. Live write testing requires
   approved controlled Job/Equipment records and a narrowly approved activation window; do not
   use ordinary customer Jobs as test fixtures. Record before/after evidence and tested identities.
8. **Activate only after acceptance.** Enable `JOB_CARD_METER_APPROVAL_ENABLED` on the authoritative
   backend and release the compatible frontend with `VITE_JOB_CARD_METER_APPROVAL_ENABLED`.
   Confirm schema reads and automatic Mark-complete behavior. Test both V2 and V3/yellow-cliff
   clients; clients must not submit editable meter replacements. Monitor pending/failed processing
   evidence and replay after office filing.
   Cursor queue activation is a different release gate, not included here.

### Operator tools

Read-only examples, from the repository root (replace the client ID):

```powershell
powershell.exe -NoProfile -File scripts/manage-hour-meter-reading-schema.ps1 `
  -Mode Verify -IncludeJobCardApproval -UserName georger@liftrucks.co.nz -LoginPrompt Never

powershell.exe -NoProfile -File scripts/inspect-job-card-meter-access.ps1 `
  -ApplicationId <dedicated-client-id> -UserName georger@liftrucks.co.nz -LoginPrompt Never

powershell.exe -NoProfile -File scripts/configure-job-card-meter-guard.ps1 `
  -Mode Plan -ApplicationId <dedicated-client-id> -UserName georger@liftrucks.co.nz -LoginPrompt Never
```

Apply additionally requires `-ConfirmMeterFeatureDisabled -ConfirmExclusiveDeploymentWindow`
and `-BackupPath` pointing to a new protected file in an existing directory. This tool does not
create identities, credentials, roles, privileges, schema or assemblies, and cannot activate flags.
Its existing-role/application branches and live Apply transaction have not yet been exercised.

**Generic deployment-tool limitation:** `manage-unified-job-workflow-deployment.ps1` still verifies
the original four-profile secure map. After adding the meter tuple its verification must fail closed,
not strip the tuple. Do not use broad Provision as an assembly-upgrade shortcut. Future releases
must coordinate that verifier with this inspector before any role/configuration mutation.

## Acceptance matrix

| Check | Required result |
| --- | --- |
| Authorized office processing | Mark complete automatically captures the immutable submitted reading/date and processing actor; exactly four Job fields change and no other record changes |
| Office/Job Book direct API; unauthorized reviewer | Denied, even when UI is bypassed |
| Dedicated identity: extra/null fields, create/delete, Equipment/status writes | Denied server-side |
| Wrong app/user/role, disabled user; meter identity also has broad role | Denied identity/payload violations; no broad-role bypass |
| Future/malformed date, inactive/void/complete Job, wrong equipment | Denied without silently altering evidence |
| Older date, different same-day reading, stale Job ETag | Conflict; no unconditional overwrite |
| Lower/large-jump submitted reading | Copy to the Job without a second office prompt; forecast anomaly/reset rules remain responsible for interpretation |
| Failure before/after Job write, lost response, repeat retry | Saved processing evidence is retained; retry is safe; identical applied evidence is a no-op |
| Missing credentials, wrong client, token failure | Meter update stays pending/failed; no general/GreenTree fallback |
| Flag off | No meter token acquisition or Job mutation; explicit retry refused |
| Scheduled recovery after office filing | Same immutable processing evidence is applied once with the dedicated identity; failures remain visible |
| Predictions and completion | Processed dated evidence may inform usage; operational completion/service/WOF remain separate |

Offline tests cover policy/coordination behavior, not Dataverse runtime authorization or a live
end-to-end write. Test guard ordering, bulk/import entry points, actual role resolution, field security,
and other installed plugins; unexpected behavior blocks activation. Never fix denial by adding FullAccess.

## Stop and rollback

1. Disable backend meter processing and the matching frontend flag; pause meter recovery if needed.
   Retain pending/failed approvals. Do not remove the source evidence, Job readings/reference or schema.
2. Block the dedicated identity's access (disable that application user or remove its sole role)
   before restoring old assembly/configuration; do not change the shared GreenTree identity.
3. Restore each access step's prior secure-config reference from the captured backup in a controlled
   transaction, keeping all 14 guards enabled. Old secure-config rows are deliberately retained.
   Restore the previously verified signed assembly only after new processing is stopped and the
   config is compatible; verify human allowed/denied behavior and unchanged numbering-step states.
4. Restore API/client artifacts only after proving they preserve newer Azure approval/audit fields.
   If old code cannot round-trip them, leave meter features disabled on the compatible backend.
5. Audit any already-applied readings against saved approvals. Incorrect evidence needs a separate
   authorized correction; rollback must not blindly overwrite readings or delete history.

There is no automatic rollback command or approval to delete the new identity/column. Rehearse
recovery and record outcomes before activation. Remaining application-wide gates are in
[release readiness](../RELEASE_READINESS.md); these meter changes do not close them.
