"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import {
  Bell,
  Briefcase,
  CalendarDays,
  ChartColumn,
  CheckSquare,
  ChevronsUpDown,
  FolderOpen,
  Home,
  LogOut,
  Menu as MenuIcon,
  Plus,
  Search,
  Settings,
  Users,
  UsersRound,
  Wallet,
  X,
  Loader2,
  CornerDownLeft,
  Building2,
  ArrowLeftRight,
  GraduationCap,
  HardHat,
  Building,
  PiggyBank,
} from "lucide-react";
import { useApp } from "@/components/app-context";
import { Logo } from "./logo";
import { NAV_ITEMS } from "./nav";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/menu";
import { Dialog } from "@/components/ui/dialog";
import { Avatar, buttonClass } from "@/components/ui/primitives";
import { AppointmentForm, CustomerForm, ExpenseForm, IncomeForm, ProjectForm, TaskForm } from "@/components/forms/record-forms";
import { searchAction, notificationsAction, markNotificationsReadAction } from "@/app/actions/misc";
import { signOutAction, switchBusinessAction } from "@/app/actions/auth";
import type { SearchHit } from "@/server/search";
import type { Notification } from "@/server/notifications";
import { PRODUCT_NAME } from "@/lib/brand";
import { ROLE_LABELS } from "@/lib/permissions";
import { timeAgo } from "@/lib/time";
import { cn } from "@/lib/cn";

const ICONS: Record<string, ReactNode> = {
  home: <Home />,
  add: <Plus />,
  history: <ArrowLeftRight />,
  students: <GraduationCap />,
  workers: <HardHat />,
  bills: <Building />,
  owner: <PiggyBank />,
  users: <Users />,
  team: <UsersRound />,
  tasks: <CheckSquare />,
  calendar: <CalendarDays />,
  jobs: <Briefcase />,
  money: <Wallet />,
  docs: <FolderOpen />,
  reports: <ChartColumn />,
  settings: <Settings />,
};

export type QuickKind = "customer" | "task" | "appointment" | "project" | "income" | "expense";

const QuickAddContext = createContext<(kind: QuickKind) => void>(() => {});
/** Opens one of the global "quick add" dialogs from anywhere in the app. */
export const useQuickAdd = () => useContext(QuickAddContext);

const QUICK_TITLES: Record<QuickKind, string> = {
  customer: "Add customer",
  task: "Create task",
  appointment: "Schedule appointment",
  project: "Create job",
  income: "Record income",
  expense: "Record expense",
};

export function Shell({ children, unread }: { children: ReactNode; unread: number }) {
  const app = useApp();
  const pathname = usePathname();
  const [drawer, setDrawer] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [quick, setQuick] = useState<QuickKind | null>(null);

  const nav = NAV_ITEMS.filter((i) => !i.permission || app.can(i.permission));
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + "/");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const sidebar = (
    <nav aria-label="Main" className="flex h-full flex-col">
      <BusinessSwitcher />
      <ul className="mt-2 flex-1 space-y-0.5 overflow-y-auto px-3">
        {nav.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={() => setDrawer(false)}
              aria-current={isActive(item.href) ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors [&_svg]:h-[18px] [&_svg]:w-[18px]",
                isActive(item.href) ? "bg-surface text-ink shadow-card ring-1 ring-line [&_svg]:text-accent" : "text-ink-2 hover:bg-hover hover:text-ink [&_svg]:text-ink-3",
              )}
            >
              {ICONS[item.icon]}
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
      <div className="border-t border-line p-3">
        <UserMenu />
      </div>
    </nav>
  );

  return (
    <QuickAddContext value={setQuick}>
    <div dir={app.business.dir} className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[70] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:shadow-pop">
        Skip to content
      </a>
      {/* Desktop sidebar */}
      <aside className="no-print fixed inset-y-0 start-0 z-30 hidden w-60 border-e border-line bg-canvas md:block">{sidebar}</aside>

      {/* Mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 animate-fade-in bg-ink/30" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 start-0 w-72 max-w-[85%] animate-slide-up bg-canvas shadow-pop">
            <button onClick={() => setDrawer(false)} className="absolute end-3 top-4 rounded-md p-1 text-ink-3 hover:bg-hover" aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
            {sidebar}
          </div>
        </div>
      )}

      <div className="md:ps-60">
        <header className="no-print sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-line bg-canvas/90 px-4 backdrop-blur sm:px-6">
          <button onClick={() => setDrawer(true)} className="-ms-1 rounded-md p-1.5 text-ink-2 hover:bg-hover md:hidden" aria-label="Open menu">
            <MenuIcon className="h-5 w-5" />
          </button>
          <Link href="/flow" className="flex items-center gap-2 md:hidden">
            <Logo className="h-7 w-7" />
          </Link>
          <button
            onClick={() => setSearchOpen(true)}
            className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm text-ink-3 transition-colors hover:border-line-strong sm:max-w-sm"
          >
            <Search className="h-4 w-4 shrink-0" />
            <span className="truncate">Search students…</span>
            <kbd className="ms-auto hidden rounded border border-line bg-subtle px-1.5 text-[11px] font-medium text-ink-3 sm:inline">Ctrl K</kbd>
          </button>
          <div className="ms-auto flex items-center gap-1.5">
            {app.can("finance.manage") && (
              <Link href="/add" className={buttonClass("primary", "md", "ps-2.5")}>
                <Plus className="h-4 w-4" />
                <span className="hidden sm:inline">Add</span>
              </Link>
            )}
            <NotificationBell initialUnread={unread} />
          </div>
        </header>

        <main id="main" className="mx-auto w-full max-w-[1280px] px-4 pt-6 pb-28 sm:px-6 md:pb-12">
          {children}
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav aria-label="Quick navigation" className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <ul className="grid grid-cols-5">
          {[
            { href: "/flow", label: "Home", icon: <Home /> },
            { href: "/add", label: "Add", icon: <Plus /> },
            { href: "/students", label: "Students", icon: <GraduationCap /> },
            { href: "/history", label: "History", icon: <ArrowLeftRight /> },
          ].map((i) => (
            <li key={i.href}>
              <Link
                href={i.href}
                aria-current={isActive(i.href) ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium [&_svg]:h-5 [&_svg]:w-5",
                  isActive(i.href) ? "text-accent" : "text-ink-3",
                )}
              >
                {i.icon}
                {i.label}
              </Link>
            </li>
          ))}
          <li>
            <button onClick={() => setDrawer(true)} className="flex w-full flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-ink-3 [&_svg]:h-5 [&_svg]:w-5">
              <MenuIcon />
              More
            </button>
          </li>
        </ul>
      </nav>

      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
      <QuickAddDialog kind={quick} onClose={() => setQuick(null)} />
    </div>
    </QuickAddContext>
  );
}

function BusinessSwitcher() {
  const app = useApp();
  const [pending, start] = useTransition();
  return (
    <div className="px-3 pt-4">
      <Menu
        align="start"
        label="Switch business"
        className="w-[216px]"
        trigger={(p) => (
          <button {...p} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-start hover:bg-hover">
            <Logo className="h-8 w-8 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-ink">{app.business.name}</span>
              <span className="block text-xs text-ink-3">{ROLE_LABELS[app.role]}</span>
            </span>
            {pending ? <Loader2 className="h-4 w-4 animate-spin text-ink-3" /> : <ChevronsUpDown className="h-4 w-4 text-ink-3" />}
          </button>
        )}
      >
        {(close) => (
          <>
            <MenuLabel>Your businesses</MenuLabel>
            {app.businesses.map((b) => (
              <MenuItem
                key={b.id}
                icon={<Building2 />}
                onSelect={() => {
                  close();
                  if (b.id !== app.business.id) start(() => switchBusinessAction(b.id));
                }}
              >
                <span className="flex-1 truncate">{b.name}</span>
                {b.id === app.business.id && <span className="text-xs text-accent">Current</span>}
              </MenuItem>
            ))}
            <MenuSeparator />
            <Link href="/settings/new-business" onClick={close} role="menuitem" className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink hover:bg-hover">
              <Plus className="h-4 w-4 text-ink-3" /> Add another business
            </Link>
          </>
        )}
      </Menu>
      <div className="sr-only">{PRODUCT_NAME}</div>
    </div>
  );
}

function UserMenu() {
  const app = useApp();
  return (
    <Menu
      align="start"
      label="Account"
      className="bottom-full top-auto mb-1.5 w-[216px]"
      trigger={(p) => (
        <button {...p} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-start hover:bg-hover">
          <Avatar name={app.userName} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-ink">{app.userName}</span>
            <span className="block truncate text-xs text-ink-3">{app.userEmail}</span>
          </span>
        </button>
      )}
    >
      {() => (
        <>
          <Link href="/settings" role="menuitem" className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink hover:bg-hover">
            <Settings className="h-4 w-4 text-ink-3" /> Settings
          </Link>
          <MenuSeparator />
          <form action={signOutAction}>
            <button role="menuitem" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-sm text-ink hover:bg-hover">
              <LogOut className="h-4 w-4 text-ink-3" /> Sign out
            </button>
          </form>
        </>
      )}
    </Menu>
  );
}


function QuickAddDialog({ kind, onClose }: { kind: QuickKind | null; onClose: () => void }) {
  const router = useRouter();
  const done = (path: (id: string) => string | null) => (id: string) => {
    onClose();
    const href = path(id);
    if (href) router.push(href);
  };
  return (
    <Dialog open={!!kind} onClose={onClose} title={kind ? QUICK_TITLES[kind] : ""} size={kind === "project" || kind === "appointment" ? "lg" : "md"}>
      {kind === "customer" && <CustomerForm onCancel={onClose} onDone={done((id) => `/customers/${id}`)} />}
      {kind === "task" && <TaskForm onCancel={onClose} onDone={done(() => null)} />}
      {kind === "appointment" && <AppointmentForm onCancel={onClose} onDone={done(() => null)} />}
      {kind === "project" && <ProjectForm onCancel={onClose} onDone={done((id) => `/projects/${id}`)} />}
      {kind === "income" && <IncomeForm onCancel={onClose} onDone={done(() => null)} />}
      {kind === "expense" && <ExpenseForm onCancel={onClose} onDone={done(() => null)} />}
    </Dialog>
  );
}

const HIT_ICONS: Record<SearchHit["type"], ReactNode> = {
  customer: <Users />,
  task: <CheckSquare />,
  project: <Briefcase />,
  student: <GraduationCap />,
};

function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [loading, start] = useTransition();
  const reqRef = useRef(0);

  useEffect(() => {
    if (q.trim().length < 2) return;
    const id = ++reqRef.current;
    const t = setTimeout(() =>
      start(async () => {
        const res = await searchAction(q);
        if (id === reqRef.current) {
          setHits(res);
          setActive(0);
        }
      }),
    200);
    return () => clearTimeout(t);
  }, [q]);

  const visible = q.trim().length >= 2 ? hits : [];
  const go = useCallback(
    (hit: SearchHit) => {
      onClose();
      setQ("");
      router.push(hit.href);
    },
    [onClose, router],
  );

  return (
    <Dialog open={open} onClose={onClose} title="Search" size="lg">
      <div className="-mx-1">
        <div className="flex items-center gap-2 rounded-lg border border-line-strong px-3 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
          <Search className="h-4 w-4 text-ink-3" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, visible.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter" && visible[active]) {
                e.preventDefault();
                go(visible[active]);
              }
            }}
            placeholder="Student name, parent or phone"
            aria-label="Search"
            className="h-11 flex-1 bg-transparent text-[15px] outline-none"
          />
          {loading && <Loader2 className="h-4 w-4 animate-spin text-ink-3" />}
        </div>
        <ul className="mt-3 max-h-[50vh] space-y-0.5 overflow-y-auto" role="listbox" aria-label="Results">
          {q.trim().length < 2 && <li className="px-2 py-6 text-center text-sm text-ink-3">Type at least 2 characters.</li>}
          {q.trim().length >= 2 && !loading && visible.length === 0 && <li className="px-2 py-6 text-center text-sm text-ink-3">No results for “{q}”.</li>}
          {visible.map((h, i) => (
            <li key={`${h.type}-${h.id}`} role="option" aria-selected={i === active}>
              <button
                onMouseEnter={() => setActive(i)}
                onClick={() => go(h)}
                className={cn("flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-start [&_svg]:h-4 [&_svg]:w-4", i === active && "bg-hover")}
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-subtle text-ink-3">{HIT_ICONS[h.type]}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{h.title}</span>
                  <span className="block truncate text-xs text-ink-3 capitalize">
                    {h.type}
                    {h.subtitle ? ` · ${h.subtitle}` : ""}
                  </span>
                </span>
                {i === active && <CornerDownLeft className="text-ink-3" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}

function NotificationBell({ initialUnread }: { initialUnread: number }) {
  const router = useRouter();
  const [items, setItems] = useState<Notification[] | null>(null);
  const [unread, setUnread] = useState(initialUnread);
  const [loading, start] = useTransition();

  const load = () =>
    start(async () => {
      const res = await notificationsAction();
      setItems(res.items);
      setUnread(res.unread);
    });

  return (
    <Menu
      label="Notifications"
      className="w-[min(360px,calc(100vw-2rem))] p-0"
      trigger={(p) => (
        <button
          {...p}
          onClick={() => {
            p.onClick();
            load();
          }}
          className="relative rounded-lg p-2 text-ink-2 hover:bg-hover hover:text-ink"
          aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        >
          <Bell className="h-5 w-5" />
          {unread > 0 && (
            <span className="absolute end-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
      )}
    >
      {(close) => (
        <div>
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
            {unread > 0 && (
              <button
                className="text-xs font-medium text-accent hover:underline"
                onClick={async () => {
                  await markNotificationsReadAction();
                  setUnread(0);
                  setItems((all) => all?.map((n) => ({ ...n, readAt: n.readAt ?? new Date() })) ?? null);
                }}
              >
                Mark all as read
              </button>
            )}
          </div>
          <div className="max-h-[60vh] overflow-y-auto p-1">
            {loading && !items && (
              <div className="flex justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-ink-3" />
              </div>
            )}
            {items && items.length === 0 && <p className="px-4 py-8 text-center text-sm text-ink-3">You&apos;re all caught up.</p>}
            {items?.map((n) => (
              <button
                key={n.id}
                role="menuitem"
                onClick={async () => {
                  close();
                  if (!n.readAt) {
                    setUnread((u) => Math.max(0, u - 1));
                    await markNotificationsReadAction(n.id);
                  }
                  if (n.link) router.push(n.link);
                }}
                className="flex w-full gap-3 rounded-lg px-3 py-2.5 text-start hover:bg-hover"
              >
                <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-accent")} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-ink">{n.title}</span>
                  {n.body && <span className="block truncate text-xs text-ink-3">{n.body}</span>}
                  <span className="mt-0.5 block text-[11px] text-ink-3">{timeAgo(n.createdAt)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </Menu>
  );
}
