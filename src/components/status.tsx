import { Badge, type Tone } from "@/components/ui/primitives";

const TASK: Record<string, [string, Tone]> = {
  todo: ["To do", "neutral"],
  in_progress: ["In progress", "info"],
  waiting: ["Waiting", "warning"],
  completed: ["Completed", "success"],
};
const PRIORITY: Record<string, [string, Tone]> = {
  low: ["Low", "neutral"],
  medium: ["Medium", "neutral"],
  high: ["High", "warning"],
  urgent: ["Urgent", "danger"],
};
const PROJECT: Record<string, [string, Tone]> = {
  planned: ["Planned", "neutral"],
  in_progress: ["In progress", "info"],
  waiting: ["Waiting", "warning"],
  completed: ["Completed", "success"],
  cancelled: ["Cancelled", "neutral"],
};
const INVOICE: Record<string, [string, Tone]> = {
  draft: ["Draft", "neutral"],
  issued: ["Issued", "info"],
  partially_paid: ["Partially paid", "warning"],
  paid: ["Paid", "success"],
  overdue: ["Overdue", "danger"],
  void: ["Void", "neutral"],
};
const CUSTOMER: Record<string, [string, Tone]> = {
  lead: ["Lead", "info"],
  active: ["Active", "success"],
  inactive: ["Inactive", "neutral"],
};
const APPOINTMENT: Record<string, [string, Tone]> = {
  scheduled: ["Scheduled", "info"],
  completed: ["Completed", "success"],
  cancelled: ["Cancelled", "neutral"],
  no_show: ["No-show", "danger"],
};

const MAPS = { task: TASK, priority: PRIORITY, project: PROJECT, invoice: INVOICE, customer: CUSTOMER, appointment: APPOINTMENT };

export function StatusBadge({ kind, value }: { kind: keyof typeof MAPS; value: string }) {
  const [label, tone] = MAPS[kind][value] ?? [value, "neutral"];
  if (kind === "priority" && (value === "low" || value === "medium")) {
    return <span className="text-xs text-ink-3">{label}</span>;
  }
  return (
    <Badge tone={tone} dot={kind !== "priority"}>
      {label}
    </Badge>
  );
}
