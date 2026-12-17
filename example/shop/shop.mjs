// Учебный продукт без HTTP: обычный класс. Языку всё равно, как к продукту обращаются.
export const BUGS = [
  "pay-noop", "pay-takes-nothing", "pay-keeps-stock", "pay-wrong-price", "pay-twice", "pay-race", "pay-others-order",
  "refused-takes-money", "refused-takes-stock", "refused-marks-paid", "refused-wrong-code", "foreign-order-in-list", "foreign-order-opens", "cancel-noop", "cancel-keeps-money",
];

export class ShopError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export class Shop {
  #bugs;
  #next = 0;
  #money = new Map();
  #goods = new Map();
  #orders = new Map();
  constructor(bugs = []) { this.#bugs = new Set(bugs); }
  #has(bug) { return this.#bugs.has(bug); }
  #id(prefix) { return `${prefix}-${(this.#next += 1)}-${Math.random().toString(36).slice(2, 8)}`; }

  join(money) { const id = this.#id("client"); this.#money.set(id, money); return { id }; }
  offer(price, left) { const id = this.#id("goods"); this.#goods.set(id, { id, price, left }); return { id }; }
  order(client, goods) { const order = { id: this.#id("order"), client, goods, status: "new" }; this.#orders.set(order.id, order); return { id: order.id }; }
  wallet(client) { return { money: this.#money.get(client) }; }
  stock(goods) { return { ...this.#goods.get(goods) }; }
  orders(client) { return [...this.#orders.values()].filter((one) => one.client === client || this.#has("foreign-order-in-list")).map((one) => ({ ...one })); }
  open(client, id) { return { ...this.#own(client, id, "foreign-order-opens") }; }

  #own(client, id, bug) {
    const order = this.#orders.get(id);
    if (!order || (order.client !== client && !this.#has(bug))) throw new ShopError("unknown_order");
    return order;
  }

  async pay(client, id) {
    const order = this.#own(client, id, "pay-others-order");
    const goods = this.#goods.get(order.goods);
    if (order.status === "paid" && !this.#has("pay-twice")) return { status: "paid" };
    // Пока проверка ждёт, второе нажатие тоже видит неоплаченный заказ.
    if (this.#has("pay-race")) await new Promise((done) => setTimeout(done, 5));
    if (this.#has("pay-noop")) return { status: "paid" };
    if (this.#money.get(client) < goods.price) {
      if (this.#has("refused-takes-money")) this.#money.set(client, 0);
      if (this.#has("refused-takes-stock")) goods.left -= 1;
      if (this.#has("refused-marks-paid")) order.status = "paid";
      throw new ShopError(this.#has("refused-wrong-code") ? "payment_failed" : "not_enough_money");
    }
    if (!this.#has("pay-takes-nothing")) this.#money.set(client, this.#money.get(client) - goods.price - (this.#has("pay-wrong-price") ? 1 : 0));
    if (!this.#has("pay-keeps-stock")) goods.left -= 1;
    order.status = "paid";
    return { status: "paid" };
  }

  cancel(client, id) {
    const order = this.#own(client, id);
    if (this.#has("cancel-noop")) return { status: "cancelled" };
    const goods = this.#goods.get(order.goods);
    if (order.status === "paid") {
      if (!this.#has("cancel-keeps-money")) this.#money.set(client, this.#money.get(client) + goods.price);
      goods.left += 1;
    }
    order.status = "cancelled";
    return { status: "cancelled" };
  }
}
