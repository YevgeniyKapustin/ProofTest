// Настоящий Hermes с плагином Ванессы в своём временном доме: чужие настройки, память и ключи он не видит.
import { randomBytes } from "node:crypto";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startProcess, tempHome } from "prooftest";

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
  const python = need("HERMES_PYTHON", "python из окружения Hermes");
  const plugin = need("VANESSA_PLUGIN", "каталог hermes_plugin");
  need("OPENROUTER_API_KEY", "ключ модели");
  const { path: home, remove } = tempHome("prooftest-vanessa");
  mkdirSync(join(home, "plugins"), { recursive: true });
  cpSync(plugin, join(home, "plugins", "vanessa"), { recursive: true, filter: (path) => !path.includes("__pycache__") });
  for (const name of ["warehouse", "jammer"]) cpSync(new URL(`./${name}`, import.meta.url), join(home, "plugins", name), { recursive: true });
  writeFileSync(join(home, "config.yaml"), config({ base, groups, agentGroups, nickname, model: process.env.VANESSA_MODEL ?? "deepseek/deepseek-v4.1-flash", ownerName }));
  // Токен свой у каждого прогона: два Hermes с одним токеном не уживаются, новый завершает прежний.
  writeFileSync(join(home, ".env"), `TELEGRAM_BOT_TOKEN=777000:${randomBytes(18).toString("hex").slice(0, 35)}\nTELEGRAM_ALLOWED_USERS=${owners.join(",")}\n`);
  const started = startProcess(python, ["-m", "hermes_cli.main", "gateway", "run", "--replace"], {
    name: "Hermes", env: { HERMES_HOME: home, PYTHONUTF8: "1", HERMES_DUMP_REQUESTS: "1" }, logFile: join(home, "logs", "agent.log"), ready: /telegram connected/iu, timeoutMs: 180_000,
  });
  const hermes = await started.catch((error) => { remove(); throw error; });
  return { ...hermes, home, close: async () => { await hermes.close(); remove(); } };
}
