import Link from "next/link";
import { requireCtx } from "@/server/session";
import { emailConfigured } from "@/server/email";
import { Badge, Card, CardHeader, InfoNote, PageHeader } from "@/components/ui/primitives";
import { BusinessSettingsForm, PasswordForm } from "./settings-forms";
import { can, ROLE_LABELS } from "@/lib/permissions";
import { formatBpAsPercent } from "@/lib/money";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const ctx = await requireCtx();
  const owner = can(ctx, "business.settings");
  return (
    <>
      <PageHeader title="Settings" description={owner ? `Settings for ${ctx.business.name} and your account.` : "Your account."} />
      <div className="space-y-6">
        {owner ? (
          <BusinessSettingsForm b={ctx.business} taxRate={formatBpAsPercent(ctx.business.taxRateBp)} />
        ) : (
          <InfoNote>
            You&apos;re a {ROLE_LABELS[ctx.role].toLowerCase()} at {ctx.business.name}. Only owners can change business settings.
          </InfoNote>
        )}

        <Card>
          <CardHeader title="Your account" description={`${ctx.userName} · ${ctx.userEmail}`} />
          <div className="p-5">
            <PasswordForm />
          </div>
        </Card>

        {owner && (
          <Card>
            <CardHeader title="Connections" description="Optional services. The app works fully without them." />
            <ul className="divide-y divide-line text-sm">
              <li className="flex items-center justify-between gap-3 px-5 py-3">
                <span>
                  <span className="font-medium">Email delivery</span>
                  <span className="block text-ink-3">Sends team invitations by email.</span>
                </span>
                {emailConfigured() ? <Badge tone="success">Connected</Badge> : <Badge>Not set up — invitation links are shared manually</Badge>}
              </li>
              <li className="flex items-center justify-between gap-3 px-5 py-3">
                <span>
                  <span className="font-medium">Online card payments</span>
                  <span className="block text-ink-3">Payments are recorded manually today. A payment provider can be connected later.</span>
                </span>
                <Badge>Not set up</Badge>
              </li>
              <li className="flex items-center justify-between gap-3 px-5 py-3">
                <span>
                  <span className="font-medium">Scheduled reminders</span>
                  <span className="block text-ink-3">Overdue and due-soon reminders run on a schedule set up by your administrator.</span>
                </span>
                {process.env.CRON_SECRET ? <Badge tone="success">Endpoint ready</Badge> : <Badge tone="warning">Not configured</Badge>}
              </li>
            </ul>
          </Card>
        )}

        <Card>
          <CardHeader title="Your data" />
          <div className="space-y-3 p-5 text-sm text-ink-2">
            <p>
              Your data belongs to you. You can export customers, tasks, income, expenses and invoices to Excel at any time from{" "}
              <Link href="/reports" className="text-accent hover:underline">
                Reports
              </Link>
              .
            </p>
            <p>
              Financial records, invoices and the activity history are never deleted by the app — they are archived or voided so your books stay complete.
              {owner && " To close this business and permanently delete its data, export what you need and contact the administrator of this installation (see the README's data deletion section)."}
            </p>
            <p>
              <Link href="/settings/new-business" className="font-medium text-accent hover:underline">
                Create another business
              </Link>{" "}
              — useful if you run more than one company. Switch between them from the menu at the top of the sidebar.
            </p>
          </div>
        </Card>
      </div>
    </>
  );
}
