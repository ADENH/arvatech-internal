import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { auditLog, client } from "@/db/schema";
import { INTERNAL_CLIENT_NAME } from "@/db/seed-defaults";
import { createClient, deleteClient, listClients, updateClient } from "@/services/clients";
import { resetDb, seedProject, testDb } from "../helpers/db";
import { seedUser } from "../helpers/actors";

beforeEach(resetDb);

describe("clients", () => {
  it("viewer can list but not create; editor creates with audit row", async () => {
    const viewer = await seedUser("viewer");
    const editor = await seedUser("editor");
    await expect(createClient(viewer, { name: "PT A", notes: "" }, testDb)).rejects.toMatchObject({ code: "forbidden" });
    const id = await createClient(editor, { name: "PT A", notes: "x" }, testDb);
    const rows = await listClients(viewer, testDb);
    expect(rows.map((r) => r.name)).toContain("PT A");
    const audit = await testDb.select().from(auditLog).where(eq(auditLog.entityId, id));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ entity: "client", action: "create", userId: editor.id });
  });

  it("rejects empty name and duplicate name", async () => {
    const editor = await seedUser("editor");
    await expect(createClient(editor, { name: " ", notes: "" }, testDb)).rejects.toMatchObject({ code: "invalid_input" });
    await createClient(editor, { name: "PT A", notes: "" }, testDb);
    await expect(createClient(editor, { name: "PT A", notes: "" }, testDb)).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("internal client cannot be deleted or renamed", async () => {
    const editor = await seedUser("editor");
    const [internal] = await testDb.select().from(client).where(eq(client.name, INTERNAL_CLIENT_NAME));
    await expect(deleteClient(editor, internal.id, testDb)).rejects.toMatchObject({ code: "client_internal" });
    await expect(updateClient(editor, internal.id, { name: "Lain", notes: "" }, testDb)).rejects.toMatchObject({ code: "client_internal" });
    await updateClient(editor, internal.id, { name: INTERNAL_CLIENT_NAME, notes: "catatan" }, testDb);
  });

  it("client with projects cannot be deleted; unused one can", async () => {
    const editor = await seedUser("editor");
    const id = await createClient(editor, { name: "PT B", notes: "" }, testDb);
    await seedProject({ clientId: id });
    await expect(deleteClient(editor, id, testDb)).rejects.toMatchObject({ code: "client_in_use" });
    const id2 = await createClient(editor, { name: "PT C", notes: "" }, testDb);
    await deleteClient(editor, id2, testDb);
    expect(await testDb.select().from(client).where(eq(client.id, id2))).toHaveLength(0);
  });
});
