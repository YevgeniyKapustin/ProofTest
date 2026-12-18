// Набор тестов: обычные идут разом, а те, что трогают весь стенд (действие с alone), - после всех и по одному.
import { check } from "./check.mjs";
import { repeat } from "./repeat.mjs";

export const isAlone = ({ source }, product) => check(source, product).test?.when?.some?.((step) => product.actions[step?.do]?.alone);

export async function suite(files, product, { world, jobs = 4, rejected = () => null, done = () => {} }) {
  const results = [];
  const all = async (list, slots) => {
    const pool = poolOf(slots);
    await Promise.all(list.map(async (file, place) => {
      const result = { test: file.name, ms: 0, ...(rejected(file) ?? (await repeat(file.source, product, { world }, { slot: (work) => pool(place, work) }))) };
      results.push(result);
      done(result);
    }));
  };
  const alone = files.filter((file) => isAlone(file, product));
  await all(files.filter((file) => !alone.includes(file)), Math.max(1, jobs));
  await all(alone, 1);
  return results;
}

// Разом идут попытки, а не тесты: у долгого теста они не ждут друг друга. Из ждущих первой идёт попытка того теста, что раньше в списке.
function poolOf(slots) {
  const waiting = [];
  let free = slots;
  const next = () => {
    if (!free || !waiting.length) return;
    const first = waiting.reduce((best, one) => (one.place < best.place ? one : best));
    waiting.splice(waiting.indexOf(first), 1);
    free -= 1;
    first.work().then(first.done, first.failed).finally(() => { free += 1; next(); });
  };
  return (place, work) => new Promise((done, failed) => { waiting.push({ place, work, done, failed }); next(); });
}
