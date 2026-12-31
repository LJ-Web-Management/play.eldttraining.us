#!/usr/bin/env node
/* Films one of the daily videos.
   node tools/render.mjs <map|new|top10|win> [--yard 364] [--base https://play.eldttraining.us]
     [--out out] [--fps 30] [--scale 1] [--from 0] [--to 99] [--hide 2,5] [--sound mix.wav] [--info 1]
   Needs ffmpeg, and: npm install --no-save playwright && npx playwright install chromium
   --hide swaps the names at those places for "Mystery driver". Also writes <name>.json: length, landmarks and timed voice lines;
   --info 1 writes only that. tools/daily.py runs all of this for the daily posts. */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const [kind, ...rest] = process.argv.slice(2);
if (!["map", "new", "top10", "win"].includes(kind)) {
	console.error("Say which video: map, new, top10 or win");
	process.exit(1);
}
const opt = {};
for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, "")] = rest[i + 1];
const base = (opt.base || "https://play.eldttraining.us").replace(/\/$/, "");
const fps = +(opt.fps || 30);
const scale = +(opt.scale || 1);
const yard = +opt.yard || 0;
// reels are 9:16, feed posts are 4:5
const [w, h] = (kind === "new" || kind === "win" ? [1080, 1350] : [1080, 1920]).map(
	(v) => 2 * Math.round((v * scale) / 2),
);

const { chromium } = await import(process.env.PLAYWRIGHT || "playwright");
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({
	proxy: proxy ? { server: proxy, bypass: "127.0.0.1,localhost" } : undefined,
	executablePath: process.env.CHROMIUM || undefined,
	args: ["--enable-webgl", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({
	viewport: { width: Math.round(w / 2), height: Math.round(h / 2) },
	deviceScaleFactor: 2,
});
page.on("pageerror", (e) => console.error("Page error:", e.message));
if (process.env.THREE_FILE)
	await page.route("**/three@*/**", (r) =>
		r.fulfill({ path: process.env.THREE_FILE, contentType: "text/javascript" }),
	);
await page.goto(
	`${base}/?film&show=${kind}${yard ? `&yard=${yard}` : ""}${opt.hide ? `&hide=${opt.hide}` : ""}`,
);
await page.waitForFunction(() => window.__fly, null, { timeout: 90000 });
const info = await page.evaluate(() => ({
	error: __fly.error,
	total: __fly.total,
	marks: __fly.marks,
	info: __fly.info,
}));
if (info.error) {
	console.error(info.error);
	process.exit(1);
}
const dir = opt.out || "out";
mkdirSync(dir, { recursive: true });
const name = `${dir}/${kind}${yard ? `-${yard}` : ""}`;

const OPEN = "It's race day at Backhaul!";
const CLOSE = "Play free, at play dot E L D T training dot U S!";
const pick = (list, i) => list[i % list.length];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const lines = [];
if (kind === "top10") {
	const { runs, yard: seed } = info.info;
	const n = runs.length;
	lines.push([
		0.3,
		n > 1
			? `${OPEN} Here are tonight's top ${n} runs!`
			: n
				? `${OPEN} One driver to beat tonight!`
				: `${OPEN} Nobody has parked this one yet!`,
	]);
	info.marks.forEach((m, i) => {
		const close = m.second && m.gap < 1;
		if (m.spot === "finish") {
			if (n)
				lines.push([
					m.at,
					`${m.first} backs it in! ${m.time.toFixed(2)} seconds!${m.second ? ` Just ${m.gap.toFixed(2)} ahead of ${m.second}!` : ""}`,
					true,
				]);
			else lines.push([m.at - 2, "And that's how you park it! Number one is wide open!", true]);
		} else if (!n)
			lines.push([
				m.at,
				pick([`Over ${m.spot}!`, `Here comes ${m.spot}!`, `Watch out for ${m.spot}!`], i + seed),
			]);
		else if (m.spot === "the yard")
			lines.push([m.at, `Into the yard! ${m.first} gets there first!`]);
		else
			lines.push([
				m.at,
				pick(
					[
						`They just passed ${m.spot}! ${m.first} is out front!`,
						`${m.first} flies past ${m.spot} first!`,
						`${cap(m.spot)}! ${m.first} is leading!`,
					],
					i + seed,
				) + (close ? ` ${m.second} is right there!` : ""),
			]);
	});
	if (n) lines.push([info.total - 5.4, `Think you can beat that? ${CLOSE}`, true]);
}
// about 15 characters a second: landmark calls that would talk over another line are dropped
const kept = [];
const free = () => (kept.length ? kept.at(-1)[0] + kept.at(-1)[1].length / 15 + 0.2 : 0);
for (const l of lines) {
	if (l[0] < free()) {
		if (!l[2]) continue;
		while (kept.length > 1 && !kept.at(-1)[2] && l[0] < free()) kept.pop();
		l[0] = Math.max(l[0], free());
	}
	kept.push(l);
}
writeFileSync(
	`${name}.json`,
	JSON.stringify(
		{ total: info.total, ...info.info, say: kept.map(([t, s]) => [Math.round(t * 10) / 10, s]) },
		null,
		1,
	),
);
if (opt.info) {
	await browser.close();
	process.exit(0);
}

const from = +(opt.from || 0);
const to = Math.min(+(opt.to || 1e9), info.total);
const args = [
	"-y",
	"-loglevel",
	"error",
	"-f",
	"image2pipe",
	"-framerate",
	String(fps),
	"-c:v",
	"mjpeg",
	"-i",
	"-",
];
if (opt.sound)
	args.push("-i", opt.sound, "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "192k");
args.push(
	"-t",
	String(to - from),
	"-vf",
	`scale=${w}:${h}`,
	"-c:v",
	"libx264",
	"-pix_fmt",
	"yuv420p",
	"-crf",
	"19",
	"-movflags",
	"+faststart",
	`${name}.mp4`,
);
const ff = spawn("ffmpeg", args, { stdio: ["pipe", "inherit", "inherit"] });
const count = Math.round((to - from) * fps);
for (let i = 0; i < count; i++) {
	await page.evaluate((t) => __fly.frame(t), from + i / fps);
	const shot = await page.screenshot({ type: "jpeg", quality: 92 });
	if (!ff.stdin.write(shot)) await new Promise((r) => ff.stdin.once("drain", r));
	if (i % fps === 0) console.log(`${i}/${count} frames`);
}
ff.stdin.end();
await new Promise((r) => ff.on("close", r));
await browser.close();
console.log(`Saved ${name}.mp4`);
