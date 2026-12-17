// Продукт, который живёт отдельным процессом: поднять, дождаться готовности, читать журнал, перезапустить, погасить вместе с детьми.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const WINDOWS = process.platform === "win32";

/// Свой каталог на один прогон. PROOFTEST_KEEP=1 оставляет его, чтобы посмотреть, что внутри.
export function tempHome(name = "prooftest") {
  const path = mkdtempSync(join(tmpdir(), `${name}-`));
  const remove = () => {
    if (process.env.PROOFTEST_KEEP) return console.error(`оставлен каталог ${path}`);
    // Windows держит файлы ещё немного после смерти процесса. Неубранный каталог - не повод терять итоги прогона.
    try { return rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch (error) { return console.error(`каталог ${path} не удалён: ${error.message}`); }
  };
  return { path, remove };
}

/// ready - признак готовности: RegExp, который должен появиться в журнале после запуска, или async () => true.
/// logFile - где продукт ведёт журнал; без него журналом считается то, что он печатает.
export async function startProcess(command, args = [], { ready, env, cwd, logFile, name = basename(command), timeoutMs = 60_000 } = {}) {
  let child = null;
  let printed = "";
  const log = () => (!logFile ? printed : existsSync(logFile) ? readFileSync(logFile, "utf8") : "");
  const alive = () => child.exitCode === null && child.signalCode === null;
  const state = () => (alive() ? `${name} работает` : `${name} остановился, код ${child.exitCode ?? child.signalCode}`);
  const kill = () => {
    if (!child?.pid || !alive()) return;
    if (WINDOWS) spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)]);
    else try { process.kill(-child.pid, "SIGKILL"); } catch { /* уже остановлен */ }
  };
  const stop = async () => {
    kill();
    for (let i = 0; alive() && child.pid && i < 50; i += 1) await wait(100);
  };
  const start = async () => {
    const seen = log().length;
    child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], detached: !WINDOWS });
    let broken = null;
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { printed += chunk; });
    await new Promise((done) => { child.once("spawn", done).on("error", (error) => { broken = error.message; done(); }); });
    const deadline = Date.now() + timeoutMs;
    const isReady = () => (ready instanceof RegExp ? ready.test(log().slice(seen)) : !ready || Promise.resolve().then(ready).catch(() => false));
    while (broken || !(await isReady())) {
      if (broken || !alive() || Date.now() > deadline) {
        const why = broken ?? (alive() ? `за ${timeoutMs / 1000} с не стал готов` : state());
        await close();
        throw new Error(`${name} не поднялся: ${why}\n${[...new Set([printed, log().slice(seen)])].map((text) => text.slice(-1500)).join("\n")}`);
      }
      await wait(200);
    }
  };
  const close = async () => { process.off("exit", kill); await stop(); };
  // Прогон прервали - продукт не должен остаться работать.
  process.on("exit", kill);
  await start();
  return { log, state, alive, stop, close, restart: async () => { await stop(); await start(); } };
}
