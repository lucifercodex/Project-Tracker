# FiberOps 2.4.6 — Independent Personal Tasks

- Added Personal Tasks to My To-Do, independent of project Jobs & Tasks.
- Fields: Task, Task Details, Task For (free text), Deadline, Status dropdown (Open, In Progress, Complete; default Open).
- Personal tasks are creator-owned, persist in the existing workspace database, and are returned only to their creator.
- Removed the Add Custom Task button from Jobs & Tasks; project task templates and existing job tasks remain unchanged.
- No database reset or migration is required. Existing Neon JSONB workspace records are normalized with an empty personalTasks collection.
