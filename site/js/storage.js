// Where the devices meet, from a browser: a private GitHub repository (its
// API allows any page) or WebDAV (when the server allows this page: CORS).
// A folder only a device can reach is not for a web page. The same layout as
// ovos_phal_plugin_sync/backends: <folder>/<member id>.sealed.

export class StorageError extends Error {}

const b64 = (bytes) => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (text) => Uint8Array.from(atob(text.replace(/\s/g, "")), (c) => c.charCodeAt(0));

async function call(url, init) {
  try {
    return await fetch(url, { cache: "no-store", ...init });
  } catch (e) {
    throw new StorageError(String(e.message || e));
  }
}

class GitHub {
  constructor(cfg, folder) {
    let repo = (cfg.repo || "").trim().replace(/^https:\/\/github\.com\//, "").replace(/^\/+|\/+$/g, "");
    if (repo.split("/").length !== 2 || !cfg.token) throw new StorageError("GitHub needs owner/repository and a token");
    this.repo = repo;
    this.dir = `${(cfg.path || "ovos-sync").replace(/^\/+|\/+$/g, "")}/${folder}`;
    this.headers = { Authorization: `Bearer ${cfg.token}`, Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28" };
    this.shas = {};
  }
  url(name = "") {
    const path = this.dir + (name ? "/" + name : "");
    return `https://api.github.com/repos/${this.repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}`;
  }
  async list() {
    const r = await call(this.url(), { headers: this.headers });
    if (r.status === 404) {
      const repo = await call(`https://api.github.com/repos/${this.repo}`, { headers: this.headers });
      if (repo.status === 404) throw new StorageError("GitHub: no such repository, or the token may not see it");
      return {};
    }
    if (!r.ok) throw new StorageError(`GitHub said ${r.status}`);
    this.shas = {};
    for (const f of await r.json()) if (f.name?.endsWith(".sealed")) this.shas[f.name] = f.sha;
    return { ...this.shas };
  }
  async read(name) {
    const r = await call(this.url(name), { headers: this.headers });
    if (!r.ok) throw new StorageError(`GitHub said ${r.status} for ${name}`);
    const body = await r.json();
    this.shas[name] = body.sha;
    if (body.content) return unb64(body.content);
    const blob = await call(`https://api.github.com/repos/${this.repo}/git/blobs/${body.sha}`, { headers: this.headers });
    return unb64((await blob.json()).content);
  }
  async write(name, data) {
    const put = () => call(this.url(name), { method: "PUT", headers: this.headers,
      body: JSON.stringify({ message: name.split(".")[0], content: b64(data), ...(this.shas[name] ? { sha: this.shas[name] } : {}) }) });
    let r = await put();
    if (r.status === 409 || r.status === 422) { await this.list(); r = await put(); }
    if (!r.ok) throw new StorageError(`GitHub said ${r.status} writing ${name}`);
    this.shas[name] = (await r.json()).content.sha;
  }
  describe() { return `github.com/${this.repo}`; }
}

class WebDAV {
  constructor(cfg, folder) {
    if (!/^https?:\/\//.test(cfg.url || "")) throw new StorageError("WebDAV needs an http(s) address");
    this.base = cfg.url.replace(/\/+$/, "") + "/" + folder + "/";
    this.headers = cfg.user ? { Authorization: "Basic " + btoa(unescape(encodeURIComponent(`${cfg.user}:${cfg.password || ""}`))) } : {};
    this.cfg = cfg;
  }
  async list() {
    const r = await call(this.base, { method: "PROPFIND", headers: { ...this.headers, Depth: "1" } });
    if (r.status === 404) {
      await call(this.base, { method: "MKCOL", headers: this.headers });
      return {};
    }
    if (r.status !== 207 && r.status !== 200) throw new StorageError(`WebDAV said ${r.status}`);
    const found = {};
    for (const resp of (await r.text()).match(/<(?:\w+:)?response\b[\s\S]*?<\/(?:\w+:)?response>/g) || []) {
      const href = /<(?:\w+:)?href>([^<]+)</.exec(resp);
      if (!href) continue;
      const name = decodeURIComponent(href[1].replace(/\/$/, "").split("/").pop());
      if (!name.endsWith(".sealed")) continue;
      const tag = /<(?:\w+:)?getetag>([^<]+)</.exec(resp) || /<(?:\w+:)?getlastmodified>([^<]+)</.exec(resp);
      found[name] = tag ? tag[1] : "";
    }
    return found;
  }
  async read(name) {
    const r = await call(this.base + name, { headers: this.headers });
    if (!r.ok) throw new StorageError(`WebDAV said ${r.status} for ${name}`);
    return new Uint8Array(await r.arrayBuffer());
  }
  async write(name, data) {
    const r = await call(this.base + name, { method: "PUT", headers: { ...this.headers, "Content-Type": "application/octet-stream" }, body: data });
    if (!r.ok) throw new StorageError(`WebDAV said ${r.status} writing ${name}`);
  }
  describe() { return this.cfg.url.replace(/\/\/[^/@]*@/, "//"); }
}

export function makeStorage(cfg, folder) {
  if (cfg?.type === "github") return new GitHub(cfg, folder);
  if (cfg?.type === "webdav") return new WebDAV(cfg, folder);
  throw new StorageError(cfg?.type === "folder" ? "folder" : "unknown storage");
}
