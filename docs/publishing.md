# Importing and publishing

Verify the filesystem and Hugo publication path:

```sh
bun run verify
```

The command prints one line when the import, publication, Hugo build,
outside-edit check and round trip pass.

Verify the Node GitHub branch target:

```sh
bun run verify:github
```

The command publishes to `verify/hugo-target` in `caefisica/cms-for-hugo` and
prints the URL of the proof file. Set `CMS_FOR_HUGO_VERIFY_REPO` and
`CMS_FOR_HUGO_VERIFY_BRANCH` to use another owned repository or branch.

Verify the REST target used on Cloudflare:

```sh
GITHUB_TOKEN="$(gh auth token)" bun run verify:github-api
```

The command publishes to `verify/hugo-api-target` in
`caefisica/cms-for-hugo`, reads back text and binary files, and checks that a
repeated publication creates no commit.

## Local target

The server writes published files to `HUGO_SITE_DIR`. When the variable is not
set, it uses `fixtures/basic-site`. The SQLite database path is
`CMS_FOR_HUGO_DB`; when the variable is not set, it uses
`.cms-for-hugo/cms.db` in this repository.

Publication happens when the content API receives
`POST /_emdash/api/content/:collection/:id/publish`. The server exports every
published row after the state change. `POST /_emdash/api/hugo/export` exports
the current published state without changing content.

## Importing posts

`POST /_emdash/api/hugo/import` scans `content/posts` below `HUGO_SITE_DIR`.
Markdown files become published posts. A leaf bundle keeps its sibling files as
page resources. The importer links the first PDF in a bundle to the `pdf` file
field. The response lists the imported entries and the files written by the
export that follows it.

## Outside edits

`.cms-for-hugo/export-manifest.json` records each managed path and its hash. An
export compares the manifest with the target before writing. If a managed file
changed or disappeared outside the CMS, the API returns status 409 with
`EXTERNAL_EDIT_CONFLICT` and does not overwrite the file. Restore the file or
reconcile it intentionally before exporting again.

## GitHub target

In the Node runtime, `POST /_emdash/api/hugo/publish/github` accepts this JSON
body:

```json
{
  "repo": "owner/repository",
  "branch": "publishing-branch"
}
```

The server clones the repository with git, starts the branch from the existing
publishing branch or the repository's default branch, writes the export inside
the clone, commits only changed files and pushes the branch. The target
repository must already exist, and the local git credentials must be able to
push to it.

The same values can come from `CMS_FOR_HUGO_GITHUB_REPO` and
`CMS_FOR_HUGO_GITHUB_BRANCH` when the request body omits them.
