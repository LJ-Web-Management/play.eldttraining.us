#!/usr/bin/env node
/* Films one of the daily videos.
   node tools/render.mjs <map|new|top10|win> [--yard 364] [--base https://play.eldttraining.us]
     [--out out] [--fps 30] [--scale 1] [--from 0] [--to 99] [--music song.mp3] [--voice voice.mp3]
   Needs ffmpeg, and: npm install --no-save playwright && npx playwright install chromium
   top10 also writes <name>.script.txt, timed lines for a voiceover. */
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
const browser = await chromium.launch({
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
await page.goto(`${base}/?film&show=${kind}${yard ? `&yard=${yard}` : ""}`);
await page.waitForFunction(() => window.__fly, null, { timeout: 90000 });
const info = await page.evaluate(() => ({
	error: __fly.error,
	total: __fly.total,
	marks: __fly.marks,
}));
if (info.error) {
	console.error(info.error);
	process.exit(1);
}
const dir = opt.out || "out";
mkdirSync(dir, { recursive: true });
const name = `${dir}/${kind}${yard ? `-${yard}` : ""}`;

if (kind === "top10") {
	const pick = (list, i) => list[i % list.length];
	const lines = info.marks.map((m, i) => {
		const close = m.second && m.gap < 1;
		if (m.spot === "finish")
			return [
				m.at,
				`${m.first} backs it in! ${m.time.toFixed(2)} seconds! ${m.first} wins the day${m.second ? `, just ${m.gap.toFixed(2)} ahead of ${m.second}` : ""}!`,
			];
		if (m.spot === "the yard")
			return [m.at, `Into the yard! ${m.first} is here first, now swing it around and back it in!`];
		const say = pick(
			[
				`They just hit ${m.spot}! ${m.first} is out front!`,
				`${m.first} flies past ${m.spot} first!`,
				`Here comes ${m.spot}, and it's ${m.first} leading!`,
			],
			i,
		);
		return [m.at, say + (close ? ` ${m.second} is right on the bumper!` : "")];
	});
	const all = [
		[0.3, "It's race day at Backhaul! Here are today's top ten runs!"],
		...lines,
		[info.total - 2.6, "Think you can beat that? Play dot E L D T training dot U S!"],
	];
	// drop lines that would talk over the one before
	const kept = [];
	for (const l of all) {
		const last = kept.at(-1);
		if (last && l[0] < last[0] + last[1].length / 17 && !/backs it in|Think you/.test(l[1]))
			continue;
		if (last && l[0] < last[0] + last[1].length / 17)
			l[0] = Math.round((last[0] + last[1].length / 17) * 10) / 10;
		kept.push(l);
	}
	writeFileSync(
		`${name}.script.txt`,
		kept.map(([t, s]) => `${t.toFixed(1)}s  ${s}`).join("\n") + "\n",
	);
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
if (opt.music) args.push("-stream_loop", "-1", "-i", opt.music);
if (opt.voice) args.push("-i", opt.voice);
if (opt.music && opt.voice)
	args.push(
		"-filter_complex",
		"[1:a]volume=0.18[m];[2:a]apad[v];[m][v]amix=inputs=2:duration=first:normalize=0[a]",
		"-map",
		"0:v",
		"-map",
		"[a]",
	);
else if (opt.music || opt.voice) args.push("-map", "0:v", "-map", "1:a");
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
