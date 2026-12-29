# Architecture

CMS for Hugo is a database-backed editorial application with two runtimes: a
local Node server and a Cloudflare Worker. The CMS owns editorial state. Hugo
owns rendering.

## Path from edit to Hugo output

1. The browser opens the admin bundle from [apps/admin](../apps/admin). The
   bundle uses the published `@emdash-cms/admin` package and calls
   `/_emdash/api`.
2. [apps/cms/src/api.ts](../apps/cms/src/api.ts) implements the EmDash
   manifest, schema, content, publication and media routes used by the admin
   application. [apps/cms/src/app.ts](../apps/cms/src/app.ts) serves those
   routes in the Node runtime.
3. [apps/cms/src/store.ts](../apps/cms/src/store.ts) stores collections,
   fields, content, revisions and media through the small SQL interface in
   `SqlDatabase`. A content row points at separate draft and live revisions.
4. Publishing promotes the draft revision to the live revision. Unpublishing
   clears the live revision. Draft rows never enter the file output.
5. [apps/cms/src/export-plan.ts](../apps/cms/src/export-plan.ts) reads every
   live revision and calls
   [packages/hugo/src/materialize.ts](../packages/hugo/src/materialize.ts).
   This step is runtime-neutral.
6. The materializer writes YAML front matter, Markdown, typed shortcode
   blocks, page resources and `.cms-for-hugo/export-manifest.json`. The
   manifest records the hash of every managed file.
7. In the Node runtime, [apps/cms/src/exporter.ts](../apps/cms/src/exporter.ts)
   writes the file set into a Hugo site. Hugo reads the resulting `content`
   tree normally. The fixture in [fixtures/basic-site](../fixtures/basic-site)
   proves the output with the real `hugo` executable.

The rich-text value stored in content data is Portable Text.
[packages/hugo/src/markdown.ts](../packages/hugo/src/markdown.ts) turns
ordinary blocks into Markdown. It writes unknown blocks that represent Hugo
shortcodes back in shortcode form.

## Cloudflare runtime

[apps/cms/src/cloudflare.ts](../apps/cms/src/cloudflare.ts) is the Worker
entry point. It serves the public marketing page from Worker Assets at `/`,
protects every `/_emdash` route with HTTP Basic authentication, forwards
`/_emdash/api` requests to one Durable Object named `primary`, and serves the
built admin bundle from Worker Assets.

`CmsStoreDurableObject` adapts the Durable Object SQLite storage API to the
same `SqlDatabase` interface used by `CmsStore`. The editorial state therefore
uses the same schema and queries in both runtimes.
[apps/site](../apps/site) holds the static marketing page and its rendered
images. [apps/cloudflare](../apps/cloudflare) holds the Cloudflare project
configuration. [scripts/build-cloudflare.ts](../scripts/build-cloudflare.ts)
copies the site and admin build output into the assets directory.

The Worker has no Hugo checkout and no git binary. Its publish and unpublish
operations call [apps/cms/src/github-api.ts](../apps/cms/src/github-api.ts),
which writes the materialized file set to a GitHub branch through the GitHub
REST API. The import route returns 501 in this runtime.

## Import and reconciliation

[apps/cms/src/importer.ts](../apps/cms/src/importer.ts) scans `content/posts`
in a Hugo site. It parses front matter and body Markdown with
[packages/hugo/src/import.ts](../packages/hugo/src/import.ts), stores the
result as published content, copies leaf-bundle resources into media, and
links the first PDF resource to the `pdf` field.

Before an export writes managed files,
[packages/hugo/src/reconcile.ts](../packages/hugo/src/reconcile.ts) compares
the files in the target with the export manifest. A modified or missing
managed file stops the export with `EXTERNAL_EDIT_CONFLICT`. The operator can
inspect and restore the file before exporting again.

## GitHub targets

The Node runtime uses [apps/cms/src/github.ts](../apps/cms/src/github.ts). It
clones the target repository, checks out the publishing branch, runs the same
exporter inside the clone, commits the changed files and pushes the branch.

The Cloudflare runtime uses
[apps/cms/src/github-api.ts](../apps/cms/src/github-api.ts). It creates GitHub
blobs for changed files, builds one tree on top of the publishing branch,
creates one commit and advances the branch without force-pushing. Files
outside the export manifest remain untouched because the new tree starts from
the branch's existing tree.

## Verification

[scripts/verify-slice.ts](../scripts/verify-slice.ts) drives the API through
its Hono entry point. It imports the fixture, creates a draft, publishes it,
builds the fixture with Hugo, checks the rendered HTML, modifies a managed
file outside the CMS, checks the conflict, and repeats an import round trip.

[scripts/verify-github.ts](../scripts/verify-github.ts) publishes proof content
through the Node git target to the disposable branch `verify/hugo-target` in
this repository and reads the file back through the GitHub API.

[scripts/verify-github-api.ts](../scripts/verify-github-api.ts) publishes proof
content through the REST target to the disposable branch
`verify/hugo-api-target` in this repository, reads back Markdown and binary
page resources, and checks that a repeated publication creates no commit.
