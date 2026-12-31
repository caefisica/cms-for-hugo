import { afterEach, expect, mock, setSystemTime, test } from "bun:test";
import { createCmsApi, type CmsRuntime } from "../src/api";
import { ciRoutes } from "../src/ci";
import { SiteChangedError, type CommitInput, type GitHubSite, type Signature } from "../src/github-api";
import { gitBlobSha } from "../src/export-plan";
import { createNodeCmsStore } from "../src/node-store";
import { Publications } from "../src/publications";
import { Stages } from "../src/stages";
import type { Page } from "../src/store";
import { identity, ORIGIN, serveSigningKeys, useGitHubTokens } from "./siteCi";

const EXAM = "content/exam/index.md";
const NEWS = "content/news.md";
const PDF = "content/exam/exam.pdf";

useGitHubTokens();
afterEach(() => {
	mock.restore();
	setSystemTime();
});

type Files = Record<string, string>;

/** A branch held in memory. Each commit is the whole site, by path. */
function repository(first: Files) {
	const commits: { files: Files; message: string; author?: Signature }[] = [{ files: first, message: "first" }];
	const blobs = new Map<string, string>();
	const position = (commit: string) => Number(commit.slice("commit-".length));

	function store(text: string) {
		const sha = gitBlobSha(new TextEncoder().encode(text));
		blobs.set(sha, text);
		return sha;
	}
	Object.values(first).forEach(store);

	function push(changes: Record<string, string | null>, message = "push", author?: Signature) {
		const entries = Object.entries({ ...commits.at(-1)!.files, ...changes }).filter(([, text]) => text !== null);
		commits.push({ files: Object.fromEntries(entries) as Files, message, author });
		return "commit-" + (commits.length - 1);
	}

	const site: GitHubSite = {
		target: "school/site:main",
		head: async () => "commit-" + (commits.length - 1),
		files: async (commit) =>
			new Map(Object.entries(commits[position(commit)].files).map(([path, text]) => [path, store(text)])),
		includes: async (commit, ancestor) => position(commit) >= position(ancestor),
		async commit({ parent, message, author, files, upload }: CommitInput) {
			if (parent !== (await site.head())) throw new SiteChangedError();
			const texts = files.map(({ path, content }): [string, string | null] => {
				if (!content) return [path, null];
				if ("text" in content) return [path, content.text];
				if ("sha" in content) return [path, blobs.get(content.sha)!];
				return [path, new TextDecoder().decode(upload(content.upload))];
			});
			const commit = push(Object.fromEntries(texts), message, author);
			return { commit, files: new Map(texts.map(([path, text]) => [path, text === null ? null : store(text)])) };
		},
		read: async (sha) => new Blob([blobs.get(sha)!]).stream(),
		startStage: async () => {},
		user: async (login) => (login.toLowerCase() === "ana-gh" ? { id: 42, login: "Ana-GH" } : undefined),
	};
	return { site, push, commits, files: () => commits.at(-1)!.files };
}

async function fixture() {
	serveSigningKeys();
	const repo = repository({ [EXAM]: "Old exam\n", [NEWS]: "Old news\n", [PDF]: "old pdf", "hugo.toml": "" });
	const store = createNodeCmsStore(":memory:");

	/** What the hosted CMS does when someone syncs, without the network. */
	async function importHugo() {
		const before = store.head(repo.site.target);
		const files = repo.files();
		const pages = new Map<string, string | null>(store.list().map(({ path }) => [path, null]));
		for (const [path, text] of Object.entries(files)) if (path.endsWith(".md")) pages.set(path, text);
		store.sync(repo.site.target, before, (await repo.site.head())!, pages);
		const siteFiles = Object.entries(files).filter(([path]) => path.endsWith(".pdf"));
		store.setGitFiles(new Map(siteFiles.map(([path, text]) => [path, gitBlobSha(new TextEncoder().encode(text))])));
		return [];
	}
	await importHugo();

	const runtime: CmsRuntime = { importHugo, github: () => repo.site, setAlarm: async () => {} };
	const api = createCmsApi(store, runtime);
	const stages = new Stages(store);
	const ci = ciRoutes(stages, new Publications(store, runtime), {
		origin: ORIGIN,
		repo: "school/site",
		branch: "main",
	});

	async function post(path: string, body: object = {}) {
		const response = await api.request("/admin/api/" + path, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		});
		return { status: response.status, ...(await response.json()) };
	}

	async function publications() {
		return (await (await api.request("/admin/api/publications")).json()).data.publications;
	}

	async function reportDeploy(status: string, sha: string, claims: object = {}) {
		const token = await identity({ event_name: "push", sha, run_id: "7", ...claims });
		const response = await ci.request("/admin/api/ci/deployments", {
			method: "POST",
			headers: { Authorization: "Bearer " + token },
			body: JSON.stringify({ status }),
		});
		return response.status;
	}

	const page = (path: string) => store.list().find((candidate) => candidate.path === path)!;
	const edit = (path: string, text: string, uploads: string[] = []) => store.save(page(path), text, uploads);
	const publish = ({ id, draft, live }: Page) => post(`pages/${id}/publish`, { draft, live });

	async function stage(...paths: string[]) {
		const pages = paths.map(page).map(({ id, draft }) => ({ id, draft }));
		const id: string = (await post("stages", { pages })).data.id;
		stages.report(id, { status: "ready", url: "https://stage.example.com/" });
		return id;
	}

	return { repo, store, api, runtime, stages, post, publications, reportDeploy, page, edit, publish, stage };
}

test("the note of an editor opens the commit and names the publication", async () => {
	const { repo, page, edit, publish, post, publications } = await fixture();

	edit(EXAM, "New exam\n");
	const { id, draft, live } = page(EXAM);
	const note = "  Fix question 3\nCo-authored-by: Mallory <m@example.com> ";
	await post(`pages/${id}/publish`, { draft, live, note });
	const line = "Fix question 3 Co-authored-by: Mallory <m@example.com>";
	expect(repo.commits.at(-1)!.message).toStartWith(line + "\n\n");

	edit(NEWS, "Newer news\n");
	await publish(page(NEWS));
	const [plain, noted] = await publications();
	expect(plain.note).toBeNull();
	expect(noted).toMatchObject({ note: line, authors: [] });
});

test("a suggestion reads only the changed text, and a failing model suggests nothing", async () => {
	const { store, page, edit, publish, runtime } = await fixture();
	const long = "Same words. ".repeat(60);
	edit(EXAM, long + "Room 4.\n");
	await publish(page(EXAM));
	edit(EXAM, long + "Room 9.\n");

	async function suggest(write: CmsRuntime["write"]) {
		const cms = createCmsApi(store, { ...runtime, write });
		const response = await cms.request("/admin/api/publication-note?page=" + page(EXAM).id);
		return (await response.json()).data.note;
	}

	let material = "";
	const answer = await suggest(async (_instructions, text) => {
		material = text;
		return '"Change the exam room."\n';
	});
	expect(answer).toBe("Change the exam room");
	expect(material).toContain("Room 4.");
	expect(material).toContain("Room 9.");
	expect(material.length).toBeLessThan(400);

	expect(await suggest(undefined)).toBeNull();
	await publish(page(EXAM));
	expect(await suggest(async () => "Nothing to describe")).toBeNull();
	edit(EXAM, "Room 12.\n");
	expect(await suggest(() => Promise.reject(new Error("no quota left")))).toBeNull();
});

test("an approved stage becomes one commit with its pages and uploads, and nothing else", async () => {
	const { repo, store, post, edit, stage, api } = await fixture();
	const upload = store.upload("exam.pdf", new TextEncoder().encode("new pdf"));
	edit(EXAM, "New exam\n", [upload.id]);
	edit(NEWS, "Unapproved news\n");

	const id = await stage(EXAM);
	expect((await post(`stages/${id}/publish`)).status).toBe(200);

	expect(repo.commits).toHaveLength(2);
	expect(repo.files()).toEqual({
		[EXAM]: "New exam\n",
		[NEWS]: "Old news\n",
		[PDF]: "new pdf",
		"hugo.toml": "",
	});
	const { stages } = (await (await api.request("/admin/api/stages")).json()).data;
	expect(stages[0]).toMatchObject({ id, published: true });
	expect((await post(`stages/${id}/publish`)).status).toBe(409);
	expect(repo.commits).toHaveLength(2);
});

test("an approval no longer counts once the draft or the site has changed", async () => {
	const { repo, post, edit, stage } = await fixture();
	edit(EXAM, "Approved\n");
	const first = await stage(EXAM);
	edit(EXAM, "Edited after approval\n");
	expect((await post(`stages/${first}/publish`)).status).toBe(409);

	const second = await stage(EXAM);
	repo.push({ [NEWS]: "Someone else's news\n" });
	expect((await post(`stages/${second}/publish`)).status).toBe(409);
	await post("import");
	expect((await post(`stages/${second}/publish`)).status).toBe(409);
	expect(repo.files()[EXAM]).toBe("Old exam\n");

	const third = await stage(EXAM);
	expect((await post(`stages/${third}/publish`)).status).toBe(200);
	expect(repo.files()).toMatchObject({ [EXAM]: "Edited after approval\n", [NEWS]: "Someone else's news\n" });
});

test("undo restores the pages and files of one publication and keeps the draft", async () => {
	const { repo, store, post, publications, page, edit, publish } = await fixture();
	const original = repo.files();
	const upload = store.upload("exam.pdf", new TextEncoder().encode("new pdf"));
	await publish(edit(EXAM, "New exam\n", [upload.id]));
	await publish(edit(NEWS, "New news\n"));

	const [, exam] = await publications();
	expect((await post(`publications/${exam.id}/undo`)).status).toBe(200);
	expect(repo.files()).toEqual({ ...original, [NEWS]: "New news\n" });

	const { draft, live } = page(EXAM);
	expect(store.version(page(EXAM).id, draft)!.source).toBe("New exam\n");
	expect(store.version(page(EXAM).id, live!)!.source).toBe("Old exam\n");
	expect((await post(`publications/${exam.id}/undo`)).status).toBe(409);

	await publish(page(EXAM));
	expect(repo.files()).toMatchObject({ [EXAM]: "New exam\n", [PDF]: "new pdf" });
});

test("undo is refused when a later change touched the same page", async () => {
	const { repo, post, publications, edit, publish } = await fixture();
	await publish(edit(EXAM, "Second\n"));
	await publish(edit(EXAM, "Third\n"));

	const [, second] = await publications();
	const refused = await post(`publications/${second.id}/undo`);
	expect([refused.status, refused.error.message]).toEqual([409, expect.stringContaining(EXAM)]);
	expect(repo.files()[EXAM]).toBe("Third\n");
});

test("only a page that is off the site can be deleted, and its stages and publications survive it", async () => {
	const { repo, store, api, stages, page, edit, publish, publications, post, stage } = await fixture();
	const remove = async ({ id, draft }: Page) => {
		const body = JSON.stringify({ draft });
		return (await api.request("/admin/api/pages/" + id, { method: "DELETE", body })).status;
	};
	expect(await remove(page(EXAM))).toBe(409);

	const { id, draft, live } = page(EXAM);
	await post(`pages/${id}/unpublish`, { draft, live });
	const stale = page(EXAM);
	store.save(stale, "Unfinished\n", [store.upload("exam.pdf", new Uint8Array([1])).id], true);
	const other = edit(NEWS, "New news\n");
	const staged = await stage(EXAM, NEWS);
	expect(await remove(stale)).toBe(409);
	expect(await remove(page(EXAM))).toBe(200);
	expect(store.list().map(({ path }) => path)).toEqual([NEWS]);

	expect(stages.plan(staged)!.files).toEqual([{ path: NEWS, kind: "page", id: other.draft }]);
	expect((await post(`stages/${staged}/publish`)).status).toBe(409);

	const [unpublication] = await publications();
	expect(unpublication.canUndo).toBe(false);
	expect((await post(`publications/${unpublication.id}/undo`)).status).toBe(409);
	expect(repo.files()).not.toHaveProperty([EXAM]);

	expect((await publish(page(NEWS))).status).toBe(200);
});

test("a publication is live only when the site's deploy says so", async () => {
	const { publications, reportDeploy, edit, publish } = await fixture();
	const statuses = async () => (await publications()).map(({ status }: { status: string }) => status);
	await publish(edit(EXAM, "New exam\n"));
	expect(await statuses()).toEqual(["building"]);

	expect(await reportDeploy("failed", "commit-1")).toBe(204);
	expect((await publications())[0]).toMatchObject({
		status: "failed",
		run: "https://github.com/school/site/actions/runs/7",
	});

	await publish(edit(NEWS, "New news\n"));
	expect(await statuses()).toEqual(["building", "failed"]);
	expect(await reportDeploy("live", "commit-2")).toBe(204);
	expect(await statuses()).toEqual(["live", "live"]);

	await publish(edit(NEWS, "Newer news\n"));
	setSystemTime(Date.now() + 31 * 60 * 1000);
	expect(await statuses()).toEqual(["unknown", "live", "live"]);
});

test("a pull request or a staging build cannot report a deploy", async () => {
	const { reportDeploy } = await fixture();
	for (const claims of [
		{ event_name: "pull_request" },
		{ event_name: "repository_dispatch" },
		{ repository: "stranger/site" },
		{ ref: "refs/heads/other" },
	])
		expect(await reportDeploy("live", "commit-1", claims)).toBe(401);
});

test("a publication that GitHub took but the CMS did not record returns without a conflict", async () => {
	const { repo, store, post, page, edit } = await fixture();
	edit(EXAM, "New exam\n");
	repo.push({ [EXAM]: "New exam\n" });

	await post("import");
	expect(page(EXAM).live).toBe(page(EXAM).draft);
	expect(store.conflict(page(EXAM).id)).toBeUndefined();
});

test("a scheduled page is published even if someone changed another page meanwhile", async () => {
	const { repo, api, post, page, edit } = await fixture();
	const { id, draft } = edit(EXAM, "Scheduled exam\n");
	const due = Date.now() + 60_000;
	expect((await post(`pages/${id}/schedule`, { draft, due })).status).toBe(200);
	repo.push({ [NEWS]: "Someone else's news\n" });

	setSystemTime(due + 1);
	await api.wake();
	expect(repo.files()).toMatchObject({ [EXAM]: "Scheduled exam\n", [NEWS]: "Someone else's news\n" });
	expect(page(EXAM).live).toBe(draft);
});

test("unpublishing keeps an upload that another page uses and a file that was replaced in Git", async () => {
	const { repo, store, post, page, publish } = await fixture();
	const upload = (name: string) => store.upload(name, new TextEncoder().encode(name)).id;
	const [shared, own, replaced] = ["shared.pdf", "own.pdf", "replaced.pdf"].map(upload);

	const first = store.create("content/first.md", "First\n");
	const second = store.create("content/second.md", "Second\n");
	await publish(store.save(first, "First\n", [shared, own, replaced]));
	await publish(store.save(second, "Second\n", [shared]));
	repo.push({ "content/replaced.pdf": "a newer scan" });
	await post("import");

	const { id, draft, live } = page("content/first.md");
	expect((await post(`pages/${id}/unpublish`, { draft, live })).status).toBe(200);
	const names = Object.keys(repo.files());
	expect(names).toContain("content/shared.pdf");
	expect(names).toContain("content/replaced.pdf");
	expect(names).not.toContain("content/own.pdf");
	expect(names).not.toContain("content/first.md");
});

test("the first editor of the published text is the author of the commit, and the others are co-authors", async () => {
	const { repo, store, api, page } = await fixture();
	const [ana, beto] = ["ana-id", "beto-id"];
	store.authors.add(ana, "Ana");
	store.authors.add(beto, "Beto");

	async function call(member: string, method: string, path: string, body: object) {
		const init = { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
		return (await api.request("/admin/api/" + path, init, { member })).status;
	}
	async function write(member: string, source: string, autosave: boolean) {
		const { id, draft } = page(EXAM);
		return call(member, "PUT", "pages/" + id, { source, draft, attachments: [], autosave });
	}
	function credits() {
		const { author, message } = repo.commits.at(-1)!;
		const coAuthors = [...message.matchAll(/^Co-authored-by: (.*)$/gm)].map(([, person]) => person);
		return [`${author!.name} <${author!.email}>`, ...coAuthors];
	}
	const anaCredit = "Ana Ruiz <42+Ana-GH@users.noreply.github.com>";
	const betoCredit = `Beto <${beto}@cms-for-hugo.invalid>`;

	expect(await call(ana, "PUT", "profile", { name: "Ana Ruiz", login: "nobody" })).toBe(400);
	expect(await call(ana, "PUT", "profile", { name: "Ana Ruiz", login: "@ana-gh" })).toBe(200);

	await write(ana, "Ana's draft\n", true);
	await write(beto, "Ana and Beto's draft\n", true);
	const { id, draft, live } = page(EXAM);
	expect(await call("admin", "POST", `pages/${id}/publish`, { draft, live })).toBe(200);
	expect(credits()).toEqual([anaCredit, betoCredit]);

	const { publications } = (await (await api.request("/admin/api/publications")).json()).data;
	expect(publications[0].authors).toEqual(["Ana Ruiz", "Beto"]);
	expect(await call(ana, "POST", `publications/${publications[0].id}/undo`, {})).toBe(200);
	expect(credits()).toEqual([anaCredit]);

	await call(ana, "PUT", "profile", { name: "Ana Ruiz", login: null });
	const unlinkedCredit = `Ana Ruiz <${ana}@cms-for-hugo.invalid>`;
	await write(ana, "Built on the draft that the undo kept\n", false);
	await call("admin", "POST", `pages/${id}/publish`, page(EXAM));
	expect(credits()).toEqual([unlinkedCredit, betoCredit]);

	await write(ana, "Built on the published text\n", false);
	await call("admin", "POST", `pages/${id}/publish`, page(EXAM));
	expect(credits()).toEqual([unlinkedCredit]);
});

test("a page with broken settings cannot stop the whole site from building", async () => {
	const { repo, edit, publish } = await fixture();
	const refused = await publish(edit(EXAM, "---\ntitle: [\n---\n"));
	expect([refused.status, refused.error.message]).toEqual([409, expect.stringContaining(EXAM)]);
	expect(repo.commits).toHaveLength(1);
});
