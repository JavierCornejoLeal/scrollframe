# Release dispatch
Recover failed npm releases on main.
## Specs
S1 “Solo versiones aprobadas por Changesets (recomendado)” — “Comparar las versiones con las del último PR de versiones integrado. Permite recuperar la 0.6.0 sin habilitar aumentos manuales.”
## Tasks
- [ ] T1 S1 Guard manual retries and verify release checks — inline, pending commit.
## Log
L1 continua por donde lo djamos
L2 Solo versiones aprobadas por Changesets (recomendado)
L3 Resume local 0fdf7af; version PR #61 merged at da337e3. Preserve CI and npm approval.
