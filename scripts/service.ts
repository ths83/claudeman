import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.ts';

export const LABEL = 'local.claudeman';

export type ServicePaths = {
  repoDir: string;
  mainPath: string;
  logDir: string;
  plistPath: string;
};

/** The absolute paths of the service for the repository in `repoDir`. */
export function servicePaths(repoDir: string, home = os.homedir()): ServicePaths {
  const repo = path.resolve(repoDir);
  return {
    repoDir: repo,
    mainPath: path.join(repo, 'src', 'main.ts'),
    logDir: path.join(path.resolve(home), 'Library', 'Logs', 'claudeman'),
    plistPath: path.join(path.resolve(home), 'Library', 'LaunchAgents', `${LABEL}.plist`),
  };
}

function xml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** The launchd plist text. Each path must be absolute: launchd does not use the shell PATH or cwd. */
export function buildPlist(paths: ServicePaths, nodePath = process.execPath, env: NodeJS.ProcessEnv = process.env): string {
  for (const [name, value] of Object.entries({ ...paths, nodePath })) {
    if (!path.isAbsolute(value)) throw new Error(`${name} must be an absolute path, not ${value}`);
  }
  const s = (value: string) => `<string>${xml(value)}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  ${s(LABEL)}
  <key>ProgramArguments</key>
  <array>
    ${s(nodePath)}
    ${s(paths.mainPath)}
  </array>
  <key>WorkingDirectory</key>
  ${s(paths.repoDir)}
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ProcessType</key>
  ${s('Interactive')}
  <key>StandardOutPath</key>
  ${s(path.join(paths.logDir, 'out.log'))}
  <key>StandardErrorPath</key>
  ${s(path.join(paths.logDir, 'err.log'))}
  <key>EnvironmentVariables</key>
  <dict>
    <key>NODE_ENV</key>
    ${s('production')}${KEPT_ENV.filter((k) => env[k]).map((k) => `\n    <key>${k}</key>\n    ${s(env[k]!)}`).join('')}
  </dict>
</dict>
</plist>
`;
}

/** launchd does not give the shell environment to the service. */
const KEPT_ENV = ['PORT', 'CLAUDE_CONFIG_DIR'];

export type LaunchctlDeps = {
  domain: string;
  /** Runs `launchctl <args>` and gives its output; throws when it exits non-zero. */
  launchctl: (args: string[]) => string | void;
  sleep: (ms: number) => void;
};

const UNLOAD_POLL_MS = 200;
const UNLOAD_TIMEOUT_MS = 10_000;
const BOOTSTRAP_TRIES = 5;
const BOOTSTRAP_RETRY_MS = 500;
const START_TIMEOUT_MS = 15_000;
const START_POLL_MS = 500;

function realDeps(): LaunchctlDeps {
  return {
    domain: `gui/${process.getuid!()}`,
    launchctl: (args) => execFileSync('launchctl', args, { stdio: 'pipe', encoding: 'utf8' }),
    sleep: (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
  };
}

function isLoaded(deps: LaunchctlDeps): boolean {
  try {
    deps.launchctl(['print', `${deps.domain}/${LABEL}`]);
    return true;
  } catch {
    return false;
  }
}

/** Returns false when launchd still has the label after the wait. */
function bootout(deps: LaunchctlDeps): boolean {
  try {
    deps.launchctl(['bootout', `${deps.domain}/${LABEL}`]);
  } catch {
    // launchctl exits non-zero when the service is not loaded. That is the normal first install.
  }
  // bootout returns before launchd has removed the label; a bootstrap in that window fails with
  // "Bootstrap failed: 5: Input/output error" and leaves the service unloaded.
  for (let waited = 0; isLoaded(deps); waited += UNLOAD_POLL_MS) {
    if (waited >= UNLOAD_TIMEOUT_MS) return false;
    deps.sleep(UNLOAD_POLL_MS);
  }
  return true;
}

function stillLoaded(deps: LaunchctlDeps, next: string): Error {
  return new Error(
    `${LABEL} is still loaded ${UNLOAD_TIMEOUT_MS / 1000} seconds after the unload. It can still run.\n` +
      `Run \`launchctl bootout ${deps.domain}/${LABEL}\`, then ${next}.`,
  );
}

/** Unloads the service if it runs, waits until launchd has removed it, then loads the plist. */
export function reloadService(paths: ServicePaths, deps: LaunchctlDeps = realDeps()): void {
  // bootstrap fails when the label is already loaded, so a second install unloads it first.
  // A bootstrap over a loaded label fails, and its error would say that the service is not loaded.
  if (!bootout(deps)) throw stillLoaded(deps, 'run `npm run service:install` again');
  let lastError: unknown;
  for (let attempt = 1; attempt <= BOOTSTRAP_TRIES; attempt++) {
    try {
      deps.launchctl(['bootstrap', deps.domain, paths.plistPath]);
      return;
    } catch (error) {
      lastError = error;
      if (attempt < BOOTSTRAP_TRIES) deps.sleep(BOOTSTRAP_RETRY_MS);
    }
  }
  const reason = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(
    `launchctl bootstrap of ${LABEL} failed ${BOOTSTRAP_TRIES} times (${reason}).\n` +
      `The service is not loaded. Plist: ${paths.plistPath}\nLogs: ${paths.logDir}\n` +
      `Run \`npm run service:install\` again, or \`launchctl bootstrap ${deps.domain} ${paths.plistPath}\`.`,
  );
}

/** The process id that the server at `url` gives, or undefined without a good answer. */
export async function askServicePid(url: string): Promise<number | undefined> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1000) });
    return res.ok ? ((await res.json()) as { pid: number }).pid : undefined;
  } catch {
    return undefined;
  }
}

function launchdPid(deps: LaunchctlDeps): number | undefined {
  try {
    const output = deps.launchctl(['print', `${deps.domain}/${LABEL}`]);
    const match = /^\s*pid = (\d+)$/m.exec(output ?? '');
    return match ? Number(match[1]) : undefined;
  } catch {
    return undefined;
  }
}

const isPortFree = (port: number) => new Promise<boolean>((resolve) => {
  const probe = net.createServer().once('error', () => resolve(false));
  probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)));
});

export type InstallDeps = LaunchctlDeps & {
  url: string;
  isFree: () => Promise<boolean>;
  askPid: () => Promise<number | undefined>;
  now: () => number;
};

function realInstallDeps(): InstallDeps {
  const { port } = loadConfig(process.env, os.homedir());
  const url = `http://127.0.0.1:${port}`;
  return {
    ...realDeps(),
    url,
    isFree: () => isPortFree(port),
    askPid: () => askServicePid(`${url}/api/health`),
    now: Date.now,
  };
}

/** launchd accepts a plist also when the server cannot start, so only an answer shows success. */
async function waitForService(paths: ServicePaths, deps: InstallDeps): Promise<void> {
  const end = deps.now() + START_TIMEOUT_MS;
  while (deps.now() < end) {
    const pid = launchdPid(deps);
    if (pid !== undefined && (await deps.askPid()) === pid) return;
    deps.sleep(START_POLL_MS);
  }
  throw new Error(
    `${LABEL} is loaded, but there is no answer from it at ${deps.url} after ${START_TIMEOUT_MS / 1000} seconds.\n` +
      `Read ${path.join(paths.logDir, 'err.log')} and ${path.join(paths.logDir, 'out.log')}.`,
  );
}

export async function install(paths: ServicePaths, deps = realInstallDeps()): Promise<void> {
  const running = launchdPid(deps);
  if (!(await deps.isFree()) && (running === undefined || (await deps.askPid()) !== running)) {
    throw new Error(`Another program uses ${deps.url}. Set a different "port" in ~/.config/claudeman/config.json.`);
  }
  fs.mkdirSync(paths.logDir, { recursive: true });
  fs.mkdirSync(path.dirname(paths.plistPath), { recursive: true });
  fs.writeFileSync(paths.plistPath, buildPlist(paths));
  reloadService(paths, deps);
  await waitForService(paths, deps);
  console.log(`Installed ${LABEL}. Open ${deps.url}. Logs: ${paths.logDir}`);
}

export function uninstall(paths: ServicePaths, deps: LaunchctlDeps = realDeps()): void {
  if (!bootout(deps)) throw stillLoaded(deps, 'run `npm run service:uninstall` again');
  fs.rmSync(paths.plistPath, { force: true });
  console.log(`Removed ${LABEL}.`);
}

async function cli(argv: string[]): Promise<void> {
  const paths = servicePaths(path.resolve(import.meta.dirname, '..'));
  const command = argv[0];
  if (process.platform !== 'darwin') {
    console.error('The login service is for macOS only. Use `npm start` on this system.');
    process.exitCode = 1;
    return;
  }
  try {
    if (command === 'install') await install(paths);
    else if (command === 'uninstall') uninstall(paths);
    else {
      console.error('Usage: node scripts/service.ts install|uninstall');
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await cli(process.argv.slice(2));
}
