import { eq } from "drizzle-orm";
import { db, type DB } from "@/db/client";
import { setting } from "@/db/schema";
import { assertRole, type Actor } from "@/lib/auth/actor";
import { fieldErrors } from "@/lib/validation/project";
import { settingsPatchSchema, type SettingsPatch } from "@/lib/validation/admin";
import { withWrite } from "./audit";
import { DomainError } from "./errors";

export type { SettingsPatch } from "@/lib/validation/admin";
export type Settings = { dataLengkapSejak: string; saldoAwal: number | null; importLocked: boolean };

export async function getSettings(actor: Actor, database: DB = db): Promise<Settings> {
  assertRole(actor, "admin");
  const [row] = await database.select().from(setting).where(eq(setting.id, 1));
  if (!row) throw new DomainError("not_found");
  return { dataLengkapSejak: row.dataLengkapSejak, saldoAwal: row.saldoAwal, importLocked: row.importLocked };
}

/** `importLocked` only ever goes false → true ("mulai dipakai"); asking for false once locked is refused. */
export async function updateSettings(actor: Actor, patch: SettingsPatch, database: DB = db): Promise<void> {
  await withWrite(
    actor,
    "admin",
    async (tx, audit) => {
      const r = settingsPatchSchema.safeParse(patch);
      if (!r.success) throw new DomainError("invalid_input", fieldErrors(r.error));
      const data = r.data;
      const [before] = await tx.select().from(setting).where(eq(setting.id, 1)).for("update");
      if (!before) throw new DomainError("not_found");
      if (data.importLocked === false && before.importLocked) throw new DomainError("import_locked");

      const next = {
        dataLengkapSejak: data.dataLengkapSejak ?? before.dataLengkapSejak,
        saldoAwal: data.saldoAwal === undefined ? before.saldoAwal : data.saldoAwal,
        importLocked: data.importLocked ?? before.importLocked,
      };
      if (
        next.dataLengkapSejak === before.dataLengkapSejak &&
        next.saldoAwal === before.saldoAwal &&
        next.importLocked === before.importLocked
      ) {
        return;
      }
      const [after] = await tx.update(setting).set(next).where(eq(setting.id, 1)).returning();
      await audit({ entity: "setting", entityId: "1", action: "update", before, after });
    },
    database,
  );
}
