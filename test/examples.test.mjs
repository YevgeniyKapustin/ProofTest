// Язык целиком: тесты примеров молчат на исправном продукте и замечают каждый подложенный баг.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BUGS as CHAT_BUGS } from "../example/chat/server.mjs";
import { chat } from "../example/chat/prooftest.config.mjs";
import { BUGS as SHOP_BUGS } from "../example/shop/shop.mjs";
import { shop } from "../example/shop/prooftest.config.mjs";
import { prove } from "../src/prove.mjs";
import { once, quick, testsOf } from "./helpers.mjs";

for (const [name, make, bugs] of [["chat", chat, CHAT_BUGS], ["shop", shop, SHOP_BUGS]]) {
  const tests = testsOf(name);
  const verdicts = (product) => Promise.all(Object.entries(tests).map(async ([row, source]) => [row, await once(source, quick(product))]));

  test(`${name}: исправный продукт проходит, после тестов ничего не осталось`, async () => {
    for (const [row, { verdict, reason, left }] of await verdicts(make())) {
      assert.equal(verdict, "прошло", `${row}: ${reason}`);
      assert.deepEqual(left, []);
    }
  });

  test(`${name}: ни один тест не слеп`, async () => {
    for (const [row, source] of Object.entries(tests)) {
      const product = quick(make());
      assert.deepEqual((await prove(source, product, () => product.open())).blind, [], row);
    }
  });

  for (const bug of bugs)
    test(`${name}: баг ${bug} замечен`, async () => {
      const results = await verdicts(make({ bugs: [bug] }));
      assert.ok(results.some(([, { verdict }]) => verdict === "упало"), JSON.stringify(results.map(([row, one]) => [row, one.verdict, one.reason])));
    });
}

test("chat: сообщения доходят с задержкой - это не падение", async () => {
  const product = { ...chat({ lagMs: 60 }), timing: { pollMs: 10, seenMs: 2000 } };
  for (const [row, source] of Object.entries(testsOf("chat"))) {
    const { verdict, reason } = await once(source, product);
    assert.equal(verdict, "прошло", `${row}: ${reason}`);
  }
});
