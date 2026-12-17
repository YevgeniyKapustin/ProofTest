// Настоящий Hermes с плагином Ванессы в своём временном доме: чужие настройки, память и ключи он не видит.
import { randomBytes } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const need = (name, why) => { if (!process.env[name]) throw new Error(`задай ${name}: ${why}`); return process.env[name]; };

const config = ({ base, groups, agentGroups, model, ownerName, nickname }) => `model:
  provider: openrouter
  default: ${model}
agent:
  reasoning_effort: low
  # Тест не должен выполнять команды на машине, где идёт.
  disabled_toolsets: [terminal, file, code_execution, browser, computer_use, cronjob, kanban, project, coding, debugging, desktop_ui, connections, bot_room, image_gen, video_gen, video]
# Так настраивает установщик Hermes. Ванесса обязана сама сделать его тихим, с первого же запуска.
display:
  busy_input_mode: interrupt
  busy_ack_enabled: true
telegram:
  extra:
    base_url: ${base}/bot
    base_file_url: ${base}/file/bot
    group_allowed_chats: [${[...groups, ...agentGroups].map((id) => `"${id}"`).join(", ")}]
# Иначе в первые минуты Hermes сам доставляет эти плагины и каждый раз перезагружает все остальные.
_default_plugins_installed: [google, hermes-mobile-app-connector, qqbot, weixin]
plugins:
  enabled: [vanessa, warehouse, jammer]
  entries:
    vanessa:
      settings:
        owner_names: [${ownerName}]
        bot_names: [${nickname}]
        proxy_chat_ids: [${agentGroups.join(", ")}]
        timezone: Asia/Tbilisi
`;

export async function startHermes({ base, owners, ownerName, nickname, groups, agentGroups }) {
  const hermes = need("HERMES_PYTHON", "python из окружения Hermes");
  const plugin = need("VANESSA_PLUGIN", "каталог hermes_plugin");
  need("OPENROUTER_API_KEY", "ключ модели");
  const home = mkdtempSync(join(tmpdir(), "prooftest-vanessa-"));
  mkdirSync(join(home, "plugins"), { recursive: true });
  cpSync(plugin, join(home, "plugins", "vanessa"), { recursive: true, filter: (path) => !path.includes("__pycache__") });
  for (const name of ["warehouse", "jammer"]) cpSync(new URL(`./${name}`, import.meta.url), join(home, "plugins", name), { recursive: true });
  writeFileSync(join(home, "config.yaml"), config({ base, groups, agentGroups, nickname, model: process.env.VANESSA_MODEL ?? "deepseek/deepseek-v4.1-flash", ownerName }));
  // Токен свой у каждого прогона: два Hermes с одним токеном не уживаются, новый завершает прежний.
  writeFileSync(join(home, ".env"), `TELEGRAM_BOT_TOKEN=777000:${randomBytes(18).toString("hex").slice(0, 35)}\nTELEGRAM_ALLOWED_USERS=${owners.join(",")}\n`);

  const out = [];
  let child = null;
  const launch = () => {
    child = spawn(hermes, ["-m", "hermes_cli.main", "gateway", "run", "--replace"], { env: { ...process.env, HERMES_HOME: home, PYTHONUTF8: "1" }, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => out.push(String(chunk)));
  };
  const logFile = join(home, "logs", "agent.log");
  const log = () => (existsSync(logFile) ? readFileSync(logFile, "utf8") : "");

  const stop = () => {
    if (process.platform === "win32") spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)]);
    else try { process.kill(-child.pid, "SIGKILL"); } catch { /* уже остановлен */ }
  };
  const close = async () => {
    stop();
    if (process.env.PROOFTEST_KEEP) return console.error(`дом Hermes: ${home}`);
    await wait(1000);
    return rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  };
  const ready = async () => {
    const before = log().split(/telegram connected/iu).length;
    launch();
    const deadline = Date.now() + 180_000;
    while (log().split(/telegram connected/iu).length === before) {
      if (child.exitCode !== null || Date.now() > deadline) {
        const tail = `${out.join("").slice(-1500)}\n${log().slice(-1500)}`;
        await close();
        throw new Error(`Hermes не поднялся:\n${tail}`);
      }
      await wait(300);
    }
  };
  await ready();
  // Почему молчит: Hermes умер или просто не успел.
  const state = () => (child.exitCode === null && child.signalCode === null ? "Hermes работает" : `Hermes остановился, код ${child.exitCode ?? child.signalCode}`);
  return { home, log, close, state, restart: async () => { stop(); await wait(2000); await ready(); } };
}
