import type { Tx } from "./db";
import type { Ctx } from "./types";

export type EntityType =
  | "customer"
  | "task"
  | "appointment"
  | "project"
  | "income"
  | "expense"
  | "invoice"
  | "document"
  | "member"
  | "business"
  | "student"
  | "lesson"
  | "worker"
  | "bill"
  | "owner_money";

export type ActivityInput = {
  type: string; // e.g. "task.completed"
  entityType: EntityType;
  entityId?: string | null;
  customerId?: string | null;
  summary: string;
  /** Small, non-sensitive structured details only. Never secrets, credentials or full personal data. */
  metadata?: Record<string, string | number | boolean | null>;
};

export async function logActivity(tx: Tx, ctx: Pick<Ctx, "businessId" | "userId">, e: ActivityInput) {
  await tx`
    insert into activity_events (business_id, actor_id, event_type, entity_type, entity_id, customer_id, summary, metadata)
    values (${ctx.businessId}, ${ctx.userId}, ${e.type}, ${e.entityType}, ${e.entityId ?? null}, ${e.customerId ?? null},
            ${e.summary.slice(0, 500)}, ${tx.json(e.metadata ?? {})})`;
}

export type ActivityRow = {
  id: string;
  eventType: string;
  entityType: EntityType;
  entityId: string | null;
  customerId: string | null;
  summary: string;
  actorName: string | null;
  createdAt: Date;
};

export async function listActivity(
  tx: Tx,
  opts: { customerId?: string; entityType?: EntityType; entityId?: string; limit?: number },
): Promise<ActivityRow[]> {
  const limit = Math.min(opts.limit ?? 30, 200);
  return tx<ActivityRow[]>`
    select a.id, a.event_type, a.entity_type, a.entity_id, a.customer_id, a.summary, a.created_at, u.name as actor_name
    from activity_events a
    left join people u on u.id = a.actor_id
    where true
      ${opts.customerId ? tx`and a.customer_id = ${opts.customerId}` : tx``}
      ${opts.entityType ? tx`and a.entity_type = ${opts.entityType}` : tx``}
      ${opts.entityId ? tx`and a.entity_id = ${opts.entityId}` : tx``}
    order by a.created_at desc
    limit ${limit}`;
}
