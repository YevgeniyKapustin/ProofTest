// Описание продукта «магазин»: тот же язык, но без HTTP, и проверяет он не видимость, а значения.
import { defineProduct, loadRows } from "prooftest";
import { Shop, ShopError } from "./shop.mjs";

// Чтения магазина по адресу, остальное - вызовы методов по имени.
const READS = { wallet: (shop, me) => shop.wallet(me), stock: (shop, _, id) => shop.stock(id), orders: (shop, me) => shop.orders(me), order: (shop, me, id) => shop.open(me, id) };
const equals = (name, read) => ({ type: "count", judge: async (want, item, ctx) => { const now = await read(item, ctx); return now === want ? null : `${name} ${now}, а не ${want}`; } });

export const shop = ({ bugs = [] } = {}) => defineProduct({
  rows: loadRows(new URL("./rows.yaml", import.meta.url)),
  open: () => new Shop(bugs),
  async request(actor, { method, path, body }, world) {
    const [what, id] = path.split("/");
    try {
      return { status: 200, body: method === "GET" ? READS[what](world, actor.id, id) : await world[method](...(body ?? [actor.id, id])) };
    } catch (error) {
      if (error instanceof ShopError) return { status: 400, body: { code: error.code } };
      throw error;
    }
  },
  refusal: (response) => response.body?.code,
  types: { status: ["new", "paid", "cancelled"] },

  kinds: {
    buyer: {
      actor: true,
      params: { money: "count" },
      async create(buyer, ctx) { buyer.id = (await ctx.must(buyer, ["join", "", [buyer.money]])).id; },
      expects: { money: { about: "остаток на счёте", ...equals("на счёте", async (buyer, ctx) => (await ctx.read(buyer, "wallet")).money) } },
      picture: async (buyer, me, ctx) => ({ "счёт": await ctx.read(me, "wallet"), "заказы": await ctx.read(me, "orders") }),
    },
    goods: {
      params: { by: "buyer", price: "count", left: "count" },
      audience: ["by"],
      async create(goods, ctx) { goods.id = (await ctx.must(goods.by, ["offer", "", [goods.price, goods.left]])).id; },
      expects: { left: { about: "остаток на складе", ...equals("на складе", async (goods, ctx) => (await ctx.read(goods.by, `stock/${goods.id}`)).left) } },
      picture: async (goods, me, ctx) => ({ "склад": await ctx.read(me, `stock/${goods.id}`) }),
    },
    order: {
      params: { by: "buyer", of: "goods" },
      audience: ["by"],
      async create(order, ctx) { order.id = (await ctx.must(order.by, ["order", "", [order.by.id, order.of.id]])).id; },
      places: {
        "мои заказы": async (order, me, ctx) => (await ctx.read(me, "orders")).some((one) => one.id === order.id),
        "сам заказ": async (order, me, ctx) => (await ctx.read(me, `order/${order.id}`, "unknown_order")) !== null,
      },
      expects: { status: { type: "status", judge: async (want, order, ctx) => { const { status } = await ctx.read(order.by, `order/${order.id}`); return status === want ? null : `заказ ${status}, а не ${want}`; } } },
    },
  },

  actions: {
    pay: { params: { what: "order" }, shows: { then: ["what", "status"] }, refusals: ["not_enough_money", "unknown_order"], request: (step) => ["pay", `order/${step.what.id}`] },
    cancel: { params: { what: "order" }, shows: { then: ["what", "status"] }, refusals: ["unknown_order"], request: (step) => ["cancel", `order/${step.what.id}`] },
    repeat: {
      about: "та же оплата ещё раз, ответ обязан быть прежним", params: { what: "order" }, checks: true,
      request: (step) => ["pay", `order/${step.what.id}`],
      done: (response, step, ctx, at) => { if (response.body.status !== "paid") ctx.fail(`${at}: повтор ответил ${response.text}`); },
    },
  },
});

export default shop({ bugs: (process.env.SHOP_BUGS ?? "").split(",").filter(Boolean) });
