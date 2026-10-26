"use client";

import { useState } from "react";
import { ActionForm, Checkbox, Field, Input, Select, SubmitButton, Textarea } from "@/components/ui/form";
import { CurrencySelect } from "@/components/forms/record-forms";
import { saveSettingsAction } from "@/app/actions/misc";
import { changePasswordAction } from "@/app/actions/auth";
import { COMMON_TIMEZONES } from "@/lib/time";
import type { BusinessSettings } from "@/server/types";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function SectionTitle({ title, description }: { title: string; description?: string }) {
  return (
    <div className="md:col-span-1">
      <h2 className="text-[15px] font-semibold">{title}</h2>
      {description && <p className="mt-1 text-sm text-ink-3">{description}</p>}
    </div>
  );
}

export function BusinessSettingsForm({ b, taxRate }: { b: BusinessSettings; taxRate: string }) {
  const [taxEnabled, setTaxEnabled] = useState(b.taxEnabled);
  const zones = COMMON_TIMEZONES.includes(b.timezone) ? COMMON_TIMEZONES : [b.timezone, ...COMMON_TIMEZONES];
  return (
    <ActionForm action={saveSettingsAction} className="divide-y divide-line rounded-xl border border-line bg-surface shadow-card">
      <div className="grid gap-6 p-5 md:grid-cols-3">
        <SectionTitle title="Business profile" description="Shown on your invoices." />
        <div className="grid gap-4 md:col-span-2 sm:grid-cols-2">
          <Field label="Business name" name="name" required className="sm:col-span-2">
            {(p) => <Input {...p} defaultValue={b.name} />}
          </Field>
          <Field label="Email" name="email" optional>
            {(p) => <Input {...p} type="email" defaultValue={b.email ?? ""} />}
          </Field>
          <Field label="Phone" name="phone" optional>
            {(p) => <Input {...p} type="tel" defaultValue={b.phone ?? ""} />}
          </Field>
          <Field label="Address" name="address" optional className="sm:col-span-2">
            {(p) => <Textarea {...p} defaultValue={b.address ?? ""} rows={2} />}
          </Field>
        </div>
      </div>

      <div className="grid gap-6 p-5 md:grid-cols-3">
        <SectionTitle title="Region and format" description="Used for dates, times and money everywhere in the app." />
        <div className="grid gap-4 md:col-span-2 sm:grid-cols-2">
          <Field label="Default currency" name="defaultCurrency" hint="Existing records keep their own currency.">
            {(p) => <CurrencySelect {...p} defaultValue={b.defaultCurrency} />}
          </Field>
          <Field label="Timezone" name="timezone">
            {(p) => (
              <Select {...p} defaultValue={b.timezone}>
                {zones.map((z) => (
                  <option key={z} value={z}>
                    {z.replace(/_/g, " ")}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Date format" name="dateFormat">
            {(p) => (
              <Select {...p} defaultValue={b.dateFormat}>
                <option value="dd/MM/yyyy">31/12/2026</option>
                <option value="MM/dd/yyyy">12/31/2026</option>
                <option value="yyyy-MM-dd">2026-12-31</option>
              </Select>
            )}
          </Field>
          <Field label="Week starts on" name="weekStartsOn">
            {(p) => (
              <Select {...p} defaultValue={String(b.weekStartsOn)}>
                {DAYS.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Layout direction" name="textDirection" hint="Right-to-left mirrors the layout for Hebrew and Arabic. Interface text is currently English.">
            {(p) => (
              <Select {...p} defaultValue={b.textDirection}>
                <option value="ltr">Left to right</option>
                <option value="rtl">Right to left (עברית / العربية)</option>
              </Select>
            )}
          </Field>
        </div>
      </div>

      <div className="grid gap-6 p-5 md:grid-cols-3">
        <SectionTitle title="Business hours" description="Appointments outside these hours ask for confirmation." />
        <div className="space-y-2 md:col-span-2">
          {DAYS.map((day, i) => {
            const h = b.operatingHours[String(i)];
            return <HoursRow key={day} day={day} index={i} open={h?.open ?? "09:00"} close={h?.close ?? "17:00"} enabled={!!h} />;
          })}
        </div>
      </div>

      <div className="grid gap-6 p-5 md:grid-cols-3">
        <SectionTitle title="Invoices and tax" description="Numbers are assigned when an invoice is issued, never reused." />
        <div className="grid gap-4 md:col-span-2 sm:grid-cols-2">
          <Field label="Number prefix" name="invoicePrefix" optional>
            {(p) => <Input {...p} defaultValue={b.invoicePrefix} placeholder="INV-" />}
          </Field>
          <Field label="Next invoice number" name="nextInvoiceNumber">
            {(p) => <Input {...p} inputMode="numeric" defaultValue={b.nextInvoiceNumber} />}
          </Field>
          <Field label="Payment terms (days)" name="defaultPaymentTermsDays" hint="Default due date for new invoices.">
            {(p) => <Input {...p} inputMode="numeric" defaultValue={b.defaultPaymentTermsDays} />}
          </Field>
          <div className="sm:col-span-2">
            <Checkbox name="taxEnabled" checked={taxEnabled} onChange={(e) => setTaxEnabled(e.target.checked)} label="Add tax to invoices" hint="For example VAT or sales tax." />
          </div>
          {taxEnabled ? (
            <>
              <Field label="Tax name" name="taxName">
                {(p) => <Input {...p} defaultValue={b.taxName} />}
              </Field>
              <Field label="Tax rate (%)" name="taxRate">
                {(p) => <Input {...p} inputMode="decimal" defaultValue={taxRate} />}
              </Field>
            </>
          ) : (
            <>
              <input type="hidden" name="taxName" value={b.taxName} />
              <input type="hidden" name="taxRate" value={taxRate} />
            </>
          )}
          <Field label="Invoice footer" name="invoiceFooter" optional className="sm:col-span-2" hint="Bank details, registration number, thank-you note…">
            {(p) => <Textarea {...p} defaultValue={b.invoiceFooter ?? ""} rows={3} />}
          </Field>
        </div>
      </div>

      <div className="flex justify-end p-4">
        <SubmitButton>Save settings</SubmitButton>
      </div>
    </ActionForm>
  );
}

function HoursRow({ day, index, open, close, enabled }: { day: string; index: number; open: string; close: string; enabled: boolean }) {
  const [on, setOn] = useState(enabled);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex w-36 items-center gap-2 text-sm">
        <input type="checkbox" name={`hours_${index}_enabled`} checked={on} onChange={(e) => setOn(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" />
        {day}
      </label>
      {on ? (
        <div className="flex items-center gap-2">
          <input type="time" name={`hours_${index}_open`} defaultValue={open} aria-label={`${day} opens`} className="h-9 rounded-lg border border-line-strong px-2 text-sm" />
          <span className="text-ink-3">–</span>
          <input type="time" name={`hours_${index}_close`} defaultValue={close} aria-label={`${day} closes`} className="h-9 rounded-lg border border-line-strong px-2 text-sm" />
        </div>
      ) : (
        <span className="text-sm text-ink-3">Closed</span>
      )}
    </div>
  );
}

export function PasswordForm() {
  return (
    <ActionForm action={changePasswordAction} resetOnSuccess className="grid gap-4 sm:max-w-md">
      <Field label="Current password" name="currentPassword">
        {(p) => <Input {...p} type="password" autoComplete="current-password" />}
      </Field>
      <Field label="New password" name="newPassword" hint="At least 10 characters, with a letter and a number.">
        {(p) => <Input {...p} type="password" autoComplete="new-password" />}
      </Field>
      <Field label="Confirm new password" name="confirmPassword">
        {(p) => <Input {...p} type="password" autoComplete="new-password" />}
      </Field>
      <div>
        <SubmitButton variant="secondary">Change password</SubmitButton>
      </div>
    </ActionForm>
  );
}
