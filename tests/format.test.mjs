// The page and the devices agree on the format: files sealed by the plugin
// (Python, tools/vectors.py) open here and merge to the same; a file sealed
// here is written for Python to open (tools/vectors.py check).
//   node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { groupId, newSecret, seal, unseal, sealJSON, unsealJSON, SealError } from "../site/js/crypto.js";
import { Journal, empty, merge } from "../site/js/journal.js";
import { readCode, CODE_PREFIX } from "../site/js/group.js";

const dir = new URL(".", import.meta.url);
const V = JSON.parse(readFileSync(new URL("vectors.json", dir)));
const bytes = (b64) => Uint8Array.from(Buffer.from(b64, "base64"));

test("files the devices sealed open here, and merge the same", async () => {
  assert.equal(await groupId(V.secret), V.group);
  const files = [];
  for (const s of V.sealed) files.push(await unsealJSON(V.secret, bytes(s)));
  const view = merge(files);
  assert.deepEqual(view.events.map((e) => e.id), V.expect.events);
  const settings = Object.fromEntries(Object.entries(view.settings).map(([g, es]) =>
    [g, Object.fromEntries(Object.entries(es).map(([k, e]) => [k, e.v]))]));
  assert.deepEqual(settings, V.expect.settings);
  assert.deepEqual(Object.fromEntries(Object.entries(view.library).map(([k, e]) => [k, e.want])), V.expect.library);
  assert.deepEqual([...view.applied].sort(), V.expect.applied);
  assert.deepEqual(view.devices.map((d) => [d.name, d.skills]), V.expect.devices);
});

test("another secret, or a changed byte, is refused", async () => {
  const s = newSecret();
  const sealed = await seal(s, new TextEncoder().encode("three workouts"));
  assert.equal(new TextDecoder().decode(await unseal(s, sealed)), "three workouts");
  await assert.rejects(unseal(newSecret(), sealed), SealError);
  sealed[20] ^= 1;
  await assert.rejects(unseal(s, sealed), SealError);
});

test("a file sealed here, for Python to open", async () => {
  const j = new Journal(empty("page01", "My Emkay"));
  j.addOrder("aaaa", "install", "ovos-skill-jamband");
  j.set("settings", "coach", "music", "jazz æøå");
  const plain = j.stamped();
  const sealed = await sealJSON(V.secret, plain);
  assert.deepEqual(await unsealJSON(V.secret, sealed), plain);
  writeFileSync(new URL("js-sealed.json", dir),
    JSON.stringify({ secret: V.secret, sealed: Buffer.from(sealed).toString("base64"), plain }));
});

test("a code, or a link with the code after #join=", () => {
  const raw = Buffer.from(JSON.stringify({ s: V.secret, st: { type: "github", repo: "a/b", token: "t" } })).toString("base64url");
  const code = CODE_PREFIX + raw;
  assert.equal(readCode(code).storage.repo, "a/b");
  assert.equal(readCode(`https://my.emkay.ai/#join=${encodeURIComponent(code)}`).secret, V.secret);
  assert.equal(readCode("hello"), null);
});

test("an order for a skill made in Emkay Blocks carries its package, and the package is no member's file", async () => {
  const { PACKAGE } = await import("../site/js/group.js");
  const page = new Journal(empty("page1", "My Emkay"));
  const pkg = { file: `pkg-${"a".repeat(64)}.sealed`, wheel: "ovos_skill_good_night-0.1.0+b1-py3-none-any.whl", sha256: "a".repeat(64) };
  page.addOrder("bedroom", "install", "ovos-skill-good-night", { package: pkg, title: "Good night" });
  page.addOrder("bedroom", "uninstall", "ovos-skill-other");
  const view = merge([page.data]);
  assert.deepEqual(view.orders[0].package, pkg);
  assert.equal(view.orders[0].title, undefined);           // the title belongs in the library, not the order
  assert.ok(!("package" in view.orders[1]));
  assert.ok(PACKAGE.test(pkg.file) && !PACKAGE.test("page1.sealed") && !PACKAGE.test("pkg-x.sealed"));
  // a wheel is bytes, not JSON: sealed and opened as it is
  const secret = newSecret(), wheel = crypto.getRandomValues(new Uint8Array(5000));
  assert.deepEqual(await unseal(secret, await seal(secret, wheel)), wheel);
});
