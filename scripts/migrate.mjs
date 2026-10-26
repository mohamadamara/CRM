// Applies db/migrations/*.sql in order, once each, inside a transaction per file.
// Usage: node scripts/migrate.mjs            (uses DATABASE_URL)
//        node scripts/migrate.mjs --test     (uses TEST_DATABASE_URL)
import postgres from "postgres";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "dotenv/config";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const url = process.argv.includes("--test") ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL (or TEST_DATABASE_URL with --test) is not set. Copy .env.example to .env first.");
  process.exit(1);
}

export async function migrate(databaseUrl, { log = console.log } = {}) {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    const [{ encoding }] = await sql`select pg_encoding_to_char(encoding) as encoding from pg_database where datname = current_database()`;
    if (encoding !== "UTF8") {
      throw new Error(`The database uses ${encoding} encoding. Business OS needs a UTF8 database (for names in any language).`);
    }
    await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
    const applied = new Set((await sql`select name from schema_migrations`).map((r) => r.name));
    const dir = path.join(root, "db", "migrations");
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
      if (applied.has(file)) continue;
      const text = fs.readFileSync(path.join(dir, file), "utf8");
      await sql.begin(async (tx) => {
        await tx.unsafe(text);
        await tx`insert into schema_migrations (name) values (${file})`;
      });
      log(`applied ${file}`);
    }
    log("database is up to date");
  } finally {
    await sql.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  migrate(url).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
