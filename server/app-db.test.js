const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-db-'));
process.env.APP_DB_PATH = path.join(dir, 'app.db');
process.env.STATION_GROUPS_PATH = path.join(dir, 'station-groups.json');
process.env.GNSS_GROUPS_PATH = path.join(dir, 'gnss-groups.json');
process.env.FDSNWS_TARGET = 'http://fdsn.example:8080';
process.env.INFLUX_URL = 'http://influx.example:8086';
process.env.INFLUX_PASSWORD = 'secret';

fs.writeFileSync(process.env.GNSS_GROUPS_PATH, JSON.stringify({ groups: [] }));

const appDb = require('./app-db');

test('empty database is seeded once and keeps an empty GNSS group file', () => {
  const settings = appDb.getSettings();
  assert.equal(settings.fdsn.target, 'http://fdsn.example:8080');
  assert.equal(settings.gnss.influxUrl, 'http://influx.example:8086');
  assert.equal(settings.gnss.password, 'secret');
  assert.equal(settings.ui.defaultRangeDays, 7);
  const fdsn = appDb.getFdsnGroups();
  assert.deepEqual(fdsn.groups.map((group) => group.id), ['kg1', 'infrasound']);
  assert.deepEqual(appDb.getGnssGroups(), { groups: [] });
  const pub = appDb.toPublicSettings(settings);
  assert.equal(pub.gnss.password, undefined);
  assert.equal(pub.gnss.passwordSet, true);
});

test('omitted password is kept and a new password replaces it', () => {
  const saved = appDb.applySettings({ gnss: { influxUrl: 'http://influx.example:8086' } });
  assert.equal(saved.gnss.password, 'secret');
  const changed = appDb.applySettings({ gnss: { password: 'next' } });
  assert.equal(changed.gnss.password, 'next');
  assert.equal(appDb.toPublicSettings(changed).gnss.passwordSet, true);
});

test('an invalid URL is rejected without dropping the saved value', () => {
  assert.throws(() => appDb.applySettings({ fdsn: { target: 'not a url' } }), /http/);
  assert.equal(appDb.getSettings().fdsn.target, 'http://fdsn.example:8080');
});

test('seismic groups round-trip through the database', () => {
  const stationGroups = require('./groups');
  const saved = stationGroups.writeGroupsSync({
    groups: [{ id: 'kg1', name: '테스트', members: [] }],
  });
  assert.equal(saved.groups[0].name, '테스트');
  assert.equal(stationGroups.readGroupsSync().groups[0].name, '테스트');
});
