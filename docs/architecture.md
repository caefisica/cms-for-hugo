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
which commits the changed files to a GitHub branch through the GitHub REST API.

[The build](../scripts/build-cloudflare.ts) uses Hugo to index the configured
Git checkout and bundles the source Markdown, compressed, with the Worker. The [catalog importer](../apps/cms/src/catalog.ts) starts with the deployed
inventory. It compares revisions and reads changed Markdown from GitHub
at a fixed commit. The Durable Object records the head, paths, content hashes,
metadata and revision changes in one SQLite transaction.

The Worker never renders a page, because it cannot run Hugo. For the **Page**
view, [it reads the published page](../apps/cms/src/live-page.ts) from the site.
The build records the address that Hugo gives each page. For a page added later,
the Worker tries the addresses that Hugo is likely to use.

The browser [matches the page to its Markdown](../apps/admin/src/sitePage.ts).
It compares the letters of each Markdown block with those of the HTML elements,
so it needs no markers in the theme. Text edited since then goes through a
Markdown renderer. [The frame](../apps/admin/src/pageFrame.ts) shares the CMS's
origin so that the editor can work inside it. A Content Security Policy at the
start of the document stops every script of the site, and must stay there.

On a local server, the same view runs the full Hugo binary on a temporary copy
with the draft and its resources. This bypasses the write queue. Both discovery
and this copy disable Git metadata.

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

[The engine](../apps/engine/languages.go) reads from `hugo config` where each
language keeps its pages. [One function](../apps/cms/src/languages.ts) uses that
to find a page's language and folder. A site must keep its pages under
`content/`. Hugo leaves a language without settings out of that output, so on a
site with filename suffixes each language needs at least one, such as `label`.

## Staging

1. [Stages](../apps/cms/src/stages.ts) stores the chosen draft revisions, the
   synced commit and a random key. Later edits do not change a stage.
2. The Worker sends the stage's ID to the site's repository as a repository
   dispatch. The site's workflow runs [the action](../actions/stage/stage.ts).
3. The action reads the drafts through [the CI routes](../apps/cms/src/ci.ts),
   which accept only GitHub's identity token for that workflow run. It adds the
   drafts to the commit, runs the site's build and deploys a Worker Preview.
4. [The gate](../actions/stage/gate.ts) wraps the site's Worker in that preview.
   It checks each request for a ticket signed with the stage's key.
5. The action reports the address, or the output of the step that failed.

[The setup guide](staging.md) lists what the site needs.

## Publishing to GitHub

1. [The publication plan](../apps/cms/src/publication-plan.ts) lists only the
   files that a change writes or removes. It stops if one of them is not what
   the CMS last saw on the site.
2. [The GitHub client](../apps/cms/src/github-api.ts) creates one commit on top
   of the synced commit and advances the branch without force-pushing. A branch
   that has moved refuses it. Every other file keeps its place in the tree.
3. [Publications](../apps/cms/src/publications.ts) records the commit and its
   files. Undo commits the versions from before it, unless one has changed since.
4. The site's deploy workflow runs [the action](../actions/publish/publish.ts).
   It deploys, waits until the site serves that commit and reports through
   [the CI routes](../apps/cms/src/ci.ts). The report settles every publication
   that the deployed commit includes.

## Verification

[scripts/verify-slice.ts](../scripts/verify-slice.ts) drives the API through
its Hono entry point. It imports the fixture, creates a draft, publishes it,
builds the fixture with Hugo, checks the rendered HTML, modifies a managed
file outside the CMS, checks the conflict, and repeats an import round trip.

[scripts/verify-github.ts](../scripts/verify-github.ts) publishes a page and a
PDF to the disposable branch `verify/hugo-api-target` in this repository. It
reads them back, checks that a late commit is refused, and undoes the
publication.
