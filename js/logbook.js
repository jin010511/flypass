/* FlyPass — shared club flight logbook persisted in localStorage. */
(function () {
  'use strict';

  var KEY = 'flypass.logs.v1';

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function seedLogs() {
    return FDemo.SAMPLE_LOGS.map(function (s) {
      var site = FDemo.SITES[s.siteId];
      var ac = FDemo.AIRCRAFT.filter(function (a) { return a.id === s.aircraftId; })[0] || {};
      var pl = FDemo.PILOTS.filter(function (p) { return p.id === s.pilotId; })[0] || {};
      return {
        id: s.id,
        date: s.date,
        siteId: s.siteId,
        siteName: site ? site.name : s.siteId,
        lat: site ? site.lat : null,
        lon: site ? site.lon : null,
        pilotId: s.pilotId,
        pilotName: pl.name || s.pilotId,
        pilotCert: pl.cert || '',
        aircraftId: s.aircraftId,
        aircraftName: ac.name || s.aircraftId,
        reg: ac.reg || '',
        durationMin: s.durationMin,
        maxAltFt: s.maxAltFt,
        purpose: s.purpose,
        verdict: s.verdict,
        authRef: s.authRef || '',
        advisorRef: s.advisorRef || '',
        notes: s.notes || '',
        weather: s.weather || null,
        batteryPct: s.batteryPct == null ? null : s.batteryPct,
        reasons: s.reasons || [],
        checklist: { aircraft: true, insurance: true, pilot: true, advisor: true, battery: true, weather: true },
        source: 'sample'
      };
    });
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) {
        var seeded = seedLogs();
        localStorage.setItem(KEY, JSON.stringify(seeded));
        return seeded;
      }
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) throw new Error('corrupt');
      return arr;
    } catch (e) {
      return seedLogs();
    }
  }

  function save(logs) {
    try { localStorage.setItem(KEY, JSON.stringify(logs)); } catch (e) { /* quota or private mode */ }
  }

  function reset() {
    try { localStorage.removeItem(KEY); } catch (e) {}
    return load();
  }

  function newId() {
    return 'log-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }

  /* ------------------------------------------------------------- dates */
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function quarterOf(dateStr) {
    var d = new Date(dateStr);
    if (isNaN(d)) return null;
    return d.getFullYear() + '-Q' + (Math.floor(d.getMonth() / 3) + 1);
  }

  var QMONTHS = { 1: 'Jan – Mar', 2: 'Apr – Jun', 3: 'Jul – Sep', 4: 'Oct – Dec' };

  function quarterLabel(q) {
    var p = String(q).split('-Q');
    return 'Q' + p[1] + ' ' + p[0] + ' (' + (QMONTHS[p[1]] || '') + ')';
  }

  function quarterMonths(q) {
    var p = String(q).split('-Q');
    var y = parseInt(p[0], 10), qn = parseInt(p[1], 10);
    var start = (qn - 1) * 3;
    var names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return [0, 1, 2].map(function (i) {
      return { year: y, month: start + i, label: names[start + i] };
    });
  }

  function quartersIn(logs) {
    var set = {};
    logs.forEach(function (l) { var q = quarterOf(l.date); if (q) set[q] = true; });
    return Object.keys(set).sort().reverse();
  }

  /* ------------------------------------------------------------- stats */
  function stats(logs) {
    var totalMin = 0, pilots = {}, sites = {}, caution = 0, okCheck = 0, checkN = 0;
    logs.forEach(function (l) {
      totalMin += Number(l.durationMin) || 0;
      if (l.pilotName) pilots[l.pilotName] = true;
      if (l.siteName) sites[l.siteName] = true;
      if (l.verdict === 'CAUTION') caution++;
      if (l.checklist) {
        checkN++;
        var vals = Object.keys(l.checklist).map(function (k) { return l.checklist[k]; });
        if (vals.every(Boolean)) okCheck++;
      }
    });
    var sorted = logs.slice().sort(function (a, b) { return new Date(b.date) - new Date(a.date); });
    return {
      flights: logs.length,
      minutes: totalMin,
      hours: totalMin / 60,
      pilots: Object.keys(pilots).length,
      sites: Object.keys(sites).length,
      caution: caution,
      last: sorted.length ? sorted[0].date : null,
      checklistFlights: checkN,
      checklistPassRate: checkN ? okCheck / checkN : null
    };
  }

  /* ------------------------------------------------------------- CSV */
  function csvCell(v) {
    var s = v == null ? '' : String(v);
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function toCsv(logs) {
    var head = ['Date', 'Site', 'Lat', 'Lon', 'Pilot', 'Aircraft', 'Registration', 'Duration (min)',
      'Max altitude (ft AGL)', 'Purpose', 'Verdict', 'Authorization ref', 'Advisor ref',
      'Wind (m/s)', 'Gusts (m/s)', 'Temp (C)', 'Rain chance (%)', 'Notes', 'Source'];
    var rows = logs.slice().sort(function (a, b) { return new Date(a.date) - new Date(b.date); }).map(function (l) {
      var w = l.weather || {};
      return [l.date, l.siteName, l.lat, l.lon, l.pilotName, l.aircraftName, l.reg, l.durationMin,
        l.maxAltFt, l.purpose, l.verdict, l.authRef, l.advisorRef, w.wind, w.gusts, w.tempC,
        w.precipProb, l.notes, l.source || 'check'].map(csvCell).join(',');
    });
    return '\ufeff' + head.join(',') + '\r\n' + rows.join('\r\n') + '\r\n';
  }

  window.FLogbook = {
    KEY: KEY,
    load: load,
    save: save,
    reset: reset,
    newId: newId,
    seedLogs: seedLogs,
    quarterOf: quarterOf,
    quarterLabel: quarterLabel,
    quarterMonths: quarterMonths,
    quartersIn: quartersIn,
    stats: stats,
    toCsv: toCsv
  };
})();
