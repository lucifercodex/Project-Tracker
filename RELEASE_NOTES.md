# FiberOps 2.4.5 — Final Feature Update

## Employee ordering and Current Work

- Employee names are now displayed alphabetically in user directories, employee selectors, workload comparisons and employee-based views.
- Added **Current Work** to the sidebar. Admins and Moderators see the team grouped by employee; regular employees see their own active assignments.
- Current Work shows active, non-completed tasks with project number, city/state, job status, HUB, Infinium and CLLI values where available, task category, subgroup, task status, priority, due date and a shortcut to the related Job Details.

## Guidelines workspace

- Guidelines are alphabetically sorted by Market.
- Removed automatic county stacking. **None** shows all individual cards. **City**, **County** and **State** explicitly group cards at the selected level.
- Added stronger hover feedback to guideline cards.
- Edit/Delete controls now appear in the guideline detail header. Cancel/Save controls now appear in the Add/Edit form header, remaining visible while the form body scrolls.
- The Guidelines page's **Export All Fields** remains a full JSON export of the complete stored records. The full workspace Excel workbook now includes a Guidelines worksheet with every known field, rich requirements, reference URLs, CLLI/EXCH values, creation/update metadata, and additional stored legacy/future keys.

## Compatibility and deployment

- Includes the existing 2.4.4 CLLI Code label and 2.4.3 global processing acknowledgement, plus 2.4.2 connectivity/performance work.
- The `coArea` property remains the storage key behind the visible CLLI Code label.
- No database schema migration, production data reset, or workspace rewrite. Existing Neon and Render settings are retained.
- Web-only package; no Android APK.

## Validation

- `npm run check` — passed.
- All unit/static regression tests — passed.
- Full `npm test` HTTP integration server could not start in the build environment because runtime dependencies are not installed (`express` missing).
- Live Render/Neon verification was not performed.
