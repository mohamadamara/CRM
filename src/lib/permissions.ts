// Central permission rules. The same rules are enforced again by PostgreSQL Row Level Security.

export type Role = "owner" | "manager" | "employee";

export type Permission =
  | "business.settings"
  | "team.view"
  | "team.manage"
  | "customers.view"
  | "customers.manage"
  | "customers.import"
  | "tasks.view"
  | "tasks.create"
  | "tasks.manage" // create/edit/assign any task
  | "appointments.view"
  | "appointments.manage"
  | "projects.view"
  | "projects.manage"
  | "finance.view"
  | "finance.manage"
  | "documents.view"
  | "documents.upload"
  | "documents.manage"
  | "reports.view"
  | "reports.team"
  | "activity.viewAll";

export type Member = { role: Role; canViewFinances: boolean };

const STAFF: Role[] = ["owner", "manager"];
const EVERYONE: Role[] = ["owner", "manager", "employee"];

const RULES: Record<Permission, (m: Member) => boolean> = {
  "business.settings": (m) => m.role === "owner",
  "team.view": (m) => EVERYONE.includes(m.role),
  "team.manage": (m) => m.role === "owner",
  "customers.view": (m) => EVERYONE.includes(m.role), // employees: only customers they work for (RLS)
  "customers.manage": (m) => STAFF.includes(m.role),
  "customers.import": (m) => STAFF.includes(m.role),
  "tasks.view": (m) => EVERYONE.includes(m.role), // employees: tasks assigned to/created by them (RLS)
  "tasks.create": (m) => EVERYONE.includes(m.role), // employees: only for themselves
  "tasks.manage": (m) => STAFF.includes(m.role),
  "appointments.view": (m) => EVERYONE.includes(m.role),
  "appointments.manage": (m) => STAFF.includes(m.role),
  "projects.view": (m) => EVERYONE.includes(m.role),
  "projects.manage": (m) => STAFF.includes(m.role),
  "finance.view": (m) => m.role === "owner" || (m.role === "manager" && m.canViewFinances),
  "finance.manage": (m) => m.role === "owner" || (m.role === "manager" && m.canViewFinances),
  "documents.view": (m) => EVERYONE.includes(m.role),
  "documents.upload": (m) => EVERYONE.includes(m.role),
  "documents.manage": (m) => STAFF.includes(m.role),
  "reports.view": (m) => STAFF.includes(m.role),
  "reports.team": (m) => STAFF.includes(m.role),
  "activity.viewAll": (m) => STAFF.includes(m.role),
};

export function can(member: Member, permission: Permission): boolean {
  return RULES[permission](member);
}

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  manager: "Manager",
  employee: "Employee",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  owner: "Full control, including money, team and settings.",
  manager: "Runs daily work: customers, tasks, schedule and jobs. Money only if you allow it.",
  employee: "Sees their own tasks and appointments and the customers they work with.",
};
