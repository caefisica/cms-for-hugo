# cms-for-hugo

CMS for Hugo is a content management system for Hugo sites. It keeps editorial
state in SQLite. Editors work directly with Markdown and front matter.
Drafts stay in
the CMS database; Hugo receives only published content. It runs locally or as
a Cloudflare Worker.

## Install

```sh
mise install
bun install
bun run build
```

## Run the fixture

```sh
bun run dev
```

Open <http://localhost:4317/admin/>. Enter the setup code printed by the server and register a passkey. Use **Add passkey** to register a backup device.

In **Team**, generate a recovery code and store it privately. It expires
after one year. Redeeming it replaces your passkeys and connected accounts and
signs out old sessions. To redeem it, choose **Use invitation or recovery code**
on the sign-in screen. The administrator can invite editors who can publish all
pages. An invitation is a link that works once and expires after 24 hours.
A deployed CMS can also offer
[GitHub and Google sign-in](docs/cloudflare.md#sign-in-with-github-or-google).

The server starts with the fixture
site in `fixtures/basic-site`. Set `HUGO_SITE_DIR` to manage another Hugo site
and `CMS_FOR_HUGO_DB` to choose the SQLite database path.

Use a separate database for each site. Back up an existing database before
upgrading. The first launch converts stored revisions to Markdown once.
Clients must switch to the [page API](docs/publishing.md).

## What it does

- Imports Markdown from every section under `content/` with **Import from Hugo**.
- Finds pages by path and filters them by language, drafts, changes and published pages.
- Creates pages in the folder or with the filename suffix of their language.
- Has an interface in English and Spanish, with a light and a dark theme.
- Saves complete Markdown revisions and restores previous versions for review.
- Adds uploaded resources to page bundles.
- Detects outside edits to managed files and refuses to overwrite them silently.
- Runs as a filesystem target or publishes the same file set to a GitHub branch.
- Deploys to Cloudflare Workers with SQLite-backed Durable Object storage.
- Serves a public marketing page at `/` on the Worker and requires a passkey for editorial access.

## Documentation

- [Architecture](docs/architecture.md)
- [Importing and publishing](docs/publishing.md)
- [Cloudflare deployment](docs/cloudflare.md)
- [Staging](docs/staging.md)
- [Contributing](.github/CONTRIBUTING.md)
