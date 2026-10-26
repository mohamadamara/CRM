// Optional outbound email. Uses Resend's HTTP API when RESEND_API_KEY and EMAIL_FROM are set.
// When email is not configured we report that honestly instead of pretending a message was sent.

export type EmailResult = { sent: true } | { sent: false; reason: "not_configured" | "failed" };

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

export async function sendEmail(msg: { to: string; subject: string; text: string }): Promise<EmailResult> {
  if (!emailConfigured()) return { sent: false, reason: "not_configured" };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [msg.to], subject: msg.subject, text: msg.text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error("[email] provider responded with", res.status);
      return { sent: false, reason: "failed" };
    }
    return { sent: true };
  } catch (err) {
    console.error("[email] send failed", (err as Error).message);
    return { sent: false, reason: "failed" };
  }
}
