import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const siteDist = `${root}/apps/site/dist`;
const adminDist = `${root}/apps/admin/dist`;
const output = `${root}/apps/cloudflare/dist/assets`;

if (!existsSync(adminDist)) throw new Error("apps/admin/dist is missing; run bun run build first");

rmSync(output, { recursive: true, force: true });
mkdirSync(`${output}/_emdash/admin`, { recursive: true });
if (existsSync(siteDist)) cpSync(siteDist, output, { recursive: true });
cpSync(adminDist, `${output}/_emdash/admin`, { recursive: true });

console.log(`built Cloudflare assets in ${output}`);
