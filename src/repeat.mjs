// Порог. Модель отвечает по-разному, поэтому один прогон ничего не доказывает: need «2 из 3» повторяет тест и даёт один итог.
// Порог решает, останавливать ли выпуск. Само падение он не прячет: для этого есть итог «нестабильно».
import { needOf } from "./product.mjs";
import { run } from "./run.mjs";

// Останавливаемся, как только итог ясен: каждая попытка стоит времени и денег.
export async function repeat(source, product, options, attempt = () => run(source, product, options)) {
  const tries = [];
  const count = (verdict) => tries.filter((one) => one.verdict === verdict).length;
  let limit = null;
  do {
    const result = await attempt();
    if (result.verdict === "отклонён") return result;
    limit ??= needOf(product.rows[result.row], product);
    tries.push(result);
  } while (count("прошло") < limit.need && limit.of - tries.length + count("прошло") >= limit.need);
  if (limit.of === 1) return tries[0];
  return verdictOf(tries, count, limit);
}

// Красный - когда падений столько, что порог уже не взять. Если не хватило из-за стенда, о продукте это ничего не говорит.
function verdictOf(tries, count, { need, of }) {
  const bad = tries.find((one) => one.verdict === "упало");
  const enough = count("прошло") >= need;
  const base = enough ? (bad ?? tries.find((one) => one.verdict === "прошло")) : of - count("упало") < need ? bad : tries.find((one) => !["прошло", "упало"].includes(one.verdict));
  const score = `прошло ${count("прошло")} из ${tries.length}, нужно ${need} из ${of}`;
  return { ...base, ...(enough && bad ? { verdict: "нестабильно" } : {}), score, ...(base.reason ? { reason: `${base.reason} (${score})` } : {}), tries: tries.map(({ verdict, reason, evidence }) => ({ verdict, reason, evidence })) };
}
