#!/usr/bin/env node
import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { blank } from "./blank.mjs";
import { check } from "./check.mjs";
import { cover } from "./cover.mjs";
import { prove } from "./prove.mjs";
import { suite } from "./suite.mjs";
import { words } from "./words.mjs";

const HELP = `prooftest <команда> [файлы] [--config prooftest.config.mjs]

  words [слово]     словарь продукта: что можно написать в тесте
  new <строка>      бланк теста для строки поведения
  check [файлы]     проверить тесты, не запуская
  run [файлы]       запустить; --jobs N разом (4), --times N раз всё подряд (1), --json
  cover [прогоны]   чего тесты не проверяют; прогоны - файлы, которые напечатал run --json
  prove [файлы]     по очереди не выполнять каждое действие: тест обязан покраснеть

Код выхода: 0 - всё прошло, 1 - есть «упало», «отклонён» или слепой тест, 2 - продукт проверить не удалось.
«Нестабильно» (порог взят, но бывает и падение) код не меняет.`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { config: { type: "string", default: "prooftest.config.mjs" }, jobs: { type: "string", default: "4" }, times: { type: "string", default: "1" }, json: { type: "boolean" }, help: { type: "boolean" } },
});
const [command, ...rest] = positionals;
const RED = ["упало", "отклонён"];
const GREEN = ["прошло", "нестабильно"];

async function load() {
  const path = resolve(values.config);
  const { default: product } = await import(pathToFileURL(path).href);
  return { product, dir: join(dirname(path), product.tests ?? "tests") };
}

function sources(dir, chosen = rest) {
  const files = chosen.length ? chosen.map((file) => resolve(file)) : readdirSync(dir).filter((name) => /\.ya?ml$/u.test(name)).sort().map((name) => join(dir, name));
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
    const files = Array.from({ length: Math.max(1, Number(values.times)) }, () => sources(dir)).flat();
    const rejected = (file) => { const { errors } = checked(file, product); return errors.length ? { verdict: "отклонён", errors } : null; };
    let results;
    try { results = await suite(files, product, { world, jobs: Number(values.jobs), rejected, done: values.json ? undefined : print }); } finally { await product.close?.(world); }
    console.log(values.json ? JSON.stringify(results, null, 2) : total(results));
    process.exitCode = results.some((one) => RED.includes(one.verdict)) ? 1 : results.every((one) => GREEN.includes(one.verdict)) ? 0 : 2;
  },
  cover: ({ product, dir }) => {
    const results = rest.length ? rest.flatMap((file) => JSON.parse(readFileSync(file, "utf8"))) : null;
    const report = cover(product, sources(dir, []).map((file) => file.source), results);
    if (values.json) return console.log(JSON.stringify(report, null, 2));
    const list = (title, lines) => { if (lines.length) console.log(`\n${title}`); for (const line of lines) console.log(`    ${line}`); };
    for (const { title, all, missing, accepted } of report.parts) {
      console.log(`${missing.length ? "✗" : "✓"} ${title}: проверено ${all - missing.length - accepted.length} из ${all}${accepted.length ? `, с причиной ${accepted.length}` : ""}`);
      for (const one of missing) console.log(`    ${one}`);
    }
    list("чем стенд отличается от настоящего (differs)", report.differs);
    list("пробелы в тестах (gap)", report.gaps);
    list("есть в прогоне, но нет в outcomes: список отстал от продукта", report.unlisted);
    list("accepted устарел: это уже проверяют или такого нет", report.stale);
    if (product.outcomes && !results) console.log(`\nисходы (${Object.keys(product.outcomes).join(", ")}) видны только по прогону: prooftest run --json > run.json, затем prooftest cover run.json`);
    return null;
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
function print(result) {
  const score = result.score && !result.reason ? `  ${result.score}` : "";
  console.log(`${mark(result.verdict)} ${result.verdict.padEnd(15)} ${result.test}  ${(result.ms / 1000).toFixed(1)} с${score}${result.reason ? `\n    ${result.reason}` : ""}`);
  explain(result);
}
const mark = (verdict) => (verdict === "прошло" ? "✓" : verdict === "нестабильно" ? "~" : RED.includes(verdict) ? "✗" : "?");
const total = (results) => `\nитого: ${Object.entries(Object.groupBy(results, (one) => one.verdict)).map(([verdict, list]) => `${verdict} ${list.length}`).join(", ")}`;

if (!commands[command] || values.help) {
  console.log(HELP);
  process.exitCode = values.help ? 0 : 1;
} else {
  try { await commands[command](await load()); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
