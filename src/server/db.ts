import "server-only";
import postgres from "postgres";
import type { Role } from "@/lib/permissions";

export type Tx = postgres.TransactionSql<Record<string, unknown>>;
export type Db = postgres.Sql<Record<string, unknown>>;

function createClient(url: string): Db {
  return postgres(url, {
    max: Number(process.env.DATABASE_POOL_SIZE ?? 10),
    idle_timeout: 30,
    connect_timeout: 10,
    onnotice: () => {},
    transform: postgres.camel,
    types: {
      // bigint money columns fit safely in a JS number (we cap at Number.MAX_SAFE_INTEGER).
      int8: { to: 20, from: [20], serialize: (x: unknown) => String(x), parse: (x: string) => Number(x) },
      // Calendar dates stay as "YYYY-MM-DD" strings so they never shift with timezones.
      dateonly: { to: 1082, from: [1082], serialize: (x: unknown) => String(x), parse: (x: string) => x },
    },
  }) as unknown as Db;
}

const globalForDb = globalThis as unknown as { __bosDb?: Db };

/** Privileged connection. Only auth and system jobs use it directly; business data goes through withTenant. */
export function db(): Db {
  if (!globalForDb.__bosDb) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not configured");
    globalForDb.__bosDb = createClient(url);
  }
  return globalForDb.__bosDb;
}

export type TenantCtx = {
  userId: string;
  businessId: string;
  role: Role;
  canViewFinances: boolean;
};

/**
 * Runs `fn` in a transaction as the restricted `app_user` role with the verified user id set.
 * PostgreSQL Row Level Security then limits every query to rows this member may see or change.
 */
export async function withTenant<T>(ctx: TenantCtx, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return (await db().begin(async (tx) => {
    await tx`select set_config('app.user_id', ${ctx.userId}, true), set_config('app.business_id', ${ctx.businessId}, true)`;
    await tx`set local role app_user`;
    return fn(tx as unknown as Tx);
  })) as T;
}

/** Privileged transaction (no RLS). Used for sign-up, invitations and scheduled jobs only. */
export async function withSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return (await db().begin((tx) => fn(tx as unknown as Tx))) as T;
}
