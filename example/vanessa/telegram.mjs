// Поддельный Telegram: Hermes думает, что говорит с Bot API, а люди в чатах - это тест.
import { createServer } from "node:http";
import { deflateSync, crc32 } from "node:zlib";

export const BOT = { id: 777000, is_bot: true, first_name: "Ванесса", username: "vanessa_test_bot", can_join_groups: true, can_read_all_group_messages: true, supports_inline_queries: false };
const QUIET = new Set(["setMyCommands", "deleteMyCommands", "getMyCommands", "deleteWebhook", "setChatMenuButton", "sendChatAction", "answerCallbackQuery", "setMyShortDescription"]);
// В MarkdownV2 дефис и точка идут с обратной чертой, человек её не видит.
const plain = ({ text, caption, parse_mode: mode }) => (mode === "MarkdownV2" ? String(text ?? caption ?? "").replace(/\\([^\w\s])/gu, "$1") : String(text ?? caption ?? ""));
const now = () => Math.floor(Date.now() / 1000);

// Одноцветная картинка: по ней видно, смотрела Ванесса на фото или угадывала.
// Размер как у настоящего фото: квадрат 64x64 модель среди длинного текста принимала за белый в 10 случаях из 32.
const [WIDTH, HEIGHT] = [800, 600];
const COLORS = { red: [220, 20, 20], green: [20, 160, 40], blue: [20, 60, 220] };
function png(color) {
  const part = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4);
    const sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(WIDTH, 0);
  head.writeUInt32BE(HEIGHT, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.from([0, ...Array.from({ length: WIDTH }, () => COLORS[color]).flat()]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", head), part("IDAT", deflateSync(Buffer.concat(Array(HEIGHT).fill(row)))), part("IEND", Buffer.alloc(0))]);
}

async function read(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (!chunks.length) return {};
  const body = Buffer.concat(chunks);
  if (request.headers["content-type"]?.includes("json")) return JSON.parse(body);
  return Object.fromEntries(await new Request("http://x", { method: "POST", headers: { "content-type": request.headers["content-type"] }, body }).formData());
}

export async function startTelegram() {
  const updates = [];
  const sent = [];
  const unknown = new Set();
  let updateId = now();
  let messageId = 1000;
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));

  async function getUpdates({ offset = 0, timeout = 0 }) {
    const deadline = Date.now() + Math.min(Number(timeout), 10) * 1000;
    for (;;) {
      const fresh = updates.filter((one) => one.update_id >= Number(offset));
      if (fresh.length || Date.now() > deadline) return fresh;
      await wait(50);
    }
  }

  function answer(method, data) {
    if (method === "getMe") return BOT;
    if (method === "getUpdates") return getUpdates(data);
    if (method === "getFile") return { file_id: data.file_id, file_unique_id: data.file_id, file_size: 5000, file_path: `photos/${data.file_id}.png` };
    if (method === "getWebhookInfo") return { url: "", has_custom_certificate: false, pending_update_count: 0 };
    if (method === "getStickerSet") return { name: data.name, title: "t", sticker_type: "regular", stickers: [] };
    if (method === "getChat") return { id: Number(data.chat_id), type: Number(data.chat_id) < 0 ? "supergroup" : "private", title: "Чат", accent_color_id: 0, max_reaction_count: 1 };
    if (method === "setMessageReaction") { sent.push({ chat: Number(data.chat_id), kind: "reaction", text: String(data.reaction) }); return true; }
    if (method.startsWith("send") && !QUIET.has(method)) {
      const files = Object.values(data).filter((one) => one instanceof File).map((one) => one.name);
      const message = { id: (messageId += 1), chat: Number(data.chat_id), kind: method, text: plain(data), files };
      sent.push(Object.assign(message, { at: Date.now() }));
      return { message_id: message.id, date: now(), chat: { id: message.chat, type: message.chat < 0 ? "supergroup" : "private", title: "Чат" }, from: BOT, text: message.text || "x" };
    }
    if (!QUIET.has(method)) unknown.add(method);
    return true;
  }

  const server = createServer(async (request, response) => {
    const name = request.url.split("?")[0].split("/").pop();
    if (request.url.startsWith("/file/")) return response.writeHead(200, { "content-type": "image/png" }).end(png(name.split("-")[0]));
    const data = await read(request).catch(() => null);
    if (!data) return response.destroy(); // Hermes сам оборвал запрос.
    const result = await answer(name, data);
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, result }));
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  const deliver = (update) => updates.push({ update_id: (updateId += 1), ...update });

  const raw = (chat, from, id, text, extra) => ({
    message_id: id, date: now(), text, ...extra, from: { id: from.id, is_bot: Boolean(from.bot), first_name: from.name, username: from.login },
    chat: chat.id < 0 ? { id: chat.id, type: "supergroup", title: chat.title } : { id: chat.id, type: "private", first_name: from.name },
  });
  return {
    base: `http://127.0.0.1:${server.address().port}`, sent, unknown,
    say(chat, from, text, { reply, photo } = {}) {
      const id = (messageId += 1);
      const tags = [...text.matchAll(/@\w+/gu)].map((tag) => ({ type: "mention", offset: tag.index, length: tag[0].length }));
      const command = /^\/\w+/u.exec(text);
      if (command) tags.push({ type: "bot_command", offset: 0, length: command[0].length });
      const message = raw(chat, from, id, text, tags.length ? { entities: tags } : {});
      if (reply) message.reply_to_message = { message_id: reply.id, date: now(), chat: message.chat, text: reply.text, from: reply.from ? { id: reply.from.id, is_bot: Boolean(reply.from.bot), first_name: reply.from.name } : BOT };
      if (photo) {
        delete message.text;
        if (text) message.caption = text;
        message.photo = [{ file_id: `${photo}-${id}`, file_unique_id: `${photo}-${id}`, width: WIDTH, height: HEIGHT, file_size: 5000 }];
      }
      deliver({ message });
      return id;
    },
    edit: (chat, from, id, text) => deliver({ edited_message: raw(chat, from, id, text, { edit_date: now() }) }),
    close: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }),
  };
}
