import { describe, expect, it } from "vitest";
import { computeInvoiceTotals, formatMoney, lineTotal, parseMoney, parsePercentToBp, parseQuantity, toDecimalString } from "@/lib/money";
import { parseCsv, safeCell, toCsv } from "@/lib/csv";
import { addDays, formatDate, relativeDueLabel, todayIn, zonedTimeToUtc, localTimeOf } from "@/lib/time";
import { can } from "@/lib/permissions";

describe("money", () => {
  it("parses user input into exact minor units", () => {
    expect(parseMoney("1,234.50", "USD")).toBe(123450);
    expect(parseMoney("0.1", "USD")).toBe(10);
    expect(parseMoney("$20", "USD")).toBe(2000);
    expect(parseMoney("1500", "JPY")).toBe(1500);
    expect(parseMoney("1.5", "JPY")).toBeNull(); // yen has no minor unit
    expect(parseMoney("1.234", "KWD")).toBe(1234); // 3 decimals
    expect(parseMoney("1.999", "USD")).toBeNull();
    expect(parseMoney("-5", "USD")).toBeNull();
    expect(parseMoney("abc", "USD")).toBeNull();
    expect(parseMoney("", "USD")).toBeNull();
  });

  it("avoids floating point errors", () => {
    // 0.1 + 0.2 style problems never appear because everything is integer minor units
    expect(parseMoney("0.1", "USD")! + parseMoney("0.2", "USD")!).toBe(30);
    expect(toDecimalString(30, "USD")).toBe("0.30");
    expect(toDecimalString(123456789012, "USD")).toBe("1234567890.12");
  });

  it("formats with the currency", () => {
    expect(formatMoney(123450, "USD")).toBe("$1,234.50");
    expect(formatMoney(1500, "JPY")).toBe("¥1,500");
  });

  it("parses quantities to thousandths", () => {
    expect(parseQuantity("1.5")).toBe(1500);
    expect(parseQuantity("2")).toBe(2000);
    expect(parseQuantity("0.001")).toBe(1);
    expect(parseQuantity("0")).toBeNull();
    expect(parseQuantity("1.0001")).toBeNull();
  });

  it("computes invoice totals with half-up rounding", () => {
    expect(lineTotal(1500, 3333)).toBe(5000); // 1.5 × 33.33 = 49.995 -> 50.00
    const t = computeInvoiceTotals(
      [
        { quantityMilli: 2000, unitPriceMinor: 12500 },
        { quantityMilli: 1500, unitPriceMinor: 3333 },
      ],
      1000,
      1700,
    );
    expect(t.lines).toEqual([25000, 5000]);
    expect(t.subtotalMinor).toBe(30000);
    expect(t.discountMinor).toBe(1000);
    expect(t.taxMinor).toBe(4930); // 17% of 290.00
    expect(t.totalMinor).toBe(33930);
  });

  it("rejects a discount larger than the subtotal", () => {
    expect(() => computeInvoiceTotals([{ quantityMilli: 1000, unitPriceMinor: 100 }], 200, 0)).toThrow(/Discount/);
  });

  it("parses percentages to basis points", () => {
    expect(parsePercentToBp("17")).toBe(1700);
    expect(parsePercentToBp("7.5")).toBe(750);
    expect(parsePercentToBp("101")).toBeNull();
    expect(parsePercentToBp("")).toBe(0);
  });
});

describe("csv", () => {
  it("parses quoted fields, BOM, CRLF and embedded newlines", () => {
    const text = '﻿Name,Notes\r\n"Smith, John","Line 1\nLine 2"\r\nDana,"She said ""hi"""\r\n';
    const parsed = parseCsv(text);
    expect(parsed.headers).toEqual(["Name", "Notes"]);
    expect(parsed.rows).toEqual([
      ["Smith, John", "Line 1\nLine 2"],
      ["Dana", 'She said "hi"'],
    ]);
  });

  it("detects semicolon-separated files (European Excel)", () => {
    expect(parseCsv("name;phone\nDana;050-1234567\n").rows).toEqual([["Dana", "050-1234567"]]);
  });

  it("protects against spreadsheet formula injection", () => {
    expect(safeCell("=HYPERLINK(\"http://evil\")")).toBe("\"'=HYPERLINK(\"\"http://evil\"\")\"");
    expect(safeCell("+972501234567")).toBe("'+972501234567");
    expect(safeCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(safeCell("-12.50")).toBe("-12.50"); // plain numbers stay numbers
    expect(safeCell("normal")).toBe("normal");
  });

  it("round-trips exported values through import", () => {
    const csv = toCsv(["name", "phone"], [["Dana", "+972501234567"]]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(parseCsv(csv).rows).toEqual([["Dana", "+972501234567"]]);
  });

  it("reports unclosed quotes", () => {
    expect(() => parseCsv('name\n"broken')).toThrow(/unclosed quote/);
  });
});

describe("time", () => {
  it("converts business-local times to UTC across DST", () => {
    // Israel: UTC+2 in winter, UTC+3 in summer
    expect(zonedTimeToUtc("2026-01-15", "09:00", "Asia/Jerusalem").toISOString()).toBe("2026-01-15T07:00:00.000Z");
    expect(zonedTimeToUtc("2026-07-15", "09:00", "Asia/Jerusalem").toISOString()).toBe("2026-07-15T06:00:00.000Z");
    expect(zonedTimeToUtc("2026-07-15", "09:00", "America/New_York").toISOString()).toBe("2026-07-15T13:00:00.000Z");
    expect(localTimeOf(new Date("2026-07-15T06:00:00Z"), "Asia/Jerusalem")).toBe("09:00");
  });

  it("computes today in the business timezone", () => {
    const late = new Date("2026-03-01T23:30:00Z");
    expect(todayIn("UTC", late)).toBe("2026-03-01");
    expect(todayIn("Asia/Jerusalem", late)).toBe("2026-03-02");
  });

  it("formats and compares dates", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(formatDate("2026-03-09", "dd/MM/yyyy")).toBe("09/03/2026");
    expect(formatDate("2026-03-09", "MM/dd/yyyy")).toBe("03/09/2026");
    expect(relativeDueLabel("2026-03-07", "2026-03-09")).toEqual({ label: "2 days overdue", tone: "danger" });
  });
});

describe("permission rules", () => {
  it("restricts money to owners and authorised managers", () => {
    expect(can({ role: "owner", canViewFinances: true }, "finance.view")).toBe(true);
    expect(can({ role: "manager", canViewFinances: false }, "finance.view")).toBe(false);
    expect(can({ role: "manager", canViewFinances: true }, "finance.manage")).toBe(true);
    expect(can({ role: "employee", canViewFinances: true }, "finance.view")).toBe(false);
    expect(can({ role: "employee", canViewFinances: false }, "customers.manage")).toBe(false);
    expect(can({ role: "manager", canViewFinances: false }, "team.manage")).toBe(false);
  });
});
