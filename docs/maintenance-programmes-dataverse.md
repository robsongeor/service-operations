# Maintenance Profiles and Service Programmes — Dataverse changes

## Provisioning status

Provisioned and published in the `ServiceOperationsNew` solution by
`scripts/setup-maintenance-programmes-schema.ps1`. The explicit Servicing Status choice was added
and verified on 1 December 2026.

- All ten columns below were verified from live Dataverse metadata.
- 189 existing Equipment records were backfilled to Service Programme = ICE Standard
  and Maintenance Profile = Standard.
- All 5,427 Equipment records were explicitly backfilled to Servicing Status = Not Configured.
  Independent follow-up found zero missing values and no record was automatically enrolled as
  Active Servicing or excluded as Not Active.
- Power Type was intentionally left unset because no authoritative classification source
  was available. It was not inferred from Equipment names, makes, models, or descriptions.
- The provisioning script is idempotent and can be rerun to verify the schema and backfill
  only missing safe defaults.

## Reviewed fleet configuration — 1 December 2026

The reviewed Make + Model workbook is now applied to live active Equipment through
`scripts/reconcile-equipment-maintenance-configuration.mjs`.

- Exact normalized Make + Model matching configured all 5,040 machines in the 1,107 reviewed
  groups: 2,505 Electric and 2,535 ICE (LPG / Diesel).
- The 387 machines in 249 unclassified groups were left unchanged.
- Valid existing High Usage, Standard and Low Usage profiles were preserved. Missing or invalid
  profile values defaulted to Standard. The final classified population is 28 High Usage,
  4,980 Standard and 32 Low Usage.
- The guarded run updated 4,896 Equipment records, updated 597 existing service plans, created
  12,239 missing A/B/C plan rows and removed six redundant duplicate plan rows. For the duplicate
  groups, the canonical row with maintenance history was retained before the redundant rows were
  removed.
- A complete post-write read found zero remaining Equipment changes, plan updates, missing plans,
  duplicate plans or reconciliation exceptions.

The exact plan was snapshot-count checked, ETag bound and backed up before writes. The current
zero-write audit is retained in `reports/equipment-maintenance-configuration-plan-2026-12-01.json`,
with the per-machine result in
`reports/equipment-maintenance-configuration-reconciliation-2026-12-01.csv`.

## Confirmed existing schema

- Equipment: `gr_equipment` / `gr_equipments`.
- Equipment Service Plan: `gr_equipmentserviceplan` / `gr_equipmentserviceplans`.
- Existing plan fields include `gr_servicetype`, `gr_intervalhours`,
  `gr_lastcompleteddate`, `gr_lastcompletedhours`, `gr_nextduehours`,
  `gr_nextduedate`, and `gr_active`.
- Equipment has `gr_currenthourmeter` and the legacy `gr_servicetrackingenabled` flag. New servicing
  participation uses `gr_servicingstatus`; the legacy flag is not authoritative.
- No authoritative Equipment power, fuel, drive, or engine classification was found
  in the current queries, types, schema documentation, or application mappings.

## Required new Equipment columns

The following columns are provisioned in the `ServiceOperationsNew` solution.

| Display name | Recommended schema/logical name | Type | Required/default | Purpose |
|---|---|---|---|---|
| Power Type | `gr_PowerType` / `gr_powertype` | Local Choice | Optional; Other/Unknown | ICE, Electric, Other/Unknown classification |
| Service Programme | `gr_ServiceProgramme` / `gr_serviceprogramme` | Local Choice | Optional; ICE Standard | Authoritative active service-level rule |
| Maintenance Profile | `gr_MaintenanceProfile` / `gr_maintenanceprofile` | Local Choice | Optional; Standard | Authoritative time-frequency rule |
| Servicing Status | `gr_ServicingStatus` / `gr_servicingstatus` | Local Choice | Optional; Not Configured | Explicit participation in servicing operations |
| Custom A Enabled | `gr_CustomAEnabled` / `gr_customaenabled` | Yes/No | Optional; Yes | Custom programme A applicability |
| Custom B Enabled | `gr_CustomBEnabled` / `gr_custombenabled` | Yes/No | Optional; No | Custom programme B applicability |
| Custom C Enabled | `gr_CustomCEnabled` / `gr_customcenabled` | Yes/No | Optional; Yes | Custom programme C applicability |
| Custom A Interval Days | `gr_CustomAIntervalDays` / `gr_customaintervaldays` | Whole Number | Optional | Custom profile A time interval |
| Custom B Interval Days | `gr_CustomBIntervalDays` / `gr_custombintervaldays` | Whole Number | Optional | Custom profile B time interval |
| Custom C Interval Days | `gr_CustomCIntervalDays` / `gr_customcintervaldays` | Whole Number | Optional | Custom profile C time interval |

Choice contracts proposed by the typed application model:

- Power Type: ICE `122830000`, Electric `122830001`, Other/Unknown `122830002`.
- Service Programme: ICE Standard `122830000`, Electric Standard `122830001`,
  Custom `122830002`.
- Maintenance Profile: High Usage `122830000`, Standard `122830001`,
  Low Usage `122830002`, Custom `122830003`.
- Servicing Status: Not Configured `122830000`, Active Servicing `122830001`,
  Not Active `122830002`.

The first release uses typed, seeded definitions rather than new administration tables.
Stable numeric values are used; display labels are never business keys. A later
administration release can replace these Choices with definition tables without changing
the resolved configuration consumed by the application.

## Seeded interval contract

The interval matrix is application-owned; the existing Dataverse Choice values require no new
metadata columns.

| Programme | Standard | High Usage | Low Usage |
| --- | --- | --- | --- |
| ICE A | 250 hours / 6 months | 250 hours / 3 months | 250 hours / 12 months |
| ICE B | 1,000 hours / 24 months | 1,000 hours / 12 months | 1,000 hours / 48 months |
| ICE C | 2,000 hours / 48 months | 2,000 hours / 24 months | 2,000 hours / 96 months |
| Electric A | 500 hours / 6 months | 500 hours / 3 months | 500 hours / 12 months |
| Electric C | 3,000 hours / 36 months | 3,000 hours / 18 months | 3,000 hours / 72 months |

Saving maintenance setup reconciles `gr_intervalhours`, baseline-derived `gr_nextduehours`,
baseline-derived `gr_nextduedate`, and plan applicability. Existing inactive plan history is kept.
The Custom profile continues to store positive whole-day calendar intervals on Equipment.

## Migration

1. Create and publish the columns above.
2. Backfill existing Equipment to Maintenance Profile = Standard and Service Programme =
   ICE Standard. Backfill every missing Servicing Status to Not Configured; never infer Active
   Servicing from plans, Jobs, ownership, Customer or Site.
3. Do not infer Electric from Make, Model, description, or hour-meter data.
4. Supply or review authoritative power-type data before classifying Equipment as Electric.
5. For confirmed Electric Equipment, set Power Type = Electric and Service Programme =
   Electric Standard. Keep A and C plans active, set existing B plans inactive, and do
   not delete B plan history or historical B Jobs.
6. Equipment without new values remains safe because application fallbacks are Standard
   + ICE Standard.

Changing programme synchronizes plan applicability and programme-specific interval hours: inactive
plans retain their completion history; missing newly applicable plans are created with an unknown
baseline and no invented completion.

## Query and payload impact

The shared Equipment query and authoritative completion Equipment query select all new
columns. Equipment create/update payloads write them. Service completion loads all plans,
including inactive historical plans, so an old B Job remains readable and can be completed
without activating B in the current Electric schedule.

## Security roles

- Operational users: read Power Type, Service Programme, Maintenance Profile and Servicing Status; read
  custom settings; update those Equipment columns only if programme changes are part of
  their role; read Equipment Service Plans.
- Full Access, Service Coordinator, Office Admin / Job Card Admin and Job Book Admin users may
  classify Servicing Status. Restricted office writes remain guarded to this single Choice.
- Maintenance managers: update Equipment programme/profile and activate/deactivate or
  create Equipment Service Plans.
- Ordinary users should not manage global definition contracts.
- Existing Job and service-completion privileges remain required.

Normal programme/profile saves do not delete history, Jobs, completed plan values or B-service
records. The one-time reviewed fleet reconciliation removed only six redundant duplicate plan rows;
the canonical rows and their available completion history were retained.
