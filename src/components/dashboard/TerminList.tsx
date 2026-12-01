import Link from "next/link";
import { formatRupiah } from "@/domain/money";
import type { DashboardData } from "@/services/dashboard";
import { TerminBadge } from "@/app/(app)/project/badges";
import { tanggalPendek } from "./format";

export function TerminList({ items }: { items: DashboardData["terminPerhatian"] }) {
  if (items.length === 0) {
    return <p className="text-sm text-zinc-600">Tidak ada termin yang telat atau jatuh tempo dalam 30 hari.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] text-left text-sm">
        <thead className="text-xs text-zinc-600">
          <tr>
            <th className="py-1 pr-3 font-medium">Project / termin</th>
            <th className="py-1 pr-3 font-medium">Jatuh tempo</th>
            <th className="py-1 pr-3 text-right font-medium">Sisa</th>
            <th className="py-1 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {items.map((t) => (
            <tr key={t.terminId} className="border-t border-zinc-100">
              <td className="py-2 pr-3">
                <Link href={`/project/${t.projectId}`} className="font-medium hover:underline">
                  {t.projectName}
                </Link>
                <div className="text-xs text-zinc-500">
                  {t.label} · {t.clientName}
                </div>
              </td>
              <td className="py-2 pr-3 whitespace-nowrap">{tanggalPendek(t.dueDate)}</td>
              <td className="py-2 pr-3 text-right whitespace-nowrap">{formatRupiah(t.sisa)}</td>
              <td className="py-2">
                {t.status === "telat" ? (
                  <TerminBadge status="telat" />
                ) : (
                  <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Jatuh tempo</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
