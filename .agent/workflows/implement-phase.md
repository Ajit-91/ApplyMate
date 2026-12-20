# Workflow: Implement One ApplyMate Phase

1. Read `AGENTS.md` and the complete target phase in `docs/phase-wise-roadmap.md`.
2. Read all relevant architecture, API, schema, privacy, security, and recovery docs.
3. Inspect the repository and current tests before editing.
4. Report:
   - target phase and exact scope;
   - existing state;
   - files likely to change;
   - dependencies and risks;
   - decisions that need user input.
5. If a material ambiguity affects security, cost, architecture, or product behavior, ask before coding.
6. Implement only the target phase. Do not implement future-phase features “for convenience.”
7. Add/update tests with synthetic data.
8. Run formatter, lint, typecheck, tests, and build.
9. Fix failures caused by the change. Report unrelated pre-existing failures separately.
10. Update docs and phase status with evidence.
11. Report changed files, commands/results, limitations, deployment/manual steps, and any deviations.
12. Stop. Ask the user to approve the next phase. Do not continue automatically.
