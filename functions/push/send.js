// Web Push sender (Cloudflare Pages Function, served at /push/send). Free: no paid service.
// The Apps Script (Code.gs / OT.gs) POSTs { secret, subs:[{endpoint,p256dh,auth}], title, body, url, tag } here;
// this function signs (VAPID) and encrypts (RFC 8291 aes128gcm) one push per phone and returns which ones are dead.
// Environment variables (Cloudflare Pages > Settings > Variables): PUSH_SECRET, VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT (mailto:...).
const enc = new TextEncoder();
const b64u = buf => { let s = ''; new Uint8Array(buf).forEach(c => { s += String.fromCharCode(c); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = s => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const b = atob(s); const o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; };
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; a.forEach(x => { o.set(x, p); p += x.length; }); return o; };

async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}

/** RFC 8291 aes128gcm body for one subscription. */
export async function encryptPayload(p256dh, auth, text) {
  const uaPub = unb64u(p256dh), authSecret = unb64u(auth);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256));
  const prk = await hkdf(authSecret, ecdh, cat(enc.encode('WebPush: info\0'), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, prk, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, prk, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const plain = cat(enc.encode(text), new Uint8Array([2]));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, plain));
  const rs = new Uint8Array([0, 0, 0x10, 0]);   // record size 4096
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}

/** VAPID Authorization header value for an endpoint. */
export async function vapidAuth(endpoint, pub, priv, subject) {
  const pubBytes = unb64u(pub);
  const jwk = { kty: 'EC', crv: 'P-256', x: b64u(pubBytes.slice(1, 33)), y: b64u(pubBytes.slice(33, 65)), d: priv };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head + '.' + claims)));
  return 'vapid t=' + head + '.' + claims + '.' + b64u(sig) + ', k=' + pub;
}

export async function onRequestPost({ request, env }) {
  let d;
  try { d = await request.json(); } catch (e) { return new Response('Bad request', { status: 400 }); }
  if (!env.PUSH_SECRET || d.secret !== env.PUSH_SECRET) return new Response('Forbidden', { status: 403 });
  if (!env.VAPID_PUBLIC || !env.VAPID_PRIVATE) return new Response('VAPID keys are not set', { status: 500 });
  const subs = Array.isArray(d.subs) ? d.subs.slice(0, 500) : [];
  const text = JSON.stringify({ title: String(d.title || 'ISI STEEL').slice(0, 80), body: String(d.body || '').slice(0, 300), url: String(d.url || './'), tag: String(d.tag || '') });
  const subject = env.VAPID_SUBJECT || 'mailto:admin@example.com';
  const dead = [], fail = [];
  let sent = 0;
  await Promise.all(subs.map(async s => {
    try {
      if (!/^https:\/\//.test(s.endpoint || '')) return;
      const body = await encryptPayload(s.p256dh, s.auth, text);
      const r = await fetch(s.endpoint, { method: 'POST', body, headers: {
        'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high',
        Authorization: await vapidAuth(s.endpoint, env.VAPID_PUBLIC, env.VAPID_PRIVATE, subject),
      } });
      if (r.status === 404 || r.status === 410) dead.push(s.endpoint); else if (r.ok) sent++; else fail.push(r.status);
    } catch (e) { fail.push(String(e).slice(0, 60)); }
  }));
  return new Response(JSON.stringify({ ok: true, sent, dead, fail: fail.slice(0, 3) }), { headers: { 'Content-Type': 'application/json' } });
}

export function onRequestGet() { return new Response('Push sender is running', { headers: { 'Content-Type': 'text/plain' } }); }
