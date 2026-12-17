// Второй проход: способен ли тест что-то доказать. Имена и типы уже верны.
import { listOf, SIGHT } from "./check-shape.mjs";

export function strength(c) {
  const seen = Object.fromEntries(SIGHT.map((key) => [key, new Map()]));
  for (const [user, want] of Object.entries(c.test.then))
    for (const key of SIGHT) for (const item of listOf(want[key])) seen[key].set(item, (seen[key].get(item) ?? new Set()).add(user));
  hiddenItems(c, seen);
  for (const [i, step] of c.test.when.entries()) if (!step.refused) consequence(c, seen, step, i);
  refusals(c);
  opposites(c);
  everyone(c);
}

// «Молчит», «нет», «ноль» пройдут и на мёртвом продукте, если рядом никто не показал обратное.
function opposites({ test, product, names, fail }) {
  const wants = [test.then, ...test.when.map((step) => step.then ?? {})].flatMap((then) => Object.entries(then));
  for (const [name, want] of wants)
    for (const key of Object.keys(want)) {
      const { kind } = names.get(name);
      const against = [product.kinds[kind].expects?.[key]?.against ?? []].flat(); // Хватит любого из них.
      if (against.length && !wants.some(([other, one]) => names.get(other).kind === kind && against.some((good) => one[good] !== undefined)))
        fail(`then.${name}.${key}`, `${key} пройдёт и на продукте, который вообще не работает`, `добавь рядом ${kind} с ${against.join(" или ")}`);
    }
}

const first = (users) => [...users][0];

// «Не видит» без того, кто видит, пройдёт и на пустой системе.
function hiddenItems({ test, product, names, kindOf, fail }, seen) {
  const ended = new Set(test.when.filter((step) => !step.refused).map((step) => step[product.actions[step.do].ends]));
  for (const [item, users] of seen.never) if (!seen.sees.get(item)) fail(`then.${first(users)}.never`, `«${item}» не видит никто`, "добавь того, кто его видит (sees): иначе тест пройдёт и на пустой системе");
  for (const [item, users] of seen.loses) {
    const at = `then.${first(users)}.loses`;
    if (!ended.has(item) && !ended.has(names.get(item).in) && !seen.sees.get(item)) fail(at, `«${item}» после теста не видит никто`, "добавь того, у кого оно осталось (sees): вдруг сломалось у всех");
    if (names.get(item).step === test.when.length - 1) fail(at, `«${item}» создан последним шагом, терять его некому`, "возможно, нужно never");
  }
  const holds = new Set(Object.values(product.kinds).filter((kind) => kind.places && kind.params?.in).map((kind) => kind.params.in));
  const isContainer = (item) => holds.has(kindOf(item)) || holds.has(product.kinds[kindOf(item)].family);
  for (const key of ["loses", "never"])
    for (const [item, users] of seen[key]) {
      if (!isContainer(item)) continue;
      const inside = [...names].filter(([, one]) => one.in === item && product.kinds[one.kind].places).map(([name]) => name);
      for (const user of users)
        if (!inside.some((name) => seen.loses.get(name)?.has(user) || seen.never.get(name)?.has(user)))
          fail(`then.${user}.${key}`, `«${item}» скрыта, а про то, что внутри, ничего не сказано`, "создай что-нибудь внутри и добавь его сюда же: сама она может пропасть, а содержимое остаться видным");
    }
}

// Последствие каждого действия обязано быть в then.
function consequence({ test, product, fail }, seen, step, i) {
  const at = `when[${i + 1}]`;
  const action = product.actions[step.do];
  const later = test.when.slice(i + 1);
  const mentioned = (name) => test.then[name] || test.when.some((one) => one.then?.[name]) || SIGHT.some((key) => seen[key].has(name));
  if (action.makes && !mentioned(step.as) && !later.some((next) => Object.values(next).includes(step.as))) fail(at, `«${step.as}» создан, но не проверен`, "укажи его в then");
  if (action.takes) {
    const [who, what] = action.takes.map((key) => step[key]);
    const returned = later.some((next) => { const gives = product.actions[next.do].gives; return gives && next[gives[0]] === who && next[gives[1]] === what; });
    if (!returned && !seen.loses.get(what)?.has(who)) fail(at, `${who} теряет «${what}», но это не проверено`, `добавь then.${who}.loses: [${what}, ...]`);
  }
  if (action.gives) {
    const [who, what] = action.gives.map((key) => step[key]);
    if (!seen.sees.get(what)?.has(who) && !seen.loses.get(what)?.has(who)) fail(at, `${who} получает «${what}», но это не проверено`, `добавь then.${who}.sees: [${what}, ...]`);
  }
  if (action.ends && !seen.loses.get(step[action.ends])) fail(at, `«${step[action.ends]}» больше нет, но никто её не теряет`, "добавь loses");
  if (action.shows) shows(test, fail, action.shows, step, at, later);
}

function shows(test, fail, where, step, at, later) {
  if (where.refusal && !later.some((next) => next.refused)) fail(at, `${step.do} ни на что не влияет в тесте`, "добавь следом шаг с refused");
  if (where.step && !later.some((next) => where.step.includes(next.do) && !next.refused)) fail(at, `${step.do} ни на что не влияет в тесте`, `добавь следом ${where.step.join(" или ")}`);
  if (where.then) {
    const [key, ...good] = where.then; // Хватит любого из них.
    const proven = [test.then, step.then].some((then) => good.some((one) => then?.[step[key]]?.[one] !== undefined));
    if (!proven) fail(at, `последствие ${step.do} не проверено`, `добавь then.${step[key]}.${good.join(" или ")}`);
  }
}

// Рядом с отказом нужен такой же успех: вдруг продукт отказывает всем.
function refusals({ test, product, fail }) {
  const done = new Set(test.when.filter((step) => !step.refused).map((step) => step.do));
  for (const item of Object.values(test.given)) {
    const kind = product.kinds[item.is];
    for (const name of [kind.madeBy, ...(kind.uses?.(item) ?? [])]) if (name) done.add(name);
  }
  for (const [i, step] of test.when.entries())
    if (step.refused && !done.has(step.do)) fail(`when[${i + 1}]`, `отказ есть, а успешного «${step.do}» в тесте нет`, "пусть кто-то сделает то же самое успешно: вдруг продукт отказывает всем");
}

function everyone({ test, product, names, fail }) {
  const anythingToSee = Object.values(product.kinds).some((kind) => kind.places);
  const actors = [...names].filter(([, { kind }]) => product.kinds[kind].actor && (anythingToSee || product.kinds[kind].expects)).map(([name]) => name);
  if (actors.length > 1) for (const name of actors) if (!test.then[name]) fail("then", `про ${name} ничего не сказано`, "у каждого участника должно быть ожидание: что он видит, потерял или не видел");
}
