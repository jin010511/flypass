/* FlyPass — airspace rule engine.
 * Evaluates a site pin + flight radius against the demo airspace zones.
 * Severity: 0 = GO, 1 = CAUTION, 2 = NO-GO. */
(function () {
  'use strict';

  var VERDICT_NAMES = ['GO', 'CAUTION', 'NO-GO'];

  /** Normalise a GeoJSON feature into a zone record. */
  function fromFeature(f) {
    var p = f.properties || {};
    var ring = null;
    if (f.geometry && f.geometry.type === 'Polygon') ring = f.geometry.coordinates[0];
    var center = p.center_lonlat || null;
    if (!center && Array.isArray(p.center_m)) center = null; // circle always ships center_lonlat
    var label = p.label_lonlat || center || null;
    return {
      id: p.id,
      name: p.name,
      short: p.short || p.name,
      type: p.type,
      verdict: p.verdict,
      shape: p.shape,
      center: center,
      radius_m: typeof p.radius_m === 'number' ? p.radius_m : null,
      ring: ring,
      authority: p.authority || '',
      rule: p.rule || '',
      short_rule: p.short_rule || '',
      active_from: p.active_from || null,
      active_to: p.active_to || null,
      season: p.season || null,
      label: label
    };
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function fmtUtcDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return iso;
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return months[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear();
  }

  /** Whether a timed/seasonal zone is active right now, with a label for the directory. */
  function zoneState(z, now) {
    if (z.active_from || z.active_to) {
      var from = z.active_from ? new Date(z.active_from) : null;
      var to = z.active_to ? new Date(z.active_to) : null;
      if (from && now < from) return { active: false, state: 'upcoming', label: 'Starts ' + fmtUtcDate(z.active_from) };
      if (to && now > to) return { active: false, state: 'expired', label: 'Expired ' + fmtUtcDate(z.active_to) };
      if (to) return { active: true, state: 'active', label: 'Active until ' + fmtUtcDate(z.active_to) };
      return { active: true, state: 'active', label: 'Active' };
    }
    if (z.season && z.season.length === 4) {
      var m = now.getMonth() + 1, d = now.getDate();
      var cur = m * 100 + d, s = z.season[0] * 100 + z.season[1], e = z.season[2] * 100 + z.season[3];
      var inSeason = cur >= s && cur <= e;
      return inSeason
        ? { active: true, state: 'season', label: 'In season (until ' + z.season[2] + '/' + pad2(z.season[3]) + ')' }
        : { active: false, state: 'offseason', label: 'Out of season (Apr 1 – Aug 31)' };
    }
    return { active: true, state: 'active', label: 'Active' };
  }

  /**
   * Check a site.
   * @param {number} lat
   * @param {number} lon
   * @param {number} radiusM flight radius in metres
   * @param {Array} zones normalised zone list
   * @param {Date} now
   */
  function evaluate(lat, lon, radiusM, zones, now) {
    now = now || new Date();
    var point = [lon, lat];
    var reasons = [];
    var level = 0;
    var nearest = null;

    zones.forEach(function (z) {
      var st = zoneState(z, now);
      if (!st.active) return;
      var outside = FGeo.distOutsideZone(point, z);
      var inside = outside === 0;
      var overlap = inside || outside <= radiusM;
      if (!nearest || outside < nearest.distM) nearest = { zone: z, distM: outside };
      if (!overlap) return;
      var zl = z.verdict === 'no_go' ? 2 : 1;
      if (zl > level) level = zl;
      var text;
      if (inside) {
        text = 'Point is inside ' + z.short + ' (' + z.short_rule.toLowerCase() + ').';
      } else {
        text = 'Your ' + Math.round(radiusM) + ' m flight radius overlaps ' + z.short + ' by ' +
               Math.ceil(radiusM - outside) + ' m (' + z.short_rule.toLowerCase() + ').';
      }
      reasons.push({
        level: zl, zoneId: z.id, name: z.name, short: z.short, text: text,
        rule: z.rule, authority: z.authority, inside: inside, distOutside: outside
      });
    });

    reasons.sort(function (a, b) { return b.level - a.level; });

    return {
      level: level,
      verdict: VERDICT_NAMES[level],
      reasons: reasons,
      nearest: nearest,
      point: { lat: lat, lon: lon },
      radius: radiusM
    };
  }

  /** State of every zone, for the directory table. */
  function directory(zones, now) {
    now = now || new Date();
    return zones.map(function (z) {
      var st = zoneState(z, now);
      return { zone: z, active: st.active, state: st.state, label: st.label };
    });
  }

  window.FAirspace = {
    fromFeature: fromFeature,
    zoneState: zoneState,
    evaluate: evaluate,
    directory: directory,
    VERDICT_NAMES: VERDICT_NAMES
  };
})();
