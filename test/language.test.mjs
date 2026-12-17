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
// replies: что бот ответит на каждый следующий вопрос; null - молчит, Error - стенд не отвечает.
function bot(replies, { need, rows = ROWS, always, log = [] } = {}) {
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
    rows, need, always, timing: { pollMs: 1, seenMs: 20 }, request: (_, { body }) => speak(body),
    kinds: {
      person: { actor: true, create: () => {} },
      answer: { expects: {
        given: { type: "flag", once: true, judge: (_, one) => (one.reply ? null : "бот промолчал") },
        says: { type: "text", once: true, judge: (want, one) => (one.reply === want ? null : `бот ответил «${one.reply}»`) },
        silent: { type: "flag", negative: true, against: ["given", "says"], once: true, judge: (_, one) => (one.reply ? `бот ответил «${one.reply}»` : null) },
      } },
    },
    actions: {
      ask: { params: { text: "text" }, makes: { kind: "answer" }, request: ({ text }) => ["POST", "ask", text], done: ({ body }, { made }) => { made.reply = body.reply; } },
      reboot: { alone: true, shows: { step: ["ask"] }, request: () => ["POST", "reboot", "reboot"] },
    },
  });
}
const source = ({ row = "B-1", when = '  - { by: anna, do: ask, as: one, text: "привет" }', then = "  one: { given: true }", proves = '  "Бот отвечает": one.given' } = {}) => `row: ${row}\ngiven:\n  anna: { is: person }\nwhen:\n${when}\nthen:\n${then}\nproves:\n${proves}\n`;
const network = () => Object.assign(new Error("fetch failed"), { cause: { code: "ECONNREFUSED" } });

const CASES = [
  ["порога нет - одна попытка", ["да"], undefined, "прошло", 1],
  ["два удачных подряд - третья попытка не нужна", ["да"], "2 из 3", "прошло", 2],
  ["одно падение из трёх прощаем", ["да", null, "да"], "2 из 3", "прошло", 3],
  ["два падения - дальше не пробуем", [null], "2 из 3", "упало", 2],
  ["всегда означает всегда", ["да", "да", null], "3 из 3", "упало", 3],
  ["стенд съел попытки: о продукте это не говорит", ["да", network(), null], "2 из 3", "стенд", 3],
];
for (const [name, replies, need, verdict, tries] of CASES)
  test(`порог: ${name}`, async () => {
    const log = [];
    const result = await repeat(source(), bot([...replies], { need, log }), {});
    assert.equal(result.verdict, verdict, result.reason);
    assert.equal(log.length, tries);
  });

test("порог: о редком падении сказано, даже когда тест прошёл", async () => {
  const { score, notes } = await repeat(source(), bot(["да", null, "да"], { need: "2 из 3" }), {});
  assert.equal(score, "прошло 2 из 3, нужно 2 из 3");
  assert.match(notes.join(), /бывает и падение.*промолчал/u);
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
