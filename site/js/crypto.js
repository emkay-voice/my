// Sealing a member's file, exactly as ovos-PHAL-plugin-sync does it
// (ovos_phal_plugin_sync/crypto.py): two keys from the group's secret,
// HMAC-SHA256 in counter mode as the key stream under a random nonce, and an
// HMAC-SHA256 tag over version, nonce and ciphertext (encrypt-then-MAC).
// The browser's own WebCrypto does the HMAC; nothing is sent anywhere.

const VERSION = 1, NONCE = 16, TAG = 32;
const enc = new TextEncoder();

export class SealError extends Error {}

function b64urlBytes(text) {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export function bytesB64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmacKey(raw) {
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

async function hmac(key, data) {
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, data));
}

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

function secretBytes(secret) {
  const raw = b64urlBytes(secret);
  if (raw.length !== 32) throw new SealError("a secret is 32 bytes");
  return raw;
}

async function keys(secret) {
  const k = await hmacKey(secretBytes(secret));
  const e = await hmac(k, enc.encode("ovos-sync encrypt\x01"));
  const m = await hmac(k, enc.encode("ovos-sync authenticate\x01"));
  return [await hmacKey(e), await hmacKey(m)];
}

async function stream(key, nonce, data) {
  const out = new Uint8Array(data.length);
  for (let block = 0; block < data.length; block += 32) {
    const counter = new Uint8Array(8);
    new DataView(counter.buffer).setBigUint64(0, BigInt(block));
    const pad = await hmac(key, concat(nonce, counter));
    for (let i = 0; i < 32 && block + i < data.length; i++) out[block + i] = data[block + i] ^ pad[i];
  }
  return out;
}

export function newSecret() {
  return bytesB64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function seal(secret, plain) {
  const [e, m] = await keys(secret);
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE));
  const body = concat(new Uint8Array([VERSION]), nonce, await stream(e, nonce, plain));
  return concat(body, await hmac(m, body));
}

export async function unseal(secret, sealed) {
  if (sealed.length < 1 + NONCE + TAG || sealed[0] !== VERSION) throw new SealError("not a sealed file of a known version");
  const [e, m] = await keys(secret);
  const body = sealed.slice(0, -TAG), tag = sealed.slice(-TAG);
  const want = await hmac(m, body);
  let diff = 0;
  for (let i = 0; i < TAG; i++) diff |= want[i] ^ tag[i];
  if (diff) throw new SealError("sealed with another secret, or changed");
  return stream(e, body.slice(1, 1 + NONCE), body.slice(1 + NONCE));
}

export async function groupId(secret) {
  const k = await hmacKey(secretBytes(secret));
  const h = await hmac(k, enc.encode("ovos-sync group\x01"));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

export const sealJSON = async (secret, obj) => seal(secret, enc.encode(JSON.stringify(obj)));
export const unsealJSON = async (secret, bytes) => JSON.parse(new TextDecoder().decode(await unseal(secret, bytes)));
