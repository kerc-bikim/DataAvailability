const { createServer } = require('../server/http-server');
const stationGroups = require('../server/station-groups');

const srv = createServer();
srv.listen(0, '127.0.0.1', async () => {
  const port = srv.address().port;
  const base = `http://127.0.0.1:${port}`;
  const backup = stationGroups.readGroupsSync();
  try {
    const getRes = await fetch(`${base}/api/station-groups`);
    const getBody = await getRes.json();
    console.log('GET', getRes.status, 'groups=', getBody.groups.length);

    const putDoc = {
      groups: [
        {
          id: 'custom_a',
          name: '테스트그룹A',
          members: [{ network: 'KG', station: 'AJD', location: '--', channel: 'BGZ' }],
        },
        { id: 'custom_b', name: '테스트그룹B', members: [] },
      ],
    };
    const putRes = await fetch(`${base}/api/station-groups`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(putDoc),
    });
    const putBody = await putRes.json();
    console.log(
      'PUT',
      putRes.status,
      putBody.groups.map((g) => g.id + ':' + g.name).join(', '),
      'members0=',
      putBody.groups[0].members.length
    );

    const get2 = await fetch(`${base}/api/station-groups`);
    const body2 = await get2.json();
    console.log('GET2', get2.status, body2.groups.map((g) => g.id).join(','));

    // restore previous file contents
    stationGroups.writeGroupsSync(backup);
    console.log('restored previous groups');
  } catch (e) {
    console.error('FAIL', e);
    try {
      stationGroups.writeGroupsSync(backup);
    } catch (_) {
      /* ignore */
    }
    process.exitCode = 1;
  } finally {
    srv.close();
  }
});
