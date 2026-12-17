// Набор тестов: обычные идут разом, а те, что трогают весь стенд (действие с alone), - после всех и по одному.
import { check } from "./check.mjs";
import { repeat } from "./repeat.mjs";

const isAlone = ({ source }, product) => check(source, product).test?.when?.some?.((step) => product.actions[step?.do]?.alone);

export async function suite(files, product, { world, jobs = 4, rejected = () => null, done = () => {} }) {
  const results = [];
  const one = async (file) => {
    const start = performance.now();
    const result = { test: file.name, ...(rejected(file) ?? (await repeat(file.source, product, { world }))) };
    result.ms = Math.round(performance.now() - start);
    results.push(result);
    done(result);
  };
  const alone = files.filter((file) => isAlone(file, product));
  const queue = files.filter((file) => !alone.includes(file));
  const work = async () => { for (let file = queue.shift(); file; file = queue.shift()) await one(file); };
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, work));
  for (const file of alone) await one(file);
  return results;
}
