# FlyPass

**Flight approval & flight logbook for university drone clubs.**
Know before you fly — and keep the record that proves it.

> **Live app:** <https://jin010511.github.io/flypass/>
> **Demo video (2:53):** <https://youtu.be/rESO4A_hr2Y>
> **Code:** this repository. No build step, no account, no API key — `python3 -m http.server` in this folder is the whole install.
> **Event:** Cosmo Hacks 2026 · **College/University division** · solo entry by JinGyu Kim.

---

## The problem

Every university drone club runs the same 30-second question before a flight — *can we fly here, today, right now?* — and then answers it in a group chat. The answer is buried across an airport control zone, a temporary flight restriction, a hospital helipad, a watershed rule, the weather, and five pieces of paperwork that live on someone's laptop. Months later, when the student-org office or the faculty advisor asks what the club flew this quarter, the record is a scrollback and a half-forgotten spreadsheet.

FlyPass puts the check and the record in one place:

1. **Drop a pin, set a radius → instant GO / CAUTION / NO-GO** with the exact zone, distance and rule behind it.
2. **Pre-flight checklist** that reads the club's own aircraft and pilot records and the live weather, and refuses to log a flight that is not ready.
3. **Shared club logbook** saved in the browser, with search, detail records and CSV export.
4. **Quarterly safety report** that turns the logbook into a printable one-pager for the advisor.
5. **Degree Cost & Aid Planner** powered by the **GradBuddy Plan API** — because a drone club is still a student club, and the cost of staying enrolled is the bigger thing members are deciding.

## What it does

| | |
| --- | --- |
| **Interactive airspace map** | Leaflet map of the demo region with controlled airspace, prohibited areas, restricted buffers, temporary restrictions and seasonal zones. Click anywhere (or pick an approved site) and drag the flight-radius slider (25–300 m). Every zone is tested for the pin *and* the radius. |
| **Three-colour verdict** | **GO** / **CAUTION** / **NO-GO** from one rule engine: airspace severity + live weather against the club SOP. Each reason lists the governing rule and its authority, and the nearest active zone is always shown. |
| **Time-aware zones** | Zones carry `active_from` / `active_to` or a `season`. The active Hillcrest TFR raises NO-GO; the expired civic-event TFR and the out-of-season wildlife area drop out of the check automatically and are labelled in the zone directory. |
| **Live weather** | Temperature, sustained wind, gusts, rain chance, visibility and conditions from Open-Meteo, evaluated against published club limits: wind 8/12 m/s, gusts 12/16 m/s, rain chance 40/70 %, visibility 3/1.6 km, thunderstorm no-go, battery temperature −5…38 °C. If the weather call fails the flight cannot be logged and a retry is offered. |
| **Pre-flight checklist** | Aircraft registration, club insurance, pilot certificate, faculty advisor approval, battery ≥ 30 % and weather. The first three check the selected aircraft and pilot records against today's date; advisor approval is a deliberate human tick with a reference field. |
| **Gated logging** | The log button unlocks only when the verdict is not NO-GO, all six checklist items pass, and — for CAUTION flights — an authorization reference is recorded. Max altitude is capped at 400 ft AGL. |
| **Shared logbook** | 16 sample flights ship in the book. Add flights from the check or manually, search, filter by pilot / verdict / quarter, open a detail record with the checklist snapshot and the reasons behind the verdict, delete with confirmation, and export the filtered log as CSV. Stored in `localStorage`; no server. |
| **Quarterly report** | Pick a quarter → KPIs (flights, hours, active pilots, sites, caution-flagged, checklist compliance, incidents), a stacked monthly chart, breakdowns by pilot, aircraft and site, every controlled-airspace flight with its authorization reference, data-basis notes and signature lines. `Print / Save as PDF` uses a dedicated print stylesheet. |
| **Degree Cost & Aid Planner** | Pick a state, college, major and family income → `POST https://plan.gradbuddy.io/v1/plan` returns the GradBuddy plan: estimated yearly cost, grants, starting salary, total borrowed, total repaid, monthly payment, borrowing by loan source, and a signed GradBuddy link the student can reopen. |
| **Data & About** | Every source, limit, licence and the live zone directory, plus the AI disclosure and a one-click demo reset. |

## Screens

| Flight Check — GO | Flight Check — CAUTION (controlled airspace) |
| --- | --- |
| ![GO](screens/01-flight-check-go.png) | ![CAUTION](screens/02-flight-check-caution.png) |

| Flight Check — NO-GO (active TFR) | Logbook |
| --- | --- |
| ![NO-GO](screens/03-flight-check-nogo.png) | ![Logbook](screens/04-logbook.png) |

| Flight detail record | Quarterly safety report |
| --- | --- |
| ![Detail](screens/05-logbook-detail.png) | ![Report](screens/06-report.png) |

| Degree Planner (GradBuddy Plan API) | Data & About |
| --- | --- |
| ![Planner](screens/07-degree-planner.png) | ![About](screens/08-data-about.png) |

On a 390 px phone the verdict and map come first and the masthead tabs scroll:

| Phone — Flight Check | Phone — Logbook |
| --- | --- |
| ![Phone check](screens/09-phone-check.png) | ![Phone logbook](screens/10-phone-logbook.png) |

## Try it

**Online:** <https://jin010511.github.io/flypass/> — nothing to install, no login.

**Watch:** the 2:53 demo video — <https://youtu.be/rESO4A_hr2Y>

**Locally:**

```bash
git clone https://github.com/jin010511/flypass.git
cd flypass
python3 -m http.server 8000
# open http://localhost:8000
```

(The page fetches three GeoJSON files, so open it over HTTP rather than `file://`.)

### A 60-second tour

1. **Flight Check** opens on *West Practice Field* → **GO**, weather OK, 5 of 6 checklist items auto-pass.
2. Tick **Advisor approval**, press **Log flight** → the flight lands in the logbook.
3. Click **Airport Perimeter Lot** → **CAUTION** (inside the KMBR control zone). The log button stays locked until an **authorization reference** is entered.
4. Click **Hillcrest Staging Area** → **NO-GO** (inside the active Hillcrest TFR). Logging is disabled.
5. **Logbook** → search, filter, open a record, export CSV. **Quarterly Report** → print preview. **Degree Planner** → GradBuddy plan. **Data & About** → zone directory and sources.

## How it decides

```
data/airspace.geojson ──► FAirspace.evaluate(lat, lon, radius, zones, now)
                             │  point-in-polygon / dist to circle or polygon edge
                             │  timed + seasonal zone state
                             ▼
Open-Meteo (live) ─────────► FWeather.evaluate(weather)  ──► max(level) ──► GO / CAUTION / NO-GO
                             │
aircraft / pilot / insurance records + battery + advisor tick ──► checklist
                             │
                             ▼
        log button enabled only if: not NO-GO · checklist 6/6 · auth ref present for CAUTION
                             ▼
        FLogbook (localStorage) ──► logbook · CSV · quarterly report
```

- **Severity:** 0 = GO, 1 = CAUTION, 2 = NO-GO. Any overlapping zone raises the level to its own verdict; airspace and weather combine by maximum.
- **Overlap test:** a circle zone is hit when `haversine(pin, centre) − radius ≤ flight radius`; a polygon zone when the pin is inside or the pin is within `flight radius` of the boundary. The reason text says how deep inside or by how many metres the radius overlaps.
- **Time-aware zones:** `active_from`/`active_to` are ISO UTC timestamps; `season` is `[startMonth, startDay, endMonth, endDay]`. Inactive zones are drawn greyed and excluded from the check.
- **Weather limits (club SOP):** sustained wind caution ≥ 8 / no-go ≥ 12 m/s; gusts 12 / 16 m/s; rain chance 40 / 70 % or ≥ 0.5 mm falling; visibility caution < 3 km / no-go < 1.6 km; thunderstorm code no-go; temperature < −5 °C or > 38 °C caution.
- **Log rules:** NO-GO is never logged; CAUTION requires an authorization reference; altitude must be 0–400 ft AGL; duration 1–480 min; checklist 6/6.

Rates and limits are constants in `js/airspace.js` / `js/weather.js` / `data/airspace.geojson` and are printed in the app's Data & About tab.

## Data sources & limits

| Source | What it is | Limit |
| --- | --- | --- |
| **Demo airspace** (`data/airspace.geojson`) | **Synthetic** dataset for a fictional region — *Northgate University · Millbrook County* — with 7 zones: airport control zone, active TFR, correctional-facility prohibited area, hospital helipad buffer, watershed, seasonal wildlife area and an expired TFR. Modelled on real-world categories. | **Not real airspace. Not for flight planning.** To use with real data, replace this one file with official FAA UAS Facility Map / LAANC and NOTAM data (or your national CAA's equivalent) using the same properties; the rule engine is unchanged. |
| **Basemap** (`data/basemap.geojson`) | Hand-built vector map (roads, river, lake, reservoir, parks, campus and airport buildings) generated by `tools/build_data.py` in the same fictional region, rendered locally with Leaflet 1.9.4. | Illustrative; no tile server, no tracking, works offline. |
| **Weather** (Open-Meteo, CC BY 4.0) | Live `current` + `hourly` forecast for the selected coordinates (the demo region's coordinates sit at 30.28 °N, 97.75 °W so the reading is real). | Forecast, not an on-site anemometer. The demo region itself is fictional. |
| **GradBuddy Plan API** (`plan.gradbuddy.io/v1`) | Colleges (`GET /v1/colleges?state=`), majors (`GET /v1/colleges/{id}/majors`) and plans (`POST /v1/plan`). Called straight from the browser; CORS is enabled by GradBuddy. | Estimates come from GradBuddy's federal cost and earnings data and are theirs, not ours. The link GradBuddy signs carries the student's details but not family income. Not financial advice. |
| **Club records** (`js/sample-data.js`) | Fictional aircraft, pilots, insurance policy and 16 sample flights. | Sample data for the demo. |

Licences: Leaflet 1.9.4 (BSD-2-Clause) · Inter & JetBrains Mono (SIL OFL 1.1, vendored woff2) · Open-Meteo data (CC BY 4.0).

## GradBuddy Plan API integration

```http
POST https://plan.gradbuddy.io/v1/plan
content-type: application/json

{ "person": { "college": 174066, "major": "Aerospace, Aeronautical and Astronautical Engineering",
              "degree_type": "bachelors", "state": "MN", "family_income": 60000 } }
```

FlyPass renders the response's `explanation.title/lead/details`, `person` cost and aid estimates,
`result.total_borrowed`, `result.total_cost`, `minimum.total_cost`, `headline.monthly_payment`,
`headline.breakdown.loans` and the signed `link.url` (opened on GradBuddy). Request errors (HTTP 400
with `error`) are surfaced in the UI. Requests go from the browser directly to GradBuddy — no proxy.

## Architecture

```
index.html            all five views, static skeleton
css/app.css           light aviation-ops theme, three-colour verdict system, print stylesheet
js/geo.js             haversine, point-in-polygon, distance to segment/ring, circle → ring
js/airspace.js        zone normaliser, time/season state, overlap evaluation (GO/CAUTION/NO-GO)
js/weather.js         Open-Meteo fetch + club SOP evaluation
js/logbook.js         localStorage persistence, seeding, quarters, stats, CSV
js/gradbuddy.js       GradBuddy Plan API client (colleges, majors, plan)
js/sample-data.js     fictional club: aircraft, pilots, insurance, 16 sample flights, US states
js/app.js             controller: routing, Leaflet map, renders, events
data/*.geojson        demo basemap, airspace and approved sites
vendor/leaflet/       Leaflet 1.9.4 (BSD-2-Clause)
fonts/                Inter, JetBrains Mono (SIL OFL 1.1)
tools/build_data.py   deterministic generator for the demo region GeoJSON
tools/test_app.py     Playwright end-to-end test (57 checks) + screenshots
tools/record_demo.py  Playwright + speech + ffmpeg demo video pipeline
screens/              screenshots used in this README (and the print preview PDF)
```

No framework, no bundler, no server, no analytics. Everything in the browser.

## Privacy

No account, no server, no cookies, no tracking. The logbook and UI state live in this browser's
`localStorage`. The only network requests are Open-Meteo (weather), GradBuddy (planner) and the
GradBuddy plan link if opened. *Data & About → Reset demo data* clears the logbook.

## Testing

`python3 tools/test_app.py` serves the folder and drives it in headless Chromium (Playwright) at
1440 × 1120 and 390 × 844:

- default site GO, weather tiles, checklist 5/6 → 6/6, log button gating
- logging a GO flight and a CAUTION flight; NO-GO and prohibited-area pins cannot be logged
- radius slider re-evaluation; dropped pin; simulated weather outage → retry → recovery
- logbook search, verdict filter, detail modal, Escape, CSV download, manual add (with validation), two-step delete
- quarterly report KPIs, chart and print stylesheet PDF
- live GradBuddy plan for MN and TX, plan link, college/major lists
- zone directory states (active / expired / out of season)
- persistence across reload, mobile layout without horizontal overflow
- **no console errors and no failed requests** outside the simulated offline window

Result: **57 checks, 0 failed**.

## AI disclosure

Built for Cosmo Hacks 2026 during the official build window (Dec 20, 2026 – Jan 19, 2027 KST) as a
brand-new project; no code, design, data or copy was reused from any earlier entry. AI assistants
(a coding assistant and Pickle, a personal AI assistant) helped write the code, README and demo
video narration. All external libraries and data sources are listed above; every number in the app
is computed from the demo dataset, the live weather API or the GradBuddy API. The airspace dataset is
synthetic and the app says so on every screen that shows it.

## Team

Solo entry — **JinGyu Kim** (College/University division).

## Licence

MIT — see [LICENSE](LICENSE). Third-party components keep their own licences (see above).
