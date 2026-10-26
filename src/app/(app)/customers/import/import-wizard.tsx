"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { importCommitAction, importPreviewAction } from "@/app/actions/customers";
import { Badge, Button, Card, CardHeader, InfoNote, LinkButton } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import type { ImportField, ImportMapping, ImportOutcome, ImportPreview } from "@/server/customers";
import { toCsv } from "@/lib/csv";
import { cn } from "@/lib/cn";

const FIELDS: { key: ImportField; label: string; required?: boolean }[] = [
  { key: "name", label: "Name", required: true },
  { key: "phone", label: "Phone" },
  { key: "email", label: "Email" },
  { key: "company", label: "Company" },
  { key: "address", label: "Address" },
  { key: "status", label: "Status" },
  { key: "tags", label: "Tags" },
  { key: "notes", label: "Notes" },
];

export function ImportWizard() {
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [duplicates, setDuplicates] = useState<"skip" | "import">("skip");
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();

  const runPreview = (text: string, mapping: ImportMapping | null) =>
    start(async () => {
      const res = await importPreviewAction(text, mapping);
      if (res.ok && res.data) setPreview(res.data);
      else if (!res.ok) toast.error(res.error);
    });

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (/\.xlsx?$/i.test(file.name)) {
      toast.error("Please save the sheet as CSV first: in Excel choose File → Save As → “CSV UTF-8”.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("The file is larger than 5 MB. Split it into smaller files.");
      return;
    }
    const text = await file.text();
    setCsv(text);
    setFileName(file.name);
    setOutcome(null);
    runPreview(text, null);
  };

  const changeMapping = (field: ImportField, value: string) => {
    if (!preview || !csv) return;
    const next: ImportMapping = { ...preview.mapping };
    if (value === "") delete next[field];
    else {
      const idx = Number(value);
      // A column can only feed one field.
      for (const f of Object.keys(next) as ImportField[]) if (next[f] === idx) delete next[f];
      next[field] = idx;
    }
    runPreview(csv, next);
  };

  const commit = () =>
    start(async () => {
      if (!preview || !csv) return;
      const res = await importCommitAction(csv, preview.mapping, duplicates);
      if (res.ok && res.data) {
        setOutcome(res.data);
        toast.success(res.message ?? "Imported");
      } else if (!res.ok) toast.error(res.error);
    });

  const downloadRejected = () => {
    if (!outcome || !preview) return;
    const headers = ["line", "problem", ...FIELDS.map((f) => f.key)];
    const rows = outcome.rejected.map((r) => [r.line, r.errors.join("; "), ...FIELDS.map((f) => r.values[f.key])]);
    const blob = new Blob([toCsv(headers, rows)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "rows-to-fix.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (outcome) {
    return (
      <Card className="p-6">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-success" />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold">
              {outcome.imported} customer{outcome.imported === 1 ? "" : "s"} imported
            </h2>
            <ul className="mt-2 space-y-1 text-sm text-ink-2">
              {outcome.skippedDuplicates > 0 && <li>{outcome.skippedDuplicates} skipped because they already exist.</li>}
              {outcome.rejected.length > 0 && <li className="text-danger">{outcome.rejected.length} rows were not imported because of problems (listed below).</li>}
            </ul>
            {outcome.rejected.length > 0 && (
              <div className="mt-4">
                <Button onClick={downloadRejected} size="sm">
                  <Download className="h-4 w-4" /> Download rows to fix
                </Button>
                <ul className="mt-3 max-h-64 space-y-1 overflow-auto rounded-lg border border-line p-3 text-sm">
                  {outcome.rejected.map((r) => (
                    <li key={r.line}>
                      <span className="font-medium">Line {r.line}:</span> {r.errors.join("; ")}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="mt-6 flex flex-wrap gap-2">
              <LinkButton href="/customers" variant="primary">
                View customers
              </LinkButton>
              <Button
                onClick={() => {
                  setCsv(null);
                  setPreview(null);
                  setOutcome(null);
                }}
              >
                Import another file
              </Button>
            </div>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="1. Choose your file" description="A CSV file saved from Excel, Google Sheets or Numbers." />
        <div className="space-y-4 p-4 sm:p-5">
          <label
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong bg-subtle/40 px-6 py-10 text-center transition-colors hover:border-accent",
              pending && "pointer-events-none opacity-60",
            )}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void onFile(e.dataTransfer.files[0]);
            }}
          >
            {pending ? <Loader2 className="h-7 w-7 animate-spin text-ink-3" /> : <FileSpreadsheet className="h-7 w-7 text-ink-3" />}
            <span className="text-sm font-medium">{fileName || "Drop a CSV file here, or click to choose"}</span>
            <span className="text-xs text-ink-3">Up to 5,000 rows · 5 MB</span>
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
          </label>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-2">
            <Link href="/api/export/customer-template" prefetch={false} className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline">
              <Download className="h-4 w-4" /> Download a template
            </Link>
            <span className="text-ink-3">Have an .xlsx file? In Excel choose File → Save As → “CSV UTF-8”.</span>
          </div>
        </div>
      </Card>

      {preview && (
        <>
          <Card>
            <CardHeader title="2. Match your columns" description="We guessed from your headers. Change anything that looks wrong." />
            <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
              {FIELDS.map((f) => (
                <label key={f.key} className="block">
                  <span className="mb-1 block text-[13px] font-medium">
                    {f.label} {f.required && <span className="text-danger">*</span>}
                  </span>
                  <select
                    value={preview.mapping[f.key] ?? ""}
                    onChange={(e) => changeMapping(f.key, e.target.value)}
                    disabled={pending}
                    className={cn(
                      "h-9 w-full rounded-lg border bg-surface px-2 text-sm",
                      f.required && preview.mapping[f.key] === undefined ? "border-danger" : "border-line-strong",
                    )}
                  >
                    <option value="">— Don&apos;t import —</option>
                    {preview.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Column ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="3. Review"
              description={
                preview.mapping.name === undefined ? "Choose the column that has the customer name." : `${preview.rows.length} rows found in ${fileName}`
              }
            />
            {preview.mapping.name !== undefined && (
              <>
                <div className="flex flex-wrap gap-2 px-4 pt-4 sm:px-5">
                  <Badge tone="success">{preview.validCount - preview.duplicateCount} ready</Badge>
                  {preview.duplicateCount > 0 && <Badge tone="warning">{preview.duplicateCount} possible duplicates</Badge>}
                  {preview.errorCount > 0 && <Badge tone="danger">{preview.errorCount} with problems</Badge>}
                </div>
                <div className="mt-3 max-h-[420px] overflow-auto border-y border-line">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-subtle">
                      <tr>
                        <th className="px-3 py-2 text-start text-xs font-medium text-ink-3">Line</th>
                        {FIELDS.filter((f) => preview.mapping[f.key] !== undefined).map((f) => (
                          <th key={f.key} className="px-3 py-2 text-start text-xs font-medium text-ink-3">
                            {f.label}
                          </th>
                        ))}
                        <th className="px-3 py-2 text-start text-xs font-medium text-ink-3">Check</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.slice(0, 200).map((r) => (
                        <tr key={r.line} className={cn("border-t border-line", r.errors.length ? "bg-danger-soft/50" : r.duplicateOf ? "bg-warning-soft/50" : "")}>
                          <td className="tabular px-3 py-2 text-ink-3">{r.line}</td>
                          {FIELDS.filter((f) => preview.mapping[f.key] !== undefined).map((f) => (
                            <td key={f.key} className="max-w-[200px] truncate px-3 py-2">
                              {r.values[f.key]}
                            </td>
                          ))}
                          <td className="px-3 py-2 text-xs">
                            {r.errors.length ? (
                              <span className="flex items-start gap-1 text-danger">
                                <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" /> {r.errors.join("; ")}
                              </span>
                            ) : r.duplicateOf ? (
                              <span className="text-warning">Looks like {r.duplicateOf}</span>
                            ) : (
                              <span className="text-success">OK</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {preview.rows.length > 200 && <p className="px-5 pt-2 text-xs text-ink-3">Showing the first 200 rows. All rows will be checked.</p>}
                <div className="space-y-4 p-4 sm:p-5">
                  {preview.duplicateCount > 0 && (
                    <fieldset className="space-y-2 text-sm">
                      <legend className="mb-1 font-medium">Possible duplicates</legend>
                      <label className="flex items-center gap-2">
                        <input type="radio" checked={duplicates === "skip"} onChange={() => setDuplicates("skip")} className="accent-[var(--color-accent)]" />
                        Skip them (recommended)
                      </label>
                      <label className="flex items-center gap-2">
                        <input type="radio" checked={duplicates === "import"} onChange={() => setDuplicates("import")} className="accent-[var(--color-accent)]" />
                        Import them anyway
                      </label>
                    </fieldset>
                  )}
                  {preview.errorCount > 0 && (
                    <InfoNote tone="warning">
                      {preview.errorCount} row{preview.errorCount === 1 ? "" : "s"} with problems won&apos;t be imported. You&apos;ll get a file listing them so you can fix and re-import.
                    </InfoNote>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <Button variant="primary" onClick={commit} disabled={pending || preview.validCount === 0}>
                      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                      Import {duplicates === "skip" ? preview.validCount - preview.duplicateCount : preview.validCount} customers
                    </Button>
                    <Link href="/customers" className="text-sm text-ink-3 hover:text-ink">
                      Cancel
                    </Link>
                  </div>
                </div>
              </>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
