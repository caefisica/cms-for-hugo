# cms-for-hugo

CMS for Hugo is a content management system for Hugo sites. It keeps editorial
state in SQLite, mounts the EmDash admin application, and turns published
entries into ordinary Hugo Markdown files and page resources. Drafts stay in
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

Open <http://127.0.0.1:4317/_emdash/admin/>. The server starts with the fixture
site in `fixtures/basic-site`. Set `HUGO_SITE_DIR` to manage another Hugo site
and `CMS_FOR_HUGO_DB` to choose the SQLite database path.

## What it does

- Creates and edits collection content through the EmDash admin API.
- Keeps draft, published and revision state in SQLite.
- Uploads media and places file fields beside the Markdown as page resources.
- Writes YAML front matter, Markdown and Hugo shortcode blocks deterministically.
- Imports existing posts from `content/posts` without losing handwritten Markdown.
- Detects outside edits to managed files and refuses to overwrite them silently.
- Runs as a filesystem target or publishes the same file set to a GitHub branch.
- Deploys to Cloudflare Workers with SQLite-backed Durable Object storage.
- Serves a public marketing page at `/` on the Worker and protects `/_emdash`
  with HTTP Basic authentication.

## Documentation

- [Architecture](docs/architecture.md)
- [Importing and publishing](docs/publishing.md)
- [Cloudflare deployment](docs/cloudflare.md)
- [Contributing](.github/CONTRIBUTING.md)
