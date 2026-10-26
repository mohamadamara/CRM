import { redirect } from "next/navigation";
import { getCurrentUser, getOptionalCtx } from "@/server/session";
import { CreateBusinessForm } from "@/components/auth/auth-forms";
import { signOutAction } from "@/app/actions/auth";

export const metadata = { title: "Create a business" };

/** Shown to signed-in users who no longer belong to any active business. */
export default async function WelcomePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (await getOptionalCtx()) redirect("/flow");
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Hi {user.name.split(" ")[0]}</h1>
      <p className="mt-1 mb-7 text-sm text-ink-2">
        You&apos;re not part of an active business right now. Create one, or ask an owner to invite {user.email}.
      </p>
      <CreateBusinessForm />
      <form action={signOutAction} className="mt-5 text-center">
        <button className="text-sm text-ink-3 hover:text-ink">Sign out</button>
      </form>
    </>
  );
}
