// صالتي — نسخة العرض: يشغّل الخادم في Node فوق sql.js، ويزرع بيانات العرض، ويطبع ملخّصها.
import { build } from 'esbuild';
import { join } from 'node:path';
import { HERE, engineOptions } from './bundle.mjs';

const out = join(HERE, 'out', 'check.mjs');
await build({ ...engineOptions, entryPoints: [join(HERE, 'src', 'check-entry.js')], outfile: out, platform: 'node', format: 'esm', target: 'node20', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
const { run } = await import(`${out}?t=${Date.now()}`);
await run();
