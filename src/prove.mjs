// Может ли тест покраснеть: по очереди не выполняем каждое действие, будто продукт ответил «готово» и ничего не сделал.
// Тест обязан это заметить. Создание проверяет сам исполнитель (новое обязано дойти до всех), отказы, повторы и условия (happened) - тоже.
import { check } from "./check.mjs";
import { groups, run } from "./run.mjs";

// progress(строка) - что сейчас идёт: проверка долгая, по числу шагов раз прогоняет тест целиком.
export async function prove(source, product, open, progress = () => {}) {
  const attempt = async (skip) => {
    const world = await open();
    try { return await run(source, product, { world, skip }); } finally { await product.close?.(world); }
  };
  const base = await attempt(new Set());
  if (base.verdict !== "прошло") return { proven: false, failing: true, blind: [`тест не проходит: «${base.verdict}»${base.reason ? `, ${base.reason}` : ""}. Сначала почини его: prooftest run`], base };
  const blind = [];
  const { when } = check(source, product).test;
  progress("тест прошёл, пропускаю шаги по одному");
  for (const [i, step] of when.entries()) {
    const action = product.actions[step.do];
    // Два одинаковых действия разом и должны дать одно последствие, поэтому не выполняем сразу оба.
    const twins = groups(when).find((group) => group.some((one) => one.i === i)).filter((one) => one.step.do === step.do).map((one) => one.i);
    if (twins[0] !== i) continue;
    if (step.refused || action.makes || action.checks || action.happened) continue;
    progress(`без шага ${i + 1} из ${when.length} (${step.do})`);
    const { verdict } = await attempt(new Set(twins));
    if (verdict !== "упало") blind.push(`шаг ${i + 1} (${step.do}): продукт его не выполнил, а тест ответил «${verdict}». Проверь его последствие сразу: добавь шагу then`);
  }
  return { proven: !blind.length, blind, base };
}
