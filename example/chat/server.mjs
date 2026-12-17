// Учебный продукт: чат с настоящим HTTP. В него можно подложить баги и посмотреть, какие тесты их заметят.
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

export const BUGS = [
  "remove-noop", "list-keeps-removed", "feed-open-removed", "search-open-removed", "remove-drops-everyone",
  "refusal-names-room", "refused-but-stored", "refused-wrong-code", "delete-noop", "delete-keeps-search",
  "block-noop", "block-bumps-unread", "join-shows-old", "join-finds-old", "join-hides-new", "key-in-room", "key-in-list", "key-not-saved",
];

export async function startChat({ bugs = [], lagMs = 0 } = {}) {
  const has = (bug) => bugs.includes(bug);
  const people = new Map();
  const rooms = new Map();
  const blocks = new Set();
  let clock = 0;
  const no = (status, code, extra) => ({ status, body: { code, ...extra } });
  const unknown = (room) => no(404, "unknown_room", room && has("refusal-names-room") ? { title: room.title } : {});

  // Чужое сообщение доходит с задержкой lagMs, как в настоящем продукте.
  const arrived = (message, me) => message.author === me || Date.now() - message.at >= lagMs;
  function visible(room, me, where) {
    const member = room.members.get(me);
    if (!member) return has(`${where}-open-removed`) && room.former.has(me) ? room.messages : [];
    const old = (message) => message.seq < member.since;
    const leak = (has("join-shows-old") && where === "feed") || (has("join-finds-old") && where === "search");
    return room.messages.filter((message) => arrived(message, me) && (old(message) ? leak : !(has("join-hides-new") && member.late && message.author !== me)));
  }
  const card = (room, me) => ({ id: room.id, title: room.title, unread: room.unread.get(me) ?? 0, webhook: Boolean(room.key), ...(has("key-in-list") ? { key: room.key } : {}) });

  function store(room, me, text) {
    const message = { id: randomUUID(), seq: (clock += 1), at: Date.now(), author: me, text };
    room.messages.push(message);
    for (const id of room.members.keys()) if (id !== me) room.unread.set(id, (room.unread.get(id) ?? 0) + 1);
    return message;
  }

  function send(room, me, text) {
    if (!room?.members.has(me)) {
      if (room && has("refused-but-stored")) store(room, me, text);
      return has("refused-wrong-code") ? no(403, "forbidden") : unknown(room);
    }
    const peer = room.members.size === 2 ? [...room.members.keys()].find((id) => id !== me) : null;
    if (blocks.has(`${peer}:${me}`) && !has("block-noop")) {
      if (has("block-bumps-unread")) room.unread.set(peer, (room.unread.get(peer) ?? 0) + 1);
      return no(403, "blocked");
    }
    return { status: 201, body: { id: store(room, me, text).id } };
  }

  function removeMember(room, me, who) {
    if (!room?.members.has(me)) return unknown(room);
    if (room.owner !== me && who !== me) return no(403, "owner_only");
    if (has("remove-noop")) return { status: 204 };
    const leaving = has("remove-drops-everyone") ? [...room.members.keys()] : [who];
    for (const id of leaving) { room.members.delete(id); room.former.add(id); }
    return { status: 204 };
  }

  function route(me, method, [root, id, sub, subId], query, body) {
    if (root === "people" && method === "POST") { const person = { id: randomUUID(), token: randomUUID() }; people.set(person.token, person.id); return { status: 201, body: person }; }
    if (!me) return no(401, "unauthorized");
    if (root === "blocks") { blocks.add(`${me}:${id}`); return { status: 204 }; }
    if (root === "search") return { status: 200, body: { messages: [...rooms.values()].filter((room) => !room.deleted || (has("delete-keeps-search") && room.members.has(me))).flatMap((room) => visible(room, me, "search")).filter((one) => one.text.includes(query.get("q"))).map(({ id: key, text }) => ({ id: key, text })) } };
    if (root !== "rooms") return no(404, "not_found");
    if (!id && method === "POST") {
      const room = { id: randomUUID(), title: body.title, owner: me, members: new Map([me, ...(body.with ?? [])].map((who) => [who, { since: 0 }])), former: new Set(), messages: [], unread: new Map() };
      rooms.set(room.id, room);
      return { status: 201, body: card(room, me) };
    }
    if (!id) return { status: 200, body: { rooms: [...rooms.values()].filter((room) => !room.deleted && (room.members.has(me) || (has("list-keeps-removed") && room.former.has(me)))).map((room) => card(room, me)) } };
    const found = rooms.get(id);
    const room = found?.deleted ? undefined : found;
    if (sub === "messages" && method === "POST") return send(room, me, body.text);
    if (sub === "members" && method === "DELETE") return removeMember(room, me, subId);
    if (sub === "messages" && room?.former.has(me) && has("feed-open-removed")) return { status: 200, body: { messages: visible(room, me, "feed") } };
    if (!room?.members.has(me)) return unknown(room);
    if (sub === "messages") return { status: 200, body: { messages: visible(room, me, "feed").map(({ id: key, text, author }) => ({ id: key, text, author })) } };
    if (!sub && method === "GET") return { status: 200, body: { ...card(room, me), members: [...room.members.keys()], ...(has("key-in-room") ? { key: room.key } : {}) } };
    if (room.owner !== me) return no(403, "owner_only");
    if (sub === "members") { room.members.set(body.person, { since: (clock += 1), late: true }); return { status: 201, body: {} }; }
    if (sub === "webhook") { if (!has("key-not-saved")) room.key = body.key; return { status: 204 }; }
    if (method === "DELETE") { if (!has("delete-noop")) room.deleted = true; return { status: 204 }; }
    return no(404, "not_found");
  }

  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const url = new URL(request.url, "http://chat");
    const me = people.get(request.headers.authorization?.replace("Bearer ", ""));
    const { status, body } = route(me, request.method, url.pathname.split("/").filter(Boolean), url.searchParams, chunks.length ? JSON.parse(Buffer.concat(chunks)) : {});
    response.writeHead(status, { "content-type": "application/json" }).end(body ? JSON.stringify(body) : undefined);
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  return { base: `http://127.0.0.1:${server.address().port}`, rooms, close: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }) };
}
