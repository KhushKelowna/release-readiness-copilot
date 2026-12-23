/**
 * Downloads the scorecard's metric code at a commit (REQ-EVI-005).
 *   npm run sources:sync                 re-fetch at the pinned commit
 *   npm run sources:sync -- <full-sha>   move the pin
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";

const DIR = "sources/quality-scorecard";
const schema = z.strictObject({
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  commit: z.string().regex(/^[0-9a-f]{40}$/, "must be a full commit SHA"),
  files: z.array(z.string().regex(/^src\/lib\/[\w-]+\.ts$/)).min(1),
});

const pinned = schema.parse(JSON.parse(await readFile(`${DIR}/SOURCE.json`, "utf8")));
const source = schema.parse({ ...pinned, commit: process.argv[2] ?? pinned.commit });
const texts = await Promise.all(
  source.files.map(async (file) => {
    const url = `https://raw.githubusercontent.com/${source.repo}/${source.commit}/${file}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`GET ${url} returned ${response.status}`);
    return [file, await response.text()] as const;
  }),
);
for (const [file, text] of texts) {
  await mkdir(dirname(join(DIR, file)), { recursive: true });
  await writeFile(join(DIR, file), text);
}
await writeFile(`${DIR}/SOURCE.json`, `${JSON.stringify(source, null, 2)}\n`);
console.log(`Synced ${source.files.length} files from ${source.repo}@${source.commit.slice(0, 7)}`);
