import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { runScheduledNotifications } from "@/server/notifications";

/**
 * Scheduled job endpoint (reminders for overdue tasks, upcoming appointments).
 * Call it from a scheduler every 15–60 minutes with:  Authorization: Bearer <CRON_SECRET>
 * Safe to call repeatedly: each reminder is created at most once.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runScheduledNotifications();
  return NextResponse.json({ ok: true, ...result });
}
