# Cloudflare deployment

Deploy the CMS as one Cloudflare Worker:

```sh
bun run deploy:cloudflare
```

The Worker serves the public marketing page at `/` and the admin application
and API under `/admin`. A SQLite-backed Durable Object holds the editorial
state. Publishing writes the Hugo files directly to a GitHub branch through
the GitHub REST API.

## Native Hugo previews and imports

Set the repository variable `CMS_HUGO_ENGINE` to `true` for an approved
[Cloudflare Containers deployment](https://developers.cloudflare.com/containers/pricing/).
It requires Workers Paid, permission to deploy containers and a runner
with Docker. For a local deployment, set the same environment variable.
The configuration limits the service to one basic instance. It sleeps
after two minutes of inactivity. Editing, autosaves and publishing use
the Worker and Durable Object without starting a container.

The configured GitHub branch must contain the Hugo project at its root.
Commit the theme and vendor modules. The container cannot download
dependencies. Snapshots omit Git history, symlinks and `node_modules`.
Preview disables Git metadata and uses the site's templates. The sandboxed
frame blocks scripts and external assets. The engine accepts archives up
to 512 MiB after decompression and allows 45 seconds for Hugo commands.

Without the binding, the editor offers Markdown preview and hides import.

## Settings

Copy the local settings file and fill in every value:

```sh
cp apps/cloudflare/.dev.vars.example apps/cloudflare/.dev.vars
chmod 600 apps/cloudflare/.dev.vars
```

`.dev.vars` is ignored by git. It holds:

- `GITHUB_TOKEN`: a fine-grained GitHub token with Contents read and write on
  the target Hugo repository only.
- `CMS_FOR_HUGO_GITHUB_REPO`: the target repository, as `owner/repository`.
- `CMS_FOR_HUGO_GITHUB_BRANCH`: the publishing branch.
- `CMS_ADMIN_PASSWORD`: the setup code for the first passkey.

The deployment command uploads these values as Worker secrets. The Cloudflare
credentials are separate: set `CLOUDFLARE_API_TOKEN` to a token with Workers
Scripts Write on the account. `apps/cloudflare/cloudflare.config.ts` uses the
caefisica account by default. Set `CLOUDFLARE_ACCOUNT_ID` to deploy to another
account.

## Local Cloudflare runtime

Run the Worker and its local Durable Object simulation:

```sh
bun run dev:cloudflare
```

Open <http://localhost:8787/> for the public page or
<http://localhost:8787/admin/> for the admin. Enter the setup code and follow the device prompt.
Use **Add passkey** to register a backup before signing out. Once enrolled,
the code cannot sign you in or recover a lost key. Local and deployed
instances have separate credentials. Set `CMS_ADMIN_ORIGIN` to your exact
HTTPS origin when deploying outside `https://cms-for-hugo.caefisica.workers.dev`.

The local runtime reads
the same `.dev.vars` file. Publishing from it writes to the real GitHub
target.

## GitHub Actions deployment

`.github/workflows/ci.yml` checks the repository and deploys pushes to
`master`. Set these repository values before enabling the deployment:

- Secret `CLOUDFLARE_API_TOKEN`: Workers Scripts Write on the Cloudflare
  account.
- Secret `CMS_FOR_HUGO_GITHUB_TOKEN`: the fine-grained GitHub token described
  above.
- Secret `CMS_FOR_HUGO_ADMIN_PASSWORD`: the initial passkey setup code.
- Variable `CMS_FOR_HUGO_GITHUB_REPO`: the target repository.
- Variable `CMS_FOR_HUGO_GITHUB_BRANCH`: the publishing branch.
- Variable `CMS_FOR_HUGO_DEPLOY`: `true` once the other values are ready.

The workflow writes a temporary `.dev.vars` on the runner, deploys the Worker,
and never prints the token values.

## Runtime boundary

The Cloudflare runtime has no Hugo checkout and no git binary. These routes
behave differently from the local filesystem runtime:

- Saving content writes only to the Durable Object.
- Publishing and unpublishing materialize every live revision and commit the
  changed file set to the configured GitHub branch.
- A repeated publication with the same live revisions creates no commit.
- Outside edits to managed files on the branch stop publication with
  `EXTERNAL_EDIT_CONFLICT`.
- The import action is available only on the local server.

The GitHub branch is the handoff point. A separate site deployment can build
that branch with Hugo normally.
