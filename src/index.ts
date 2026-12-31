import { env } from "cloudflare:workers";
import { SCHEMA } from "./schema.ts";

type Pose = [number, number, number, number, number, number, number];
interface RunRow {
	name: string;
	time_ms: number;
	sub: number;
	rec: string;
}

const DAY = 864e5;
/** Yard 1 is 1 January 2026, one yard per day. Must match TODAY in public/index.html. */
export const yardOn = (ms: number): number => Math.floor((ms - Date.UTC(2026, 0, 1)) / DAY) + 1;

const json = (data: unknown, status = 200, cache = "no-store"): Response =>
	Response.json(data, { status, headers: { "cache-control": cache } });
const fail = (message: string, status = 400): Response => json({ error: message }, status);

async function playerId(request: Request): Promise<string | null> {
	const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("authorization") ?? "")?.[1];
	if (!token) {
		return null;
	}
	const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
	return [...new Uint8Array(hash)]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("")
		.slice(0, 32);
}

const cleanName = (v: unknown): string =>
	typeof v === "string" ? v.replaceAll(/\s+/g, " ").trim().slice(0, 18) : "";

/** Returns the replay if it could be a real run of that length, otherwise null. */
export function checkRun(seconds: number, rec: unknown): Array<Pose> | null {
	if (!(seconds > 8 && seconds < 3600) || !Array.isArray(rec)) {
		return null;
	}
	const list: Array<unknown> = rec;
	if (list.length > 2400 || Math.abs(Math.min(seconds * 20, 2400) - list.length) > 6) {
		return null;
	}
	const poses: Array<Pose> = [];
	for (const p of list) {
		if (!Array.isArray(p) || p.length !== 7 || !p.every((n) => Number.isFinite(n))) {
			return null;
		}
		const pose = p as Pose;
		const last = poses.at(-1);
		// top speed is about 33 m/s, so 1.7 m between samples; allow some slack for bumps
		if (last && Math.hypot(pose[0] - last[0], pose[1] - last[1]) > 2.6) {
			return null;
		}
		poses.push(pose);
	}
	return poses;
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
	const text = await request.text();
	if (text.length > 400_000) {
		return null;
	}
	try {
		const body: unknown = JSON.parse(text);
		return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

async function post(path: string, request: Request, now: number): Promise<Response> {
	const id = await playerId(request);
	if (!id) {
		return fail("Missing player key", 401);
	}
	const body = await readBody(request);
	if (!body) {
		return fail("Bad request");
	}

	if (path === "/api/join") {
		const name = cleanName(body.name);
		const email = typeof body.email === "string" ? body.email.trim().slice(0, 120) : "";
		if (!name) {
			return fail("Name is missing");
		}
		if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
			return fail("Email is not valid");
		}
		await env.DB.prepare(
			"INSERT INTO players (id, name, email) VALUES (?1, ?2, ?3) ON CONFLICT (id) DO UPDATE SET name = ?2, email = ?3",
		)
			.bind(id, name, email)
			.run();
		return json({ ok: true });
	}
	if (path === "/api/name") {
		const name = cleanName(body.name);
		if (!name) {
			return fail("Name is missing");
		}
		await env.DB.prepare("UPDATE players SET name = ?2 WHERE id = ?1").bind(id, name).run();
		return json({ ok: true });
	}
	if (path === "/api/run") {
		const { yard, t, sub } = body;
		if (typeof yard !== "number" || !Number.isInteger(yard) || yard < 1 || yard > yardOn(now) + 1) {
			return fail("Unknown yard");
		}
		if (typeof t !== "number" || typeof sub !== "number" || !Number.isInteger(sub)) {
			return fail("Bad run");
		}
		const rec = checkRun(t, body.rec);
		if (!rec) {
			return fail("That run could not be checked", 422);
		}
		const joined = await env.DB.prepare("SELECT 1 FROM players WHERE id = ?1").bind(id).first();
		if (!joined) {
			return fail("Join first", 403);
		}
		await env.DB.prepare(
			`INSERT INTO runs (yard, player_id, time_ms, sub, rec) VALUES (?1, ?2, ?3, ?4, ?5)
			 ON CONFLICT (yard, player_id) DO UPDATE
			 SET time_ms = ?3, sub = ?4, rec = ?5, created_at = CURRENT_TIMESTAMP WHERE ?3 < time_ms`,
		)
			.bind(yard, id, Math.round(t * 1000), sub, JSON.stringify(rec))
			.run();
		return json({ ok: true });
	}
	return fail("Not found", 404);
}

const TOP10 = `SELECT p.name, r.time_ms, r.sub, r.rec FROM runs r JOIN players p ON p.id = r.player_id
	WHERE r.yard = ?1 AND r.rec IS NOT NULL ORDER BY r.time_ms, r.created_at LIMIT 10`;

async function get(path: string, request: Request): Promise<Response> {
	if (path === "/api/me") {
		const id = await playerId(request);
		if (!id) {
			return fail("Missing player key", 401);
		}
		const me = await env.DB.prepare("SELECT name FROM players WHERE id = ?1")
			.bind(id)
			.first<{ name: string }>();
		return json({ id, joined: Boolean(me), name: me?.name ?? "" });
	}
	const board = /^\/api\/board\/(\d{1,6})$/.exec(path);
	if (board) {
		const { results } = await env.DB.prepare(
			`SELECT r.player_id AS id, p.name, r.time_ms / 1000.0 AS t FROM runs r JOIN players p ON p.id = r.player_id
			 WHERE r.yard = ?1 ORDER BY r.time_ms, r.created_at LIMIT 1000`,
		)
			.bind(Number(board[1]))
			.all();
		return json({ rows: results });
	}
	const ghost = /^\/api\/ghost\/(\d{1,6})\/([a-f0-9]{32})$/.exec(path);
	if (ghost) {
		const run = await env.DB.prepare(
			"SELECT time_ms, sub, rec FROM runs WHERE yard = ?1 AND player_id = ?2 AND rec IS NOT NULL",
		)
			.bind(Number(ghost[1]), ghost[2])
			.first<RunRow>();
		return run
			? json({ t: run.time_ms / 1000, sub: run.sub, rec: JSON.parse(run.rec) })
			: fail("Not found", 404);
	}
	const top = /^\/api\/top10\/(\d{1,6})$/.exec(path);
	if (top) {
		const yard = Number(top[1]);
		const saved = await env.DB.prepare(
			"SELECT name, time_ms, sub, rec FROM daily_top10 WHERE yard = ?1 ORDER BY place",
		)
			.bind(yard)
			.all<RunRow>();
		const final = saved.results.length > 0;
		const list = final
			? saved.results
			: (await env.DB.prepare(TOP10).bind(yard).all<RunRow>()).results;
		return json({
			yard,
			final,
			runs: list.map((r, i) => ({
				place: i + 1,
				name: r.name,
				t: r.time_ms / 1000,
				sub: r.sub,
				rec: JSON.parse(r.rec),
			})),
		});
	}
	return fail("Not found", 404);
}

/** Copies a finished day's top 10, then drops old replays nobody needs so the database stays small. */
export async function closeDay(now: number): Promise<void> {
	const yard = yardOn(now) - 1;
	const { results } = await env.DB.prepare(TOP10).bind(yard).all<RunRow>();
	if (results.length) {
		await env.DB.batch(
			results.map((r, i) =>
				env.DB.prepare(
					"INSERT OR IGNORE INTO daily_top10 (yard, place, name, time_ms, sub, rec) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
				).bind(yard, i + 1, r.name, r.time_ms, r.sub, r.rec),
			),
		);
	}
	await env.DB.prepare(
		`UPDATE runs SET rec = NULL WHERE yard < ?1 AND rec IS NOT NULL
		 AND time_ms > (SELECT MIN(time_ms) FROM runs best WHERE best.yard = runs.yard)`,
	)
		.bind(yard - 7)
		.run();
	console.log(`Yard ${yard} closed with ${results.length} saved runs`);
}

let ready: Promise<unknown> | undefined;
/** Creates any missing tables, once per running copy of the Worker. Tries again after a failure. */
async function ensureTables(): Promise<void> {
	ready ??= env.DB.batch(SCHEMA.map((sql) => env.DB.prepare(sql)));
	try {
		await ready;
	} catch (error) {
		ready = undefined;
		throw error;
	}
}

export default {
	async fetch(request): Promise<Response> {
		const { pathname } = new URL(request.url);
		if (!pathname.startsWith("/api/")) {
			return fail("Not found", 404);
		}
		await ensureTables();
		if (request.method === "POST") {
			return post(pathname, request, Date.now());
		}
		if (request.method === "GET") {
			return get(pathname, request);
		}
		return fail("Method not allowed", 405);
	},
	async scheduled(controller): Promise<void> {
		await ensureTables();
		await closeDay(controller.scheduledTime);
	},
} satisfies ExportedHandler;
