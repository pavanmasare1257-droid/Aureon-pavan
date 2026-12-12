'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const loc = require('../phone-locator');

function boot() {
  loc._t.reset(); let clock = 1e12;
  const verifyAuth = (req, res, next) => { const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); if (!m) return res.status(401).json({}); req.verifiedUid = m[1]; next(); };
  const app = express(); app.use('/api/phoneloc', loc.createRouter({ express, verifyAuth, isOwnerUid: async (u) => u === 'owner' || u === 'owner2', now: () => clock }));
  return new Promise((resolve) => { const srv = app.listen(0, () => { const port = srv.address().port;
    const call = (method, path, headers, body) => new Promise((res) => { const d = body ? JSON.stringify(body) : null; const r = http.request({ port, path, method, headers: { ...(headers || {}), ...(d ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d) } : {}) } }, (rs) => { let b = ''; rs.on('data', (c) => (b += c)); rs.on('end', () => res({ status: rs.statusCode, json: JSON.parse(b || '{}') })); }); if (d) r.write(d); r.end(); });
    resolve({ call, tick: (ms) => { clock += ms; }, close: () => srv.close() }); }); });
}
const O = { authorization: 'Bearer owner' };

test('only the owner can register a phone; a stranger cannot, and there is a device cap', async () => {
  const h = await boot();
  assert.equal((await h.call('POST', '/api/phoneloc/register', {}, { name: 'x' })).status, 401);
  assert.equal((await h.call('POST', '/api/phoneloc/register', { authorization: 'Bearer stranger' }, { name: 'x' })).status, 403);
  for (let i = 0; i < 5; i++) assert.equal((await h.call('POST', '/api/phoneloc/register', O, { name: 'p' + i })).json.ok, true);
  assert.equal((await h.call('POST', '/api/phoneloc/register', O, { name: 'p6' })).status, 429);
  h.close();
});

test('report: key needed, positions validated, gps vs network recorded, hash never leaks, rate limit', async () => {
  const h = await boot();
  const r = (await h.call('POST', '/api/phoneloc/register', O, { name: 'Mera phone' })).json;
  assert.match(r.key, /^pdk_[a-f0-9]{10}\.[a-f0-9]{48}$/);
  const K = { 'x-device-key': r.key };
  assert.equal((await h.call('POST', '/api/phoneloc/report', { 'x-device-key': r.key.slice(0, -1) + '0' }, { lat: 19.07, lng: 72.87 })).status, 401);
  assert.equal((await h.call('POST', '/api/phoneloc/report', {}, { lat: 19.07, lng: 72.87 })).status, 401);
  for (const bad of [{ lat: 91, lng: 0 }, { lat: 'x', lng: 1 }, { lat: 0, lng: 0 }, { lat: 10, lng: 181 }]) assert.equal((await h.call('POST', '/api/phoneloc/report', K, bad)).status, 400, JSON.stringify(bad));
  const ok = (await h.call('POST', '/api/phoneloc/report', K, { lat: 19.0760, lng: 72.8777, acc: 12.4, src: 'gps', bat: 83 })).json;
  assert.equal(ok.ok, true); assert.equal(ok.live, false); assert.equal(ok.nextSec, 60);
  assert.equal((await h.call('POST', '/api/phoneloc/report', K, { lat: 19.1, lng: 72.9 })).json.skipped, true);   // < 4 s later
  h.tick(10000);
  await h.call('POST', '/api/phoneloc/report', K, { lat: 19.0770, lng: 72.8780, acc: 900, src: 'network', bat: 82 });
  const mine = (await h.call('GET', '/api/phoneloc/mine', O)).json.devices[0];
  assert.equal(mine.last.src, 'network'); assert.equal(mine.last.acc, 900); assert.equal(mine.name, 'Mera phone'); assert.equal(mine.trail.length, 2);
  assert.ok(!JSON.stringify(mine).includes('hash') && !JSON.stringify(mine).includes(r.key.split('.')[1]));
  assert.equal((await h.call('GET', '/api/phoneloc/mine', { authorization: 'Bearer owner2' })).json.devices.length, 0);   // another owner sees none of these phones
  h.close();
});

test('Sentinel list shows the phone; touchLive makes the phone report every 15 s; remove deletes; a removed key stops working', async () => {
  const h = await boot();
  const r = (await h.call('POST', '/api/phoneloc/register', O, { name: 'P' })).json, K = { 'x-device-key': r.key };
  await h.call('POST', '/api/phoneloc/report', K, { lat: 28.61, lng: 77.2, acc: 20, src: 'gps' });
  assert.equal(loc.list().length, 1); assert.equal(loc.list()[0].last.lat, 28.61);
  loc.touchLive();
  h.tick(6000);
  assert.deepEqual((await h.call('POST', '/api/phoneloc/report', K, { lat: 28.611, lng: 77.2, acc: 20, src: 'gps' })).json.nextSec, 15);
  assert.equal((await h.call('POST', '/api/phoneloc/remove', { authorization: 'Bearer owner2' }, { id: r.id })).status, 404);
  assert.equal((await h.call('POST', '/api/phoneloc/remove', O, { id: r.id })).json.ok, true);
  assert.equal(loc.list().length, 0);
  assert.equal((await h.call('POST', '/api/phoneloc/report', K, { lat: 28.6, lng: 77.2 })).status, 401);
  h.close();
});

test('lost phone: Lost mode makes it report every 15 s with nobody watching; ring is delivered ONCE and only to that phone; both can be switched off', async () => {
  const h = await boot();
  const a = (await h.call('POST', '/api/phoneloc/register', O, { name: 'A' })).json, b = (await h.call('POST', '/api/phoneloc/register', O, { name: 'B' })).json;
  const KA = { 'x-device-key': a.key }, KB = { 'x-device-key': b.key };
  const rep = async (K, lat) => (await h.call('POST', '/api/phoneloc/report', K, { lat, lng: 77.2, acc: 20, src: 'gps' })).json;
  assert.equal((await rep(KA, 28.61)).nextSec, 60); h.tick(6000);
  assert.equal(loc.setLost('nope', true), false);
  assert.equal(loc.setLost(a.id, true), true);
  let r = await rep(KA, 28.611); assert.equal(r.nextSec, 15); assert.equal(r.lost, true);
  loc.touchLive(); h.tick(6000);                                      // Sentinel opening/closing never shortens Lost mode
  assert.equal((await rep(KA, 28.612)).nextSec, 15);
  assert.equal((await rep(KB, 28.7)).lost, false);                    // the other phone is untouched
  assert.equal(loc.list().find((d) => d.id === a.id).lost, true);
  assert.equal(loc.ring('nope'), false); assert.equal(loc.ring(a.id), true);
  assert.equal(loc.list().find((d) => d.id === a.id).ringing, true);
  h.tick(6000); assert.equal((await rep(KB, 28.71)).ring, false);
  r = await rep(KA, 28.613); assert.equal(r.ring, true);
  h.tick(6000); assert.equal((await rep(KA, 28.614)).ring, false);    // not again
  assert.equal(loc.setLost(a.id, false), true);
  h.tick(6000); r = await rep(KA, 28.615); assert.equal(r.lost, false);
  h.close();
});
