import { NextResponse } from "next/server";
import { db } from "@/server/db";

export async function GET() {
  try {
    await db()`select 1`;
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: "database unavailable" }, { status: 503 });
  }
}
