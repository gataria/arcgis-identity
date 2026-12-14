# Where to look

- **Domain terms:** [GLOSSARY.md](GLOSSARY.md).
- **Decisions and their reasons:** [docs/adr/](docs/adr/).
- **Why a file is the way it is:** commit message bodies — `git log -p <file>`.
- **Tests:** [test/arcgis-fake/](test/arcgis-fake/) is the only faked dependency (aliased in by `vitest.config.ts`); the header of `IdentityManager.ts` lists what it models.
- **Reviewing a change:** [CODING_STANDARDS.md](CODING_STANDARDS.md).
