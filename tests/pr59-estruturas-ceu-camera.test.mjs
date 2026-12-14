/**
 * Xandre — tests/pr59-estruturas-ceu-camera.test.mjs
 * PR 59: lote de 21 estruturas (interiores, exteriores, militar,
 * moto), sorteio de variante da árvore explícito ao plantar,
 * céu por período na faixa do horizonte e pitch até 85°.
 * Fiação verificada no app montado (createApp), callbacks
 * chamados como o navegador chama (rAF com timestamp).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { list, get as getStructure } from "../src/entities/structures/registry.js";
import "../src/entities/structures/index.js";
import { OBJ_TYPES, VEHICLE_SPEC, isVehicle } from "../src/entities/specs.js";
import { sanitizeObject, objectParts, objectFeatures, vehicleBeams } from "../src/entities/objects.js";
import { buildMatchesSearch, groupExisting } from "../src/ui/build.js";
import {
  MAX_PITCH, horizonFraction, skySceneFor, astroScreenPos, createSky,
} from "../src/map/sky.js";
import { makeCtx, token, FakeDocument, FakeWindow, FakeMap, FakeMapLibre, FakeMarker, FakeEl } from "./fakes.mjs";

const NEW = [
  "prateleira", "balcao-atendimento", "mesa-com-cadeiras", "cama", "sofa",
  "geladeira", "fogao", "estante-livros", "caixas-empilhadas", "barril",
  "troncos-fogueira", "container", "antena-parabolica", "muro-tijolos-portao",
  "sacos-lixo", "caminhao-comboio", "jipe-militar", "barricada-sacos-areia",
  "tenda-campanha", "caixa-municao", "moto",
];
const VEHICLES = ["caminhao-comboio", "jipe-militar", "moto"];

function makeApp({ players = false } = {}) {
  const doc = new FakeDocument();
  doc.weatherButtons = ["off", "rain", "storm"].map((mode) => {
    const b = new FakeEl("button");
    b.dataset.weather = mode;
    return b;
  });
  const win = new FakeWindow();
  let now = 200000;
  const rafQueue = [];
  const search = players ? "?view=players" : "";
  const app = createApp({
    document: doc, window: win,
    location: { href: `http://localhost/mapa3d.html${search}`, search },
    search, storage: createMemoryStorage(), mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: null,
    setTimeout: () => 0, clearTimeout: () => {},
    setInterval: () => 1, clearInterval: () => {},
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: () => {},
    now: () => now, registerDomContentLoaded: false, hooks: {},
  });
  if (players) app.bootstrapPlayers(); else app.bootstrapMaster();
  app.runtime.mapLoaded = true;
  app.runtime.map = new FakeMap();
  app.runtime.map.zoom = 17;
  return { app, doc, rafQueue, advance: (ms) => { now += ms; }, get now() { return now; } };
}

test("registro: 72 tipos, 21 novos válidos, barraca de feira não duplicada", () => {
  assert.equal(list().length, 72);
  assert.equal(OBJ_TYPES.length, 72);
  for (const id of NEW) {
    const def = getStructure(id);
    assert.ok(def, id);
    assert.equal(def.geometry, "point", id);
    assert.match(def.color, /^#[0-9a-f]{6}$/i, id);
    assert.ok(def.height >= 0.5 && def.height <= 300, id);
  }
  // barraca de feira com toldo listrado já existia (PR 30)
  assert.ok(getStructure("barraca-de-rua"));
  assert.equal(getStructure("barraca-de-feira"), null);
  // veículos com spec completa
  for (const id of VEHICLES) {
    const s = VEHICLE_SPEC[id];
    assert.ok(s && s.hx > 0 && s.hy > 0 && s.cap >= 2 && s.speed > 0 && s.turn > 0 && s.beam > 0 && s.em, id);
    assert.ok(isVehicle({ type: id }), id);
  }
  assert.equal(VEHICLE_SPEC.moto.cap, 2, "moto: piloto + garupa");
  assert.equal(VEHICLE_SPEC["caminhao-comboio"].cap, 12);
  assert.equal(VEHICLE_SPEC["jipe-militar"].cap, 5);
});

test("geometria: cada novo tem peças próprias reconhecíveis, teto de peças, cores finitas", () => {
  const ctx = makeCtx();
  for (const id of NEW) {
    ctx.build.placePointObject(id, { lng: -46.62, lat: -23.6575 });
    const d = ctx.state.drawings.find((x) => x.type === id);
    assert.ok(d, `plantável: ${id}`);
    const parts = objectParts(d);
    assert.ok(parts.length >= 5 && parts.length <= 18, `${id}: ${parts.length} peças`);
    assert.ok(new Set(parts.map((p) => p.color)).size >= 2, `${id}: cor chapada variada`);
    for (const p of parts) {
      assert.ok(Number.isFinite(p.base) && Number.isFinite(p.height) && p.height > p.base, `${id} peça`);
      assert.ok(p.pts.length >= 4, `${id} anel`);
    }
    // round-trip do save preserva tipo/posição
    const back = sanitizeObject(JSON.parse(JSON.stringify(d)), 0);
    assert.equal(back.type, id);
    assert.equal(back.cx, d.cx);
    // features sem null (expressão MapLibre não derruba)
    for (const f of objectFeatures(back)) {
      assert.ok(Number.isFinite(f.properties.base) && Number.isFinite(f.properties.height));
    }
  }
  // traços de forma específicos
  const byId = Object.fromEntries(ctx.state.drawings.map((d) => [d.type, d]));
  assert.ok(objectParts(byId["troncos-fogueira"]).some((p) => p.color === "#e8d3a8"), "pontas claras de corte");
  assert.ok(objectParts(byId["sacos-lixo"]).length === 8, "4 sacos + 4 nós");
  assert.ok(objectParts(byId["moto"]).some((p) => p.color === "#17171c"), "banco piloto+garupa");
  assert.ok(vehicleBeams({ ...byId.moto, lights: true }), "farol da moto tem feixe");
  assert.equal(vehicleBeams({ ...byId.moto, lights: false }), null);
});

test("busca sem acento acha os novos; HTML tem botão + símbolo de cada um", () => {
  const cases = [["prateleira", "prateleira"], ["balcao", "balcao-atendimento"], ["sofa", "sofa"],
    ["fogao", "fogao"], ["parabolica", "antena-parabolica"], ["portao", "muro-tijolos-portao"],
    ["comboio", "caminhao-comboio"], ["municao", "caixa-municao"], ["moto", "moto"],
    ["sacos lixo", "sacos-lixo"], ["tenda campanha", "tenda-campanha"]];
  for (const [q, id] of cases) {
    const def = getStructure(id);
    assert.ok(buildMatchesSearch({ label: def.label, id, category: def.category }, q), `${q} -> ${id}`);
  }
  const html = readFileSync(new URL("../mapa3d.html", import.meta.url), "utf8");
  for (const id of NEW) {
    assert.ok(html.includes(`data-draw="${id}"`), `botão ${id}`);
    assert.ok(html.includes(`id="i-${id}"`), `símbolo ${id}`);
    assert.ok(html.includes(`href="#i-${id}"`), `uso do símbolo ${id}`);
  }
});

test("interior/massa/substituir/undo com amostra dos novos", () => {
  const ctx = makeCtx();
  // pai com interior + filhos novos
  ctx.build.placePointObject("loja", { lng: -46.62, lat: -23.6575 });
  const loja = ctx.state.drawings.find((d) => d.type === "loja");
  // forma arrastada nasce hx/hy 0 no clique: dá tamanho de loja
  loja.hx = 8; loja.hy = 6;
  ctx.interiors?.enterInterior?.(loja.id);
  // makeCtx não expõe interiors; usa o caminho de children do sanitize
  const withKids = sanitizeObject({
    ...loja,
    children: [
      { id: "k1", type: "prateleira", cx: loja.cx, cy: loja.cy, hx: 1.5, hy: 0.5, rot: 0, height: 2.2, color: "#8a6a4a" },
      { id: "k2", type: "balcao-atendimento", cx: loja.cx, cy: loja.cy, hx: 1.8, hy: 0.6, rot: 0, height: 1.2, color: "#a9744f" },
      { id: "k3", type: "moto", cx: loja.cx, cy: loja.cy, hx: 1.15, hy: 0.35, rot: 0, height: 1.3, color: "#22242c" },
    ],
  }, 0);
  assert.deepEqual(withKids.children.map((c) => c.type), ["prateleira", "balcao-atendimento", "moto"],
    "filhos de interior preservados (moto guardada dentro, PR 55)");
  assert.ok(withKids.children.every((c) => Number.isFinite(c.lx) && Number.isFinite(c.ly)), "coords locais derivadas");

  // massa: agrupar/buscar + cor + substituir preservando posição
  const ctx2 = makeCtx();
  for (const id of ["prateleira", "prateleira", "barril", "sacos-lixo"])
    ctx2.build.placePointObject(id, { lng: -46.62, lat: -23.6575 });
  assert.equal(groupExisting(ctx2.state.drawings, "prateleira")[0].items.length, 2);
  const ids = ctx2.state.drawings.filter((d) => d.type === "prateleira").map((d) => d.id);
  ctx2.state.selectedObjectIds = ids;
  const before = ctx2.state.drawings.filter((d) => ids.includes(d.id)).map((d) => [d.cx, d.cy, d.rot]);
  assert.equal(ctx2.build.bulkColor("#123456").changed, 2);
  const histBefore = ctx2.state.history.length;
  ctx2.hooks.confirm = () => true;
  const res = ctx2.build.replaceSelected("estante-livros");
  assert.ok(res && (res.changed === 2 || res.replaced === 2 || ctx2.state.drawings.filter((d) => d.type === "estante-livros").length === 2),
    `substituir: ${JSON.stringify(res)}`);
  const after = ctx2.state.drawings.filter((d) => d.type === "estante-livros");
  assert.equal(after.length, 2);
  assert.deepEqual(after.map((d) => [d.cx, d.cy, d.rot]), before, "posição/rotação preservadas");
  ctx2.tokens.undoMove();
  assert.equal(ctx2.state.drawings.filter((d) => d.type === "prateleira").length, 2, "um Ctrl+Z desfaz a massa");
  assert.ok(ctx2.state.history.length <= histBefore);
});

test("veículos novos: embarque, capacidade, piloto mais antigo, direção gradual e escala", () => {
  const { app } = makeApp();
  for (const id of VEHICLES) app.build.placePointObject(id, { lng: -46.62, lat: -23.6575 });
  const moto = app.state.drawings.find((d) => d.type === "moto");
  const toks = [token("t1", { name: "Piloto" }), token("t2", { name: "Garupa" }), token("t3", { name: "Terceiro" })];
  app.state.tokens.push(...toks);
  app.vehicles.boardCar([toks[0]], moto, { quiet: true });
  app.vehicles.boardCar([toks[1]], moto, { quiet: true });
  assert.equal(toks[0].inCar, moto.id);
  assert.equal(toks[1].inCar, moto.id, "garupa embarca");
  app.vehicles.boardCar([toks[2]], moto, { quiet: true });
  assert.notEqual(toks[2].inCar, moto.id, "capacidade 2 barra o terceiro");
  // escala editável (PR 46) deriva hx/hy/height do spec
  const scaled = sanitizeObject({ ...moto, scale: 2 }, 0);
  assert.equal(scaled.hx, VEHICLE_SPEC.moto.hx * 2);
  assert.equal(scaled.height, VEHICLE_SPEC.moto.h * 2);
  assert.equal(objectParts(scaled).length, objectParts(moto).length, "mesmo desenho, maior");
  // direção gradual: toque curto gira poucos graus (PR 55 vale p/ moto)
  const rot0 = moto.rot;
  app.state.selectedTokenIds = [toks[0].id];
  assert.ok(app.vehicles.driveKey({ key: "a", preventDefault() {} }), "tecla de direção consumida na moto");
  app.vehicles.driveStep(app.now ?? 200000);
  assert.ok(Math.abs(moto.rot - rot0) < 0.2, `toque gira pouco: ${moto.rot - rot0} rad`);
});

test("árvore: plantar sorteia de verdade e grava (sequência determinística cobre as 5)", () => {
  // O sorteio é explícito fora da cadeia de tamanhos: com o
  // random injetado do build, cada plantio consome o sorteio.
  const main = readFileSync(new URL("../src/ui/build.js", import.meta.url), "utf8");
  assert.match(main, /if \(type === "tree"\) o\.variant = pickTreeVariant\(randomFn\(\)\);/);
  const ctx = makeCtx();
  const seen = new Set();
  for (let i = 0; i < 60; i++) {
    ctx.build.placePointObject("tree", { lng: -46.63 + i * 0.0004, lat: -23.6575 });
    seen.add(ctx.state.drawings.at(-1).variant);
  }
  assert.ok(seen.size >= 3, `variantes sorteadas ao plantar: ${[...seen]}`);
  for (const d of ctx.state.drawings) {
    const back = sanitizeObject(JSON.parse(JSON.stringify(d)), 0);
    assert.equal(back.variant, d.variant, "variante estável no reload");
  }
});

test("céu puro: horizonte por pitch, cena por período, chuva/tempestade, paleta", () => {
  assert.equal(MAX_PITCH, 85);
  assert.equal(horizonFraction(55), 0);
  assert.equal(horizonFraction(70), 0, "pitch antigo nunca mostrava horizonte");
  assert.ok(horizonFraction(80) > 0.2 && horizonFraction(80) < 0.26);
  assert.ok(horizonFraction(85) > 0.34 && horizonFraction(85) < 0.38);
  const day = skySceneFor({ lightPreset: "day", weather: "off" });
  assert.equal(day.sun, 1); assert.equal(day.moon, 0); assert.ok(day.cloudCount >= 5);
  const dusk = skySceneFor({ lightPreset: "dusk", weather: "off" });
  assert.equal(dusk.horizon.startsWith("#"), true);
  assert.ok(dusk.sunHeight < day.sunHeight, "sol baixo no entardecer");
  assert.ok(dusk.cloudCount >= 5, "nuvens mantidas no entardecer");
  const night = skySceneFor({ lightPreset: "night", weather: "off" });
  assert.equal(night.sun, 0); assert.equal(night.moon, 1); assert.equal(night.stars, 1);
  const rain = skySceneFor({ lightPreset: "day", weather: "rain" });
  assert.ok(rain.sun > 0 && rain.sun < 0.3, "chuva desbota o sol");
  const storm = skySceneFor({ lightPreset: "day", weather: "storm" });
  assert.equal(storm.sun, 0); assert.equal(storm.moon, 0); assert.ok(storm.darken > rain.darken);
  // paleta tinge só o horizonte, de leve
  const morioh = skySceneFor({ lightPreset: "day", weather: "off", mapPalette: "morioh",
    mapColors: { ground: "#ffe3f1", grass: "#3ee6c4", forest: "#7b5cff", water: "#ff5ca8", road: "#fff3b0", avenue: "#ff8a00", urban: "#ffc7e3", building: "#b388ff" } });
  assert.notEqual(morioh.horizon, day.horizon);
  assert.equal(morioh.top, day.top, "topo do céu não briga com a paleta");
  // astro some atrás do observador
  assert.ok(astroScreenPos(150, 150, 0.6).alpha > 0.9);
  assert.equal(astroScreenPos(150, 330, 0.6).alpha, 0);
});

test("fiação real: céu desenha no horizonte, transição suave, interior/oculto param", () => {
  const { app, rafQueue } = makeApp();
  assert.equal(typeof app.hooks.applySky, "function", "hook ligado no main.js");
  assert.ok(app.sky, "sky no app montado");
  app.runtime.map.pitch = 55;
  assert.equal(app.sky.applySky(), true, "PR 60: céu é fundo mesmo sem horizonte (loop parado)");
  app.runtime.map.pitch = 82;
  app.runtime.map.bearing = 150; // olhando para o sol do dia
  assert.equal(app.sky.applySky(), true);
  assert.ok(rafQueue.length >= 1, "loop agendado pelo rAF do app");
  rafQueue.shift()(200016); // rAF como o navegador chama
  const canvas = app.sky._debug.canvas;
  assert.ok(canvas, "canvas do céu criado");
  assert.equal(canvas.className, "sky-canvas");
  const ctx = canvas.getContext("2d");
  assert.ok(ctx.ops.some((o) => o.op === "fillRect"), "faixa de céu pintada");
  const dayTop = [...app.sky._debug.shown.top];
  // troca para noite pelo caminho real (applyMapLight chama applySky)
  app.state.lightPreset = "night";
  app.wind.applyMapLight();
  app.sky.tickSky(200700); // começa a transição
  app.sky.tickSky(201300); // meio da transição (~1,2 s)
  const mid = app.sky._debug.shown.top;
  assert.ok(mid[2] < dayTop[2] && mid[2] > 10, `transição suave, não corte: ${dayTop} -> ${mid}`);
  app.sky.tickSky(202500);
  assert.ok(app.sky._debug.shown.moon > 0.9, "lua cheia no fim da transição");
  assert.ok(app.sky._debug.shown.sun < 0.1);
  // throttle: redesenho no máximo a cada 100 ms
  const draws = app.sky._debug.draws;
  app.sky.tickSky(202550);
  assert.equal(app.sky._debug.draws, draws, "throttle de 100 ms");
  // interior esconde
  const parent = sanitizeObject({ id: "galpao", type: "galpao-industrial", cx: -46.62, cy: -23.6575, hx: 15, hy: 12, rot: 0, height: 8, color: "#666666" });
  app.state.drawings.push(parent);
  app.interiors.enterInterior(parent.id);
  assert.equal(app.sky.applySky(), false, "dentro do interior não há céu");
  app.interiors.exitInterior();
  assert.equal(app.sky.applySky(), true);
});

test("pitch novo: mapa/slider/store em 85, botão Olhar o céu, clique/seleção intactos", () => {
  const mapJs = readFileSync(new URL("../src/map/map.js", import.meta.url), "utf8");
  assert.match(mapJs, /maxPitch: 85/);
  assert.match(mapJs, /deps\.sky\.applySky/);
  const html = readFileSync(new URL("../mapa3d.html", import.meta.url), "utf8");
  assert.match(html, /id="rng-pitch"[^>]*max="85"/);
  assert.ok(html.includes('id="btn-cam-sky"'));
  const { app, doc } = makeApp();
  // store aceita pitch 85 na câmera sincronizada (não corta em 70)
  const payload = app.store.buildSavePayload();
  payload.settings.playerCam = { center: [-46.62, -23.6575], zoom: 17, pitch: 85, bearing: 10 };
  const player = makeApp({ players: true });
  player.app.sync.applyRemoteState({ t: "state", payload: JSON.parse(JSON.stringify(payload)), camMode: "free" });
  assert.equal(player.app.state.playerCam.pitch, 85, "jogador recebe pitch 85");
  // seleção continua funcionando com pitch alto (pick pelo gizmo)
  app.build.placePointObject("container", { lng: -46.62, lat: -23.6575 });
  const cont = app.state.drawings.find((d) => d.type === "container");
  app.runtime.map.pitch = 85;
  const picked = app.gizmo.pickObject({ x: 500, y: 350 }, { lng: cont.cx, lat: cont.cy });
  assert.ok(picked === cont || app.state.selectedObjectId === cont.id || picked?.id === cont.id,
    `clique em pitch 85 seleciona: ${picked && picked.id}`);
  // botão Olhar o céu inclina para 82
  const btn = doc.getElementById("btn-cam-sky");
  if (btn && typeof btn.click === "function") {
    btn.click();
    assert.ok(app.runtime.map.easeToCalls.some((c) => c.pitch === 82), "botão inclina para o céu");
  }
});

test("sync: jogador recebe período + tempo e vê o mesmo céu; não controla", () => {
  const gm = makeApp();
  gm.app.state.lightPreset = "dusk";
  gm.doc.weatherButtons[2].click(); // tempestade
  gm.app.wind.applyMapLight();
  const payload = JSON.parse(JSON.stringify(gm.app.store.buildSavePayload()));
  const player = makeApp({ players: true });
  player.app.sync.applyRemoteState({ t: "state", payload, camMode: "free" });
  assert.equal(player.app.state.lightPreset, "dusk");
  assert.equal(player.app.state.weather, "storm");
  player.app.runtime.map.pitch = 82;
  assert.equal(player.app.sky.applySky(), true);
  player.app.sky.tickSky(300000);
  assert.equal(player.app.sky._debug.shown.sun, 0, "tempestade esconde o sol também no jogador");
  assert.ok(player.app.sky._debug.shown.darken > 0.2);
});

test("céu não vaza névoa: faixa só acima do horizonte, canvas sem clique", () => {
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  assert.match(css, /\.sky-canvas \{[^}]*pointer-events: none/s);
  assert.match(css, /\.sky-canvas \{[^}]*z-index: 0/s, "PR 60: céu atrás do mapa (z 0)");
  // a faixa pintada é fração do horizonte — nunca a tela toda
  assert.ok(horizonFraction(85) < 0.4);
  const sky = createSky({ state: { lightPreset: "night", weather: "off" }, runtime: { map: null }, hooks: {} });
  assert.equal(sky.applySky(), true, "PR 60: fundo existe sem pitch (interior é quem esconde)");
});
