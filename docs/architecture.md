# Architecture

CMS for Hugo is a database-backed editorial application with two runtimes: a
local Node server and a Cloudflare Worker. The CMS owns editorial state. Hugo
owns rendering.

## Path from edit to Hugo output

1. [The editor](../apps/admin/src/main.tsx) loads paths from
   `/admin/api/pages` and requests the selected revision separately.
2. [The API](../apps/cms/src/api.ts) checks the draft ID before saving.
   [The store](../apps/cms/src/store.ts) keeps separate draft and live
   pointers to Markdown revisions at each path. A new autosave replaces the
   previous temporary revision in one transaction. Manual saves and published
   versions stay in history.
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

The Worker keeps GitHub credentials and passkeys outside the Hugo process. Its publish and unpublish
operations call [apps/cms/src/github-api.ts](../apps/cms/src/github-api.ts),
which writes the materialized file set to a GitHub branch through the GitHub
REST API.

[The build](../scripts/build-cloudflare.ts) uses Hugo to index the configured
Git checkout. The private Worker module contains two compressed datasets. Import
reads source Markdown. Preview reads layouts, site settings and page
metadata without loading other pages' bodies.
The [catalog importer](../apps/cms/src/catalog.ts) starts with the deployed
inventory. It compares revisions and reads changed Markdown from GitHub
at a fixed commit. The Durable Object records the head, paths, content hashes,
metadata and revision changes in one SQLite transaction.

[Worker preview](../apps/cms/src/worker-preview.ts) caches the deployment index and overlays the selected draft. The
[Go renderer](../apps/engine/markdown/main.go) builds page relationships and
term membership, expands supported shortcodes, renders Markdown with
Goldmark and executes the selected layout with Go HTML templates. Each
request has fresh WASI memory and in-memory streams. Only the requested
page is rendered. Sibling metadata reflects the last sync or publication.
Layouts and site settings come from the deployment.
The Worker inlines uploaded image resources. A sandboxed frame displays
the result. Preview bypasses the write queue.

Local preview runs the full Hugo binary on a temporary copy. It overlays
the draft and resources and reads the HTML at Hugo's resolved permalink.
Both discovery and local preview disable Git metadata in temporary copies.

## Import and reconciliation

[The Go engine](../apps/engine/hugo.go) runs `hugo list all`. It imports
Markdown pages under `content/` using the original source bytes. Generated
pages and bundle resources do not become separate editable articles.
The [local importer](../apps/cms/src/engine.ts) inserts new paths in one
transaction. The Worker advances clean drafts to the incoming revision.
For competing edits, the [store](../apps/cms/src/store.ts) preserves the
draft and records its previous live revision as the common base.
The [review dialog](../apps/admin/src/GitReview.tsx) compares these with
the incoming version. The API checks both revision IDs before resolving.

## Staging

1. [Stages](../apps/cms/src/stages.ts) stores the chosen draft revisions, the
   synced commit and a random key. Later edits do not change a stage.
2. The Worker sends the stage's ID to the site's repository as a repository
   dispatch. The site's workflow runs [the action](../actions/stage/stage.ts).
3. The action reads the drafts through [the CI routes](../apps/cms/src/stage-ci.ts),
   which accept only GitHub's identity token for that workflow run. It adds the
   drafts to the commit, runs the site's build and deploys a Worker Preview.
4. [The gate](../actions/stage/gate.ts) wraps the site's Worker in that preview.
   It checks each request for a ticket signed with the stage's key.
5. The action reports the address, or the output of the step that failed.

[The setup guide](staging.md) lists what the site needs.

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
