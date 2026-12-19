/* FlyPass — application controller (vanilla JS, no build step). */
(function () {
  'use strict';

  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function localIso(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtDate(d) {
    var dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt)) return '—';
    return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function fmtShortDate(d) {
    var dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt)) return '—';
    return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  function fmtTime(d) {
    var dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt)) return '';
    return dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  function fmtDateTime(d) {
    var dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt)) return '—';
    return fmtDate(dt) + ' · ' + fmtTime(dt);
  }
  function fmtMoney(n) {
    if (n == null || isNaN(n)) return '—';
    return '$' + Math.round(n).toLocaleString('en-US');
  }
  function fmtHours(mins) {
    var h = (Number(mins) || 0) / 60;
    return h.toFixed(1) + ' h';
  }

  var HOME_BOUNDS = [[30.2315, -97.8140], [30.3225, -97.6880]];

  var state = {
    view: 'check',
    zones: [],
    zoneFeatures: [],
    sites: [],
    basemap: null,
    point: null,
    radius: 100,
    aircraftId: 'mavic3e',
    pilotId: 'avery',
    battery: 86,
    advisorApproved: false,
    advisorRef: '',
    authRef: '',
    flight: { duration: 45, altFt: 120, purpose: 'Training', notes: '' },
    weather: null,
    weatherStatus: 'idle',
    weatherError: null,
    weatherKey: null,
    verdict: null,
    checklist: [],
    logs: [],
    logFilters: { q: '', pilot: 'all', verdict: 'all', quarter: 'all', sort: 'new' },
    reportQuarter: null,
    planner: { loaded: false, colleges: [], majors: [], result: null, error: null, loading: false, runId: 0 }
  };

  var map = null, pinMarker = null, pinCircle = null, zoneLayer = null;
  var weatherReq = 0, weatherTimer = null, wxCache = {};

  /* ============================================================ toast & modal */
  var toastTimer = null;
  function toast(msg, kind) {
    var el = $('#toast');
    el.textContent = msg;
    el.className = 'show ' + (kind || '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = ''; }, 3400);
  }
  function openModal(html) {
    $('#modalBody').innerHTML = html;
    $('#modal').hidden = false;
    document.body.classList.add('modal-open');
  }
  function closeModal() {
    $('#modal').hidden = true;
    $('#modalBody').innerHTML = '';
    document.body.classList.remove('modal-open');
  }

  /* ============================================================ routing */
  var VIEWS = ['check', 'logbook', 'report', 'planner', 'about'];
  function setView(name) {
    if (VIEWS.indexOf(name) < 0) name = 'check';
    state.view = name;
    $$('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
    $$('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.view === name); t.setAttribute('aria-selected', t.dataset.view === name ? 'true' : 'false'); });
    if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
    if (name === 'check' && map) setTimeout(function () { map.invalidateSize(); }, 60);
    if (name === 'logbook') renderLogbook();
    if (name === 'report') renderReport();
    if (name === 'about') renderZoneDirectory();
    if (name === 'planner') initPlanner();
  }

  /* ============================================================ map */
  function addBasemap(fc) {
    function fcOf(list) { return { type: 'FeatureCollection', features: list }; }
    var by = { park: [], water: [], campus: [], building: [], runway: [], taxiway: [], apron: [], rMinor: [], rMajor: [], labels: [] };
    fc.features.forEach(function (f) {
      var p = f.properties || {};
      if (p.layer === 'road') (p.road_class === 'major' ? by.rMajor : by.rMinor).push(f);
      else if (p.layer === 'label') by.labels.push(f);
      else if (by[p.layer]) by[p.layer].push(f);
    });
    var opt = { interactive: false };
    L.geoJSON(fcOf(by.park), Object.assign({ style: { color: '#BFDDB7', weight: 1, fillColor: '#D9EDD4', fillOpacity: 1 } }, opt)).addTo(map);
    L.geoJSON(fcOf(by.campus), Object.assign({ style: { color: '#D6CFBE', weight: 1.2, fillColor: '#EEEADF', fillOpacity: 1 } }, opt)).addTo(map);
    L.geoJSON(fcOf(by.water), Object.assign({ style: { color: '#A6D0E4', weight: 1, fillColor: '#C4E0EF', fillOpacity: 1 } }, opt)).addTo(map);
    L.geoJSON(fcOf(by.apron), Object.assign({ style: { color: '#C3CBD4', weight: 0.8, fillColor: '#DDE2E8', fillOpacity: 1 } }, opt)).addTo(map);
    L.geoJSON(fcOf(by.building), Object.assign({ style: { color: '#B7C1CE', weight: 0.8, fillColor: '#D5DBE4', fillOpacity: 1 } }, opt)).addTo(map);
    L.geoJSON(fcOf(by.runway), Object.assign({ style: { color: '#6F7C8B', weight: 1, fillColor: '#8E9AA8', fillOpacity: 1 } }, opt)).addTo(map);
    L.geoJSON(fcOf(by.taxiway), Object.assign({ style: { color: '#B7C0CB', weight: 3, fillOpacity: 0 } }, opt)).addTo(map);
    // road casings then fills
    L.geoJSON(fcOf(by.rMinor), Object.assign({ style: { color: '#DDE3E9', weight: 3.4, fillOpacity: 0 } }, opt)).addTo(map);
    L.geoJSON(fcOf(by.rMinor), Object.assign({ style: { color: '#FFFFFF', weight: 2.0, fillOpacity: 0 } }, opt)).addTo(map);
    L.geoJSON(fcOf(by.rMajor), Object.assign({ style: { color: '#C6D0DA', weight: 8, fillOpacity: 0 } }, opt)).addTo(map);
    L.geoJSON(fcOf(by.rMajor), Object.assign({ style: { color: '#FFFFFF', weight: 5.2, fillOpacity: 0 } }, opt)).addTo(map);

    by.labels.forEach(function (f) {
      var p = f.properties;
      var c = f.geometry.coordinates;
      var cls = { place: 'lbl-place', water: 'lbl-water', neighborhood: 'lbl-hood', road: 'lbl-road' }[p.label_class] || 'lbl-place';
      L.marker([c[1], c[0]], {
        icon: L.divIcon({ className: 'map-label ' + cls, html: '<span>' + esc(p.name) + '</span>', iconSize: null }),
        interactive: false, keyboard: false
      }).addTo(map);
    });
  }

  var ZONE_STYLE = {
    prohibited: { color: '#D92D20', weight: 2, fillColor: '#D92D20', fillOpacity: 0.13, dashArray: null },
    temporary: { color: '#D92D20', weight: 2, fillColor: '#D92D20', fillOpacity: 0.08, dashArray: '7 5' },
    controlled: { color: '#F79009', weight: 2, fillColor: '#F79009', fillOpacity: 0.10, dashArray: null },
    restricted: { color: '#F79009', weight: 2, fillColor: '#F79009', fillOpacity: 0.09, dashArray: '4 4' },
    seasonal: { color: '#F79009', weight: 2, fillColor: '#F79009', fillOpacity: 0.07, dashArray: '2 5' }
  };
  var ZONE_OFF_STYLE = { color: '#94A3B8', weight: 1.6, fillColor: '#94A3B8', fillOpacity: 0.05, dashArray: '3 6' };

  function addZones(fc, zones) {
    zoneLayer = L.layerGroup().addTo(map);
    var now = new Date();
    fc.features.forEach(function (f, i) {
      var z = zones[i];
      var st = FAirspace.zoneState(z, now);
      var style = st.active ? ZONE_STYLE[z.type] || ZONE_STYLE.restricted : ZONE_OFF_STYLE;
      L.geoJSON(f, { style: style, interactive: false }).addTo(zoneLayer);
      if (z.label) {
        L.marker([z.label[1], z.label[0]], {
          icon: L.divIcon({
            className: 'zone-label zl-' + z.type + (st.active ? '' : ' zl-off'),
            html: '<span>' + esc(z.short) + '</span>', iconSize: null
          }),
          interactive: false, keyboard: false
        }).addTo(zoneLayer);
      }
    });
  }

  function addSites(sites) {
    var now = new Date();
    sites.forEach(function (s) {
      var lvl = FAirspace.evaluate(s.lat, s.lon, 0, state.zones, now).level;
      var nameStyle = (s.labelDx || s.labelDy) ? ' style="left:' + (s.labelDx || 0) + 'px;top:' + (17 + (s.labelDy || 0)) + 'px"' : '';
      var icon = L.divIcon({
        className: 'site-marker sm-' + ['go', 'caution', 'nogo'][lvl],
        html: '<div class="site-dot"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="6" r="2.3"/><circle cx="19" cy="6" r="2.3"/><circle cx="5" cy="18" r="2.3"/><circle cx="19" cy="18" r="2.3"/><path d="M6.6 7.6l10.8 10.8M17.4 7.6L6.6 18.4"/><rect x="9.3" y="9.3" width="5.4" height="5.4" rx="1.2"/></svg></div>' +
              '<div class="site-name"' + nameStyle + '>' + esc(s.name) + '</div>',
        iconSize: [0, 0]
      });
      L.marker([s.lat, s.lon], { icon: icon, keyboard: false, riseOnHover: true })
        .addTo(map)
        .on('click', function (e) { L.DomEvent.stopPropagation(e); selectPoint({ lat: s.lat, lon: s.lon, name: s.name, siteId: s.id }); });
    });
  }

  function initMap() {
    map = L.map('map', {
      zoomControl: true, attributionControl: true, minZoom: 11, maxZoom: 17,
      zoomSnap: 0.25, zoomDelta: 0.5, preferCanvas: false
    });
    map.attributionControl.setPrefix(false);
    map.attributionControl.addAttribution('Demo region · synthetic data');
    map.fitBounds(HOME_BOUNDS, { padding: [6, 6] });
    map.on('click', function (e) {
      selectPoint({ lat: e.latlng.lat, lon: e.latlng.lng, name: 'Dropped pin', siteId: null });
    });
  }

  function updatePin() {
    if (!map || !state.point) return;
    var ll = [state.point.lat, state.point.lon];
    if (!pinMarker) {
      pinMarker = L.marker(ll, {
        icon: L.divIcon({
          className: 'pin-marker',
          html: '<div class="pin"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c-4 0-7 3-7 7 0 5 7 13 7 13s7-8 7-13c0-4-3-7-7-7z" fill="#0E1A26" stroke="#FFFFFF" stroke-width="1.6"/><circle cx="12" cy="9" r="2.7" fill="#06AED4"/></svg></div>',
          iconSize: [0, 0]
        }),
        interactive: false, keyboard: false, zIndexOffset: 1000
      }).addTo(map);
      pinCircle = L.circle(ll, {
        radius: state.radius, color: '#06AED4', weight: 2, fillColor: '#06AED4',
        fillOpacity: 0.14, interactive: false
      }).addTo(map);
    } else {
      pinMarker.setLatLng(ll);
      pinCircle.setLatLng(ll);
    }
    pinCircle.setRadius(state.radius);
  }

  function renderSiteChips() {
    var now = new Date();
    var html = state.sites.map(function (s) {
      var air = FAirspace.evaluate(s.lat, s.lon, 0, state.zones, now);
      var lvl = ['go', 'caution', 'nogo'][air.level];
      var active = state.point && state.point.siteId === s.id;
      return '<button class="site-chip' + (active ? ' active' : '') + '" data-site="' + esc(s.id) + '" title="' + esc(s.note || '') + '">' +
        '<i class="dot ' + lvl + '"></i>' + esc(s.name) + '</button>';
    }).join('');
    if (state.point && !state.point.siteId) {
      html += '<button class="site-chip active" data-site=""><i class="dot custom"></i>Dropped pin</button>';
    }
    $('#siteChips').innerHTML = html;
  }

  /* ============================================================ flight check logic */
  function getAircraft(id) { return FDemo.AIRCRAFT.filter(function (a) { return a.id === id; })[0] || FDemo.AIRCRAFT[0]; }
  function getPilot(id) { return FDemo.PILOTS.filter(function (p) { return p.id === id; })[0] || FDemo.PILOTS[0]; }

  function selectPoint(p) {
    state.point = p;
    state.authRef = '';
    updatePin();
    renderSiteChips();
    scheduleWeather();
    recompute();
  }

  function scheduleWeather() {
    clearTimeout(weatherTimer);
    if (!state.point) return;
    state.weatherStatus = 'loading';
    state.weather = null;
    state.weatherError = null;
    state.weatherKey = state.point.lat.toFixed(3) + ',' + state.point.lon.toFixed(3);
    recompute();
    weatherTimer = setTimeout(loadWeather, 300);
  }

  function loadWeather() {
    if (!state.point) return;
    var key = state.point.lat.toFixed(3) + ',' + state.point.lon.toFixed(3);
    if (wxCache[key]) {
      state.weather = wxCache[key];
      state.weatherStatus = 'ok';
      recompute();
      return;
    }
    var req = ++weatherReq;
    FWeather.fetchWeather(state.point.lat, state.point.lon).then(function (wx) {
      wxCache[key] = wx;
      if (req !== weatherReq) return;
      state.weather = wx;
      state.weatherStatus = 'ok';
      state.weatherError = null;
      recompute();
    }).catch(function (err) {
      if (req !== weatherReq) return;
      state.weatherStatus = 'error';
      state.weatherError = err && err.message ? err.message : 'Weather request failed';
      recompute();
    });
  }

  function recompute() {
    if (!state.point || !state.zones.length) return;
    var now = new Date();
    var air = FAirspace.evaluate(state.point.lat, state.point.lon, state.radius, state.zones, now);
    var wxEval = state.weather ? FWeather.evaluate(state.weather) : null;
    var level = Math.max(air.level, wxEval ? wxEval.level : 0);
    state.verdict = { air: air, wx: wxEval, level: level, name: FAirspace.VERDICT_NAMES[level] };
    state.checklist = buildChecklist(now, wxEval);
    renderVerdict();
    renderWeather();
    renderChecklist();
    renderLogCard();
  }

  function buildChecklist(now, wxEval) {
    var ac = getAircraft(state.aircraftId), pl = getPilot(state.pilotId);
    var items = [];

    var regOk = new Date(ac.regValidThrough + 'T23:59:59') >= now;
    items.push({
      key: 'aircraft', label: 'Aircraft registration', ok: regOk,
      detail: regOk
        ? ac.name + ' · ' + ac.reg + ' · valid through ' + fmtDate(ac.regValidThrough)
        : ac.name + ' · ' + ac.reg + ' — registration expired ' + fmtDate(ac.regValidThrough) + '. Pick another aircraft.'
    });

    var ins = FDemo.CLUB.insurance;
    var insOk = new Date(ins.validThrough + 'T23:59:59') >= now;
    items.push({
      key: 'insurance', label: 'Club insurance', ok: insOk,
      detail: insOk
        ? ins.carrier + ' · policy ' + ins.policy + ' · valid through ' + fmtDate(ins.validThrough)
        : ins.carrier + ' · policy ' + ins.policy + ' — expired ' + fmtDate(ins.validThrough)
    });

    var certOk = !!pl.certExpires && new Date(pl.certExpires + 'T23:59:59') >= now;
    items.push({
      key: 'pilot', label: 'Pilot certificate', ok: certOk,
      detail: certOk
        ? pl.name + ' · ' + pl.cert + ' · expires ' + fmtDate(pl.certExpires)
        : pl.name + ' · ' + pl.cert + (pl.certExpires ? ' — expired ' + fmtDate(pl.certExpires) + '.' : '.') + (pl.note ? ' ' + pl.note : '')
    });

    items.push({
      key: 'advisor', label: 'Advisor approval', ok: !!state.advisorApproved,
      detail: state.advisorApproved
        ? (state.advisorRef.trim() ? 'Approved · ' + state.advisorRef.trim() : 'Approved — add a reference for the record.')
        : 'Confirm ' + FDemo.CLUB.advisor + ' (faculty advisor) approved this flight.'
    });

    var batOk = Number(state.battery) >= 30;
    items.push({
      key: 'battery', label: 'Battery level', ok: batOk,
      detail: batOk
        ? 'Take-off battery ' + state.battery + '% — above the 30% club minimum.'
        : 'Take-off battery ' + state.battery + '% — below the 30% club minimum. Charge or swap packs.'
    });

    if (state.weatherStatus === 'ok' && wxEval) {
      items.push({
        key: 'weather', label: 'Weather (live)', ok: wxEval.level === 0,
        detail: wxEval.level === 0
          ? 'Wind ' + state.weather.wind.toFixed(1) + ' m/s · gusts ' + state.weather.gusts.toFixed(1) + ' m/s · rain ' +
            (state.weather.precipProb != null ? state.weather.precipProb + '%' : '—') + ' · ' + state.weather.codeText + ' — within club SOP limits.'
          : wxEval.reasons.map(function (r) { return r.text; }).join(' ')
      });
    } else if (state.weatherStatus === 'error') {
      items.push({ key: 'weather', label: 'Weather (live)', ok: false, detail: 'Weather unavailable — ' + (state.weatherError || 'request failed') + '. Retry before logging.' });
    } else {
      items.push({ key: 'weather', label: 'Weather (live)', ok: false, pending: true, detail: 'Loading live weather for this site…' });
    }
    return items;
  }

  var VERDICT_ICON = {
    go: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7.5 12.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    caution: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l9.5 17h-19z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 9.5v4.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="16.8" r="1.1" fill="currentColor"/></svg>',
    nogo: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>'
  };

  function renderVerdict() {
    var box = $('#verdictBox');
    var v = state.verdict;
    if (!v || !state.point) { box.innerHTML = ''; return; }
    var cls = ['go', 'caution', 'nogo'][v.level];
    var title = ['Clear to fly', 'Authorization required', 'Do not fly'][v.level];
    var sub = state.point.name + ' · ' + Math.round(state.radius) + ' m radius · ' +
      state.point.lat.toFixed(4) + '°, ' + state.point.lon.toFixed(4) + '°';

    var rows = [];
    if (v.air.reasons.length) {
      v.air.reasons.forEach(function (r) {
        rows.push('<li class="lv' + r.level + '"><strong>' + esc(r.text) + '</strong><span class="rule-src">' + esc(r.rule) + ' — ' + esc(r.authority) + '</span></li>');
      });
    } else {
      var near = v.air.nearest;
      rows.push('<li class="lv0"><strong>Airspace clear — no active zone within ' + Math.round(state.radius) + ' m.' +
        (near ? ' Nearest: ' + esc(near.zone.short) + ' at ' + FGeo.fmtDistance(near.distM) + '.' : '') + '</strong></li>');
    }
    if (v.wx) {
      if (v.wx.reasons.length) {
        v.wx.reasons.forEach(function (r) {
          rows.push('<li class="lv' + r.level + '"><strong>' + esc(r.text) + '</strong><span class="rule-src">Live weather · Open-Meteo · club SOP limits</span></li>');
        });
      } else {
        rows.push('<li class="lv0"><strong>Weather within club SOP limits — wind ' + state.weather.wind.toFixed(1) +
          ' m/s, gusts ' + state.weather.gusts.toFixed(1) + ' m/s, ' + esc(state.weather.codeText) + '.</strong></li>');
      }
    } else if (state.weatherStatus === 'loading') {
      rows.push('<li class="lv0 pending"><strong>Loading live weather…</strong></li>');
    } else if (state.weatherStatus === 'error') {
      rows.push('<li class="lv1"><strong>Weather unavailable — ' + esc(state.weatherError || 'request failed') + '.</strong></li>');
    }

    var action = '';
    if (v.level === 1) action = '<div class="verdict-action">Get authorization first, then enter the reference in the log form below to record this flight.</div>';
    if (v.level === 2) action = '<div class="verdict-action">Do not fly here. Move the pin to another site or wait until the restriction ends — NO-GO sites cannot be logged.</div>';

    box.innerHTML =
      '<div class="card verdict v-' + cls + '" data-verdict="' + v.name + '">' +
        '<div class="verdict-head">' +
          '<div class="verdict-badge">' + VERDICT_ICON[cls] + '<span>' + v.name + '</span></div>' +
          '<div class="verdict-titles"><div class="verdict-title">' + title + '</div><div class="verdict-sub">' + esc(sub) + '</div></div>' +
        '</div>' +
        '<ul class="verdict-reasons">' + rows.join('') + '</ul>' +
        action +
        '<div class="verdict-foot">Rule engine: demo airspace zones + live weather · see <button class="link-btn" data-goto="about">Data &amp; About</button></div>' +
      '</div>';
  }

  function renderWeather() {
    var el = $('#weatherCard');
    var head = '<div class="card-head"><h2>Live weather</h2><span class="src" id="wxSrc">' +
      (state.weatherStatus === 'ok' && state.weather ? 'Open-Meteo · ' + esc(state.weather.time.replace('T', ' ')) : 'Open-Meteo') + '</span></div>';
    if (state.weatherStatus === 'loading' || state.weatherStatus === 'idle') {
      el.innerHTML = head + '<div class="wx-loading">Fetching current conditions for this site…</div>';
      return;
    }
    if (state.weatherStatus === 'error') {
      el.innerHTML = head + '<div class="wx-error">Could not reach Open-Meteo (' + esc(state.weatherError || 'request failed') + '). ' +
        '<button class="btn btn-sm btn-ghost" id="btnWxRetry">Retry</button></div>';
      return;
    }
    var wx = state.weather, ev = FWeather.evaluate(wx);
    var tiles = ev.items.map(function (it) {
      var lvl = ['ok', 'caution', 'nogo'][it.level];
      return '<div class="wx-tile wx-' + lvl + '"><span class="wx-label">' + esc(it.label) + '</span><span class="wx-value">' + esc(it.value) + '</span><span class="wx-state">' + (it.level === 0 ? 'OK' : it.level === 1 ? 'CAUTION' : 'NO-GO') + '</span></div>';
    }).join('');
    el.innerHTML = head + '<div class="wx-grid">' + tiles + '</div>' +
      '<div class="wx-foot">Club SOP limits: sustained wind 8 / 12 · gusts 12 / 16 m/s · rain chance 40 / 70% · visibility 3 / 1.6 km. <button class="link-btn" data-goto="about">All limits</button></div>';
  }

  function renderChecklist() {
    var el = $('#checklistCard');
    var items = state.checklist;
    var done = items.filter(function (i) { return i.ok; }).length;
    var ac = getAircraft(state.aircraftId), pl = getPilot(state.pilotId);
    var rows = items.map(function (it) {
      var cls = it.ok ? 'pass' : (it.pending ? 'pending' : 'fail');
      var ico = it.ok ? '✓' : (it.pending ? '…' : '!');
      var tag = it.ok ? 'PASS' : (it.pending ? 'WAITING' : 'OPEN');
      var control = '';
      if (it.key === 'aircraft') {
        control = '<select id="acSelect" class="chk-select" aria-label="Aircraft">' + FDemo.AIRCRAFT.map(function (a) {
          return '<option value="' + esc(a.id) + '"' + (a.id === ac.id ? ' selected' : '') + '>' + esc(a.name + ' · ' + a.reg) + '</option>';
        }).join('') + '</select>';
      } else if (it.key === 'pilot') {
        control = '<select id="pilotSelect" class="chk-select" aria-label="Pilot">' + FDemo.PILOTS.map(function (p) {
          return '<option value="' + esc(p.id) + '"' + (p.id === pl.id ? ' selected' : '') + '>' + esc(p.name + ' · ' + p.role) + '</option>';
        }).join('') + '</select>';
      } else if (it.key === 'advisor') {
        control = '<div class="chk-inline"><label class="check-label"><input type="checkbox" id="advisorChk"' + (state.advisorApproved ? ' checked' : '') + '> Approved</label>' +
          '<input id="advisorRef" class="chk-input" type="text" placeholder="Reference (email, initials, date)" value="' + esc(state.advisorRef) + '"></div>';
      } else if (it.key === 'battery') {
        control = '<div class="chk-inline"><input id="batteryRange" type="range" min="0" max="100" step="1" value="' + Number(state.battery) + '" aria-label="Battery percent"><output id="batteryOut" class="mono">' + state.battery + '%</output></div>';
      } else if (it.key === 'weather' && state.weatherStatus === 'error') {
        control = '<button class="btn btn-sm btn-ghost" id="btnWxRetry">Retry weather</button>';
      }
      return '<div class="chk-row ' + cls + '" data-key="' + it.key + '">' +
        '<span class="chk-ico" aria-hidden="true">' + ico + '</span>' +
        '<div class="chk-body"><div class="chk-top"><span class="chk-label">' + esc(it.label) + '</span><span class="chk-tag">' + tag + '</span></div>' +
        '<div class="chk-detail">' + esc(it.detail) + '</div>' + control + '</div></div>';
    }).join('');
    el.innerHTML = '<div class="card-head"><h2>Pre-flight checklist</h2><span class="src" id="chkCount">' + done + ' / ' + items.length + ' complete</span></div><div class="chk-list">' + rows + '</div>';
  }

  function canLog() {
    var v = state.verdict;
    if (!v) return { ok: false, why: 'Evaluating…' };
    if (v.level === 2) return { ok: false, why: 'NO-GO — this site cannot be logged. Move the pin or wait for the restriction to end.' };
    var open = state.checklist.filter(function (i) { return !i.ok; });
    if (open.length) return { ok: false, why: 'Complete the checklist first: ' + open.map(function (i) { return i.label; }).join(', ') + '.' };
    if (v.level === 1 && !state.authRef.trim()) return { ok: false, why: 'CAUTION — enter the authorization reference below to log this flight.' };
    var dur = Number(state.flight.duration);
    if (!isFinite(dur) || dur < 1 || dur > 480) return { ok: false, why: 'Duration must be between 1 and 480 minutes.' };
    var alt = Number(state.flight.altFt);
    if (!isFinite(alt) || alt < 0 || alt > 400) return { ok: false, why: 'Max altitude must be between 0 and 400 ft AGL (Part 107 limit).' };
    return { ok: true, why: v.level === 1 ? 'Ready — checklist complete and authorization recorded.' : 'Ready — all checks passed.' };
  }

  function renderLogCard() {
    var el = $('#logCard');
    var v = state.verdict;
    if (!v) { el.innerHTML = ''; return; }
    var f = state.flight;
    var cautionCls = v.level === 1 ? ' caution' : '';
    var authField = v.level === 1
      ? '<div class="field span-2 auth-field"><label for="fAuth">Authorization reference <span class="req">required for CAUTION</span></label>' +
        '<input id="fAuth" type="text" placeholder="e.g. LAANC 2026-12-20-4471 or approval email" value="' + esc(state.authRef) + '"></div>'
      : '';
    el.innerHTML =
      '<div class="card-head"><h2>Log this flight</h2><span class="src">' + v.name + '</span></div>' +
      '<div class="form-grid log-form">' +
        '<div class="field"><label for="fDuration">Duration <span class="unit">min</span></label><input id="fDuration" type="number" min="1" max="480" value="' + esc(f.duration) + '"></div>' +
        '<div class="field"><label for="fAlt">Max altitude <span class="unit">ft AGL</span></label><input id="fAlt" type="number" min="0" max="400" value="' + esc(f.altFt) + '"></div>' +
        '<div class="field"><label for="fPurpose">Purpose</label><select id="fPurpose">' + FDemo.PURPOSES.map(function (p) {
          return '<option' + (p === f.purpose ? ' selected' : '') + '>' + esc(p) + '</option>';
        }).join('') + '</select></div>' +
        '<div class="field span-2"><label for="fNotes">Notes <span class="unit">optional</span></label><input id="fNotes" type="text" placeholder="What was flown, anything unusual" value="' + esc(f.notes) + '"></div>' +
        authField +
      '</div>' +
      '<button id="btnLogFlight" class="btn btn-block' + cautionCls + '">Log flight</button>' +
      '<div class="log-hint" id="logHint"></div>';
    updateLogButton();
  }

  function updateLogButton() {
    var btn = $('#btnLogFlight'), hint = $('#logHint');
    if (!btn) return;
    var c = canLog();
    btn.disabled = !c.ok;
    btn.classList.toggle('btn-log-ready', c.ok);
    btn.classList.toggle('btn-log-caution', c.ok && state.verdict.level === 1);
    btn.textContent = state.verdict.level === 2 ? 'NO-GO — logging disabled' : (state.verdict.level === 1 ? 'Log authorized flight' : 'Log flight');
    hint.textContent = c.why;
    hint.className = 'log-hint ' + (c.ok ? 'ok' : '');
  }

  function logFlight() {
    var c = canLog();
    if (!c.ok) return;
    var now = new Date();
    var ac = getAircraft(state.aircraftId), pl = getPilot(state.pilotId);
    var wx = state.weather;
    var reasons = state.verdict.air.reasons.map(function (r) { return r.text; });
    var entry = {
      id: FLogbook.newId(),
      date: localIso(now),
      siteId: state.point.siteId || null,
      siteName: state.point.name,
      lat: state.point.lat,
      lon: state.point.lon,
      pilotId: pl.id, pilotName: pl.name, pilotCert: pl.cert,
      aircraftId: ac.id, aircraftName: ac.name, reg: ac.reg,
      durationMin: Math.round(Number(state.flight.duration)),
      maxAltFt: Math.round(Number(state.flight.altFt)),
      purpose: state.flight.purpose,
      verdict: state.verdict.name,
      authRef: state.authRef.trim(),
      advisorRef: state.advisorRef.trim(),
      notes: state.flight.notes.trim(),
      weather: wx ? { tempC: wx.tempC, wind: wx.wind, gusts: wx.gusts, precipProb: wx.precipProb, visibilityKm: wx.visibilityKm, codeText: wx.codeText } : null,
      batteryPct: Number(state.battery),
      reasons: reasons.length ? reasons : ['Airspace clear — no active zones within the flight radius'],
      checklist: state.checklist.reduce(function (m, i) { m[i.key] = !!i.ok; return m; }, {}),
      source: 'check'
    };
    state.logs.push(entry);
    FLogbook.save(state.logs);
    toast('Flight logged — ' + entry.siteName + ' · ' + entry.durationMin + ' min', 'ok');
    state.advisorApproved = false;
    state.advisorRef = '';
    state.authRef = '';
    state.flight.notes = '';
    recompute();
  }

  /* ============================================================ logbook */
  function populateLogFilters() {
    var pilots = {};
    state.logs.forEach(function (l) { if (l.pilotName) pilots[l.pilotName] = true; });
    var pSel = $('#logPilot');
    pSel.innerHTML = '<option value="all">All pilots</option>' + Object.keys(pilots).sort().map(function (p) {
      return '<option value="' + esc(p) + '">' + esc(p) + '</option>';
    }).join('');
    pSel.value = state.logFilters.pilot;
    if (pSel.value !== state.logFilters.pilot) { state.logFilters.pilot = 'all'; pSel.value = 'all'; }

    var qSel = $('#logQuarter');
    var qs = FLogbook.quartersIn(state.logs);
    qSel.innerHTML = '<option value="all">All time</option>' + qs.map(function (q) {
      return '<option value="' + q + '">' + esc(FLogbook.quarterLabel(q)) + '</option>';
    }).join('');
    qSel.value = state.logFilters.quarter;
    if (qSel.value !== state.logFilters.quarter) { state.logFilters.quarter = 'all'; qSel.value = 'all'; }
  }

  function filteredLogs() {
    var f = state.logFilters;
    var q = f.q.trim().toLowerCase();
    return state.logs.filter(function (l) {
      if (f.pilot !== 'all' && l.pilotName !== f.pilot) return false;
      if (f.verdict !== 'all' && l.verdict !== f.verdict) return false;
      if (f.quarter !== 'all' && FLogbook.quarterOf(l.date) !== f.quarter) return false;
      if (q) {
        var hay = [l.siteName, l.pilotName, l.aircraftName, l.purpose, l.notes, l.reg, l.authRef].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    }).sort(function (a, b) {
      return f.sort === 'old' ? new Date(a.date) - new Date(b.date) : new Date(b.date) - new Date(a.date);
    });
  }

  function renderLogbook() {
    populateLogFilters();
    var logs = filteredLogs();
    var st = FLogbook.stats(state.logs);
    $('#logStats').innerHTML = [
      ['Flights', st.flights, 'in the club log'],
      ['Flight hours', st.hours.toFixed(1), 'h logged'],
      ['Pilots', st.pilots, 'flew this book'],
      ['Sites', st.sites, 'approved locations'],
      ['Caution-flagged', st.caution, 'authorized flights'],
      ['Last flight', st.last ? fmtShortDate(st.last) : '—', st.last ? fmtDate(st.last) : 'no entries']
    ].map(function (t) {
      return '<div class="stat"><span class="stat-label">' + t[0] + '</span><span class="stat-value">' + esc(t[1]) + '</span><span class="stat-sub">' + esc(t[2]) + '</span></div>';
    }).join('');

    var body = $('#logBody');
    if (!logs.length) {
      body.innerHTML = '<tr><td colspan="8"><div class="empty">No flights match these filters.</div></td></tr>';
    } else {
      body.innerHTML = logs.map(function (l) {
        var vc = l.verdict === 'CAUTION' ? 'caution' : 'go';
        return '<tr data-id="' + esc(l.id) + '" tabindex="0">' +
          '<td><span class="cell-date">' + esc(fmtDate(l.date)) + '</span><span class="cell-time">' + esc(fmtTime(l.date)) + (l.source === 'sample' ? ' · <em class="tag-sample">sample</em>' : '') + '</span></td>' +
          '<td><strong>' + esc(l.siteName) + '</strong></td>' +
          '<td>' + esc(l.pilotName) + '</td>' +
          '<td>' + esc(l.aircraftName) + '</td>' +
          '<td class="num mono">' + esc(l.durationMin) + ' min</td>' +
          '<td class="num mono">' + esc(l.maxAltFt) + ' ft</td>' +
          '<td><span class="pill pill-' + vc + '">' + esc(l.verdict) + '</span></td>' +
          '<td>' + esc(l.purpose) + '</td></tr>';
      }).join('');
    }
    $('#logFoot').innerHTML = 'Showing <strong>' + logs.length + '</strong> of <strong>' + state.logs.length + '</strong> flights · stored in this browser only · ' +
      '<button class="link-btn" id="btnResetSamples">Reset to sample data</button>';
  }

  function openLogDetail(id) {
    var l = state.logs.filter(function (x) { return x.id === id; })[0];
    if (!l) return;
    var vc = l.verdict === 'CAUTION' ? 'caution' : 'go';
    var wx = l.weather;
    var chk = l.checklist ? Object.keys(l.checklist).map(function (k) {
      return '<span class="chk-mini ' + (l.checklist[k] ? 'ok' : 'bad') + '">' + (l.checklist[k] ? '✓' : '✕') + ' ' + esc(k) + '</span>';
    }).join('') : '<span class="muted">Checklist snapshot not recorded (manual entry).</span>';
    var html =
      '<div class="detail-head"><div><div class="eyebrow">Flight record</div><h2>' + esc(l.siteName) + '</h2>' +
      '<div class="detail-sub">' + esc(fmtDateTime(l.date)) + ' · ' + esc(l.pilotName) + ' · ' + esc(l.aircraftName) + '</div></div>' +
      '<span class="pill pill-' + vc + ' pill-lg">' + esc(l.verdict) + '</span></div>' +
      '<div class="detail-grid">' +
        kv('Duration', l.durationMin + ' min') + kv('Max altitude', l.maxAltFt + ' ft AGL') + kv('Purpose', l.purpose) +
        kv('Aircraft', l.aircraftName + (l.reg ? ' · ' + l.reg : '')) + kv('Pilot', l.pilotName + (l.pilotCert ? ' · ' + l.pilotCert : '')) +
        kv('Battery at take-off', l.batteryPct != null ? l.batteryPct + '%' : '—') +
        kv('Authorization ref', l.authRef || '—') + kv('Advisor ref', l.advisorRef || '—') +
        kv('Coordinates', (l.lat != null && l.lon != null) ? l.lat.toFixed(4) + ', ' + l.lon.toFixed(4) : '—') +
        kv('Weather', wx ? ('W ' + wx.wind + ' / G ' + wx.gusts + ' m/s · ' + wx.tempC + ' °C · rain ' + (wx.precipProb != null ? wx.precipProb + '%' : '—') + (wx.codeText ? ' · ' + wx.codeText : '')) : '—') +
        kv('Source', l.source === 'sample' ? 'Sample record (demo data)' : l.source === 'manual' ? 'Added manually' : 'Flight Check') +
      '</div>' +
      '<div class="detail-block"><h3>Checklist snapshot</h3><div class="chk-mini-row">' + chk + '</div></div>' +
      '<div class="detail-block"><h3>Why the verdict</h3><ul class="detail-reasons">' + (l.reasons || []).map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul></div>' +
      (l.notes ? '<div class="detail-block"><h3>Notes</h3><p>' + esc(l.notes) + '</p></div>' : '') +
      '<div class="detail-actions"><button class="btn btn-danger-ghost" id="btnDeleteLog" data-id="' + esc(l.id) + '">Delete this record</button><button class="btn btn-ghost" data-close="1">Close</button></div>';
    openModal(html);
  }

  function kv(k, v) { return '<div class="kv"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>'; }

  function deleteLog(id) {
    state.logs = state.logs.filter(function (l) { return l.id !== id; });
    FLogbook.save(state.logs);
    closeModal();
    renderLogbook();
    toast('Record deleted', '');
  }

  function openAddManual() {
    var now = new Date();
    var html =
      '<div class="detail-head"><div><div class="eyebrow">Manual entry</div><h2>Add a flight log</h2><div class="detail-sub">For flights already flown or logged offline.</div></div></div>' +
      '<div class="form-grid manual-form">' +
        '<div class="field"><label for="mDate">Date &amp; time</label><input id="mDate" type="datetime-local" value="' + localIso(now) + '"></div>' +
        '<div class="field"><label for="mSite">Site name</label><input id="mSite" type="text" list="siteList" placeholder="e.g. West Practice Field"><datalist id="siteList">' +
          (FDemo.SITES ? Object.keys(FDemo.SITES).map(function (k) { return '<option value="' + esc(FDemo.SITES[k].name) + '">'; }).join('') : '') +
        '</datalist></div>' +
        '<div class="field"><label for="mPilot">Pilot</label><select id="mPilot">' + FDemo.PILOTS.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="mAircraft">Aircraft</label><select id="mAircraft">' + FDemo.AIRCRAFT.map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(a.name) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="mDuration">Duration <span class="unit">min</span></label><input id="mDuration" type="number" min="1" max="480" value="30"></div>' +
        '<div class="field"><label for="mAlt">Max altitude <span class="unit">ft AGL</span></label><input id="mAlt" type="number" min="0" max="400" value="100"></div>' +
        '<div class="field"><label for="mPurpose">Purpose</label><select id="mPurpose">' + FDemo.PURPOSES.map(function (p) { return '<option>' + esc(p) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="mVerdict">Verdict</label><select id="mVerdict"><option>GO</option><option>CAUTION</option></select></div>' +
        '<div class="field span-2"><label for="mAuth">Authorization / advisor ref <span class="unit">optional</span></label><input id="mAuth" type="text" placeholder="e.g. approval email or LAANC reference"></div>' +
        '<div class="field span-2"><label for="mNotes">Notes <span class="unit">optional</span></label><input id="mNotes" type="text"></div>' +
      '</div>' +
      '<div class="form-error" id="mError" hidden></div>' +
      '<div class="detail-actions"><button class="btn btn-primary" id="btnSaveManual">Save flight</button><button class="btn btn-ghost" data-close="1">Cancel</button></div>';
    openModal(html);
  }

  function saveManual() {
    var site = $('#mSite').value.trim();
    var err = $('#mError');
    var dur = Number($('#mDuration').value), alt = Number($('#mAlt').value);
    var date = $('#mDate').value;
    function fail(msg) { err.textContent = msg; err.hidden = false; return; }
    if (!site) return fail('Please enter a site name.');
    if (!date) return fail('Please choose a date and time.');
    if (!(dur >= 1 && dur <= 480)) return fail('Duration must be between 1 and 480 minutes.');
    if (!(alt >= 0 && alt <= 400)) return fail('Max altitude must be between 0 and 400 ft AGL.');
    var pilot = getPilot($('#mPilot').value), ac = getAircraft($('#mAircraft').value);
    var known = null;
    Object.keys(FDemo.SITES).forEach(function (k) { if (FDemo.SITES[k].name === site) known = FDemo.SITES[k]; });
    var derived = FLogbook.newId();
    var entry = {
      id: derived, date: date.length === 16 ? date : date.slice(0, 16),
      siteId: known ? known.id : null, siteName: site,
      lat: known ? known.lat : null, lon: known ? known.lon : null,
      pilotId: pilot.id, pilotName: pilot.name, pilotCert: pilot.cert,
      aircraftId: ac.id, aircraftName: ac.name, reg: ac.reg,
      durationMin: Math.round(dur), maxAltFt: Math.round(alt),
      purpose: $('#mPurpose').value, verdict: $('#mVerdict').value,
      authRef: $('#mAuth').value.trim(), advisorRef: '', notes: $('#mNotes').value.trim(),
      weather: null, batteryPct: null,
      reasons: ['Manual entry — verdict recorded by club officer'],
      checklist: null, source: 'manual'
    };
    state.logs.push(entry);
    FLogbook.save(state.logs);
    closeModal();
    renderLogbook();
    toast('Flight added to the logbook', 'ok');
  }

  function exportCsv() {
    var logs = filteredLogs();
    var csv = FLogbook.toCsv(logs);
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    var d = new Date();
    a.href = url;
    a.download = 'flypass-flight-log-' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 500);
    toast('CSV exported — ' + logs.length + ' flights', 'ok');
  }

  /* ============================================================ quarterly report */
  function renderReport() {
    var qSel = $('#reportQuarter');
    var qs = FLogbook.quartersIn(state.logs);
    if (!qs.length) {
      qs = [FLogbook.quarterOf(localIso(new Date()))];
    }
    if (!state.reportQuarter || qs.indexOf(state.reportQuarter) < 0) state.reportQuarter = qs[0];
    qSel.innerHTML = qs.map(function (q) { return '<option value="' + q + '"' + (q === state.reportQuarter ? ' selected' : '') + '>' + esc(FLogbook.quarterLabel(q)) + '</option>'; }).join('');

    var q = state.reportQuarter;
    var logs = state.logs.filter(function (l) { return FLogbook.quarterOf(l.date) === q; });
    var st = FLogbook.stats(logs);
    var months = FLogbook.quarterMonths(q);

    // monthly buckets
    var mb = months.map(function (m) { return { label: m.label, year: m.year, month: m.month, GO: 0, CAUTION: 0, total: 0 }; });
    logs.forEach(function (l) {
      var d = new Date(l.date);
      mb.forEach(function (b) { if (b.year === d.getFullYear() && b.month === d.getMonth()) { b[l.verdict === 'CAUTION' ? 'CAUTION' : 'GO']++; b.total++; } });
    });

    // by pilot
    var byPilot = {};
    logs.forEach(function (l) {
      var k = l.pilotName || '—';
      byPilot[k] = byPilot[k] || { flights: 0, mins: 0, cert: l.pilotCert || '' };
      byPilot[k].flights++; byPilot[k].mins += Number(l.durationMin) || 0;
    });
    // by aircraft
    var byAc = {};
    logs.forEach(function (l) {
      var k = l.aircraftName || '—';
      byAc[k] = byAc[k] || { flights: 0, mins: 0, reg: l.reg || '' };
      byAc[k].flights++; byAc[k].mins += Number(l.durationMin) || 0;
    });
    // by site
    var bySite = {};
    logs.forEach(function (l) {
      var k = l.siteName || '—';
      bySite[k] = bySite[k] || { flights: 0, mins: 0 };
      bySite[k].flights++; bySite[k].mins += Number(l.durationMin) || 0;
    });
    var sitesSorted = Object.keys(bySite).map(function (k) { return { name: k, flights: bySite[k].flights, mins: bySite[k].mins }; })
      .sort(function (a, b) { return b.flights - a.flights || b.mins - a.mins; });

    var caution = logs.filter(function (l) { return l.verdict === 'CAUTION'; });
    var maxBar = Math.max(1, Math.max.apply(null, mb.map(function (b) { return b.total; })));
    var chartW = 640, chartH = 170, padL = 34, padB = 28, padT = 14;
    var plotH = chartH - padB - padT;
    var slot = (chartW - padL) / mb.length;
    var bars = mb.map(function (b, i) {
      var x = padL + i * slot + slot * 0.22;
      var w = slot * 0.56;
      var hGo = (b.GO / maxBar) * plotH;
      var hCa = (b.CAUTION / maxBar) * plotH;
      var y0 = chartH - padB;
      return '<rect x="' + x + '" y="' + (y0 - hGo) + '" width="' + w + '" height="' + hGo + '" rx="3" fill="#12B76A"></rect>' +
        '<rect x="' + x + '" y="' + (y0 - hGo - hCa) + '" width="' + w + '" height="' + hCa + '" rx="3" fill="#F79009"></rect>' +
        (b.total ? '<text x="' + (x + w / 2) + '" y="' + (y0 - hGo - hCa - 6) + '" text-anchor="middle" class="chart-val">' + b.total + '</text>' : '') +
        '<text x="' + (x + w / 2) + '" y="' + (chartH - 8) + '" text-anchor="middle" class="chart-lbl">' + esc(b.label) + ' ' + b.year + '</text>';
    }).join('');
    var grid = [0, 0.5, 1].map(function (f) {
      var y = chartH - padB - f * plotH;
      return '<line x1="' + padL + '" x2="' + chartW + '" y1="' + y + '" y2="' + y + '" stroke="#E3E9EF" stroke-width="1"></line>' +
        '<text x="' + (padL - 6) + '" y="' + (y + 4) + '" text-anchor="end" class="chart-tick">' + Math.round(f * maxBar) + '</text>';
    }).join('');
    var chart = '<svg class="report-chart" viewBox="0 0 ' + chartW + ' ' + chartH + '" role="img" aria-label="Flights per month">' + grid + bars + '</svg>';

    var pilotRows = Object.keys(byPilot).sort(function (a, b) { return byPilot[b].flights - byPilot[a].flights; }).map(function (k) {
      return '<tr><td>' + esc(k) + '</td><td class="num mono">' + byPilot[k].flights + '</td><td class="num mono">' + fmtHours(byPilot[k].mins) + '</td><td class="fine">' + esc(byPilot[k].cert || '—') + '</td></tr>';
    }).join('') || '<tr><td colspan="4" class="muted">No flights this quarter.</td></tr>';

    var acRows = Object.keys(byAc).sort(function (a, b) { return byAc[b].flights - byAc[a].flights; }).map(function (k) {
      return '<tr><td>' + esc(k) + '</td><td class="fine">' + esc(byAc[k].reg || '—') + '</td><td class="num mono">' + byAc[k].flights + '</td><td class="num mono">' + fmtHours(byAc[k].mins) + '</td></tr>';
    }).join('') || '<tr><td colspan="4" class="muted">No flights this quarter.</td></tr>';

    var siteRows = sitesSorted.map(function (s) {
      return '<tr><td>' + esc(s.name) + '</td><td class="num mono">' + s.flights + '</td><td class="num mono">' + fmtHours(s.mins) + '</td></tr>';
    }).join('') || '<tr><td colspan="3" class="muted">No flights this quarter.</td></tr>';

    var cautionRows = caution.map(function (l) {
      return '<tr><td>' + esc(fmtDate(l.date)) + '</td><td>' + esc(l.siteName) + '</td><td>' + esc(l.pilotName) + '</td><td class="mono">' + esc(l.authRef || '—') + '</td></tr>';
    }).join('') || '<tr><td colspan="4" class="muted">No controlled-airspace flights this quarter.</td></tr>';

    var sampleCount = logs.filter(function (l) { return l.source === 'sample'; }).length;
    var compliance = st.checklistPassRate == null ? '—' : Math.round(st.checklistPassRate * 100) + '%';

    $('#reportSheet').innerHTML =
      '<div class="report-top">' +
        '<div><div class="report-eyebrow">' + esc(FDemo.CLUB.name) + '</div>' +
        '<h2>Quarterly Flight Safety Report</h2>' +
        '<div class="report-period">' + esc(FLogbook.quarterLabel(q)) + ' · prepared ' + esc(fmtDate(new Date())) + '</div></div>' +
        '<div class="report-brand"><svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#0E1A26"/><path d="M7 18l5-5 4 4 9-9" fill="none" stroke="#06AED4" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="25" cy="8" r="2.4" fill="#06AED4"/></svg><span>FlyPass</span></div>' +
      '</div>' +

      '<div class="report-kpis">' +
        kpi('Flights', st.flights) + kpi('Flight hours', st.hours.toFixed(1)) + kpi('Active pilots', st.pilots) +
        kpi('Sites used', st.sites) + kpi('Caution-flagged', st.caution) + kpi('Checklist compliance', compliance) +
        kpi('Reported incidents', '0') +
      '</div>' +

      '<div class="report-section"><h3>Flights by month</h3>' +
        '<div class="chart-wrap">' + chart + '<div class="chart-legend"><span><i class="sw sw-go"></i>GO</span><span><i class="sw sw-caution"></i>CAUTION (authorized)</span></div></div>' +
      '</div>' +

      '<div class="report-cols">' +
        '<div class="report-section"><h3>By pilot</h3><table class="rep-table"><thead><tr><th>Pilot</th><th class="num">Flights</th><th class="num">Hours</th><th>Certificate</th></tr></thead><tbody>' + pilotRows + '</tbody></table></div>' +
        '<div class="report-section"><h3>By aircraft</h3><table class="rep-table"><thead><tr><th>Aircraft</th><th>Registration</th><th class="num">Flights</th><th class="num">Hours</th></tr></thead><tbody>' + acRows + '</tbody></table></div>' +
      '</div>' +

      '<div class="report-cols">' +
        '<div class="report-section"><h3>Top sites</h3><table class="rep-table"><thead><tr><th>Site</th><th class="num">Flights</th><th class="num">Hours</th></tr></thead><tbody>' + siteRows + '</tbody></table></div>' +
        '<div class="report-section"><h3>Controlled-airspace flights &amp; authorizations</h3><table class="rep-table"><thead><tr><th>Date</th><th>Site</th><th>Pilot</th><th>Reference</th></tr></thead><tbody>' + cautionRows + '</tbody></table></div>' +
      '</div>' +

      '<div class="report-notes">' +
        '<h3>Notes &amp; data basis</h3>' +
        '<ul>' +
          '<li>Figures are computed from the club logbook in this browser (' + st.flights + ' flights in the selected quarter' + (sampleCount ? ', including ' + sampleCount + ' sample records for demonstration' : '') + ').</li>' +
          '<li>Airspace verdicts use FlyPass\'s synthetic demo airspace dataset — not real NOTAM or FAA data.</li>' +
          '<li>Weather checks used live Open-Meteo readings at the time each flight was logged.</li>' +
          '<li>Checklist compliance counts flights where all six pre-flight items passed (Aircraft registration, Club insurance, Pilot certificate, Advisor approval, Battery level, Weather).</li>' +
          '<li>Reported incidents: the demo logbook has no incident field, so none are recorded here.</li>' +
        '</ul>' +
      '</div>' +

      '<div class="report-sign">' +
        '<div class="sign-line"><span>Club President</span><i></i></div>' +
        '<div class="sign-line"><span>Faculty Advisor · ' + esc(FDemo.CLUB.advisor) + '</span><i></i></div>' +
        '<div class="sign-line"><span>Date</span><i></i></div>' +
      '</div>';
  }

  function kpi(label, value) {
    return '<div class="report-kpi"><span>' + esc(label) + '</span><b>' + esc(value) + '</b></div>';
  }

  /* ============================================================ zone directory */
  function renderZoneDirectory() {
    var dir = FAirspace.directory(state.zones, new Date());
    var now = new Date();
    $('#zoneNow').textContent = 'evaluated ' + fmtDateTime(now);
    $('#zoneBody').innerHTML = dir.map(function (d) {
      var z = d.zone;
      var vcls = z.verdict === 'no_go' ? 'nogo' : 'caution';
      var stCls = d.active ? 'active' : 'off';
      return '<tr><td><strong>' + esc(z.short) + '</strong><div class="fine">' + esc(z.name) + '</div></td>' +
        '<td><span class="type-chip t-' + esc(z.type) + '">' + esc(z.type) + '</span></td>' +
        '<td><span class="pill pill-' + vcls + '">' + (z.verdict === 'no_go' ? 'NO-GO' : 'CAUTION') + '</span></td>' +
        '<td><span class="status-pill ' + stCls + '">' + esc(d.label) + '</span></td>' +
        '<td class="fine">' + esc(z.rule) + '<div class="fine muted">' + esc(z.authority) + '</div></td></tr>';
    }).join('');
  }

  /* ============================================================ degree planner (GradBuddy) */
  function initPlanner() {
    if (state.planner.loaded) return;
    state.planner.loaded = true;
    var stSel = $('#plState');
    stSel.innerHTML = FDemo.US_STATES.map(function (s) { return '<option value="' + s[0] + '">' + esc(s[1]) + '</option>'; }).join('');
    stSel.value = 'MN';
    stSel.addEventListener('change', function () { loadColleges(stSel.value, null); });
    $('#plCollege').addEventListener('change', function () { loadMajors($('#plCollege').value, null); });
    $('#btnPlan').addEventListener('click', runPlan);
    loadColleges('MN', '174066').then(function () { return loadMajors($('#plCollege').value, '14.02'); }).then(function () { return runPlan(); });
  }

  function loadColleges(stateCode, preferId) {
    var sel = $('#plCollege');
    sel.innerHTML = '<option value="">Loading colleges…</option>';
    $('#plMajor').innerHTML = '<option value="">Loading majors…</option>';
    return FGrad.colleges(stateCode).then(function (list) {
      state.planner.colleges = list;
      sel.innerHTML = list.map(function (c) {
        return '<option value="' + esc(c.unit_id) + '">' + esc(c.name) + (c.city ? ' — ' + esc(c.city) : '') + '</option>';
      }).join('') || '<option value="">No colleges returned</option>';
      var pick = list.filter(function (c) { return String(c.unit_id) === String(preferId); })[0] || list[0];
      if (pick) sel.value = pick.unit_id;
      return pick;
    }).catch(function (err) {
      sel.innerHTML = '<option value="">Could not load colleges</option>';
      state.planner.error = 'Could not load colleges: ' + err.message;
      state.planner.result = null;
      renderPlanResult();
      throw err;
    });
  }

  function loadMajors(collegeId, preferCip) {
    var sel = $('#plMajor');
    if (!collegeId) { sel.innerHTML = '<option value="">Choose a college first</option>'; return Promise.resolve(); }
    sel.innerHTML = '<option value="">Loading majors…</option>';
    return FGrad.majors(collegeId).then(function (majors) {
      // school-offered majors first, then the rest
      majors.sort(function (a, b) {
        if (a.at_school !== b.at_school) return a.at_school ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      state.planner.majors = majors;
      sel.innerHTML = majors.map(function (m) {
        return '<option value="' + esc(m.cip_code) + '" data-name="' + esc(m.name) + '">' + esc(m.name) + (m.at_school ? ' ★' : '') + '</option>';
      }).join('');
      var pick = majors.filter(function (m) { return m.cip_code === preferCip; })[0] ||
        majors.filter(function (m) { return /Aerospace|Aeronaut|Unmanned|Aviation/i.test(m.name); })[0] || majors[0];
      if (pick) sel.value = pick.cip_code;
    }).catch(function (err) {
      sel.innerHTML = '<option value="">Could not load majors</option>';
      state.planner.error = 'Could not load majors: ' + err.message;
      renderPlanResult();
    });
  }

  function runPlan() {
    var collegeId = $('#plCollege').value;
    var majorSel = $('#plMajor');
    var majorName = majorSel.options[majorSel.selectedIndex] ? majorSel.options[majorSel.selectedIndex].dataset.name : '';
    var stateCode = $('#plState').value;
    var income = Number($('#plIncome').value);
    var parent = Number($('#plParent').value) || 0;
    if (!collegeId || !majorName) { state.planner.error = 'Pick a college and a major first.'; renderPlanResult(); return; }
    if (!isFinite(income) || income < 0) { state.planner.error = 'Enter a family income of $0 or more.'; renderPlanResult(); return; }
    var person = {
      college: Number(collegeId), major: majorName, degree_type: 'bachelors', state: stateCode, family_income: income
    };
    if (parent > 0) person.parent_contribution = parent;
    var runId = ++state.planner.runId;
    state.planner.loading = true;
    state.planner.error = null;
    renderPlanResult();
    return FGrad.plan({ person: person }).then(function (d) {
      if (runId !== state.planner.runId) return;
      state.planner.result = d;
      state.planner.loading = false;
      renderPlanResult();
    }).catch(function (err) {
      if (runId !== state.planner.runId) return;
      state.planner.loading = false;
      state.planner.result = null;
      state.planner.error = err.message || 'GradBuddy request failed';
      renderPlanResult();
    });
  }

  function renderPlanResult() {
    var el = $('#planResult');
    var p = state.planner;
    if (p.loading) {
      el.innerHTML = '<div class="placeholder"><div class="ph-spinner"></div><h3>Asking GradBuddy for your plan…</h3><p>POST /v1/plan → plan.gradbuddy.io</p></div>';
      return;
    }
    if (p.error) {
      el.innerHTML = '<div class="plan-error"><strong>Could not build a plan.</strong><p>' + esc(p.error) + '</p><button class="btn btn-sm btn-ghost" id="btnPlanRetry">Try again</button></div>';
      return;
    }
    var d = p.result;
    if (!d) {
      el.innerHTML = '<div class="placeholder"><div class="ph-icon">$</div><h3>Your plan appears here</h3><p>Pick a college, a major and your family income, then press <strong>Get my plan</strong>.</p></div>';
      return;
    }
    var person = d.person || {};
    var ctx = d.context || {};
    var expl = d.explanation || {};
    var head = d.headline || {};
    var res = d.result || {};
    var min = d.minimum || {};
    var costYear = (person.tuition || 0) + (person.room_and_board || 0) + (person.other_expenses || 0);
    var aid = (person.scholarships || []).reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0);
    var income0 = person.starting_income || res.first_year_income || 0;
    var monthly = head.monthly_payment != null ? head.monthly_payment : null;
    var monthlyPct = monthly && income0 ? (monthly * 12 / income0 * 100) : null;
    var loans = (head.breakdown && head.breakdown.loans) || [];
    var maxLoan = loans.reduce(function (m, l) { return Math.max(m, l.borrowed || 0); }, 1);
    var fixed = d.lowest_fixed_payment && d.lowest_fixed_payment.monthly_payment;
    var aidRow = (person.scholarships || [])[0];
    var loanHtml = loans.map(function (l) {
      return '<div class="loan-row"><span class="loan-name">' + esc(l.name) + '</span><span class="loan-bar"><i style="width:' + Math.max(3, Math.round((l.borrowed || 0) / maxLoan * 100)) + '%"></i></span><span class="loan-amt mono">' + esc(fmtMoney(l.borrowed)) + '</span></div>';
    }).join('');
    var details = (expl.details || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');
    el.innerHTML =
      '<div class="plan-head">' +
        '<div class="plan-eyebrow">GradBuddy plan · ' + esc(ctx.college_name || '') + ' · ' + esc(person.major || '') + '</div>' +
        '<h2 class="plan-title">' + esc(expl.title || '') + '</h2>' +
        '<p class="plan-lead">' + esc(expl.lead || '') + '</p>' +
      '</div>' +
      '<div class="plan-tiles">' +
        planTile('Cost per year (est.)', fmtMoney(costYear), 'Tuition ' + fmtMoney(person.tuition) + ' · housing ' + fmtMoney(person.room_and_board) + ' · other ' + fmtMoney(person.other_expenses)) +
        planTile('Grants & scholarships (est.)', fmtMoney(aid) + (aidRow && aidRow.is_recurring ? ' /yr' : ''), aidRow ? aidRow.name : 'No estimate returned') +
        planTile('Starting salary (first year)', fmtMoney(income0), person.starting_income_source ? 'Basis: ' + person.starting_income_source.source + ' · ' + person.starting_income_source.data_year + ' data' : '') +
        planTile('Total borrowed', fmtMoney(res.total_borrowed), 'Across ' + (person.graduation_time || 4) + ' years') +
        planTile('Total repaid — recommended', fmtMoney(res.total_cost), 'Paying only the minimum: ' + fmtMoney(min.total_cost) + (min.total_cost && res.total_cost ? ' (+' + fmtMoney(min.total_cost - res.total_cost) + ')' : '')) +
        planTile('Monthly payment', monthly != null ? fmtMoney(monthly) : '—', monthlyPct != null ? Math.round(monthlyPct) + '% of first-year salary' + (fixed ? ' · lowest fixed: ' + fmtMoney(fixed) + '/mo' : '') : '') +
      '</div>' +
      '<div class="plan-body">' +
        (details ? '<div class="plan-details"><h3>What the planner says</h3><ul>' + details + '</ul></div>' : '') +
        (loanHtml ? '<div class="plan-loans"><h3>Borrowing by loan source</h3>' + loanHtml + '</div>' : '') +
      '</div>' +
      '<div class="plan-actions">' +
        (d.link && d.link.url ? '<a class="btn btn-primary" id="planLink" href="' + esc(d.link.url) + '" target="_blank" rel="noopener">Open this plan on GradBuddy ↗</a>' : '') +
        (d.link && d.link.note ? '<p class="fine">' + esc(d.link.note) + '</p>' : '') +
        '<p class="fine">Estimates computed by the GradBuddy Plan API (plan.gradbuddy.io) from federal data · not financial advice.</p>' +
      '</div>';
  }

  function planTile(label, value, sub) {
    return '<div class="plan-tile"><span class="pt-label">' + esc(label) + '</span><b class="pt-value">' + esc(value) + '</b><span class="pt-sub">' + esc(sub) + '</span></div>';
  }

  /* ============================================================ events */
  function bindEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target.closest('[data-view], [data-goto], [data-close], [data-site]');
      if (!t) return;
      if (t.dataset.view) { setView(t.dataset.view); return; }
      if (t.dataset.goto) { setView(t.dataset.goto); return; }
      if (t.dataset.close) { closeModal(); return; }
      if (t.hasAttribute('data-site')) {
        var sid = t.getAttribute('data-site');
        if (sid) {
          var s = state.sites.filter(function (x) { return x.id === sid; })[0];
          if (s) selectPoint({ lat: s.lat, lon: s.lon, name: s.name, siteId: s.id });
          if (map) map.panTo([s.lat, s.lon]);
        }
        return;
      }
    });

    $('#radius').addEventListener('input', function (e) {
      state.radius = Number(e.target.value);
      $('#radiusOut').textContent = state.radius + ' m';
      if (pinCircle) pinCircle.setRadius(state.radius);
      recompute();
    });

    // checklist controls (delegated)
    $('#checklistCard').addEventListener('change', function (e) {
      var t = e.target;
      if (t.id === 'acSelect') { state.aircraftId = t.value; recompute(); }
      else if (t.id === 'pilotSelect') { state.pilotId = t.value; recompute(); }
      else if (t.id === 'advisorChk') { state.advisorApproved = t.checked; recompute(); }
      else if (t.id === 'advisorRef') { state.advisorRef = t.value; recompute(); }
      else if (t.id === 'batteryRange') { state.battery = Number(t.value); recompute(); }
    });
    $('#checklistCard').addEventListener('input', function (e) {
      if (e.target.id === 'batteryRange') { $('#batteryOut').textContent = e.target.value + '%'; }
      if (e.target.id === 'advisorRef') { state.advisorRef = e.target.value; }
    });
    $('#checklistCard').addEventListener('click', function (e) {
      if (e.target.id === 'btnWxRetry') { loadWeather(); }
    });
    $('#weatherCard').addEventListener('click', function (e) {
      if (e.target.id === 'btnWxRetry') { loadWeather(); }
    });

    // log card (delegated)
    $('#logCard').addEventListener('input', function (e) {
      var t = e.target;
      if (t.id === 'fDuration') { state.flight.duration = t.value; updateLogButton(); }
      else if (t.id === 'fAlt') { state.flight.altFt = t.value; updateLogButton(); }
      else if (t.id === 'fNotes') { state.flight.notes = t.value; }
      else if (t.id === 'fAuth') { state.authRef = t.value; updateLogButton(); }
    });
    $('#logCard').addEventListener('change', function (e) {
      var t = e.target;
      if (t.id === 'fPurpose') { state.flight.purpose = t.value; }
    });
    $('#logCard').addEventListener('click', function (e) {
      if (e.target.id === 'btnLogFlight') logFlight();
    });

    // logbook
    $('#logSearch').addEventListener('input', function (e) { state.logFilters.q = e.target.value; renderLogbook(); });
    $('#logPilot').addEventListener('change', function (e) { state.logFilters.pilot = e.target.value; renderLogbook(); });
    $('#logVerdict').addEventListener('change', function (e) { state.logFilters.verdict = e.target.value; renderLogbook(); });
    $('#logQuarter').addEventListener('change', function (e) { state.logFilters.quarter = e.target.value; renderLogbook(); });
    $('#logSort').addEventListener('change', function (e) { state.logFilters.sort = e.target.value; renderLogbook(); });
    $('#btnAddManual').addEventListener('click', openAddManual);
    $('#btnExportCsv').addEventListener('click', exportCsv);
    $('#logBody').addEventListener('click', function (e) {
      var tr = e.target.closest('tr[data-id]');
      if (tr) openLogDetail(tr.getAttribute('data-id'));
    });
    $('#logBody').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        var tr = e.target.closest('tr[data-id]');
        if (tr) { e.preventDefault(); openLogDetail(tr.getAttribute('data-id')); }
      }
    });
    $('#logFoot').addEventListener('click', function (e) {
      if (e.target.id === 'btnResetSamples') {
        state.logs = FLogbook.reset();
        renderLogbook();
        toast('Logbook reset to the 16 sample flights', '');
      }
    });

    // report
    $('#reportQuarter').addEventListener('change', function (e) { state.reportQuarter = e.target.value; renderReport(); });
    $('#btnPrint').addEventListener('click', function () { window.print(); });

    // modal
    $('#modal').addEventListener('click', function (e) {
      if (e.target.id === 'btnDeleteLog') {
        var btn = e.target;
        if (btn.dataset.armed === '1') { deleteLog(btn.dataset.id); return; }
        btn.dataset.armed = '1';
        btn.textContent = 'Click again to confirm delete';
        setTimeout(function () { if (btn.isConnected) { btn.dataset.armed = '0'; btn.textContent = 'Delete this record'; } }, 3500);
      }
      if (e.target.id === 'btnSaveManual') saveManual();
      if (e.target.id === 'btnPlanRetry') runPlan();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
    });

    // about reset
    $('#btnResetDemo').addEventListener('click', function () {
      if (this.dataset.armed === '1') {
        this.dataset.armed = '0';
        this.textContent = 'Reset demo data';
        state.logs = FLogbook.reset();
        try { localStorage.removeItem('flypass.prefs.v1'); } catch (err) {}
        state.advisorApproved = false; state.advisorRef = ''; state.authRef = '';
        recompute();
        renderLogbook(); renderReport();
        toast('Demo data reset', '');
        return;
      }
      this.dataset.armed = '1';
      this.textContent = 'Click again to reset everything';
      var self = this;
      setTimeout(function () { if (self.isConnected) { self.dataset.armed = '0'; self.textContent = 'Reset demo data'; } }, 3500);
    });
  }

  /* ============================================================ boot */
  function loadGeojson(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + ' → HTTP ' + r.status);
      return r.json();
    });
  }

  function boot() {
    state.logs = FLogbook.load();
    bindEvents();
    renderZoneDirectory();

    var hash = (location.hash || '').replace('#', '');
    setView(VIEWS.indexOf(hash) >= 0 ? hash : 'check');

    if (location.protocol === 'file:') {
      $('#verdictBox').innerHTML = '<div class="card verdict v-nogo"><div class="verdict-titles"><div class="verdict-title">Open FlyPass over HTTP</div><div class="verdict-sub">This page loads GeoJSON data with fetch(), which browsers block on file:// — run <code>python3 -m http.server</code> in the project folder, or use the live GitHub Pages URL.</div></div></div>';
      return;
    }

    Promise.all([
      loadGeojson('data/basemap.geojson'),
      loadGeojson('data/airspace.geojson'),
      loadGeojson('data/sites.geojson')
    ]).then(function (res) {
      state.basemap = res[0];
      state.zoneFeatures = res[1].features;
      state.zones = res[1].features.map(FAirspace.fromFeature);
      state.sites = res[2].features.map(function (f) {
        var p = f.properties;
        return { id: p.id, name: p.name, note: p.note || '', lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0],
                 labelDx: p.label_dx || 0, labelDy: p.label_dy || 0 };
      });
      initMap();
      addBasemap(state.basemap);
      addZones(res[1], state.zones);
      addSites(state.sites);
      renderSiteChips();
      renderZoneDirectory();
      var start = state.sites.filter(function (s) { return s.id === 'west-field'; })[0] || state.sites[0];
      selectPoint({ lat: start.lat, lon: start.lon, name: start.name, siteId: start.id });
      document.body.classList.add('ready');
    }).catch(function (err) {
      $('#verdictBox').innerHTML = '<div class="card verdict v-nogo"><div class="verdict-titles"><div class="verdict-title">Could not load the demo dataset</div><div class="verdict-sub">' + esc(err.message) + '</div></div></div>';
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* small debug surface for the automated tests */
  window.FlyPassApp = {
    state: state,
    selectSite: function (id) {
      var s = state.sites.filter(function (x) { return x.id === id; })[0];
      if (s) selectPoint({ lat: s.lat, lon: s.lon, name: s.name, siteId: s.id });
    },
    selectPoint: selectPoint,
    setView: setView
  };
})();
