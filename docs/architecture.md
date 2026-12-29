# Architecture

CMS for Hugo is a local server with three parts: the admin application, the CMS
API and the Hugo materializer. The CMS owns editorial state. Hugo owns rendering.

## Path from edit to Hugo output

1. The browser opens the admin bundle from [apps/admin](../apps/admin). The bundle
   uses the published `@emdash-cms/admin` package and calls `/_emdash/api`.
2. [apps/cms/src/app.ts](../apps/cms/src/app.ts) receives the API request. It
   exposes the EmDash manifest, schema, content, publication and media routes
   used by the admin application.
3. [apps/cms/src/store.ts](../apps/cms/src/store.ts) stores collections, fields,
   content, revisions and media in SQLite. A content row points at separate
   draft and live revisions.
4. Publishing promotes the draft revision to the live revision. Unpublishing
   clears the live revision. Draft rows never enter the file output.
5. [apps/cms/src/exporter.ts](../apps/cms/src/exporter.ts) reads every live
   revision and calls [packages/hugo/src/materialize.ts](../packages/hugo/src/materialize.ts).
6. The materializer writes YAML front matter, Markdown, typed shortcode blocks,
   page resources and `.cms-for-hugo/export-manifest.json`. The manifest records
   the hash of every managed file.
7. Hugo reads the resulting `content` tree normally. The fixture in
   [fixtures/basic-site](../fixtures/basic-site) proves the output with the real
   `hugo` executable.

The rich-text value stored in content data is Portable Text.
[packages/hugo/src/markdown.ts](../packages/hugo/src/markdown.ts) turns ordinary
blocks into Markdown. It writes unknown blocks that represent Hugo shortcodes
back in shortcode form.

## Import and reconciliation

[apps/cms/src/importer.ts](../apps/cms/src/importer.ts) scans
`content/posts` in a Hugo site. It parses front matter and body Markdown with
[packages/hugo/src/import.ts](../packages/hugo/src/import.ts), stores the result
as published content, copies leaf-bundle resources into media, and links the
first PDF resource to the `pdf` field.

Before an export writes managed files,
[packages/hugo/src/reconcile.ts](../packages/hugo/src/reconcile.ts) compares the
files on disk with the export manifest. A modified or missing managed file stops
the export with `EXTERNAL_EDIT_CONFLICT`. The operator can inspect and restore
the file before exporting again.

## GitHub target

[apps/cms/src/github.ts](../apps/cms/src/github.ts) clones the target
repository, checks out the publishing branch, runs the same exporter inside the
clone, commits the changed files and pushes the branch. Files outside the export
manifest remain untouched because the branch keeps the rest of the repository.

## Verification

[scripts/verify-slice.ts](../scripts/verify-slice.ts) drives the API through its
Hono entry point. It imports the fixture, creates a draft, publishes it, builds
the fixture with Hugo, checks the rendered HTML, modifies a managed file outside
the CMS, checks the conflict, and repeats an import round trip.

[scripts/verify-github.ts](../scripts/verify-github.ts) publishes proof content
to the disposable branch `verify/hugo-target` in this repository and reads the
file back through the GitHub API.
