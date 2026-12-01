import type { TerminStatus } from "@/domain/finance";
import type { PaymentScheme, ProjectJenis, ProjectStatus } from "@/db/schema/enums";
import { JENIS_OPTIONS, SCHEME_OPTIONS, STATUS_OPTIONS } from "@/lib/validation/project";

export const statusLabel = (s: ProjectStatus) => STATUS_OPTIONS.find((o) => o.value === s)?.label ?? s;
export const jenisLabel = (j: ProjectJenis) => JENIS_OPTIONS.find((o) => o.value === j)?.label ?? j;
export const schemeLabel = (s: PaymentScheme) => SCHEME_OPTIONS.find((o) => o.value === s)?.label ?? s;

const TERMIN: Record<TerminStatus, { label: string; cls: string }> = {
  lunas: { label: "Lunas", cls: "bg-green-100 text-green-800" },
  sebagian: { label: "Sebagian", cls: "bg-amber-100 text-amber-800" },
  belum: { label: "Belum", cls: "bg-zinc-100 text-zinc-700" },
  telat: { label: "Telat", cls: "bg-red-100 text-red-800" },
};

export function TerminBadge({ status }: { status: TerminStatus }) {
  const b = TERMIN[status];
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${b.cls}`}>{b.label}</span>;
}
