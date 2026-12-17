// Описание продукта «чат»: словарь языка и то, как каждое слово выполняется по HTTP.
// Посмотреть, как тесты ловят баг: CHAT_BUGS=feed-open-removed npx prooftest run --config example/chat/prooftest.config.mjs
import { defineProduct, httpRequest, loadRows } from "prooftest";
import { startChat } from "./server.mjs";

const holds = (body, message) => Boolean(body?.messages.some((one) => one.text.includes(message.marker)));

export const chat = (options) => defineProduct({
  rows: loadRows(new URL("./rows.yaml", import.meta.url)),
  open: () => startChat(options),
  close: (world) => world.close(),
  request: httpRequest({ base: (world) => world.base, headers: (actor) => (actor.token ? { authorization: `Bearer ${actor.token}` } : {}) }),
  refusal: (response) => response.body?.code,

  kinds: {
    user: {
      actor: true,
      async create(user, ctx) { Object.assign(user, await ctx.must(user, ["POST", "/people"], 201)); },
    },
    room: {
      params: { by: "user", with: "[user]?" },
      audience: ["by", "with"],
      private: ["title"],
      draft: (room, ctx) => { room.title = ctx.unique("Комната "); },
      async create(room, ctx) { room.id = (await ctx.must(room.by, ["POST", "/rooms", { title: room.title, with: (room.with ?? []).map((user) => user.id) }], 201)).id; },
      remove: (room, ctx) => ctx.must(room.by, ["DELETE", `/rooms/${room.id}`], 204),
      places: {
        "список комнат": async (room, user, ctx) => (await ctx.read(user, "/rooms")).rooms.some((one) => one.id === room.id),
        "сама комната": async (room, user, ctx) => (await ctx.read(user, `/rooms/${room.id}`, "unknown_room")) !== null,
      },
      expects: {
        members: {
          about: "точный состав", type: "[user]", negative: true,
          async judge(want, room, ctx) {
            const { members } = await ctx.read(room.by, `/rooms/${room.id}`);
            return members.toSorted().join() === want.map((user) => user.id).toSorted().join() ? null : `в комнате людей ${members.length}, а не ${want.length}, или они не те`;
          },
        },
        webhook: {
          about: "вебхук включён", type: "flag",
          judge: async (_, room, ctx) => ((await ctx.read(room.by, `/rooms/${room.id}`)).webhook ? null : "вебхук не включён"),
        },
      },
      // Что обязано остаться прежним после любого отказа.
      async picture(room, user, ctx) {
        const { unread } = (await ctx.read(user, "/rooms")).rooms.find((one) => one.id === room.id);
        return { "переписка": (await ctx.read(user, `/rooms/${room.id}/messages`)).messages, "состав": (await ctx.read(user, `/rooms/${room.id}`)).members, "непрочитанные": unread };
      },
    },
    message: {
      params: { by: "user", in: "room" },
      madeBy: "send",
      arrives: "переписка",
      private: ["marker"],
      draft: (message, ctx) => { message.marker = ctx.unique("m"); },
      places: {
        "переписка": async (message, user, ctx) => holds(await ctx.read(user, `/rooms/${message.in.id}/messages`, "unknown_room"), message),
        "поиск": async (message, user, ctx) => holds(await ctx.read(user, `/search?q=${message.marker}`), message),
      },
    },
  },

  actions: {
    send: {
      params: { to: "room" }, makes: { kind: "message", in: "to" }, refusals: ["unknown_room", "blocked"], ok: 201,
      request: (step) => ["POST", `/rooms/${step.to.id}/messages`, { text: `Проверка ${step.made.marker}` }],
      done: (response, step) => { step.made.id = response.body.id; },
    },
    remove: {
      params: { who: "user", from: "room" }, takes: ["who", "from"], refusals: ["unknown_room", "owner_only"], ok: 204,
      request: (step) => ["DELETE", `/rooms/${step.from.id}/members/${step.who.id}`],
    },
    invite: {
      params: { who: "user", to: "room" }, gives: ["who", "to"], refusals: ["unknown_room", "owner_only"], ok: 201,
      request: (step) => ["POST", `/rooms/${step.to.id}/members`, { person: step.who.id }],
    },
    delete: {
      params: { what: "room" }, ends: "what", refusals: ["unknown_room", "owner_only"], ok: 204,
      request: (step) => ["DELETE", `/rooms/${step.what.id}`],
    },
    block: {
      about: "заблокированный не может писать в комнату на двоих", params: { who: "user" }, shows: { refusal: true }, ok: 204,
      request: (step) => ["PUT", `/blocks/${step.who.id}`],
    },
    connect: {
      about: "подключить вебхук", params: { to: "room", key: "secret" }, shows: { then: ["to", "webhook"] }, refusals: ["owner_only"], ok: 204,
      request: (step) => ["PUT", `/rooms/${step.to.id}/webhook`, { key: step.key.value }],
    },
  },
});

export default chat({ bugs: (process.env.CHAT_BUGS ?? "").split(",").filter(Boolean) });
