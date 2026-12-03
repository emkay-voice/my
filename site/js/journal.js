// A member's file and all of them put together - the same as
// ovos_phal_plugin_sync/journal.py, so this page and the devices always
// agree: events and orders are the union by id; values, settings, config and
// the library go to the newest change per key (time, then member id); here,
// meta and applied stay each device's own.

export const VERSION = 1;

export function empty(device, name, kind = "page") {
  return { v: VERSION, device, name, kind, seen: 0, seq: 0, events: [], values: {}, settings: {},
    config: {}, library: {}, orders: [], applied: [], here: {}, meta: {}, removed: {} };
}

const now = () => Date.now() / 1000;

/** This page's own file, changed only through these methods. */
export class Journal {
  constructor(data) {
    this.data = data;
    for (const [k, v] of Object.entries(empty("", ""))) if (!(k in data)) data[k] = structuredClone(v);
    this.dirty = false;
  }
  get device() { return this.data.device; }
  nextId() { this.data.seq += 1; return `${this.device}:${this.data.seq}`; }
  /** how: {source} (a GitHub address) or {package: {file, wheel, sha256}}, for a skill not on PyPI. */
  addOrder(to, what, skill, how = {}) {
    const order = { id: this.nextId(), t: now(), to, do: what, skill,
      ...(how.source ? { source: how.source } : {}), ...(how.package ? { package: how.package } : {}) };
    this.data.orders.push(order);
    this.dirty = true;
    return order;
  }
  set(section, group, key, value) {
    (this.data[section][group] ??= {})[key] = { v: value, t: now() };
    this.dirty = true;
  }
  setFlat(section, key, entry) {
    this.data[section][key] = { ...entry, t: now() };
    this.dirty = true;
  }
  forgetBefore(t) {
    for (const section of ["events", "orders"]) {
      const keep = this.data[section].filter((e) => e.t >= t);
      if (keep.length !== this.data[section].length) { this.data[section] = keep; this.dirty = true; }
    }
  }
  stamped() { this.data.seen = now(); return this.data; }
}

// Python compares (t, device) tuples; strings compare the same way here
const newer = (a, aDev, b, bDev) => (a.t ?? 0) > (b.t ?? 0) || ((a.t ?? 0) === (b.t ?? 0) && aDev > bDev);

export function merge(files) {
  const out = { events: [], orders: [], values: {}, settings: {}, config: {}, library: {}, removed: {}, devices: [],
    meta: {}, applied: new Set(), winners: {} };
  const seen = new Set();
  const sorted = [...files].sort((a, b) => ((a.device ?? "") < (b.device ?? "") ? -1 : (a.device ?? "") > (b.device ?? "") ? 1 : 0));
  for (const f of sorted) {
    const dev = f.device ?? "", name = f.name ?? dev, here = f.here ?? {};
    out.devices.push({ device: dev, name, kind: f.kind ?? "device", seen: f.seen ?? 0,
      events: (f.events ?? []).length, skills: Object.keys(here).length, here });
    out.meta[dev] = f.meta ?? {};
    for (const id of f.applied ?? []) out.applied.add(id);
    for (const section of ["events", "orders"]) {
      for (const e of f[section] ?? []) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        out[section].push({ ...e, device: dev, by: name });
      }
    }
    for (const section of ["values", "settings"]) {
      for (const [group, entries] of Object.entries(f[section] ?? {})) {
        for (const [key, entry] of Object.entries(entries)) {
          const w = `${section}\u0000${group}\u0000${key}`;
          const have = (out[section][group] ??= {})[key];
          if (have === undefined || newer(entry, dev, have, out.winners[w])) {
            out[section][group][key] = structuredClone(entry);
            out.winners[w] = dev;
          }
        }
      }
    }
    for (const section of ["config", "library", "removed"]) {
      for (const [key, entry] of Object.entries(f[section] ?? {})) {
        const w = `${section}\u0000\u0000${key}`;
        const have = out[section][key];
        if (have === undefined || newer(entry, dev, have, out.winners[w])) {
          out[section][key] = structuredClone(entry);
          out.winners[w] = dev;
        }
      }
    }
  }
  // a member taken off the list is not shown; what it did still counts. One
  // that writes again after it was removed is in use, and is shown again
  out.devices = out.devices.filter((d) => d.seen > (out.removed[d.device]?.t ?? -1));
  for (const section of ["events", "orders"]) {
    out[section].sort((a, b) => (a.t ?? 0) - (b.t ?? 0) || ((a.id ?? "") < (b.id ?? "") ? -1 : 1));
  }
  return out;
}
