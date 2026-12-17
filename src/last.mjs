// Память о прошлом прогоне: сколько шёл каждый тест и чем кончился. Лежит во временном каталоге системы, а не в проекте.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const place = (config) => join(tmpdir(), "prooftest", `${createHash("sha1").update(config).digest("hex")}.json`);

export function lastRun(config) {
  try { return JSON.parse(readFileSync(place(config), "utf8")); } catch { return {}; }
}

export function rememberRun(config, results) {
  const known = lastRun(config);
  for (const { test, verdict, ms, tries } of results) known[test] = { verdict, ms: tries ? Math.max(...tries.map((one) => one.ms)) : ms };
  mkdirSync(dirname(place(config)), { recursive: true });
  writeFileSync(place(config), JSON.stringify(known));
}

// Долгие тесты - первыми: иначе последний из них держит весь прогон. Незнакомый тест считаем долгим.
export const longestFirst = (files, known) => files.toSorted((a, b) => (known[b.name]?.ms ?? Infinity) - (known[a.name]?.ms ?? Infinity) || 0);
