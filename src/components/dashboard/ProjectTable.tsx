import Link from "next/link";
import { formatRupiah } from "@/domain/money";
import type { DashboardData } from "@/services/dashboard";
import { statusLabel } from "@/app/(app)/project/badges";

export function ProjectTable({ projects }: { projects: DashboardData["projects"] }) {
  if (projects.length === 0) return <p className="text-sm text-zinc-600">Belum ada project.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[34rem] text-left text-sm">
        <thead className="text-xs text-zinc-600">
          <tr>
            <th className="py-1 pr-3 font-medium">Project</th>
            <th className="py-1 pr-3 font-medium">Status</th>
            <th className="py-1 pr-3 text-right font-medium">Nilai</th>
            <th className="py-1 pr-3 text-right font-medium">Progres</th>
            <th className="py-1 text-right font-medium">Piutang</th>
          </tr>
        </thead>
        <tbody>
          {projects.map((p) => (
            <tr key={p.id} className="border-t border-zinc-100">
              <td className="py-2 pr-3">
                <Link href={`/project/${p.id}`} className="font-medium hover:underline">
                  {p.name}
                </Link>
                <div className="text-xs text-zinc-500">{p.clientName}</div>
              </td>
              <td className="py-2 pr-3">{statusLabel(p.status)}</td>
              <td className="py-2 pr-3 text-right whitespace-nowrap">{formatRupiah(p.contractValue)}</td>
              <td className="py-2 pr-3 text-right">{p.progress}%</td>
              <td className="py-2 text-right whitespace-nowrap">{formatRupiah(p.piutang)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
