import { parseDateId } from "@/domain/dates";
import { parseRupiah } from "@/domain/money";
import type { PaymentScheme, ProjectJenis, ProjectStatus } from "@/db/schema/enums";
import type { ProjectInput, TerminInput } from "./project";

/** Raw, all-string form values as typed by the user (what the form posts to the server action). */
export type ProjectPayload = {
  id?: string;
  clientId: string;
  name: string;
  jenis: ProjectJenis;
  status: ProjectStatus;
  progress: string;
  startDate: string;
  targetDate: string;
  contractValue: string;
  paymentScheme: PaymentScheme;
  notionUrl: string;
  notes: string;
  termins: { id?: string; label: string; amount: string; dueDate: string }[];
};

const num = (s: string): number => (s.trim() === "" ? NaN : Number(s));
const date = (s: string): string | null => {
  const t = s.trim();
  return t === "" ? null : (parseDateId(t) ?? t); // invalid text is left as-is so the server schema reports it
};

/** Convert form strings to service input. Unparseable numbers become NaN so zod reports them. */
export function toInputs(p: ProjectPayload): { input: ProjectInput; termins: TerminInput[] } {
  return {
    input: {
      clientId: p.clientId,
      name: p.name,
      jenis: p.jenis,
      status: p.status,
      progress: num(p.progress),
      startDate: date(p.startDate),
      targetDate: date(p.targetDate),
      contractValue: parseRupiah(p.contractValue) ?? NaN,
      paymentScheme: p.paymentScheme,
      notionUrl: p.notionUrl.trim() === "" ? null : p.notionUrl.trim(),
      notes: p.notes,
    },
    termins: p.termins.map((t) => ({
      id: t.id,
      label: t.label,
      amount: parseRupiah(t.amount) ?? NaN,
      dueDate: date(t.dueDate) ?? "",
    })),
  };
}
