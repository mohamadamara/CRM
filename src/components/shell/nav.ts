import type { Permission } from "@/lib/permissions";

export type NavItem = { href: string; label: string; icon: string; permission?: Permission };

// Kept short on purpose: everything is entered from one place (Add) and seen in Home and History.
// Customers, Tasks, Appointments, Jobs, Reports and the older Money pages still exist but are not in the menu.
export const NAV_ITEMS: NavItem[] = [
  { href: "/flow", label: "Home", icon: "home", permission: "finance.view" },
  { href: "/add", label: "Add", icon: "add", permission: "finance.manage" },
  { href: "/students", label: "Students", icon: "students", permission: "finance.view" },
  { href: "/workers", label: "Workers", icon: "workers", permission: "finance.view" },
  { href: "/bills", label: "Rent & bills", icon: "bills", permission: "finance.view" },
  { href: "/history", label: "History", icon: "history", permission: "finance.view" },
  { href: "/settings", label: "Settings", icon: "settings" },
];
