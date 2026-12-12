---
inclusion: always
---
# How to work in this repo

- The full spec is `docs/BUILD_SPEC.md`. The frontend audit is `docs/FRONTEND_CONTRACT.md`. Read the relevant sections before each phase.
- Work one phase at a time (BUILD_SPEC §14). A phase ends only when its gate passes: typecheck, lint, migrations, tests. Commit at each gate.
- Never say something works unless you ran it and it passed. Paste the actual command and the result summary into docs/PROGRESS.md.
- No TODOs, stubs or "implement later" in code reported as done. Out of scope → 501 with a documented error code.
- Cheap, reversible ambiguity → decide and log an ADR in docs/DECISIONS.md. Expensive or irreversible → stop and ask.
- Conflicts between UI and principles → follow principles, log in docs/OPEN_QUESTIONS.md, pick the conservative option.
- Ask before: deleting files you did not create, dropping data, force-push, `git push`, changing deploy settings, editing an applied migration.
- Never read or write `.env` files with real secrets; use `.env.example`.
- Keep `legacy/` read-only. It is the visual and behavioural reference.
- Prefer small steps: change → run the narrowest test → fix → widen.
