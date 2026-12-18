// Находки подключения к настоящему продукту: сообщения, которые вводили в заблуждение, и мелочи вокруг них.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { chat } from "../example/chat/prooftest.config.mjs";
import { defineProduct, httpRequest, loadRows } from "../src/index.mjs";
import { prove } from "../src/prove.mjs";
import { total } from "../src/report.mjs";
import { collapse } from "../src/trail.mjs";
import { once, quick } from "./helpers.mjs";

// Тест без шага, который отнимает: последний шаг показывает новое участнику и сам это проверяет.
const NO_BLOCK = `row: X-1
given:
  owner:  { is: user }
  member: { is: user }
  room:   { is: room, by: owner }
  hello:  { is: message, by: owner, in: room }
when:
  - { by: owner, do: invite, who: member, to: room, then: { member: { sees: [room] } } }
then:
  member: { loses: [room], never: [hello] }
  owner:  { sees: [room, hello] }
proves:
  "Удалённый теряет комнату и всю переписку": member.loses
`;

test("потеря: кто видел после последнего шага, тот видел; тест падает на «всё ещё видит»", async () => {
  const result = await once(NO_BLOCK, quick({ ...chat(), rows: { "X-1": { when: "Участника убирают", then: "Удалённый теряет комнату и всю переписку", from: "проба" } } }));
  assert.equal(result.verdict, "упало");
  assert.match(result.reason, /всё ещё видит/u);
  assert.doesNotMatch(result.reason, /ни разу не видел/u);
});

test("httpRequest: путь дописывается к base, а не заменяет его", async () => {
  const seen = [];
  const server = createServer((req, res) => { seen.push(req.url); res.end("{}"); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  try {
    const root = `http://127.0.0.1:${server.address().port}`;
    await httpRequest({ base: () => `${root}/api/v1` })({}, { method: "POST", path: "/admin/users" });
    await httpRequest({ base: `${root}/api/v1/` })({}, { method: "GET", path: "users?x=1" });
    await httpRequest({ base: root })({}, { method: "GET", path: "/health" });
    assert.deepEqual(seen, ["/api/v1/admin/users", "/api/v1/users?x=1", "/health"]);
  } finally { server.close(); }
});

const ROWS = { "E-1": { when: "Эхо спрашивают", then: "Эхо отвечает <да>", from: "проба" } };
const SOURCE = 'row: E-1\ngiven:\n  anna: { is: person }\nwhen:\n  - { by: anna, do: ask, as: one, text: "привет" }\nthen:\n  one: { given: true }\nproves:\n  "Эхо отвечает <да>": one.given\n';
const echo = (done, person = { actor: true, create: () => {} }) => defineProduct({
  rows: ROWS, open: () => ({}), timing: { pollMs: 1, seenMs: 10 },
  request: async () => ({ status: 200, body: { reply: "да" } }),
  kinds: { person, answer: { expects: { given: { type: "flag", once: true, judge: (_, one) => (one.reply ? null : "эхо промолчало") } } } },
  actions: { ask: { params: { text: "text" }, makes: { kind: "answer" }, request: ({ text }) => ["POST", text], done } },
});

test("done: возвращённый объект запоминается так же, как запись в step.made", async () => {
  assert.equal((await once(SOURCE, echo(({ body }) => ({ reply: body.reply })))).verdict, "прошло");
  assert.equal((await once(SOURCE, echo(({ body }, step) => { step.made.reply = body.reply; }))).verdict, "прошло");
  assert.equal((await once(SOURCE, echo(() => undefined))).verdict, "упало");
});

test("prove: тест, который не проходит, не назван слепым", async () => {
  const product = echo(() => undefined);
  const { proven, failing, blind } = await prove(SOURCE, product, () => product.open?.());
  assert.equal(proven, false);
  assert.equal(failing, true);
  assert.match(blind[0], /^тест не проходит/u);
  assert.doesNotMatch(blind[0], /слеп/u);
});

test("prove: сообщает, какой шаг сейчас проверяет", async () => {
  const product = echo(({ body }, step) => { step.made.reply = body.reply; });
  const told = [];
  await prove(SOURCE, product, () => product.open?.(), (line) => told.push(line));
  assert.ok(told.length > 0);
});

test("loadRows: ошибка YAML называет файл и подсказывает кавычки", () => {
  const dir = mkdtempSync(join(tmpdir(), "pt-rows-"));
  const file = join(dir, "rows.yaml");
  writeFileSync(file, "A-1:\n  from: договор: п. 4\n");
  assert.throws(() => loadRows(pathToFileURL(file)), (error) => error.message.includes(file) && /строка 2/u.test(error.message) && /в кавычки/u.test(error.message));
});

test("итог: слова идут в одном порядке", () => {
  const one = (verdict) => ({ verdict, ms: 1 });
  const text = total(["упало", "стенд", "прошло", "нестабильно", "упало"].map(one), 10);
  assert.match(text, /прошло 1, нестабильно 1, упало 2, стенд 1;/u);
});

test("журнал: одинаковые строки подряд сворачиваются", () => {
  assert.deepEqual(collapse(["a", "a", "a", "b", "a"]), ["a ×3", "b", "a"]);
});

test("обращение от входа без подписи называется по name, а не undefined", async () => {
  const product = echo(() => {}, { actor: true, create: (_, ctx) => ctx.must({ name: "root-admin" }, ["GET", "/x"], 500) });
  const result = await once(SOURCE, quick(product));
  assert.match(result.reason, /root-admin: GET \/x ответил 200/u);
});
