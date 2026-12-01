import type { DB, Tx } from "./client";
import { category, client, setting, type CategoryKind } from "./schema";
import { INTERNAL_CLIENT_NAME } from "./internal-client";

const KELUAR = ["Gaji", "Server & Hosting", "Domain", "Tools/Langganan", "Operasional", "Pajak", "Lain-lain"];
const MASUK = ["Pembayaran Project", "Maintenance", "Lain-lain"];

export { INTERNAL_CLIENT_NAME };

/** Idempotent: inserts default categories, the internal client and the settings row if missing. */
export async function seedDefaults(db: DB | Tx): Promise<void> {
  const cats: { kind: CategoryKind; name: string }[] = [
    ...KELUAR.map((name) => ({ kind: "keluar" as const, name })),
    ...MASUK.map((name) => ({ kind: "masuk" as const, name })),
  ];
  await db.insert(category).values(cats).onConflictDoNothing({ target: [category.kind, category.name] });
  await db.insert(client).values({ name: INTERNAL_CLIENT_NAME, isInternal: true }).onConflictDoNothing({ target: client.name });
  await db.insert(setting).values({ id: 1, dataLengkapSejak: "2026-01-01" }).onConflictDoNothing({ target: setting.id });
}
