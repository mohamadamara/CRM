// Runs a local PostgreSQL server for development without Docker.
// Data lives outside the project folder (synced folders such as OneDrive can corrupt a live database).
import EmbeddedPostgres from "embedded-postgres";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import "dotenv/config";

const dataDir = process.env.LOCAL_PG_DATA_DIR || path.join(os.homedir(), ".business-os", "pgdata");
const port = Number(process.env.LOCAL_PG_PORT || 54329);
const password = process.env.LOCAL_PG_PASSWORD || "postgres";

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "postgres",
  password,
  port,
  persistent: true,
  // UTF-8 with Unicode-aware case rules, so Hebrew, Arabic and currency symbols are stored correctly.
  initdbFlags: ["--encoding=UTF8", "--locale=C", "--locale-provider=builtin", "--builtin-locale=C.UTF-8"],
  onLog: () => {},
});

const fresh = !fs.existsSync(path.join(dataDir, "PG_VERSION"));
if (fresh) {
  fs.mkdirSync(path.dirname(dataDir), { recursive: true });
  console.log(`Initialising new local database cluster in ${dataDir}`);
  await pg.initialise();
}
await pg.start();
for (const name of ["businessos", "businessos_test"]) {
  try {
    await pg.createDatabase(name);
    console.log(`Created database ${name}`);
  } catch {
    // already exists
  }
}
console.log(`Local PostgreSQL running on port ${port}. Press Ctrl+C to stop.`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
