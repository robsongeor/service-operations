# Deployment Architecture

## Overview

The application is deployed as an Azure Static Web App with a managed Azure Functions API.
Deployment is separate from Dataverse provisioning.

## Pipeline

There are two frontend deployment workflows, not one:

| Branch | Workflow / destination |
| --- | --- |
| `v2-deployment` | `azure-static-web-apps-kind-wave-0cdea2200.yml` / **V2 Live**, the user-facing production application |
| `v3-deployment` | `azure-static-web-apps-yellow-cliff-068680700.yml` / **V3 Dev**, the production-connected development frontend |

Both explicitly build on Node 20 with `npm ci` and `npm run build`, upload `dist` with
`skip_app_build: true`, and deploy managed API source from `api`. V2 labels its short SHA as
`V2 Live`; V3 labels its short SHA as `V3 Dev`. Server settings remain separate from public
build-time flags.

The live office entry point is
[`https://kind-wave-0cdea2200.2.azurestaticapps.net/job-book`](https://kind-wave-0cdea2200.2.azurestaticapps.net/job-book).
Yellow-cliff's frontend is available at
[`https://yellow-cliff-068680700.7.azurestaticapps.net/`](https://yellow-cliff-068680700.7.azurestaticapps.net/)
for V3 development and acceptance. **V3 Dev is not a data sandbox:** it uses production-connected
configuration and can reach shared operational services.

Yellow-cliff's frontend is V3, but its existing same-origin Job Card API/storage remains the
authoritative shared backend used by V2. Do not call the current yellow-cliff frontend V1 or remove
the host merely because V1 navigation was replaced. A yellow-cliff frontend change is a development
release; a yellow-cliff API/storage change can still affect V2 Live and requires production controls.

### V3 feature promotion to V2 Live and rollback point (18 December 2026)

The tested V3 source was merged into the user-facing `v2-deployment` branch in commit `34574ed` while
retaining the V2-specific production workflow, release label, shared Job Card backend bridge and
disabled activation gates. Azure Static Web Apps run `50243986415` and Wiki publication run
`50243986434` completed successfully. Read-only smoke checks found `V2 Live · 34574ed`, returned
`200` from `/`, `/rego` and `/servicing`, returned `404` for an invalid anonymous Job Card token, and
returned `401` for anonymous Service Coordination and Job Card review reads.

The exact pre-cutover V2 tree is commit `18c9ec9`, permanently marked by annotated tag
`v2-live-before-v3-cutover-2026-12-18`. Roll back by creating and pushing a new audited commit whose
tree matches that tag; never force-push `v2-deployment`. The application rollback restores source and
managed API code but does not reverse Dataverse records written after cutover. Review those records
separately if an incident requires data remediation.

### Open-job export and 14-day Job Card links (18 December 2026)

V3 commit `ea53e59` deployed successfully to yellow-cliff in GitHub Actions run `50249401108`, then
the isolated production commit `b19336c` deployed successfully to V2 Live in run `50249419353`.
Read-only asset checks found `V3 Dev · ea53e59` and `V2 Live · b19336c`; the V2 Job Card review bundle
contains the Open jobs CSV control. The release adds filtered technician Open-job exports with
GreenTree labour totals/latest dates and explicitly requests a 336-hour lifetime for new or resent
ordinary Job Card links. Existing link expiries and the separate Site Check link lifecycle are not
migrated. Pre-push validation passed 202 API tests, 12 Job Card link/email tests, 58 technician/review
UI tests, full lint and the production build. No Dataverse schema, role, assignment or hosted setting
changed. The pre-cutover rollback tag `v2-live-before-v3-cutover-2026-12-18` remains available.

### Operational Job status ownership release evidence (18 December 2026)

V3 commit `4c37d36` deployed successfully to yellow-cliff in GitHub Actions run `50226752493`.
The release makes operational status workflow-owned in normal Job editors, adds the separate
GreenTree-terminal workflow-exceptions worklist and adds an authenticated bounded Job Card status
reconciliation action. Read-only smoke checks found the exact `V3 Dev · 4c37d36` label, returned
`200` from `/` and `/jobs`, and returned `401` for anonymous Service Coordination context and Job
Card reconciliation requests. No hosted setting, Dataverse schema, role or assignment was changed.
Named-user recovery acceptance, scheduling and backlog monitoring remain separate gates.

### Servicing, REGO and operations release evidence (18 December 2026)

V3 commit `3cf0a9f` deployed successfully to yellow-cliff in GitHub Actions run `50241208672`; the
version-controlled Wiki published successfully in run `50241208650`. The release adds the separate
REGO renewal workspace, provisional A/B/C service evidence after all required Job Card submissions,
historical service-completion audit tooling and the accumulated owner-only operations updates.
Before push, the complete application suite, full lint and production build passed. Read-only live
checks found the exact `V3 Dev · 3cf0a9f` label, returned `200` for `/`, `/rego` and `/servicing`,
returned the expected `404` for an invalid anonymous Job Card token, and returned `401` for anonymous
Service Coordination and Job Card review reads. No Dataverse schema, role, assignment or hosted
setting was changed by this release. Named-user REGO renewal and submitted-Service evidence remain
the final operational acceptance checks.

### Richard Job Card access release evidence (27 November 2026)

The shared-backend-first release deployed yellow-cliff commit `f422394` in GitHub Actions run
`45937001025`, followed by V2 Live commit `a94ddb8` in run `45937454265`. Both deployment jobs
completed successfully. Read-only smoke checks returned `200`, matched the expected release labels,
found `richardc@liftrucks.co.nz` in both deployed client bundles and received the expected safe `404`
response for an invalid anonymous Job Card token. The release changed no hosted settings, Dataverse
schema, roles, assignments or feature flags.

### Job Card release evidence (25 November 2026)

The shared-backend-first release deployed yellow-cliff behavior commit `099c68b` in GitHub Actions
run `45465280063`, followed by V2 Live behavior commit `2b3e326` in run `45465736451`. Both workflows
completed successfully. Read-only smoke checks returned `200`, matched the expected release labels,
found the Customer PO form code in both deployed portal bundles, and received the expected safe
`404` response for an invalid anonymous Job Card token. The release added optional immutable
Customer PO evidence/PDF mapping and Anthony's recipient allowlist entry. It changed no hosted
settings, Dataverse schema, roles, assignments or feature flags.

### V3 configuration in source (21 October 2026)

V3 enables application-role enforcement, unified registration/workflow, Service Coordination
branch filtering and personal watchlists. Regional Job Books outside Auckland and Job Card progress
summaries remain disabled. The Service Coordination server gate and required GreenTree/TimeCloud
settings are enabled in the yellow-cliff environment. The managed-worklist baseline commit `0ac63fb` deployed successfully in
GitHub Actions run `39550927453`; `/` and `/jobs` returned 200 and the anonymous Service
Coordination context boundary returned 401.

### V2 configuration in source (21 October 2026)

| Setting | Workflow value |
| --- | --- |
| `VITE_APPLICATION_ACCESS_CONTROL_ENABLED` | `true` |
| `VITE_UNIFIED_JOB_REGISTRATION_ENABLED` | `true` |
| `VITE_UNIFIED_JOB_WORKFLOW_ENABLED` | `true` |
| Regional-book and regional-allocation flags | `false` |
| `VITE_JOB_CARD_SHARED_BACKEND` | `v1-production` |
| `VITE_EQUIPMENT_REALTIME_API_URL` | `https://serviceops-equipment-realtime-bbd3f9.azurewebsites.net/api` |
| External-supplier / hour-meter classification flags | Not enabled by this workflow; default false |

This table describes the workflow, **not a fresh observation of the deployed artifact**.
Local `.env` values do not automatically change a hosted build. Rebuild when changing Vite flags.
The readiness manifest's flag-off status is stale relative to these build settings; reconcile
manifest/tests and deployed evidence before treating it as approval.

The workflows currently build without enforcing the full test/lint/plugin policy gates.
The initial audit failures have been repaired locally; see
[release readiness](../../RELEASE_READINESS.md). Add CI gates before broader rollout.

Do not retire yellow-cliff's authoritative Job Card backend or toggle all feature switches
together: V2 and V3 share backend dependencies. Capture exact artifact/configuration and rollback
before changing cloud resources. [Retirement checks](retirement-plan.md) cover those dependencies.

## Configuration

Public build-time variables:

```text
VITE_MSAL_CLIENT_ID
VITE_MSAL_TENANT_ID
VITE_DATAVERSE_URL
VITE_MSAL_SILENT_REDIRECT_URI (optional)
VITE_HOUR_METER_CLASSIFICATION_ENABLED (optional; default false)
VITE_EXTERNAL_SUPPLIER_ASSIGNMENT_ENABLED (optional; default false)
```

When `VITE_MSAL_SILENT_REDIRECT_URI` is configured, its exact
`https://<application-origin>/auth/silent.html` value must also be registered as a
Single-page application redirect URI in Microsoft Entra.

The Job `gr_hourmeterreadingtype` Choice and `gr_hourmeterrecordeddate` Date Only column were
provisioned and structurally verified in the target Dataverse environment on 14 August 2026. Local
development may set `VITE_HOUR_METER_CLASSIFICATION_ENABLED=true`; keep deployed settings unchanged
until manager read/write and Actual/Estimated completion smoke testing passes. A build with the flag
disabled continues to omit both columns.

Keep `VITE_EXTERNAL_SUPPLIER_ASSIGNMENT_ENABLED=false` until the
`gr_job.gr_externalsupplierdetails` Memo column, `ExternalSupplierDetails` input on
`gr_RegisterJobBookJob`, and the matching signed registration and restricted-access plugins have
all been deployed and verified. The disabled build hides Other supplier and omits the new field
from Dataverse selects, filters and writes, so frontend deployment may safely precede the backend
release. Enabling the flag is the final cutover step and requires a new frontend build.

New job-level Job Cards use the resources/settings templates documented in
[Azure Job Card Storage](../azure-job-card-storage.md). Deploy resources and backend
configuration before the API/client cutover. Keep existing settings for Site Checks.

### Temporary V2 Job Card backend bridge

The V2 pilot currently sets the legacy compatibility value
`VITE_JOB_CARD_SHARED_BACKEND=v1-production`. Marked Job Card
requests received by V2's managed `/api/jobsubmission` and `/api/jobcardreviews` endpoints are
forwarded server-to-server to the fixed yellow-cliff Static Web App origin. That preserved backend,
now hosted alongside the V3 frontend, remains the source of truth for Job Card links, private
storage, technician submissions, photos, email,
review queues and office review actions while the bridge is enabled. The bridge forwards only the
delegated Dataverse bearer token and bounded request data; it does not forward browser cookies,
standard authorization headers, origins or caller-selected destinations. Do not retire the
yellow-cliff Job Card resources during this period.

The 11 October V2 release keeps this bridge and explicitly disables automatic meter processing and cursor
queue flags. New review controls require the authoritative detail response's boolean
`officeRecoveryAvailable`; public meter-date entry requires `meterRecordedDateAvailable`.
Missing/false capabilities hide the new actions/field, while existing completion, follow-up,
PDF and photo downloads continue using the legacy contract. The proxy accepts the new bounded
query keys for a future compatible shared-backend upgrade; it does not implement those operations
itself. Publishing V2 does not publish new services to yellow-cliff or deploy the Dataverse meter guard.

This bridge is an interim rollout measure, not the permanent architecture. Before it can be
removed, provision the equivalent settings on V2 or on a dedicated shared Job Card backend:

```text
DATAVERSE_URL
DATAVERSE_TENANT_ID
DATAVERSE_CLIENT_ID
DATAVERSE_CLIENT_SECRET
AZURE_STORAGE_CONNECTION_STRING
JOB_CARD_STORAGE_MODE=azure
JOB_CARD_TABLE_NAME
JOB_CARD_PHOTO_CONTAINER
ACS_EMAIL_CONNECTION_STRING
ACS_EMAIL_SENDER
JOB_CARD_REVIEW_EMAIL_TO
APP_PUBLIC_URL
```

New Office Admin Job Book registrations require `gr_jobtype`. The ordinary allowed values are
Service, Breakdown, Transport, Workshop/Prep and Other. Service additionally requires
`gr_servicetype` Checkover, A, B or C. Unified workflow `1.0.30.0` validates this contract when the
new client supplies it. The live API parameter is temporarily optional to preserve the older V2
client during cutover; a missing value does not invent a type. Historical unclassified Jobs remain
readable compatibility data. Job Status is a separate control.

After provisioning, run the production-safe Job Card smoke covering link generation, public
lookup, submission, photo storage/download, email, manager review and replay rejection. Only after
that smoke passes should `VITE_JOB_CARD_SHARED_BACKEND` be removed from the V2 deployment workflow,
V2 redeployed and verified, and the proxy code retired. Provisioning, setting changes and bridge
retirement remain separately approved production operations.

Server-only Site Check / legacy portal variables:

```text
DATAVERSE_URL
DATAVERSE_TENANT_ID
DATAVERSE_CLIENT_ID
DATAVERSE_CLIENT_SECRET
```

Equipment Map geocoding uses one additional server-only setting:

```text
GEOAPIFY_API_KEY
```

Without this setting, the page shows a safe configuration warning, address markers remain
unavailable, and the default same-origin map-tile proxy returns a safe configuration error. Create
and restrict the provider key separately; never expose it through a `VITE_` variable.
`VITE_EQUIPMENT_MAP_TILE_URL` may optionally select a different public Leaflet raster-tile template;
never put a provider credential in that browser-visible value.

### TimeCloud Job creation

V2 TimeCloud Job creation uses server-only credentials and remains independently gated by
`TIMECLOUD_JOB_CREATION_ENABLED`. Production promotion was approved and completed on 20 October
2026 with `TIMECLOUD_JOB_CREATION_ENABLED=true` and `TIMECLOUD_JOB_MODE=production`. The absent-mode
fail-safe remains `test`. The required settings, schema prerequisite, controlled smoke, cleanup,
promotion record and rollback procedure are maintained in
[`../timecloud-job-integration-rollout.md`](../timecloud-job-integration-rollout.md).

The managed address-search and Equipment Map APIs prefer the server-side `DATAVERSE_URL` setting.
Because this repository is dedicated to the Liftrucks tenant and Azure Static Web Apps does not pass
Vite build variables into its managed API runtime, those APIs use the fixed, non-secret Liftrucks
Dataverse origin when the setting is absent. An explicitly configured but invalid URL still fails
closed. `GEOAPIFY_API_KEY` has no fallback and must remain a server-only Static Web App setting.

Chargeable Invoice File-write release gates are server-only and default to disabled:

```text
CHARGEABLE_INVOICE_PREVIEW_ENABLED
CHARGEABLE_INVOICE_APPROVAL_ENABLED
```

Authenticated bounded PDF preview and Job lookup are read-only and do not require these flags.
Despite its legacy name, `CHARGEABLE_INVOICE_PREVIEW_ENABLED` gates confirmed import and source
File persistence. Do not set either flag to `true` as part of ordinary deployment. Enable the
relevant File-write path only after manager role assignments and its target-environment smoke are
approved. The authoritative yellow-cliff backend deliberately has no malware-scanning setting or
integration. The API package installs
`pdfjs-dist` and `pdf-lib`; dependency installation is required when the managed Function build
runs. Vite's local approval middleware loads that API service only when a development/preview
server is configured, so the root production build does not require or duplicate API-only PDF
packages before Azure builds the managed Functions directory. The managed Functions build uses
Node 20. `pdfjs-dist` is therefore pinned exactly to `5.4.624`, which supports Node 20.16+ and is
outside the high-severity advisory range affecting `>=5.6.83 <6.2.108`; do not float this package
without rechecking the Azure runtime, package engine and audit result together.

Approval generation additionally requires `CHARGEABLE_INVOICE_APPROVAL_ENABLED=true`. Leave it
false until the generated-PDF File path and manager-role smoke have passed in the target
environment. Enabling import does not enable approval generation.

Do not enable confirmed import until the approved Review Import Status and Document Upload
Status/Error columns have been provisioned and verified. The deployed smoke must cover a
de-identified new import, duplicate revision decision, failed-upload recovery and manager denial;
it must not send a real customer communication.

The authoritative release gates, de-identified smoke matrix and non-destructive rollback order are
maintained in [`../chargeable-invoice-review-operations.md`](../chargeable-invoice-review-operations.md).

Do not place the client secret in repository variables, source files, documentation, or
browser configuration.

## Dataverse provisioning

Schema scripts under `scripts/` are explicit administrative operations. Verify the target
environment, solution, logical names, compatibility, and idempotency before running them.
Application deployment does not implicitly provision Dataverse.

## Release workflow

1. Confirm schema and identity prerequisites.
2. Run tests, lint, build, and `git diff --check`.
3. Review the exact Git state and deployment branch.
4. Configure server settings through the authorised Azure administrative path.
5. Deploy through the established workflow.
6. Run a production-safe smoke test.

Do not deploy, provision, tag, or change production settings without explicit authorisation.

## GitHub Wiki publication

End-user Wiki pages are version-controlled under `docs/wiki/`. A push to `v2-deployment` or
`v3-deployment` that changes those files runs `.github/workflows/publish-wiki.yml`. The workflow
clones the repository Wiki, mirrors the complete `docs/wiki/` directory and pushes only when the
generated Wiki commit has changes.

Keep role boundaries and release status explicit in user pages. Do not describe a local-only
feature, an unprovisioned schema or a pending acceptance gate as live. Update `Home.md`,
`_Sidebar.md` and the relevant role guide together when adding a new page, then verify the Wiki
publication job after the source commit is pushed.

## Related files

- [`../../.github/workflows/azure-static-web-apps-yellow-cliff-068680700.yml`](../../.github/workflows/azure-static-web-apps-yellow-cliff-068680700.yml)
- [`../../.github/workflows/publish-wiki.yml`](../../.github/workflows/publish-wiki.yml)
- [`../../api/host.json`](../../api/host.json)
- [Authentication](authentication.md)
- [Security](security.md)
