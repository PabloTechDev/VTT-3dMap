/**
 * Xandre — tests/pr31-portal-vfx.test.mjs
 * PR 31 (Frente 3 — Portal interdimensional, VFX)
 *
 * Fail-before: na árvore PR 1–30 não existe `portalFeatures`
 * nem `tickPortal` — nenhum teste aqui passa sem a
 * implementação. O tick segue o padrão de `tickFire`/`tickSmoke`
 * (PR 3): uma única fonte MapLibre (`portal-source`), um tick
 * global a 100 ms, contagens na mesma ordem da fumaça.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { portalFeatures, createPortal, PORTAL_FX_MAX, PORTAL_MIN_ZOOM } from "../src/entities/portal.js";
import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeMarker, token, makeCtx } from "./fakes.mjs";

const D = (over = {}) => ({
  id: "obj-portal-1", type: "portal-interdimensional",
  cx: -46.62, cy: -23.6575, hx: 4.5, hy: 4.5, rot: 0, fx: 1, fy: 1,
  height: 9, color: "#7b5cff", alpha: 0, ...over,
});

function makeAppCtx() {
  FakeBroadcastChannel.reset();
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const loc = { href: "http://localhost/mapa3d.html", search: "" };
  const storage = createMemoryStorage();
  const ctx = {
    document: doc,
    window: win,
    location: loc,
    storage,
    search: "",
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: () => 0,
    setTimeout: (fn) => { fn(); return 0; },
    requestAnimationFrame: (fn) => { fn(1000); return 1; },
    now: () => 1000,
    registerDomContentLoaded: false,
    hooks: {},
  };
  return { app: createApp(ctx), doc, storage };
}

const ringKey = (f) => JSON.stringify(f.geometry.coordinates);
const validFeat = (f) => {
  assert.equal(f.type, "Feature");
  assert.equal(f.geometry.type, "Polygon");
  const ring = f.geometry.coordinates[0];
  assert.ok(ring.length >= 4, "anel curto demais");
  assert.deepEqual(ring[0], ring[ring.length - 1], "anel não fechado");
  assert.ok(Number.isFinite(f.properties.base) && Number.isFinite(f.properties.height));
  assert.ok(f.properties.base < f.properties.height, "feição sem volume");
  assert.equal(typeof f.properties.color, "string");
};

// ---------------------------------------------------------------------------
// portalFeatures (puro)
// ---------------------------------------------------------------------------

test("vfx: 1 portal com fx=1 gera 29 feições (4 raios + 14 partículas + 3 discos + 8 halo)", () => {
  const feats = portalFeatures(D(), 10);
  assert.equal(feats.length, 29);
  feats.forEach(validFeat);
});

test("vfx: fx=0 zera raios e partículas (só discos + halo); glow=0 tira o halo", () => {
  assert.equal(portalFeatures(D({ portalFx: 0 }), 10).length, 11); // 3 discos + 8 halo
  assert.equal(portalFeatures(D({ portalGlow: 0 }), 10).length, 21); // 4 + 14 + 3
  assert.equal(portalFeatures(D({ portalFx: 0, portalGlow: 0 }), 10).length, 3);
  assert.equal(portalFeatures(D({ portalFx: 0.5 }), 10).length, 20); // 2 + 7 + 3 + 8
});

test("vfx: raios não se repetem entre ticks (seed por tempo)", () => {
  const a = portalFeatures(D(), 10).slice(0, 4).map(ringKey);
  const b = portalFeatures(D(), 10.1).slice(0, 4).map(ringKey);
  const c = portalFeatures(D(), 10.2).slice(0, 4).map(ringKey);
  assert.notDeepEqual(a, b);
  assert.notDeepEqual(b, c);
  assert.notDeepEqual(a, c);
  // mesmo instante, mesmo resultado (determinístico)
  assert.deepEqual(a, portalFeatures(D(), 10).slice(0, 4).map(ringKey));
});

test("vfx: partículas orbitam (mudam de lugar com o tempo) e discos pulsam", () => {
  const at = (t) => portalFeatures(D(), t);
  const partsA = at(10).slice(4, 18).map(ringKey);
  const partsB = at(11).slice(4, 18).map(ringKey);
  assert.notDeepEqual(partsA, partsB);
  const discsA = at(10).slice(18, 21).map(ringKey);
  const discsB = at(10.5).slice(18, 21).map(ringKey);
  assert.notDeepEqual(discsA, discsB);
});

test("vfx: cores do portal entram no VFX (raios, partículas e discos)", () => {
  const feats = portalFeatures(D({
    color: "#ff0000", portalColor2: "#00ff00", portalBoltColor: "#0000ff", portalParticleColor: "#ffff00",
  }), 10);
  assert.equal(feats.length, 29);
  // raios: azul misturado com branco pelo brilho (glow=1 → 25%)
  const bolts = feats.slice(0, 4);
  assert.ok(bolts.every((f) => f.properties.color === "rgb(64,64,255)"));
  // partículas: amarelo misturado com branco (glow=1 → 20%)
  const parts = feats.slice(4, 18);
  assert.ok(parts.every((f) => f.properties.color === "rgb(255,255,51)"));
  // energia interna mistura vermelho e verde, com pulsação (cores diferem entre discos)
  const discs = feats.slice(18, 21);
  assert.ok(discs.every((f) => f.properties.color.startsWith("rgb(")));
  assert.ok(new Set(discs.map((f) => f.properties.color)).size > 1);
});

// ---------------------------------------------------------------------------
// tickPortal (app real)
// ---------------------------------------------------------------------------

test("vfx: tick altera a portal-source entre dois instantes e limpa sem portais", () => {
  const { app } = makeAppCtx();
  app.bootstrap();
  app.runtime.map.fire("load");
  const src = app.runtime.map.getSource("portal-source");
  assert.ok(src, "portal-source não criada pelo initMap");
  app.state.drawings.push(D());
  app.portal.tickPortal(100000);
  assert.equal(src.data.features.length, 29);
  assert.equal(src.sets, 1);
  const first = JSON.stringify(src.data);
  app.portal.tickPortal(100100);
  assert.equal(src.sets, 2);
  assert.notEqual(JSON.stringify(src.data), first);
  // sem portais, limpa a fonte (como o tickFire)
  app.state.drawings = [];
  app.portal.tickPortal(100200);
  assert.deepEqual(src.data, { type: "FeatureCollection", features: [] });
});

test("vfx: zoom baixo desliga o VFX e o tick não toca na fumaça", () => {
  const { app } = makeAppCtx();
  app.bootstrap();
  app.runtime.map.fire("load");
  app.state.drawings.push(D());
  const src = app.runtime.map.getSource("portal-source");
  const smoke = app.runtime.map.getSource("smoke-source");
  app.portal.tickPortal(100000);
  assert.equal(src.data.features.length, 29);
  const smokeSets = smoke.sets;
  // zoom 13 < PORTAL_MIN_ZOOM (14): limpa e não escreve de novo
  app.runtime.map.zoom = 13;
  assert.equal(PORTAL_MIN_ZOOM, 14);
  app.portal.tickPortal(100100);
  assert.deepEqual(src.data, { type: "FeatureCollection", features: [] });
  assert.equal(smoke.sets, smokeSets, "o tick do portal mexeu na fonte da fumaça");
  // zoom de volta: o VFX volta
  app.runtime.map.zoom = 16;
  app.portal.tickPortal(100200);
  assert.equal(src.data.features.length, 29);
});

test("vfx: teto de feições por tick (3 portais não passam de PORTAL_FX_MAX)", () => {
  const { app } = makeAppCtx();
  app.bootstrap();
  app.runtime.map.fire("load");
  for (let i = 0; i < 3; i++)
    app.state.drawings.push(D({ id: `obj-portal-${i}`, cx: -46.62 + i * 0.001 }));
  const src = app.runtime.map.getSource("portal-source");
  app.portal.tickPortal(100000);
  assert.equal(src.data.features.length, PORTAL_FX_MAX);
  assert.equal(PORTAL_FX_MAX, 60);
});

test("vfx: tickPortal sem mapa carregado não lança nem escreve", () => {
  const ctx = makeCtx();
  const portal = createPortal({
    state: ctx.state, geo: ctx.geo, runtime: { ...ctx.runtime, mapLoaded: false },
    fog: ctx.fog, poles: ctx.poles, gizmo: ctx.gizmo, hooks: ctx.hooks,
  });
  ctx.state.drawings.push(D());
  assert.doesNotThrow(() => portal.tickPortal(100000));
});

test("vfx: ocupantes do portal continuam visíveis no VFX (o tick não apaga a fonte deles)", () => {
  const { app } = makeAppCtx();
  app.bootstrap();
  app.runtime.map.fire("load");
  const portal = D();
  app.state.drawings.push(portal);
  const t = token("tok-1", { name: "Jotaro" });
  app.state.tokens.push(t);
  app.portal.boardPortal([t], portal);
  app.portal.tickPortal(100000);
  const src = app.runtime.map.getSource("portal-source");
  assert.equal(src.data.features.length, 29);
  assert.equal(t.inPortal, portal.id);
});
