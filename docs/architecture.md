# Architecture

CMS for Hugo is a database-backed editorial application with two runtimes: a
local Node server and a Cloudflare Worker. The CMS owns editorial state. Hugo
owns rendering.

## Path from edit to Hugo output

1. [The editor](../apps/admin/src/main.tsx) loads paths from
   `/admin/api/pages` and requests the selected revision separately.
2. [The API](../apps/cms/src/api.ts) checks the draft ID before saving.
   [The store](../apps/cms/src/store.ts) keeps separate draft and live
   pointers to immutable Markdown revisions at each path.
   [The migration](../apps/cms/src/migration.ts) converts structured revisions
   once, using original imported Markdown where available.
3. [The export plan](../apps/cms/src/export-plan.ts) selects live revisions,
   adds uploaded resources and hashes the files for the manifest.
4. [The local exporter](../apps/cms/src/exporter.ts) checks the manifest
   before writing changes. Hugo renders the resulting tree independently.

## Cloudflare runtime

[apps/cms/src/cloudflare.ts](../apps/cms/src/cloudflare.ts) is the Worker
entry point. It serves the public marketing page from Worker Assets at `/`,
forwards
`/admin/api` requests to one Durable Object named `primary`, and serves the
built admin bundle from Worker Assets. The Durable Object verifies WebAuthn
responses and stores credentials, single-use challenges and 12-hour sessions
in SQLite. The sign-in form is public. Content requests require a session.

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
REST API. Only the local runtime registers the import route.

## Import and reconciliation

[apps/cms/src/importer.ts](../apps/cms/src/importer.ts) scans `content/`
recursively. It records new Markdown files under their original paths.
Repeated scans leave known drafts alone. The exporter reports conflicts when
a managed file changes or disappears outside the CMS.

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
