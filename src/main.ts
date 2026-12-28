import os from 'node:os';
import { loadConfig } from './config.ts';
import { createRedactor } from './redact.ts';
import { createScanner } from './scan.ts';
import { createServer } from './server.ts';
import { startLive } from './watch.ts';

const config = loadConfig(process.env, os.homedir());
const { port } = config;

const live = startLive(config, createScanner(config), (change) => app.broadcast(change));
const app = createServer(live.current, createRedactor(config.home));
app.server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE'
    ? `Another program uses port ${port}. Set a different "port" in ~/.config/claudeman/config.json.`
    : `The server cannot start: ${error.code ?? 'unknown'}`);
  process.exit(1);
});
app.server.listen(port, '127.0.0.1', () => console.log(`claudeman: http://127.0.0.1:${port}`));
