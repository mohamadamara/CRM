"use client";

import { useEffect, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { Menu, MenuItem } from "@/components/ui/menu";
import { Dialog } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/actions";
import { ExpenseForm, IncomeForm, type ExpenseInitial, type IncomeInitial } from "@/components/forms/record-forms";
import { DocumentList, DocumentUploader, type DocItem } from "@/components/documents";
import { archiveExpenseAction, archiveIncomeAction, expenseReceiptsAction } from "@/app/actions/money";

const trigger = (label: string) =>
  function Trigger(p: { onClick: () => void; "aria-expanded": boolean; "aria-haspopup": "menu" }) {
    return (
      <button {...p} className="rounded-md p-1.5 text-ink-3 hover:bg-hover hover:text-ink" aria-label={label}>
        <MoreHorizontal className="h-4 w-4" />
      </button>
    );
  };

const archiveText = "It will no longer count in totals and reports. The record, who archived it and why are kept in the history.";

export function IncomeRowActions({ initial, invoiceId }: { initial: IncomeInitial & { id: string }; invoiceId: string | null }) {
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  if (invoiceId) {
    return <span className="text-xs text-ink-3">Invoice payment</span>;
  }
  return (
    <>
      <Menu label="Record actions" trigger={trigger("Record actions")}>
        {(close) => (
          <>
            <MenuItem
              onSelect={() => {
                close();
                setEditing(true);
              }}
            >
              Edit
            </MenuItem>
            <MenuItem
              tone="danger"
              onSelect={() => {
                close();
                setArchiving(true);
              }}
            >
              Archive
            </MenuItem>
          </>
        )}
      </Menu>
      <Dialog open={editing} onClose={() => setEditing(false)} title="Edit income">
        <IncomeForm initial={initial} onCancel={() => setEditing(false)} onDone={() => setEditing(false)} />
      </Dialog>
      <ConfirmDialog
        open={archiving}
        onClose={() => setArchiving(false)}
        title="Archive this income record?"
        description={archiveText}
        confirmLabel="Archive"
        reason={{ label: "Reason", placeholder: "e.g. Entered twice" }}
        run={(reason) => archiveIncomeAction(initial.id, reason)}
      />
    </>
  );
}

export function ExpenseRowActions({ initial, receipts }: { initial: ExpenseInitial & { id: string }; receipts: number }) {
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [showReceipts, setShowReceipts] = useState(false);
  return (
    <>
      <Menu label="Expense actions" trigger={trigger("Expense actions")}>
        {(close) => (
          <>
            <MenuItem
              onSelect={() => {
                close();
                setShowReceipts(true);
              }}
            >
              Receipts ({receipts})
            </MenuItem>
            <MenuItem
              onSelect={() => {
                close();
                setEditing(true);
              }}
            >
              Edit
            </MenuItem>
            <MenuItem
              tone="danger"
              onSelect={() => {
                close();
                setArchiving(true);
              }}
            >
              Archive
            </MenuItem>
          </>
        )}
      </Menu>
      <Dialog open={editing} onClose={() => setEditing(false)} title="Edit expense">
        <ExpenseForm initial={initial} onCancel={() => setEditing(false)} onDone={() => setEditing(false)} />
      </Dialog>
      <Dialog open={showReceipts} onClose={() => setShowReceipts(false)} title="Receipts">
        {showReceipts && <Receipts expenseId={initial.id} />}
      </Dialog>
      <ConfirmDialog
        open={archiving}
        onClose={() => setArchiving(false)}
        title="Archive this expense?"
        description={archiveText}
        confirmLabel="Archive"
        reason={{ label: "Reason", placeholder: "e.g. Refunded" }}
        run={(reason) => archiveExpenseAction(initial.id, reason)}
      />
    </>
  );
}

function Receipts({ expenseId }: { expenseId: string }) {
  const [docs, setDocs] = useState<DocItem[] | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    expenseReceiptsAction(expenseId).then((d) => live && setDocs(d));
    return () => {
      live = false;
    };
  }, [expenseId, version]);
  return (
    <div className="space-y-3" onSubmitCapture={() => setTimeout(() => setVersion((v) => v + 1), 1500)}>
      <DocumentUploader expenseId={expenseId} />
      {docs === null ? <p className="text-sm text-ink-3">Loading…</p> : <DocumentList docs={docs} emptyText="No receipts attached." />}
    </div>
  );
}
