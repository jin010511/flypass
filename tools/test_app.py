#!/usr/bin/env python3
"""End-to-end test of FlyPass in headless Chromium (Playwright).

Serves the project folder, drives every main flow, asserts on the visible state,
checks that no console errors or failed requests occur, and writes the screenshots
used in the README to screens/.

Run:  python3 tools/test_app.py
"""
from __future__ import annotations

import functools
import http.server
import io
import json
import os
import socketserver
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCREENS = ROOT / "screens"
SCREENS.mkdir(exist_ok=True)

syslibs = "/workspace/syslibs/usr/lib/x86_64-linux-gnu"
if Path(syslibs).exists():
    os.environ["LD_LIBRARY_PATH"] = syslibs + ":" + os.environ.get("LD_LIBRARY_PATH", "")

from playwright.sync_api import sync_playwright  # noqa: E402


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


RESULTS = []


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond), detail))
    print(("PASS " if cond else "FAIL ") + name + ((" — " + str(detail)) if detail and not cond else ""))


def main():
    httpd, base = serve()
    url = base + "/index.html"
    errors = []
    offline = {"on": False}
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ------------------------------------------------------------ desktop
        ctx = browser.new_context(viewport={"width": 1440, "height": 1120}, locale="en-US",
                                  timezone_id="America/Chicago", accept_downloads=True)
        page = ctx.new_page()
        page.on("console", lambda m: errors.append(("console:" + m.type, m.text)) if m.type == "error" and not offline["on"] else None)
        page.on("pageerror", lambda e: errors.append(("pageerror", str(e))))
        page.on("requestfailed", lambda r: errors.append(("requestfailed", r.url, r.failure)) if not offline["on"] else None)

        page.goto(url, wait_until="load")
        page.wait_for_selector("body.ready", timeout=20000)
        page.wait_for_function(
            "() => window.FlyPassApp && FlyPassApp.state.weatherStatus === 'ok'", timeout=30000)
        page.wait_for_timeout(600)

        # ---- 1. default site → GO
        v = page.locator("#verdictBox .verdict").get_attribute("data-verdict")
        check("default site West Practice Field is GO", v == "GO", v)
        check("weather tiles rendered (6)", page.locator(".wx-tile").count() == 6, page.locator(".wx-tile").count())
        check("checklist shows 5 / 6 before advisor tick", page.locator("#chkCount").inner_text().strip().startswith("5 / 6"),
              page.locator("#chkCount").inner_text())
        check("log button disabled before checklist complete", page.locator("#btnLogFlight").is_disabled())
        check("log hint names Advisor approval", "Advisor approval" in page.locator("#logHint").inner_text())
        page.screenshot(path=str(SCREENS / "01-flight-check-go.png"))

        # ---- 2. complete checklist and log the GO flight
        page.check("#advisorChk")
        page.wait_for_timeout(150)
        check("checklist complete after advisor tick", page.locator("#chkCount").inner_text().strip().startswith("6 / 6"),
              page.locator("#chkCount").inner_text())
        check("log button enabled when ready", not page.locator("#btnLogFlight").is_disabled())
        page.fill("#advisorRef", "Approval: Dr. Lopez, 12/19 email")
        page.locator("#advisorRef").blur()
        page.wait_for_timeout(150)
        page.click("#btnLogFlight")
        page.wait_for_timeout(400)
        toast = page.locator("#toast").inner_text()
        check("GO flight logged with toast", "Flight logged" in toast, toast)
        n_logs = page.evaluate("FlyPassApp.state.logs.length")
        check("log count 16 → 17", n_logs == 17, n_logs)
        stored = page.evaluate("JSON.parse(localStorage.getItem('flypass.logs.v1')).length")
        check("localStorage persisted 17 logs", stored == 17, stored)

        # ---- 3. CAUTION site (controlled airspace) needs an authorization reference
        page.click('#siteChips [data-site="airport-lot"]')
        page.wait_for_function("() => FlyPassApp.state.weatherStatus === 'ok' && FlyPassApp.state.point.siteId === 'airport-lot'", timeout=30000)
        page.wait_for_timeout(300)
        v = page.locator("#verdictBox .verdict").get_attribute("data-verdict")
        check("airport perimeter lot is CAUTION", v == "CAUTION", v)
        check("CAUTION shows auth field", page.locator("#fAuth").count() == 1)
        check("CAUTION log disabled without checklist + auth ref", page.locator("#btnLogFlight").is_disabled())
        page.screenshot(path=str(SCREENS / "02-flight-check-caution.png"))
        page.check("#advisorChk")
        page.wait_for_timeout(150)
        check("CAUTION hint mentions authorization", "authorization" in page.locator("#logHint").inner_text().lower(),
              page.locator("#logHint").inner_text())
        page.fill("#fAuth", "LAANC 2026-12-20-4471 (demo)")
        page.wait_for_timeout(200)
        check("CAUTION log enabled with auth ref + checklist", not page.locator("#btnLogFlight").is_disabled(),
              page.locator("#logHint").inner_text())
        page.click("#btnLogFlight")
        page.wait_for_timeout(400)
        check("CAUTION flight logged (18)", page.evaluate("FlyPassApp.state.logs.length") == 18)

        # ---- 4. NO-GO site (active TFR)
        page.click('#siteChips [data-site="hillcrest-staging"]')
        page.wait_for_timeout(500)
        v = page.locator("#verdictBox .verdict").get_attribute("data-verdict")
        check("Hillcrest staging inside active TFR is NO-GO", v == "NO-GO", v)
        check("NO-GO log button disabled", page.locator("#btnLogFlight").is_disabled())
        check("NO-GO reason names the TFR", "TFR" in page.locator("#verdictBox").inner_text())
        page.screenshot(path=str(SCREENS / "03-flight-check-nogo.png"))

        # ---- 5. prohibited site (dropped pin inside the correctional-facility circle)
        page.evaluate("FlyPassApp.selectPoint({lat: 30.253841, lon: -97.736421, name: 'Dropped pin', siteId: null})")
        page.wait_for_timeout(400)
        v = page.locator("#verdictBox .verdict").get_attribute("data-verdict")
        check("point inside correctional facility is NO-GO", v == "NO-GO", v)
        check("dropped pin chip appears", "Dropped pin" in page.locator("#siteChips").inner_text())

        # radius slider should re-evaluate: a GO site 150 m outside a zone flips with a big radius.
        page.click('#siteChips [data-site="west-field"]')
        page.wait_for_timeout(400)
        page.evaluate("""() => { const r = document.getElementById('radius'); r.value = 300; r.dispatchEvent(new Event('input', {bubbles:true})); }""")
        page.wait_for_timeout(200)
        check("radius slider updates output", page.locator("#radiusOut").inner_text().strip() == "300 m",
              page.locator("#radiusOut").inner_text())
        check("West Field still GO at 300 m radius", page.locator("#verdictBox .verdict").get_attribute("data-verdict") == "GO")

        # ---- 6. weather failure path (simulated offline — its errors are expected)
        offline["on"] = True
        page.route("**/api.open-meteo.com/**", lambda route: route.abort())
        page.evaluate("FlyPassApp.state.weatherStatus = 'idle'")
        page.click('#siteChips [data-site="south-field"]')
        page.wait_for_function("() => FlyPassApp.state.weatherStatus === 'error'", timeout=15000)
        page.wait_for_timeout(200)
        check("weather error disables logging", page.locator("#btnLogFlight").is_disabled())
        check("weather card shows retry", page.locator("#btnWxRetry").count() >= 1)
        page.screenshot(path=str(SCREENS / "_tmp-weather-error.png"))
        page.unroute("**/api.open-meteo.com/**")
        page.locator("#weatherCard #btnWxRetry").click()
        page.wait_for_function("() => FlyPassApp.state.weatherStatus === 'ok'", timeout=20000)
        offline["on"] = False
        check("weather recovers after retry", page.evaluate("FlyPassApp.state.weatherStatus") == "ok")
        page.evaluate("""() => { const r = document.getElementById('radius'); r.value = 100; r.dispatchEvent(new Event('input', {bubbles:true})); }""")

        # ---- 7. logbook
        page.click('.tab[data-view="logbook"]')
        page.wait_for_timeout(400)
        rows = page.locator("#logBody tr").count()
        check("logbook lists 18 flights", rows == 18, rows)
        check("logbook has stats", page.locator("#logStats .stat").count() == 6)
        page.evaluate("document.getElementById('toast').className=''")
        page.wait_for_timeout(150)
        page.screenshot(path=str(SCREENS / "04-logbook.png"))

        page.fill("#logSearch", "South")
        page.wait_for_timeout(250)
        check("search filters rows", page.locator("#logBody tr").count() < 18 and page.locator("#logBody tr").count() >= 3,
              page.locator("#logBody tr").count())
        page.fill("#logSearch", "")
        page.select_option("#logVerdict", "CAUTION")
        page.wait_for_timeout(250)
        check("verdict filter shows only CAUTION rows", page.locator("#logBody tr").count() == 3,
              page.locator("#logBody tr").count())
        page.select_option("#logVerdict", "all")
        page.wait_for_timeout(250)

        # detail modal
        page.locator("#logBody tr").first.click()
        page.wait_for_selector("#modalBody .detail-head", timeout=5000)
        check("detail modal opens", "flight record" in page.locator("#modalBody").inner_text().lower())
        page.screenshot(path=str(SCREENS / "05-logbook-detail.png"))
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        check("Escape closes modal", page.locator("#modal").is_hidden())

        # CSV export
        with page.expect_download() as dl:
            page.click("#btnExportCsv")
        download = dl.value
        path = download.path()
        csv_text = Path(path).read_text(encoding="utf-8-sig")
        check("CSV export has header + 18 rows", csv_text.count("\n") >= 19 and csv_text.startswith("Date,Site,Lat,Lon"),
              csv_text[:80])
        check("CSV filename", download.suggested_filename.startswith("flypass-flight-log") and download.suggested_filename.endswith(".csv"),
              download.suggested_filename)

        # manual add
        page.click("#btnAddManual")
        page.wait_for_selector("#mSite", timeout=4000)
        page.fill("#mSite", "West Practice Field")
        page.fill("#mDuration", "25")
        page.fill("#mAlt", "90")
        page.fill("#mNotes", "Manual test entry")
        page.click("#btnSaveManual")
        page.wait_for_timeout(400)
        check("manual log adds a 19th record", page.evaluate("FlyPassApp.state.logs.length") == 19,
              page.evaluate("FlyPassApp.state.logs.length"))
        # validation: altitude over 400 is rejected
        page.click("#btnAddManual")
        page.wait_for_selector("#mAlt", timeout=4000)
        page.fill("#mSite", "West Practice Field")
        page.fill("#mAlt", "450")
        page.click("#btnSaveManual")
        page.wait_for_timeout(200)
        check("manual form rejects altitude above 400 ft", page.locator("#mError").is_visible() and
              page.evaluate("FlyPassApp.state.logs.length") == 19)
        page.click("#modal .btn-ghost")

        # delete the manual entry (two-step confirm)
        page.fill("#logSearch", "Manual test entry")
        page.wait_for_timeout(250)
        page.locator("#logBody tr").first.click()
        page.wait_for_selector("#btnDeleteLog", timeout=4000)
        page.click("#btnDeleteLog")
        page.wait_for_timeout(150)
        check("delete asks for confirmation", "confirm" in page.locator("#btnDeleteLog").inner_text().lower())
        page.click("#btnDeleteLog")
        page.wait_for_timeout(300)
        check("delete removes the record (back to 18)", page.evaluate("FlyPassApp.state.logs.length") == 18,
              page.evaluate("FlyPassApp.state.logs.length"))
        page.fill("#logSearch", "")
        page.wait_for_timeout(200)

        # ---- 8. quarterly report
        page.click('.tab[data-view="report"]')
        page.wait_for_timeout(400)
        rep = page.locator("#reportSheet").inner_text()
        check("report computed for Q4 2026", "Q4 2026" in rep and "Quarterly Flight Safety Report" in rep, rep[:120])
        check("report KPIs rendered (7)", page.locator(".report-kpi").count() == 7)
        check("report chart drawn", page.locator(".report-chart rect").count() >= 3)
        page.evaluate("document.getElementById('toast').className=''")
        page.wait_for_timeout(150)
        page.screenshot(path=str(SCREENS / "06-report.png"), full_page=True)
        pdf = page.pdf(format="A4", print_background=True)
        (SCREENS / "11-report-print-preview.pdf").write_bytes(pdf)
        check("print stylesheet produces a 1+ page PDF", len(pdf) > 20000, len(pdf))

        # ---- 9. degree planner (GradBuddy API, live)
        page.click('.tab[data-view="planner"]')
        page.wait_for_function("() => document.querySelector('#planResult .plan-title') !== null", timeout=40000)
        page.wait_for_timeout(300)
        title = page.locator("#planResult .plan-title").inner_text()
        check("GradBuddy plan returned a title", "Borrow" in title or "Repay" in title or len(title) > 10, title)
        check("plan tiles rendered (6)", page.locator("#planResult .plan-tile").count() == 6,
              page.locator("#planResult .plan-tile").count())
        link = page.locator("#planLink").get_attribute("href") or ""
        check("GradBuddy plan link present", link.startswith("https://uat.gradbuddy.io/undergrad-planner?plan="), link[:60])
        check("colleges loaded for MN", page.locator("#plCollege option").count() > 10,
              page.locator("#plCollege option").count())
        check("majors loaded", page.locator("#plMajor option").count() > 50, page.locator("#plMajor option").count())
        page.evaluate("document.getElementById('toast').className=''")
        page.wait_for_timeout(150)
        page.screenshot(path=str(SCREENS / "07-degree-planner.png"), full_page=True)
        # switch to another state and run again
        page.select_option("#plState", "TX")
        page.wait_for_function("() => document.querySelectorAll('#plCollege option').length > 20 && document.querySelector('#plCollege option').textContent.indexOf('Loading') < 0", timeout=20000)
        page.select_option("#plCollege", index=0)
        page.wait_for_timeout(1500)
        page.click("#btnPlan")
        page.wait_for_function("() => document.querySelector('#planResult .plan-title') !== null", timeout=40000)
        check("second plan (TX) renders", page.locator("#planResult .plan-tile").count() == 6)

        # ---- 10. about / zone directory
        page.click('.tab[data-view="about"]')
        page.wait_for_timeout(300)
        zt = page.locator("#zoneBody").inner_text()
        check("zone directory lists 7 zones", page.locator("#zoneBody tr").count() == 7)
        check("expired zone flagged", "Expired" in zt)
        check("seasonal zone out of season", "Out of season" in zt)
        check("active TFR flagged active", "Active until" in zt)
        page.screenshot(path=str(SCREENS / "08-data-about.png"), full_page=True)

        # ---- 11. persistence across reload
        page.reload(wait_until="load")
        page.wait_for_selector("body.ready", timeout=20000)
        check("logs persist after reload (18)", page.evaluate("FlyPassApp.state.logs.length") == 18,
              page.evaluate("FlyPassApp.state.logs.length"))
        check("no console errors / failed requests on desktop", len(errors) == 0, json.dumps(errors[:5]))

        ctx.close()

        # ------------------------------------------------------------ mobile 390
        mctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="en-US", timezone_id="America/Chicago",
                                   device_scale_factor=2, is_mobile=True, has_touch=True)
        mpage = mctx.new_page()
        merrors = []
        mpage.on("console", lambda m: merrors.append(m.text) if m.type == "error" else None)
        mpage.on("pageerror", lambda e: merrors.append(str(e)))
        mpage.goto(url, wait_until="load")
        mpage.wait_for_selector("body.ready", timeout=20000)
        mpage.wait_for_function("() => FlyPassApp.state.weatherStatus === 'ok'", timeout=30000)
        mpage.wait_for_timeout(500)
        overflow = mpage.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        check("mobile 390: no horizontal overflow", overflow <= 1, overflow)
        mpage.screenshot(path=str(SCREENS / "09-phone-check.png"))
        mpage.click('.tab[data-view="logbook"]')
        mpage.wait_for_timeout(500)
        overflow2 = mpage.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        check("mobile 390: logbook no page overflow", overflow2 <= 1, overflow2)
        mpage.screenshot(path=str(SCREENS / "10-phone-logbook.png"))
        mpage.click('.tab[data-view="report"]')
        mpage.wait_for_timeout(400)
        mpage.screenshot(path=str(SCREENS / "12-phone-report.png"), full_page=True)
        check("mobile: no console errors", len(merrors) == 0, json.dumps(merrors[:3]))
        mctx.close()

        browser.close()
    httpd.shutdown()

    failed = [r for r in RESULTS if not r[1]]
    print("\n%d checks, %d failed" % (len(RESULTS), len(failed)))
    if failed:
        for name, _, detail in failed:
            print("  FAILED:", name, "—", detail)
        sys.exit(1)


if __name__ == "__main__":
    main()
