import type { ProjectStatus } from "@/db/schema";
import { statusLabel } from "@/app/(app)/project/badges";

const ORDER: ProjectStatus[] = ["berjalan", "tertunda", "prospek", "selesai", "batal"];

export function StatusChips({ counts }: { counts: Record<ProjectStatus, number> }) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Jumlah project per status">
      {ORDER.map((s) => (
        <li key={s} className="rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs">
          {statusLabel(s)} <span className="font-semibold">{counts[s]}</span>
        </li>
      ))}
    </ul>
  );
}
