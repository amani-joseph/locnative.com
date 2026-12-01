import { createDb, type TrackedWrite, teams, users } from "@locnative/database";
import { serverEnv } from "@locnative/env/server";
import { fromDrizzle } from "clivly/drizzle";
import {
	type ClivlySDK,
	createClivlySDK,
	defineClivlyConfig,
	memoryCursorStore,
} from "clivly/sdk";

let cachedSdk: ClivlySDK | null | undefined;

/**
 * The API Worker's Clivly client: it records consent and reports sign-ups and
 * team changes as they commit. Scheduled syncs stay in `apps/web`, whose
 * `clivly.config.ts` must name the same entities.
 *
 * Lazily built so deploy-time validation never needs the secret.
 */
export const getClivly = (): ClivlySDK | null => {
	if (cachedSdk === undefined) {
		const apiKey = serverEnv.CLIVLY_SECRET_KEY;
		cachedSdk = apiKey ? buildSdk(apiKey) : null;
	}
	return cachedSdk;
};

const buildSdk = (apiKey: string): ClivlySDK => {
	const db = createDb(serverEnv.DATABASE_URL);
	return createClivlySDK({
		apiKey,
		// This Worker never syncs, so an in-memory cursor store is enough (and
		// silences the serverless warning).
		cursorStore: memoryCursorStore(),
		entities: defineClivlyConfig({
			entities: {
				contacts: {
					concept: "contact",
					source: "contacts",
					fields: { name: "name", email: "email" },
				},
				companies: {
					concept: "company",
					source: "companies",
					fields: { name: "name" },
				},
			},
		}),
		source: {
			contacts: fromDrizzle(db, users, {
				entity: "contacts",
				cursorField: "updatedAt",
			}),
			companies: fromDrizzle(db, teams, {
				entity: "companies",
				cursorField: "updatedAt",
			}),
		},
	});
};

/** Send committed writes to Clivly. It never fails the request they came from. */
export const reportWrites = async (
	writes: readonly TrackedWrite[]
): Promise<void> => {
	await getClivly()?.tracker.recordWrites(writes);
};
