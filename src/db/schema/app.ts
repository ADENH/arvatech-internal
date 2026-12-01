import { sql } from "drizzle-orm";
import {
  bigint, boolean, check, date, index, integer, jsonb, pgTable, text, timestamp, unique,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import {
  auditActionEnum, categoryKindEnum, importKindEnum, paymentSchemeEnum, projectJenisEnum, projectStatusEnum,
} from "./enums";

export * from "./enums";

const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());
const rupiah = (name: string) => bigint(name, { mode: "number" });
const createdAt = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull();

export const backupCode = pgTable("backup_code", {
  id: id(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  codeHash: text("code_hash").notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
}, (t) => [index("backup_code_user_idx").on(t.userId)]);

export const client = pgTable("client", {
  id: id(),
  name: text("name").notNull().unique(),
  notes: text("notes").notNull().default(""),
  isInternal: boolean("is_internal").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const importBatch = pgTable("import_batch", {
  id: id(),
  kind: importKindEnum("kind").notNull(),
  createdBy: text("created_by").notNull().references(() => user.id),
  createdAt: createdAt(),
  rowCount: integer("row_count").notNull().default(0),
});

export const project = pgTable("project", {
  id: id(),
  clientId: text("client_id").notNull().references(() => client.id, { onDelete: "restrict" }),
  name: text("name").notNull(),
  jenis: projectJenisEnum("jenis").notNull(),
  status: projectStatusEnum("status").notNull(),
  progress: integer("progress").notNull().default(0),
  startDate: date("start_date", { mode: "string" }),
  targetDate: date("target_date", { mode: "string" }),
  contractValue: rupiah("contract_value").notNull().default(0),
  paymentScheme: paymentSchemeEnum("payment_scheme").notNull(),
  notionUrl: text("notion_url"),
  notes: text("notes").notNull().default(""),
  importBatchId: text("import_batch_id").references(() => importBatch.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("project_progress_range", sql`${t.progress} BETWEEN 0 AND 100`),
  check("project_contract_value_nonneg", sql`${t.contractValue} >= 0`),
  index("project_client_idx").on(t.clientId),
]);

export const termin = pgTable("termin", {
  id: id(),
  projectId: text("project_id").notNull().references(() => project.id, { onDelete: "restrict" }),
  seq: integer("seq").notNull(),
  label: text("label").notNull(),
  amount: rupiah("amount").notNull(),
  dueDate: date("due_date", { mode: "string" }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  unique("termin_project_seq_uq").on(t.projectId, t.seq),
  check("termin_amount_positive", sql`${t.amount} > 0`),
]);

export const category = pgTable("category", {
  id: id(),
  kind: categoryKindEnum("kind").notNull(),
  name: text("name").notNull(),
  active: boolean("active").notNull().default(true),
}, (t) => [unique("category_kind_name_uq").on(t.kind, t.name)]);

export const cashIn = pgTable("cash_in", {
  id: id(),
  date: date("date", { mode: "string" }).notNull(),
  amount: rupiah("amount").notNull(),
  categoryId: text("category_id").notNull().references(() => category.id),
  description: text("description").notNull().default(""),
  projectId: text("project_id").references(() => project.id, { onDelete: "restrict" }),
  terminId: text("termin_id").references(() => termin.id, { onDelete: "restrict" }),
  importBatchId: text("import_batch_id").references(() => importBatch.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("cash_in_amount_positive", sql`${t.amount} > 0`),
  index("cash_in_date_idx").on(t.date),
  index("cash_in_project_idx").on(t.projectId),
  index("cash_in_termin_idx").on(t.terminId),
]);

export const cashOut = pgTable("cash_out", {
  id: id(),
  date: date("date", { mode: "string" }).notNull(),
  amount: rupiah("amount").notNull(),
  categoryId: text("category_id").notNull().references(() => category.id),
  description: text("description").notNull().default(""),
  projectId: text("project_id").references(() => project.id, { onDelete: "restrict" }),
  importBatchId: text("import_batch_id").references(() => importBatch.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("cash_out_amount_positive", sql`${t.amount} > 0`),
  index("cash_out_date_idx").on(t.date),
  index("cash_out_project_idx").on(t.projectId),
]);

export const setting = pgTable("setting", {
  id: integer("id").primaryKey().default(1),
  dataLengkapSejak: date("data_lengkap_sejak", { mode: "string" }).notNull(),
  saldoAwal: rupiah("saldo_awal"),
  importLocked: boolean("import_locked").notNull().default(false),
}, (t) => [check("setting_single_row", sql`${t.id} = 1`)]);

export const auditLog = pgTable("audit_log", {
  id: id(),
  userId: text("user_id").references(() => user.id),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id").notNull(),
  action: auditActionEnum("action").notNull(),
  before: jsonb("before"),
  after: jsonb("after"),
}, (t) => [index("audit_log_entity_idx").on(t.entity, t.entityId)]);
