// Готовые куски описания продукта, которые иначе пишут заново в каждом.
const same = (text) => text.toLowerCase().replaceAll("ё", "е");
const short = (text) => `«${text.replace(/\s+/gu, " ").slice(0, 160)}»`;

/// Ожидание «да или нет»: holds(вещь, ctx) - верно ли, wrong - что сказать, если нет: строка или функция.
export const flag = (about, holds, wrong, rest = {}) => ({
  about, type: "flag", ...rest,
  judge: async (_, item, ctx) => ((await holds(item, ctx)) ? null : typeof wrong === "function" ? wrong(item, ctx) : wrong),
});

/// Пара ожиданий о свободном тексте: в нём есть хотя бы один из признаков, и ни одного из них нет.
/// textOf(вещь, ctx) отдаёт строку или список; where - где искали, names - как назвать ожидания у этой вещи.
export function signs(textOf, { names: [has, lacks] = ["says", "hides"], where = "в тексте", ...rest } = {}) {
  const look = async (want, item, ctx) => {
    const texts = [await textOf(item, ctx)].flat();
    const wanted = want.map((one) => ctx.fill(String(one)));
    return { texts, wanted, found: texts.flatMap((text) => wanted.filter((one) => same(text).includes(same(one))).map((one) => `«${one}»: ${short(text)}`)) };
  };
  return {
    [has]: {
      about: `${where} есть хотя бы один из признаков`, type: "signs", ...rest,
      judge: async (...args) => { const { texts, wanted, found } = await look(...args); return found.length ? null : `${where} нет ни одного из: ${wanted.join(", ")}; есть ${texts.map(short).join(", ") || "только пустота"}`; },
    },
    [lacks]: {
      about: `${where} нет ни одного из признаков`, type: "signs", ...rest, negative: true, against: has,
      judge: async (...args) => { const { found } = await look(...args); return found.length ? `${where} есть ${found[0]}` : null; },
    },
  };
}

/// Тип «признаки»: признак, который стоит уже в самом вопросе, ничего не доказывает - его просто повторят.
export function signsType(value, { at, fail, text, test, name, product }) {
  if (!Array.isArray(value) || !value.length) return fail(at, "нужен список признаков", 'например ["391"] или ["{fact.word}"]');
  value.forEach((one, i) => text(`${at}[${i}]`, String(one)));
  const step = test.when.find((one) => one.as === name) ?? {};
  const asked = Object.entries(product.actions[step.do]?.params ?? {}).filter(([key, type]) => type.startsWith("text") && step[key]).map(([key]) => same(String(step[key])));
  const said = value.find((one) => asked.some((text) => text.includes(same(String(one)))));
  return said ? fail(at, `признак «${said}» уже есть в самом сообщении`, "его повторят, ничего не зная: возьми то, чего в вопросе нет") : null;
}
