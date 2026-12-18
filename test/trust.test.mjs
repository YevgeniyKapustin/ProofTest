// Можно ли верить итогу: что видно рядом с падением, чем отличается сбой стенда и не мешают ли попытки друг другу.
import assert from "node:assert/strict";
import { test } from "node:test";
import { refusalForm } from "../src/context.mjs";
import { defineProduct } from "../src/product.mjs";
import { repeat } from "../src/repeat.mjs";
import { junit, lines } from "../src/report.mjs";
import { longestFirst } from "../src/last.mjs";
import { suite } from "../src/suite.mjs";

const ROWS = Object.fromEntries(["E-1", "E-2", "E-3"].map((id) => [id, { when: "Эхо спрашивают", then: "Эхо отвечает <да>", from: "проба" }]));
// Эхо ведёт журнал. answers - что оно ответит и что при этом запишет.
function echo(answers, { world = { log: "старое\n" }, pause = 1, ...rest } = {}) {
  const state = { world, active: 0, most: 0, order: [] };
  const product = defineProduct({
    rows: ROWS, timing: { pollMs: 1, seenMs: 10 }, journal: { read: ({ log }) => log }, ...rest,
    request: async (_, { path }) => {
      state.active += 1;
      state.most = Math.max(state.most, state.active);
      state.order.push(path);
      await new Promise((done) => setTimeout(done, pause));
      state.active -= 1;
      const [reply, line = "обычная строка"] = answers.length > 1 ? answers.shift() : answers[0];
      world.log += `${line}\n`;
      return { status: 200, body: { reply } };
    },
    kinds: {
      person: { actor: true, create: () => {} },
      answer: { expects: {
        given: { type: "flag", once: true, judge: (_, one) => (one.reply ? null : "эхо промолчало") },
        polite: { type: "flag", once: true, negative: true, against: "given", judge: (_, one) => (one.reply === "грубость" ? "эхо нагрубило" : null) },
      } },
    },
    actions: { ask: { params: { text: "text" }, makes: { kind: "answer" }, request: ({ text }) => ["POST", text], done: ({ body }, { made }) => { made.reply = body.reply; } } },
  });
  return { product, state };
}
const source = (then = "{ given: true }", row = "E-1") => `row: ${row}\ngiven:\n  anna: { is: person }\nwhen:\n  - { by: anna, do: ask, as: one, text: "привет" }\nthen:\n  one: ${then}\nproves:\n  "Эхо отвечает <да>": one.given\n`;
const once = ({ product, state }, then) => repeat(source(then), product, { world: state.world });

const outage = (_, log) => /сеть недоступна/u.exec(log)?.[0];
const down = [null, "сеть недоступна"];

test("рядом с падением - обращения и журнал только за время теста", async () => {
  const { verdict, calls, journal } = await once(echo([[null, "решило молчать"]]));
  assert.equal(verdict, "упало");
  assert.deepEqual(calls, ["anna: POST привет → 200"]);
  assert.deepEqual(journal, ["решило молчать"]);
});

test("журнал: чужие строки отсеяны, ключ из окружения закрыт", async () => {
  process.env.ECHO_API_KEY = "sk-very-secret-value";
  try {
    const journal = { read: ({ log }) => log, about: (line) => line.startsWith("моё") };
    assert.deepEqual((await once(echo([[null, "моё sk-very-secret-value\nчужое"]], { journal }))).journal, ["моё <ECHO_API_KEY>"]);
  } finally { delete process.env.ECHO_API_KEY; }
});

test("не дождались, а у стенда был сбой - это стенд, а не продукт", async () => {
  const { verdict, reason } = await once(echo([down], { outage }));
  assert.equal(verdict, "стенд");
  assert.match(reason, /промолчало; в это время: сеть недоступна/u);
});

test("сбой стенда, который был до теста, падения не извиняет", async () => {
  assert.equal((await once(echo([[null]], { outage, world: { log: "сеть недоступна\n" } }))).verdict, "упало");
});

test("сбой стенда не извиняет того, что продукт сделал лишнее", async () => {
  assert.equal((await once(echo([["грубость", "сеть недоступна"]], { outage }), "{ given: true, polite: true }")).verdict, "упало");
});

test("журнал не читается - причина падения всё равно видна", async () => {
  const { reason, journal } = await once(echo([[null]], { outage: undefined, journal: { read: ({ log }) => (log.includes("обычная") ? assert.fail("файла нет") : log) } }));
  assert.match(reason, /промолчало/u);
  assert.match(journal.join(), /журнал не прочитан: файла нет/u);
});

test("попытки одного теста идут разом, но не шире, чем разрешено", async () => {
  const wide = echo([["да"]], { need: "3 из 3", pause: 10 });
  const file = { name: "E-1", source: source() };
  assert.equal((await suite([file], wide.product, { world: wide.state.world, jobs: 4 }))[0].score, "прошло 3 из 3, нужно 3 из 3");
  assert.equal(wide.state.most, 3);
  const narrow = echo([["да"]], { need: "3 из 3", pause: 10 });
  await suite([file, { name: "E-2", source: source(undefined, "E-2") }], narrow.product, { world: narrow.state.world, jobs: 2 });
  assert.equal(narrow.state.most, 2);
});

test("попытка, без которой исход уже ясен, не запускается", async () => {
  const { product, state } = echo([[null]], { need: "3 из 3" });
  await suite([{ name: "E-1", source: source() }], product, { world: state.world, jobs: 1 });
  assert.equal(state.order.length, 1);
});

test("долгие тесты - первыми, незнакомые - ещё раньше", () => {
  const files = ["быстрый", "долгий", "новый"].map((name) => ({ name }));
  assert.deepEqual(longestFirst(files, { быстрый: { ms: 1 }, долгий: { ms: 9 } }).map(({ name }) => name), ["новый", "долгий", "быстрый"]);
});

test("отчёт для CI: зелёное, нестабильное, красное и то, что проверить не удалось", () => {
  const result = (verdict, rest) => ({ test: "E-1", row: "E-1", ms: 1500, verdict, ...rest });
  const report = junit([
    result("прошло"), result("нестабильно", { reason: "раз <промолчало>" }), result("упало", { reason: "эхо \u0007\"молчит\" & всё", journal: ["строка"] }),
    result("стенд", { reason: "нет сети" }), result("отклонён", { errors: [{ at: "then", problem: "пусто", fix: "допиши" }] }),
  ], { rows: ROWS });
  assert.match(report, /tests="5" failures="2" errors="1"/u);
  assert.match(report, /name="E-1: Эхо отвечает &lt;да&gt;" time="1.500"><\/testcase>/u);
  assert.match(report, /<system-out>нестабильно: раз &lt;промолчало&gt;/u);
  assert.match(report, /<failure type="упало" message="эхо &quot;молчит&quot; &amp; всё">[^<]*журнал продукта за это время:\n\s+строка/u);
  assert.match(report, /<error type="стенд" message="нет сети">/u);
  assert.match(report, /<failure type="отклонён" message="пусто">/u);
});

test("в терминале след виден только там, где есть что разбирать", () => {
  const one = { test: "E-1", ms: 10, evidence: [{ said: "привет", answers: ["да", "нет"] }], calls: ["anna: GET / → 200"], journal: ["строка"] };
  assert.equal(lines({ ...one, verdict: "прошло" }).length, 1);
  assert.match(lines({ ...one, verdict: "упало", reason: "молчит" }).join("\n"), /said: привет, answers: да \| нет[\s\S]*anna: GET[\s\S]*строка/u);
});

test("сбой в описании продукта назван вместе с местом в коде", async () => {
  const { verdict, reason } = await once(echo([["да"]], { outage: () => null, always: { "эхо цело": () => null.length } }));
  assert.equal(verdict, "упало");
  assert.match(reason, /^сбой: .* \(trust\.test\.mjs:\d+\)$/u);
});

test("в отказе чужое значение ищут целиком: номер 5 не виден в числе 15", () => {
  const product = { kinds: { order: { private: ["title"] } } };
  const refused = (text) => () => refusalForm(product, { items: new Map([["box", { kind: "order", label: "box", id: 5, title: "Чай (зелёный)" }]]) }, {}, ["GET", "/orders"], { text }, "шаг 1");
  assert.doesNotThrow(refused('{"code":"no","left":15}'));
  assert.throws(refused('{"code":"no","order":5}'), /в отказе видны данные «box»/u);
  assert.throws(refused('{"code":"no","about":"Чай (зелёный)"}'), /в отказе видны данные «box»/u);
});

test("время не бывает «60 с»: секунды округляются до минут", async () => {
  const { total } = await import("../src/report.mjs");
  const line = total([{ verdict: "прошло", ms: 299_600 }], 299_600);
  assert.match(line, /5 мин 0 с/u);
  assert.doesNotMatch(line, /60 с/u);
});
