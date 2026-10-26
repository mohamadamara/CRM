import "dotenv/config";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll } from "vitest";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.STORAGE_DIR = path.join(os.tmpdir(), "business-os-test-storage");

beforeAll(async () => {
  const { db } = await import("@/server/db");
  // Each test file starts from an empty database.
  await db()`truncate notifications, activity_events, documents, invoice_items, income_records, expenses, invoices,
    appointments, tasks, project_members, projects, customers, invitations, memberships, businesses, sessions, rate_limits, users
    restart identity cascade`;
});

afterAll(async () => {
  const { db } = await import("@/server/db");
  await db().end({ timeout: 5 });
  (globalThis as { __bosDb?: unknown }).__bosDb = undefined;
});
