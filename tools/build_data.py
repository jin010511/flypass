#!/usr/bin/env python3
"""Generate FlyPass's synthetic demo region: vector basemap, airspace zones and approved sites.

Everything produced here is authored for the Cosmo Hacks 2026 demo. The region
("Northgate University · Millbrook County") is FICTIONAL and the airspace zones are
NOT real-world airspace. The coordinates sit at 30.28 N, 97.75 W only so that the live
weather call (Open-Meteo) returns a real reading for the demo pin.

Run:  python3 tools/build_data.py
Writes: data/basemap.geojson, data/airspace.geojson, data/sites.geojson
"""
from __future__ import annotations

import json
import math
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
DATA.mkdir(exist_ok=True)

LAT0, LON0 = 30.2800, -97.7500
M_LAT = 110860.0
M_LON = 110860.0 * math.cos(math.radians(LAT0))

rng = random.Random(20261220)


def ll(x: float, y: float) -> list[float]:
    """Local metres (east, north) -> [lon, lat]."""
    return [round(LON0 + x / M_LON, 6), round(LAT0 + y / M_LAT, 6)]


# ------------------------------------------------------------------ shapes (metres)
def circle_pts(cx, cy, r, n=72, start=0.0):
    return [(cx + r * math.cos(start + 2 * math.pi * i / n),
             cy + r * math.sin(start + 2 * math.pi * i / n)) for i in range(n)]


def ellipse_pts(cx, cy, rx, ry, rot_deg=0.0, n=56):
    a = math.radians(rot_deg)
    ca, sa = math.cos(a), math.sin(a)
    out = []
    for i in range(n):
        t = 2 * math.pi * i / n
        px, py = rx * math.cos(t), ry * math.sin(t)
        out.append((cx + px * ca - py * sa, cy + px * sa + py * ca))
    return out


def rect_pts(cx, cy, w, h, rot_deg=0.0):
    a = math.radians(rot_deg)
    ca, sa = math.cos(a), math.sin(a)
    out = []
    for dx, dy in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)):
        out.append((cx + dx * ca - dy * sa, cy + dx * sa + dy * ca))
    return out


def buffer_line_pts(points, half_w):
    """Polygon around a polyline (flat mitred ends)."""
    left, right = [], []
    n = len(points)
    for i, (x, y) in enumerate(points):
        if i == 0:
            dx, dy = points[1][0] - x, points[1][1] - y
        elif i == n - 1:
            dx, dy = x - points[i - 1][0], y - points[i - 1][1]
        else:
            dx1, dy1 = x - points[i - 1][0], y - points[i - 1][1]
            dx2, dy2 = points[i + 1][0] - x, points[i + 1][1] - y
            l1, l2 = math.hypot(dx1, dy1) or 1, math.hypot(dx2, dy2) or 1
            dx, dy = dx1 / l1 + dx2 / l2, dy1 / l1 + dy2 / l2
        L = math.hypot(dx, dy) or 1
        nx, ny = -dy / L * half_w, dx / L * half_w
        left.append((x + nx, y + ny))
        right.append((x - nx, y - ny))
    return left + right[::-1]


def ring(pts_m):
    pts = [ll(x, y) for x, y in pts_m]
    if pts[0] != pts[-1]:
        pts.append(pts[0])
    return pts


def poly_feature(pts_m, props):
    return {"type": "Feature", "properties": props,
            "geometry": {"type": "Polygon", "coordinates": [ring(pts_m)]}}


def line_feature(pts_m, props):
    return {"type": "Feature", "properties": props,
            "geometry": {"type": "LineString", "coordinates": [ll(x, y) for x, y in pts_m]}}


def point_feature(x, y, props):
    return {"type": "Feature", "properties": props,
            "geometry": {"type": "Point", "coordinates": ll(x, y)}}


# ------------------------------------------------------------------ landscape
RESERVOIR = dict(cx=-4000, cy=3300, rx=1250, ry=980)
LAKE = dict(cx=-3400, cy=-1700, rx=430, ry=300)
PARK = dict(cx=-3400, cy=-1700, rx=1150, ry=880)
CAMPUS = dict(cx=-1200, cy=500, w=1750, h=1500, rot=8)
AIRPORT = dict(cx=4000, cy=2800)
STADIUM = dict(cx=-50, cy=250, rx=190, ry=150)
HELIPAD = dict(cx=-600, cy=2400, r=45)

RIVER = [(-4000, 3300), (-3450, 2750), (-3050, 1900), (-2850, 1000), (-2600, 150),
         (-2250, -650), (-1650, -1250), (-700, -1900), (450, -2300), (1600, -2800),
         (2700, -3800), (4100, -4700), (5600, -5200)]


def inside_ellipse(x, y, e, pad=0.0):
    return ((x - e["cx"]) / (e["rx"] + pad)) ** 2 + ((y - e["cy"]) / (e["ry"] + pad)) ** 2 <= 1.0


def in_water(x, y):
    if inside_ellipse(x, y, RESERVOIR, 60):
        return True
    if inside_ellipse(x, y, LAKE, 40):
        return True
    # river corridor
    for (x1, y1), (x2, y2) in zip(RIVER, RIVER[1:]):
        dx, dy = x2 - x1, y2 - y1
        L2 = dx * dx + dy * dy
        t = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / L2))
        px, py = x1 + t * dx, y1 + t * dy
        if math.hypot(x - px, y - py) < 95:
            return True
    return False


def in_airport_strip(x, y):
    return 2950 <= x <= 5100 and 2360 <= y <= 3120


def in_park(x, y):
    # the park keeps its interior free of minor streets except a loop road
    return inside_ellipse(x, y, PARK, -110)


# ------------------------------------------------------------------ basemap
base = []

# parks & campus ground
base.append(poly_feature(ellipse_pts(PARK["cx"], PARK["cy"], PARK["rx"], PARK["ry"], -12, 72),
                         {"layer": "park", "name": "Cedar Ridge Park"}))
base.append(poly_feature(ellipse_pts(-2300, -480, 320, 170, 28, 40),
                         {"layer": "park", "name": "Riverside Park"}))
base.append(poly_feature(rect_pts(CAMPUS["cx"], CAMPUS["cy"], CAMPUS["w"], CAMPUS["h"], CAMPUS["rot"]),
                         {"layer": "campus", "name": "Northgate University"}))
base.append(poly_feature(ellipse_pts(-1500, -1620, 260, 150, 6, 36),
                         {"layer": "park", "name": "South Intramural Fields"}))
base.append(poly_feature(ellipse_pts(-2100, 400, 300, 190, -8, 36),
                         {"layer": "park", "name": "West Practice Field"}))
base.append(poly_feature(ellipse_pts(STADIUM["cx"], STADIUM["cy"], STADIUM["rx"] + 26, STADIUM["ry"] + 22, 0, 40),
                         {"layer": "building", "name": "Northgate Stadium"}))
base.append(poly_feature(ellipse_pts(STADIUM["cx"], STADIUM["cy"], STADIUM["rx"] - 70, STADIUM["ry"] - 62, 0, 32),
                         {"layer": "park", "name": "Stadium field"}))

# water
base.append(poly_feature(ellipse_pts(RESERVOIR["cx"], RESERVOIR["cy"], RESERVOIR["rx"], RESERVOIR["ry"], 0, 64),
                         {"layer": "water", "name": "Millbrook Reservoir"}))
base.append(poly_feature(ellipse_pts(LAKE["cx"], LAKE["cy"], LAKE["rx"], LAKE["ry"], -20, 48),
                         {"layer": "water", "name": "Mirror Lake"}))
base.append(poly_feature(buffer_line_pts(RIVER, 52), {"layer": "water", "name": "Millbrook River"}))

# pond near campus
base.append(poly_feature(ellipse_pts(-2050, 1350, 120, 85, 20, 24),
                         {"layer": "water", "name": "Campus Pond"}))

# major roads (curved polylines)
MAJOR = {
    "Millbrook Pike": [(-5600, -1250), (-4200, -850), (-3000, -700), (-1700, -760), (-400, -620),
                       (900, -650), (2300, -700), (3800, -900), (5600, -1000)],
    "University Avenue": [(-4700, 1350), (-3000, 1150), (-1900, 950), (-900, 700), (0, 600),
                          (1200, 600), (2400, 800), (3300, 1500), (3900, 2200), (4400, 2350)],
    "Cedar Ridge Road": [(-2500, 5600), (-2450, 4200), (-2500, 2900), (-2700, 1500), (-2600, 300),
                         (-2300, -900), (-2200, -2100), (-2100, -3400), (-2000, -4600)],
    "Hillcrest Highway": [(560, -5600), (1300, -4400), (2100, -3300), (3000, -2600), (4100, -2300),
                          (5600, -2100)],
    "North Avenue": [(150, 5600), (120, 3600), (160, 1800), (50, 800), (0, 600)],
}
for name, pts in MAJOR.items():
    base.append(line_feature(pts, {"layer": "road", "road_class": "major", "name": name}))

# minor street grid, sampled around water, park interior and the airfield
STEP = 470
xs = list(range(-4560, 4561, STEP))
ys = list(range(-4080, 4081, STEP))


def runs(points, ok):
    out, cur = [], []
    for p in points:
        if ok(*p):
            cur.append(p)
        else:
            if len(cur) >= 2:
                out.append(cur)
            cur = []
    if len(cur) >= 2:
        out.append(cur)
    return out


def ok_ground(x, y):
    return not (in_water(x, y) or in_park(x, y) or in_airport_strip(x, y)
                or inside_ellipse(x, y, STADIUM, 40) or inside_ellipse(x, y, dict(cx=-2300, cy=-480, rx=330, ry=180), 30)
                or inside_ellipse(x, y, dict(cx=-1500, cy=-1620, rx=280, ry=170), 20)
                or inside_ellipse(x, y, dict(cx=-2100, cy=400, rx=320, ry=205), 20)
                or inside_ellipse(x, y, dict(cx=-2050, cy=1350, rx=150, ry=115), 10))


for i, x0 in enumerate(xs):
    jitter = rng.uniform(-28, 28)
    pts = [(x0 + jitter, float(y)) for y in range(-4460, 4461, 110)]
    for run in runs(pts, ok_ground):
        if math.hypot(run[-1][0] - run[0][0], run[-1][1] - run[0][1]) > 240:
            base.append(line_feature(run, {"layer": "road", "road_class": "minor", "name": ""}))

for i, y0 in enumerate(ys):
    jitter = rng.uniform(-28, 28)
    pts = [(float(x), y0 + jitter) for x in range(-4860, 4861, 110)]
    for run in runs(pts, ok_ground):
        if math.hypot(run[-1][0] - run[0][0], run[-1][1] - run[0][1]) > 240:
            base.append(line_feature(run, {"layer": "road", "road_class": "minor", "name": ""}))

# park loop road
loop = ellipse_pts(PARK["cx"], PARK["cy"], PARK["rx"] - 60, PARK["ry"] - 55, -12, 64)
base.append(line_feature(loop + [loop[0]], {"layer": "road", "road_class": "minor", "name": "Cedar Ridge Loop"}))

# campus buildings
CAMPUS_BUILDINGS = [
    (-1750, 950, 130, 70), (-1560, 900, 95, 95), (-1780, 640, 150, 75), (-1560, 560, 100, 80),
    (-1330, 980, 120, 70), (-860, 1020, 130, 70), (-620, 900, 110, 80), (-680, 620, 140, 70),
    (-620, 330, 120, 70), (-880, 90, 150, 70), (-1220, 60, 140, 80), (-1550, 120, 120, 70),
    (-1860, 250, 110, 65), (-1120, 1080, 100, 60), (-900, 420, 80, 60),
]
for i, (cx, cy, w, h) in enumerate(CAMPUS_BUILDINGS):
    base.append(poly_feature(rect_pts(cx, cy, w, h, 8), {"layer": "building", "name": f"Campus building {i + 1}"}))
# quad lawn
base.append(poly_feature(ellipse_pts(-1100, 520, 150, 110, 8, 32), {"layer": "park", "name": "Campus Quad"}))

# stadium details already added above; hospital + helipad
base.append(poly_feature(rect_pts(-600, 2600, 180, 95, 0), {"layer": "building", "name": "St. Anne Hospital"}))
base.append(poly_feature(circle_pts(HELIPAD["cx"], HELIPAD["cy"], HELIPAD["r"], 24),
                         {"layer": "apron", "name": "Helipad"}))

# correctional facility compound
base.append(poly_feature(rect_pts(1300, -2900, 430, 350, 0), {"layer": "building", "name": "Correctional facility"}))
base.append(poly_feature(rect_pts(1230, -2850, 130, 70, 0), {"layer": "park", "name": "Yard"}))
base.append(poly_feature(rect_pts(1420, -2960, 150, 70, 0), {"layer": "park", "name": "Yard"}))

# airfield
base.append(poly_feature(rect_pts(4000, 2800, 1950, 52, 0), {"layer": "runway", "name": "Runway 09/27"}))
base.append(line_feature([(3150, 2650), (4850, 2650)], {"layer": "taxiway", "name": "Taxiway A"}))
base.append(line_feature([(3300, 2800), (3300, 2650)], {"layer": "taxiway", "name": "Connector"}))
base.append(line_feature([(4700, 2800), (4700, 2650)], {"layer": "taxiway", "name": "Connector"}))
base.append(poly_feature(rect_pts(4790, 2540, 420, 150, 0), {"layer": "apron", "name": "Apron"}))
base.append(poly_feature(rect_pts(5030, 2420, 130, 80, 0), {"layer": "building", "name": "Terminal"}))
base.append(poly_feature(rect_pts(3600, 2530, 120, 80, 0), {"layer": "building", "name": "Hangar"}))

# a few Old Mill buildings
for i in range(11):
    cx = rng.uniform(120, 1500)
    cy = rng.uniform(-2150, -950)
    if in_water(cx, cy):
        continue
    base.append(poly_feature(rect_pts(cx, cy, rng.uniform(45, 95), rng.uniform(40, 80), rng.uniform(-10, 10)),
                             {"layer": "building", "name": ""}))

# labels
LABELS = [
    ("Northgate University", "place", -1780, 1180),
    ("Millbrook Regional Airport · KMBR", "place", 4030, 3160),
    ("Cedar Ridge Park", "place", -3960, -2250),
    ("Mirror Lake", "water", -3480, -1830),
    ("Millbrook Reservoir", "water", -4000, 3600),
    ("St. Anne Hospital", "place", -600, 2800),
    ("Millbrook River", "water", -1500, -800),
    ("NORTHGATE", "neighborhood", -2500, 3600),
    ("OLD MILL", "neighborhood", 760, -1550),
    ("AIRPORT DISTRICT", "neighborhood", 2600, 1250),
    ("HILLCREST", "neighborhood", 900, -4200),
    ("CEDAR RIDGE", "neighborhood", -4650, -650),
    ("Millbrook Pike", "road", -600, -640),
    ("University Avenue", "road", 760, 590),
    ("Cedar Ridge Road", "road", -2300, 3750),
    ("Hillcrest Highway", "road", 3850, -2180),
    ("North Avenue", "road", 60, 4250),
]
for name, cls, x, y in LABELS:
    base.append(point_feature(x, y, {"layer": "label", "label_class": cls, "name": name}))

basemap = {"type": "FeatureCollection", "name": "flypass_demo_basemap", "features": base}

# ------------------------------------------------------------------ airspace zones
park_ring = ellipse_pts(PARK["cx"], PARK["cy"], PARK["rx"], PARK["ry"], -12, 72)

zones = [
    dict(id="ctr-kmbr", name="Millbrook Regional Airport Control Zone", short="KMBR Control Zone",
         type="controlled", verdict="caution", shape="circle", center=(4000, 2800), radius_m=4100,
         authority="FAA-style Class D surface area (demo rule)",
         rule="Authorization required before flight (LAANC-style). Follow any altitude cap and stay below 400 ft AGL.",
         short_rule="Authorization required", label_at=(1850, 3900)),
    dict(id="tfr-hillcrest", name="TFR — Emergency response operations (Hillcrest)", short="Hillcrest TFR",
         type="temporary", verdict="no_go", shape="circle", center=(3600, -3700), radius_m=1300,
         authority="FAA-style Temporary Flight Restriction (demo NOTAM)",
         rule="All drone flights are prohibited while this restriction is active.",
         short_rule="Prohibited while active",
         active_from="2026-12-18T12:00:00Z", active_to="2027-01-25T23:59:00Z", label_at=(3600, -3080)),
    dict(id="prison-millbrook", name="Millbrook State Correctional Facility", short="Correctional Facility",
         type="prohibited", verdict="no_go", shape="circle", center=(1300, -2900), radius_m=1000,
         authority="Millbrook County ordinance 12-4 (demo)",
         rule="No drone operation over or within the secure perimeter buffer.",
         short_rule="Prohibited area", label_at=(1300, -2900)),
    dict(id="helipad-stanne", name="St. Anne Hospital Helipad Buffer", short="St. Anne Helipad Buffer",
         type="restricted", verdict="caution", shape="circle", center=(-600, 2400), radius_m=900,
         authority="Club SOP — hospital buffer (demo)",
         rule="Avoid the helipad approach corridor. Call hospital operations before flying inside this buffer.",
         short_rule="Hospital helipad buffer", label_at=(-450, 3150)),
    dict(id="reservoir-millbrook", name="Millbrook Reservoir Watershed", short="Millbrook Reservoir",
         type="restricted", verdict="caution", shape="circle", center=(-4000, 3300), radius_m=1350,
         authority="Millbrook Water Utility ordinance (demo)",
         rule="Drinking-water watershed: flights over open water need a utility permit.",
         short_rule="Watershed permit needed", label_at=(-4000, 2550)),
    dict(id="seasonal-cedar", name="Cedar Ridge Park — Wildlife Protection Area", short="Cedar Ridge Wildlife Area",
         type="seasonal", verdict="caution", shape="polygon", ring=park_ring,
         authority="Millbrook Parks seasonal rule (demo)",
         rule="Seasonal restriction: nesting season. No flights inside the park boundary April 1 – August 31.",
         short_rule="Seasonal · Apr 1 – Aug 31", season=[4, 1, 8, 31], label_at=(-3900, -1250)),
    dict(id="tfr-expired", name="TFR — Civic event (expired)", short="Civic Event TFR",
         type="temporary", verdict="no_go", shape="circle", center=(-3500, -3050), radius_m=900,
         authority="FAA-style Temporary Flight Restriction (demo NOTAM)",
         rule="Expired. Kept in the dataset to show how timed zones drop out of the check.",
         short_rule="Expired",
         active_from="2026-12-01T00:00:00Z", active_to="2026-12-08T23:59:00Z", label_at=(-3500, -3050)),
]

zone_features = []
for z in zones:
    if z["shape"] == "circle":
        geom = {"type": "Polygon", "coordinates": [ring(circle_pts(z["center"][0], z["center"][1], z["radius_m"], 72))]}
    else:
        geom = {"type": "Polygon", "coordinates": [ring(z["ring"])]}
    props = {k: v for k, v in z.items() if k not in ("center", "ring", "label_at")}
    if z["shape"] == "circle":
        props["center_lonlat"] = ll(*z["center"])
    props["label_lonlat"] = ll(*z["label_at"])
    if "center" in z:
        props["center_m"] = list(z["center"])
    props["label_m"] = list(z["label_at"])
    zone_features.append({"type": "Feature", "properties": props, "geometry": geom})

airspace = {"type": "FeatureCollection", "name": "flypass_demo_airspace",
            "metadata": {
                "title": "FlyPass synthetic demo airspace — NOT real airspace",
                "region": "Northgate University · Millbrook County (fictional)",
                "created": "2026-12-20",
                "note": "Demo data authored for Cosmo Hacks 2026. Do not use for real flight planning."},
            "features": zone_features}

# ------------------------------------------------------------------ approved sites
sites_m = [
    ("west-field", "West Practice Field", -2100, 400, "Open grass field west of campus — club-approved.", 0, 0),
    ("south-field", "South Intramural Field", -1500, -1620, "Intramural turf south of campus — club-approved.", 0, 0),
    ("riverside", "Riverside Park", -2300, -480, "Riverside lawn near the Old Mill bridge.", 0, 0),
    ("campus-quad", "Campus Quad", -1100, 520, "Central quad — advisor approval required, watch for people.", 44, 16),
    ("hospital-lot", "St. Anne West Lot", -1250, 2450, "Hospital overflow lot — inside the helipad buffer.", 0, 0),
    ("airport-lot", "Airport Perimeter Lot", 3600, 2300, "Lot at the airfield edge — controlled airspace demo.", 0, 0),
    ("hillcrest-staging", "Hillcrest Staging Area", 3600, -3700, "Staging area off Hillcrest Highway — inside the Hillcrest TFR.", 0, 0),
]
site_features = []
for sid, name, x, y, note, ldx, ldy in sites_m:
    site_features.append({"type": "Feature",
                          "properties": {"id": sid, "name": name, "note": note, "kind": "site", "label_dx": ldx, "label_dy": ldy},
                          "geometry": {"type": "Point", "coordinates": ll(x, y)}})
sites = {"type": "FeatureCollection", "name": "flypass_demo_sites", "features": site_features}

(DATA / "basemap.geojson").write_text(json.dumps(basemap, ensure_ascii=False, separators=(",", ":")))
(DATA / "airspace.geojson").write_text(json.dumps(airspace, ensure_ascii=False, separators=(",", ":")))
(DATA / "sites.geojson").write_text(json.dumps(sites, ensure_ascii=False, separators=(",", ":")))

print("basemap features:", len(base))
print("zones:", [(z["id"], z["type"], z["verdict"], round(z["radius_m"]) if z["shape"] == "circle" else "polygon")
                 for z in zones])
print("sites:", [(s[0], ll(s[2], s[3])) for s in sites_m])
