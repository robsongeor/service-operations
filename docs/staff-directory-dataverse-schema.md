# Staff Directory Dataverse Schema

Status: the original three classification columns were provisioned, published, and verified in the
target Dataverse environment on 13 August 2026. Surname and GreenTree Employee Code were provisioned,
published, and verified on 11 December 2026 after approval of the Staff-to-GreenTree matching review.
The same run populated 30 confirmed active Staff rows, preserved every existing short display name,
and intentionally left the `Test` Staff row blank.

## Existing table

The feature extends the existing user-owned `gr_mechanic` table (`gr_mechanics`, primary key
`gr_mechanicid`, primary name `gr_name`). No table, lookup, ownership, or historical relationship
is replaced.

| Display name | Logical name | Type | Contract |
| --- | --- | --- | --- |
| Department | `gr_department` | Local Choice | Service `122830000`; Accounts `122830001`; Sales `122830002`; Management `122830003`; Other `122830004` |
| Can be assigned Jobs | `gr_jobassignmentenabled` | Yes/No | Default Yes for new rows; null legacy values are interpreted as Yes by the application |
| CC on customer emails | `gr_customeremailccenabled` | Yes/No | Default No; only explicit Yes on an active Staff row with a valid email adds that address to customer-email CC |
| Surname | `gr_surname` | Single line text (100) | Optional; shown with the display name on the Staff screen, but excluded from Job technician labels |
| GreenTree Employee Code | `gr_greentreeemployeecode` | Single line text (100) | Optional; stable GreenTree identifier used to query timesheets after an approved Staff match |

The columns are optional so existing records remain valid. They do not introduce new table
privileges; users still require their existing read/write access to `gr_mechanic`.

## Provisioning gate

Validate locally without authentication:

```powershell
pwsh scripts/manage-staff-directory-schema.ps1 -ValidateDefinition
```

Inspection and verification default to `LoginPrompt Never`. Provisioning, publishing, or an
interactive sign-in must not be run without explicit approval:

```powershell
pwsh scripts/manage-staff-directory-schema.ps1 -Mode Inspect
pwsh scripts/manage-staff-directory-schema.ps1 -Mode Provision -LoginPrompt Auto
pwsh scripts/manage-staff-directory-schema.ps1 -Mode Verify
```

Provision mode creates only the five columns in solution `ServiceOperationsNew`, publishes
`gr_mechanic`, and verifies the exact types, lengths, Choice values and Boolean defaults in the same connection.
The approved customer-email CC run completed successfully on 13 August 2026; no role, record, role
assignment, credential, or cloud configuration was changed.

## Name display boundary

`gr_name` remains the short Staff display name used in Job creation, scheduling and technician
assignment controls. The Staff directory combines `gr_name` and `gr_surname` for directory display
and search only. This avoids changing existing Job labels while preserving a complete staff name.

The GreenTree employee code is not inferred at runtime. A proposed mapping is reviewed by a person
before either column is backfilled. The initial approved backfill used one ETag-protected atomic
Dataverse batch and verified all 30 saved codes and surnames afterwards. Empty or skipped matches
remain empty. The approved ambiguous-name decision recorded `Mark` as GreenTree employee `ANDREWS`.
