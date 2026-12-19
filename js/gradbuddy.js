/* FlyPass — GradBuddy Plan API client (browser-side, CORS enabled by GradBuddy).
 * Docs: https://uat.gradbuddy.io/developers  ·  Base: https://plan.gradbuddy.io/v1 */
(function () {
  'use strict';

  var BASE = 'https://plan.gradbuddy.io/v1';
  var cacheColleges = {};
  var cacheMajors = {};

  function getJson(url, opts) {
    return fetch(url, opts).then(function (res) {
      return res.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) { /* non-JSON */ }
        if (!res.ok) {
          var msg = data && (data.error || data.message) ? (data.error || data.message) : ('GradBuddy responded ' + res.status);
          throw new Error(msg);
        }
        return data;
      });
    });
  }

  function colleges(stateCode) {
    if (cacheColleges[stateCode]) return Promise.resolve(cacheColleges[stateCode]);
    return getJson(BASE + '/colleges?state=' + encodeURIComponent(stateCode)).then(function (list) {
      var out = (list || []).filter(function (c) {
        return !c.degrees || c.degrees.indexOf('bachelors') >= 0;
      }).sort(function (a, b) { return a.name.localeCompare(b.name); });
      cacheColleges[stateCode] = out;
      return out;
    });
  }

  function majors(collegeId) {
    if (cacheMajors[collegeId]) return Promise.resolve(cacheMajors[collegeId]);
    return getJson(BASE + '/colleges/' + encodeURIComponent(collegeId) + '/majors?degree_type=bachelors').then(function (d) {
      var list = (d && d.majors) || [];
      cacheMajors[collegeId] = list;
      return list;
    });
  }

  function plan(payload) {
    return getJson(BASE + '/plan', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
  }

  window.FGrad = { BASE: BASE, colleges: colleges, majors: majors, plan: plan };
})();
