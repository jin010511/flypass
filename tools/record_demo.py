#!/usr/bin/env python3
"""Record the FlyPass demo video at 1920x1080.

    python3 tools/record_demo.py --synth-only   # synthesize narration clips and print timings
    python3 tools/record_demo.py                # record, narrate, mux -> demo/flypass-demo-1080p.mp4

How it works
- The folder is served over HTTP and opened in Chromium (Playwright) with video recording on.
- Two overlays are injected: a pointer with click ripple, and a caption bar plus full-screen cards.
- Narration: each caption is spoken first with the `speech` command (media-generation skill,
  voice Puck, English) and measured; during the take the caption stays up for exactly that long,
  so voice and frame stay together. Numbers in the narration are read off the running page
  in a warm-up pass, so the video cannot drift from the live data.
- ffmpeg trims the lead-in, delays each voice clip to its cue, adds a soft generated music bed
  and encodes H.264/AAC MP4.
"""
from __future__ import annotations

import functools
import hashlib
import http.server
import json
import os
import re
import shutil
import socketserver
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORKSPACE = ROOT.parents[2]          # /workspace
DEMO = ROOT / "demo"
VO = DEMO / "vo"
RAW = DEMO / "raw"
AUDIO = DEMO / "audio"
OUT = DEMO / "flypass-demo-1080p.mp4"
BGM = AUDIO / "bgm.mp3"
W, H = 1920, 1080
VOICE = "Puck"

syslibs = "/workspace/syslibs/usr/lib/x86_64-linux-gnu"
if Path(syslibs).exists():
    os.environ["LD_LIBRARY_PATH"] = syslibs + ":" + os.environ.get("LD_LIBRARY_PATH", "")

from playwright.sync_api import sync_playwright  # noqa: E402

OVERLAY = r"""
(() => {
  if (window.__fpOverlay) return;
  window.__fpOverlay = true;
  const CSS = `
  #__cur{position:fixed;left:-80px;top:-80px;width:32px;height:32px;z-index:2147483647;pointer-events:none;transition:opacity .2s}
  #__cur svg{filter:drop-shadow(0 2px 4px rgba(0,0,0,.4))}
  #__rip{position:fixed;left:0;top:0;width:58px;height:58px;margin:-29px 0 0 -29px;border-radius:50%;
    border:3px solid #06AED4;opacity:0;z-index:2147483646;pointer-events:none}
  #__rip.on{animation:__rp .6s ease-out}
  @keyframes __rp{0%{opacity:.95;transform:scale(.2)}100%{opacity:0;transform:scale(1.3)}}
  #__cap{position:fixed;left:64px;bottom:42px;max-width:1240px;z-index:2147483645;display:flex;gap:20px;align-items:center;
    padding:20px 28px 22px;color:#f6fafc;opacity:0;transition:opacity .18s;border-radius:14px;
    background:rgba(14,26,38,.95);box-shadow:0 26px 60px -30px rgba(0,0,0,.75);border-left:4px solid #06AED4;
    font:600 30px/1.32 "Inter",Arial,sans-serif}
  #__cap.on{opacity:1}
  #__cap .t{flex:1;letter-spacing:-.005em}
  #__cap .n{font:700 13px/1 "Inter",Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#8FE3F4;
    padding:10px 13px;border:1px solid rgba(143,227,244,.4);border-radius:999px;white-space:nowrap}
  #__card{position:fixed;inset:0;z-index:2147483644;display:none;flex-direction:column;justify-content:center;gap:22px;padding:0 130px;
    background:#F1F4F7;color:#0E1A26;font-family:"Inter",Arial,sans-serif}
  #__card.on{display:flex}
  #__card .tag{font:700 17px/1 "Inter",Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#0A6E86;display:flex;align-items:center;gap:12px}
  #__card .tag::before{content:'';width:44px;height:3px;background:#06AED4}
  #__card .big{font:800 108px/0.98 "Inter",Arial,sans-serif;letter-spacing:-.03em}
  #__card .big2{font:800 94px/1.02 "Inter",Arial,sans-serif;letter-spacing:-.03em}
  #__card .mid{font:700 62px/1.12 "Inter",Arial,sans-serif;letter-spacing:-.02em}
  #__card .sub{font:500 31px/1.42 "Inter",Arial,sans-serif;color:#33475B;max-width:1320px}
  #__card .mono{font:600 23px/1.62 "JetBrains Mono",monospace;color:#0A6E86}
  #__card .rule{width:140px;height:4px;background:#06AED4;border-radius:2px}
  #__card .list{display:flex;flex-direction:column;gap:16px}
  #__card .li{font:600 32px/1.3 "Inter",Arial,sans-serif;color:#1E2B3A;display:flex;gap:16px;align-items:center}
  #__card .li i{width:12px;height:12px;border-radius:50%;background:#06AED4;flex-shrink:0}
  #__card .chips{display:flex;gap:12px;flex-wrap:wrap;margin-top:4px}
  #__card .chip{font:700 20px/1 "Inter",Arial,sans-serif;padding:11px 17px;border-radius:999px;border:1.5px solid #CBD5E1;background:#fff;color:#33475B}
  #__card .chip.go{border-color:#ABEFC6;background:#ECFDF3;color:#067647}
  #__card .chip.caution{border-color:#FEDF89;background:#FFFAEB;color:#B54708}
  #__card .chip.nogo{border-color:#FECDCA;background:#FEF3F2;color:#B42318}
  `;
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const cur = document.createElement('div'); cur.id = '__cur';
  cur.innerHTML = '<svg width="32" height="32" viewBox="0 0 24 24"><path d="M4 2l14 9-6.2 1.3L9 20z" fill="#0E1A26" stroke="#fff" stroke-width="1.7"/></svg>';
  const rip = document.createElement('div'); rip.id = '__rip';
  const cap = document.createElement('div'); cap.id = '__cap';
  const capT = document.createElement('div'); capT.className = 't';
  const capN = document.createElement('div'); capN.className = 'n';
  cap.append(capT, capN);
  const card = document.createElement('div'); card.id = '__card';
  document.body.append(cur, rip, cap, card);
  const move = (x, y) => { cur.style.transform = `translate(${x}px,${y}px)`; };
  document.addEventListener('mousemove', (e) => move(e.clientX, e.clientY), true);
  document.addEventListener('mousedown', (e) => {
    move(e.clientX, e.clientY);
    rip.style.left = e.clientX + 'px'; rip.style.top = e.clientY + 'px';
    rip.classList.remove('on'); void rip.offsetWidth; rip.classList.add('on');
  }, true);
  window.__fpCap = (text, tag) => { capT.textContent = text; capN.textContent = tag || ''; cap.classList.toggle('on', !!text); };
  window.__fpCard = (html) => { if (html === null) { card.classList.remove('on'); return; } card.innerHTML = html; card.classList.add('on'); };
})();
"""

INTRO_CARD = """
  <div class="tag">Cosmo Hacks 2026 · College/University division</div>
  <div class="big">FlyPass</div>
  <div class="rule"></div>
  <div class="sub">The 30-second flight check and shared logbook for university drone clubs.</div>
  <div class="mono">Live: jin010511.github.io/flypass &nbsp;·&nbsp; Code: github.com/jin010511/flypass</div>
"""

PROBLEM_CARD = """
  <div class="tag">The problem · every club flight</div>
  <div class="mid">“Can we fly here today?”</div>
  <div class="list">
    <div class="li"><i></i>Airspace: control zone, TFR, helipad buffer, watershed</div>
    <div class="li"><i></i>Weather, plus six items of paperwork</div>
    <div class="li"><i></i>Answer today: somewhere in a group chat</div>
    <div class="li"><i></i>Quarterly record for the advisor: a scrollback</div>
  </div>
  <div class="chips"><span class="chip go">GO</span><span class="chip caution">CAUTION</span><span class="chip nogo">NO-GO</span>
  <span class="chip">Flight Check</span><span class="chip">Logbook</span><span class="chip">Quarterly Report</span></div>
"""

END_CARD = """
  <div class="tag">Cosmo Hacks 2026 · College/University division</div>
  <div class="big2">Know before you fly.<br>Keep the record that proves it.</div>
  <div class="rule"></div>
  <div class="sub">FlyPass keeps the check, the checklist and the record in one place — and says plainly what its data can and cannot prove.</div>
  <div class="mono">Live: jin010511.github.io/flypass<br>Code: github.com/jin010511/flypass</div>
"""

# caption key -> (spoken text — {placeholders} filled from the live page in a warm-up pass)
CAPTIONS = [
    ("opening", "College University division. This is FlyPass — the thirty-second flight check and shared logbook for university drone clubs."),
    ("problem", "Every club flight starts with one question: can we fly here today? Airspace, weather, paperwork — answered in a group chat. The quarterly record? A scrollback."),
    ("check", "FlyPass answers in one place: pick a club site, or drop a pin anywhere on the map."),
    ("radius", "Set the flight radius, and the check runs the demo airspace and live weather instantly."),
    ("go", "West Practice Field: GO. The nearest active zone is the helipad buffer, {nearest} away."),
    ("weather", "Open-Meteo says wind {wind}, gusts {gusts} metres per second — inside the club's limits."),
    ("checklist", "The checklist reads club records: registration, insurance, certificate and weather pass automatically. Advisor approval is a human tick."),
    ("log", "Battery above thirty percent: the flight logs in one tap — verdict, weather and checklist attached."),
    ("caution", "The airport perimeter lot sits inside the control zone: CAUTION — authorization required."),
    ("auth", "Logging stays locked until an authorization reference is entered."),
    ("nogo", "Hillcrest staging is inside an active temporary flight restriction: NO-GO. The engine names the zone, the rule and its expiry."),
    ("timezones", "Zone states are time-aware: expired restrictions and out-of-season areas drop out automatically."),
    ("logbook", "Every flight lands in a shared browser logbook — sixteen sample flights are already in it."),
    ("logbook2", "Search, filter, and open any record for its checklist snapshot and the reasons behind the verdict."),
    ("csv", "Export the filtered log as CSV in one click."),
    ("report", "The quarterly report gives the advisor flights, hours, pilots, compliance, and every controlled-airspace authorization."),
    ("print", "Print or save as PDF."),
    ("planner", "A drone club is still a student club. The Degree Planner calls the GradBuddy Plan API."),
    ("planner2", "For Minnesota aerospace: borrow {borrowed}, repay {repaid}. A signed link reopens the full plan."),
    ("planner3", "It runs live in the browser — no key, no proxy."),
    ("honest", "It is honest about its data: synthetic airspace, a fictional region, labelled on every screen. Swap in official FAA or CAA data and the engine is unchanged."),
    ("ai", "Built from scratch in the build window, with AI assistants helping."),
    ("end", "FlyPass. Know before you fly, and keep the record that proves it. College University division. Live at jin010511 dot github dot io slash flypass."),
]


# ------------------------------------------------------------------ server
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


# ------------------------------------------------------------------ speech
def ffprobe_seconds(path: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                         capture_output=True, text=True).stdout.strip()
    return float(out) if out else 0.0


def synth_caption(args):
    idx, text = args
    h = hashlib.sha1(text.encode()).hexdigest()[:12]
    mp3 = VO / f"c{idx:02d}.mp3"
    meta = VO / f"c{idx:02d}.json"
    if mp3.exists() and meta.exists():
        try:
            m = json.loads(meta.read_text())
            if m.get("hash") == h:
                return idx, mp3, m["seconds"]
        except Exception:
            pass
    rel = os.path.relpath(mp3, WORKSPACE)
    for attempt in range(3):
        p = subprocess.run(["speech", text, "--voice", VOICE, "--out", rel], cwd=str(WORKSPACE),
                           capture_output=True, text=True, timeout=170)
        if p.returncode == 0 and mp3.exists():
            break
    if not mp3.exists():
        raise RuntimeError("speech failed for caption %d: %s %s" % (idx, p.stdout[-200:], p.stderr[-200:]))
    secs = ffprobe_seconds(mp3)
    meta.write_text(json.dumps({"hash": h, "seconds": secs, "text": text}))
    return idx, mp3, secs


def synth_all(texts: dict):
    items = sorted(texts.items())
    for d in (VO,):
        d.mkdir(parents=True, exist_ok=True)
    spoken = {}
    with ThreadPoolExecutor(max_workers=4) as ex:
        for idx, mp3, secs in ex.map(synth_caption, items):
            spoken[idx] = (secs, mp3)
    return spoken


# ------------------------------------------------------------------ warm-up stats
def warm_stats(base: str):
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": W, "height": H}, locale="en-US", timezone_id="America/Chicago")
        page = ctx.new_page()
        page.goto(base + "/index.html", wait_until="load")
        page.wait_for_selector("body.ready", timeout=30000)
        page.wait_for_function("() => FlyPassApp.state.weatherStatus === 'ok'", timeout=40000)
        wx = page.evaluate("(() => { const w = FlyPassApp.state.weather; const v = FlyPassApp.state.verdict; return {wind: w.wind, gusts: w.gusts, temp: w.tempC, nearest: v.air.nearest.distM}; })()")
        page.click('.tab[data-view="planner"]')
        page.wait_for_function("() => document.querySelector('#planResult .plan-title') !== null", timeout=60000)
        page.wait_for_timeout(400)
        plan = page.evaluate("""() => {
            const tiles = Array.from(document.querySelectorAll('#planResult .plan-tile'));
            const val = (i) => tiles[i] ? tiles[i].querySelector('.pt-value').textContent : '';
            return { borrowed: val(3), repaid: val(4) };
        }""")
        ctx.close()
        b.close()
    return {
        "wind": ("%.1f" % wx["wind"]),
        "gusts": ("%.1f" % wx["gusts"]),
        "temp": ("%.1f" % wx["temp"]),
        "nearest": ("%.1f km" % (wx["nearest"] / 1000.0)),
        "borrowed": plan["borrowed"],
        "repaid": plan["repaid"],
    }


def fmt_caption(text: str, stats: dict) -> str:
    return text.format(**stats)


def speech_form(text: str) -> str:
    """TTS reads words as written; tidy money and units for a clean read."""
    t = text.replace("—", ", ").replace("·", ", ")
    return t


# ------------------------------------------------------------------ recorder
class Rec:
    def __init__(self, page, spoken: dict, t0: float, trim_start: float):
        self.page = page
        self.spoken = spoken
        self.t0 = t0
        self.trim_start = trim_start
        self.cues = []
        self.cap_end = 0.0

    def t(self):
        return time.time() - self.t0

    def hold(self, seconds: float):
        self.page.wait_for_timeout(int(seconds * 1000))

    def cap_start(self, idx: int, text: str, tag: str = ""):
        dur, path = self.spoken[idx]
        self.page.evaluate("([t,g]) => window.__fpCap(t,g)", [text, tag])
        self.cues.append({"idx": idx, "text": text, "start": self.t(), "voice": str(path) if path else None, "dur": dur})
        self.cap_end = self.t() + dur

    def cap_wait(self, extra=0.18, gap=0.10):
        remain = self.cap_end + extra - self.t()
        if remain > 0:
            self.hold(remain)
        self.page.evaluate("() => window.__fpCap('','')")
        self.hold(gap)

    def card(self, html):
        self.page.evaluate("(h) => window.__fpCard(h)", html)

    def point(self, selector: str, ms: int = 500):
        try:
            box = self.page.locator(selector).first.bounding_box(timeout=3000)
        except Exception:
            box = None
        if not box:
            return
        self.page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, steps=20)
        self.hold(ms / 1000)

    def click(self, selector: str, settle: float = 0.45):
        self.point(selector, ms=260)
        self.page.locator(selector).first.click()
        self.hold(settle)

    def click_at(self, selector: str, fx: float, fy: float, settle: float = 0.4):
        box = self.page.locator(selector).first.bounding_box(timeout=3000)
        x = box["x"] + box["width"] * fx
        y = box["y"] + box["height"] * fy
        self.page.mouse.move(x, y, steps=18)
        self.hold(0.22)
        self.page.mouse.click(x, y)
        self.hold(settle)

    def scroll_to(self, selector: str, block: str = "center", settle: float = 0.45):
        self.page.evaluate("""([sel, block]) => { const el = document.querySelector(sel); if (el) el.scrollIntoView({behavior:'smooth', block}); }""", [selector, block])
        self.hold(settle)

    def scroll_top(self, settle=0.35):
        self.page.evaluate("() => window.scrollTo({top: 0, behavior: 'smooth'})")
        self.hold(settle)


def record_take(base: str, spoken: dict, stats: dict):
    for d in (RAW,):
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True, exist_ok=True)
    T = {i: fmt_caption(text, stats) for i, (k, text) in enumerate(CAPTIONS)}
    IDX = {k: i for i, (k, _) in enumerate(CAPTIONS)}

    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(
            viewport={"width": W, "height": H}, record_video_dir=str(RAW),
            record_video_size={"width": W, "height": H},
            locale="en-US", timezone_id="America/Chicago", device_scale_factor=1, accept_downloads=True,
        )
        t0 = time.time()
        page = ctx.new_page()
        page.goto(base + "/index.html", wait_until="load")
        page.wait_for_selector("body.ready", timeout=30000)
        page.wait_for_function("() => FlyPassApp.state.weatherStatus === 'ok'", timeout=40000)
        page.wait_for_timeout(400)
        page.evaluate(OVERLAY)
        page.mouse.move(W * 0.5, H * 0.55)

        def wait_weather():
            page.wait_for_function("() => FlyPassApp.state.weatherStatus === 'ok'", timeout=30000)
            page.wait_for_timeout(200)

        # ---- 0. INTRO CARD — first words and first frame carry "College/University division"
        trim_start = time.time() - t0
        rec = Rec(page, spoken, t0, trim_start)
        rec.card(INTRO_CARD)
        rec.hold(0.15)
        rec.cap_start(IDX["opening"], T[IDX["opening"]], "Cosmo Hacks 2026 · College/University division")
        rec.point("#__card .tag", 300)
        rec.cap_wait(extra=0.45, gap=0.10)
        rec.card(None)
        rec.hold(0.20)

        # ---- 1. PROBLEM CARD
        rec.card(PROBLEM_CARD)
        rec.hold(0.25)
        rec.cap_start(IDX["problem"], T[IDX["problem"]], "the problem")
        for sel in ("#__card .li:nth-child(1)", "#__card .li:nth-child(2)", "#__card .li:nth-child(3)", "#__card .chips"):
            rec.point(sel, 480)
        rec.cap_wait(extra=0.30, gap=0.15)
        rec.card(None)
        rec.hold(0.30)

        # ---- 2. FLIGHT CHECK — pick a site
        rec.scroll_top(0.1)
        rec.cap_start(IDX["check"], T[IDX["check"]], "Flight Check")
        rec.point('#siteChips [data-site="west-field"]', 500)
        rec.click('#siteChips [data-site="riverside"]', 0.6)
        wait_weather()
        rec.click('#siteChips [data-site="west-field"]', 0.5)
        wait_weather()
        rec.cap_wait()

        # ---- 3. RADIUS
        rec.cap_start(IDX["radius"], T[IDX["radius"]], "pin + flight radius")
        rec.click_at("#radius", 0.55, 0.5, 0.55)
        rec.point("#verdictBox .verdict-sub", 450)
        rec.click_at("#radius", 0.27, 0.5, 0.55)
        rec.cap_wait()

        # ---- 4. GO verdict reasons
        rec.cap_start(IDX["go"], T[IDX["go"]], "GO — with reasons")
        rec.point("#verdictBox .verdict-reasons li", 700)
        rec.point("#verdictBox .verdict-badge", 450)
        rec.cap_wait()

        # ---- 5. live weather
        rec.cap_start(IDX["weather"], T[IDX["weather"]], "live weather · Open-Meteo")
        box = page.locator("#weatherCard .wx-grid").bounding_box()
        if box:
            for fx in (0.2, 0.5, 0.82):
                page.mouse.move(box["x"] + box["width"] * fx, box["y"] + box["height"] * 0.4, steps=16)
                rec.hold(0.45)
        rec.cap_wait()

        # ---- 6. checklist
        rec.cap_start(IDX["checklist"], T[IDX["checklist"]], "pre-flight checklist")
        rec.point('.chk-row[data-key="aircraft"]', 480)
        rec.point('.chk-row[data-key="pilot"]', 450)
        rec.click("#advisorChk", 0.35)
        rec.click("#advisorRef", 0.2)
        page.fill("#advisorRef", "Approval: Dr. Lopez, 12/19 email")
        rec.hold(0.3)
        page.keyboard.press("Tab")
        rec.hold(0.35)
        rec.point("#chkCount", 420)
        rec.cap_wait()

        # ---- 7. log the GO flight
        rec.cap_start(IDX["log"], T[IDX["log"]], "log in one tap")
        rec.point("#fPurpose", 350)
        rec.click("#btnLogFlight", 0.65)
        rec.cap_wait()

        # ---- 8. CAUTION — controlled airspace
        rec.click('#siteChips [data-site="airport-lot"]', 0.5)
        wait_weather()
        rec.cap_start(IDX["caution"], T[IDX["caution"]], "CAUTION — controlled airspace")
        rec.point("#verdictBox .verdict-reasons li", 750)
        rec.point("#verdictBox .verdict-action", 550)
        rec.cap_wait()

        # ---- 9. authorization reference unlocks logging
        rec.cap_start(IDX["auth"], T[IDX["auth"]], "authorization reference")
        rec.click("#advisorChk", 0.35)
        rec.click("#fAuth", 0.25)
        page.fill("#fAuth", "LAANC 2026-12-20-4471 (demo)")
        rec.hold(0.45)
        rec.point("#btnLogFlight", 400)
        rec.click("#btnLogFlight", 0.55)
        rec.cap_wait()

        # ---- 10. NO-GO — active TFR
        rec.click('#siteChips [data-site="hillcrest-staging"]', 0.5)
        wait_weather()
        rec.cap_start(IDX["nogo"], T[IDX["nogo"]], "NO-GO — active TFR")
        rec.point("#verdictBox .verdict-reasons li", 750)
        rec.point("#verdictBox .verdict-action", 550)
        rec.point("#btnLogFlight", 500)
        rec.cap_wait()

        # ---- 11. time-aware zone states
        rec.cap_start(IDX["timezones"], T[IDX["timezones"]], "time-aware zones")
        rec.point(".map-legend", 550)
        rec.point('#siteChips [data-site="west-field"]', 350)
        rec.click('#siteChips [data-site="west-field"]', 0.5)
        wait_weather()
        rec.cap_wait()

        # ---- 12. LOGBOOK
        rec.click('.tab[data-view="logbook"]', 0.55)
        rec.cap_start(IDX["logbook"], T[IDX["logbook"]], "shared club logbook")
        rec.point("#logStats .stat:nth-child(1)", 480)
        rec.point("#logStats .stat:nth-child(5)", 450)
        rec.cap_wait()

        rec.cap_start(IDX["logbook2"], T[IDX["logbook2"]], "search · filter · record")
        rec.click("#logSearch", 0.2)
        page.type("#logSearch", "Airport", delay=70)
        rec.hold(0.45)
        rec.click("#logBody tr", 0.6)
        rec.point("#modalBody .detail-reasons", 800)
        rec.point("#modalBody .chk-mini-row", 450)
        page.keyboard.press("Escape")
        rec.hold(0.3)
        page.fill("#logSearch", "")
        rec.hold(0.35)
        rec.cap_wait()

        rec.cap_start(IDX["csv"], T[IDX["csv"]], "CSV export")
        rec.click("#btnExportCsv", 0.65)
        rec.point("#btnExportCsv", 350)
        rec.cap_wait()

        # ---- 13. QUARTERLY REPORT
        rec.click('.tab[data-view="report"]', 0.55)
        rec.scroll_top(0.2)
        rec.cap_start(IDX["report"], T[IDX["report"]], "quarterly safety report")
        rec.scroll_to(".report-kpis", "center", 0.55)
        rec.point(".report-kpis", 500)
        rec.scroll_to(".report-chart", "center", 0.55)
        rec.point(".report-chart", 550)
        rec.scroll_to(".report-cols", "center", 0.55)
        rec.scroll_to(".report-sign", "center", 0.55)
        rec.cap_wait()

        rec.scroll_top(0.45)
        rec.cap_start(IDX["print"], T[IDX["print"]], "print / save as PDF")
        rec.point("#btnPrint", 800)
        rec.cap_wait()

        # ---- 14. DEGREE PLANNER (GradBuddy Plan API, live)
        rec.click('.tab[data-view="planner"]', 0.4)
        rec.scroll_top(0.15)
        rec.cap_start(IDX["planner"], T[IDX["planner"]], "degree planner · GradBuddy API")
        page.wait_for_function("() => document.querySelector('#planResult .plan-title') !== null", timeout=60000)
        rec.hold(0.4)
        rec.point("#planResult .plan-title", 550)
        rec.cap_wait()

        rec.cap_start(IDX["planner2"], T[IDX["planner2"]], "the GradBuddy plan, live")
        rec.point("#planResult .plan-tiles", 600)
        rec.scroll_to("#planResult .plan-body", "center", 0.5)
        rec.point("#planResult .plan-loans", 600)
        rec.scroll_to("#planResult .plan-actions", "center", 0.5)
        rec.point("#planLink", 750)
        rec.cap_wait()

        rec.scroll_top(0.4)
        rec.cap_start(IDX["planner3"], T[IDX["planner3"]], "live from the browser")
        rec.point("#plCollege", 450)
        rec.point("#plIncome", 450)
        rec.cap_wait()

        # ---- 15. DATA & ABOUT
        rec.click('.tab[data-view="about"]', 0.55)
        rec.scroll_top(0.2)
        rec.cap_start(IDX["honest"], T[IDX["honest"]], "data & limits · swap one file")
        rec.point("#view-about .about-card:nth-child(1)", 600)
        rec.scroll_to("#zoneBody", "center", 0.55)
        rec.point("#zoneBody tr:nth-child(6) .status-pill", 600)
        rec.point("#zoneBody tr:nth-child(2) .status-pill", 600)
        rec.cap_wait()

        rec.cap_start(IDX["ai"], T[IDX["ai"]], "AI disclosure")
        rec.scroll_to(".about-two", "center", 0.55)
        rec.point(".about-two", 600)
        rec.cap_wait()

        # ---- 16. END CARD
        rec.scroll_top(0.1)
        rec.card(END_CARD)
        rec.hold(0.25)
        rec.cap_start(IDX["end"], T[IDX["end"]], "FlyPass · College/University division")
        rec.cap_wait(extra=0.35, gap=0.0)
        rec.hold(2.4)

        total = rec.t()
        ctx.close()
        browser.close()
    webm = sorted(RAW.glob("*.webm"))[0]
    return webm, rec.cues, trim_start, total, T


def mux(webm: Path, cues, trim_start: float, total: float, out: Path):
    """Two passes so the 1080p VP9 webm decodes inside a 2 GB data segment:
    1) trim + transcode to H.264 video-only (single-threaded decoder);
    2) lay every voice clip at its cue on top of a soft music bed and copy the video stream."""
    build = DEMO / "build"
    build.mkdir(parents=True, exist_ok=True)
    vid = build / "video.mp4"
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{trim_start:.3f}",
                    "-threads", "1", "-i", str(webm), "-an", "-c:v", "libx264", "-crf", "18", "-preset", "medium",
                    "-threads", "4", "-pix_fmt", "yuv420p", "-r", "30", "-movflags", "+faststart", str(vid)], check=True)
    clip_total = ffprobe_seconds(vid)

    args = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(vid)]
    filters, labels = [], []
    for i, c in enumerate(cues):
        if not c.get("voice"):
            continue
        args += ["-i", c["voice"]]
        delay = int(max(0.0, c["start"] - trim_start) * 1000)
        filters.append(f"[{i + 1}:a]aresample=48000,aformat=channel_layouts=mono,adelay={delay}|{delay}[a{i}]")
        labels.append(f"[a{i}]")
    n = len(labels)
    have_bgm = BGM.exists()
    if have_bgm:
        args += ["-i", str(BGM)]
    filters.append("anullsrc=r=48000:cl=mono,atrim=0:%.3f[base]" % (clip_total + 1.0))
    filters.append(f"{''.join(labels)}[base]amix=inputs={n + 1}:duration=longest:normalize=0,"
                   "highpass=f=70,loudnorm=I=-16:TP=-2:LRA=11[vmix]")
    if have_bgm:
        bgi = n + 1
        filters.append(f"[{bgi}:a]aformat=channel_layouts=stereo,atrim=0:{clip_total:.3f},volume=0.11,"
                       f"afade=t=in:st=0:d=1.5,afade=t=out:st={max(0.0, clip_total - 3.0):.3f}:d=3.0[bg]")
        filters.append("[vmix]aformat=channel_layouts=stereo[vst]")
        filters.append("[vst][bg]amix=inputs=2:duration=first:normalize=0[aout]")
    else:
        filters.append("[vmix]aformat=channel_layouts=stereo[aout]")
    fc = ";".join(filters)
    subprocess.run(args + ["-filter_complex", fc, "-map", "0:v", "-map", "[aout]",
                           "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest",
                           "-movflags", "+faststart", str(out)], check=True)
    print("wrote", out, out.stat().st_size // 1024, "KB", "duration", round(ffprobe_seconds(out), 1), "s")


def main():
    synth_only = "--synth-only" in sys.argv
    DEMO.mkdir(exist_ok=True)
    AUDIO.mkdir(exist_ok=True)
    httpd, base = serve()
    try:
        print("warm-up: reading live numbers from the page…")
        stats = warm_stats(base)
        print("stats:", stats)
        texts = {i: speech_form(fmt_caption(t, stats)) for i, (k, t) in enumerate(CAPTIONS)}
        total_words = sum(len(t.split()) for t in texts.values())
        print("speaking", len(texts), "captions,", total_words, "words…")
        spoken = synth_all(texts)
        # spoken was keyed by TTS text; map caption index -> (seconds, mp3)
        # synth_caption receives sorted(items) = sorted(texts.items()) so idx matches caption index
        tot = sum(v[0] for v in spoken.values())
        for i, (k, _) in enumerate(CAPTIONS):
            print("  %02d %-11s %5.1fs  %s" % (i, k, spoken[i][0], texts[i][:70]))
        print("speech total: %.1f s" % tot)
        if synth_only:
            return
        print("recording take…")
        webm, cues, trim_start, total, T = record_take(base, spoken, stats)
        (DEMO / "cues.json").write_text(json.dumps({"cues": cues, "trim_start": trim_start, "duration": total, "stats": stats}, indent=1))
        print("take: total %.1fs (trim_start %.1fs) -> %s" % (total, trim_start, webm.name))
        mux(webm, cues, trim_start, total, OUT)
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    main()
