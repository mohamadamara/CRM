"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Permission, Role } from "@/lib/permissions";
import type { DateFormat } from "@/lib/time";
import { formatDate } from "@/lib/time";
import { formatMoney } from "@/lib/money";

export type AppInfo = {
  userId: string;
  userName: string;
  userEmail: string;
  role: Role;
  permissions: Permission[];
  business: {
    id: string;
    name: string;
    currency: string;
    timezone: string;
    dateFormat: DateFormat;
    dir: "ltr" | "rtl";
    taxEnabled: boolean;
    taxName: string;
    taxRateBp: number;
    weekStartsOn: number;
    paymentTermsDays: number;
  };
  members: { userId: string; name: string; role: Role }[];
  businesses: { id: string; name: string; role: Role }[];
  today: string;
};

const AppContext = createContext<AppInfo | null>(null);

export function AppProvider({ value, children }: { value: AppInfo; children: ReactNode }) {
  return <AppContext value={value}>{children}</AppContext>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return {
    ...ctx,
    can: (p: Permission) => ctx.permissions.includes(p),
    fmtDate: (d: string | null | undefined) => formatDate(d, ctx.business.dateFormat),
    fmtMoney: (minor: number, currency = ctx.business.currency) => formatMoney(minor, currency),
  };
}
