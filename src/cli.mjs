#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { blank } from "./blank.mjs";
import { check } from "./check.mjs";
import { cover } from "./cover.mjs";
import { lastRun, longestFirst, rememberRun } from "./last.mjs";
import { prove } from "./prove.mjs";
import { explain, GREEN, junit, lines, RED, total } from "./report.mjs";
import { isAlone, suite } from "./suite.mjs";
import { words } from "./words.mjs";

const HELP = `prooftest <команда> [файлы] [--config prooftest.config.mjs]

  words [слово]     словарь продукта: что можно написать в тесте
  new <строка>      бланк теста для строки поведения
  check [файлы]     проверить тесты, не запуская
  run [файлы]       запустить; --jobs N разом (4), --times N раз всё подряд (1),
                    --failed - только то, что в прошлый раз не прошло, --json, --junit файл - отчёт для CI
  cover [прогоны]   чего тесты не проверяют; прогоны - файлы, которые напечатал run --json
  prove [файлы]     по очереди не выполнять каждое действие: тест обязан покраснеть;
                    дорого: тест гоняется заново на каждый шаг; --jobs N тестов разом (1); можно назвать строку: prove SHOP-01

Код выхода: 0 - всё прошло, 1 - есть «упало», «отклонён» или слепой тест, 2 - продукт проверить не удалось.
«Нестабильно» (порог взят, но бывает и падение) код не меняет.`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { config: { type: "string", default: "prooftest.config.mjs" }, jobs: { type: "string" }, times: { type: "string", default: "1" }, failed: { type: "boolean" }, json: { type: "boolean" }, junit: { type: "string" }, help: { type: "boolean" } },
});
const [command, ...rest] = positionals;
const say = (list) => { for (const line of list) console.log(line); };
// Прогон прервали: погасить продукт, а не бросить его работать.
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(130));

async function load() {
  const path = resolve(values.config);
  const { default: product } = await import(pathToFileURL(path).href);
  return { product, dir: join(dirname(path), product.tests ?? "tests") };
}

// Назвали строку (SHOP-01) - берём её тест и все его варианты: SHOP-01.yaml, SHOP-01.<вариант>.yaml.
function named(dir, file) {
  const exact = [file, join(dir, `${file}.yaml`)].find(existsSync);
  if (exact) return [exact];
  const variants = existsSync(dir) ? readdirSync(dir).filter((name) => name.startsWith(`${file}.`) && /\.ya?ml$/u.test(name)).sort().map((name) => join(dir, name)) : [];
  return variants.length ? variants : [file];
}

function sources(dir, chosen = rest) {
  const files = chosen.length ? chosen.flatMap((file) => named(dir, file)).map((file) => resolve(file)) : readdirSync(dir).filter((name) => /\.ya?ml$/u.test(name)).sort().map((name) => join(dir, name));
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

const commands = {
  words: ({ product }) => console.log(words(product, rest[0])),
  new: ({ product }) => process.stdout.write(blank(rest[0], product)),
  check: ({ product, dir }) => {
    for (const file of sources(dir)) {
      const result = checked(file, product);
      console.log(`${result.errors.length ? "✗ отклонён" : "✓ годен"}  ${file.name}`);
      say(explain(result));
      if (result.errors.length) process.exitCode = 1;
    }
  },
  run: async ({ product, dir }) => {
    const config = resolve(values.config);
    const known = lastRun(config);
    const chosen = longestFirst(sources(dir), known).filter((file) => !values.failed || known[file.name]?.verdict !== "прошло");
    if (!chosen.length) return console.log("в прошлый раз всё прошло, повторять нечего");
    const files = Array.from({ length: Math.max(1, Number(values.times)) }, () => chosen).flat();
    const rejected = (file) => { const { errors } = checked(file, product); return errors.length ? { verdict: "отклонён", errors } : null; };
    const world = await product.open?.();
    const start = performance.now();
    let results;
    try { results = await suite(files, product, { world, jobs: Number(values.jobs ?? product.jobs ?? 4), rejected, done: values.json ? undefined : (one) => say(lines(one)) }); } finally { await product.close?.(world); }
    rememberRun(config, results);
    if (values.junit) writeFileSync(values.junit, junit(results, product));
    console.log(values.json ? JSON.stringify(results, null, 2) : total(results, performance.now() - start));
    return process.exitCode = results.some((one) => RED.includes(one.verdict)) ? 1 : results.every((one) => GREEN.includes(one.verdict)) ? 0 : 2;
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
    const files = sources(dir);
    // По умолчанию по одному: каждая проверка поднимает продукт заново, и общий порт или каталог в open() сделал бы параллель опасной.
    const jobs = Math.max(1, Number(values.jobs ?? 1));
    const start = performance.now();
    const one = async ({ name, source }) => {
      const { proven, failing, blind } = await prove(source, product, async () => product.open?.(), (what) => console.error(`  … ${name}: ${what}`));
      console.log(`${proven ? "✓ каждое действие важно" : failing ? "✗ не проходит" : "✗ слеп"}  ${name}`);
      for (const line of blind) console.log(`    ${line}`);
      if (!proven) process.exitCode = 1;
    };
    // У каждой проверки свой экземпляр продукта, поэтому тесты идут разом. Тесты с alone - после всех и по одному.
    const alone = files.filter((file) => isAlone(file, product));
    const queue = files.filter((file) => !alone.includes(file));
    await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => { for (let next = queue.shift(); next; next = queue.shift()) await one(next); }));
    for (const file of alone) await one(file);
    console.error(`проверено ${files.length} за ${((performance.now() - start) / 1000).toFixed(0)} с`);
  },
};

if (!commands[command] || values.help) {
  console.log(HELP);
  process.exitCode = values.help ? 0 : 1;
} else {
  try { await commands[command](await load()); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
