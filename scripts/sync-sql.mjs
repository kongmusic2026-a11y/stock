// Regenerate lib/sql.ts from the migration file.
import { readFileSync, writeFileSync } from "node:fs";

const sql = readFileSync(new URL("../supabase/migrations/0001_init.sql", import.meta.url), "utf8");
const esc = sql.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
const out = `/**
 * Single source of truth for the setup page.
 * Mirror of supabase/migrations/0001_init.sql — regenerate with \`node scripts/sync-sql.mjs\`.
 */
export const SETUP_SQL = \`${esc}\`;
`;
writeFileSync(new URL("../lib/sql.ts", import.meta.url), out);
console.log("lib/sql.ts regenerated:", sql.length, "chars");
