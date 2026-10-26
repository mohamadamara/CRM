import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/session";
import { SignUpForm } from "@/components/auth/auth-forms";

export const metadata = { title: "Create account" };

export default async function SignUpPage() {
  if (await getCurrentUser()) redirect("/flow");
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Set up your business</h1>
      <p className="mt-1 mb-7 text-sm text-ink-2">Takes under a minute. You can change everything later.</p>
      <SignUpForm />
    </>
  );
}
