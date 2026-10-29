const { createServer } = require('../server/http-server');

const srv = createServer();
srv.listen(0, '127.0.0.1', async () => {
  const port = srv.address().port;
  const base = `http://127.0.0.1:${port}`;
  try {
    const verRes = await fetch(`${base}/api/fdsnws/availability/1/version`);
    console.log('proxy version', verRes.status, await verRes.text());

    const qRes = await fetch(
      `${base}/api/fdsnws/availability/1/query?format=json&network=KG&station=AJD&channel=BGZ&start=2026-09-01T00:00:00&end=2026-09-03T00:00:00&merge=quality,samplerate,overlap`
    );
    const qt = await qRes.text();
    console.log('proxy query', qRes.status, qt.slice(0, 280));

    const eRes = await fetch(
      `${base}/api/fdsnws/availability/1/query?format=json&network=XX&station=NONE&start=2020-01-01&end=2020-01-02`
    );
    console.log('proxy empty', eRes.status, (await eRes.text()).length);

    const iRes = await fetch(`${base}/`);
    const html = await iRes.text();
    console.log(
      'index',
      iRes.status,
      'time.js=' + html.includes('js/core/time.js'),
      'config=' + html.includes('availabilityPath')
    );
  } catch (e) {
    console.error('FAIL', e);
    process.exitCode = 1;
  } finally {
    srv.close();
  }
});
