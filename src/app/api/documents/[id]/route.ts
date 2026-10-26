import { NextResponse } from "next/server";
import { getOptionalCtx } from "@/server/session";
import { readDocument } from "@/server/documents";
import { fromDatabaseError } from "@/lib/errors";

/** Authorised download. The file is only returned if Row Level Security lets this member see the document. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getOptionalCtx();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await params;
  try {
    const file = await readDocument(ctx, id);
    const ascii = file.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    return new NextResponse(new Uint8Array(file.data), {
      headers: {
        "Content-Type": file.contentType,
        "Content-Length": String(file.data.length),
        "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (err) {
    const e = fromDatabaseError(err);
    return NextResponse.json({ error: e?.message ?? "Not found" }, { status: 404 });
  }
}
