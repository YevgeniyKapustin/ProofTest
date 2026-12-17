// Покрытие: список того, чего тесты не проверяют.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chat } from "../example/chat/prooftest.config.mjs";
import { shop } from "../example/shop/prooftest.config.mjs";
import { check } from "../src/check.mjs";
import { cover } from "../src/cover.mjs";
import { defineProduct } from "../src/product.mjs";
import { testsOf } from "./helpers.mjs";

const missing = (report) => Object.fromEntries(report.parts.map((part) => [part.title, part.missing]));
const all = Object.values(testsOf("chat"));
const less = (row) => Object.entries(testsOf("chat")).filter(([name]) => name !== row).map(([, source]) => source);
const OUTCOMES = { "ответы": { all: ["sent", "refused", "lost"], of: (one) => one.outcome } };
const ran = (...names) => names.map((outcome) => ({ verdict: "прошло", evidence: [{ outcome }] }));

test("полный набор: всё использовано, непроверенные отказы названы", () => {
  const { "отказы": refusals, ...rest } = missing(cover(chat(), all));
  assert.deepEqual(rest, { "требования": [], "действия": [], "участники и вещи": [], "ожидания": [] });
  assert.ok(refusals.includes("delete: owner_only") && !refusals.includes("send: blocked"));
});

test("убрали тест - видно и требование, и действие, и отказ, которые никто не проверяет", () => {
  const found = missing(cover(chat(), less("CHAT-03")));
  assert.deepEqual(found["требования"], ["CHAT-03"]);
  assert.deepEqual(found["действия"], ["block"]);
  assert.ok(found["отказы"].includes("send: blocked"));
});

test("подготовка данных и проверка сразу после шага тоже считаются", () => {
  assert.ok(!missing(cover(chat(), [testsOf("chat")["CHAT-03"]]))["действия"].includes("send"), "сообщение в given создано действием send");
  const early = testsOf("shop")["SHOP-03"].replace(/then: \{ anna: \{ money: 70 \} \}/u, "then: { anna: { money: 70 }, tea: { left: 4 } }").replace(/^  tea:  \{ left: 4 \}\n/mu, "").replace("tea.left", "when.1");
  assert.deepEqual(check(early, shop()).errors, []);
  assert.ok(!missing(cover(shop(), [early]))["ожидания"].includes("goods.left"));
});

test("отклонённый тест ничего не покрывает", () => {
  const broken = testsOf("chat")["CHAT-03"].replace("refused: blocked", "refused: no_such_code");
  assert.deepEqual(missing(cover(chat(), [...less("CHAT-03"), broken]))["требования"], ["CHAT-03"]);
});

test("у строки с вариантами каждый вариант считается отдельно, снятая строка не считается", () => {
  const rows = { ...chat().rows, "CHAT-01": { ...chat().rows["CHAT-01"], variants: ["сам", "владелец"] }, "CHAT-09": { when: "-", then: "-", retired: true } };
  const sources = [...less("CHAT-01"), testsOf("chat")["CHAT-01"].replace("row: CHAT-01", "row: CHAT-01\nvariant: сам")];
  assert.deepEqual(missing(cover({ ...chat(), rows }, sources))["требования"], ["CHAT-01.владелец"]);
});

test("исходы берутся из прогона, в том числе из неудачных попыток", () => {
  const product = defineProduct({ ...shop(), kinds: shopKinds(), outcomes: OUTCOMES });
  assert.equal(missing(cover(product, []))["ответы"], undefined);
  const results = [...ran("sent"), { verdict: "прошло", tries: [{ evidence: [{ outcome: "refused" }] }, { evidence: [{}] }] }];
  assert.deepEqual(missing(cover(product, [], results))["ответы"], ["lost"]);
});

test("исход, которого нет в списке, назван: список отстал от продукта", () => {
  const product = defineProduct({ ...shop(), kinds: shopKinds(), outcomes: OUTCOMES });
  assert.deepEqual(cover(product, [], ran("sent", "queued")).unlisted, ["ответы: queued"]);
});

test("принятое с причиной не мешает, а устаревшая причина названа", () => {
  const accepted = { lost: "случается только при обрыве связи, на стенде его нет", refused: "раньше не умели вызвать этот отказ" };
  const product = defineProduct({ ...shop(), kinds: shopKinds(), outcomes: OUTCOMES, accepted });
  const report = cover(product, [], ran("sent", "refused"));
  const part = report.parts.find((one) => one.title === "ответы");
  assert.deepEqual([part.missing, part.accepted, report.stale], [[], ["lost"], ["refused"]]);
  assert.deepEqual(cover(product, []).stale, [], "без прогона об исходах судить рано");
  assert.throws(() => defineProduct({ ...shop(), kinds: shopKinds(), accepted: { lost: "потом" } }), /напиши причину/u);
});

// defineProduct добавляет вид secret сам, поэтому повторно его не передаём.
function shopKinds() {
  const { secret, ...kinds } = shop().kinds;
  return kinds;
}

test("отличия стенда от настоящего названы вместе с непроверенным", () => {
  assert.deepEqual(cover({ ...chat(), differs: { "оплата ненастоящая": "отказ банка тесты не увидят" } }, all).differs, ["оплата ненастоящая - отказ банка тесты не увидят"]);
});
