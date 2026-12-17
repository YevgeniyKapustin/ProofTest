// Может ли тест покраснеть: по очереди не выполняем каждое действие, будто продукт ответил «готово» и ничего не сделал.
// Тест обязан это заметить. Создание проверяет сам исполнитель (новое обязано дойти до всех), отказы и повторы - тоже.
import { check } from "./check.mjs";
import { run } from "./run.mjs";

export async function prove(source, product, open) {
  const attempt = async (skip) => {
    const world = await open();
    try { return await run(source, product, { world, skip }); } finally { await product.close?.(world); }
  };
  const base = await attempt(null);
  if (base.verdict !== "прошло") return { proven: false, blind: [`сначала тест должен пройти, а сейчас «${base.verdict}»: ${base.reason}`], base };
  const blind = [];
  for (const [i, step] of check(source, product).test.when.entries()) {
    const action = product.actions[step.do];
    if (step.refused || action.makes || action.checks) continue;
    const { verdict } = await attempt(i);
    if (verdict !== "упало") blind.push(`шаг ${i + 1} (${step.do}): продукт его не выполнил, а тест ответил «${verdict}». Проверь его последствие сразу: добавь шагу then`);
  }
  return { proven: !blind.length, blind, base };
}
