import { z } from "zod";
import { withTenant } from "./db";
import type { Ctx } from "./types";
import { can } from "@/lib/permissions";

export type SearchHit = { type: "customer" | "task" | "project" | "student"; id: string; title: string; subtitle: string | null; href: string };

/** Global search across records this member may see (RLS filters the rest). */
export async function globalSearch(ctx: Ctx, query: string): Promise<SearchHit[]> {
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return [];
  const like = "%" + q.replace(/[\\%_]/g, (m) => "\\" + m) + "%";
  const digits = q.replace(/\D/g, "");
  if (!can(ctx, "finance.view")) return [];
  // Only students are searched: the other sections are no longer in the menu.
  return withTenant(ctx, async (tx) => {
    const students = await tx<{ id: string; name: string; phone: string | null; parentName: string | null }[]>`
      select id, name, phone, parent_name from students
      where business_id = ${ctx.businessId}
        and (name ilike ${like} or parent_name ilike ${like} or phone ilike ${like}
          ${digits.length >= 3 ? tx`or regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') like ${"%" + digits + "%"}` : tx``})
      order by status, (lower(name) like lower(${q + "%"})) desc, name limit 10`;
    return students.map<SearchHit>((s) => ({
      type: "student",
      id: s.id,
      title: s.name,
      subtitle: [s.parentName, s.phone].filter(Boolean).join(" · ") || null,
      href: `/students/${s.id}`,
    }));
  });
}

export type PickerOption = { id: string; label: string; hint: string | null };

/** Options for searchable pickers (customer, project) in forms. */
export async function pickerOptions(ctx: Ctx, kind: string, query: string, selectedId?: string | null): Promise<PickerOption[]> {
  const q = query.trim().slice(0, 80);
  const like = "%" + q.replace(/[\\%_]/g, (m) => "\\" + m) + "%";
  const selected = z.uuid().safeParse(selectedId).success ? selectedId! : null;
  return withTenant(ctx, async (tx) => {
    if (kind === "customer") {
      const rows = await tx<{ id: string; name: string; company: string | null; phone: string | null }[]>`
        select id, name, company, phone from customers
        where business_id = ${ctx.businessId} and archived_at is null
          and (${q === ""} or name ilike ${like} or company ilike ${like} or email ilike ${like} or phone ilike ${like}
            ${selected ? tx`or id = ${selected}` : tx``})
        order by ${selected ? tx`(id = ${selected}) desc,` : tx``} lower(name) limit 20`;
      return rows.map((r) => ({ id: r.id, label: r.name, hint: [r.company, r.phone].filter(Boolean).join(" · ") || null }));
    }
    if (kind === "project") {
      const rows = await tx<{ id: string; name: string; customerName: string | null }[]>`
        select p.id, p.name, c.name as customer_name from projects p left join customers c on c.id = p.customer_id
        where p.business_id = ${ctx.businessId} and p.archived_at is null and p.status not in ('cancelled')
          and (${q === ""} or p.name ilike ${like} ${selected ? tx`or p.id = ${selected}` : tx``})
        order by ${selected ? tx`(p.id = ${selected}) desc,` : tx``} p.updated_at desc limit 20`;
      return rows.map((r) => ({ id: r.id, label: r.name, hint: r.customerName }));
    }
    return [];
  });
}
