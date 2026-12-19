/* FlyPass — geometry helpers (spherical earth, metres).
 * Coordinates follow GeoJSON order: [lon, lat]. Points passed as {lat, lon} or [lon, lat]. */
(function () {
  'use strict';

  var R_EARTH = 6371008.8;
  var D2R = Math.PI / 180;

  function toPair(p) {
    if (Array.isArray(p)) return p;              // already [lon, lat]
    if (p && typeof p === 'object' && 'lng' in p) return [p.lng, p.lat];
    return [p.lon, p.lat];
  }

  /** Great-circle distance in metres between two [lon,lat] points. */
  function haversine(a, b) {
    var A = toPair(a), B = toPair(b);
    var lat1 = A[1] * D2R, lat2 = B[1] * D2R;
    var dLat = (B[1] - A[1]) * D2R, dLon = (B[0] - A[0]) * D2R;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  /** True when [lon,lat] lies inside a closed ring [[lon,lat], …] (ray casting). */
  function pointInRing(pt, ring) {
    var x = toPair(pt)[0], y = toPair(pt)[1];
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1];
      var xj = ring[j][0], yj = ring[j][1];
      var hit = ((yi > y) !== (yj > y)) &&
                (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
      if (hit) inside = !inside;
    }
    return inside;
  }

  /** Distance in metres from a point to a segment a-b (all [lon,lat]) using a local flat projection. */
  function distToSegment(pt, a, b) {
    var p = toPair(pt), A = toPair(a), B = toPair(b);
    var latRef = (A[1] + B[1] + p[1]) / 3 * D2R;
    var kx = R_EARTH * Math.cos(latRef) * D2R;   // metres per degree lon
    var ky = R_EARTH * D2R;                      // metres per degree lat
    var px = (p[0] - A[0]) * kx, py = (p[1] - A[1]) * ky;
    var bx = (B[0] - A[0]) * kx, by = (B[1] - A[1]) * ky;
    var len2 = bx * bx + by * by;
    var t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / len2));
    var cx = bx * t, cy = by * t;
    return Math.hypot(px - cx, py - cy);
  }

  /** 0 when the point is inside the ring, otherwise metres to the nearest edge. */
  function distToRing(pt, ring) {
    if (pointInRing(pt, ring)) return 0;
    var best = Infinity;
    for (var i = 0; i < ring.length - 1; i++) {
      var d = distToSegment(pt, ring[i], ring[i + 1]);
      if (d < best) best = d;
    }
    return best;
  }

  /** Distance from a point to the outside edge of a zone: 0 inside, growing outward. */
  function distOutsideZone(pt, zone) {
    if (zone.shape === 'circle' && zone.center && typeof zone.radius_m === 'number') {
      return Math.max(0, haversine(pt, zone.center) - zone.radius_m);
    }
    var ring = zone.ring;
    if (!ring) return Infinity;
    return distToRing(pt, ring);
  }

  /** GeoJSON polygon ring for a circle centred on [lon,lat]. */
  function circleRing(center, radiusM, n) {
    n = n || 72;
    var lon0 = toPair(center)[0], lat0 = toPair(center)[1];
    var dLat = radiusM / (R_EARTH * D2R);
    var dLon = radiusM / (R_EARTH * Math.cos(lat0 * D2R) * D2R);
    var ring = [];
    for (var i = 0; i < n; i++) {
      var t = 2 * Math.PI * i / n;
      ring.push([lon0 + dLon * Math.cos(t), lat0 + dLat * Math.sin(t)]);
    }
    ring.push(ring[0]);
    return ring;
  }

  /** Human distance: "850 m" / "2.4 km". */
  function fmtDistance(m) {
    if (!isFinite(m)) return '—';
    if (m < 1000) return Math.round(m) + ' m';
    return (m / 1000).toFixed(m < 10000 ? 1 : 0) + ' km';
  }

  window.FGeo = {
    haversine: haversine,
    pointInRing: pointInRing,
    distToSegment: distToSegment,
    distToRing: distToRing,
    distOutsideZone: distOutsideZone,
    circleRing: circleRing,
    fmtDistance: fmtDistance,
    R_EARTH: R_EARTH
  };
})();
