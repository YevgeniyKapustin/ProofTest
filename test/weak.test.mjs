// Слабые тесты: каждый портит годный тест чата в одном месте. Язык обязан отклонить его до запуска и назвать именно эту причину.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chat } from "../example/chat/prooftest.config.mjs";
import { check } from "../src/check.mjs";
import { testsOf } from "./helpers.mjs";

const { "CHAT-01": kick, "CHAT-03": deny } = testsOf("chat");
const product = chat();
const swap = (source, ...pairs) => pairs.reduce((text, [was, now]) => {
  assert.ok(text.includes(was), `в исходном тесте нет «${was}»`);
  return text.replace(was, () => now);
}, source);

const WEAK = [
  ["потеря не проверена", /не проверено/u, swap(kick, ["loses: [room, hello], ", ""])],
  ["проверена комната, но не переписка в ней", /что внутри, ничего не сказано/u, swap(kick, ["loses: [room, hello]", "loses: [room]"], ["never: [later]", "never: []"])],
  ["не видно никому: вдруг сломалось у всех", /не видит никто/u, swap(kick, ["sees: [room, hello, later]", "sees: [later]"])],
  ["про второго участника забыли", /про boris ничего не сказано/u, swap(deny, ["  boris: { sees: [room, hello] }\n", ""])],
  ["отказ без успешного образца", /успешного «send»/u, swap(deny, ["  hello: { is: message, by: boris, in: room }\n", ""], ["anna:  { sees: [room, hello] }", "anna:  { sees: [room] }"], ["boris: { sees: [room, hello] }", "boris: { sees: [room] }"])],
  ["код отказа не тот, что в требовании", /а такого шага нет/u, swap(deny, ["refused: blocked", "refused: unknown_room"])],
  ["выдуманный код отказа", /нет отказа «no_access»/u, swap(deny, ["refused: blocked", "refused: no_access"])],
  ["часть требования не проверена", /осталось без проверки/u, swap(kick, ['  "у остальных всё на месте": owner.sees\n', ""])],
  ["отрицание «доказано» тем, что что-то видно", /это отрицание/u, swap(kick, ['"написать в неё он не может": when.2', '"написать в неё он не может": owner.sees'])],
  ["слова требования пересказаны", /в строке нет слов/u, swap(kick, ['"у остальных всё на месте"', '"остальные всё видят"'])],
  ["пробел без причины", /нет причины/u, `${swap(kick, ['  "у остальных всё на месте": owner.sees\n', ""])}gap:\n  "у остальных всё на месте": потом\n`],
  ["выдуманное действие", /неизвестное действие «kick»/u, swap(kick, ["do: remove", "do: kick"])],
  ["пауза вместо события", /неизвестное действие «sleep»/u, swap(kick, ["then:\n", "  - { by: owner, do: sleep }\nthen:\n"])],
  ["отключённый тест", /неизвестный раздел «skip»/u, `${kick}skip: потом\n`],
  ["пропуск в бланке", /не заполнен/u, swap(kick, ["members: [owner]", "members: [???]"])],
];

test("исходные тесты годны", () => { for (const source of [kick, deny]) assert.deepEqual(check(source, product).errors, []); });
for (const [name, reason, source] of WEAK)
  test(`слабый тест отклонён: ${name}`, () => {
    const { errors } = check(source, product);
    assert.ok(errors.some(({ problem, fix }) => reason.test(problem) && fix), JSON.stringify(errors));
  });
