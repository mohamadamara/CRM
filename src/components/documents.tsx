"use client";

import { useRef, useState } from "react";
import { Download, FileText, Image as ImageIcon, Paperclip, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton, useFormState } from "@/components/ui/form";
import { ActionButton } from "@/components/ui/actions";
import { EmptyState } from "@/components/ui/primitives";
import { useApp } from "@/components/app-context";
import { uploadDocumentAction, archiveDocumentAction } from "@/app/actions/misc";
import { timeAgo } from "@/lib/time";

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.heic,.txt,.csv,.doc,.docx,.xls,.xlsx";

function FilePicker() {
  const [names, setNames] = useState<string[]>([]);
  const ref = useRef<HTMLInputElement>(null);
  const { fieldErrors } = useFormState();
  return (
    <div className="min-w-0 flex-1">
      <label className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface px-3 text-sm text-ink-2 hover:border-accent hover:text-ink">
        <Paperclip className="h-4 w-4 shrink-0 text-ink-3" />
        <span className="truncate">{names.length ? names.join(", ") : "Choose files (PDF, images, Word, Excel — up to 10 MB)"}</span>
        <input
          ref={ref}
          type="file"
          name="files"
          multiple
          accept={ACCEPT}
          className="sr-only"
          onChange={(e) => setNames(Array.from(e.target.files ?? []).map((f) => f.name))}
        />
      </label>
      {fieldErrors.files && <p className="mt-1 text-xs text-danger">{fieldErrors.files}</p>}
    </div>
  );
}

export function DocumentUploader({ customerId, projectId, expenseId }: { customerId?: string; projectId?: string; expenseId?: string }) {
  const [key, setKey] = useState(0);
  return (
    <ActionForm key={key} action={uploadDocumentAction} onSuccess={() => setKey((k) => k + 1)} className="flex flex-col gap-2 sm:flex-row sm:items-center">
      {customerId && <input type="hidden" name="customerId" value={customerId} />}
      {projectId && <input type="hidden" name="projectId" value={projectId} />}
      {expenseId && <input type="hidden" name="expenseId" value={expenseId} />}
      <FilePicker />
      <SubmitButton variant="secondary">Upload</SubmitButton>
    </ActionForm>
  );
}

export type DocItem = { id: string; fileName: string; sizeBytes: number; contentType?: string; createdAt: Date | string; uploadedByName?: string | null };

export function DocumentList({ docs, emptyText = "No files yet." }: { docs: DocItem[]; emptyText?: string }) {
  const app = useApp();
  if (docs.length === 0) return <EmptyState compact icon={<FileText />} title={emptyText} />;
  return (
    <ul className="divide-y divide-line">
      {docs.map((d) => (
        <li key={d.id} className="flex items-center gap-3 py-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-subtle text-ink-3">
            {d.contentType?.startsWith("image/") ? <ImageIcon className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
          </span>
          <span className="min-w-0 flex-1">
            <a href={`/api/documents/${d.id}`} className="block truncate text-sm font-medium text-ink hover:text-accent hover:underline">
              {d.fileName}
            </a>
            <span className="block text-xs text-ink-3">
              {formatBytes(d.sizeBytes)} · {timeAgo(new Date(d.createdAt))}
              {d.uploadedByName ? ` · ${d.uploadedByName}` : ""}
            </span>
          </span>
          <a href={`/api/documents/${d.id}`} className="rounded-md p-1.5 text-ink-3 hover:bg-hover hover:text-ink" aria-label={`Download ${d.fileName}`}>
            <Download className="h-4 w-4" />
          </a>
          {app.can("documents.manage") && (
            <ActionButton run={() => archiveDocumentAction(d.id)} variant="ghost" size="icon" title={`Remove ${d.fileName}`}>
              <Trash2 className="h-4 w-4" />
            </ActionButton>
          )}
        </li>
      ))}
    </ul>
  );
}
