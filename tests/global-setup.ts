import "dotenv/config";
import { migrate } from "../scripts/migrate.mjs";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set (see .env.example). Integration tests need a PostgreSQL database.");
  if (url === process.env.DATABASE_URL) throw new Error("TEST_DATABASE_URL must point to a different database than DATABASE_URL");
  await migrate(url, { log: () => {} });
}
