import { afterEach, beforeAll, expect, mock, setSystemTime, spyOn, test } from "bun:test";
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from "jose";
import { gate } from "../../../actions/stage/gate";
import { createCmsApi, type CmsRuntime } from "../src/api";
import { createNodeCmsStore } from "../src/node-store";
import { stageCiRoutes } from "../src/stage-ci";
import { Stages } from "../src/stages";
import type { Page } from "../src/store";

const ORIGIN = "https://cms.example.com";
const SITE_CLAIMS = { repository: "school/site", event_name: "repository_dispatch", ref: "refs/heads/main" };
const DAY = 24 * 60 * 60 * 1000;

let privateKey: CryptoKey;
let publicKey: JWK;

beforeAll(async () => {
	const pair = await generateKeyPair("RS256");
	privateKey = pair.privateKey;
	publicKey = { ...(await exportJWK(pair.publicKey)), kid: "github", alg: "RS256" };
});

afterEach(() => {
	mock.restore();
	setSystemTime();
});

function identity(claims: object = {}, audience = ORIGIN, issuer = "https://token.actions.githubusercontent.com") {
	return new SignJWT({ ...SITE_CLAIMS, ...claims })
		.setProtectedHeader({ alg: "RS256", kid: "github" })
		.setIssuer(issuer)
		.setAudience(audience)
		.setIssuedAt()
		.setExpirationTime("5m")
		.sign(privateKey);
}

function fixture() {
	spyOn(globalThis, "fetch").mockImplementation((async () => Response.json({ keys: [publicKey] })) as never);

	const store = createNodeCmsStore(":memory:");
	const site = { commit: "commit-1" };
	store.sync("school/site:main", undefined, site.commit, new Map([["content/exam/index.md", "Old exam\n"]]));

	const build = mock(async (_stage: string) => {});
	const runtime = { staging: { currentCommit: async () => site.commit, build } } as unknown as CmsRuntime;
	const api = createCmsApi(store, runtime);
	const ci = stageCiRoutes(new Stages(store), { origin: ORIGIN, repo: "school/site", branch: "main" });

	function post(path: string, body: object = {}) {
		return api.request("/admin/api/" + path, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		});
	}

	async function stage(...pages: Page[]) {
		const response = await post("stages", { pages: pages.map(({ id, draft }) => ({ id, draft })) });
		return { status: response.status, ...(await response.json()) };
	}

	async function askAsCi(path: string, body?: object, token?: string) {
		return ci.request("/admin/api/ci/stages/" + path, {
			method: body ? "POST" : "GET",
			headers: { Authorization: "Bearer " + (token ?? (await identity())) },
			body: body && JSON.stringify(body),
		});
	}

	const exam = () => store.list().find((page) => page.path === "content/exam/index.md")!;
	const stages = async () => (await (await api.request("/admin/api/stages")).json()).data.stages;
	return { api, store, site, build, post, stage, askAsCi, exam, stages };
}

test("CI reads the text that was staged, even after the editor goes on writing", async () => {
	const { store, stage, askAsCi, exam, stages } = fixture();
	const upload = store.upload("exam.pdf", new TextEncoder().encode("pdf"));
	store.save(exam(), "Staged text\n", [upload.id], true);

	const { data } = await stage(exam());
	store.save(exam(), "Later text\n", [], true);

	const plan = await (await askAsCi(data.id)).json();
	expect(plan.base).toBe("commit-1");
	expect(plan.files.map(({ path }: { path: string }) => path)).toEqual([
		"content/exam/index.md",
		"content/exam/exam.pdf",
	]);
	const contents = plan.files.map(async ({ id }: { id: string }) => (await askAsCi(data.id + "/files/" + id)).text());
	expect(await Promise.all(contents)).toEqual(["Staged text\n", "pdf"]);
	expect((await stages())[0].outdated).toBe(true);
});

test("a file outside the stage cannot be read through it", async () => {
	const { store, stage, askAsCi, exam } = fixture();
	const secret = store.create("content/secret.md", "Secret\n");
	store.save(exam(), "New exam\n", []);
	const { data } = await stage(exam());

	expect((await askAsCi(data.id + "/files/" + secret.draft)).status).toBe(404);
});

test("only the site's own staging workflow may read drafts", async () => {
	const { store, stage, askAsCi, exam } = fixture();
	store.save(exam(), "New exam\n", []);
	const { data } = await stage(exam());

	const refused = {
		"another repository": await identity({ repository: "stranger/site" }),
		"a pull request": await identity({ event_name: "pull_request" }),
		"another branch": await identity({ ref: "refs/heads/other" }),
		"another audience": await identity({}, "https://other.example.com"),
		"another issuer": await identity({}, ORIGIN, "https://issuer.example.com"),
		"an unsigned token": "a.b.c",
	};
	for (const [name, token] of Object.entries(refused)) {
		expect([name, (await askAsCi(data.id, undefined, token)).status]).toEqual([name, 401]);
	}
	expect((await askAsCi(data.id)).status).toBe(200);
});

test("staging is refused when the site or the draft is not what the editor saw", async () => {
	const { store, site, build, stage, exam } = fixture();
	expect((await stage(exam())).status).toBe(400);

	const before = exam();
	store.save(before, "New exam\n", []);
	expect((await stage(before)).status).toBe(409);

	site.commit = "commit-2";
	expect((await stage(exam())).status).toBe(409);
	expect(build).not.toHaveBeenCalled();
});

test("a build that cannot start, or never reports, ends as failed", async () => {
	const { store, build, stage, exam, stages } = fixture();
	store.save(exam(), "New exam\n", []);

	build.mockRejectedValueOnce(new Error("GitHub is down"));
	expect((await stage(exam())).data).toMatchObject({ status: "failed", error: "GitHub is down" });

	expect((await stage(exam())).data.status).toBe("queued");
	setSystemTime(Date.now() + 31 * 60 * 1000);
	expect((await stages())[0].status).toBe("failed");
});

test("the gate opens only with a link from the CMS, until the link expires", async () => {
	const { api, store, post, stage, askAsCi, exam } = fixture();
	store.save(exam(), "New exam\n", []);
	const { data } = await stage(exam());
	expect((await post("stages/" + data.id + "/link")).status).toBe(404);

	const url = "https://stage.example.com/";
	const { key } = await (await askAsCi(data.id)).json();
	expect((await askAsCi(data.id, { status: "ready", url })).status).toBe(204);
	const link = (await (await post("stages/" + data.id + "/link")).json()).data.url as string;

	const site = { fetch: () => new Response("from the site's Worker") };
	const assets = { fetch: async () => new Response("a page", { headers: { "Cache-Control": "public" } }) };
	const visit = (address: string, cookie = "", env: object = { STAGE_KEY: key }) =>
		gate(site, ["/api/*"]).fetch(new Request(address, { headers: { Cookie: cookie } }), { ASSETS: assets, ...env }, {});

	expect((await visit(url)).status).toBe(401);
	expect((await visit(link.replace(/.$/, (last) => (last === "0" ? "1" : "0")))).status).toBe(401);
	expect((await visit(link, "", {})).status).toBe(401);

	const opened = await api.request("/admin/api/stages/" + data.id + "/open");
	expect((await visit(opened.headers.get("Location")!)).status).toBe(302);

	const entry = await visit(link);
	expect([entry.status, entry.headers.get("Location")]).toEqual([302, "/"]);
	const cookie = entry.headers.get("Set-Cookie")!.split(";")[0];

	const page = await visit(url, cookie);
	expect([await page.text(), page.headers.get("Cache-Control")]).toEqual(["a page", "private, no-cache"]);
	expect(await (await visit(url + "api/visits", cookie)).text()).toBe("from the site's Worker");

	setSystemTime(Date.now() + 8 * DAY);
	expect((await visit(url, cookie)).status).toBe(401);
	expect((await visit(link)).status).toBe(401);
});
