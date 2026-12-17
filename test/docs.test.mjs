// Пример из docs/connect.md обязан работать: по нему подключают свой продукт.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { prove, tempHome } from "../src/index.mjs";

const SERVER = `
const { createServer } = require("node:http");
const users = new Map(), notes = new Map();
createServer((req, res) => {
  let text = "";
  req.on("data", (part) => { text += part; }).on("end", () => {
    const send = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    const me = users.get(req.headers.authorization?.slice(7));
    const [, what, id, share, whom] = req.url.split("/");
    const body = text ? JSON.parse(text) : null;
    if (what === "health") return send(200, {});
    if (what === "users") { const id = "u" + users.size; users.set("t" + id, id); return send(201, { id, token: "t" + id }); }
    if (!id && req.method === "POST") { const note = { id: "n" + notes.size, text: body.text, people: [me] }; notes.set(note.id, note); return send(201, { id: note.id }); }
    if (!id) return send(200, [...notes.values()].filter((note) => note.people.includes(me)));
    const note = notes.get(id);
    if (!note?.people.includes(me)) return send(404, { code: "not_found" });
    if (share && req.method === "POST") note.people.push(body.user);
    if (share && req.method === "DELETE") note.people = note.people.filter((one) => one !== whom);
    return send(200, note);
  });
}).listen(Number(process.argv[3]), "127.0.0.1");`;

const freePort = () => new Promise((done) => { const probe = createServer().listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => done(port)); }); });

test("пример из docs/connect.md проходит и ловит пропущенный шаг", async () => {
  const guide = readFileSync(new URL("../docs/connect.md", import.meta.url), "utf8");
  const [code, anketa] = ["js", "yaml"].map((lang) => new RegExp(`\`\`\`${lang}\n(.*?)\`\`\``, "su").exec(guide)[1]);
  const { path, remove } = tempHome("prooftest-docs");
  try {
    const file = (name, text) => { writeFileSync(join(path, name), text); return join(path, name); };
    const server = file("server.cjs", SERVER);
    file("rows.yaml", `NOTE-01: { when: Автор открыл заметку, then: "${/# «(.+)»/u.exec(anketa)[1]}", from: docs/connect.md }`);
    const config = file("prooftest.config.mjs", code
      .replace('"prooftest"', JSON.stringify(new URL("../src/index.mjs", import.meta.url).href))
      .replace('"notes-server", [', `process.execPath, [${JSON.stringify(server)}, `)
      .replaceAll("4100", String(await freePort())));
    const { default: product } = await import(pathToFileURL(config).href);
    const { proven, blind } = await prove(anketa, product, product.open);
    assert.ok(proven, blind.join("\n"));
  } finally {
    remove();
  }
});
