#!/usr/bin/env python3
"""Makes the day's two Instagram videos with sound and captions.

  python3 tools/daily.py names                     who is in tonight's top 10 (check the names first)
  python3 tools/daily.py morning                   map flyover + "come try our new map"
  python3 tools/daily.py night [--hide 2,5]        top 10 with voiceover + the #1 driver

Works with nobody on the leaderboard: the night videos then say that #1 is open.
Writes out/plan.json: [{"key", "file", "caption", "voice"}] in the order to post. Posts nothing itself.
Dates follow America/Chicago. Options: --yard N, --base URL, --scale 1, --fps 30
"""
import argparse, datetime as dt, glob, json, os, shutil, subprocess, sys, urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "out"
sys.path.insert(0, str(ROOT / "tools"))
TODAY = dt.datetime.now(ZoneInfo("America/Chicago")).date()
MUSIC = ["funk", "synthwave", "strings", "marimba", "industrial", "lofi"]
DO = {"gap": "Clear the jump", "bridge": "hold the bridge", "hump": "fly over the hill", "slalom": "weave the cones", "block": "dodge the barriers"}
TAGS = "#backhaul #trucking #truckdriver #cdl #browsergame"
URL = "play.eldttraining.us"


def setup():
    """Playwright plus a Chromium: the one already on the machine if there is one."""
    env = dict(os.environ)
    if not env.get("PLAYWRIGHT"):
        d = Path("/tmp/backhaul-pw")
        if not (d / "node_modules/playwright-core").exists():
            d.mkdir(exist_ok=True)
            subprocess.run(["npm", "i", "--silent", "--prefix", str(d), "playwright-core"], check=True)
        env["PLAYWRIGHT"] = str(d / "node_modules/playwright-core/index.mjs")
        if not env.get("CHROMIUM"):
            found = sorted(glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome") + glob.glob(str(Path.home() / ".cache/ms-playwright/chromium-*/chrome-linux*/chrome")))
            found = found or [p for p in map(shutil.which, ("google-chrome", "chromium")) if p]
            if not found:
                subprocess.run(["node", str(d / "node_modules/playwright-core/cli.js"), "install", "chromium"], check=True)
                found = sorted(glob.glob(str(Path.home() / ".cache/ms-playwright/chromium-*/chrome-linux*/chrome")))
            env["CHROMIUM"] = found[-1]
    return env


def make(kind, a, env, music, voice):
    cmd = ["node", str(ROOT / "tools/render.mjs"), kind, "--yard", str(a.yard), "--base", a.base, "--out", str(OUT), "--fps", str(a.fps), "--scale", str(a.scale)]
    if a.hide:
        cmd += ["--hide", a.hide]
    subprocess.run(cmd + ["--info", "1"], check=True, env=env)
    name = f"{kind}-{a.yard}"
    info = json.loads((OUT / f"{name}.json").read_text())
    wav, spoke = OUT / f"{name}.wav", False
    try:
        import reel_sound as rs
        say = info["say"] if voice else []
        spoke = bool(say) and rs.setup()
        for problem in rs.make(wav, "lj", info["total"], {}, say if spoke else [], music, "am_puck", a.yard):
            print("NOTE:", problem)
        cmd += ["--sound", str(wav)]
    except Exception as e:
        print("WARNING: no sound on", name, "-", str(e)[:200])
    subprocess.run(cmd, check=True, env=env, stdout=subprocess.DEVNULL)
    mp4 = OUT / f"{name}.mp4"
    print("made", mp4, f"{mp4.stat().st_size / 1e6:.1f} MB")
    return info, str(mp4), spoke


def secs(t):
    return f"{int(t // 60)}:{t % 60:05.2f}" if t >= 60 else f"{t:.2f}s"


def route(info):
    todo = [DO[k] for k in info["spots"]][:3] + [f"back it into {info['bay']}"]
    s = ", ".join(todo[:-1]) + (", then " if len(todo) > 1 else "") + todo[-1]
    return s[0].upper() + s[1:]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("when", choices=["names", "morning", "night"])
    p.add_argument("--yard", type=int, default=(TODAY - dt.date(2026, 1, 1)).days + 1)
    p.add_argument("--base", default="https://" + URL)
    p.add_argument("--hide", default="")
    p.add_argument("--scale", type=float, default=1)
    p.add_argument("--fps", type=int, default=30)
    a = p.parse_args()
    if a.when == "names":
        req = urllib.request.Request(f"{a.base}/api/top10/{a.yard}", headers={"user-agent": "backhaul-daily"})
        runs = json.load(urllib.request.urlopen(req, timeout=30))["runs"]
        print(f"Yard {a.yard}: {len(runs)} runs")
        for r in runs:
            print(r["place"], repr(r["name"]), r["t"])
        return
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir()
    env, y, plan = setup(), a.yard, []
    if a.when == "morning":
        info, f, _ = make("map", a, env, MUSIC[y % 6], False)
        plan.append({"key": f"yard-{y}-map", "file": f, "voice": False, "caption": f"New map just dropped 🚛 Yard {y}.\n{route(info)}. Fastest time takes #1.\nPlay free at {URL}\n\n{TAGS}"})
        info, f, _ = make("new", a, env, MUSIC[(y + 2) % 6], False)
        plan.append({"key": f"yard-{y}-new", "file": f, "voice": False, "caption": f"Come try our new map! 🗺️ Yard {y} is open until midnight.\nHow fast can you park it?\nPlay free at {URL}\n\n{TAGS}"})
    else:
        info, f, spoke = make("top10", a, env, MUSIC[(y + 3) % 6], True)
        runs = info["runs"]
        if runs:
            head = f"Tonight's top {len(runs)} on yard {y} 🏁" if len(runs) > 1 else f"One driver to beat on yard {y} 🏁"
            cap = f"{head}\n{runs[0]['name']} leads with {secs(runs[0]['t'])}. There's still time to beat it before midnight.\nPlay free at {URL}\n\n{TAGS}"
        else:
            cap = f"Nobody has parked yard {y} yet 👀\n{route(info)}. Finish it before midnight and #1 is yours.\nPlay free at {URL}\n\n{TAGS}"
        plan.append({"key": f"yard-{y}-top10", "file": f, "voice": spoke, "caption": cap})
        info, f, _ = make("win", a, env, MUSIC[(y + 5) % 6], False)
        runs = info["runs"]
        cap = f"#1 tonight: {runs[0]['name']} 🏆 {secs(runs[0]['t'])} on yard {y}.\nThink you can beat it? You have until midnight.\nPlay free at {URL}\n\n{TAGS}" if runs else f"#1 on yard {y} is still open 🏆\nOne clean park could put your name here.\nPlay free at {URL}\n\n{TAGS}"
        plan.append({"key": f"yard-{y}-win", "file": f, "voice": False, "caption": cap})
    (OUT / "plan.json").write_text(json.dumps(plan, ensure_ascii=False, indent=1))
    print((OUT / "plan.json").read_text())


main()
