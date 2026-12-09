# FiberOps Web Release 2.3.2 — Aurora Login & Workspace Refinements

## Aurora login screen
- Replaced the split-panel sign-in screen with the supplied Aurora-inspired centered glass card and animated aurora background.
- Uses the real FiberOps `/api/auth/login` endpoint, Employee ID and password fields, existing session handling, progress feedback and role-based access.
- Added password show/hide control and retained the existing Administrator-assisted password reset process.
- Did not copy the sample HTML's demo password, fake account registration, simulated reset email, or demo success flow.
- Aurora ambience is CSS-based and does not add Three.js/GSAP dependencies to the production app.

## Guidelines floating cards
- Add/Edit Guideline now has a bounded card height with an independently scrollable form body.
- Header and Cancel/Save footer remain visible while the user scrolls through long forms and Special Requirements.
- Guideline detail cards also have an internal scroll region.
- Modal stacking is raised above the app header so the floating card is not clipped behind navigation.
- Light/Dark styling and narrow-screen layout are retained.

## Jobs & Tasks filters
- Removed the Saved Views dropdown and Save View button from the Jobs & Tasks List View filter bar.
- Removed the same Saved Views controls from the per-job Task filter toolbar.
- Kept Search, Status, Columns, Employee, Job Priority, Due Date and Task Category controls.
- Existing browser-saved view data is left untouched; no data deletion is performed.

## Personal Card Layout HTML prototype
- Updated the standalone layout designer for smoother drag/resize behavior.
- Pointer movement updates only the active card on animation frames instead of rebuilding the full card grid on every pointer event.
- Added smoother easing when cards settle to the grid after drag/resize, resizing and area changes.
- Retained red invalid boundaries, overlap detection, Fit to Area, Save Layout and Reset to Default.
- The prototype stores only in the local browser; it is not the production per-user Neon layout engine.

## Compatibility and deployment safety
- Web-only; no Android package.
- No database schema migration, workspace reset, destructive operation or production deployment is included.
- Existing Render service, Neon project, `DATABASE_URL` and `SETUP_KEY` must be preserved.
- Existing authentication API, account permissions, and server-backed sign-in are unchanged.

## Verification results
- `npm run check`: PASSED.
- `npm run test:unit`: 238 passed, 0 failed.
- `npm test`: 238 passed; 1 HTTP integration test could not start because Express is declared in `package.json` but is not installed in this build environment (`Cannot find module 'express'`). The integration server did not start.
- FiberOps `public/index.html` and the standalone prototype: HTML parsing passed.
- CSS parsing for both HTML files: zero parser errors.
- Standalone layout prototype inline JavaScript: `node --check` passed.
- Final ZIP integrity: PASSED.
- `npm run check` and `npm run test:unit` also passed against the extracted final archive.

## Not performed
- Authenticated browser session against a dependency-enabled running FiberOps server.
- Real-device mobile browser acceptance test.
- Render staging or live Neon production verification.
