import { env, exports } from "cloudflare:workers";
import { beforeAll, expect, it } from "vite-plus/test";
import schema from "../migrations/0001_init.sql?raw";
import { checkRun, closeDay, yardOn } from "../src/index.ts";

const base = "https://play.eldttraining.us/api/";
const today = yardOn(Date.now());
const key = (n: number): string => n.toString(16).padStart(64, "0");
const run = (seconds: number): Array<Array<number>> =>
	Array.from({ length: Math.round(seconds * 20) }, (_, i) => [i * 0.5, 0, 0, 0, 0, 0, 0]);
const send = async (n: number, path: string, body?: unknown): Promise<Response> =>
	exports.default.fetch(base + path, {
		method: body ? "POST" : "GET",
		headers: { authorization: `Bearer ${key(n)}` },
		body: body ? JSON.stringify(body) : undefined,
	});

beforeAll(async () => {
	const sql = schema.replaceAll(/--.*$/gm, "");
	for (const statement of sql.split(";")) {
		if (statement.trim()) {
			await env.DB.prepare(statement).run();
		}
	}
});

it("saves only the best run, after joining, and never exposes emails", async () => {
	const body = { yard: today, t: 30, sub: 0, rec: run(30) };
	expect((await send(1, "run", body)).status).toBe(403);
	expect((await send(1, "join", { name: "Ada", email: "nope" })).status).toBe(400);
	expect((await send(1, "join", { name: "Ada", email: "ada@example.com" })).status).toBe(200);
	expect((await send(1, "run", body)).status).toBe(200);
	expect((await send(1, "run", { ...body, t: 40, rec: run(40) })).status).toBe(200);
	const text = await (await send(1, `board/${today}`)).text();
	expect(text).toContain('"t":30');
	expect(text).not.toContain("ada@example.com");
});

it("rejects runs that jump or don't match their time", () => {
	expect(checkRun(30, run(20))).toBeNull();
	const jump = run(30);
	jump[100] = [999, 0, 0, 0, 0, 0, 0];
	expect(checkRun(30, jump)).toBeNull();
	expect(checkRun(30, run(30))).toHaveLength(600);
});

it("freezes the top 10 when the day closes", async () => {
	for (let i = 2; i < 14; i++) {
		await send(i, "join", { name: `P${i}`, email: `p${i}@example.com` });
		await send(i, "run", { yard: today, t: 30 + i, sub: 0, rec: run(30 + i) });
	}
	await closeDay(Date.now() + 864e5);
	await send(20, "join", { name: "Late", email: "late@example.com" });
	await send(20, "run", { yard: today, t: 12, sub: 0, rec: run(12) });
	const top = await (
		await send(1, `top10/${today}`)
	).json<{ final: boolean; runs: Array<{ name: string; rec: Array<Array<number>> }> }>();
	expect(top.final).toBe(true);
	expect(top.runs).toHaveLength(10);
	expect(top.runs[0]?.name).toBe("Ada");
	expect(top.runs[0]?.rec).toHaveLength(600);
});
