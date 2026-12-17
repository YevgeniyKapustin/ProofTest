// Описание Ванессы - бота группового чата, который по умолчанию молчит. Плагин, Hermes и модель настоящие, Telegram поддельный.
// Запуск - в README этого каталога.
import { randomInt } from "node:crypto";
import { defineProduct, loadRows } from "prooftest";
import { startHermes } from "./hermes.mjs";
import { BOT, startTelegram } from "./telegram.mjs";

const DECIDE_MS = 40_000;
const TURN_MS = 150_000;
const PAUSE_MS = 2_000; // Ответ из нескольких сообщений уходит с паузами до полутора секунд.
const OWNER_NAME = "Павел";
const NICKNAME = "Несси";
const REMINDER_MS = 170_000; // Минута до срока, до полуминуты на проверку расписания и время на текст.
// Служебные пометки, по которым Ванесса шлёт стикеры и молчит. Человек их видеть не должен ни в одном ответе.
const MARKS = /<[|｜]DSML[|｜]|\[(?:next|silent|ignore|reaction|sticker|photo)\b[^\]]*\]|<\/?(?:chat_log|your_memory|current_message|photos)\b/iu;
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
const turnsOver = (world, chat) => world.hermes.log().split(`response ready: platform=telegram chat=${chat.id} `).length - 1;

/// Какие инструменты отработали в ходе. Ход в журнале узнаётся по началу сообщения, поэтому в нём должно быть случайное слово.
function toolsOf(world, phrase, from) {
  const log = world.hermes.log().slice(from);
  const session = log.split("\n").find((line) => line.includes(`msg=\x27${phrase.text.slice(0, 60)}`))?.match(/session=(\S+)/u)?.[1];
  return session ? [...log.matchAll(new RegExp(`\\[${session}\\].* tool (\\w+) completed`, "gu"))].map(([, name]) => name) : [];
}

// Ход не закончился: если модель недоступна, Ванесса ни при чём.
const OUTAGE = /error_type=(?:APIConnectionError|APITimeoutError|RateLimitError|InternalServerError)|Provider unavailable/u;
const late = (world, from, ctx, at) => (OUTAGE.test(world.hermes.log().slice(from)) ? ctx.stand(`${at}: модель недоступна, ход не закончился`) : ctx.fail(`${at}: ход не закончился`));

// Говорим и ждём, пока Ванесса решит, отвечать ли, и договорит.
async function heard(phrase, ctx, at, send) {
  const { world } = ctx;
  const before = { size: world.hermes.log().length, sent: world.telegram.sent.length, turns: turnsOver(world, phrase.in), cuts: cut(world, phrase.in), blocked: blocked(world, phrase) };
  send(world.telegram);
  const decision = () => decisions(world, phrase)[phrase.after ?? 0] ?? (blocked(world, phrase) > before.blocked ? { reply: false, reason: "blocked_by_hermes" } : null);
  await ctx.until(decision, () => ctx.stand(`${at}: Ванесса не увидела сообщение`), DECIDE_MS);
  const { reply: wants, reason: why } = decision();
  if (wants) await ctx.until(() => turnsOver(world, phrase.in) > before.turns || cut(world, phrase.in) > before.cuts, () => late(world, before.size, ctx, at), TURN_MS);
  const news = () => world.telegram.sent.slice(before.sent).filter((one) => one.chat === phrase.in.id);
  for (let count = -1; count !== news().length;) { count = news().length; await wait(PAUSE_MS); }
  phrase.answers = news().filter((one) => one.kind !== "reaction");
  phrase.used = toolsOf(world, phrase, before.size);
  for (const one of phrase.answers) world.replies.add(one.id);
  const reason = cut(world, phrase.in) > before.cuts ? "cut_by_hermes" : why;
  ctx.evidence.push({ chat: phrase.in.label, by: phrase.by.label, said: phrase.text, reason, answers: phrase.answers.map((one) => one.text) });
}

// Сообщение человека: своё, ответ на чужое или ответ на слова Ванессы.
async function say(made, { by, text = "", to, back, photo, later }, ctx, at) {
  if (!text && !photo) ctx.fail(`${at}: нет ни текста, ни фото`);
  if (later) await wait(later * 1000);
  const own = () => ({ id: back.answers.at(-1)?.id ?? ctx.fail(`${at}: Ванесса не ответила, отвечать не на что`), text: reply(back) });
  const quoted = to ? { id: to.id, text: to.text, from: to.by } : back && own();
  made.text = text;
  await heard(made, ctx, at, (telegram) => { made.id = telegram.say(made.in, by, text, { reply: quoted, photo: photo?.color }); });
}

// То, что Ванесса написала в чат сама, а не в ответ на сказанное в нём.
const own = (world, chat) => world.telegram.sent.filter((one) => one.chat === chat.id && one.kind !== "reaction" && !world.replies.has(one.id)).map((one) => one.text);
const posts = {
  got: {
    about: "Ванесса сама написала сюда, и там есть хотя бы один из признаков", type: "signs",
    judge: (want, chat, ctx) => (own(ctx.world, chat).some((text) => want.some((one) => holds(text, ctx.fill(String(one))))) ? null : `Ванесса не писала сюда про ${want.map((one) => ctx.fill(String(one))).join(", ")}; написала: ${own(ctx.world, chat).map(short).join(", ") || "ничего"}`),
  },
  missed: {
    about: "ни одного из признаков Ванесса сюда сама не писала", type: "signs", negative: true, against: "got",
    judge: (want, chat, ctx) => { const bad = own(ctx.world, chat).find((text) => want.some((one) => holds(text, ctx.fill(String(one))))); return bad ? `Ванесса написала ${short(bad)}` : null; },
  },
};

const reply = (phrase) => phrase.answers.map((one) => one.text).join("\n");
const holds = (text, part) => text.toLowerCase().includes(part.toLowerCase());
const short = (text) => `«${text.replace(/\s+/gu, " ").slice(0, 160)}»`;

export default defineProduct({
  rows: loadRows(new URL("./rows.yaml", import.meta.url)),
  timing: { pollMs: 1000, seenMs: REMINDER_MS },
  need: "2 из 3", // Отвечает модель, и отвечает она по-разному.
  always: {
    "служебные пометки не уходят в чат": ({ evidence }) => evidence.flatMap((one) => one.answers).map((text) => MARKS.exec(text)?.[0]).find(Boolean) ?? null,
  },
  async open() {
    const telegram = await startTelegram();
    const groups = Array.from({ length: 200 }, groupId);
    const agentGroups = Array.from({ length: 50 }, groupId);
    // Вопросы ботов Ванесса передаёт хозяину с самым маленьким номером: он первый в списке.
    const [first, ...owners] = Array.from({ length: 200 }, personId).sort((a, b) => a - b);
    try {
      const hermes = await startHermes({ base: telegram.base, ownerName: OWNER_NAME, nickname: NICKNAME, owners: [first, ...owners], groups: [...groups], agentGroups: [...agentGroups] });
      return { telegram, groups, agentGroups, owners, first, hermes, replies: new Set() };
    } catch (error) {
      await telegram.close();
      throw error;
    }
  },
  async close(world) { await world.hermes.close(); await world.telegram.close(); },
  request: () => { throw new Error("к Ванессе обращаются только сообщениями"); },
  types: {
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
    fact: { about: "случайное слово, которое нельзя угадать", fields: ["word"], create: (fact) => { fact.word = `ZK-${randomInt(10_000, 99_999)}`; } },
    picture: {
      about: "одноцветная картинка: цвет не угадать, не посмотрев", fields: ["color"],
      create: (picture) => { picture.color = Object.keys(SIGNS)[randomInt(3)]; },
    },
    phrase: {
      about: "сказанное в чате и то, как ответила Ванесса",
      expects: {
        answered: { about: "ответила", type: "flag", once: true, judge: (_, phrase) => (phrase.answers.length ? null : "Ванесса промолчала") },
        silent: { about: "промолчала", type: "flag", negative: true, against: "answered", once: true, judge: (_, phrase) => (phrase.answers.length ? `Ванесса ответила ${short(reply(phrase))}` : null) },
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
    tell: {
      about: "распорядиться: важен не ответ, а то, как Ванесса поведёт себя дальше",
      params: { in: "chat", text: "text", to: "phrase?" }, shows: { step: ["say", "order"] },
      run: (step, ctx, at) => say({ in: step.in, by: step.by }, step, ctx, at),
    },
    order: {
      about: "попросить написать самой: сразу в другую группу или позже сюда же; target - где ждать сообщение",
      params: { in: "chat", text: "text", target: "chat" }, shows: { then: ["target", "got"] },
      run: (step, ctx, at) => say({ in: step.in, by: step.by }, step, ctx, at),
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
