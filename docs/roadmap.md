# From a Hugo checkout to a published site

Release when an editor can connect an existing Hugo site, edit a page with its
resources, preview it, publish it and recover the previous version. The site
must still build with the pinned Hugo binary after removing the CMS. The hosted
path uses Workers, Durable Object SQLite and Git. It needs no running server
or container.

Work goes in this order: editing (4), staging (1), publishing (5), a second
site, then release (6). The instant preview (2) is optional.

## 1. Stage drafts with a real Hugo build

Let an editor choose the drafts that belong together. The site's CI adds them
to the published branch, builds with the pinned Hugo binary and deploys the
result to a private preview URL. CI downloads the drafts from the CMS. Never
put them in a Git branch, a log or an artifact, since the site's repository
can be public. Show whether the build is waiting, failed or ready.

Exit when one link shows several related changes, including lists, menus and
search, and the template engine is removed. Do not extend that engine. Until
then its preview must say that it is not the final page.

## 2. Render in the browser, if staging is too slow

Do this only if editors find the wait for staging a problem. Compile a patched
Hugo to WebAssembly and run it in a web worker of the editor. Hold the site's
files in memory, read every page once, then render only the page being edited.

The patch does two things. It renders a single page on a rebuild. It also
stores the output of Tailwind, `css.Build` and `js.Build` under
`resources/_gen`, which the browser reuses because it cannot run Node. The
Worker serves Hugo and the packed site, and never runs Hugo itself.

In a prototype on `caefisica/web`, 166 published pages rendered natively matched
a full build except for the build timestamp. Three edited pages matched when
rendered in Chrome. Opening took about 6 seconds without download time, further
edits took 220 to 510 ms, and Hugo used up to 580 MB. The downloads were 21 MB
for Hugo and 20 MB for the site.

Exit when a second Hugo site opens without code changes and the edits pass in
Chrome, Firefox and Safari. Staging still covers steps outside Hugo, such as
new formulas and new Tailwind classes, and devices without enough memory.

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
