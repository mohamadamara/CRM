import { requireCtx } from "@/server/session";
import { listMyBusinesses } from "@/server/business";
import { listAssignableMembers } from "@/server/team";
import { listNotifications } from "@/server/notifications";
import { AppProvider, type AppInfo } from "@/components/app-context";
import { Shell } from "@/components/shell/shell";
import { can, type Permission } from "@/lib/permissions";
import { todayIn } from "@/lib/time";

const ALL_PERMISSIONS: Permission[] = [
  "business.settings",
  "team.view",
  "team.manage",
  "customers.view",
  "customers.manage",
  "customers.import",
  "tasks.view",
  "tasks.create",
  "tasks.manage",
  "appointments.view",
  "appointments.manage",
  "projects.view",
  "projects.manage",
  "finance.view",
  "finance.manage",
  "documents.view",
  "documents.upload",
  "documents.manage",
  "reports.view",
  "reports.team",
  "activity.viewAll",
];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCtx();
  const [businesses, members, notifications] = await Promise.all([
    listMyBusinesses(ctx.userId),
    listAssignableMembers(ctx),
    listNotifications(ctx, 1),
  ]);
  const b = ctx.business;
  const info: AppInfo = {
    userId: ctx.userId,
    userName: ctx.userName,
    userEmail: ctx.userEmail,
    role: ctx.role,
    permissions: ALL_PERMISSIONS.filter((p) => can(ctx, p)),
    business: {
      id: b.id,
      name: b.name,
      currency: b.defaultCurrency,
      timezone: b.timezone,
      dateFormat: b.dateFormat,
      dir: b.textDirection,
      taxEnabled: b.taxEnabled,
      taxName: b.taxName,
      taxRateBp: b.taxRateBp,
      weekStartsOn: b.weekStartsOn,
      paymentTermsDays: b.defaultPaymentTermsDays,
    },
    members,
    businesses,
    today: todayIn(b.timezone),
  };
  return (
    <AppProvider value={info}>
      <Shell unread={notifications.unread}>{children}</Shell>
    </AppProvider>
  );
}
