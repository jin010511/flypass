/* FlyPass — live weather from Open-Meteo (CC BY 4.0) + club SOP evaluation. */
(function () {
  'use strict';

  var WX_CODES = {
    0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
    45: 'Fog', 48: 'Rime fog',
    51: 'Light drizzle', 53: 'Drizzle', 55: 'Dense drizzle',
    56: 'Freezing drizzle', 57: 'Freezing drizzle',
    61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
    71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
    80: 'Rain showers', 81: 'Rain showers', 82: 'Violent showers',
    85: 'Snow showers', 86: 'Snow showers',
    95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Severe thunderstorm'
  };

  /* Club standard operating limits (shown in the Data & About tab). */
  var SOP = {
    wind: { caution: 8, nogo: 12 },        // m/s sustained
    gust: { caution: 12, nogo: 16 },       // m/s
    precipProb: { caution: 40, nogo: 70 }, // %
    precip: { nogo: 0.5 },                 // mm in the current hour
    visKm: { nogo: 1.6, caution: 3 },      // km
    tempC: { low: -5, high: 38 }           // °C
  };

  function buildUrl(lat, lon) {
    return 'https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(5) +
      '&longitude=' + lon.toFixed(5) +
      '&current=temperature_2m,wind_speed_10m,wind_gusts_10m,precipitation,weather_code' +
      '&hourly=precipitation_probability,visibility&forecast_days=1&timezone=auto&wind_speed_unit=ms';
  }

  async function fetchWeather(lat, lon) {
    var res = await fetch(buildUrl(lat, lon));
    if (!res.ok) throw new Error('Open-Meteo responded ' + res.status);
    var d = await res.json();
    var cur = d.current || {};
    var h = d.hourly || {};
    var key = (cur.time || '').slice(0, 13);
    var idx = -1;
    if (h.time) {
      for (var i = 0; i < h.time.length; i++) {
        if (h.time[i].slice(0, 13) === key) { idx = i; break; }
      }
    }
    var pp = idx >= 0 && h.precipitation_probability ? h.precipitation_probability[idx] : null;
    var vis = idx >= 0 && h.visibility ? h.visibility[idx] : null;
    var code = typeof cur.weather_code === 'number' ? cur.weather_code : null;
    return {
      tempC: cur.temperature_2m,
      wind: cur.wind_speed_10m,
      gusts: cur.wind_gusts_10m,
      precip: cur.precipitation == null ? 0 : cur.precipitation,
      precipProb: pp,
      visibilityKm: vis == null ? null : vis / 1000,
      code: code,
      codeText: code == null ? '—' : (WX_CODES[code] || ('Code ' + code)),
      time: cur.time,
      fetchedAt: new Date()
    };
  }

  function lvlText(level) { return level >= 2 ? 'NO-GO' : level === 1 ? 'CAUTION' : 'OK'; }

  /** Evaluate weather against club SOP limits. level: 0 OK, 1 CAUTION, 2 NO-GO. */
  function evaluate(wx) {
    var level = 0;
    var items = [];
    var reasons = [];

    function add(key, label, value, lvl, text) {
      items.push({ key: key, label: label, value: value, level: lvl, text: text });
      if (lvl > level) level = lvl;
      if (lvl > 0) reasons.push({ level: lvl, text: text });
    }

    // sustained wind
    if (wx.wind != null) {
      var wl = wx.wind >= SOP.wind.nogo ? 2 : wx.wind >= SOP.wind.caution ? 1 : 0;
      add('wind', 'Sustained wind', wx.wind.toFixed(1) + ' m/s', wl,
        wl === 0 ? 'Sustained wind ' + wx.wind.toFixed(1) + ' m/s — within limits'
                 : 'Sustained wind ' + wx.wind.toFixed(1) + ' m/s — above the ' +
                   (wl === 2 ? SOP.wind.nogo : SOP.wind.caution) + ' m/s ' + (wl === 2 ? 'no-go' : 'caution') + ' limit');
    }
    // gusts
    if (wx.gusts != null) {
      var gl = wx.gusts >= SOP.gust.nogo ? 2 : wx.gusts >= SOP.gust.caution ? 1 : 0;
      add('gusts', 'Gusts', wx.gusts.toFixed(1) + ' m/s', gl,
        gl === 0 ? 'Gusts ' + wx.gusts.toFixed(1) + ' m/s — within limits'
                 : 'Gusts ' + wx.gusts.toFixed(1) + ' m/s — above the ' +
                   (gl === 2 ? SOP.gust.nogo : SOP.gust.caution) + ' m/s ' + (gl === 2 ? 'no-go' : 'caution') + ' limit');
    }
    // rain
    var rainLvl = 0, rainWhy = '';
    if (wx.precip >= SOP.precip.nogo) { rainLvl = 2; rainWhy = 'Rain ' + wx.precip.toFixed(1) + ' mm falling — no-go'; }
    else if (wx.precipProb != null && wx.precipProb >= SOP.precipProb.nogo) { rainLvl = 2; rainWhy = 'Rain chance ' + wx.precipProb + '% — above the ' + SOP.precipProb.nogo + '% no-go limit'; }
    else if (wx.precipProb != null && wx.precipProb >= SOP.precipProb.caution) { rainLvl = 1; rainWhy = 'Rain chance ' + wx.precipProb + '% — above the ' + SOP.precipProb.caution + '% caution limit'; }
    add('rain', 'Rain', (wx.precipProb != null ? wx.precipProb + '% chance' : wx.precip.toFixed(1) + ' mm'), rainLvl,
      rainWhy || ('Rain chance ' + (wx.precipProb != null ? wx.precipProb + '%' : '—') + ' — within limits'));
    // visibility
    if (wx.visibilityKm != null) {
      var vl = wx.visibilityKm < SOP.visKm.nogo ? 2 : wx.visibilityKm < SOP.visKm.caution ? 1 : 0;
      add('visibility', 'Visibility', (wx.visibilityKm >= 10 ? Math.round(wx.visibilityKm) : wx.visibilityKm.toFixed(1)) + ' km', vl,
        vl === 0 ? 'Visibility ' + wx.visibilityKm.toFixed(1) + ' km — within limits'
                 : 'Visibility ' + wx.visibilityKm.toFixed(1) + ' km — below the ' +
                   (vl === 2 ? SOP.visKm.nogo : SOP.visKm.caution) + ' km ' + (vl === 2 ? 'no-go' : 'caution') + ' limit');
    }
    // temperature
    if (wx.tempC != null) {
      var tl = (wx.tempC < SOP.tempC.low || wx.tempC > SOP.tempC.high) ? 1 : 0;
      add('temp', 'Temperature', wx.tempC.toFixed(1) + ' °C', tl,
        tl === 0 ? 'Temperature ' + wx.tempC.toFixed(1) + ' °C — battery limits OK'
                 : 'Temperature ' + wx.tempC.toFixed(1) + ' °C — outside the ' + SOP.tempC.low + ' to ' + SOP.tempC.high + ' °C battery range');
    }
    // conditions / thunderstorm
    if (wx.code != null) {
      var cl = wx.code >= 95 ? 2 : 0;
      add('conditions', 'Conditions', wx.codeText, cl,
        cl === 0 ? 'Conditions: ' + wx.codeText : 'Thunderstorm activity (' + wx.codeText + ') — no-go');
    }

    return { level: level, label: lvlText(level), items: items, reasons: reasons, evalText: lvlText(level) };
  }

  window.FWeather = {
    SOP: SOP,
    WX_CODES: WX_CODES,
    fetchWeather: fetchWeather,
    evaluate: evaluate
  };
})();
