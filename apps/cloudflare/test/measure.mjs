import { strict as assert } from "node:assert";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright-core";
import { unstable_dev } from "wrangler";
import { catalog } from "../dist/catalog.js";

const origin = "http://localhost:8796";
const secret = crypto.randomUUID();
const inventory = JSON.parse(gunzipSync(Buffer.from(catalog.data, "base64")));
const samples = new Map();

async function time(label, operation) {
	const start = performance.now();
	const result = await operation();
	const values = samples.get(label) ?? [];
	values.push(performance.now() - start);
	samples.set(label, values);
	return result;
}

function report() {
	for (const [label, values] of samples) {
		values.sort((a, b) => a - b);
		const percentile = (p) => Math.round(values[Math.ceil(values.length * p) - 1]);
		console.log(label, values.length, "samples, p50", percentile(0.5), "ms, p95", percentile(0.95), "ms");
	}
}

async function measure(page) {
	page.setDefaultTimeout(60000);
	const device = await page.context().newCDPSession(page);
	await device.send("WebAuthn.enable");
	await device.send("WebAuthn.addVirtualAuthenticator", {
		options: {
			protocol: "ctap2",
			transport: "internal",
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true,
			automaticPresenceSimulation: true,
		},
	});
	const button = (name) => page.getByRole("button", { name, exact: true });
	async function request(path, method = "GET", data) {
		const response = await page.request.fetch(origin + "/admin/api/" + path, {
			method, data, headers: { Origin: origin },
		});
		try {
			assert(response.ok(), method + " " + path + " returned " + response.status());
			return (await response.json()).data;
		} finally {
			await response.dispose();
		}
	}

	await page.goto(origin + "/admin/");
	await page.getByLabel("Setup code").fill(secret);
	await button("Create passkey").click();
	await button("New page").waitFor();
	const articles = [];
	for (const { path, source, kind } of inventory) {
		const doc = await request("pages", "POST", { path, source });
		if (kind === "page") articles.push(doc.id);
	}
	console.log("Local workerd inventory", inventory.length, "at", catalog.commit);
	assert(articles.length);
	for (const mode of ["reload", "warm"]) {
		for (let index = 0; index < 30; index++) {
			await button("Sign out").click();
			await button("Sign in with a passkey").waitFor();
			await time(mode + " sign-in", async () => {
				if (mode === "reload") await page.reload({ waitUntil: "domcontentloaded" });
				await button("Sign in with a passkey").click();
				await button("New page").waitFor();
			});
			const path = "pages/" + articles[index % articles.length];
			const doc = await time(mode + " article API", () => request(path));
			const source = doc.source + "\n";
			await time(mode + " save API", () => request(path, "PUT", { draft: doc.draft, source, attachments: [] }));
			const preview = await time(mode + " preview API", () =>
				request(path + "/preview", "POST", { source, attachments: [] }),
			);
			assert(preview.html && (preview.themed || preview.reason));
		}
	}
	report();
}

const worker = await unstable_dev("../../cms/src/cloudflare.ts", {
	config: "local.jsonc",
	local: true,
	ip: "127.0.0.1",
	port: 8796,
	persist: false,
	logLevel: "error",
	vars: { CMS_ADMIN_ORIGIN: origin, CMS_ADMIN_PASSWORD: secret },
	experimental: { disableExperimentalWarning: true },
});
try {
	const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
	try {
		await measure(await browser.newPage());
	} finally {
		await browser.close();
	}
} finally {
	await worker.stop();
}
