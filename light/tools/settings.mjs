// The project's factory/harness.json, for the light tools. The reader is config.mjs: it sits beside the tools in a project
// and under harness/plugin/scripts in the kit's own checkout.
import fs from 'node:fs';

const beside = new URL('./config.mjs', import.meta.url);
export const { loadConfig, filled, required, need, gitIn, KIT_ROOT } = await import((fs.existsSync(beside) ? beside : new URL('../../harness/plugin/scripts/config.mjs', import.meta.url)).href);
