import { fileURLToPath } from "node:url";
import { startCmsServer } from "./app.js";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const databasePath = process.env.CMS_FOR_HUGO_DB ?? `${root}/.cms-for-hugo/cms.db`;
const hugoSiteDir = process.env.HUGO_SITE_DIR ?? `${root}/fixtures/basic-site`;
const port = Number(process.env.PORT ?? 4317);

startCmsServer({ databasePath, hugoSiteDir, port });
