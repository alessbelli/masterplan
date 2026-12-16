import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import app from "../src/index";
import { MIGRATIONS } from "../src/migrations";

describe("/health", () => {
  it("lists every migration in migrations/", () => {
    expect([...MIGRATIONS]).toEqual(env.TEST_MIGRATIONS.map((m) => m.name));
  });

  it("is ok when every migration is applied", async () => {
    const res = await app.request("/health", {}, env);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, migrations: MIGRATIONS.length });
  });

  it("returns 503 naming the migration a deploy skipped", async () => {
    const last = MIGRATIONS[MIGRATIONS.length - 1];
    await env.DB.prepare("DELETE FROM d1_migrations WHERE name = ?").bind(last).run();
    const res = await app.request("/health", {}, env);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false, error: "migrations_pending", missing: [last] });
  });
});

describe("/client-error", () => {
  it("accepts a beacon and answers 204", async () => {
    const res = await app.request(
      "/client-error",
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: "boom", line: 3 }) },
      env,
    );
    expect(res.status).toBe(204);
  });

  it("tolerates a body that isn't JSON", async () => {
    const res = await app.request("/client-error", { method: "POST", body: "nope" }, env);
    expect(res.status).toBe(204);
  });
});
