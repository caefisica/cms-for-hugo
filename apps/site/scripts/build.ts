import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const app = fileURLToPath(new URL("..", import.meta.url));
const output = `${app}/dist`;
const font = `${app}/node_modules/@fontsource-variable/bitter/files/bitter-latin-wght-normal.woff2`;

if (!existsSync(font)) throw new Error("@fontsource-variable/bitter is missing; run bun install");

rmSync(output, { recursive: true, force: true });
mkdirSync(`${output}/assets`, { recursive: true });
copyFileSync(`${app}/src/index.html`, `${output}/index.html`);
for (const sheet of ["base.css", "hero.css", "sections.css"]) copyFileSync(`${app}/src/${sheet}`, `${output}/${sheet}`);
copyFileSync(font, `${output}/assets/bitter-latin-wght-normal.woff2`);
cpSync(`${app}/assets`, `${output}/assets`, { recursive: true });
cpSync(`${app}/public`, output, { recursive: true });
copyFileSync(`${app}/../admin/public/favicon.svg`, `${output}/favicon.svg`);

console.log(`built the public site in ${output}`);
