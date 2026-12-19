/* FlyPass — demo club profile: aircraft, pilots, sample flight log.
 * Everything in this file is fictional sample data for the Cosmo Hacks 2026 demo. */
(function () {
  'use strict';

  var SITES = {
    'west-field': { id: 'west-field', name: 'West Practice Field', lat: 30.283608, lon: -97.771935 },
    'south-field': { id: 'south-field', name: 'South Intramural Field', lat: 30.265387, lon: -97.765668 },
    'riverside': { id: 'riverside', name: 'Riverside Park', lat: 30.275670, lon: -97.774025 },
    'campus-quad': { id: 'campus-quad', name: 'Campus Quad', lat: 30.284691, lon: -97.761490 },
    'hospital-lot': { id: 'hospital-lot', name: 'St. Anne West Lot', lat: 30.302100, lon: -97.763057 },
    'airport-lot': { id: 'airport-lot', name: 'Airport Perimeter Lot', lat: 30.300747, lon: -97.712396 },
    'hillcrest-staging': { id: 'hillcrest-staging', name: 'Hillcrest Staging Area', lat: 30.246625, lon: -97.712396 }
  };

  var CLUB = {
    name: 'Northgate University Drone Club',
    advisor: 'Dr. Maya Lopez',
    insurance: {
      carrier: 'Campus Risk Mutual',
      policy: 'SU-2026-0412',
      validThrough: '2027-08-31'
    }
  };

  var AIRCRAFT = [
    { id: 'mavic3e', name: 'DJI Mavic 3 Enterprise', reg: 'FA3-DEMO-1042', regValidThrough: '2027-04-30', cls: 'Small UAS · 0.92 kg' },
    { id: 'evo2pro', name: 'Autel EVO II Pro', reg: 'FA3-DEMO-1188', regValidThrough: '2026-12-31', cls: 'Small UAS · 1.13 kg' },
    { id: 'skydio2', name: 'Skydio 2+', reg: 'FA3-DEMO-0907', regValidThrough: '2026-11-30', cls: 'Small UAS · 0.77 kg' }
  ];

  var PILOTS = [
    { id: 'avery', name: 'Avery Chen', role: 'Club President', cert: 'FAA Part 107 Remote Pilot', certExpires: '2027-08-14' },
    { id: 'priya', name: 'Priya Nair', role: 'Safety Officer', cert: 'FAA Part 107 Remote Pilot', certExpires: '2027-03-02' },
    { id: 'jordan', name: 'Jordan Patel', role: 'Member', cert: 'FAA Part 107 Remote Pilot', certExpires: '2027-06-30' },
    { id: 'sam', name: 'Sam Rivera', role: 'Member', cert: 'FAA Part 107 Remote Pilot', certExpires: '2026-11-01', note: 'Part 107 certificate expired.' },
    { id: 'miguel', name: 'Miguel Torres', role: 'Treasurer', cert: 'FAA Part 107 Remote Pilot', certExpires: '2027-10-20' }
  ];

  var PURPOSES = ['Training', 'Mapping', 'Inspection', 'Competition', 'Research', 'Other'];

  /* 16 sample flights across Q4 2026 so the logbook and report are alive on first open. */
  var SAMPLE_LOGS = [
    { id: 's-01', date: '2026-12-18T15:10', siteId: 'west-field', pilotId: 'avery', aircraftId: 'mavic3e', durationMin: 45, maxAltFt: 120, purpose: 'Training', verdict: 'GO', authRef: '', advisorRef: '', notes: 'First flight after finals — five new members shadowing.', weather: { tempC: 11.4, wind: 2.9, gusts: 7.4, precipProb: 0, visibilityKm: 24 }, batteryPct: 88, reasons: ['Airspace clear — no active zones within the flight radius'] },
    { id: 's-02', date: '2026-12-17T10:30', siteId: 'airport-lot', pilotId: 'priya', aircraftId: 'mavic3e', durationMin: 35, maxAltFt: 150, purpose: 'Inspection', verdict: 'CAUTION', authRef: 'LAANC 2026-12-17-4471 (demo)', advisorRef: '', notes: 'Drainage survey at the airfield edge under LAANC-style authorization.', weather: { tempC: 13.1, wind: 3.4, gusts: 8.0, precipProb: 10, visibilityKm: 19 }, batteryPct: 91, reasons: ['Flight radius overlaps KMBR Control Zone — authorization on file'] },
    { id: 's-03', date: '2026-12-15T16:05', siteId: 'south-field', pilotId: 'miguel', aircraftId: 'evo2pro', durationMin: 50, maxAltFt: 100, purpose: 'Training', verdict: 'GO', authRef: '', advisorRef: '', notes: 'Rotor-failure drills over the turf.', weather: { tempC: 10.2, wind: 4.1, gusts: 8.9, precipProb: 0, visibilityKm: 22 }, batteryPct: 84, reasons: ['Airspace clear — no active zones within the flight radius'] },
    { id: 's-04', date: '2026-12-12T14:20', siteId: 'campus-quad', pilotId: 'avery', aircraftId: 'mavic3e', durationMin: 25, maxAltFt: 180, purpose: 'Mapping', verdict: 'GO', authRef: '', advisorRef: 'Approval: Dr. Lopez, 12/11 email', notes: 'Campus map refresh for the admissions office.', weather: { tempC: 8.0, wind: 1.8, gusts: 5.2, precipProb: 0, visibilityKm: 26 }, batteryPct: 79, reasons: ['Airspace clear — no active zones within the flight radius'] },
    { id: 's-05', date: '2026-12-10T09:40', siteId: 'west-field', pilotId: 'priya', aircraftId: 'evo2pro', durationMin: 60, maxAltFt: 200, purpose: 'Training', verdict: 'GO', authRef: '', advisorRef: '', notes: 'Manual flight test for three members.', weather: { tempC: 6.5, wind: 3.0, gusts: 6.8, precipProb: 5, visibilityKm: 25 }, batteryPct: 92, reasons: ['Airspace clear — no active zones within the flight radius'] },
    { id: 's-06', date: '2026-12-08T13:15', siteId: 'riverside', pilotId: 'jordan', aircraftId: 'mavic3e', durationMin: 30, maxAltFt: 90, purpose: 'Competition', verdict: 'GO', authRef: '', advisorRef: '', notes: 'Rotor skills practice with the safety officer present.', weather: { tempC: 12.0, wind: 2.2, gusts: 6.1, precipProb: 0, visibilityKm: 28 }, batteryPct: 86, reasons: ['Airspace clear — no active zones within the flight radius'] },
    { id: 's-07', date: '2026-12-05T11:00', siteId: 'south-field', pilotId: 'avery', aircraftId: 'skydio2', durationMin: 40, maxAltFt: 110, purpose: 'Research', verdict: 'GO', authRef: '', advisorRef: '', notes: 'Obstacle-avoidance test in an open field.', weather: { tempC: 7.2, wind: 4.6, gusts: 9.8, precipProb: 0, visibilityKm: 23 }, batteryPct: 74, reasons: ['Airspace clear — no active zones within the flight radius'] },
    { id: 's-08', date: '2026-11-26T15:30', siteId: 'west-field', pilotId: 'miguel', aircraftId: 'mavic3e', durationMin: 55, maxAltFt: 130, purpose: 'Training', verdict: 'GO', authRef: '', advisorRef: '', notes: 'Circuits and figure-eights.', weather: { tempC: 9.0, wind: 5.1, gusts: 9.4, precipProb: 0, visibilityKm: 21 }, batteryPct: 81, reasons: ['Airspace clear — no active zones within the flight radius'] },
    { id: 's-09', date: '2026-11-21T10:10', siteId: 'airport-lot', pilotId: 'priya', aircraftId: 'evo2pro', durationMin: 45, maxAltFt: 160, purpose: 'Inspection', verdict: 'CAUTION', authRef: 'LAANC 2026-11-21-8820 (demo)', advisorRef: '', notes: 'Roof inspection of the airfield hangar.', weather: { tempC: 5.4, wind: 2.5, gusts: 7.0, precipProb: 10, visibilityKm: 20 }, batteryPct: 83, reasons: ['Flight radius overlaps KMBR Control Zone — authorization on file'] },
    { id: 's-10', date: '2026-11-14T13:00', siteId: 'campus-quad', pilotId: 'avery', aircraftId: 'mavic3e', durationMin: 20, maxAltFt: 150, purpose: 'Mapping', verdict: 'GO', authRef: '', advisorRef: 'Approval: Dr. Lopez, 11/13 email', notes: 'Homecoming banner survey.', weather: { tempC: 12.8, wind: 1.5, gusts: 4.8, precipProb: 0, visibilityKm: 30 }, batteryPct: 95, reasons: ['Airspace clear — no active zones within the flight radius'] },
    { id: 's-11', date: '2026-11-07T09:20', siteId: 'west-field', pilotId: 'miguel', aircraftId: 'mavic3e', durationMin: 70, maxAltFt: 220, purpose: 'Training', verdict: 'GO', authRef: '', advisorRef: '', notes: 'Morning session — low wind.', weather: { tempC: 4.2, wind: 1.9, gusts: 5.0, precipProb: 0, visibilityKm: 27 }, batteryPct: 90, reasons: ['Airspace clear — no active zones within the flight radius'] },
    { id: 's-12', date: '2026-10-30T16:00', siteId: 'south-field', pilotId: 'priya', aircraftId: 'evo2pro', durationMin: 40, maxAltFt: 120, purpose: 'Competition', verdict: 'GO', authRef: '', advisorRef: '', notes: 'Tryouts for the spring intercollegiate team.', weather: { tempC: 15.0, wind: 3.6, gusts: 8.2, precipProb: 0, visibilityKm: 24 }, batteryPct: 77, reasons: ['Airspace clear — no active zones within the flight radius'] },
    { id: 's-13', date: '2026-10-24T10:45', siteId: 'riverside', pilotId: 'avery', aircraftId: 'mavic3e', durationMin: 35, maxAltFt: 100, purpose: 'Training', verdict: 'GO', authRef: '', advisorRef: '', notes: 'Riverfront photography demo.', weather: { tempC: 17.2, wind: 2.1, gusts: 5.9, precipProb: 0, visibilityKm: 29 }, batteryPct: 89, reasons: ['Airspace clear — no active zones within the flight radius'] },
    { id: 's-14', date: '2026-10-17T14:10', siteId: 'west-field', pilotId: 'sam', aircraftId: 'mavic3e', durationMin: 60, maxAltFt: 180, purpose: 'Training', verdict: 'GO', authRef: '', advisorRef: '', notes: 'New-member orientation flights.', weather: { tempC: 14.4, wind: 3.8, gusts: 8.5, precipProb: 0, visibilityKm: 26 }, batteryPct: 85, reasons: ['Airspace clear — no active zones within the flight radius'] },
    { id: 's-15', date: '2026-10-09T11:30', siteId: 'campus-quad', pilotId: 'priya', aircraftId: 'skydio2', durationMin: 30, maxAltFt: 140, purpose: 'Research', verdict: 'GO', authRef: '', advisorRef: 'Approval: Dr. Lopez, 10/08 email', notes: 'Autonomous path test between campus buildings.', weather: { tempC: 16.1, wind: 2.0, gusts: 5.5, precipProb: 0, visibilityKm: 28 }, batteryPct: 80, reasons: ['Airspace clear — no active zones within the flight radius'] },
    { id: 's-16', date: '2026-10-02T15:40', siteId: 'south-field', pilotId: 'miguel', aircraftId: 'evo2pro', durationMin: 45, maxAltFt: 110, purpose: 'Training', verdict: 'GO', authRef: '', advisorRef: '', notes: 'Fall kick-off session.', weather: { tempC: 19.0, wind: 2.7, gusts: 6.3, precipProb: 0, visibilityKm: 31 }, batteryPct: 87, reasons: ['Airspace clear — no active zones within the flight radius'] }
  ];

  var US_STATES = [
    ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'],
    ['CO', 'Colorado'], ['CT', 'Connecticut'], ['DE', 'Delaware'], ['DC', 'District of Columbia'], ['FL', 'Florida'],
    ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'], ['IN', 'Indiana'],
    ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'],
    ['MD', 'Maryland'], ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'],
    ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'], ['NV', 'Nevada'], ['NH', 'New Hampshire'],
    ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'], ['NC', 'North Carolina'], ['ND', 'North Dakota'],
    ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'],
    ['SC', 'South Carolina'], ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'],
    ['VT', 'Vermont'], ['VA', 'Virginia'], ['WA', 'Washington'], ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming']
  ];

  window.FDemo = {
    SITES: SITES,
    CLUB: CLUB,
    AIRCRAFT: AIRCRAFT,
    PILOTS: PILOTS,
    PURPOSES: PURPOSES,
    SAMPLE_LOGS: SAMPLE_LOGS,
    US_STATES: US_STATES
  };
})();
