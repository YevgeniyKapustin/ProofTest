// Помощники для описания продукта: процесс, временный каталог, ожидания о тексте.
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { check, defineProduct, httpRequest, repeat, signs, startProcess, tempHome } from "../src/index.mjs";

const node = (code, options) => startProcess(process.execPath, ["-e", code], { name: "проба", ...options });
const LIVE = 'console.log("готов " + process.pid); setInterval(() => {}, 1000);';
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test("процесс: готов по журналу, перезапускается и гаснет вместе с детьми", async () => {
  const parent = await node(`const { spawn } = require("child_process"); const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }); console.log("ребёнок " + child.pid); ${LIVE}`, { ready: /готов \d+/u });
  const pids = () => [...parent.log().matchAll(/(?:ребёнок|готов) (\d+)/gu)].map(([, pid]) => Number(pid));
  assert.equal(parent.state(), "проба работает");
  await parent.restart();
  assert.equal(pids().length, 4);
  await parent.close();
  assert.match(parent.state(), /остановился/u);
  for (let i = 0; pids().some(isAlive) && i < 50; i += 1) await new Promise((done) => setTimeout(done, 100));
  assert.deepEqual(pids().filter(isAlive), []);
});

test("процесс: не поднялся - сказано почему и что он успел написать", async () => {
  await assert.rejects(node('console.error("порт занят"); process.exit(3);', { ready: /готов/u }), /проба не поднялся: проба остановился, код 3\n.*порт занят/su);
  await assert.rejects(node(LIVE, { ready: async () => false, timeoutMs: 400 }), /за 0.4 с не стал готов/u);
  await assert.rejects(startProcess("нет-такой-программы"), /не поднялся: .*ENOENT/u);
});

test("временный каталог убирается, а с PROOFTEST_KEEP остаётся", () => {
  const { path, remove } = tempHome("prooftest-kit");
  writeFileSync(join(path, "файл"), "");
  process.env.PROOFTEST_KEEP = "1";
  try { remove(); } finally { delete process.env.PROOFTEST_KEEP; }
  assert.ok(existsSync(path));
  remove();
  assert.ok(!existsSync(path));
});

const talker = (answer) => defineProduct({
  rows: { "T-1": { when: "Спрашивают", then: "Отвечает верно", from: "проба" } }, timing: { pollMs: 1, seenMs: 10 }, request: async () => ({ status: 200, body: answer }),
  kinds: { person: { actor: true, create: () => {} }, phrase: { expects: signs(({ answer: said }) => said, { where: "в ответе", once: true }) } },
  actions: { ask: { params: { text: "text" }, makes: { kind: "phrase" }, request: () => ["POST", "/"], done: ({ body }, { made }) => { made.answer = body; } } },
});
const about = (then) => `row: T-1\ngiven:\n  anna: { is: person }\nwhen:\n  - { by: anna, do: ask, as: one, text: "ячейка 12, сколько весит?" }\nthen:\n  one: ${then}\nproves:\n  "Отвечает верно": one.says\n`;

test("признаки: есть, нет, лишний - регистр и «ё» не важны", async () => {
  const run = (answer, then) => repeat(about(then), talker(answer), {});
  assert.equal((await run("Весит ПЯТЬ, зелёная", '{ says: ["шесть", "пять"], hides: ["красн"] }')).verdict, "прошло");
  assert.match((await run("не знаю", '{ says: ["пять"] }')).reason, /в ответе нет ни одного из: пять; есть «не знаю»/u);
  assert.match((await run("пять, но зеленая", '{ says: ["пять"], hides: ["зелён"] }')).reason, /в ответе есть «зелён»/u);
});

test("признак из самого вопроса отклонён до запуска", () => {
  assert.match(check(about('{ says: ["ячейка 12"] }'), talker("")).errors[0].problem, /уже есть в самом сообщении/u);
  assert.equal(check(about('{ says: ["anna"] }'), talker("")).errors.length, 0, "имя участника - не текст вопроса");
});

test("httpRequest: форма и строка уходят как есть, остальное - JSON", async () => {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (part) => { body += part; }).on("end", () => res.end(JSON.stringify({ type: req.headers["content-type"], body })));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  try {
    const request = httpRequest({ base: `http://127.0.0.1:${server.address().port}` });
    const sent = async (body) => (await request({}, { method: "POST", path: "/", body })).body;
    assert.deepEqual(await sent({ a: 1 }), { type: "application/json", body: '{"a":1}' });
    assert.deepEqual(await sent(new URLSearchParams({ a: "1" })), { type: "application/x-www-form-urlencoded;charset=UTF-8", body: "a=1" });
    assert.equal((await sent("<a/>")).body, "<a/>");
  } finally { server.close(); }
});
