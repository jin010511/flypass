#!/usr/bin/env python3
"""Render the 1280x720 YouTube thumbnail for the FlyPass demo video.

Uses the same Inter webfont as the app: the HTML is rendered in headless Chromium and
screenshotted. The app screenshot used inside is screens/01-flight-check-go.png.

Run:  python3 tools/make_thumbnail.py
Out:  demo/flypass-thumbnail.png  (1280x720)
"""
from __future__ import annotations

import base64
import functools
import http.server
import os
import socketserver
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "demo" / "flypass-thumbnail.png"

syslibs = "/workspace/syslibs/usr/lib/x86_64-linux-gnu"
if Path(syslibs).exists():
    os.environ["LD_LIBRARY_PATH"] = syslibs + ":" + os.environ.get("LD_LIBRARY_PATH", "")

from playwright.sync_api import sync_playwright  # noqa: E402


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


HTML = """<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@font-face { font-family:'Inter'; src:url('/fonts/Inter-Variable.woff2') format('woff2'); font-weight:100 900; font-display:block; }
@font-face { font-family:'JetBrains Mono'; src:url('/fonts/JetBrainsMono-Variable.woff2') format('woff2'); font-weight:100 800; font-display:block; }
* { box-sizing:border-box; margin:0; padding:0; }
body { width:1280px; height:720px; overflow:hidden; font-family:'Inter',Arial,sans-serif; color:#0E1A26;
       background:
         radial-gradient(900px 600px at 88% 10%, rgba(6,174,212,.12), transparent 60%),
         radial-gradient(700px 500px at 4% 100%, rgba(18,183,106,.10), transparent 60%),
         #F1F4F7; position:relative; }
.grid { position:absolute; inset:0; background-image:linear-gradient(#DDE4EB 1px, transparent 1px), linear-gradient(90deg,#DDE4EB 1px, transparent 1px);
        background-size:44px 44px; opacity:.45; }
.left { position:absolute; left:64px; top:54px; width:600px; z-index:2; }
.brand { display:flex; align-items:center; gap:13px; margin-bottom:34px; }
.brand svg { width:44px; height:44px; }
.brand span { font-size:27px; font-weight:800; letter-spacing:-.02em; }
.tag { display:inline-flex; align-items:center; gap:10px; font-size:15.5px; font-weight:800; letter-spacing:.1em; white-space:nowrap; text-transform:uppercase; color:#0A6E86; margin-bottom:16px; }
.tag::before { content:''; width:34px; height:3px; background:#06AED4; display:block; }
h1 { font-size:82px; line-height:.96; letter-spacing:-.035em; font-weight:800; }
h1 em { font-style:normal; color:#0A6E86; }
.sub { font-size:25px; line-height:1.32; color:#33475B; font-weight:550; margin-top:20px; max-width:500px; }
.chips { display:flex; gap:10px; margin-top:26px; }
.chip { font-size:19px; font-weight:800; letter-spacing:.06em; padding:10px 18px; border-radius:999px; }
.go { background:#D1FADF; color:#067647; }
.caution { background:#FEF0C7; color:#B54708; }
.nogo { background:#FEE4E2; color:#B42318; }
.foot { position:absolute; left:64px; bottom:44px; z-index:2; font:600 19px 'JetBrains Mono',monospace; color:#0A6E86; }
.shot { position:absolute; right:-170px; top:110px; width:980px; height:640px; border-radius:22px; overflow:hidden;
        box-shadow:0 40px 90px -30px rgba(14,26,38,.45), 0 0 0 1px #DDE4EB; background:#fff; transform:rotate(-1.4deg); z-index:1; }
.shot img { width:1360px; margin-left:-6px; margin-top:-48px; display:block; }
.shot::after { content:''; position:absolute; inset:0; background:linear-gradient(90deg, #F1F4F7 0%, rgba(241,244,247,0) 13%); }
</style></head><body>
<div class="grid"></div>
<div class="left">
  <div class="brand">
    <svg viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0E1A26"/><path d="M7 18l5-5 4 4 9-9" fill="none" stroke="#06AED4" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="25" cy="8" r="2.4" fill="#06AED4"/></svg>
    <span>FlyPass</span>
  </div>
  <div class="tag">Cosmo Hacks 2026 · College/University division</div>
  <h1>Know before<br>you fly<em>.</em></h1>
  <div class="sub">Flight approval &amp; shared logbook for university drone clubs — airspace, weather, checklist, record.</div>
  <div class="chips"><span class="chip go">GO</span><span class="chip caution">CAUTION</span><span class="chip nogo">NO-GO</span></div>
</div>
<div class="foot">jin010511.github.io/flypass</div>
<div class="shot"><img src="/screens/01-flight-check-go.png" alt=""></div>
</body></html>"""


def main():
    (ROOT / "tools" / "_thumbnail.html").write_text(HTML, encoding="utf-8")

    class H(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(H, directory=str(ROOT)))
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{httpd.server_address[1]}/tools/_thumbnail.html"
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            page = b.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1).new_page()
            page.goto(url, wait_until="load")
            page.wait_for_timeout(600)
            page.screenshot(path=str(OUT))
            b.close()
    finally:
        httpd.shutdown()
        (ROOT / "tools" / "_thumbnail.html").unlink(missing_ok=True)

    from PIL import Image
    im = Image.open(OUT)
    print("wrote", OUT, im.size, OUT.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
