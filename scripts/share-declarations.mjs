// Post-build step: make dist/index.d.ts re-export dist/index.d.cts.
//
// Usage: node scripts/share-declarations.mjs   (run by `npm run build`)
//
// tsup writes the same declarations twice. Two copies declare CubridClient,
// CubridPool and the other classes twice, and classes with private members
// from separate declarations are not assignable to each other, so a project
// mixing .cts and .mts files could not pass a client between them. An ES module
// may re-export a CommonJS declaration under every module resolution, so the
// ESM entry re-exports the CommonJS one and both formats share one declaration.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ESM_DECLARATION = 'export * from "./index.cjs";\n';

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const cjs = readFileSync(join(dist, "index.d.cts"), "utf8");
if (/^export default\b/m.test(cjs)) {
  // `export *` does not re-export a default export.
  console.error("dist/index.d.cts has a default export; dist/index.d.ts cannot re-export it.");
  process.exit(1);
}
writeFileSync(join(dist, "index.d.ts"), ESM_DECLARATION);
