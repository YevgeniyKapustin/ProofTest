// Порог. Модель отвечает по-разному, поэтому один прогон ничего не доказывает: need «2 из 3» повторяет тест и даёт один итог.
// Порог решает, останавливать ли выпуск. Само падение он не прячет: для этого есть итог «нестабильно».
import { check } from "./check.mjs";
import { needOf } from "./product.mjs";
import { run } from "./run.mjs";

const isEmpty = ({ verdict }) => verdict !== "прошло" && verdict !== "упало";

// Попытки, без которых порога не взять, идут разом, а лишних нет: каждая стоит времени и денег.
// Попытка, которая о продукте ничего не сказала (стенд, условие не создалось), в счёт не идёт. Второй такой хватит, чтобы остановиться.
export async function repeat(source, product, options, { attempt = () => run(source, product, options), slot = (work) => work() } = {}) {
  const { errors, test } = check(source, product);
  if (errors.length) return attempt();
  const { need, of } = needOf(product.rows[test.row], product);
  const tries = [];
  const count = (verdict) => tries.filter((one) => one.verdict === verdict).length;
  const lost = () => count("упало") > of - need || tries.filter(isEmpty).length > 1;
  const one = () => slot(async () => {
    if (lost()) return;
    const start = performance.now();
    const result = await attempt();
    tries.push({ ...result, ms: Math.round(performance.now() - start) });
  });
  while (!lost() && count("прошло") < need) await Promise.all(Array.from({ length: need - count("прошло") }, one));
  return tries.length === 1 ? tries[0] : verdictOf(tries, count, { need, of });
}

// Красный - когда падений столько, что порог уже не взять. Если не хватило из-за стенда, о продукте это ничего не говорит.
function verdictOf(tries, count, { need, of }) {
  const bad = tries.find((one) => one.verdict === "упало");
  const empty = tries.filter(isEmpty);
  const enough = count("прошло") >= need;
  const base = enough ? (bad ?? tries.find((one) => one.verdict === "прошло")) : count("упало") > of - need ? bad : empty[0];
  const score = `прошло ${count("прошло")} из ${tries.length - empty.length}, нужно ${need} из ${of}${empty.length ? `; впустую ${empty.length}: ${empty[0].verdict}` : ""}`;
  return {
    ...base, ...(enough && bad ? { verdict: "нестабильно" } : {}), score, ...(base.reason ? { reason: `${base.reason} (${score})` } : {}),
    ms: tries.reduce((sum, one) => sum + one.ms, 0),
    tries: tries.map(({ verdict, reason, evidence, calls, journal, ms }) => ({ verdict, reason, evidence, calls, journal, ms })),
  };
}
