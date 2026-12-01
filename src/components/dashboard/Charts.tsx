"use client";

import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatRupiah, formatRupiahCompact } from "@/domain/money";
import type { MonthRow } from "@/domain/finance";
import { namaBulan, tanggalPendek } from "./format";

const MASUK = "#15803d";
const KELUAR = "#b91c1c";
const PROFIT = "#1d4ed8";
const NEG = "#b91c1c";

function Hatch({ id, color }: { id: string; color: string }) {
  return (
    <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="6" height="6" fill={color} fillOpacity="0.15" />
      <rect width="2.5" height="6" fill={color} fillOpacity="0.55" />
    </pattern>
  );
}

function Note({ incompleteBefore, show }: { incompleteBefore: string; show: boolean }) {
  if (!show) return null;
  return <p className="text-xs text-zinc-600">Data belum lengkap sebelum {tanggalPendek(incompleteBefore)}</p>;
}

const rows = (data: MonthRow[]) => data.map((r) => ({ ...r, bulan: namaBulan(r.month) }));
const tick = (v: number) => formatRupiahCompact(v);
const tooltipFmt = (v: unknown) => formatRupiah(Number(v));

export function CashflowChart({ data, incompleteBefore }: { data: MonthRow[]; incompleteBefore: string }) {
  const d = rows(data);
  return (
    <div className="flex flex-col gap-2">
      <div className="h-64 w-full" role="img" aria-label="Grafik kas masuk dan kas keluar per bulan">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={d} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <defs>
              <Hatch id="hatch-masuk" color={MASUK} />
              <Hatch id="hatch-keluar" color={KELUAR} />
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="bulan" tick={{ fontSize: 11 }} />
            <YAxis tickFormatter={tick} tick={{ fontSize: 11 }} width={64} />
            <Tooltip formatter={tooltipFmt} />
            <Legend />
            <Bar dataKey="masuk" name="Kas masuk" fill={MASUK}>
              {d.map((r) => (
                <Cell key={r.month} fill={r.complete ? MASUK : "url(#hatch-masuk)"} />
              ))}
            </Bar>
            <Bar dataKey="keluar" name="Kas keluar" fill={KELUAR}>
              {d.map((r) => (
                <Cell key={r.month} fill={r.complete ? KELUAR : "url(#hatch-keluar)"} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Note incompleteBefore={incompleteBefore} show={data.some((r) => !r.complete)} />
    </div>
  );
}

export function ProfitChart({ data, incompleteBefore }: { data: MonthRow[]; incompleteBefore: string }) {
  const d = rows(data);
  return (
    <div className="flex flex-col gap-2">
      <div className="h-56 w-full" role="img" aria-label="Grafik profit per bulan, basis kas">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={d} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="bulan" tick={{ fontSize: 11 }} />
            <YAxis tickFormatter={tick} tick={{ fontSize: 11 }} width={64} />
            <Tooltip formatter={tooltipFmt} />
            <Bar dataKey="net" name="Profit" fill={PROFIT}>
              {d.map((r) => (
                <Cell key={r.month} fill={r.net < 0 ? NEG : PROFIT} fillOpacity={r.complete ? 1 : 0.3} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Note incompleteBefore={incompleteBefore} show={data.some((r) => !r.complete)} />
    </div>
  );
}
