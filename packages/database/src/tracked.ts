import { trackDrizzle } from "clivly/drizzle";

type TrackedSDK = NonNullable<
	NonNullable<Parameters<typeof trackDrizzle>[1]>["clivly"]
>;
export type TrackedWrite = Parameters<
	TrackedSDK["tracker"]["recordWrites"]
>[0][number];

interface WriteListener {
	record(writes: readonly TrackedWrite[]): Promise<void>;
	/** Keeps the Worker alive until the report is sent. */
	waitUntil(work: Promise<void>): void;
}

/**
 * Clivly matches a write to an entity by table name, and Locnative's entities
 * are named after what they mean (see `clivly.config.ts`), not their tables.
 */
const CLIVLY_SOURCES: Record<string, string> = {
	teams: "companies",
	user: "contacts",
};

let listener: WriteListener | null = null;

/**
 * Where committed writes are reported. Set once by the Worker's entry file;
 * scripts and tests leave it unset and report nothing.
 */
export function onWrites(next: WriteListener | null): void {
	listener = next;
}

const bridge: TrackedSDK = {
	tracker: {
		noteDatabaseActivity: () => undefined,
		recordWrites: async (writes) => {
			const known = writes.flatMap((write) => {
				const table = CLIVLY_SOURCES[write.table];
				return table ? [{ ...write, table }] : [];
			});
			if (known.length > 0) {
				await listener?.record(known);
			}
		},
	},
};

/** Tell Clivly about each committed write to a table it syncs. */
export function trackWrites<DB extends object>(db: DB): DB {
	return trackDrizzle(db, {
		clivly: bridge,
		waitUntil: (work) => listener?.waitUntil(work),
	});
}
