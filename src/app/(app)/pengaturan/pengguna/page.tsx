import { Forbidden, pageActor } from "@/lib/page-auth";
import { listUsers } from "@/services/users";
import { NewUserForm, UserRow } from "./user-manager";

export default async function PenggunaPage() {
  const actor = await pageActor("admin");
  if (!actor) return <Forbidden />;
  const users = await listUsers(actor);
  return (
    <main className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Pengguna & peran</h1>
      <NewUserForm />
      <ul className="flex max-w-4xl flex-col divide-y divide-zinc-100">
        {users.map((u) => (
          <UserRow key={u.id} user={u} isSelf={u.id === actor.id} />
        ))}
      </ul>
    </main>
  );
}
