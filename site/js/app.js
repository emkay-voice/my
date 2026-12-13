// My Emkay: the person's Emkays as one - their devices, the skills on each,
// the person's library of skills, and the skills' settings. Changes are
// written as this page's own file (orders, the library, settings); each
// device takes them the next time it syncs. The devices are synced, not
// connected: nothing here reaches a device directly.

import { Group, readCode } from "./group.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const STORE = "https://store.emkay.ai/data/skills.json";
const FACE = `<svg class="face" viewBox="0 0 512 300" aria-hidden="true"><g fill="none" stroke-width="30" stroke-linecap="round"><circle cx="166" cy="150" r="56" stroke="#555"/><path d="M110 150a56 56 0 0 1 112 0" stroke="#fff"/><circle cx="346" cy="150" r="56" stroke="#555"/><path d="M290 150a56 56 0 0 1 112 0" stroke="#fff"/></g></svg>`;

const texts = await fetch("texts.json").then((r) => r.json());
let lang = pickLang();
let group = Group.load();
let tab = "devices", device = null, store = null, query = "";
const open = new Set();   // settings left open: a sync that draws the page again keeps them so

// ------------------------------------------------------------ language
function pickLang() {
  const saved = localStorage.getItem("my-emkay-lang");
  if (saved && texts[saved]) return saved;
  for (const want of navigator.languages || [navigator.language]) {
    // Norwegian as "no" or "nn" reads the Bokmål texts
    const w = want.toLowerCase().replace(/^(no|nn)(?=-|$)/, "nb");
    const hit = Object.keys(texts).find((l) => l === w) || Object.keys(texts).find((l) => l.split("-")[0] === w.split("-")[0]);
    if (hit) return hit;
  }
  return "en-us";
}
const t = (key, vals = {}) => (texts[lang][key] ?? texts["en-us"][key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vals[k] ?? "");

function translate() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll("[data-t]")) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll("[data-t-placeholder]")) el.placeholder = t(el.dataset.tPlaceholder);
  // the GitHub steps, with their addresses as links that open beside the page
  $("start-steps").innerHTML = [1, 2, 3, 4].map((n) => `<li>${esc(t(`start.step${n}`)).replace(
    /github\.com\/[\w\-\/]+/g, (u) => `<a href="https://${u}" target="_blank" rel="noopener">${u}</a>`)}</li>`).join("");
  // each language by its own name, as the store does
  $("lang").innerHTML = Object.keys(texts).map((l) => {
    const own = new Intl.DisplayNames([l], { type: "language" }).of(l) || l;
    return `<option value="${l}" ${l === lang ? "selected" : ""}>${esc(own.charAt(0).toUpperCase() + own.slice(1))}</option>`;
  }).join("");
}
$("lang").onchange = (e) => { lang = e.target.value; localStorage.setItem("my-emkay-lang", lang); translate(); render(); };

function when(seconds) {
  const ago = Math.max(0, Date.now() / 1000 - seconds);
  if (ago < 60) return t("when.now");
  if (ago < 3600) return t("when.min", { n: Math.round(ago / 60) });
  if (ago < 86400) return t("when.hour", { n: Math.round(ago / 3600) });
  return t("when.day", { n: Math.round(ago / 86400) });
}

// ------------------------------------------------------------ the store's names
async function loadStore() {
  if (store) return store;
  try {
    const list = await fetch(STORE).then((r) => r.json());
    // the skills the store says work on an Emkay or on Emkay Home
    const works = (s) => Object.values(s.status_by_where || {}).some((v) => v === "works" || v === "builtin");
    store = Object.fromEntries(list.filter((s) => s.kind === "skill").map((s) => [s.package, { ...s, offered: works(s) }]));
  } catch { store = {}; }
  return store;
}
function skillName(pkg) {
  const s = store?.[pkg];
  const tx = s?.texts?.[lang] || s?.texts?.[lang.split("-")[0]] || s?.texts?.["en-us"];
  // one made in Emkay Blocks is in no store: its own title came with it
  return tx?.name || group?.view.library[pkg]?.title || pkg.replace(/^ovos-skill-/, "").replace(/-/g, " ");
}
/** Where a skill of the library comes from, when it isn't the store or PyPI. */
function origin(pkg) {
  const e = group?.view.library[pkg] || {};
  return e.package ? t("skills.made") : e.source ? e.source.replace(/^git\+https:\/\//, "") : pkg;
}
function icon(pkg) {
  const s = store?.[pkg];
  return s?.icon ? `<span class="icon"><img src="${esc(s.icon)}" alt="" loading="lazy"></span>`
    : `<span class="icon">${esc(skillName(pkg).charAt(0).toUpperCase())}</span>`;
}

// ------------------------------------------------------------ logged out
async function enter(make) {
  $("login-error").hidden = true;
  try {
    group = await make();
    history.replaceState(null, "", location.pathname);
    started();
  } catch (e) {
    $("login-error").textContent = t("storage.error", { error: e.message });
    $("login-error").hidden = false;
  }
}
$("login").onsubmit = (e) => {
  e.preventDefault();
  const found = readCode($("code").value);
  if (!found) { $("login-error").textContent = t("login.bad"); $("login-error").hidden = false; return; }
  enter(() => Group.join(found.secret, found.storage, t("title")));
};
// scan the code with this browser's camera, where the browser can read QR
// codes itself (Chrome on Android, Edge); nothing is sent anywhere
if ("BarcodeDetector" in window) {
  $("scan").hidden = false;
  $("scan").onclick = async () => {
    const video = $("scanner");
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    } catch { return; }
    video.srcObject = stream;
    video.hidden = false;
    await video.play();
    const detector = new BarcodeDetector({ formats: ["qr_code"] });
    const stop = () => { stream.getTracks().forEach((tr) => tr.stop()); video.hidden = true; };
    for (let i = 0; i < 600 && !video.hidden; i++) {   // up to a minute
      const found = (await detector.detect(video).catch(() => [])).map((c) => readCode(c.rawValue)).find(Boolean);
      if (found) { stop(); return enter(() => Group.join(found.secret, found.storage, t("title"))); }
      await new Promise((r) => setTimeout(r, 100));
    }
    stop();
  };
}
$("start").onsubmit = (e) => {
  e.preventDefault();
  enter(() => Group.start({ type: "github", repo: $("repo").value, token: $("token").value }, t("title")));
};
$("logout").onclick = async () => {
  if (!confirm(t("logout.sure"))) return;
  await group.leave();
  group = null;
  render();
};

// ------------------------------------------------------------ logged in
for (const b of document.querySelectorAll("[data-tab]")) {
  b.onclick = () => { tab = b.dataset.tab; device = null; render(); };
}
$("sync").onclick = () => refresh();

let busy = false;
async function refresh() {
  if (!group || busy) return;
  busy = true;
  $("sync").disabled = true;
  try { await group.sync(); } finally { busy = false; $("sync").disabled = false; }
  // not while a setting is being changed: drawing the page again would lose it
  if (!document.activeElement?.closest("[data-settings]")) render();
}
let soon = null;
function changed() {   // write this page's file a moment after a change
  render();
  clearTimeout(soon);
  soon = setTimeout(refresh, 1200);
}

// ------------------------------------------------------------ Install on… (emkay-voice/my#1)
// Emkay Blocks opens this page in a sheet (#install&embed) and hands over the
// skill it made – its wheel – with postMessage; Emkay Code opens it in a tab
// with the skill's GitHub repository (#install=github:owner/repo[@ref]&skill=
// <pip name>, which VS Code may hand on percent-encoded). The person ticks
// their Emkays here; the wheel is sealed where the devices meet, and each
// Emkay installs it the next time it syncs. Nothing is installed without the
// Install button, and the page says where the skill came from.
const HASH = new URLSearchParams((() => { try { return decodeURIComponent(location.hash.slice(1)); } catch { return ""; } })());
const EMBED = HASH.has("embed");
const PIP = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const REPO = /^github:([A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}(@[A-Za-z0-9._/-]{1,200})?)$/;
const canonical = (n) => String(n).replace(/[-_.]+/g, "-").toLowerCase();
const pretty = (pkg) => pkg.replace(/^ovos-skill-/, "").replace(/-/g, " ");
let offer = null;   // {skill, title, from, source? | wheel?: {name, bytes}, reply?}
const repo = REPO.exec(HASH.get("install") || "");
if (repo && PIP.test(HASH.get("skill") || "")) {
  offer = { skill: HASH.get("skill"), title: pretty(HASH.get("skill")), from: `Emkay Code · ${repo[1]}`,
            source: `git+https://github.com/${repo[1]}` };
}
if (EMBED) document.body.classList.add("embed");
const fromName = (o) => (o === "https://blocks.emkay.ai" ? "Emkay Blocks" : o === "https://dev.emkay.ai" ? "Emkay Dev" : new URL(o).host);
window.addEventListener("message", (e) => {
  const d = e.data;
  if (!d || d.myEmkay !== 1 || d.op !== "install" || !PIP.test(String(d.skill || ""))) return;
  const wheel = d.wheel && /^([A-Za-z0-9_.]+)-[A-Za-z0-9_.+!]+-py3-none-any\.whl$/.exec(d.wheel.name || "");
  if (!wheel || canonical(wheel[1]) !== canonical(d.skill) || !(d.wheel.bytes instanceof Uint8Array)) return;
  offer = { skill: d.skill, title: String(d.title || d.skill).slice(0, 80), from: fromName(e.origin), wheel: d.wheel,
            reply: (m) => e.source?.postMessage({ myEmkay: 1, ...m }, e.origin) };
  render();
});
if (EMBED && parent !== window) parent.postMessage({ myEmkay: 1, op: "ready" }, "*");

function installView() {
  if (offer.done) {
    return `<div class="card big install"><h2>${esc(t("install.title", { title: offer.title }))}</h2>
      <p>${esc(t("install.done", { names: offer.done }))}</p><p class="hint">${esc(t("install.library"))}</p>
      ${EMBED ? "" : `<button class="btn" data-act="install-close">${esc(t("install.open"))}</button>`}</div>`;
  }
  const devices = group.devices();
  offer.picked ??= new Set();   // kept when a sync draws the page again
  const rows = devices.map((d) => `<label class="item pick ${away(d) ? "away" : ""}"><input type="checkbox" data-pick="${esc(d.device)}" ${offer.picked.has(d.device) ? "checked" : ""}>
      <div class="name">${esc(d.name)}<small><span class="dot"></span>${esc(d.seen ? t("device.seen", { when: when(d.seen) }) : t("device.never"))}</small></div></label>`).join("");
  return `<div class="card big install">
    <h2>${esc(t("install.title", { title: offer.title }))}</h2>
    <p class="muted">${esc(t("install.from", { where: offer.from }))}</p>
    ${devices.length ? `<p>${esc(t("install.which"))}</p><div class="list">${rows}</div>` : `<p>${esc(t("install.nodevices"))}</p>`}
    <div class="row actions"><button class="btn primary" data-act="do-install" ${devices.length ? "" : "disabled"}>${esc(t("install.button"))}</button>
      <button class="link" data-act="install-cancel">${esc(t("install.cancel"))}</button></div>
    <p class="hint" id="install-status"></p></div>`;
}

async function doInstall(button) {
  const status = $("install-status");
  const picked = [...offer.picked];
  if (!picked.length) { status.textContent = t("install.none"); return; }
  button.disabled = true;
  try {
    status.textContent = t("install.sending");
    const how = { title: offer.title, ...(offer.source ? { source: offer.source }
      : { package: await group.putPackage(offer.wheel.name, offer.wheel.bytes) }) };
    for (const d of picked) group.order(d, "install", offer.skill, how);
    await group.sync();   // written now, so the devices see it at their next look
    if (group.problem) throw new Error(group.problem);
    const names = group.devices().filter((d) => picked.includes(d.device)).map((d) => d.name);
    offer.done = new Intl.ListFormat(lang, { type: "conjunction" }).format(names);
    offer.reply?.({ op: "done", devices: names });
    render();
  } catch (e) {
    status.textContent = t("install.failed", { error: e.message });
    button.disabled = false;
  }
}

function render() {
  $("out").hidden = !!group;
  $("in").hidden = !group;
  $("logout").hidden = !group || EMBED;
  $("install-for").hidden = !offer || !!group;
  if (offer && !group) $("install-for").textContent = t("install.login", { title: offer.title });
  if (!group) return;
  if (offer) {
    $("in").querySelector(".bar").hidden = true;
    $("problem").hidden = true;
    $("view").innerHTML = installView();
    wire($("view"));
    return;
  }
  $("in").querySelector(".bar").hidden = false;
  $("synced").textContent = group.last ? t("sync.last", { when: when(group.last) }) : "";
  $("problem").hidden = !group.problem;
  $("problem").textContent = t("storage.error", { error: group.problem });
  for (const b of document.querySelectorAll("[data-tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  const view = $("view");
  if (tab === "devices") view.innerHTML = device ? deviceView() : devicesView();
  else if (tab === "skills") view.innerHTML = skillsView();
  else view.innerHTML = storeView();
  wire(view);
}

const away = (d) => Date.now() / 1000 - d.seen > 3600;

function devicesView() {
  const devices = group.devices();
  const cards = devices.map((d) => `
    <button class="device ${away(d) ? "away" : ""}" data-device="${esc(d.device)}">
      ${FACE}
      <h3>${esc(d.name)}</h3>
      <span class="muted"><span class="dot"></span>${esc(d.seen ? t("device.seen", { when: when(d.seen) }) : t("device.never"))}</span>
      <span class="muted">${esc(t("device.skills", { n: d.skills }))}</span>
    </button>`).join("");
  return `<div class="grid">${cards}</div>
    ${devices.length ? "" : `<p class="muted">${esc(t("devices.none"))}</p>`}
    <div class="card" style="margin-top:18px">
      <h2>${esc(t("add.title"))}</h2>
      <p>${esc(t("add.intro"))}</p>
      ${likeChoice(devices)}
      <div class="qr" id="qr"><button class="btn" data-act="show-code">${esc(t("add.show"))}</button></div>
      <p class="hint">${esc(t("add.warn"))}</p>
    </div>
    ${profilesCard()}`;
}

/** The profiles kept here (#333): their names, and Remove. */
function profilesCard() {
  const list = group.profiles();
  if (!list.length) return "";
  const rows = list.map((x) => `<div class="item"><div class="name">${esc(x.name)}<small>${esc(x.from ? t("profiles.from", { name: x.from }) : "")}</small></div>
    <button class="link" data-act="drop-profile" data-key="${esc(x.key)}">${esc(t("profiles.remove"))}</button></div>`).join("");
  return `<div class="card" style="margin-top:18px"><h2>${esc(t("profiles.title"))}</h2>
    <p class="muted">${esc(t("profiles.intro"))}</p><div class="list">${rows}</div></div>`;
}

/** A device's setup kept under a name (#333). */
function keepProfile(dev) {
  const d = group.devices().find((x) => x.device === dev);
  const published = group.view.values?.["emkay.devices"]?.[dev]?.v?.profile;
  if (!d || !published) return;
  const name = (prompt(t("profiles.name"), d.name) || "").trim().slice(0, 60);
  if (!name) return;
  const key = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || `p${Date.now()}`;
  if (group.profiles().some((x) => x.key === key) && !confirm(t("profiles.replace", { name }))) return;
  group.keepProfile(key, { name, from: d.name, at: Math.round(Date.now() / 1000), profile: { ...published, name } });
  changed();
}

// "Set it up like …" (emkay-voice/emkay#333): one of my Emkays as it is now –
// each publishes its own setup under the values "emkay.devices" – or one of
// emkay.ai's ready-made profiles. Only a name goes in the code's link
// (&profile=): the new Emkay joins first, then reads the setup from the group.
let readyMade = null;
let like = "";
fetch("https://app.emkay.ai/setups/index.json").then((r) => r.json())
  .then((d) => { readyMade = d.setups || []; if (group) render(); }).catch(() => { readyMade = []; });

function likeChoice(devices) {
  const published = group.view.values?.["emkay.devices"] || {};
  const mine = devices.filter((d) => published[d.device]?.v?.profile);
  const opt = (v, label) => `<option value="${esc(v)}" ${v === like ? "selected" : ""}>${esc(label)}</option>`;
  return `<label class="like">${esc(t("add.like"))}
    <select id="add-like">${opt("", t("add.like.none"))}
      ${mine.length ? `<optgroup label="${esc(t("add.like.mine"))}">${mine.map((d) => opt(`device:${d.device}`, t("add.like.device", { name: d.name }))).join("")}</optgroup>` : ""}
      ${group.profiles().length ? `<optgroup label="${esc(t("add.like.saved"))}">${group.profiles().map((x) => opt(`saved:${x.key}`, x.name)).join("")}</optgroup>` : ""}
      ${readyMade?.length ? `<optgroup label="${esc(t("add.like.ready"))}">${readyMade.map((p) => opt(`emkay:${p.id}`, p.name)).join("")}</optgroup>` : ""}
    </select></label>`;
}

function pendingFor(dev, skill) {
  return group.waiting(dev).filter((o) => o.skill === skill).pop();
}

function deviceView() {
  const d = group.devices().find((x) => x.device === device);
  if (!d) { device = null; return devicesView(); }
  const meta = group.view.meta[d.device] || {};
  const installed = Object.keys(d.here).sort((a, b) => skillName(a).localeCompare(skillName(b)));
  const rows = installed.map((pkg) => {
    const p = pendingFor(d.device, pkg);
    const form = meta[d.here[pkg].id] ? settingsForm(d.here[pkg].id, meta[d.here[pkg].id]) : "";
    return `<div class="item">${icon(pkg)}<div class="name">${esc(skillName(pkg))}<small>${esc(pkg)} ${esc(d.here[pkg].v || "")}</small>
        ${p ? `<span class="pending-note">${esc(t("device.pending"))}</span>` : ""}${form}</div>
      ${p ? "" : `<button class="btn small bad" data-act="uninstall" data-skill="${esc(pkg)}">${esc(t("device.uninstall"))}</button>`}</div>`;
  }).join("");
  const missing = group.library().filter((s) => !(s in d.here)).map((pkg) => {
    const p = pendingFor(d.device, pkg);
    return `<div class="item">${icon(pkg)}<div class="name">${esc(skillName(pkg))}<small>${esc(origin(pkg))}</small>
        ${p ? `<span class="pending-note">${esc(t("device.pending"))}</span>` : ""}</div>
      ${p ? "" : `<button class="btn small primary" data-act="install" data-skill="${esc(pkg)}">${esc(t("device.install"))}</button>`}</div>`;
  }).join("");
  return `<button class="link" data-act="back">← ${esc(t("device.back"))}</button>
    <h2 style="margin-top:12px">${esc(d.name)}</h2>
    <p class="muted">${esc(d.seen ? t("device.seen", { when: when(d.seen) }) : t("device.never"))}</p>
    ${missing ? `<div class="section-title">${esc(t("device.from_library"))}</div><div class="list">${missing}</div>` : ""}
    <div class="section-title">${esc(t("device.installed"))}</div><div class="list">${rows}</div>
    ${group.view.values?.["emkay.devices"]?.[d.device]?.v?.profile
      ? `<p><button class="btn small" data-act="keep-profile">${esc(t("profiles.keep"))}</button>
         <span class="hint">${esc(t("profiles.keep.hint"))}</span></p>` : ""}
    <button class="btn small bad" data-act="remove">${esc(t("device.remove"))}</button>`;
}

// a skill's settings, from its settingsmeta (the OVOS format), with the
// values the devices share
function settingsForm(skillId, meta) {
  const sections = meta?.skillMetadata?.sections || [];
  const fields = sections.flatMap((s) => s.fields || []).filter((f) => f.name && f.type !== "label");
  if (!fields.length) return "";
  const inputs = fields.map((f) => {
    const value = group.setting(skillId, f.name) ?? f.value ?? "";
    const label = esc(f.label || f.name);
    const name = `data-key="${esc(f.name)}"`;
    if (f.type === "checkbox") {
      const on = value === true || value === "true";
      return `<label class="check"><input type="checkbox" ${name} ${on ? "checked" : ""} data-string="${typeof f.value === "string"}"> ${label}</label>`;
    }
    if (f.type === "select") {
      const opts = String(f.options || "").split(";").filter(Boolean).map((o) => { const [l, v] = o.split("|"); return [l, v ?? l]; });
      return `<label>${label}<select ${name}>${opts.map(([l, v]) => `<option value="${esc(v)}" ${String(value) === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
    }
    const type = f.type === "number" ? "number" : f.type === "password" ? "password" : "text";
    return `<label>${label}<input type="${type}" ${name} value="${esc(value)}"></label>`;
  }).join("");
  return `<details data-open="${esc(skillId)}" ${open.has(skillId) ? "open" : ""}><summary class="muted">${esc(t("device.settings"))}</summary>
    <form class="form" data-settings="${esc(skillId)}">${inputs}
    <div><button class="btn small primary">${esc(t("settings.save"))}</button> <span class="hint" hidden>${esc(t("settings.saved"))}</span></div></form></details>`;
}

function skillsView() {
  const lib = group.library();
  if (!lib.length) return `<p class="muted">${esc(t("skills.none"))}</p>`;
  const devices = group.devices();
  return `<div class="list">${lib.map((pkg) => {
    const chips = devices.map((d) => {
      const p = pendingFor(d.device, pkg);
      const on = p ? p.do === "install" : pkg in d.here;
      return `<button class="chip ${p ? "pending" : ""}" aria-pressed="${on}" data-act="toggle" data-skill="${esc(pkg)}" data-device="${esc(d.device)}" title="${esc(p ? t("device.pending") : "")}">${esc(d.name)}</button>`;
    }).join("");
    return `<div class="item">${icon(pkg)}<div class="name">${esc(skillName(pkg))}<small>${esc(origin(pkg))}</small></div>
      <div class="chips">${chips}</div>
      <button class="link" data-act="forget" data-skill="${esc(pkg)}">${esc(t("skills.forget"))}</button></div>`;
  }).join("")}</div>`;
}

function storeView() {
  if (!store) { loadStore().then(render); return `<p class="muted">…</p>`; }
  const lib = new Set(group.library());
  const q = query.toLowerCase();
  const hits = Object.values(store).filter((s) => s.offered).filter((s) => !q || (skillName(s.package) + " " + s.package + " " +
    (s.texts?.[lang]?.description || s.texts?.["en-us"]?.description || "")).toLowerCase().includes(q)).slice(0, 60);
  return `<input class="search" id="q" type="search" value="${esc(query)}" placeholder="${esc(t("store.search"))}">
    <div class="list">${hits.map((s) => {
      const desc = s.texts?.[lang]?.description || s.texts?.["en-us"]?.description || "";
      return `<div class="item">${icon(s.package)}<div class="name">${esc(skillName(s.package))}<small>${esc(desc)}</small></div>
        ${lib.has(s.package) ? `<span class="muted">${esc(t("store.added"))}</span>`
          : `<button class="btn small primary" data-act="add" data-skill="${esc(s.package)}">${esc(t("store.add"))}</button>`}</div>`;
    }).join("")}</div>`;
}

function wire(view) {
  for (const b of view.querySelectorAll("[data-device]:not([data-act])")) b.onclick = () => { device = b.dataset.device; render(); };
  for (const el of view.querySelectorAll("[data-act]")) {
    el.onclick = async () => {
      const skill = el.dataset.skill;
      switch (el.dataset.act) {
        case "back": device = null; render(); break;
        case "remove":
          if (confirm(t("device.remove.sure"))) { group.remove(device); device = null; changed(); }
          break;
        case "install": group.order(device, "install", skill); changed(); break;
        case "uninstall": group.order(device, "uninstall", skill); changed(); break;
        case "toggle": {
          const d = group.devices().find((x) => x.device === el.dataset.device);
          const p = pendingFor(d.device, skill);
          const on = p ? p.do === "install" : skill in d.here;
          group.order(d.device, on ? "uninstall" : "install", skill);
          changed();
          break;
        }
        case "forget":
          if (confirm(t("skills.forget.sure", { skill: skillName(skill) }))) { group.forget(skill); changed(); }
          break;
        case "add": group.addToLibrary(skill); changed(); break;
        case "show-code": showCode(); break;
        case "keep-profile": keepProfile(device); break;
        case "drop-profile":
          if (confirm(t("profiles.remove.sure"))) { group.dropProfile(el.dataset.key); changed(); }
          break;
        case "do-install": doInstall(el); break;
        case "install-cancel": offer.reply?.({ op: "cancel" }); // falls through: back to the page
        case "install-close":
          offer = null;
          history.replaceState(null, "", location.pathname + (EMBED ? "#embed" : ""));
          render();
          break;
      }
    };
  }
  for (const c of view.querySelectorAll("[data-pick]")) {
    c.onchange = () => { c.checked ? offer.picked.add(c.dataset.pick) : offer.picked.delete(c.dataset.pick); };
  }
  for (const d of view.querySelectorAll("[data-open]")) {
    d.ontoggle = () => { d.open ? open.add(d.dataset.open) : open.delete(d.dataset.open); };
  }
  for (const form of view.querySelectorAll("[data-settings]")) {
    form.onsubmit = (e) => {
      e.preventDefault();
      for (const input of form.querySelectorAll("[data-key]")) {
        let v = input.type === "checkbox" ? input.checked : input.type === "number" ? Number(input.value) : input.value;
        if (input.type === "checkbox" && input.dataset.string === "true") v = String(v);
        if (group.setting(form.dataset.settings, input.dataset.key) !== v) group.setSetting(form.dataset.settings, input.dataset.key, v);
      }
      form.querySelector(".hint").hidden = false;
      clearTimeout(soon);
      soon = setTimeout(refresh, 1200);
    };
  }
  const likeSel = view.querySelector("#add-like");
  if (likeSel) likeSel.onchange = () => { like = likeSel.value; if ($("qr").querySelector("canvas")) showCode(); };
  const q = view.querySelector("#q");
  if (q) q.oninput = () => { query = q.value; const at = q.selectionStart; render(); const n = $("q"); n.focus(); n.setSelectionRange(at, at); };
}

async function showCode() {
  if (!window.qrcode) {
    await new Promise((ok, fail) => {
      const s = document.createElement("script");
      s.src = "vendor/qrcode/qrcode.js"; s.onload = ok; s.onerror = fail;
      document.head.appendChild(s);
    });
  }
  // a link to Emkay itself: scanned with a phone's camera, its Emkay opens
  // and joins (Emkay's #join=); copied, it can be pasted under Join, and
  // this page logs in with it too. The code after "#" stays in the browser
  const code = "https://app.emkay.ai/#join=" + group.code() + (like ? "&profile=" + encodeURIComponent(like) : "");
  const qr = window.qrcode(0, "M");
  window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs["UTF-8"];
  qr.addData(code, "Byte");
  qr.make();
  const n = qr.getModuleCount(), quiet = 4, cell = Math.max(3, Math.floor(260 / (n + 2 * quiet)));
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = (n + 2 * quiet) * cell;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.fillStyle = "#000";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) ctx.fillRect((x + quiet) * cell, (y + quiet) * cell, cell, cell);
  const copy = document.createElement("button");
  copy.className = "btn small";
  copy.textContent = t("add.copy");
  copy.onclick = () => navigator.clipboard.writeText(code).then(() => { copy.textContent = t("add.copied"); });
  $("qr").replaceChildren(canvas, copy);
}

// ------------------------------------------------------------ start
translate();
const fromLink = readCode(location.hash);       // my.emkay.ai/#join=<code>: the code never left this browser
if (fromLink && !group) await enter(() => Group.join(fromLink.secret, fromLink.storage, t("title")));
else if (location.hash.includes("join=")) history.replaceState(null, "", location.pathname);
render();
if (group) started();

function started() {
  loadStore().then(render);
  refresh();
  started.timer ??= setInterval(() => { if (group && document.visibilityState === "visible") refresh(); }, 30000);
}
