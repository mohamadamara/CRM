"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Check, ChevronsUpDown, Loader2, Plus, X } from "lucide-react";
import { pickerAction } from "@/app/actions/misc";
import { quickCreateCustomerAction } from "@/app/actions/customers";
import { useToast } from "./toast";
import { cn } from "@/lib/cn";

type Option = { id: string; label: string; hint: string | null };

/**
 * Searchable picker for related records (customer, job). Results come from the server, filtered by the
 * user's permissions. Customers can be created inline by typing a new name.
 */
export function EntityPicker({
  kind,
  name,
  defaultValue,
  placeholder,
  allowCreate,
  id,
  onChange,
  "aria-invalid": invalid,
  "aria-describedby": describedBy,
}: {
  kind: "customer" | "project";
  name: string;
  defaultValue?: { id: string; label: string } | null;
  placeholder?: string;
  allowCreate?: boolean;
  id?: string;
  onChange?: (value: { id: string; label: string } | null) => void;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const [value, setValue] = useState<{ id: string; label: string } | null>(defaultValue ?? null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<Option[]>([]);
  const [active, setActive] = useState(0);
  const [loading, startLoading] = useTransition();
  const [creating, startCreating] = useTransition();
  const toast = useToast();
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    const requestId = ++requestRef.current;
    const t = setTimeout(() => {
      startLoading(async () => {
        const res = await pickerAction(kind, query, value?.id);
        if (requestId === requestRef.current) {
          setOptions(res);
          setActive(0);
        }
      });
    }, 180);
    return () => clearTimeout(t);
  }, [open, query, kind, value?.id]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const select = (opt: { id: string; label: string } | null) => {
    setValue(opt);
    onChange?.(opt);
    setOpen(false);
    setQuery("");
  };

  const trimmed = query.trim();
  const showCreate = allowCreate && kind === "customer" && trimmed.length > 0 && !options.some((o) => o.label.toLowerCase() === trimmed.toLowerCase());
  const total = options.length + (showCreate ? 1 : 0);

  const create = () =>
    startCreating(async () => {
      const res = await quickCreateCustomerAction(trimmed);
      if (res.ok && res.data) {
        toast.success(res.message ?? "Customer added");
        select({ id: res.data.id, label: res.data.name });
      } else if (!res.ok) toast.error(res.error);
    });

  return (
    <div ref={wrapRef} className="relative">
      <input type="hidden" name={name} value={value?.id ?? ""} />
      {!open ? (
        <button
          type="button"
          id={id}
          data-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onClick={() => {
            setOpen(true);
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
          className={cn(
            "flex h-10 w-full items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 text-start text-sm transition-colors",
            "hover:border-[#c2bcb1] focus:border-accent focus:ring-2 focus:ring-accent/15 focus:outline-none data-[invalid=true]:border-danger",
          )}
        >
          <span className={cn("flex-1 truncate", value ? "text-ink" : "text-ink-3")}>{value?.label ?? placeholder ?? "Choose…"}</span>
          {value ? (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Clear"
              onClick={(e) => {
                e.stopPropagation();
                select(null);
              }}
              className="rounded p-0.5 text-ink-3 hover:bg-hover hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          ) : (
            <ChevronsUpDown className="h-4 w-4 text-ink-3" aria-hidden />
          )}
        </button>
      ) : (
        <input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={total ? `${listId}-${active}` : undefined}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={kind === "customer" ? "Search or type a new name…" : "Search…"}
          className="h-10 w-full rounded-lg border border-accent bg-surface px-3 text-sm ring-2 ring-accent/15 outline-none"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, Math.max(total - 1, 0)));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (active < options.length && options[active]) select(options[active]);
              else if (showCreate) create();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setOpen(false);
            }
          }}
        />
      )}
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-50 mt-1 max-h-64 w-full animate-pop-in overflow-auto rounded-xl border border-line bg-surface p-1 shadow-pop"
        >
          {loading && options.length === 0 && (
            <li className="flex items-center gap-2 px-2.5 py-2 text-sm text-ink-3">
              <Loader2 className="h-4 w-4 animate-spin" /> Searching…
            </li>
          )}
          {!loading && options.length === 0 && !showCreate && <li className="px-2.5 py-2 text-sm text-ink-3">No matches</li>}
          {options.map((o, i) => (
            <li
              key={o.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={value?.id === o.id}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                select(o);
              }}
              className={cn("flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm", i === active && "bg-hover")}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-ink">{o.label}</div>
                {o.hint && <div className="truncate text-xs text-ink-3">{o.hint}</div>}
              </div>
              {value?.id === o.id && <Check className="h-4 w-4 text-accent" />}
            </li>
          ))}
          {showCreate && (
            <li
              id={`${listId}-${options.length}`}
              role="option"
              aria-selected={false}
              onMouseEnter={() => setActive(options.length)}
              onMouseDown={(e) => {
                e.preventDefault();
                create();
              }}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-accent",
                active === options.length && "bg-hover",
              )}
            >
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Add “{trimmed}” as a new customer
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
