// RFC 4180 CSV parsing and Excel-safe CSV generation.

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * Neutralises spreadsheet formula injection: a cell starting with = + - @ tab or CR is prefixed with an
 * apostrophe so Excel/Sheets treat it as text. Plain numbers (e.g. "-12.50") are left as numbers.
 */
export function safeCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (FORMULA_PREFIX.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = "'" + text;
  if (/[",\r\n]/.test(text)) text = '"' + text.replace(/"/g, '""') + '"';
  return text;
}

/** Builds a CSV document with a UTF-8 BOM so Excel opens non-English text correctly. */
export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(safeCell).join(",")];
  for (const row of rows) lines.push(row.map(safeCell).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n";
}

/** Reverses safeCell's apostrophe on import ("'+972..." -> "+972..."). */
export function unescapeCell(value: string): string {
  return /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;
}

function detectDelimiter(firstLine: string): string {
  const counts = [",", ";", "\t"].map((d) => ({ d, n: firstLine.split(d).length - 1 }));
  counts.sort((a, b) => b.n - a.n);
  return counts[0].n > 0 ? counts[0].d : ",";
}

export type ParsedCsv = { headers: string[]; rows: string[][] };

export function parseCsv(input: string, maxRows = 5000): ParsedCsv {
  const text = input.replace(/^﻿/, "");
  const firstLineEnd = text.search(/\r?\n/);
  const delimiter = detectDelimiter(firstLineEnd === -1 ? text : text.slice(0, firstLineEnd));
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let inQuotes = false;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === "") {
      inQuotes = true;
      i++;
      continue;
    }
    if (ch === delimiter) {
      record.push(field);
      field = "";
      i++;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      record.push(field);
      field = "";
      records.push(record);
      record = [];
      if (ch === "\r" && text[i + 1] === "\n") i++;
      i++;
      if (records.length > maxRows + 1) throw new Error(`The file has more than ${maxRows} rows. Split it into smaller files.`);
      continue;
    }
    field += ch;
    i++;
  }
  if (inQuotes) throw new Error("The file has an unclosed quote. Check that it is a valid CSV file.");
  if (field !== "" || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  const nonEmpty = records.filter((r) => r.some((c) => c.trim() !== ""));
  if (nonEmpty.length === 0) return { headers: [], rows: [] };
  const [headerRow, ...rows] = nonEmpty;
  return {
    headers: headerRow.map((h) => h.trim()),
    rows: rows.map((r) => r.map((c) => unescapeCell(c.trim()))),
  };
}
