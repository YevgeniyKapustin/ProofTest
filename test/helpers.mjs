import { readdirSync, readFileSync } from "node:fs";
import { run } from "../src/run.mjs";

export function testsOf(name) {
  const dir = new URL(`../example/${name}/tests/`, import.meta.url);
  return Object.fromEntries(readdirSync(dir).map((file) => [file.replace(".yaml", ""), readFileSync(new URL(file, dir), "utf8")]));
}

// Один тест на своём экземпляре продукта.
export async function once(source, product, options) {
  const world = await product.open();
  try { return await run(source, product, { world, ...options }); } finally { await product.close?.(world); }
}
export const quick = (product) => ({ ...product, timing: { pollMs: 2, seenMs: 250 } });
