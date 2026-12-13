// This browser as a member of the group: its code, its own file and the
// others' as last read, all kept in this browser only (localStorage). There
// is no account and no server of ours: "logging in" is having the code.

import { groupId, newSecret, seal, sealJSON, unsealJSON, SealError } from "./crypto.js";
import { Journal, empty, merge } from "./journal.js";
import { makeStorage, StorageError } from "./storage.js";

export const CODE_PREFIX = "OVOS-SYNC-1:";
/** A skill's sealed package in the storage (ovos_phal_plugin_sync PACKAGE_FILE). */
export const PACKAGE = /^pkg-[0-9a-f]{64}\.sealed$/;
const KEY = "my-emkay";
const KEEP_DAYS = 400;

const enc = (obj) => btoa(unescape(encodeURIComponent(JSON.stringify(obj)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const dec = (text) => JSON.parse(decodeURIComponent(escape(atob(text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4)))));

/** The secret and storage in a join code, a link with #join=, or null. */
export function readCode(text) {
  let code = (text || "").replace(/\s+/g, "");
  if (code.includes("join=")) code = decodeURIComponent(code.split("join=")[1].split("&")[0]);
  if (!code.startsWith(CODE_PREFIX)) return null;
  try {
    const raw = dec(code.slice(CODE_PREFIX.length));
    return raw.s && raw.st?.type ? { secret: raw.s, storage: raw.st } : null;
  } catch { return null; }
}

export class Group {
  constructor(saved) {
    this.secret = saved.secret;
    this.storage = saved.storage;
    this.journal = new Journal(saved.own);
    this.others = saved.others || {};   // file name -> {tag, data}
    this.last = saved.last || 0;
    this.problem = "";
    this.view = merge([this.journal.data, ...Object.values(this.others).map((o) => o.data)]);
  }

  static load() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "null");
      return saved?.secret ? new Group(saved) : null;
    } catch { return null; }
  }

  save() {
    localStorage.setItem(KEY, JSON.stringify({ secret: this.secret, storage: this.storage, own: this.journal.data,
      others: this.others, last: this.last }));
  }

  static forget() { localStorage.removeItem(KEY); }

  static async join(secret, storage, name) {
    const id = crypto.getRandomValues(new Uint8Array(6)).reduce((s, b) => s + b.toString(16).padStart(2, "0"), "");
    const g = new Group({ secret, storage, own: empty(id, name || "My Emkay", "page") });
    g._folder = await groupId(secret);
    await g.backend().list();          // the storage answers, before anything is kept
    g.journal.dirty = true;
    g.save();
    return g;
  }

  /** A new group, started here (devices then join it with its code). */
  static async start(storage, name) {
    return Group.join(newSecret(), storage, name);
  }

  backend() { return makeStorage(this.storage, this._folder); }

  code() { return CODE_PREFIX + enc({ s: this.secret, st: this.storage }); }

  get me() { return this.journal.device; }

  remerge() {
    this.view = merge([this.journal.data, ...Object.values(this.others).map((o) => o.data)]);
  }

  /** Read what is new from the others and write this page's own file. */
  async sync() {
    this._folder ??= await groupId(this.secret);
    this.journal.forgetBefore(Date.now() / 1000 - KEEP_DAYS * 86400);
    const own = `${this.me}.sealed`;
    try {
      const b = this.backend();
      const files = await b.list();
      for (const [name, tag] of Object.entries(files)) {
        // a skill's package is no member's file (putPackage)
        if (name === own || this.others[name]?.tag === tag || PACKAGE.test(name)) continue;
        try {
          const data = await unsealJSON(this.secret, await b.read(name));
          if (data?.device && data.device !== this.me) this.others[name] = { tag, data };
        } catch (e) {
          if (!(e instanceof SealError || e instanceof SyntaxError)) throw e;
        }
      }
      if (!(own in files)) this.journal.dirty = true;
      if (this.journal.dirty) {
        await b.write(own, await sealJSON(this.secret, this.journal.stamped()));
        this.journal.dirty = false;
      }
      this.problem = "";
      this.last = Date.now() / 1000;
    } catch (e) {
      if (!(e instanceof StorageError)) throw e;
      this.problem = e.message;
    }
    this.remerge();
    this.save();
  }

  // -- what a person can do here ------------------------------------------

  devices() { return this.view.devices.filter((d) => d.kind !== "page"); }

  /**
   * Install or uninstall a skill on a device, the next time it syncs. One
   * that isn't on PyPI (made in Emkay Blocks, or from GitHub) brings how to
   * get it – `how`, or else what the library says about it.
   */
  order(device, what, skill, how = null) {
    const entry = this.view.library[skill] || {};
    how ??= { source: entry.source, package: entry.package, title: entry.title };
    this.journal.addOrder(device, what, skill, what === "install" ? how : {});
    if (what === "install") {
      this.journal.setFlat("library", skill, { want: true, ...Object.fromEntries(
        ["source", "package", "title"].filter((k) => how[k]).map((k) => [k, how[k]])) });
    }
    this.remerge();
    this.save();
  }

  /**
   * A skill's wheel (made in Emkay Blocks) put where the devices meet,
   * sealed like the members' files: pkg-<sha256 of the wheel>.sealed. The
   * same wheel is put there once. -> {file, wheel, sha256} for an order.
   */
  async putPackage(wheel, bytes) {
    this._folder ??= await groupId(this.secret);
    const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const file = `pkg-${sha}.sealed`;
    const b = this.backend();
    if (!(file in await b.list())) await b.write(file, await seal(this.secret, bytes));
    return { file, wheel, sha256: sha };
  }

  /** Orders for a device that it has not carried out yet. */
  waiting(device) {
    return this.view.orders.filter((o) => o.to === device && !this.view.applied.has(o.id));
  }

  library() {
    return Object.entries(this.view.library).filter(([, e]) => e.want).map(([skill]) => skill).sort();
  }

  /** Take a device off the list: what it did still counts, and one still in
   * use is back when it writes again. */
  remove(device) { this.journal.setFlat("removed", device, {}); this.remerge(); this.save(); }

  /** Logging out: off the others' list too, if the storage can be reached. */
  async leave() {
    try {
      this._folder ??= await groupId(this.secret);
      this.journal.data.removed[this.me] = { t: Date.now() / 1000 + 1 };
      await this.backend().write(`${this.me}.sealed`, await sealJSON(this.secret, this.journal.data));
    } catch { /* offline: the others keep seeing it until removed there */ }
    Group.forget();
  }

  addToLibrary(skill) { this.journal.setFlat("library", skill, { want: true }); this.remerge(); this.save(); }
  forget(skill) { this.journal.setFlat("library", skill, { want: false }); this.remerge(); this.save(); }

  // Profiles kept in My Emkay (emkay-voice/emkay#333): a device's setup saved
  // under a name, in the values "emkay.profiles" – there for "Set it up like"
  // when that device is long gone. Removing leaves an empty value behind.
  profiles() {
    return Object.entries(this.view.values?.["emkay.profiles"] || {})
      .filter(([, e]) => e.v?.profile).map(([key, e]) => ({ key, ...e.v }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  keepProfile(key, value) { this.journal.set("values", "emkay.profiles", key, value); this.remerge(); this.save(); }
  dropProfile(key) { this.journal.set("values", "emkay.profiles", key, null); this.remerge(); this.save(); }

  setting(skillId, key) { return this.view.settings[skillId]?.[key]?.v; }
  setSetting(skillId, key, value) { this.journal.set("settings", skillId, key, value); this.remerge(); this.save(); }
}
