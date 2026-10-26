import Link from "next/link";
import { getInvitation } from "@/server/team";
import { getCurrentUser } from "@/server/session";
import { AcceptInviteForm, RegisterFromInviteForm } from "@/components/auth/auth-forms";
import { ROLE_LABELS } from "@/lib/permissions";
import { InfoNote } from "@/components/ui/primitives";
import { signOutAction } from "@/app/actions/auth";

export const metadata = { title: "Invitation" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await getInvitation(token);
  const user = await getCurrentUser();

  if (!invite || invite.state !== "pending") {
    const reason =
      invite?.state === "expired" ? "This invitation has expired." : invite?.state === "used" ? "This invitation has already been used." : "This invitation link isn't valid.";
    return (
      <>
        <h1 className="text-2xl font-semibold tracking-tight">Invitation unavailable</h1>
        <p className="mt-2 text-sm text-ink-2">{reason} Ask the business owner to send you a new one.</p>
        <Link href="/login" className="mt-6 inline-block text-sm font-medium text-accent hover:underline">
          Go to sign in
        </Link>
      </>
    );
  }

  return (
    <>
      <p className="text-sm font-medium text-accent">You&apos;re invited</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">Join {invite.businessName}</h1>
      <p className="mt-1 mb-7 text-sm text-ink-2">
        {invite.invitedBy ?? "The owner"} invited <strong className="text-ink">{invite.email}</strong> as {ROLE_LABELS[invite.role].toLowerCase()}.
      </p>
      {user ? (
        user.email === invite.email ? (
          <AcceptInviteForm token={token} />
        ) : (
          <div className="space-y-4">
            <InfoNote tone="warning">
              You&apos;re signed in as {user.email}. This invitation is for {invite.email}.
            </InfoNote>
            <form action={signOutAction}>
              <input type="hidden" name="next" value={`/invite/${token}`} />
              <button className="text-sm font-medium text-accent hover:underline">Sign out and continue</button>
            </form>
          </div>
        )
      ) : (
        <>
          <RegisterFromInviteForm token={token} email={invite.email} />
          <p className="mt-5 text-center text-sm text-ink-3">
            Already have an account?{" "}
            <Link href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`} className="font-medium text-accent hover:underline">
              Sign in to accept
            </Link>
          </p>
        </>
      )}
    </>
  );
}
