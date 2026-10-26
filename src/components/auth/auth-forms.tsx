"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { ActionForm, Field, Input, Select, SubmitButton } from "@/components/ui/form";
import {
  signInAction,
  signUpAction,
  registerFromInviteAction,
  acceptInviteAction,
  createBusinessAction,
} from "@/app/actions/auth";
import { COMMON_CURRENCIES } from "@/lib/money";
import { COMMON_TIMEZONES } from "@/lib/time";

const noopSubscribe = () => () => {};

/** The browser's timezone, used as a sensible default (the server renders "UTC" first). */
function useBrowserDefaults() {
  const tz = useSyncExternalStore(noopSubscribe, () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", () => "UTC");
  return { tz };
}

function TimezoneSelect(props: { id: string; name: string; defaultValue: string }) {
  const zones = COMMON_TIMEZONES.includes(props.defaultValue) ? COMMON_TIMEZONES : [props.defaultValue, ...COMMON_TIMEZONES];
  return (
    <Select {...props}>
      {zones.map((z) => (
        <option key={z} value={z}>
          {z.replace(/_/g, " ")}
        </option>
      ))}
    </Select>
  );
}

export function SignInForm({ next }: { next?: string }) {
  return (
    <ActionForm action={signInAction} className="space-y-4">
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="Email" name="email">
        {(p) => <Input {...p} type="email" autoComplete="email" required autoFocus />}
      </Field>
      <Field label="Password" name="password">
        {(p) => <Input {...p} type="password" autoComplete="current-password" required />}
      </Field>
      <SubmitButton size="lg" className="w-full justify-center">
        Sign in
      </SubmitButton>
      <p className="text-center text-sm text-ink-3">
        New here?{" "}
        <Link href="/signup" className="font-medium text-accent hover:underline">
          Create your business account
        </Link>
      </p>
    </ActionForm>
  );
}

export function SignUpForm() {
  const { tz } = useBrowserDefaults();
  return (
    <ActionForm action={signUpAction} className="space-y-4">
      <Field label="Your name" name="name" required>
        {(p) => <Input {...p} autoComplete="name" autoFocus />}
      </Field>
      <Field label="Business name" name="businessName" required>
        {(p) => <Input {...p} autoComplete="organization" placeholder="e.g. Sparkle Cleaning" />}
      </Field>
      <Field label="Email" name="email" required>
        {(p) => <Input {...p} type="email" autoComplete="email" />}
      </Field>
      <Field label="Password" name="password" required hint="At least 10 characters, with a letter and a number.">
        {(p) => <Input {...p} type="password" autoComplete="new-password" />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Currency" name="currency">
          {(p) => (
            <Select {...p} defaultValue="USD">
              {COMMON_CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Timezone" name="timezone">
          {(p) => <TimezoneSelect key={tz} {...p} defaultValue={tz} />}
        </Field>
      </div>
      <SubmitButton size="lg" className="w-full justify-center">
        Create account
      </SubmitButton>
      <p className="text-center text-sm text-ink-3">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </ActionForm>
  );
}

export function RegisterFromInviteForm({ token, email }: { token: string; email: string }) {
  return (
    <ActionForm action={registerFromInviteAction} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <Field label="Email" name="email">
        {(p) => <Input {...p} value={email} readOnly disabled />}
      </Field>
      <Field label="Your name" name="name" required>
        {(p) => <Input {...p} autoComplete="name" autoFocus />}
      </Field>
      <Field label="Choose a password" name="password" required hint="At least 10 characters, with a letter and a number.">
        {(p) => <Input {...p} type="password" autoComplete="new-password" />}
      </Field>
      <SubmitButton size="lg" className="w-full justify-center">
        Join the team
      </SubmitButton>
    </ActionForm>
  );
}

export function AcceptInviteForm({ token }: { token: string }) {
  return (
    <ActionForm action={acceptInviteAction}>
      <input type="hidden" name="token" value={token} />
      <SubmitButton size="lg" className="w-full justify-center">
        Accept invitation
      </SubmitButton>
    </ActionForm>
  );
}

export function CreateBusinessForm() {
  const { tz } = useBrowserDefaults();
  return (
    <ActionForm action={createBusinessAction} className="space-y-4">
      <Field label="Business name" name="name" required>
        {(p) => <Input {...p} autoFocus />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Currency" name="currency">
          {(p) => (
            <Select {...p} defaultValue="USD">
              {COMMON_CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Timezone" name="timezone">
          {(p) => <TimezoneSelect key={tz} {...p} defaultValue={tz} />}
        </Field>
      </div>
      <SubmitButton size="lg" className="w-full justify-center">
        Create business
      </SubmitButton>
    </ActionForm>
  );
}
