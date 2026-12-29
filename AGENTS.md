# Agent rules

- Use Bun. Do not use npm.
- Finish a change with `bun run check`.
- Do not edit `fixtures/basic-site/public`, `node_modules` or generated `dist`
  directories.
- Do not commit SQLite databases or `.env` files.
- Read `docs/architecture.md` before changing the exporter, importer or API
  shape.
- Run `bun run verify:github` only when the GitHub publishing target changed;
  it pushes to a real branch.
