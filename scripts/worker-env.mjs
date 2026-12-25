// OpenNext copies every .env file into next-env.mjs, including development
// credentials. Use only Worker bindings and .dev.vars for runtime configuration.
import { writeFileSync } from "node:fs";

writeFileSync(".open-next/cloudflare/next-env.mjs", "export const production = {}, development = {}, test = {};\n");
