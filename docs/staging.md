# Staging

Add this workflow to the default branch of the site's repository, as
`.github/workflows/stage.yml`:

```yaml
name: stage

on:
  repository_dispatch:
    types: [cms-stage]

permissions:
  contents: read
  id-token: write

jobs:
  stage:
    runs-on: ubuntu-latest
    timeout-minutes: 25
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
          fetch-depth: 0

      # Install the tools that the site's build needs here.

      - uses: caefisica/cms-for-hugo/actions/stage@master
        with:
          cms: https://cms.example.workers.dev
          stage: ${{ github.event.client_payload.stage }}
          build: bun run build
          cloudflare-api-token: ${{ secrets.CLOUDFLARE_API_TOKEN }}
```

An editor chooses pages under **Staging** and the workflow starts. It adds the
drafts to the commit that the CMS last synced, runs the build command and
deploys the result as a [Worker Preview](https://developers.cloudflare.com/workers/previews/).
Pin both actions to a commit.

## What the site needs

- A Wrangler configuration with `assets`. Set `config` if its name is not
  `wrangler.toml`. If `assets.binding` is set, it must be `ASSETS`.
- A `previews` block with the bindings that the site's Worker uses. Previews do
  not inherit the production ones.
- A build that writes to the `assets` directory and lets Hugo read
  `HUGO_BASEURL`. A `--baseURL` flag would override it.
- The default branch as the CMS's publishing branch. GitHub runs this workflow
  only from there.
- A Cloudflare API token with Workers Scripts Write.

The CMS's GitHub token starts the workflow. Contents read and write is enough.

## Keep drafts private

The repository can be public, so its logs, artifacts and caches can be too.

- Do not save an Actions cache or upload an artifact in this workflow. Restoring
  a cache is safe.
- Do not add a step after the action that prints or reads the site's files.

The action prints only the name of a step that failed. The editor reads the
output of that step in the CMS.

The CMS gives drafts only to a run of this repository that a repository dispatch
started on the publishing branch. GitHub's identity token proves it.

The staged site refuses every request without a link that the CMS signed. The
action checks this before it reports the site as ready, and deletes the site if
the check fails. It then waits until a sample of pages answers, because
Cloudflare can take minutes to serve every file of a new deploy. The next
staging run deletes copies older than 14 days.
