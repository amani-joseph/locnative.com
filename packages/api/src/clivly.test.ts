import { onWrites, trackWrites, users } from "@locnative/database";
import { drizzle } from "drizzle-orm/pg-proxy";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NOW = new Date().toISOString();
const COLUMN = /"(\w+)"/g;
/** The row as the database holds it, by column name. */
const stored: Record<string, unknown> = {
	id: "u1",
	name: "Ada",
	email: "ada@x.test",
	email_verified: false,
	created_at: NOW,
	updated_at: NOW,
};

// The SDK re-reads each row through its own client before sending it.
const reads = vi.hoisted(() => vi.fn());
vi.mock("@locnative/database", async (original) => {
	const actual = await original<typeof import("@locnative/database")>();
	return { ...actual, createDb: () => drizzle(reads) };
});
vi.mock("@locnative/env/server", () => ({
	serverEnv: { CLIVLY_SECRET_KEY: "sk_test", DATABASE_URL: "postgres://x" },
}));

const pushed = vi.fn();
let work: Promise<void>[] = [];

beforeEach(() => {
	work = [];
	pushed.mockReset();
	reads.mockReset();
	reads.mockImplementation((sql: string) => {
		const columns = [...(sql.split(" from ")[0] ?? "").matchAll(COLUMN)];
		return Promise.resolve({
			rows: [columns.map(([, name]) => stored[String(name)] ?? null)],
		});
	});
	vi.stubGlobal("fetch", (url: string | URL, init?: RequestInit) => {
		pushed(String(url), JSON.parse(String(init?.body ?? "{}")));
		return Promise.resolve(Response.json({}));
	});
});

afterEach(() => {
	onWrites(null);
	vi.unstubAllGlobals();
});

describe("instant push from the API Worker", () => {
	it("sends a sign-up as the contact the scheduled sync would send", async () => {
		const { reportWrites } = await import("./clivly.ts");
		onWrites({ record: reportWrites, waitUntil: (task) => work.push(task) });
		const db = trackWrites(drizzle(() => Promise.resolve({ rows: [["u1"]] })));
		await db
			.insert(users)
			.values({
				id: "u1",
				name: "Ada",
				email: "ada@x.test",
				createdAt: new Date(),
				updatedAt: new Date(),
			})
			.returning({ id: users.id });
		await Promise.all(work);
		const rows = pushed.mock.calls.filter(([, body]) => body.rows);
		expect(rows).toHaveLength(1);
		expect(rows[0]?.[1]).toMatchObject({
			source: "contacts",
			rows: [{ id: "u1", email: "ada@x.test", name: "Ada" }],
		});
	});
});
