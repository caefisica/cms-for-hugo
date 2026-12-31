# Importing and publishing

Sign in at `http://localhost:4317/admin/` before calling the local content API.
Requests need the session cookie. Writes also require the matching Origin header.
The verification scripts use isolated app instances.

## Editorial workflow

The interface is in English or Spanish. It starts in the browser's language, and
the account menu changes it. [One file per language](../apps/admin/src/text/)
holds every word, and TypeScript reports a missing one. This page uses the
English names.

Use **Search** or Ctrl/Command + K to open a page. The address of the page list
holds its section, search, language, status and sort order, so a bookmark saves
a filter. Select up to 20 pages to publish or unpublish in one export.

**New page** asks for a kind of page, such as an exam or a blog post, and puts
the file where published pages of that kind are. It copies the values that
they all share, and sets today's date if most of them have one. Choose
**Other** to type a path.

On a site with more than one language, the page list has a language filter, and
**New page** asks for the language. The new file goes where Hugo expects that
language: in its own folder, such as `content/fr/`, or with its own suffix, such
as `page.fr.md`. Pages and their translations are one kind.

**Search and sharing** in **Page settings** shows how search results and shared
links present the page. The CMS reads the title pattern, the description and
the image from the page on the site, then applies the draft to them. It says so
when the site's image does not load.

**Page settings** shows a form for the page's front matter. Hugo has no schema
for these fields, so the CMS learns them from published pages in the same
section, at the same depth and with the same layout. Fields that most of them
use come first. Rare fields, and fields with the same value everywhere, are
under **More fields**. When similar pages have no body text, the form takes the
place of the editor. An edit rewrites only its own field.

Type **/** at the start of a line to add a heading, list, quote, table, file or
one of the site's shortcodes. Keep typing to filter the menu. Names work in both
languages.

**Insert block** lists the shortcodes that published pages use and asks for
their values in a form. Fields come from how those pages write the shortcode,
so a shortcode that no page uses yet is not listed. Selected text goes inside a
shortcode that wraps text. Put the cursor in a shortcode's opening tag to edit
its values in the same form.

The editor has three views and remembers your choice:

- **Page** shows the page as the site does. Click a text or the title to edit it
  there. Arrow keys go on to the next text, and Escape closes it. The tools move,
  duplicate and remove a text. Lists, menus and other parts of the site do not
  change until you publish.
- **Text** shows only the title and the body. Pages that the site does not show
  open here.
- **Source** shows the whole file, for nested front matter.

**Page** reads the page that visitors see. New text shows as plain Markdown in
the style of the site, and a new shortcode or formula shows its name or source,
because only Hugo can build them. A page that is not published yet appears
inside a published page of the same kind. The CMS blocks the scripts of the site
there, so parts that need them can look different. [Staging](staging.md) shows
the exact result.

**Insert media** links a file after the line with the cursor. Choose an upload or
a file that the site already has in the page's folder. It works on pages named
`index.md` or `_index.md`, because Hugo only resolves such links there.

**Media** lists the images and documents of the whole site, each with the page
that has it. Files in `static/` and `assets/` are shared by the site. The CMS
shows them but only Git changes them.

**Page settings** lists the page's files and adds new ones, up to 7.5 MB each.
They are published to the page's folder. A page such as `lesson.md` shares its
folder with other pages, so two of them cannot have different uploads with one
name. The form of a shortcode that takes a file can upload it too. An upload
replaces the site's file with the same name, after a confirmation. If you
publish it and remove it later, the site has neither file; Git keeps both.

The editor saves a draft after five seconds of inactivity. Reloading the tab offers to recover unsaved changes.
Review recovered text before saving if the stored revision has changed.

**Staging** builds a private copy of the whole site with up to 20 unpublished
pages that you choose. Lists, menus and search include them. The build takes a
few minutes. **Open** and **Copy link** appear when it is ready. Anyone with a
copied link can see that version for up to seven days. Staged versions last 14
days and keep the text they were staged with. Stage the pages again after an
edit. The site's repository needs the [staging workflow](staging.md).

**Publish** on a staged version sends exactly its text to the site, in one
commit. If a page or the site has changed since, use **Stage again** and check
the new version first.

**Publications** follows each change until visitors can see it. **Undo** puts
back the files that a publication changed, in a new commit. It is refused if one
of them has changed since. Your drafts stay as they are. The live status needs
the [publishing workflow](staging.md#show-when-a-change-is-live).

**Publish** lists the pages and asks what changed. The answer is the first line
of the commit and names the change under **Publications**. An AI model suggests
one from the changed text. You can edit it, clear it or publish before it
arrives. Without an answer, the commit lists the pages. A local folder keeps no
history, so nothing is asked there. The model runs in
[your Cloudflare account](cloudflare.md#ai-suggestions).

### Who a commit names

The author of a commit is the first person who edited the published text. The
others are co-authors. A commit without edits, such as an undo, names the person
who made it. The CMS is the committer, which GitHub shows after the author. Set
[`CMS_FOR_HUGO_COMMITTER`](cloudflare.md#settings) to use a bot account.

Under **Team**, each person sets the name that commits show and can add a
GitHub username. GitHub then links the commit to that profile. The CMS checks
that the account exists, not who owns it. A person without a username is named
without a link. No commit holds an email address that someone reads. Names stay
in Git after a person leaves the team.

### Deleting and scheduling

**Delete draft** removes a page that is not on the site, with its history. This
cannot be undone. Files uploaded to the page stay available. Unpublish a page
before you delete it. After that, its earlier publications cannot be undone.

**Schedule publication** queues the saved revision in your local time.
A new save or manual publication cancels the schedule. Local servers pick
up overdue work on restart. The Worker uses Durable Object alarms.
Check page settings for export errors. Publication exports the source.
Hugo still applies its own draft and date rules when the target builds.

## Verification

Run `bun run verify:admin` with `CHROME_PATH` pointing to a Chromium
executable to test the editor on a temporary fixture with virtual passkeys.

Verify the filesystem and Hugo publication path:

```sh
bun run verify
```

The command prints one line when the import, publication, Hugo build,
outside-edit check and round trip pass.

Verify publishing to GitHub:

```sh
GITHUB_TOKEN="$(gh auth token)" bun run verify:github
```

The command publishes a page and a PDF to `verify/hugo-api-target` in
`caefisica/cms-for-hugo`, checks that a commit on an old parent is refused, and
undoes the publication.

## Local target

The server writes published files to `HUGO_SITE_DIR`. When the variable is not
set, it uses `fixtures/basic-site`. The SQLite database path is
`CMS_FOR_HUGO_DB`; when the variable is not set, it uses
`.cms-for-hugo/cms.db` in this repository.

## Page API

Use `/admin/api` as the base path. Responses wrap results in `data`.

- `POST /import` uses Hugo to discover Markdown pages under `content/`. Existing files
  enter the CMS as live revisions. Hugo still applies front matter such as
  `draft`. Existing sibling assets stay in place.
- `GET /pages` lists paths and revision IDs, and the folder and filename suffix
  of each of the site's languages. `GET /pages/:id` returns source,
  resources and history. Add `?revision=ID` to read an older version. `siteFiles`
  names the other files in the page's folder, as of the last sync or publication.
- `GET /models` describes each kind of published page: its folders inside
  the language's folder, fields, field types and repeated values. A page's `model` names the kind it belongs to.
- `GET /shortcodes` describes each shortcode in published pages: its parameters,
  whether it wraps text, and how often it is used.
- `POST /pages` creates a draft from `path` and `source`. Include the
  `content/` prefix and full filename, such as `content/blog/item/index.md`.
- `POST /resources` takes a multipart `file` of up to 7.5 MB, or returns HTTP 413.
  Include its ID in the list of `attachments` when saving a page.
- `PUT /pages/:id` saves `source`, `attachments` and the current `draft` ID.
  Set `autosave` to `true` to replace the temporary draft on the next save.
  Manual saves and published versions stay in history. A stale draft returns HTTP 409.
- `DELETE /pages/:id` takes the current `draft` ID and deletes a page that is not
  published. A published page returns HTTP 409.
- `POST /pages/:id/publish` and `POST /pages/:id/unpublish` take the current
  `draft` and `live` IDs. Use JSON null for an unpublished page. Every publish
  request takes an optional `note` of one line, up to 100 characters.
- `GET /publication-note?page=ID` suggests a note for up to 20 drafts. Repeat
  `page` for each. `note` is null when there is no suggestion.
- `POST /stages/:id/publish` publishes the drafts of a staged version. It returns
  HTTP 409 if a draft or the site has changed since.
- `GET /publications` lists recent publications and whether visitors can see
  them. `POST /publications/:id/undo` restores the files that one changed.
- `POST /export` writes all live revisions without changing their status.

## Outside edits

In a local folder, `.cms-for-hugo/export-manifest.json` records each managed
path and its hash. An export compares the manifest with the target before writing. If a managed file
changed or disappeared outside the CMS, the API returns status 409 with
`EXTERNAL_EDIT_CONFLICT` and does not overwrite the file. Restore the file or
reconcile it intentionally before exporting again.

An upload can replace a file that the CMS did not write. The CMS keeps the Git ID
of each file under `content/` and refuses the export if the file changed since.

## GitHub target

The Worker publishes to the branch in its [settings](cloudflare.md#settings).
Each publication is one commit with only the files that it changes. If the
branch has moved since the last sync, nothing is written.
