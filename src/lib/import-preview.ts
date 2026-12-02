import Papa from "papaparse";
import { z } from "zod";
import type { CategoryKind, ProjectStatus } from "@/db/schema/enums";
import { INTERNAL_CLIENT_NAME } from "@/db/internal-client";
import { looksMonthFirst, monthKey, parseDateLoose } from "@/domain/dates";
import { parseRupiah } from "@/domain/money";
import { DomainError } from "@/services/errors";
import { cashInSchema, cashOutSchema, type CashInInput, type CashOutInput } from "@/lib/validation/cash";
import { clientInputSchema, projectInputSchema, type ProjectInput } from "@/lib/validation/project";

/**
 * Pure CSV parsing and preview logic for the one-time import. No database access, so the browser can use it
 * for the column dropdowns; the server re-runs it from the raw text on every preview and commit.
 */

export const MAX_CSV_BYTES = 2 * 1024 * 1024;
export const MAX_CSV_ROWS = 5000;

export type RowResult<T> =
  | { row: number; ok: true; value: T; warning?: string }
  | { row: number; ok: false; error: string };

export type CsvTable = {
  /** Non-empty header names, trimmed, first occurrence only. */
  headers: string[];
  /** `row` is the 1-based record number counting the header as record 1 (equals the line number unless a field spans lines). */
  records: { row: number; cells: Record<string, string>; error?: string }[];
};

export function parseCsv(csv: string): CsvTable {
  if (typeof csv !== "string") throw new DomainError("invalid_csv");
  // A character is at least one byte, so this cheap check never lets an oversized file through to the parser.
  if (csv.length > MAX_CSV_BYTES || new TextEncoder().encode(csv).length > MAX_CSV_BYTES) {
    throw new DomainError("file_too_large");
  }
  const text = csv.charCodeAt(0) === 0xfeff ? csv.slice(1) : csv;
  const parsed = Papa.parse<string[]>(text, { delimiter: "", skipEmptyLines: false });
  if (parsed.errors.some((e) => e.type === "Quotes")) throw new DomainError("invalid_csv");
  const data = parsed.data;
  if (!data.length || !data[0].some((h) => h.trim() !== "")) throw new DomainError("invalid_csv");

  const names = data[0].map((h) => h.trim());
  const headers = [...new Set(names.filter((h) => h !== ""))];
  const records: CsvTable["records"] = [];
  for (let i = 1; i < data.length; i++) {
    const line = data[i];
    if (line.every((c) => c.trim() === "")) continue; // blank rows are skipped but keep their number
    if (records.length >= MAX_CSV_ROWS) throw new DomainError("file_too_large");
    const cells: Record<string, string> = {};
    names.forEach((n, col) => {
      if (n !== "" && !(n in cells)) cells[n] = (line[col] ?? "").trim();
    });
    const extra = line.slice(names.length).some((c) => c.trim() !== "");
    records.push({
      row: i + 1,
      cells,
      ...(extra ? { error: `Jumlah kolom (${line.length}) tidak sama dengan header (${names.length})` } : {}),
    });
  }
  return { headers, records };
}

const col = z.string().trim().min(1, "Kolom wajib dipilih");
const optCol = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

export const kasMappingSchema = z.object({
  date: col,
  amount: col,
  description: col,
  category: optCol,
  kindColumn: optCol,
  kindValues: z.object({ masuk: z.string(), keluar: z.string() }).optional(),
  defaultKind: z.enum(["masuk", "keluar"]),
  defaultCategoryId: z.string().min(1, "Kategori default wajib dipilih"),
  defaultKeluarCategoryId: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined)),
});
/**
 * `defaultKind` is the kind of a positive amount when there is no kind column (a negative amount then becomes the
 * opposite kind, with its absolute value). `defaultCategoryId` is the fallback masuk category and
 * `defaultKeluarCategoryId` the fallback keluar category (an extension of the brief's mapping).
 */
export type KasMapping = {
  date: string;
  amount: string;
  description: string;
  category?: string;
  kindColumn?: string;
  kindValues?: { masuk: string; keluar: string };
  defaultKind: CategoryKind;
  defaultCategoryId: string;
  defaultKeluarCategoryId?: string;
};

export const projectMappingSchema = z.object({
  name: col,
  client: optCol,
  status: optCol,
  statusValues: z.record(z.string(), z.enum(["prospek", "berjalan", "tertunda", "selesai", "batal"])).optional(),
  startDate: optCol,
  notionUrl: optCol,
});
export type ProjectMapping = {
  name: string;
  client?: string;
  status?: string;
  statusValues?: Record<string, ProjectStatus>;
  startDate?: string;
  notionUrl?: string;
};

export type CategoryRef = { id: string; kind: CategoryKind; name: string; active: boolean };
export type KasValue = (CashInInput | CashOutInput) & { kind: CategoryKind };
export type ProjectValue = ProjectInput & { clientName: string };
export type KasPreview = {
  rows: RowResult<KasValue>[];
  monthly: { month: string; masuk: number; keluar: number }[];
};

function invalid(fields: Record<string, string>): never {
  throw new DomainError("invalid_input", fields);
}

function requireColumns(table: CsvTable, cols: Record<string, string | undefined>) {
  const missing: Record<string, string> = {};
  for (const [field, name] of Object.entries(cols)) {
    if (name !== undefined && !table.headers.includes(name)) missing[field] = `Kolom "${name}" tidak ada di file`;
  }
  if (Object.keys(missing).length) invalid(missing);
}

/**
 * File-level guard: if any value in the date column is only valid as month/day (US order), the column is M/D
 * and its small-day values (e.g. 03/04) would be read with day and month swapped. Refuse the whole file.
 */
function rejectMonthFirst(table: CsvTable, column: string | undefined) {
  if (column === undefined) return;
  if (table.records.some((r) => looksMonthFirst(r.cells[column] ?? ""))) throw new DomainError("date_month_first");
}

// A Notion relation exports as "Name (https://www.notion.so/Name-<id>)"; several are joined with ", ".
const NOTION_LINK = /\s*\(https?:\/\/(?:www\.)?notion\.so\/[^)\s]*\)/gi;
const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Clean a client cell: drop Notion relation links and collapse whitespace. When the cell holds several
 * relations, the first is the client and the rest are returned in `dropped`. A cell without a Notion link is a
 * plain name, so a comma in it (e.g. "PT Maju, Tbk") is kept.
 */
export function cleanClientCell(raw: string): { name: string; dropped: string[] } {
  if (!raw.match(NOTION_LINK)) return { name: collapse(raw), dropped: [] };
  const names = raw
    .split(NOTION_LINK)
    .map((part) => collapse(part.replace(/^\s*,/, "")))
    .filter((part) => part !== "");
  return { name: names[0] ?? "", dropped: names.slice(1) };
}

function firstIssue(err: z.ZodError): string {
  return err.issues[0]?.message ?? "Data tidak valid";
}

function parseMapping<T>(schema: z.ZodType<T>, mapping: unknown): T {
  const r = schema.safeParse(mapping);
  if (r.success) return r.data;
  const fields: Record<string, string> = {};
  for (const i of r.error.issues) {
    const key = i.path.join(".") || "_";
    if (!(key in fields)) fields[key] = i.message;
  }
  return invalid(fields);
}

const lower = (s: string) => s.trim().toLowerCase();

export function previewKas(csv: string, rawMapping: KasMapping, categories: CategoryRef[] = []): KasPreview {
  const m = parseMapping(kasMappingSchema, rawMapping);
  if (m.kindColumn && !m.kindValues) invalid({ kindValues: "Isi nilai jenis untuk masuk dan keluar" });
  const table = parseCsv(csv);
  requireColumns(table, { date: m.date, amount: m.amount, description: m.description, category: m.category, kindColumn: m.kindColumn });
  rejectMonthFirst(table, m.date);

  const masukWord = m.kindValues ? lower(m.kindValues.masuk) : "";
  const keluarWord = m.kindValues ? lower(m.kindValues.keluar) : "";
  if (m.kindColumn && (masukWord === "" || keluarWord === "" || masukWord === keluarWord)) {
    invalid({ kindValues: "Nilai jenis masuk dan keluar harus diisi dan berbeda" });
  }

  const rows: RowResult<KasValue>[] = [];
  const monthly = new Map<string, { masuk: number; keluar: number }>();

  for (const { row, cells, error: shape } of table.records) {
    const err = (error: string) => rows.push({ row, ok: false, error });
    if (shape) {
      err(shape);
      continue;
    }
    const date = parseDateLoose(cells[m.date]);
    if (date === null) {
      err(`Tanggal tidak valid: "${cells[m.date]}"`);
      continue;
    }
    const signed = parseRupiah(cells[m.amount]);
    if (signed === null) {
      err(`Jumlah tidak valid: "${cells[m.amount]}"`);
      continue;
    }

    let kind: CategoryKind;
    if (m.kindColumn) {
      const v = lower(cells[m.kindColumn]);
      if (v === masukWord) kind = "masuk";
      else if (v === keluarWord) kind = "keluar";
      else {
        err(`Jenis tidak dikenali: "${cells[m.kindColumn]}"`);
        continue;
      }
      if (signed < 0) {
        err("Jumlah negatif tidak boleh dipakai bersama kolom jenis");
        continue;
      }
    } else if (signed < 0) {
      kind = m.defaultKind === "masuk" ? "keluar" : "masuk";
    } else {
      kind = m.defaultKind;
    }
    const amount = Math.abs(signed);

    const fallback = kind === "masuk" ? m.defaultCategoryId : m.defaultKeluarCategoryId;
    if (!fallback) {
      err(`Kategori default untuk ${kind} belum dipilih`);
      continue;
    }
    let categoryId = fallback;
    let warning: string | undefined;
    const name = m.category ? cells[m.category] : "";
    if (name !== "") {
      const hit = categories.find((c) => c.kind === kind && c.active && lower(c.name) === lower(name));
      if (hit) categoryId = hit.id;
      else warning = `Kategori "${name}" tidak ditemukan untuk ${kind}, pakai kategori default`;
    }

    const base = { date, amount, categoryId, description: cells[m.description], projectId: null };
    const r =
      kind === "masuk"
        ? cashInSchema.safeParse({ ...base, terminId: null })
        : cashOutSchema.safeParse(base);
    if (!r.success) {
      err(firstIssue(r.error));
      continue;
    }
    rows.push({ row, ok: true, value: { ...r.data, kind } as KasValue, ...(warning ? { warning } : {}) });
    const bucket = monthly.get(monthKey(date)) ?? { masuk: 0, keluar: 0 };
    bucket[kind] += amount;
    monthly.set(monthKey(date), bucket);
  }

  return {
    rows,
    monthly: [...monthly.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([month, v]) => ({ month, ...v })),
  };
}

export function previewProjects(csv: string, rawMapping: ProjectMapping): RowResult<ProjectValue>[] {
  const m = parseMapping(projectMappingSchema, rawMapping);
  const table = parseCsv(csv);
  requireColumns(table, { name: m.name, client: m.client, status: m.status, startDate: m.startDate, notionUrl: m.notionUrl });
  rejectMonthFirst(table, m.startDate);

  const statusMap = new Map<string, ProjectStatus>();
  for (const [k, v] of Object.entries(m.statusValues ?? {})) statusMap.set(lower(k), v);

  const out: RowResult<ProjectValue>[] = [];
  for (const { row, cells, error: shape } of table.records) {
    const err = (error: string) => out.push({ row, ok: false, error });
    if (shape) {
      err(shape);
      continue;
    }
    const warnings: string[] = [];

    const cleaned = cleanClientCell(m.client ? cells[m.client] : "");
    let clientName = cleaned.name;
    if (cleaned.dropped.length) {
      warnings.push(`Klien berisi ${cleaned.dropped.length + 1} relasi, pakai "${clientName}" (diabaikan: ${cleaned.dropped.join(", ")})`);
    }
    if (clientName === "") {
      clientName = INTERNAL_CLIENT_NAME;
      if (m.client) warnings.push(`Klien kosong, pakai "${INTERNAL_CLIENT_NAME}"`);
    }
    const c = clientInputSchema.safeParse({ name: clientName, notes: "" });
    if (!c.success) {
      err(`Klien: ${firstIssue(c.error)}`);
      continue;
    }

    let status: ProjectStatus = "berjalan";
    if (m.status) {
      const raw = cells[m.status];
      const hit = statusMap.get(lower(raw));
      if (hit) status = hit;
      else warnings.push(`Status "${raw}" tidak dipetakan, pakai "berjalan"`);
    }

    let startDate: string | null = null;
    if (m.startDate && cells[m.startDate] !== "") {
      startDate = parseDateLoose(cells[m.startDate]);
      if (startDate === null) {
        err(`Tanggal mulai tidak valid: "${cells[m.startDate]}"`);
        continue;
      }
    }
    const notionUrl = m.notionUrl && cells[m.notionUrl] !== "" ? cells[m.notionUrl] : null;

    const r = projectInputSchema.safeParse({
      clientId: "pending", name: cells[m.name], jenis: "proyek", status, progress: 0, startDate, targetDate: null,
      contractValue: 0, paymentScheme: "termin", notionUrl, notes: "",
    });
    if (!r.success) {
      err(firstIssue(r.error));
      continue;
    }
    out.push({
      row, ok: true, value: { ...r.data, clientId: "", clientName: c.data.name },
      ...(warnings.length ? { warning: warnings.join("; ") } : {}),
    });
  }
  return out;
}
