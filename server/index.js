import os from 'node:os';
import { createApp } from './app.js';
import { loadDotEnv } from './store.js';
import { getTimerSnapshot } from './voting-engine.js';

loadDotEnv();

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const { app, adapter, broadcastRefresh, sseClients } = createApp({ mode: 'server', port: PORT });

function getLanAddresses() {
  const ifaces = os.networkInterfaces();
  const out = [];
  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name] || []) {
      if (info.family === 'IPv4' && !info.internal) out.push(info.address);
    }
  }
  return out;
}

if (adapter) {
  let lastStatus = null;
  const watcher = setInterval(async () => {
    try {
      const meta = await adapter.getMeta();
      const expired = await adapter.syncExpiredTimer(meta);
      const status = getTimerSnapshot(meta.timer).status;
      if (expired) {
        lastStatus = 'ended';
        await broadcastRefresh('timer_ended');
      } else if (lastStatus !== null && status !== lastStatus) {
        lastStatus = status;
        await broadcastRefresh('timer_change');
      } else {
        lastStatus = status;
      }
    } catch {
      // ignore transient ticks
    }
  }, 600);
  if (watcher.unref) watcher.unref();

  const heartbeat = setInterval(() => {
    for (const res of sseClients) {
      try {
        res.write(`: ping ${Date.now()}\n\n`);
      } catch {
        sseClients.delete(res);
      }
    }
  }, 20_000);
  if (heartbeat.unref) heartbeat.unref();
}

app.listen(PORT, HOST, () => {
  const lanIps = getLanAddresses();
  console.log('\n=======================================================');
  console.log('  Ghori Fashion Designer — Live Voting Server');
  console.log(`  Storage:      ${adapter ? adapter.kind.toUpperCase() : 'UNCONFIGURED'}`);
  console.log('=======================================================');
  console.log(`  Local:        http://localhost:${PORT}`);
  for (const ip of lanIps) {
    console.log(`  Wi-Fi / LAN:  http://${ip}:${PORT}   (QR Code target)`);
  }
  console.log(`  Admin Panel:  http://localhost:${PORT}/admin`);
  console.log(`  Trust Proxy:  ${app.get('trust proxy')}`);
  console.log('=======================================================\n');
});
