# Release dispatch
Recover failed npm releases on main.
## Specs
S1 “Solo versiones aprobadas por Changesets (recomendado)” — “Comparar las versiones con las del último PR de versiones integrado. Permite recuperar la 0.6.0 sin habilitar aumentos manuales.”
## Tasks
- [x] T1 S1 Guard manual retries and verify release checks — inline, 2c12d00.
## Log
L1 continua por donde lo djamos
L2 Solo versiones aprobadas por Changesets (recomendado)
L3 Resume local 0fdf7af; version PR #61 merged at da337e3. Preserve CI and npm approval.
L4 RED missing module; GREEN 2 tests, independent 5 assertions, live read-only GitHub/npm dry run merged=true. Review review-701acbaceecc0971 approved. PR #65 merged (222db4b); Release 52052250624 passed both required macOS jobs and npm serves 0.6.0 for the four packages.
