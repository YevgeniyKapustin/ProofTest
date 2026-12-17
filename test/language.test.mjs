// Сам язык на крошечном продукте: бот, который отвечает по заготовленному списку.
import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/check.mjs";
import { defineProduct } from "../src/product.mjs";
import { repeat } from "../src/repeat.mjs";
import { suite } from "../src/suite.mjs";

const ROWS = {
  "B-1": { when: "Бота спрашивают", then: "Бот отвечает", from: "проба" },
  "B-2": { when: "Бота не спрашивают", then: "Бот молчит", from: "проба" },
};
// replies: что бот ответит на каждый следующий вопрос; null - молчит, Error - стенд не отвечает. rest - остальное описание продукта.
function bot(replies, { log = [], happened, ...rest } = {}) {
  let active = 0;
  const speak = async (text) => {
    log.push({ text, others: active });
    active += 1;
    await new Promise((done) => setTimeout(done, 5));
    active -= 1;
    const reply = replies.length > 1 ? replies.shift() : replies[0];
    if (reply instanceof Error) throw reply;
    return { status: 200, body: { reply } };
  };
  return defineProduct({
    rows: ROWS, ...rest, timing: { pollMs: 1, seenMs: 20 }, request: (_, { body }) => speak(body),
    kinds: {
      person: { actor: true, create: () => {} },
      answer: { fields: ["reply"], expects: {
        given: { type: "flag", once: true, judge: (_, one) => (one.reply ? null : "бот промолчал") },
        says: { type: "text", once: true, judge: (want, one) => (one.reply === want ? null : `бот ответил «${one.reply}»`) },
        silent: { type: "flag", negative: true, against: ["given", "says"], once: true, judge: (_, one) => (one.reply ? `бот ответил «${one.reply}»` : null) },
      } },
    },
    actions: {
      ask: { params: { text: "text" }, makes: { kind: "answer" }, request: ({ text }) => ["POST", "ask", text], done: ({ body }, { made }) => { made.reply = body.reply; } },
      // Долгое действие без запроса: о том, что оно уже идёт, говорит само.
      chat: { params: { text: "text", quiet: "flag?" }, makes: { kind: "answer" }, happened, run: async ({ text, quiet, made, going }) => { if (!quiet) setTimeout(going, 2); made.reply = (await speak(text)).body.reply; } },
      reboot: { alone: true, shows: { step: ["ask"] }, request: () => ["POST", "reboot", "reboot"] },
    },
  });
}
const source = ({ row = "B-1", when = '  - { by: anna, do: ask, as: one, text: "привет" }', then = "  one: { given: true }", proves = '  "Бот отвечает": one.given' } = {}) => `row: ${row}\ngiven:\n  anna: { is: person }\nwhen:\n${when}\nthen:\n${then}\nproves:\n${proves}\n`;
const network = () => Object.assign(new Error("fetch failed"), { cause: { code: "ECONNREFUSED" } });

const CASES = [
  ["порога нет - одна попытка", ["да"], undefined, "прошло", 1],
  ["два удачных подряд - третья попытка не нужна", ["да"], "2 из 3", "прошло", 2],
  ["одно падение из трёх порог прощает, но не прячет", ["да", null, "да"], "2 из 3", "нестабильно", 3],
  ["два падения - дальше не пробуем", [null], "2 из 3", "упало", 2],
  ["всегда означает всегда", ["да", "да", null], "3 из 3", "упало", 3],
  ["попытка, которую съел стенд, в счёт не идёт", ["да", network(), "да"], "2 из 3", "прошло", 3],
  ["и без порога такую попытку повторяем", [network(), "да"], undefined, "прошло", 2],
  ["стенд не отвечает - красного нет, но и дальше не пробуем", ["да", network()], "2 из 3", "стенд", 3],
  ["стенд не спасает от падений", [null, network(), null], "2 из 3", "упало", 4],
];
for (const [name, replies, need, verdict, tries] of CASES)
  test(`порог: ${name}`, async () => {
    const log = [];
    const result = await repeat(source(), bot([...replies], { need, log }), {});
    assert.equal(result.verdict, verdict, result.reason);
    assert.equal(log.length, tries);
  });

test("нестабильно: сказано, что именно упало", async () => {
  const { score, reason } = await repeat(source(), bot(["да", null, "да"], { need: "2 из 3" }), {});
  assert.equal(score, "прошло 2 из 3, нужно 2 из 3");
  assert.match(reason, /промолчал/u);
});

test("порог у строки важнее порога продукта", async () => {
  const rows = { ...ROWS, "B-1": { ...ROWS["B-1"], need: "3 из 3" } };
  assert.equal((await repeat(source(), bot(["да", "да", null], { need: "2 из 3", rows }), {})).verdict, "упало");
});

test("порог: невыполнимый или непонятный отклонён в описании продукта", () => {
  for (const need of ["3 из 2", "почти всегда", "0 из 3"]) assert.throws(() => bot(["да"], { need }), /порог need/u);
});

test("требование без источника проходит, но помечено", () => {
  const rows = { "B-1": { when: "Бота спрашивают", then: "Бот отвечает" } };
  const { errors, notes } = check(source(), bot(["да"], { rows }));
  assert.deepEqual(errors, []);
  assert.match(notes.join(), /нет источника/u);
  assert.deepEqual(check(source(), bot(["да"])).notes, []);
});

test("«молчит» без того, кому ответили, отклонено", () => {
  const silent = { row: "B-2", then: "  one: { silent: true }", proves: '  "Бот молчит": one.silent' };
  assert.match(check(source(silent), bot(["да"])).errors[0].problem, /вообще не работает/u);
  const both = { ...silent, when: '  - { by: anna, do: ask, as: one, text: "мимо" }\n  - { by: anna, do: ask, as: two, text: "привет" }', then: "  one: { silent: true }\n  two: { given: true }" };
  assert.deepEqual(check(source(both), bot(["да"])).errors, []);
  assert.deepEqual(check(source({ ...both, then: both.then.replace("given: true", "says: да") }), bot(["да"])).errors, [], "ответ доказывает и точное слово");
});

test("проверка прямо после шага засчитана", () => {
  const when = '  - { by: anna, do: ask, as: zero, text: "раз", then: { zero: { given: true } } }\n  - { by: anna, do: ask, as: one, text: "два" }';
  assert.deepEqual(check(source({ when }), bot(["да"])).errors, []);
  assert.match(check(source({ when: when.replace(", then: { zero: { given: true } }", "") }), bot(["да"])).errors[0].problem, /«zero» создан, но не проверен/u);
});

test("тесты, которые трогают весь стенд, идут после всех и по одному", async () => {
  const log = [];
  const alone = source({ when: '  - { by: anna, do: reboot }\n  - { by: anna, do: ask, as: one, text: "после перезапуска" }' });
  const files = [{ name: "alone", source: alone }, { name: "alone too", source: alone }, ...["a", "b", "c", "d"].map((name) => ({ name, source: source() }))];
  const results = await suite(files, bot(["да"], { log }), { jobs: 5 });
  assert.deepEqual(results.map((one) => one.verdict), Array(6).fill("прошло"));
  assert.deepEqual(results.slice(-2).map((one) => one.test), ["alone", "alone too"]);
  assert.ok(log.some((one) => one.others > 0), "обычные тесты должны идти разом");
  assert.deepEqual(log.slice(-4).map((one) => [one.text, one.others]), [["reboot", 0], ["после перезапуска", 0], ["reboot", 0], ["после перезапуска", 0]]);
});

test("правило для любого ответа замечает то, о чём тест не спрашивал", async () => {
  const always = { "служебные пометки не уходят в чат": ({ items }) => [...items.values()].map((one) => /\[\w+\]/u.exec(one.reply)?.[0]).find(Boolean) ?? null };
  const result = await repeat(source(), bot(["да [next]"], { always }), {});
  assert.equal(result.verdict, "упало");
  assert.match(result.reason, /служебные пометки не уходят в чат.*\[next\]/u);
  assert.equal((await repeat(source(), bot(["да"], { always }), {})).verdict, "прошло");
});

// Два шага, второй идёт вместе с первым.
const pair = (first = "do: ask", second = "do: ask", rest = "") => source({
  when: `  - { by: anna, ${first}, as: one, text: "раз" }\n  - { by: anna, ${second}, as: two, text: "два", meanwhile: true }${rest}`,
  then: "  one: { given: true }\n  two: { given: true }",
});
test("одновременные шаги правда идут разом, а следующий ждёт обоих", async () => {
  for (const how of ["do: ask", "do: chat"]) {
    const log = [];
    const result = await repeat(pair(how, how, '\n  - { by: anna, do: ask, as: three, text: "три" }').replace("then:\n", "then:\n  three: { given: true }\n"), bot(["да"], { log }), {});
    assert.equal(result.verdict, "прошло", result.reason);
    assert.deepEqual(log.map((one) => [one.text, one.others]), [["раз", 0], ["два", 1], ["три", 0]], how);
  }
});
test("первый шаг закончился раньше: одновременности не было, тест этого не скрывает", async () => {
  const result = await repeat(pair("do: chat, quiet: true"), bot(["да"]), {});
  assert.equal(result.verdict, "не проверено");
  assert.match(result.reason, /шаг 1 .*закончился раньше/u);
});
test("ошибка в одном из одновременных шагов видна", async () => {
  const { verdict } = await repeat(pair(), bot(["да", network()]), {});
  assert.equal(verdict, "стенд");
});
test("одновременные шаги, которые ничего не докажут, отклонены", () => {
  const problem = (text) => check(text, bot(["да"])).errors[0]?.problem;
  assert.equal(problem(pair()), undefined);
  assert.match(problem(source({ when: '  - { by: anna, do: ask, as: one, text: "раз", meanwhile: true }' })), /не с чем/u);
  assert.match(problem(pair("do: ask, then: { one: { given: true } }")), /посередине/u);
  assert.match(problem(pair().replace('"два"', '"{one.reply}"')), /ещё создаётся/u);
  assert.match(problem(pair().replace("meanwhile: true", "meanwhile: да")), /только true/u);
});

test("условие теста не создалось - это «не проверено», а не «прошло»", async () => {
  const chat = source({ when: '  - { by: anna, do: chat, as: one, text: "раз" }' });
  const result = await repeat(chat, bot(["да"], { happened: () => "сбоя не было" }), {});
  assert.equal(result.verdict, "не проверено");
  assert.match(result.reason, /шаг 1 .*сбоя не было/u);
  assert.equal((await repeat(chat, bot(["да"], { happened: () => null }), {})).verdict, "прошло");
  assert.equal((await repeat(chat, bot([null], { happened: () => "сбоя не было" }), {})).verdict, "упало", "настоящее падение важнее");
});

test("последствие действия доказывает любое из названных ожиданий", () => {
  const product = bot(["да"]);
  product.actions.poke = { params: { who: "answer" }, shows: { then: ["who", "says", "given"] }, request: () => ["POST", "ask", "толчок"] };
  const poke = (then) => check(source({ when: '  - { by: anna, do: ask, as: one, text: "раз" }\n  - { by: anna, do: poke, who: one }', then: `  one: { ${then} }`, proves: `  "Бот отвечает": one.${then.split(":")[0]}` }), product).errors;
  assert.deepEqual(poke("given: true"), []);
  assert.deepEqual(poke("says: да"), []);
  assert.match(poke("silent: true").map((one) => one.problem).join(), /последствие poke не проверено/u);
});
