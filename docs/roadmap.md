# From a Hugo checkout to a published site

Release when an editor can connect an existing Hugo site, edit a page with its
resources, preview it, publish it and recover the previous version. The site
must still build with the pinned Hugo binary after removing the CMS. The hosted
path uses Workers, Durable Object SQLite and Git. It needs no running server
or container.

## 1. Preview from Hugo's own output

Keep the HTML of the last site build and change only the edited block. Render
that block with Goldmark. Reuse the HTML Hugo already produced for its formulas,
links, images and shortcodes. This replaces running the site's layouts in the
Worker, so do not extend the template engine further.

Find the blocks with a second build that marks where each one starts. Keep the
markers out of the published build, because a layout can match text in
`.Content` and change its output.

Trust a block only when its unedited source reproduces Hugo's HTML exactly.
Otherwise offer the exact preview. Show a placeholder for a formula or
shortcode that is new to the page.

A prototype on `caefisica/web` reproduced 98% of 22,808 blocks. In 320 edits
compared with a real Hugo build, no predicted block was wrong. It ran outside
a Worker, on one theme. A heading edit left the table of contents stale.

Exit when the same edits pass in the browser or the Worker and the template
engine is removed.

## 2. Build the exact preview

Build the draft branch with the pinned Hugo binary in the site's own CI. Use it
for new formulas and shortcodes, layout changes and pages without body text.
Show whether the build is waiting, failed or ready, and link to the result.
Never label an instant preview as an exact site render.

### Template engine baseline

The read-only scan of `caefisica/web` at `69761ab0c98c` indexed 675
Markdown pages and 319 layouts. All 675 previews fell back to Markdown.
Until the template engine is removed, repeat the scan from the repository root
with a clean checkout of the site.

```sh
HUGO_SITE_DIR=/path/to/site bun run build:cloudflare
(cd apps/cloudflare/test && node coverage.mjs) > "$TMPDIR/hugo-coverage.json"
```

The report groups paths by the first rendering error. It contains private
site paths. Keep it outside the public assets directory.

## 3. Keep the index current

Move from deployment snapshots to commit-based updates. Apply only changed
paths, remove deleted paths and invalidate dependent lists and terms. Track
the imported commit and each draft's base revision. Handle renames, deletes,
concurrent edits and a failed sync without losing a draft. Test an external
Git edit while two tabs have the same page open. Require a three-way review
when both sides changed.

## 4. Complete the editorial workflow

Compare each task with EmDash using the same content and device. Cover
passkey setup and recovery, search, keyboard navigation, creating a bundle,
media insertion, writing, autosave, restore, review, scheduling and publishing.
Check unknown front matter, line endings, comments and shortcodes survive
round trips. Require visible save and conflict states, working browser history
and no transient blank editor. Test at 390 px and with a keyboard alone.

## 5. Prove publishing and recovery

Use a disposable branch before any public cutover. Preview the Git diff,
publish one revision and its resources atomically, run Hugo and verify the
public URL. Distinguish a pushed commit from a successful site deployment.
Exercise failed builds, a moved branch head, repeated delivery, canceled
schedules and rollback. Restore a database backup in isolation and verify
drafts, access recovery and media. Confirm unrelated files remain unchanged.

## 6. Decide on release

Use the real site inventory for load tests. Record cold and warm p50 and p95
over at least 30 runs for sign-in, article open, save and preview. Compare
with the previous release on the same network. Record Worker CPU, peak memory,
bundle size, database writes and projected monthly cost. Keep the existing
paid plan and require approval for new spending. Block release on lost edits,
permission leaks, silent preview mismatches or untested rollback.

Attach the compatibility report, browser results, cost estimate, source diff
and recovery evidence to the release. Switch the publishing target only with
the site owner's approval. After cutover, verify a real edit and monitor the
build and Worker logs. Revert to the last known good deployment and Git
revision if the checks fail.

### Local measurements

After building the Worker with the site inventory, run the browser benchmark
from the repository root with `CHROME_PATH` set to a Chromium executable.

```sh
(cd apps/cloudflare/test && node measure.mjs)
```

The benchmark starts an isolated local Worker, enrolls a virtual passkey
and creates drafts from the inventory. It measures 30 sign-ins with a page
reload and 30 without. Article, save and preview timings cover API round
trips. A page reload does not restart the Worker. Keep production cold
starts, CPU and billing separate from these local results.

### Monthly cost scenario

Assume 200,000 Worker requests averaging 100 ms of Worker CPU, 200,000
Durable Object calls, 110,000 GB-s of duration, 100 million row reads,
two million row writes and 2 GB-month of SQL storage. That fits the existing
paid plan with no incremental compute or storage charge if the account has
those allowances available. Check shared usage and logs before rollout.
See [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
and [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/).
