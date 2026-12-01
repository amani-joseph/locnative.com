import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pg-proxy";
import { afterEach, describe, expect, it, vi } from "vitest";
import { teams, users } from "./schema/index.ts";
import { onWrites, type TrackedWrite, trackWrites } from "./tracked.ts";

const NOW = new Date().toISOString();
const row = ["u1", "Ada", "ada@x.test", false, null, NOW, NOW];
const newUser = {
	id: "u1",
	name: "Ada",
	email: "ada@x.test",
	createdAt: new Date(),
	updatedAt: new Date(),
};
const db = (fail = false) =>
	trackWrites(
		drizzle(() =>
			fail
				? Promise.reject(new Error("down"))
				: Promise.resolve({ rows: [row] })
		)
	);

function listen() {
	const seen: TrackedWrite[] = [];
	const waitUntil = vi.fn();
	onWrites({
		record: (writes) => {
			seen.push(...writes);
			return Promise.resolve();
		},
		waitUntil,
	});
	return { seen, waitUntil };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

afterEach(() => onWrites(null));

describe("trackWrites", () => {
	it("reports a sign-up under the name Clivly knows the table by", async () => {
		const { seen, waitUntil } = listen();
		await db().insert(users).values(newUser).returning({ id: users.id });
		await settled();
		expect(seen).toMatchObject([
			{ complete: true, deleted: false, ids: ["u1"], table: "contacts" },
		]);
		expect(waitUntil).toHaveBeenCalled();
	});

	it("reports a deleted team as a deleted company", async () => {
		const { seen } = listen();
		await db().delete(teams).where(eq(teams.id, "t1"));
		await settled();
		expect(seen).toMatchObject([
			{ deleted: true, ids: ["t1"], table: "companies" },
		]);
	});

	it("reports nothing for a write that failed", async () => {
		const { seen } = listen();
		await expect(db(true).insert(users).values(newUser)).rejects.toThrow();
		await settled();
		expect(seen).toEqual([]);
	});

	it("leaves the write alone when reporting fails", async () => {
		onWrites({
			record: () => {
				throw new Error("Clivly is down");
			},
			waitUntil: () => {
				throw new Error("no request");
			},
		});
		const rows = await db()
			.insert(users)
			.values(newUser)
			.returning({ id: users.id });
		expect(rows).toEqual([{ id: "u1" }]);
	});

	it("does nothing until a Worker listens", async () => {
		const rows = await db()
			.insert(users)
			.values(newUser)
			.returning({ id: users.id });
		expect(rows).toEqual([{ id: "u1" }]);
	});
});
