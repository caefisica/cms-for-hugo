import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hugoEngine } from "./engine.js";

const cwd = fileURLToPath(new URL("../../engine/", import.meta.url));

export function localEngine(site: string) {
	return hugoEngine(
		(operation, body) =>
			new Promise((accept, reject) => {
				const child = execFile(
					"go",
					["run", ".", resolve(site), operation],
					{ cwd, maxBuffer: 64 * 1024 * 1024, timeout: 90000 },
					(error, stdout, stderr) => {
						if (error) return reject(new Error(stderr || error.message));
						try {
							accept(JSON.parse(stdout));
						} catch (cause) {
							reject(cause);
						}
					},
				);
				child.stdin?.on("error", reject).end(body);
			}),
	);
}
