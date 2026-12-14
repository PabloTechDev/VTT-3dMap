/**
 * Xandre — tests/pr31-portal.test.mjs
 * PR 31 (Frente 3 — Portal interdimensional)
 *
 * Fail-before: na árvore PR 1–30 não existe o tipo
 * `portal-interdimensional` — o registro tem 50 tipos, o
 * sanitize descarta o id novo, não há campo `inPortal` no
 * token (o save o apaga), não há embarque sem cap nem VFX de
 * portal. Padrão: tests/pr30-structures.test.mjs (PR 30) para
 * o registro/geometria e tests/vehicle-chase-sync.test.mjs
 * (PR 29) para o app REAL via `createApp`, sem injetar os
 * hooks sob teste no ctx.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { list, get } from "../src/entities/structures/registry.js";
import { portalInterdimensional } from "../src/entities/structures/portal-interdimensional.js";
import {
  OBJ_TYPES, OBJ_LABEL, OBJ_COLOR, OBJ_DEF_H,
  POINT_MODES, PROP_TYPES, VEHICLE_SPEC, isVehicle, isPortal,
} from "../src/entities/specs.js";
import { sanitizeObject, objectParts, portalFxSettings } from "../src/entities/objects.js";
import { tokenPosition } from "../src/core/geo.js";
import { createPortal, collectPortals } from "../src/entities/portal.js";
import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeMarker, token, makeCtx } from "./fakes.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf-8");
const D = (over = {}) => ({
  id: "obj-portal-1", type: "portal-interdimensional",
  cx: -46.62, cy: -23.6575, hx: 4.5, hy: 4.5, rot: 0, fx: 1, fy: 1,
  height: 9, color: "#7b5cff", alpha: 0, ...over,
});
const MAX_CAP = Math.max(...Object.values(VEHICLE_SPEC).map((v) => v.cap));

function makeAppCtx({ search = "" } = {}) {
  FakeBroadcastChannel.reset();
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const loc = { href: `http://localhost/mapa3d.html${search}`, search };
  const storage = createMemoryStorage();
  const intervals = [];
  const ctx = {
    document: doc,
    window: win,
    location: loc,
    storage,
    search,
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    setTimeout: (fn, ms) => { fn(); return 0; },
    requestAnimationFrame: (fn) => { fn(1000); return 1; },
    now: () => 1000,
    registerDomContentLoaded: false,
    hooks: {},
  };
  const app = createApp(ctx);
  return { app, doc, win, loc, storage, intervals, ctx };
}

/** App real com mapa carregado, um portal e N tokens no mapa. */
function appWithPortal(nTokens = 3) {
  const { app, doc, storage } = makeAppCtx();
  app.bootstrap();
  app.runtime.map.fire("load");
  const portal = D();
  app.state.drawings.push(portal);
  const toks = [];
  for (let i = 0; i < nTokens; i++) {
    const t = token(`tok-${i + 1}`, { name: `Token ${i + 1}`, col: 10 + i, row: 10 });
    app.state.tokens.push(t);
    toks.push(t);
  }
  return { app, doc, storage, portal, toks };
}

// ---------------------------------------------------------------------------
// Registro
// ---------------------------------------------------------------------------

test("portal: registro tem 72 tipos (PR 59) e o portal é utilidade/point, 9 m, roxo/azul", () => {
  assert.equal(list().length, 72); // PR 59
  assert.deepEqual(get("portal-interdimensional"), portalInterdimensional);
  assert.equal(portalInterdimensional.category, "utilidade");
  assert.equal(portalInterdimensional.geometry, "point");
  assert.equal(portalInterdimensional.height, 9);
  assert.equal(portalInterdimensional.color, "#7b5cff");
  assert.ok(OBJ_TYPES.includes("portal-interdimensional"));
  assert.equal(OBJ_LABEL["portal-interdimensional"], "Portal interdimensional");
  assert.equal(OBJ_COLOR["portal-interdimensional"], "#7b5cff");
  assert.equal(OBJ_DEF_H["portal-interdimensional"], 9);
  assert.ok(POINT_MODES.includes("portal-interdimensional"));
  assert.ok(PROP_TYPES.includes("portal-interdimensional"));
  assert.equal(isPortal({ type: "portal-interdimensional" }), true);
  assert.equal(isPortal({ type: "car" }), false);
  assert.equal(isVehicle({ type: "portal-interdimensional" }), false);
  assert.equal(VEHICLE_SPEC["portal-interdimensional"], undefined);
});

test("portal: botão no painel e símbolo no mapa3d.html", () => {
  const html = read("mapa3d.html");
  assert.ok(html.includes('data-draw="portal-interdimensional"'), "falta o botão de construção");
  assert.ok(html.includes('id="i-portal"'), "falta o símbolo SVG do portal");
  for (const id of ["portal-fields", "portal-color2", "portal-bolt-color", "portal-particle-color", "portal-glow", "portal-glow-out", "portal-fx", "portal-fx-out"])
    assert.ok(html.includes(`id="${id}"`), `falta #${id} no painel`);
  const css = read("mapa3d.css");
  assert.ok(css.includes("#portal-fields"), "falta o estilo da seção do portal");
  assert.ok(css.includes("#obj-panel input[type=\"range\"]"), "falta o alvo touch dos ranges do painel");
});

// ---------------------------------------------------------------------------
// Geometria
// ---------------------------------------------------------------------------

test("portal: geometria tem anel, discos em camadas, anéis, metais, fragmentos e inscrições", () => {
  const parts = objectParts(D());
  // pedestal (1) + 12 aduelas do anel + 3 discos + 16 aduelas
  // dos anéis concêntricos + 4 pilares + remate (1) + 6
  // fragmentos + 8 inscrições = 51 peças
  assert.equal(parts.length, 51);
  for (const p of parts) {
    assert.ok(Array.isArray(p.pts) && p.pts.length >= 3, "peça sem polígono");
    assert.ok(p.base < p.height, "peça sem volume");
    assert.match(p.color, /^(#[0-9a-f]{6}|rgb\(\d+,\d+,\d+\))$/);
  }
  // discos de energia: 3 alturas diferentes = profundidade, não um disco plano
  const discs = parts.filter((p) => p.base > 1 && p.base < 8 && p.pts.length === 16);
  assert.ok(discs.length >= 3, "faltam os discos em camadas");
  const bases = [...new Set(discs.map((p) => p.base))];
  assert.ok(bases.length >= 3, "os discos estão todos na mesma altura");
  // determinística: mesmo seed, mesmas peças
  assert.deepEqual(objectParts(D()), objectParts(D()));
  // o anel é oco: as aduelas ficam entre 0,78R e R do centro
  const ring = parts.slice(1, 13);
  for (const p of ring) {
    for (const [u, v] of p.pts) {
      const r = Math.hypot(u, v);
      assert.ok(r >= 4.5 * 0.77 && r <= 4.5 * 1.01, `ponto do anel fora da coroa: r=${r}`);
    }
  }
});

// ---------------------------------------------------------------------------
// Schema de cores
// ---------------------------------------------------------------------------

test("portal: sanitize preserva as cores e trava as intensidades em 0–1", () => {
  const d = sanitizeObject(D({
    portalColor2: "#ff0000", portalBoltColor: "#00ff00", portalParticleColor: "#0000ff",
    portalGlow: 0.5, portalFx: 0.25,
  }), 0);
  assert.equal(d.portalColor2, "#ff0000");
  assert.equal(d.portalBoltColor, "#00ff00");
  assert.equal(d.portalParticleColor, "#0000ff");
  assert.equal(d.portalGlow, 0.5);
  assert.equal(d.portalFx, 0.25);
  const bad = sanitizeObject(D({
    portalColor2: "vermelho", portalBoltColor: "#zzz", portalParticleColor: null,
    portalGlow: 5, portalFx: -2,
  }), 0);
  assert.equal(bad.portalColor2, "#ac81ff"); // derivado de color
  assert.equal(bad.portalBoltColor, "#ffffff");
  assert.equal(bad.portalParticleColor, "#c593ff"); // derivado de color
  assert.equal(bad.portalGlow, 1);
  assert.equal(bad.portalFx, 0);
});

test("portal: save antigo sem os campos vira defaults derivados de color", () => {
  const d = sanitizeObject(D(), 0);
  assert.equal(d.portalColor2, "#ac81ff");
  assert.equal(d.portalBoltColor, "#ffffff");
  assert.equal(d.portalParticleColor, "#c593ff");
  assert.equal(d.portalGlow, 1);
  assert.equal(d.portalFx, 1);
  // portalFxSettings é a fonte única dos defaults (mesmo sem sanitize)
  const s = portalFxSettings({ type: "portal-interdimensional", color: "#7b5cff" });
  assert.equal(s.color, "#7b5cff");
  assert.equal(s.color2, "#ac81ff");
  assert.equal(s.particle, "#c593ff");
  assert.equal(s.bolt, "#ffffff");
  assert.equal(s.glow, 1);
  assert.equal(s.fx, 1);
  // outros tipos NÃO ganham os campos
  const rect = sanitizeObject({ id: "x", type: "rect", cx: -46.62, cy: -23.6575, hx: 5, hy: 5, rot: 0, height: 12, color: "#6f5a8d" }, 0);
  assert.equal(rect.portalColor2, undefined);
  assert.equal(rect.portalFx, undefined);
});

test("portal: round-trip save/export/import preserva as cores; save antigo migra", () => {
  const { app, storage, portal, toks } = appWithPortal(1);
  Object.assign(portal, {
    portalColor2: "#112233", portalBoltColor: "#445566", portalParticleColor: "#778899",
    portalGlow: 0.4, portalFx: 0.7,
  });
  app.store.persistState();
  const raw = storage.getItem(app.store.storageKey);
  assert.ok(raw);
  const payload = JSON.parse(raw);
  const saved = payload.drawings.find((d) => d.id === portal.id);
  assert.equal(saved.portalColor2, "#112233");
  assert.equal(saved.portalBoltColor, "#445566");
  assert.equal(saved.portalParticleColor, "#778899");
  assert.equal(saved.portalGlow, 0.4);
  assert.equal(saved.portalFx, 0.7);
  // export/import: o payload volta inteiro pelo applyPayload
  const fresh = makeAppCtx();
  fresh.app.store.applyPayload(JSON.parse(raw));
  const back = fresh.app.state.drawings.find((d) => d.id === portal.id);
  assert.equal(back.portalColor2, "#112233");
  assert.equal(back.portalBoltColor, "#445566");
  assert.equal(back.portalParticleColor, "#778899");
  assert.equal(back.portalGlow, 0.4);
  assert.equal(back.portalFx, 0.7);
  // save antigo (sem os campos): o import materializa os defaults
  const old = JSON.parse(raw);
  const oldPortal = old.drawings.find((d) => d.id === portal.id);
  delete oldPortal.portalColor2;
  delete oldPortal.portalBoltColor;
  delete oldPortal.portalParticleColor;
  delete oldPortal.portalGlow;
  delete oldPortal.portalFx;
  const migrated = makeAppCtx();
  migrated.app.store.applyPayload(old);
  const m = migrated.app.state.drawings.find((d) => d.id === portal.id);
  assert.equal(m.portalColor2, "#ac81ff");
  assert.equal(m.portalBoltColor, "#ffffff");
  assert.equal(m.portalFx, 1);
  assert.equal(toks.length, 1);
});

// ---------------------------------------------------------------------------
// Construção
// ---------------------------------------------------------------------------

test("portal: placePointObject cria o portal com 9 m de diâmetro e 9 m de altura", () => {
  const { app } = makeAppCtx();
  app.bootstrap();
  app.build.placePointObject("portal-interdimensional", { lng: -46.62, lat: -23.6575 });
  const d = app.state.drawings.find((x) => x.type === "portal-interdimensional");
  assert.ok(d, "o portal não foi criado");
  assert.equal(d.hx, 4.5);
  assert.equal(d.hy, 4.5);
  assert.equal(d.height, 9);
  assert.equal(d.color, "#7b5cff");
  assert.equal(d.portalColor2, "#ac81ff");
});

// ---------------------------------------------------------------------------
// Embarque (sem limite) e saída
// ---------------------------------------------------------------------------

test(`portal: embarcam ${MAX_CAP + 1} tokens — mais que o cap de qualquer veículo (${MAX_CAP}, metrô)`, () => {
  assert.equal(MAX_CAP, 99); // o teto atual é o metrô; se mudar, o teste acompanha
  const { app, portal, toks } = appWithPortal(MAX_CAP + 1);
  app.portal.boardPortal(toks, portal);
  assert.equal(app.portal.portalOccupants(portal).length, MAX_CAP + 1);
  for (const t of toks) assert.equal(t.inPortal, portal.id);
  // sem cap fixo: embarcar mais um também funciona
  const extra = token("tok-extra", { name: "Extra" });
  app.state.tokens.push(extra);
  app.portal.boardPortal([extra], portal);
  assert.equal(extra.inPortal, portal.id);
  assert.equal(app.portal.portalOccupants(portal).length, MAX_CAP + 2);
});

test("portal: veículos continuam com cap (metrô só leva 99)", () => {
  const { app } = makeAppCtx();
  app.bootstrap();
  app.runtime.map.fire("load");
  const metro = { id: "obj-metro", type: "metro", cx: -46.62, cy: -23.6575, hx: 20.4, hy: 1.4, rot: 0, fx: 1, fy: 1, height: 3.7, color: "#8f63d9", alpha: 0, faulty: false, lights: false };
  app.state.drawings.push(metro);
  const toks = [];
  for (let i = 0; i < 100; i++) {
    const t = token(`tok-${i}`, { name: `T${i}` });
    app.state.tokens.push(t);
    toks.push(t);
  }
  app.vehicles.boardCar(toks, metro);
  assert.equal(app.vehicles.carPassengers(metro).length, 99);
  assert.equal(toks[99].inCar, null);
});

test("portal: gesto de embarque é o dos veículos — selecionar tokens e clicar no portal", () => {
  const { app, portal, toks } = appWithPortal(3);
  app.state.selectedTokenIds = toks.map((t) => t.id);
  app.state.selectedTokenId = toks[2].id;
  app.portal.onPortalClicked(portal);
  for (const t of toks) assert.equal(t.inPortal, portal.id);
  assert.equal(app.state.selectedTokenIds.length, 0); // seleção limpa, como no carro
});

test("portal: clicar sem tokens selecionados só seleciona o portal", () => {
  const { app, portal } = appWithPortal(1);
  app.portal.onPortalClicked(portal);
  assert.equal(app.state.selectedObjectId, portal.id);
  assert.equal(app.portal.portalOccupants(portal).length, 0);
});

test("portal: saída pelo mesmo gesto do carro — selecionar o ocupante e clicar fora", () => {
  const { app, portal, toks } = appWithPortal(3);
  app.portal.boardPortal(toks, portal);
  const [first, second] = toks;
  // seleciona o ocupante (como pelo chip do badge) e clica fora
  app.tokens.selectToken(first.id);
  const cell = app.geo.lngLatToCell(portal.cx, portal.cy);
  app.vehicles.moveSelectedTokensTo([first], { col: cell.col + 2, row: cell.row + 2 }, { lng: portal.cx + 0.001, lat: portal.cy + 0.001 });
  assert.equal(first.inPortal, null);
  assert.equal(first.col, cell.col + 2);
  assert.equal(second.inPortal, portal.id); // os outros ficam
  // saída direta também funciona
  app.portal.exitPortal([second], cell, { lng: portal.cx, lat: portal.cy });
  assert.equal(second.inPortal, null);
});

test("portal: token dentro não anda com as setas nem entra na caixa de seleção", () => {
  const { app, portal, toks } = appWithPortal(2);
  app.portal.boardPortal(toks, portal);
  // setas com o ocupante selecionado: não anda, avisa para clicar fora
  const before = [toks[0].col, toks[0].row];
  app.tokens.selectToken(toks[0].id);
  app.events.handleKeyDown({ key: "ArrowRight", ctrlKey: false, metaKey: false, altKey: false, preventDefault() {} });
  assert.deepEqual([toks[0].col, toks[0].row], before);
  assert.equal(toks[0].inPortal, portal.id);
});

test("portal: marcador do ocupante some do mapa (como no carro) e volta ao sair", () => {
  const { app, portal, toks } = appWithPortal(1);
  const [t] = toks;
  app.tokens.syncTokenMarkers();
  const entry = app.runtime.tokenMarkers.get(t.id);
  assert.ok(entry, "marcador não criado");
  assert.notEqual(entry.el.style.display, "none");
  app.portal.boardPortal([t], portal);
  assert.equal(entry.el.style.display, "none");
  const cell = app.geo.lngLatToCell(portal.cx, portal.cy);
  app.portal.exitPortal([t], cell, { lng: portal.cx, lat: portal.cy });
  assert.notEqual(entry.el.style.display, "none");
});

// ---------------------------------------------------------------------------
// Mover / apagar com tokens dentro
// ---------------------------------------------------------------------------

test("portal: mover o portal leva os ocupantes (posição e célula acompanham)", () => {
  const { app, portal, toks } = appWithPortal(2);
  app.portal.boardPortal(toks, portal);
  const getObject = (id) => app.state.drawings.find((d) => d.id === id) || null;
  const pos = (t) => tokenPosition(app.geo, t, { getObject, snapToGrid: true });
  assert.deepEqual(pos(toks[0]), [portal.cx, portal.cy]);
  // arrasta o portal para outro lugar
  portal.cx = -46.615;
  portal.cy = -23.655;
  app.portal.tickPortal(200000);
  assert.deepEqual(pos(toks[0]), [-46.615, -23.655]);
  const cell = app.geo.lngLatToCell(-46.615, -23.655);
  assert.equal(toks[0].col, cell.col);
  assert.equal(toks[0].row, cell.row);
  assert.equal(toks[0].inPortal, portal.id); // continuam dentro
});

test("portal: apagar o portal solta os ocupantes ao redor dele", () => {
  const { app, portal, toks } = appWithPortal(3);
  app.portal.boardPortal(toks, portal);
  app.build.deleteObject(portal.id);
  assert.equal(app.state.drawings.some((d) => d.id === portal.id), false);
  const cell = app.geo.lngLatToCell(portal.cx, portal.cy);
  for (const t of toks) {
    assert.equal(t.inPortal, null);
    assert.ok(Math.abs(t.col - cell.col) <= 2 && Math.abs(t.row - cell.row) <= 2, "ocupante solto longe demais do portal");
  }
});

test("portal: duplicar o portal não leva os ocupantes junto", () => {
  const { app, portal, toks } = appWithPortal(2);
  app.portal.boardPortal(toks, portal);
  app.gizmo.selectObject(portal.id);
  app.build.duplicateSelected();
  const copies = app.state.drawings.filter((d) => d.type === "portal-interdimensional");
  assert.equal(copies.length, 2);
  const copy = copies.find((d) => d.id !== portal.id);
  assert.equal(app.portal.portalOccupants(copy).length, 0);
  assert.equal(app.portal.portalOccupants(portal).length, 2);
});

// ---------------------------------------------------------------------------
// Sincronização / save
// ---------------------------------------------------------------------------

test("portal: inPortal viaja no save/broadcast e órfão volta ao mapa no load", () => {
  const { app, portal, toks } = appWithPortal(2);
  app.portal.boardPortal(toks, portal);
  const payload = app.store.buildSavePayload();
  assert.equal(payload.tokens.find((t) => t.id === toks[0].id).inPortal, portal.id);
  // o estado recebido (aba dos jogadores / Firebase) aplica igual
  const other = makeAppCtx();
  other.app.store.applyPayload(JSON.parse(JSON.stringify(payload)));
  assert.equal(other.app.state.tokens.find((t) => t.id === toks[0].id).inPortal, portal.id);
  // portal apagado no payload: o ocupante volta ao mapa
  const orphan = JSON.parse(JSON.stringify(payload));
  orphan.drawings = orphan.drawings.filter((d) => d.id !== portal.id);
  const third = makeAppCtx();
  third.app.store.applyPayload(orphan);
  assert.equal(third.app.state.tokens.find((t) => t.id === toks[0].id).inPortal, null);
});

test("portal: pickPortal acha o portal pelo hitFootprint (fallback sem MapLibre)", () => {
  const ctx = makeCtx();
  const portal = createPortal({
    state: ctx.state, geo: ctx.geo, runtime: ctx.runtime,
    fog: ctx.fog, poles: ctx.poles, gizmo: ctx.gizmo, hooks: ctx.hooks,
  });
  const d = D();
  ctx.state.drawings.push(d);
  assert.equal(portal.pickPortal({ x: 400, y: 300 }, { lng: -46.62, lat: -23.6575 }), d);
  assert.equal(portal.pickPortal({ x: 400, y: 300 }, { lng: -46.5, lat: -23.6 }), null);
  assert.deepEqual(collectPortals(ctx.state.drawings), [d]);
});

// ---------------------------------------------------------------------------
// Painel de propriedades
// ---------------------------------------------------------------------------

test("portal: painel mostra os campos do portal só quando a seleção é portal", () => {
  const { app, doc, portal, toks } = appWithPortal(1);
  const fields = doc.getElementById("portal-fields");
  app.gizmo.selectObject(portal.id);
  assert.equal(fields.hidden, false);
  assert.equal(doc.getElementById("portal-color2").value, "#ac81ff");
  assert.equal(doc.getElementById("portal-bolt-color").value, "#ffffff");
  assert.equal(doc.getElementById("portal-particle-color").value, "#c593ff");
  assert.equal(doc.getElementById("portal-glow").value, 100);
  assert.equal(doc.getElementById("portal-fx").value, 100);
  assert.equal(doc.getElementById("portal-glow-out").textContent, "100%");
  // selecionar outra estrutura esconde os campos
  const rect = { id: "obj-rect", type: "rect", cx: -46.62, cy: -23.6575, hx: 5, hy: 5, rot: 0, fx: 1, fy: 1, height: 12, color: "#6f5a8d", alpha: 0 };
  app.state.drawings.push(rect);
  app.gizmo.selectObject("obj-rect");
  assert.equal(fields.hidden, true);
  assert.equal(toks.length, 1);
});

test("portal: editar a cor no painel muda o desenho e persiste", () => {
  const { app, doc, storage, portal } = appWithPortal(0);
  app.gizmo.selectObject(portal.id);
  const color2 = doc.getElementById("portal-color2");
  color2.value = "#ff0000";
  color2.fire("input");
  assert.equal(portal.portalColor2, "#ff0000");
  const glow = doc.getElementById("portal-glow");
  glow.value = 40;
  glow.fire("input");
  assert.equal(portal.portalGlow, 0.4);
  assert.equal(doc.getElementById("portal-glow-out").textContent, "40%");
  app.store.persistState();
  const saved = JSON.parse(storage.getItem(app.store.storageKey)).drawings.find((d) => d.id === portal.id);
  assert.equal(saved.portalColor2, "#ff0000");
  assert.equal(saved.portalGlow, 0.4);
});
