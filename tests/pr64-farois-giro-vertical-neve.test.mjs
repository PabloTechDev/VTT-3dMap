/**
 * Xandre — tests/pr64-farois-giro-vertical-neve.test.mjs
 * PR 64: (1) faróis em gradiente de cone suave (técnica dos
 * postes PR 48-52, sem os 2 cones/faixas), (2) giro vertical
 * pitch/roll com gizmo, persistência, interior e undo,
 * (3) neve no controle de Tempo (canvas da tela, densidade
 * por zoom, sync para jogadores). Fiação pelo app montado
 * (createApp, sem injetar os hooks sob teste) e callbacks
 * chamados como o navegador chama (rAF com timestamp).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import {
  beamAlphaAt, makeBeamImage, GLOW_IMAGE_BEAM, GLOW_TEXTURE_SIZE,
} from "../src/map/light-glow.js";
import { MAP_LAYER_ORDER, MAP_RENDER_ORDER } from "../src/map/map.js";
import {
  sanitizeObject, objectFeatures, objectParts, vehicleBeams,
  normalizeTilt, tiltSliceCount, outlinePts, lngLatToLocal,
} from "../src/entities/objects.js";
import { VEHICLE_SPEC } from "../src/entities/specs.js";
import { hitFootprint } from "../src/ui/gizmo.js";
import { sanitizeWeather, snowCountFor, MAX_FLAKES } from "../src/map/weather.js";
import { FakeDocument, FakeWindow, FakeMap, FakeMapLibre, FakeMarker, FakeEl } from "./fakes.mjs";

const CX = -46.62, CY = -23.6575;
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

function makeApp({ players = false } = {}) {
  const doc = new FakeDocument();
  doc.weatherButtons = ["off", "rain", "storm", "snow"].map((mode) => {
    const b = new FakeEl("button");
    b.dataset.weather = mode;
    return b;
  });
  const win = new FakeWindow();
  const rafQueue = [];
  const search = players ? "?view=players" : "";
  const app = createApp({
    document: doc,
    window: win,
    location: { href: `http://localhost/mapa3d.html${search}`, search },
    search,
    storage: createMemoryStorage(),
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: null,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: () => {},
    now: () => 100000,
    registerDomContentLoaded: false,
    hooks: {},
  });
  if (players) app.bootstrapPlayers();
  else app.bootstrapMaster();
  app.runtime.mapLoaded = true;
  app.runtime.map = new FakeMap();
  app.runtime.map.zoom = 17;
  return { app, doc, rafQueue };
}

// ---------------------------------------------------------------- faróis

test("farol: gradiente do cone termina em zero em toda a borda, sem faixa", () => {
  // bordas: fim do alcance, atrás do farol e laterais
  assert.equal(beamAlphaAt(1, 0), 0);
  assert.equal(beamAlphaAt(0, 0), 0);
  assert.equal(beamAlphaAt(0.5, 0.9), 0);
  assert.equal(beamAlphaAt(0.9, -0.99), 0);
  // centro perto do farol é o mais forte; cai ao longo e para os lados
  assert.ok(beamAlphaAt(0.15, 0) > beamAlphaAt(0.6, 0));
  assert.ok(beamAlphaAt(0.6, 0) > beamAlphaAt(0.95, 0));
  assert.ok(beamAlphaAt(0.5, 0) > beamAlphaAt(0.5, 0.2));
  assert.ok(beamAlphaAt(0.5, 0.2) > beamAlphaAt(0.5, 0.35));
  // cone abre: a mesma distância lateral tem luz mais longe
  assert.ok(beamAlphaAt(0.9, 0.4) > 0);
  assert.equal(beamAlphaAt(0.1, 0.4), 0);
  // textura: bordas transparentes, miolo aceso, determinística
  const img = makeBeamImage({});
  assert.equal(img.width, GLOW_TEXTURE_SIZE);
  const alpha = (x, y) => img.data[(y * GLOW_TEXTURE_SIZE + x) * 4 + 3];
  for (let i = 0; i < GLOW_TEXTURE_SIZE; i += 17) {
    assert.equal(alpha(i, 0), 0);
    assert.equal(alpha(i, GLOW_TEXTURE_SIZE - 1), 0);
    assert.equal(alpha(GLOW_TEXTURE_SIZE - 1, i), 0);
  }
  assert.ok(alpha(40, 128) > 150, "perto do farol, forte");
  assert.deepEqual(makeBeamImage({}).data, img.data);
});

test("farol: uma feição por veículo com beam, direção/escala acompanham", () => {
  for (const [type, spec] of Object.entries(VEHICLE_SPEC)) {
    if (!spec.beam) continue;
    const d = sanitizeObject({ id: type, type, cx: CX, cy: CY, rot: 0, lights: true }, 0);
    const beams = vehicleBeams(d);
    assert.equal(beams.length, 1, `${type}: 1 gradiente, sem cones`);
    assert.equal(beams[0].geometry.type, "Point");
    assert.equal(beams[0].properties.icon, GLOW_IMAGE_BEAM);
    assert.equal(beams[0].properties.r, spec.beam / 2, `${type}: alcance do spec`);
    assert.ok(Number.isFinite(beams[0].properties.o));
    // centro à frente do veículo (+x local com rot 0)
    assert.ok(beams[0].geometry.coordinates[0] > CX, `${type}: feixe à frente`);
    assert.equal(vehicleBeams({ ...d, lights: false }), null, `${type}: apagado sem feixe`);
  }
  // direção: rot 90° (frente para o norte) => icon-rotate -90 e centro ao norte
  const north = sanitizeObject({ id: "c", type: "car", cx: CX, cy: CY, rot: Math.PI / 2, lights: true }, 0);
  const [beam] = vehicleBeams(north);
  assert.ok(Math.abs(beam.properties.rot + 90) < 1e-9);
  assert.ok(beam.geometry.coordinates[1] > CY);
  assert.ok(Math.abs(beam.geometry.coordinates[0] - CX) < 1e-9);
  // escala 2x dobra o alcance
  const big = sanitizeObject({ id: "c2", type: "car", cx: CX, cy: CY, rot: 0, lights: true, scale: 2 }, 0);
  assert.equal(vehicleBeams(big)[0].properties.r, VEHICLE_SPEC.car.beam);
  // save antigo torto não gera feição que derrube a camada
  assert.equal(vehicleBeams({ type: "car", cx: null, cy: CY, lights: true }), null);
});

test("farol: camada symbol abaixo da névoa, isenta dos nomes, visibilidade reafirmada", () => {
  const { app } = makeApp();
  const map = app.mapApp.initMap();
  map.fire("load");
  const def = map.layerDefs["beam-glow"];
  assert.equal(def.type, "symbol", "não é mais fill de cones");
  assert.equal(map.layerBefore["beam-glow"], "drawings-3d");
  assert.ok(MAP_RENDER_ORDER.indexOf("beam-glow") < MAP_RENDER_ORDER.indexOf("fog-layer"),
    "abaixo da névoa: não vaza FOV");
  assert.ok(MAP_LAYER_ORDER.includes("beam-glow"), "symbol do app isenta do toggle de nomes (PR 51)");
  assert.equal(def.layout["icon-pitch-alignment"], "map");
  assert.equal(def.layout["icon-rotation-alignment"], "map");
  assert.deepEqual(def.layout["icon-rotate"], ["coalesce", ["get", "rot"], 0]);
  // zoom só no interpolate externo (PR 49) e coalesce no tamanho (PR 51)
  assert.equal(def.layout["icon-size"][0], "interpolate");
  assert.deepEqual(def.layout["icon-size"][2], ["zoom"]);
  assert.ok(map.hasImage(GLOW_IMAGE_BEAM), "textura registrada no load");
  // intensidade por período + reafirmação fora de interior (PR 52)
  app.runtime.map = map;
  app.runtime.mapLoaded = true;
  map.setLayoutProperty("beam-glow", "visibility", "none"); // estado preso
  app.state.lightPreset = "night";
  app.poles.updateGlowOpacity();
  assert.equal(map.layout["beam-glow"].visibility, "visible");
  const night = map.paint["beam-glow"]["icon-opacity"];
  app.state.lightPreset = "day";
  app.poles.updateGlowOpacity();
  const day = map.paint["beam-glow"]["icon-opacity"];
  assert.ok(night[2] > day[2], "noite mais forte que dia");
});

test("farol: app montado alimenta beams-source e funde com a poça do poste", () => {
  const { app } = makeApp();
  const car = sanitizeObject({ id: "carro", type: "car", cx: CX, cy: CY, rot: 0, lights: true }, 0);
  const pole = sanitizeObject({ id: "poste", type: "pole", cx: CX + 0.0002, cy: CY, height: 9, color: "#2b2b35" }, 0);
  app.state.drawings.push(car, pole);
  app.vehicles.refreshCars();
  const beams = app.runtime.map.getSource("beams-source").data;
  assert.equal(beams.features.length, 1);
  assert.equal(beams.features[0].geometry.type, "Point");
  app.poles.refreshPoleVisuals();
  const glow = app.runtime.map.getSource("glow-source").data;
  assert.equal(glow.features.length, 1, "poça do poste continua uma feição");
});

// ---------------------------------------------------------- giro vertical

test("giro: sanitize clampa ±180, inválido vira 0 e save antigo não ganha campo", () => {
  const old = sanitizeObject({ id: "a", type: "rect", cx: CX, cy: CY, hx: 4, hy: 4, height: 6, color: "#123456" }, 0);
  assert.ok(!("pitch" in old) && !("roll" in old), "padrão 0 sem campo novo");
  const t = sanitizeObject({ id: "b", type: "rect", cx: CX, cy: CY, hx: 4, hy: 4, height: 6, color: "#123456", pitch: 9, roll: -9 }, 0);
  assert.equal(t.pitch, Math.PI);
  assert.equal(t.roll, -Math.PI);
  assert.equal(normalizeTilt(null), 0);
  assert.equal(normalizeTilt("abc"), 0);
  assert.equal(normalizeTilt(true), 0);
  const car = sanitizeObject({ id: "c", type: "car", cx: CX, cy: CY, pitch: 0.5 }, 0);
  assert.equal(car.pitch, 0.5, "veículo também tomba");
  assert.equal(car.height, VEHICLE_SPEC.car.h, "spec continua forçando a altura");
});

test("giro: pitch 90 deita o volume (pegada e altura trocam), pitch 0 é idêntico", () => {
  const base = { id: "a", type: "rect", cx: CX, cy: CY, hx: 5, hy: 4, rot: 0, height: 12, color: "#123456" };
  const flat = objectFeatures(sanitizeObject(base, 0));
  assert.equal(flat.length, objectParts(sanitizeObject(base, 0)).length);
  assert.equal(flat[0].properties.base, 0);
  assert.equal(flat[0].properties.height, 12);
  const lying = objectFeatures(sanitizeObject({ ...base, pitch: Math.PI / 2 }, 0));
  assert.ok(lying.length > flat.length, "fatiado em lâminas");
  const lo = Math.min(...lying.map((f) => f.properties.base));
  const hi = Math.max(...lying.map((f) => f.properties.height));
  // pivô no centro (6 m), meia-pegada 5 m: deitado ocupa 1..11 m
  assert.ok(Math.abs(lo - 1) < 0.05 && Math.abs(hi - 11) < 0.05, `${lo}..${hi}`);
  // pegada projetada alonga para ~12 m em x (a altura deitada)
  const us = lying.flatMap((f) => f.geometry.coordinates[0].map(([lng, lat]) =>
    lngLatToLocal({ cx: CX, cy: CY, rot: 0 }, lng, lat)[0]));
  assert.ok(Math.max(...us) - Math.min(...us) > 11, "silhueta deitada");
  // roll 90: topo para o lado (+y), altura vira largura
  const rolled = objectFeatures(sanitizeObject({ ...base, roll: Math.PI / 2 }, 0));
  const vs = rolled.flatMap((f) => f.geometry.coordinates[0].map(([lng, lat]) =>
    lngLatToLocal({ cx: CX, cy: CY, rot: 0 }, lng, lat)[1]));
  assert.ok(Math.max(...vs) - Math.min(...vs) > 11);
  // teto de lâminas por peça (performance)
  assert.ok(tiltSliceCount(300, Math.PI / 2, Math.PI / 2) <= 28);
  assert.equal(tiltSliceCount(12, 0, 0), 1);
});

test("giro: contorno e clique seguem a silhueta tombada", () => {
  const d = sanitizeObject(
    { id: "a", type: "rect", cx: CX, cy: CY, hx: 5, hy: 4, rot: 0, height: 12, color: "#123456", pitch: Math.PI / 2 }, 0);
  const hull = outlinePts(d);
  const us = hull.map(([u]) => u);
  assert.ok(Math.max(...us) > 5.5, "contorno alcança onde o topo deitou");
  // ponto a 5,8 m à frente: fora da pegada de pé, dentro da deitada
  const [lng, lat] = [CX + 5.8 / 102000, CY];
  assert.equal(hitFootprint({ ...d, pitch: 0 }, lng, lat), false);
  assert.equal(hitFootprint(d, lng, lat), true);
});

test("giro: filho de interior acompanha o tombo do pai sem reescrever dados", () => {
  const parent = sanitizeObject({
    id: "galpao", type: "galpao-industrial", cx: CX, cy: CY, hx: 15, hy: 12,
    rot: 0, height: 8, color: "#666666", pitch: Math.PI / 3,
    children: [{ id: "mesa", type: "mesa", cx: CX, cy: CY, hx: 2, hy: 2, rot: 0, height: 1, color: "#9a7a52" }],
  }, 0);
  const child = parent.children[0];
  const alone = objectFeatures(child);
  const withParent = objectFeatures(child, new Map(), { parents: [parent] });
  assert.ok(!("pitch" in child), "dado do filho intacto");
  const centerU = (feats) => {
    const us = feats.flatMap((f) => f.geometry.coordinates[0].map(([lng, lat]) =>
      lngLatToLocal({ cx: CX, cy: CY, rot: 0 }, lng, lat)[0]));
    return (Math.max(...us) + Math.min(...us)) / 2;
  };
  // mesa no centro do galpão tombado a 60°: o centro dela (z baixo,
  // abaixo do pivô do pai) desloca para trás (-x)
  assert.ok(centerU(withParent) < centerU(alone) - 0.5,
    `${centerU(withParent)} vs ${centerU(alone)}`);
  assert.ok(withParent.length > alone.length, "filho fatiado junto");
  // fiação real: dentro do interior, o refresh do app montado
  // renderiza a mesa já tombada junto (cache invalidado pelo pai)
  const { app } = makeApp();
  app.state.drawings.push(parent);
  app.interiors.enterInterior(parent.id);
  app.drawings.refreshDrawingsNow();
  const props = app.runtime.map.getSource("props-source").data;
  const mesaFeats = props.features.filter((f) => f.properties.id === "mesa");
  assert.equal(mesaFeats.length, withParent.length);
});

test("giro: alças pitch/roll do gizmo tombam e Ctrl+Z desfaz (app montado)", () => {
  const { app } = makeApp();
  const d = sanitizeObject({ id: "a", type: "rect", cx: CX, cy: CY, hx: 5, hy: 4, rot: 0, height: 12, color: "#123456" }, 0);
  app.state.drawings.push(d);
  app.gizmo.selectObject("a");
  const kinds = app.gizmo._debug.gizmo.map((g) => g.kind);
  assert.ok(kinds.includes("pitch") && kinds.includes("roll"));
  const pitchEl = app.gizmo._debug.gizmo.find((g) => g.kind === "pitch").el;
  const down = (el, x, y) => el.fire("pointerdown", {
    button: 0, clientX: x, clientY: y, pointerId: 1,
    preventDefault() {}, stopPropagation() {},
  });
  down(pitchEl, 100, 200);
  pitchEl.fire("pointermove", { clientX: 100, clientY: 20, pointerId: 1 }); // 180px = 90°
  assert.ok(Math.abs(d.pitch - Math.PI / 2) < 0.01, `pitch=${d.pitch}`);
  pitchEl.fire("pointerup", {});
  app.tokens.undoMove();
  const after = app.state.drawings.find((x) => x.id === "a");
  assert.equal(after.pitch || 0, 0, "Ctrl+Z destomba");
  // roll com Shift trava em 15°
  app.gizmo.selectObject("a");
  const rollEl = app.gizmo._debug.gizmo.find((g) => g.kind === "roll").el;
  down(rollEl, 100, 200);
  rollEl.fire("pointermove", { clientX: 140, clientY: 200, pointerId: 1, shiftKey: true });
  rollEl.fire("pointerup", {});
  assert.ok(Math.abs((after.roll || 0) - Math.PI / 12) < 0.01, `roll=${after.roll}`);
});

test("giro: painel grava graus com undo único; massa tomba a seleção", () => {
  const { app, doc } = makeApp();
  const a = sanitizeObject({ id: "a", type: "rect", cx: CX, cy: CY, hx: 5, hy: 4, rot: 0, height: 12, color: "#123456" }, 0);
  const b = sanitizeObject({ id: "b", type: "car", cx: CX + 0.001, cy: CY, rot: 0, color: "#b83a4b" }, 0);
  app.state.drawings.push(a, b);
  app.build.bindBuildEvents();
  app.gizmo.setObjSelection(["a", "b"]);
  doc.getElementById("obj-pitch").value = "90";
  doc.getElementById("obj-pitch").fire("change", {});
  assert.ok(Math.abs(a.pitch - Math.PI / 2) < 1e-6);
  assert.ok(Math.abs(b.pitch - Math.PI / 2) < 1e-6, "veículo na seleção também");
  app.tokens.undoMove();
  assert.equal(app.state.drawings.find((x) => x.id === "a").pitch || 0, 0);
  // massa pelas Construções existentes
  app.gizmo.setObjSelection(["a", "b"]);
  const res = app.build.bulkTilt(0, -45);
  assert.equal(res.changed, 2);
  assert.ok(Math.abs(app.state.drawings[0].roll + Math.PI / 4) < 1e-6);
  app.tokens.undoMove();
  assert.equal(app.state.drawings[0].roll || 0, 0, "um Ctrl+Z desfaz a massa");
});

test("giro: persiste no save/export e sincroniza para o jogador", () => {
  const gm = makeApp();
  const d = sanitizeObject({ id: "a", type: "building", cx: CX, cy: CY, hx: 6, hy: 5, rot: 0.3, height: 15, color: "#445566", pitch: 0.7, roll: -0.2 }, 0);
  gm.app.state.drawings.push(d);
  const payload = JSON.parse(JSON.stringify(gm.app.store.buildSavePayload()));
  assert.equal(payload.drawings[0].pitch, 0.7);
  assert.equal(payload.drawings[0].roll, -0.2);
  const player = makeApp({ players: true });
  player.app.sync.applyRemoteState({ t: "state", payload, camMode: "free" });
  const seen = player.app.state.drawings.find((x) => x.id === "a");
  assert.equal(seen.pitch, 0.7);
  assert.equal(seen.roll, -0.2);
  // round-trip pelo applyPayload do próprio mestre (import/cloud)
  gm.app.store.applyPayload(JSON.parse(JSON.stringify(payload)));
  assert.equal(gm.app.state.drawings[0].pitch, 0.7);
});

// ------------------------------------------------------------------- neve

test("neve: densidade por zoom cai drasticamente no mapa todo", () => {
  const jogo = snowCountFor(17, 1440, 900);
  const todo = snowCountFor(14.08, 1440, 900);
  assert.ok(jogo >= 80, `zoom de jogo legível: ${jogo}`);
  assert.ok(todo <= jogo * 0.12, `${todo} vs ${jogo}`);
  assert.ok(snowCountFor(17, 390, 780) < jogo, "celular com teto menor");
  assert.ok(snowCountFor(19, 3840, 2160) <= MAX_FLAKES);
  assert.equal(sanitizeWeather("snow"), "snow");
  assert.equal(sanitizeWeather("nevasca"), "off");
});

test("neve: botão do mestre liga, persiste, desenha flocos e sincroniza", () => {
  const gm = makeApp();
  gm.doc.weatherButtons[3].click(); // Neve
  assert.equal(gm.app.state.weather, "snow");
  assert.equal(gm.doc.weatherButtons[3].getAttribute("aria-pressed"), "true");
  assert.equal(gm.app.store.buildSavePayload().settings.weather, "snow");
  // rAF chamado como o navegador chama: com timestamp
  const frame = gm.rafQueue.shift();
  assert.equal(typeof frame, "function", "loop de animação armado");
  frame(100016);
  assert.ok(gm.app.weather._debug.activeFlakes > 40, "flocos no zoom de jogo");
  assert.equal(gm.app.weather._debug.activeDrops, 0, "sem gotas na neve");
  const ctx = gm.app.weather._debug.canvas.getContext("2d");
  assert.ok(ctx.ops.some((o) => o.op === "arc"), "flocos desenhados");
  assert.ok(ctx.ops.some((o) => o.op === "fill"), "flocos preenchidos");
  assert.ok(!ctx.ops.some((o) => o.op === "fillRect"), "sem véu de tempestade");
  // afastar derruba a contagem
  gm.app.runtime.map.zoom = 14.08;
  gm.app.weather.tickWeather(100032);
  assert.ok(gm.app.weather._debug.activeFlakes <= 15);
  // jogador recebe pelo payload
  const payload = JSON.parse(JSON.stringify(gm.app.store.buildSavePayload()));
  const player = makeApp({ players: true });
  player.app.sync.applyRemoteState({ t: "state", payload, camMode: "free" });
  assert.equal(player.app.state.weather, "snow");
  player.app.runtime.map.zoom = 17;
  player.app.weather.tickWeather(100016);
  assert.ok(player.app.weather._debug.activeFlakes > 40);
});

test("neve: interior sem neve, aba oculta pausa, desligar para o loop", () => {
  const { app, doc } = makeApp();
  doc.weatherButtons[3].click();
  app.weather.tickWeather(100016);
  assert.ok(app.weather._debug.activeFlakes > 0);
  const parent = sanitizeObject({ id: "galpao", type: "galpao-industrial", cx: CX, cy: CY, hx: 15, hy: 12, rot: 0, height: 8, color: "#666666", children: [] }, 0);
  app.state.drawings.push(parent);
  app.interiors.enterInterior(parent.id);
  app.weather.tickWeather(100032);
  assert.equal(app.weather._debug.activeFlakes, 0, "dentro do galpão não neva");
  app.interiors.exitInterior();
  app.weather.tickWeather(100048);
  assert.ok(app.weather._debug.activeFlakes > 0, "saiu, a neve volta");
  doc.hidden = true;
  app.weather.tickWeather(100064);
  assert.equal(app.weather._debug.activeFlakes, 0, "aba oculta não desenha");
  doc.hidden = false;
  doc.weatherButtons[0].click();
  assert.equal(app.state.weather, "off");
  app.weather.tickWeather(100080);
  assert.equal(app.weather._debug.activeFlakes, 0);
});

test("HTML: botão Neve, campos de tombar e alças no CSS", () => {
  const html = read("mapa3d.html");
  const css = read("mapa3d.css");
  assert.ok(html.includes('data-weather="snow"') && html.includes(">Neve</button>"));
  assert.ok(html.includes('id="obj-pitch"') && html.includes('id="obj-roll"'));
  assert.ok(html.includes('id="existing-pitch"') && html.includes('id="btn-existing-tilt"'));
  assert.ok(css.includes(".gz-p-inner") && css.includes(".gz-r-inner"));
});
