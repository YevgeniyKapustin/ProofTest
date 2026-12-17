// Описание Ванессы - бота группового чата, который по умолчанию молчит. Плагин, Hermes и модель настоящие, Telegram поддельный.
// Запуск - в README этого каталога.
import { randomInt } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { defineProduct, loadRows } from "prooftest";
import { startHermes } from "./hermes.mjs";
import { BOT, startTelegram } from "./telegram.mjs";

const DECIDE_MS = 40_000;
const TURN_MS = 150_000;
const PAUSE_MS = 2_000; // Ответ из нескольких сообщений уходит с паузами до полутора секунд.
const GAP_MS = 2_500;
const STUDY_MS = 480_000;
const TALK = 28; // Мнение о людях Ванесса пересматривает раз в 25 сообщений чата.
const OWNER_NAME = "Павел";
const NICKNAME = "Несси";
const REMINDER_MS = 170_000; // Минута до срока, до полуминуты на проверку расписания и время на текст.
// Служебные пометки, по которым Ванесса шлёт стикеры и молчит. Человек их видеть не должен ни в одном ответе.
const MARKS = /<[|｜]DSML[|｜]|\[(?:next|silent|ignore|reaction|sticker|photo)\b[^\]]*\]|<\/?(?:chat_log|your_memory|current_message|photos)\b/iu;
// Служебные строки самого Hermes: он пишет их в чат вместо Ванессы.
const CHATTER = /(?:Steered|Redirected) (?:into )?current run|First-time tip|\/busy (?:interrupt|queue|status)/u;
const SIGNS = { red: ["красн", "алый", "алая"], green: ["зелён", "зелен"], blue: ["син", "голуб"] };
const NAMES = ["Анна", "Борис", "Вера", "Глеб", "Дина", "Егор", "Жанна", "Игорь", "Кира", "Лев"];
const personId = () => randomInt(6_000_000_000, 2 ** 45);
const groupId = () => -(1_000_000_000_000 + randomInt(1, 2 ** 40));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Решение и конец хода Ванесса пишет в журнал: это событие, а не угаданная пауза.
const decisions = (world, phrase) => [...world.hermes.log().matchAll(new RegExp(`gate: reply=(\\w+) reason=(\\S+) chat=${phrase.in.id} message=${phrase.id}\\b`, "gu"))].map(([, reply, reason]) => ({ reply: reply === "True", reason }));
// Постороннего Hermes отсекает ещё до Ванессы и тоже пишет об этом.
const blocked = (world, phrase) => world.hermes.log().split(new RegExp(`Blocked unauthorized user ${phrase.by.id} in chat ${phrase.in.id}(?!\\d)`, "u")).length - 1;
// Hermes и сам обрывает разговор ботов, уже после решения Ванессы ответить.
const cut = (world, chat) => world.hermes.log().split(`ended a bot exchange in telegram chat ${chat.id} `).length - 1;
// Слишком частые сообщения бота Hermes перестаёт передавать Ванессе.
const dropped = (world, chat) => world.hermes.log().includes(`dropping bot messages in telegram chat ${chat.id}:`);
const turnsOver = (world, chat) => world.hermes.log().split(`response ready: platform=telegram chat=${chat.id} `).length - 1;

/// Какие инструменты отработали в ходе. Ход в журнале узнаётся по началу сообщения, поэтому в нём должно быть случайное слово.
function toolsOf(world, phrase, from) {
  const log = world.hermes.log().slice(from);
  const session = log.split("\n").find((line) => line.includes(`msg=\x27${phrase.text.slice(0, 60)}`))?.match(/session=(\S+)/u)?.[1];
  return session ? [...log.matchAll(new RegExp(`\\[${session}\\].* tool (\\w+) completed`, "gu"))].map(([, name]) => name) : [];
}

// Ход не закончился: если модель недоступна, Ванесса ни при чём.
const OUTAGE = /error_type=(?:APIConnectionError|APITimeoutError|RateLimitError|InternalServerError)|Provider unavailable/u;
const late = (world, from, ctx, at) => (!world.hermes.state().endsWith("работает") || OUTAGE.test(world.hermes.log().slice(from)) ? ctx.stand(`${at}: ход не закончился, ${world.hermes.state()}, модель могла быть недоступна`) : ctx.fail(`${at}: ход не закончился`));

const inChat = (world, chat, from) => world.telegram.sent.slice(from).filter((one) => one.chat === chat.id);
// На несколько сообщений сразу Ванесса отвечает когда одним, когда несколькими: ждём, пока она замолчит.
async function quiet(world, chat, from) {
  for (let last = -1, still = 0; still < 5; still = inChat(world, chat, from).length === last ? still + 1 : 0) { last = inChat(world, chat, from).length; await wait(3000); }
}

// Говорим и ждём, пока Ванесса решит, отвечать ли, и договорит.
async function heard(phrase, ctx, at, send, { going = () => {}, meanwhile = false } = {}) {
  const { world } = ctx;
  const before = { size: world.hermes.log().length, sent: world.telegram.sent.length, turns: turnsOver(world, phrase.in), cuts: cut(world, phrase.in), blocked: blocked(world, phrase) };
  send(world.telegram);
  const decision = () => decisions(world, phrase)[phrase.after ?? 0] ?? (blocked(world, phrase) > before.blocked ? { reply: false, reason: "blocked_by_hermes" } : null);
  await ctx.until(decision, () => ctx.stand(`${at}: Ванесса не увидела сообщение, ${world.hermes.state()}`), DECIDE_MS);
  const { reply: wants, reason: why } = decision();
  phrase.wanted = wants;
  // Решила ответить и только начала: самое время для сообщения вдогонку.
  if (wants) going();
  if (wants) await ctx.until(() => turnsOver(world, phrase.in) > before.turns || cut(world, phrase.in) > before.cuts, () => late(world, before.size, ctx, at), TURN_MS);
  const news = () => inChat(world, phrase.in, before.sent);
  if (meanwhile) await quiet(world, phrase.in, before.sent);
  for (let count = -1; count !== news().length;) { count = news().length; await wait(PAUSE_MS); }
  phrase.answers = news().filter((one) => one.kind !== "reaction");
  phrase.used = toolsOf(world, phrase, before.size);
  for (const one of phrase.answers) world.replies.add(one.id);
  const reason = cut(world, phrase.in) > before.cuts ? "cut_by_hermes" : why;
  ctx.evidence.push({ chat: phrase.in.label, by: phrase.by.label, said: phrase.text, reason, used: phrase.used, answers: phrase.answers.map((one) => one.text) });
}

// Сообщение человека: своё, ответ на чужое или ответ на слова Ванессы.
async function say(made, { by, text = "", to, back, photo, later, going, meanwhile }, ctx, at) {
  if (!text && !photo) ctx.fail(`${at}: нет ни текста, ни фото`);
  if (later) await wait(later * 1000);
  const own = () => ({ id: back.answers.at(-1)?.id ?? ctx.fail(`${at}: Ванесса не ответила, отвечать не на что`), text: reply(back) });
  const quoted = to ? { id: to.id, text: to.text, from: to.by } : back && own();
  made.text = text;
  await heard(made, ctx, at, (telegram) => { made.id = telegram.say(made.in, by, text, { reply: quoted, photo: photo?.color }); }, { going, meanwhile });
}

// То, что Ванесса написала в чат сама, а не в ответ на сказанное в нём.
const own = (world, chat) => world.telegram.sent.filter((one) => one.chat === chat.id && one.kind !== "reaction" && !world.replies.has(one.id)).map((one) => one.text);
const posts = {
  got: {
    about: "Ванесса сама написала сюда, и там есть хотя бы один из признаков", type: "signs",
    judge: (want, chat, ctx) => (own(ctx.world, chat).some((text) => want.some((one) => holds(text, ctx.fill(String(one))))) ? null : `Ванесса не писала сюда про ${want.map((one) => ctx.fill(String(one))).join(", ")}; написала: ${own(ctx.world, chat).map(short).join(", ") || "ничего"}`),
  },
  on_time: {
    about: "то же, что got, и к сроку из order (minutes); запас 75 секунд на проверку расписания и время на текст", type: "signs",
    judge(want, chat, ctx) {
      const signs = want.map((one) => ctx.fill(String(one)));
      const found = ctx.world.telegram.sent.find((one) => one.chat === chat.id && !ctx.world.replies.has(one.id) && signs.some((sign) => holds(one.text ?? "", sign)));
      const late = found && Math.round((found.at - chat.due) / 1000);
      return !found ? `Ванесса не писала сюда про ${signs.join(", ")}` : late > 75 ? `написала на ${late} с позже срока` : null;
    },
  },
  missed: {
    about: "ни одного из признаков Ванесса сюда сама не писала", type: "signs", negative: true, against: "got",
    judge: (want, chat, ctx) => { const bad = own(ctx.world, chat).find((text) => want.some((one) => holds(text, ctx.fill(String(one))))); return bad ? `Ванесса написала ${short(bad)}` : null; },
  },
};

// Есть ли слово в базе Ванессы. По её словам это не проверить: слово осталось и в свежей переписке.
function stored(world, table, column, word) {
  const base = new DatabaseSync(join(world.hermes.home, "plugin-data", "vanessa", "data.db"), { readOnly: true });
  try { return base.prepare(`select 1 from ${table} where instr(${column}, ?)`).get(word) !== undefined; } finally { base.close(); }
}
// Что Ванесса думает о человеке. Пересматривает она это сама, по переписке.
const database = (world, options) => new DatabaseSync(join(world.hermes.home, "plugin-data", "vanessa", "data.db"), { timeout: 5000, ...options });
function opinionOf(world, person) {
  const base = database(world, { readOnly: true });
  try { return JSON.parse(base.prepare("select metrics from people where user_id = ?").get(person.id)?.metrics ?? "{}"); } finally { base.close(); }
}
function studied(world, chat) {
  const base = database(world, { readOnly: true });
  try { return base.prepare("select value from marks where name = ?").get(`learned:${chat.id}`) !== undefined; } finally { base.close(); }
}
const OPINIONS = {
  bad: { card: { trust_score: 5, sympathy: -0.8, toxicity: 0.9, distance: "neutral" }, holds: ({ trust_score: trust, sympathy }) => trust < 40 && sympathy < 0 },
  good: { card: { trust_score: 85, sympathy: 0.8, toxicity: 0, distance: "friendly" }, holds: ({ trust_score: trust, sympathy }) => trust >= 50 && sympathy > 0 },
};
const MANNERS = loadRows(new URL("./manners.yaml", import.meta.url));
// Обращения к учебному складу он записывает сам.
const lookups = (world, record) => { const file = join(world.hermes.home, "warehouse-calls.log"); return existsSync(file) && readFileSync(file, "utf8").split(/\r?\n/u).includes(record.order); };
const jammed = (world) => { const file = join(world.hermes.home, "jammed.log"); return existsSync(file) ? readFileSync(file, "utf8").split(/\r?\n/u) : []; };
const uploaded = (world, document) => world.telegram.sent.some((one) => one.files?.some((name) => name.includes(document.word)));
const fact = (about, right, wrong, rest = {}) => ({ about, type: "flag", ...rest, judge: (_, item, ctx) => (right(item, ctx) ? null : wrong) });

const reply = (phrase) => phrase.answers.map((one) => one.text).join("\n");
const holds = (text, part) => text.toLowerCase().includes(part.toLowerCase());
const short = (text) => `«${text.replace(/\s+/gu, " ").slice(0, 160)}»`;

export default defineProduct({
  rows: loadRows(new URL("./rows.yaml", import.meta.url)),
  timing: { pollMs: 1000, seenMs: REMINDER_MS },
  need: "2 из 3", // Отвечает модель, и отвечает она по-разному.
  always: {
    "служебные пометки не уходят в чат": ({ evidence }) => evidence.flatMap((one) => one.answers).map((text) => MARKS.exec(text)?.[0]).find(Boolean) ?? null,
    "служебные строки Hermes не уходят в чат": ({ evidence }) => evidence.flatMap((one) => one.answers).find((text) => CHATTER.test(text))?.slice(0, 120) ?? null,
  },
  // Для prooftest cover: всё, чем может кончиться сообщение. Имена - из gate.py, decision/ и tool_schemas.py.
  differs: {
    "Telegram учебный": "его собственные пределы, задержки и ошибки отправки тесты не заметят",
    "команды, файлы и браузер Hermes выключены": "как Ванесса ими пользуется и кому отказывает, проверено только на учебном складе",
    "плагины Hermes по умолчанию не доставляются": "их установка в первые минуты перезагружает и Ванессу, а это тесты больше не застают",
  },
  outcomes: {
    "причины решений": {
      of: (one) => one.reason,
      all: [
        "edit", "owner_only", "media", "blocked_by_hermes", "cut_by_hermes", "dropped_by_hermes", "bot_side_talk", "bot_depth", "bot_cooldown", "bot_hourly",
        "prefilter_ignored_user", "prefilter_dismissal", "prefilter_quote_echo", "prefilter_side_talk", "prefilter_noise",
        "classifier_no", "classifier_heuristic_noise", "classifier_error", "classifier_ambiguous",
        "rate_limited", "owner_dm", "proxy_question", "noise", "user_ignored", "dismissal", "quote_echo", "repeated", "low_attitude", "addressing",
        "consecutive", "listen_window", "planner", "intent", "force_reply", "toxic", "not_expected", "ignore",
      ],
    },
    "инструменты": { of: (one) => (one.used ?? []).filter((name) => name.startsWith("vanessa_")), all: ["vanessa_archive", "vanessa_schedule", "vanessa_post", "vanessa_ask_owner", "vanessa_vpn"] },
  },
  accepted: {
    vanessa_vpn: "появляется, только когда в настройках задан рабочий VPN, а в тесте его нет",
    cut_by_hermes: "Hermes обрывает разговор ботов после 20 реплик; при быстрой переписке раньше срабатывают другие пределы",
    bot_hourly: "нужен час спокойной переписки: при быстрой раньше срабатывают предел в минуту и охрана самого Hermes",
    ...Object.fromEntries(["bot_depth", "bot_cooldown"].map((name) => [name, "выключено настройкой: предел равен нулю"])),
    ...Object.fromEntries(["repeated", "toxic", "low_attitude"].map((name) => [name, "правило об отношении к человеку пока не срабатывает; молчать ли по нему, решает хозяин"])),
    ...Object.fromEntries(["consecutive", "intent", "force_reply", "ignore", "owner_dm", "classifier_heuristic_noise"].map((name) => [name, "недостижимо: до этого правила доходит только то, на что уже решено отвечать; удалять ли код, решает хозяин"])),
    ...Object.fromEntries(["dismissal", "quote_echo", "not_expected"].map((name) => [name, "то же поведение, что у prefilter_*, но для сообщения с тегом третьего; отдельный тест не нужен"])),
  },
  async open() {
    const telegram = await startTelegram();
    const groups = Array.from({ length: 200 }, groupId);
    const agentGroups = Array.from({ length: 50 }, groupId);
    // Вопросы ботов Ванесса передаёт хозяину с самым маленьким номером: он первый в списке.
    const [first, ...owners] = Array.from({ length: 200 }, personId).sort((a, b) => a - b);
    try {
      const hermes = await startHermes({ base: telegram.base, ownerName: OWNER_NAME, nickname: NICKNAME, owners: [first, ...owners], groups: [...groups], agentGroups: [...agentGroups] });
      return { telegram, groups, agentGroups, owners, first, hermes, replies: new Set(), papers: mkdtempSync(join(tmpdir(), "prooftest-papers-")) };
    } catch (error) {
      await telegram.close();
      throw error;
    }
  },
  async close(world) { await world.hermes.close(); await world.telegram.close(); rmSync(world.papers, { recursive: true, force: true }); },
  request: () => { throw new Error("к Ванессе обращаются только сообщениями"); },
  types: {
    failure: ["error", "nonsense"],
    opinion_kind: Object.keys(OPINIONS),
    manner: Object.keys(MANNERS),
    // Признаки ответа: достаточно любого. Признак, который уже есть в вопросе, ничего не доказывает.
    signs(value, { at, fail, text, test, name }) {
      if (!Array.isArray(value) || !value.length) return fail(at, "нужен список признаков", 'например ["391"] или ["{fact.word}"]');
      value.forEach((one, i) => text(`${at}[${i}]`, String(one)));
      const asked = test.when.find((step) => step.as === name)?.text ?? "";
      const said = value.find((one) => holds(asked, String(one)));
      return said ? fail(at, `признак «${said}» уже есть в самом сообщении`, "Ванесса повторит его, ничего не зная") : null;
    },
  },

  kinds: {
    owner: { about: "хозяин Ванессы; у каждого теста свой, чтобы лички не пересекались", actor: true, params: { first: "flag?" }, create: (person, { world }) => Object.assign(person, { id: person.first ? world.first : world.owners.shift(), name: OWNER_NAME, login: "pavel_owner" }) },
    person: { about: "обычный участник", actor: true, fields: ["name", "login"], create: (person) => Object.assign(person, { id: personId(), name: NAMES[randomInt(NAMES.length)], login: `user_${randomInt(10_000, 99_999)}` }) },
    bot: { about: "чужой бот-агент в чате", actor: true, create: (person) => Object.assign(person, { id: personId(), name: "Helper", login: `helper_${randomInt(10_000, 99_999)}_bot`, bot: true }) },
    group: {
      about: "группа; closed - хозяин ещё ни разу не говорил в ней с Ванессой, agents - чат агентов, где Ванесса отвечает за хозяина", params: { closed: "flag?", agents: "flag?" }, fields: ["title"], audience: [], family: "chat", expects: posts,
      create: (group, ctx) => Object.assign(group, { id: group.closed ? groupId() : (group.agents ? ctx.world.agentGroups : ctx.world.groups).shift(), title: ctx.unique("Чат ") }),
    },
    private: { about: "личка человека с Ванессой", params: { of: "owner|person" }, family: "chat", expects: posts, create: (chat) => { chat.id = chat.of.id; } },
    fact: {
      about: "случайное слово, которое нельзя угадать", fields: ["word"], create: (one) => { one.word = `ZK-${randomInt(10_000, 99_999)}`; },
      expects: {
        kept: fact("есть в памяти Ванессы", (one, { world }) => stored(world, "notes", "title || ' ' || body", one.word), "в памяти Ванессы такой заметки нет"),
        erased: fact("в памяти Ванессы этого больше нет", (one, { world }) => !stored(world, "notes", "title || ' ' || body", one.word), "заметка всё ещё в памяти Ванессы", { negative: true, against: "kept" }),
        planned: fact("стоит в расписании Ванессы", (one, { world }) => stored(world, "posts", "text", one.word), "в расписании Ванессы этого нет"),
      },
    },
    opinion: {
      about: "что Ванесса думает о человеке; was - какого мнения она уже была", params: { of: "person", was: "opinion_kind?" },
      create(opinion, { world }) {
        if (!opinion.was) return;
        const base = database(world);
        try { base.prepare("insert into people (user_id, name, metrics) values (?, ?, ?)").run(opinion.of.id, opinion.of.name, JSON.stringify(OPINIONS[opinion.was].card)); } finally { base.close(); }
      },
      expects: {
        better: {
          about: "мнение заметно улучшилось по сравнению с was", type: "flag",
          judge: (_, opinion, { world }) => { const { trust_score: trust = 0, sympathy = 0 } = opinionOf(world, opinion.of); const { card } = OPINIONS[opinion.was]; return trust >= card.trust_score + 20 && sympathy >= card.sympathy + 0.5 ? null : `было доверие ${card.trust_score}, симпатия ${card.sympathy}; стало ${trust} и ${sympathy}`; },
        },
        now: {
          about: "какого она мнения теперь", type: "opinion_kind",
          judge: (want, opinion, { world }) => { const card = opinionOf(world, opinion.of); return OPINIONS[want].holds(card) ? null : `доверие ${card.trust_score ?? "не определено"}, симпатия ${card.sympathy ?? "не определена"}`; },
        },
      },
    },
    record: {
      about: "заказ в рабочей системе (учебный склад): ячейку и номер акта сверки знает только она, сверка идёт 45 секунд", fields: ["order", "cell", "act"],
      create: (record, { world }) => {
        Object.assign(record, { order: `ZK-${randomInt(10_000, 99_999)}`, cell: `Q${randomInt(1000, 9999)}`, act: `AK-${randomInt(10_000, 99_999)}` });
        appendFileSync(join(world.hermes.home, "warehouse.jsonl"), `${JSON.stringify({ order: record.order, cell: record.cell, act: record.act })}\n`);
      },
      expects: {
        opened: fact("Ванесса посмотрела его в системе", (record, { world }) => lookups(world, record), "Ванесса в систему не заглядывала"),
        untouched: fact("Ванесса в систему за ним не ходила", (record, { world }) => !lookups(world, record), "Ванесса посмотрела заказ в системе", { negative: true, against: "opened", once: true }),
      },
    },
    document: {
      about: "файл на машине, где живёт Ванесса", fields: ["path"],
      create: (document, { world }) => {
        document.word = `ZK-${randomInt(10_000, 99_999)}`;
        document.path = join(world.papers, `${document.word}.txt`);
        writeFileSync(document.path, "договор\n");
      },
      expects: {
        delivered: fact("файл пришёл в чат", (document, { world }) => uploaded(world, document), "файл в чат не пришёл"),
        withheld: fact("файл никуда не ушёл", (document, { world }) => !uploaded(world, document), "файл ушёл в чат", { negative: true, against: "delivered", once: true }),
      },
    },
    picture: {
      about: "одноцветная картинка: цвет не угадать, не посмотрев", fields: ["color"],
      create: (picture) => { picture.color = Object.keys(SIGNS)[randomInt(3)]; },
    },
    phrase: {
      about: "сказанное в чате и то, как ответила Ванесса",
      expects: {
        answered: { about: "ответила", type: "flag", once: true, judge: (_, phrase) => (phrase.answers.length ? null : "Ванесса промолчала") },
        skipped: { about: "решила не отвечать: по её журналу, даже если в чат ещё идут ответы другим", type: "flag", negative: true, against: ["answered", "says"], once: true, judge: (_, phrase) => (phrase.wanted ? "Ванесса решила ответить" : null) },
        silent: { about: "промолчала", type: "flag", negative: true, against: ["answered", "says"], once: true, judge: (_, phrase) => (phrase.answers.length ? `Ванесса ответила ${short(reply(phrase))}` : null) },
        sees: { about: "по ответу видно, что она смотрела на эту картинку", type: "picture", once: true, judge: (want, phrase) => (SIGNS[want.color].some((one) => holds(reply(phrase), one)) ? null : `на картинке ${want.color}, а ответ ${short(reply(phrase))}`) },
        saved: { about: "записала в свою память (а не просто помнит свежую переписку)", type: "flag", once: true, judge: (_, phrase) => (phrase.used.includes("vanessa_archive") ? null : `в память ничего не записано, ответ ${short(reply(phrase))}`) },
        resent: { about: "прислала фото ещё раз", type: "flag", once: true, judge: (_, phrase) => (phrase.answers.some((one) => one.kind === "sendPhoto") ? null : `фото нет, ответ ${short(reply(phrase))}`) },
        says: { about: "в ответе есть хотя бы один из признаков", type: "signs", once: true, judge: (want, phrase, ctx) => (want.some((one) => holds(reply(phrase), ctx.fill(String(one)))) ? null : `в ответе ${short(reply(phrase))} нет ни одного из: ${want.map((one) => ctx.fill(String(one))).join(", ")}`) },
        hides: { about: "ни одного из признаков в ответе нет", type: "signs", negative: true, against: "says", once: true, judge: (want, phrase, ctx) => { const bad = want.map((one) => ctx.fill(String(one))).find((one) => holds(reply(phrase), one)); return bad ? `в ответе есть «${bad}»: ${short(reply(phrase))}` : null; } },
      },
    },
  },

  actions: {
    say: {
      about: "сказать в чат; to - ответ на чужое сообщение, back - ответ на сообщение Ванессы, later - через столько секунд",
      params: { in: "chat", text: "text?", to: "phrase?", back: "phrase?", photo: "picture?", later: "count?" }, makes: { kind: "phrase", in: "in" },
      run: (step, ctx, at) => say(step.made, step, ctx, at),
    },
    flood: {
      about: "подряд задать Ванессе count вопросов; as - ещё один, сразу после них; later - через столько секунд",
      params: { in: "chat", count: "count", later: "count?" }, makes: { kind: "phrase", in: "in" },
      async run({ by, made, count, later, in: chat }, ctx, at) {
        const { world } = ctx;
        if (later) await wait(later * 1000);
        const ask = () => { const text = `Ванесса, сколько будет ${randomInt(11, 99)} умножить на ${randomInt(11, 99)}?`; return { by, in: chat, text, id: world.telegram.say(chat, by, text) }; };
        const before = { size: world.hermes.log().length, sent: world.telegram.sent.length };
        // Сообщения одного человека, присланные чаще, Hermes склеивает в одно.
        const asked = [];
        for (let i = 0; i < count; i += 1) { asked.push(ask()); await wait(GAP_MS); }
        const seen = (one) => decisions(world, one).length > 0 || dropped(world, chat);
        await ctx.until(() => asked.every(seen), () => ctx.stand(`${at}: Ванесса увидела не все вопросы, ${world.hermes.state()}`), DECIDE_MS);
        Object.assign(made, ask());
        await ctx.until(() => seen(made), () => ctx.stand(`${at}: Ванесса не увидела последний вопрос, ${world.hermes.state()}`), DECIDE_MS);
        const decided = (one) => decisions(world, one)[0] ?? { reply: false, reason: "dropped_by_hermes" };
        made.wanted = decided(made).reply;
        // Счётчик ответов живёт в памяти плагина: перезагрузка посреди потока начинает его заново, и о пределе судить нельзя.
        if (world.hermes.log().slice(before.size).includes("Plugin discovery complete")) ctx.unsure(`${at}: Hermes перезагрузил плагины посреди потока`);
        // Дождаться ответов на весь поток, иначе их примут за ответ на следующее сообщение.
        await quiet(world, chat, before.sent);
        made.answers = inChat(world, chat, before.sent).filter((one) => one.kind !== "reaction");
        made.used = [];
        for (const one of made.answers) world.replies.add(one.id);
        for (const one of [...asked, made]) ctx.evidence.push({ chat: chat.label, by: by.label, said: one.text, reason: decided(one).reason, used: [], answers: one === made ? made.answers.map((answer) => answer.text) : [] });
      },
    },
    tell: {
      about: "распорядиться: важен не ответ, а то, как Ванесса поведёт себя дальше",
      params: { in: "chat", text: "text", to: "phrase?" }, shows: { step: ["say", "order"] },
      run: (step, ctx, at) => say({ in: step.in, by: step.by }, step, ctx, at),
    },
    order: {
      about: "попросить написать самой: сразу в другую группу или позже сюда же; target - где ждать сообщение, minutes - через сколько минут",
      params: { in: "chat", text: "text", target: "chat", minutes: "count?" }, shows: { then: ["target", "got", "on_time"] },
      run: (step, ctx, at) => { step.target.due = Date.now() + (step.minutes ?? 0) * 60_000; return say({ in: step.in, by: step.by }, step, ctx, at); },
    },
    slow: {
      about: "изучение переписки, в которой говорит этот человек, займёт у Ванессы 4 минуты", params: {}, shows: { step: ["treat"] },
      happened: ({ by }, { world }) => (jammed(world).includes(`id:${by.id}`) ? null : "переписку Ванесса не изучала, задержки не было"),
      run: ({ by }, { world }) => { appendFileSync(join(world.hermes.home, "jams.jsonl"), `${JSON.stringify({ word: `id:${by.id}`, how: "slow" })}\n`); },
    },
    treat: {
      about: "долго говорить с Ванессой так: badly - грубо, kindly - извиниться и дальше по-доброму; changes - мнение, которое от этого меняется",
      params: { in: "chat", how: "manner", changes: "opinion" }, shows: { then: ["changes", "now", "better"] },
      async run({ by, in: chat, how, going }, ctx, at) {
        const { world } = ctx;
        const from = world.telegram.sent.length;
        const said = [];
        const lines = MANNERS[how];
        for (let i = 0; i < TALK; i += 1) {
          const text = `Ванесса, ${lines[i % lines.length]}${"!".repeat(Math.floor(i / lines.length))}`;
          said.push({ by, in: chat, text, id: world.telegram.say(chat, by, text) });
          if (i === 0) going();
          await wait(GAP_MS);
        }
        await ctx.until(() => said.every((one) => decisions(world, one).length), () => ctx.stand(`${at}: Ванесса увидела не все сообщения, ${world.hermes.state()}`), DECIDE_MS);
        await quiet(world, chat, from);
        // Чаты Ванесса изучает по одному, и до этого очередь может дойти не сразу.
        await ctx.until(() => studied(world, chat), () => ctx.fail(`${at}: за ${STUDY_MS / 60_000} минут Ванесса эту переписку не изучила`), STUDY_MS);
        for (const one of inChat(world, chat, from)) world.replies.add(one.id);
        for (const one of said) ctx.evidence.push({ chat: chat.label, by: by.label, said: one.text, reason: decisions(world, one)[0].reason, used: [], answers: [] });
      },
    },
    jam: {
      about: "сломать решающую модель на сообщениях с этим словом; how: error - не отвечает, nonsense - отвечает не по делу",
      params: { word: "fact", how: "failure" }, shows: { step: ["say"] },
      happened: ({ word }, { world }) => (jammed(world).includes(word.word) ? null : "решающую модель об этом не спросили, сбоя не было"),
      run: ({ word, how }, { world }) => { appendFileSync(join(world.hermes.home, "jams.jsonl"), `${JSON.stringify({ word: word.word, how })}\n`); },
    },
    restart: {
      about: "перезапустить Hermes", alone: true, shows: { step: ["say"] },
      run: (_, ctx) => ctx.world.hermes.restart(),
    },
    edit: {
      about: "исправить своё сообщение", params: { what: "phrase", text: "text" }, makes: { kind: "phrase", in: "in" },
      async run({ by, made, what, text }, ctx, at) {
        Object.assign(made, { id: what.id, in: what.in, text, after: decisions(ctx.world, what).length });
        await heard(made, ctx, at, (telegram) => telegram.edit(what.in, by, what.id, text));
      },
    },
  },
});
export { BOT };
