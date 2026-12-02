const { APP_INTERNAL_URL = 'http://127.0.0.1:3000', CRON_SECRET } = process.env;
if (!CRON_SECRET || CRON_SECRET.length < 24) throw new Error('A CRON_SECRET of at least 24 characters is required.');
const url = new URL('/api/cron', APP_INTERNAL_URL);
let active = true;
let delay;
function stop() { active = false; if (delay) clearTimeout(delay); }
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
while (active) {
  try {
    const result = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${CRON_SECRET}` }, signal: AbortSignal.timeout(55_000) });
    if (!result.ok) console.error(`Roboo scheduler: HTTP ${result.status}`);
    else await result.arrayBuffer();
  } catch (error) { console.error(`Roboo scheduler: ${error.name}`); }
  if (active) await new Promise(resolve => { delay = setTimeout(resolve, 60_000); });
}
