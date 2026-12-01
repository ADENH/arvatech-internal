import { pgEnum } from "drizzle-orm/pg-core";

export const roleEnum = pgEnum("role", ["viewer", "editor", "admin"]);
export const projectStatusEnum = pgEnum("project_status", ["prospek", "berjalan", "tertunda", "selesai", "batal"]);
export const projectJenisEnum = pgEnum("project_jenis", ["proyek", "maintenance"]);
export const paymentSchemeEnum = pgEnum("payment_scheme", ["lunas_awal", "dp_pelunasan", "termin"]);
export const categoryKindEnum = pgEnum("category_kind", ["masuk", "keluar"]);
export const auditActionEnum = pgEnum("audit_action", ["create", "update", "delete"]);
export const importKindEnum = pgEnum("import_kind", ["kas", "project"]);

export type Role = (typeof roleEnum.enumValues)[number];
export type ProjectStatus = (typeof projectStatusEnum.enumValues)[number];
export type ProjectJenis = (typeof projectJenisEnum.enumValues)[number];
export type PaymentScheme = (typeof paymentSchemeEnum.enumValues)[number];
export type CategoryKind = (typeof categoryKindEnum.enumValues)[number];
export type AuditAction = (typeof auditActionEnum.enumValues)[number];
export type ImportKind = (typeof importKindEnum.enumValues)[number];
