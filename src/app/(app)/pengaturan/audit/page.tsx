import Link from "next/link";
import { Forbidden, pageActor } from "@/lib/page-auth";
import { AUDIT_PAGE_SIZE, listAudit, listAuditEntities } from "@/services/audit";
import { listUsers } from "@/services/users";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const ACTION_LABEL = { create: "Tambah", update: "Ubah", delete: "Hapus" } as const;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const jakartaParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** `dd MMM yyyy HH:mm` in WIB (Asia/Jakarta). */
function formatWib(d: Date): string {
  const p = Object.fromEntries(jakartaParts.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day} ${MONTHS[Number(p.month) - 1]} ${p.year} ${p.hour}:${p.minute}`;
}

type Json = Record<string, unknown>;
const asObject = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);

function changedKeys(before: unknown, after: unknown): Set<string> {
  const b = asObject(before) ?? {};
  const a = asObject(after) ?? {};
  const out = new Set<string>();
  for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (JSON.stringify(b[k]) !== JSON.stringify(a[k])) out.add(k);
  }
  return out;
}

function JsonBlock({ title, value, changed }: { title: string; value: unknown; changed: Set<string> }) {
  const obj = asObject(value);
  return (
    <div className="min-w-0 flex-1">
      <div className="mb-1 text-xs font-medium text-zinc-600">{title}</div>
      {obj ? (
        <pre className="overflow-x-auto rounded bg-zinc-50 p-2 text-xs">
          {Object.entries(obj).map(([k, v]) => (
            <div key={k} className={changed.has(k) ? "bg-yellow-100" : undefined}>
              {k}: {JSON.stringify(v)}
            </div>
          ))}
        </pre>
      ) : (
        <pre className="rounded bg-zinc-50 p-2 text-xs">{value === null || value === undefined ? "-" : JSON.stringify(value)}</pre>
      )}
    </div>
  );
}

export default async function AuditPage({ searchParams }: PageProps<"/pengaturan/audit">) {
  const actor = await pageActor("admin");
  if (!actor) return <Forbidden />;
  const sp = await searchParams;
  const [entities, users] = await Promise.all([listAuditEntities(actor), listUsers(actor)]);
  const entityParam = one(sp.entity);
  const entity = entityParam && entities.includes(entityParam) ? entityParam : undefined;
  const userParam = one(sp.user);
  const userId = users.find((u) => u.id === userParam)?.id;
  const rawPage = Number(one(sp.page));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;

  const { rows, total } = await listAudit(actor, { entity, userId, page });
  const pages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
  const href = (p: number) => {
    const q = new URLSearchParams();
    if (entity) q.set("entity", entity);
    if (userId) q.set("user", userId);
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return `/pengaturan/audit${s ? `?${s}` : ""}`;
  };
  const sel = "rounded border border-zinc-300 px-2 py-1.5 text-sm";

  return (
    <main className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Log audit</h1>
      <form method="get" className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium">
          Entitas
          <select name="entity" defaultValue={entity ?? ""} className={sel}>
            <option value="">Semua</option>
            {entities.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Pengguna
          <select name="user" defaultValue={userId ?? ""} className={sel}>
            <option value="">Semua</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50">
          Terapkan
        </button>
      </form>

      <p className="text-sm text-zinc-600">{total} entri</p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-200 text-xs text-zinc-600">
              <th className="py-2 pr-3">Waktu (WIB)</th>
              <th className="py-2 pr-3">Pengguna</th>
              <th className="py-2 pr-3">Entitas</th>
              <th className="py-2 pr-3">Aksi</th>
              <th className="py-2">Detail</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const changed = changedKeys(r.before, r.after);
              return (
                <tr key={r.id} className="border-b border-zinc-100 align-top">
                  <td className="whitespace-nowrap py-2 pr-3">{formatWib(r.at)}</td>
                  <td className="py-2 pr-3">{r.userName ?? "Sistem"}</td>
                  <td className="py-2 pr-3">{r.entity}</td>
                  <td className="py-2 pr-3">{ACTION_LABEL[r.action]}</td>
                  <td className="py-2">
                    <details>
                      <summary className="cursor-pointer text-zinc-700">Lihat</summary>
                      <div className="mt-2 flex min-w-80 gap-2">
                        <JsonBlock title="Sebelum" value={r.before} changed={changed} />
                        <JsonBlock title="Sesudah" value={r.after} changed={changed} />
                      </div>
                    </details>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="py-4 text-zinc-600">
                  Tidak ada entri.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <nav className="flex items-center gap-3 text-sm" aria-label="Halaman">
        {page > 1 ? <Link href={href(page - 1)} className="underline">Sebelumnya</Link> : <span className="text-zinc-400">Sebelumnya</span>}
        <span>
          Halaman {page} dari {pages}
        </span>
        {page < pages ? <Link href={href(page + 1)} className="underline">Berikutnya</Link> : <span className="text-zinc-400">Berikutnya</span>}
      </nav>
    </main>
  );
}
