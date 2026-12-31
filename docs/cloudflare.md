# Cloudflare deployment

Deploy the CMS as one Cloudflare Worker:

```sh
bun run deploy:cloudflare
```

The Worker serves the public marketing page at `/` and the admin application
and API under `/admin`. A SQLite-backed Durable Object holds the editorial
state. Publishing writes the Hugo files directly to a GitHub branch through
the GitHub REST API.

## Import and page view

The deployment workflow checks out the configured publishing branch and
runs Hugo during the build. For a manual deployment, set `HUGO_SITE_DIR`
to a clean Git checkout of that branch. Without this directory the build
omits the import inventory. The site must have its Hugo project at the
repository root. Vendor any theme modules it needs.

**Import from Hugo** starts with the private inventory bundled with the
Worker. The build allows up to 24 MiB of inventory JSON. Later imports
read changed Markdown from GitHub. Every import also lists the other files
under `content/`, without downloading them. A comparison with 300 or more files,
divergent history or a moving head stops the import.

Open **Review Git changes** on a conflicting page to compare the common
base, your draft and the Git version. Save any unsaved typing first.
Choose **Keep draft** or **Use Git version**. A deletion keeps the old
draft unpublished. A rename imports the new path and preserves the old
path for review. Resolving a conflict leaves Git untouched.

**Page** shows drafts inside the page that the site publishes, at `CMS_FOR_HUGO_SITE_URL`.
[Set up staging](staging.md) to see them built by Hugo.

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
- `CMS_ADMIN_ORIGIN`: the exact HTTPS origin of the deployed CMS. Passkeys and
  staging links belong to it. `bun run dev:cloudflare` replaces it with
  `http://localhost:8787`.
- `CMS_FOR_HUGO_COMMITTER`: optional. The committer of the CMS's commits, as
  `Name <email>`. For a GitHub App's bot, use
  `app[bot] <ID+app[bot]@users.noreply.github.com>`, with the ID from
  `https://api.github.com/users/app[bot]`. This only names the committer: the
  token still makes the push, and GitHub shows no Verified badge.
- `CMS_FOR_HUGO_SITE_URL`: optional. Where visitors read the site. The admin
  links to it as **View site**. Hugo's `baseURL` is not used, because a test
  copy keeps the real site's.

- `CMS_FOR_HUGO_GITHUB_CLIENT_ID` and `CMS_FOR_HUGO_GITHUB_CLIENT_SECRET`,
  `CMS_FOR_HUGO_GOOGLE_CLIENT_ID` and `CMS_FOR_HUGO_GOOGLE_CLIENT_SECRET`:
  optional. See [Sign in with GitHub or Google](#sign-in-with-github-or-google).

The deployment command uploads these values as Worker secrets. The Cloudflare
credentials are separate: set `CLOUDFLARE_API_TOKEN` to a token with Workers
Scripts Write on the account, and `CLOUDFLARE_ACCOUNT_ID` to that account. Set
`CMS_FOR_HUGO_WORKER` to name the Worker; the default is `cms-for-hugo`. Give
each site its own Worker, because one Worker holds the drafts and passkeys of
one site.

To use your own domain, set `CMS_ADMIN_ORIGIN` to it in the shell that runs the
deployment, as well as in `.dev.vars`. The deployment then adds the domain to
the Worker. The domain's zone must be in the same Cloudflare account, and the
token also needs Workers Routes Write on that zone. Passkeys belong to one
address, so choose the domain before people create theirs.

## Sign in with GitHub or Google

Passkeys always work. To also offer GitHub or Google, create an OAuth client
there and set its ID and secret. Give the client this callback address:

- GitHub: `https://YOUR-CMS/admin/api/logins/github/callback`
- Google: `https://YOUR-CMS/admin/api/logins/google/callback`

The CMS offers a provider once both of its values are set. It reads only who the
person is: the ID and username from GitHub, the ID and email address from
Google. It does not keep the provider's tokens.

An account signs in only after someone connects it. People do that when they
open an invitation, use a recovery code, or choose **Connect** in **Team**. The
CMS never matches people by their email address. Connecting GitHub also links
the changes that person publishes to their GitHub profile, so **Team** no longer
asks for a username.

The first person still sets up the CMS with the setup code and a passkey.

## Local Cloudflare runtime

Run the Worker and its local Durable Object simulation:

```sh
bun run dev:cloudflare
```

Open <http://localhost:8787/> for the public page or
<http://localhost:8787/admin/> for the admin. Enter the setup code and follow the device prompt.
Use **Add passkey** to register a backup before signing out. Once enrolled,
the code cannot sign you in or recover a lost key. Local and deployed
instances have separate credentials.

The local runtime reads the same `.dev.vars` file. Publishing from it writes to the real GitHub
target.

## AI suggestions

The Worker has a Workers AI binding, `AI`, for one feature: when someone
publishes, [a model suggests what changed](../apps/cms/src/publication-note.ts).
It receives the titles and the changed lines of those pages, and nothing else.
The model runs on Cloudflare in the account that hosts the CMS.

Workers AI needs no key and has a free daily allowance. After that, a paid
account is billed for use and a free account gets no suggestions until the next
day. Publishing works without them.

## GitHub Actions deployment

`.github/workflows/ci.yml` checks the repository and deploys pushes to
`master`. Set these repository values before enabling the deployment:

- Secret `CLOUDFLARE_API_TOKEN`: Workers Scripts Write on the Cloudflare
  account.
- Secret `CMS_FOR_HUGO_GITHUB_TOKEN`: the fine-grained GitHub token described
  above.
- Secret `CMS_FOR_HUGO_ADMIN_PASSWORD`: the initial passkey setup code.
- Variable `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account.
- Variable `CMS_FOR_HUGO_ORIGIN`: the HTTPS origin of the deployed CMS. A
  domain of your own is added to the Worker.
- Variable `CMS_FOR_HUGO_GITHUB_REPO`: the target repository.
- Variable `CMS_FOR_HUGO_GITHUB_BRANCH`: the publishing branch.
- Variables `CMS_FOR_HUGO_COMMITTER` and `CMS_FOR_HUGO_SITE_URL`: optional,
  as described above.
- Variables `CMS_FOR_HUGO_GITHUB_CLIENT_ID` and `CMS_FOR_HUGO_GOOGLE_CLIENT_ID`,
  with secrets `CMS_FOR_HUGO_GITHUB_CLIENT_SECRET` and
  `CMS_FOR_HUGO_GOOGLE_CLIENT_SECRET`: optional, as described above.
- Variable `CMS_FOR_HUGO_DEPLOY`: `true` once the other values are ready.

To run the CMS for several sites, set the variable `CMS_FOR_HUGO_WORKERS` to a
JSON list of Worker names, such as `["cms-for-hugo", "cms-second-site"]`. Create
a GitHub environment with each name, and put that site's origin, repository,
branch, token and setup code in it. A value missing from an environment falls
back to the repository's.

The workflow writes a temporary `.dev.vars` on the runner, deploys the Worker,
and never prints the token values.

## Runtime boundary

The Cloudflare runtime has no Hugo checkout and no git binary. These routes
behave differently from the local filesystem runtime:

- Saving content writes only to the Durable Object.
- Publishing, unpublishing and undo each make one commit on the configured GitHub
  branch, with only the files that change.
- A newer branch head stops publication until you sync. A file that is not what
  the CMS last saw stops it too.

The GitHub branch is the handoff point. The site's own workflow builds it with
Hugo and can [tell the CMS when it is live](staging.md#show-when-a-change-is-live).
