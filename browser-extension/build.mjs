import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const output = path.join(root, "dist");

await rm(output, { recursive: true, force: true });
for (const browser of ["chrome", "firefox"]) {
    const target = path.join(output, browser);
    await mkdir(target, { recursive: true });
    await cp(path.join(root, "background.js"), path.join(target, "background.js"));
    await cp(path.join(root, "content.js"), path.join(target, "content.js"));
    await cp(
        path.join(root, `manifest.${browser}.json`),
        path.join(target, "manifest.json"),
    );
}
console.log(`Built Chrome and Firefox extensions in ${output}`);
