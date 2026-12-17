#!/usr/bin/env node
import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { blank } from "./blank.mjs";
import { check } from "./check.mjs";
import { prove } from "./prove.mjs";
import { run } from "./run.mjs";
import { words } from "./words.mjs";

const HELP = `prooftest <команда> [файлы] [--config prooftest.config.mjs]

  words [слово]     словарь продукта: что можно написать в тесте
  new <строка>      бланк теста для строки поведения
  check [файлы]     проверить тесты, не запуская
  run [файлы]       запустить; --jobs N разом (4), --times N раз каждый (1), --json
  prove [файлы]     по очереди не выполнять каждое действие: тест обязан покраснеть

Код выхода: 0 - всё прошло, 1 - есть «упало», «отклонён» или слепой тест, 2 - продукт проверить не удалось.`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { config: { type: "string", default: "prooftest.config.mjs" }, jobs: { type: "string", default: "4" }, times: { type: "string", default: "1" }, json: { type: "boolean" }, help: { type: "boolean" } },
});
const [command, ...rest] = positionals;
const RED = ["упало", "отклонён"];

async function load() {
  const path = resolve(values.config);
  const { default: product } = await import(pathToFileURL(path).href);
  return { product, dir: join(dirname(path), product.tests ?? "tests") };
}

function sources(dir) {
  const files = rest.length ? rest.map((file) => resolve(file)) : readdirSync(dir).filter((name) => /\.ya?ml$/u.test(name)).sort().map((name) => join(dir, name));
  if (!files.length) throw new Error(`в ${dir} нет тестов`);
  return files.map((path) => ({ name: basename(path).replace(/\.ya?ml$/u, ""), source: readFileSync(path, "utf8") }));
}

// Имя файла начинается с номера строки: по нему тест находят.
function checked({ name, source }, product) {
  const result = check(source, product);
  const row = result.test?.row;
  if (!result.errors.length && name !== row && !name.startsWith(`${row}.`)) result.errors.push({ at: "имя файла", problem: `тест строки ${row} лежит в ${name}`, fix: `назови ${row}.yaml или ${row}.<вариант>.yaml` });
  return result;
}

const explain = ({ errors = [], notes = [] }) => [...errors.map((one) => `    ${one.at}: ${one.problem}\n      → ${one.fix}`), ...notes.map((note) => `    заметка: ${note}`)].forEach((line) => console.log(line));

const commands = {
  words: ({ product }) => console.log(words(product, rest[0])),
  new: ({ product }) => process.stdout.write(blank(rest[0], product)),
  check: ({ product, dir }) => {
    for (const file of sources(dir)) {
      const result = checked(file, product);
      console.log(`${result.errors.length ? "✗ отклонён" : "✓ годен"}  ${file.name}`);
      explain(result);
      if (result.errors.length) process.exitCode = 1;
    }
  },
  run: async ({ product, dir }) => {
    const world = await product.open?.();
    const queue = Array.from({ length: Math.max(1, Number(values.times)) }, () => sources(dir)).flat();
    const results = [];
    const work = async () => {
      for (let file = queue.shift(); file; file = queue.shift()) {
        const start = performance.now();
        const { errors } = checked(file, product);
        const result = { test: file.name, ...(errors.length ? { verdict: "отклонён", errors } : await run(file.source, product, { world })), ms: Math.round(performance.now() - start) };
        results.push(result);
        if (!values.json) { console.log(`${mark(result.verdict)} ${result.verdict.padEnd(15)} ${file.name}  ${(result.ms / 1000).toFixed(1)} с${result.reason ? `\n    ${result.reason}` : ""}`); explain(result); }
      }
    };
    try { await Promise.all(Array.from({ length: Math.max(1, Number(values.jobs)) }, work)); } finally { await product.close?.(world); }
    if (values.json) console.log(JSON.stringify(results, null, 2));
    process.exitCode = results.some((one) => RED.includes(one.verdict)) ? 1 : results.some((one) => one.verdict !== "прошло") ? 2 : 0;
  },
  prove: async ({ product, dir }) => {
    for (const { name, source } of sources(dir)) {
      const { proven, blind } = await prove(source, product, async () => product.open?.());
      console.log(`${proven ? "✓ каждое действие важно" : "✗ слеп"}  ${name}`);
      for (const one of blind) console.log(`    ${one}`);
      if (!proven) process.exitCode = 1;
    }
  },
};
const mark = (verdict) => (verdict === "прошло" ? "✓" : RED.includes(verdict) ? "✗" : "?");

if (!commands[command] || values.help) {
  console.log(HELP);
  process.exitCode = values.help ? 0 : 1;
} else {
  try { await commands[command](await load()); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
