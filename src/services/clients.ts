import { count, eq } from "drizzle-orm";
import { db, type DB } from "@/db/client";
import { client, project } from "@/db/schema";
import { assertRole, type Actor } from "@/lib/auth/actor";
import { clientInputSchema, fieldErrors } from "@/lib/validation/project";
import { withWrite } from "./audit";
import { DomainError } from "./errors";

export type ClientInput = { name: string; notes: string };
export type ClientRow = { id: string; name: string; notes: string; isInternal: boolean; projectCount: number };

function parse(input: ClientInput): ClientInput {
  const r = clientInputSchema.safeParse(input);
  if (!r.success) throw new DomainError("invalid_input", fieldErrors(r.error));
  return r.data;
}

export async function listClients(actor: Actor, database: DB = db): Promise<ClientRow[]> {
  assertRole(actor, "viewer");
  return database
    .select({
      id: client.id,
      name: client.name,
      notes: client.notes,
      isInternal: client.isInternal,
      projectCount: count(project.id),
    })
    .from(client)
    .leftJoin(project, eq(project.clientId, client.id))
    .groupBy(client.id)
    .orderBy(client.name);
}

export async function createClient(actor: Actor, input: ClientInput, database: DB = db): Promise<string> {
  return withWrite(
    actor,
    "editor",
    async (tx, audit) => {
      const data = parse(input);
      const [dup] = await tx.select({ id: client.id }).from(client).where(eq(client.name, data.name));
      if (dup) throw new DomainError("invalid_input", { name: "Nama klien sudah dipakai" });
      const [row] = await tx.insert(client).values(data).returning();
      await audit({ entity: "client", entityId: row.id, action: "create", before: null, after: data });
      return row.id;
    },
    database,
  );
}

export async function updateClient(actor: Actor, id: string, input: ClientInput, database: DB = db): Promise<void> {
  await withWrite(
    actor,
    "editor",
    async (tx, audit) => {
      const data = parse(input);
      const [before] = await tx.select().from(client).where(eq(client.id, id));
      if (!before) throw new DomainError("not_found");
      if (before.isInternal && data.name !== before.name) throw new DomainError("client_internal");
      if (data.name !== before.name) {
        const [dup] = await tx.select({ id: client.id }).from(client).where(eq(client.name, data.name));
        if (dup) throw new DomainError("invalid_input", { name: "Nama klien sudah dipakai" });
      }
      await tx.update(client).set(data).where(eq(client.id, id));
      await audit({
        entity: "client",
        entityId: id,
        action: "update",
        before: { name: before.name, notes: before.notes },
        after: data,
      });
    },
    database,
  );
}

export async function deleteClient(actor: Actor, id: string, database: DB = db): Promise<void> {
  await withWrite(
    actor,
    "editor",
    async (tx, audit) => {
      const [before] = await tx.select().from(client).where(eq(client.id, id));
      if (!before) throw new DomainError("not_found");
      if (before.isInternal) throw new DomainError("client_internal");
      const [{ n }] = await tx.select({ n: count() }).from(project).where(eq(project.clientId, id));
      if (n > 0) throw new DomainError("client_in_use");
      await tx.delete(client).where(eq(client.id, id));
      await audit({
        entity: "client",
        entityId: id,
        action: "delete",
        before: { name: before.name, notes: before.notes },
        after: null,
      });
    },
    database,
  );
}
