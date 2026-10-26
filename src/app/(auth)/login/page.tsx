import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/session";
import { SignInForm } from "@/components/auth/auth-forms";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getCurrentUser()) redirect("/flow");
  const { next } = await searchParams;
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
      <p className="mt-1 mb-7 text-sm text-ink-2">Sign in to run your business.</p>
      <SignInForm next={next} />
    </>
  );
}
