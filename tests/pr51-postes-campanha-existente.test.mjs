/**
 * Xandre — tests/pr51-postes-campanha-existente.test.mjs
 * PR 51: postes não acendiam na campanha EXISTENTE do Pablo
 * (campanha nova acendia), mesmo trocando todos os postes e
 * removendo a fogueira. Ele suspeitou dos automóveis — inocentes.
 *
 * Causa raiz: o PR 48 trocou a `pole-glow` de camada `fill`
 * (3 discos) para camada `symbol` (poça de gradiente). O
 * `applyMapLight` (wind.js, anterior ao PR 48) esconde/mostra
 * TODAS as camadas `symbol` do estilo conforme o toggle
 * "Mostrar nomes de ruas e lugares" (`showMapLabels`, salvo
 * nas settings da campanha). No MapLibre real,
 * `getStyle().layers` inclui as camadas do app — então
 * campanha existente com os nomes desligados tinha a
 * `pole-glow` escondida junto com os rótulos, em todo
 * `applyMapLight` (load do mapa, troca de período, sync).
 * Campanha nova nasce com nomes ligados: acendia.
 *
 * Por que a suíte não pegou: o `FakeMap.getStyle()` devolve
 * só `styleLayers` (o que o teste montar), e nenhum teste
 * montou o estilo como o MapLibre real monta — com a
 * `pole-glow` dentro. Este teste monta assim.
 *
 * Defesa profunda junto (o console do Pablo também mostrava
 * "Expected value to be of type number, but found null
 * instead", erro de avaliação de expressão): toda expressão
 * data-driven das camadas do app ganha coalesce com default
 * seguro, o sanitize para de tratar null como 0 e as
 * feições de luz nascem sempre com números finitos. O
 * avaliador abaixo implementa a semântica real (get ausente
 * = null, aritmética com null lança) — fake que aceita
 * qualquer expressão foi o que deixou PR 48/49 passarem.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { createStore, createMemoryStorage } from "../src/core/store.js";
import { sanitizeObject, vehicleBeams } from "../src/entities/objects.js";
import { isVehicle, MAX_OBJECTS, vehicleScale } from "../src/entities/specs.js";
import { createPoleRuntime, createPoles } from "../src/entities/poles.js";
import { createDrawings } from "../src/entities/drawings.js";
import { createVehicles } from "../src/entities/vehicles.js";
import { createMapApp, MAP_LAYER_ORDER } from "../src/map/map.js";
import { createWind } from "../src/map/wind.js";
import { glowFeature, GLOW_IMAGE_POLE } from "../src/map/light-glow.js";
import { FakeMapLibre, FakeDocument, FakeMarker } from "./fakes.mjs";

/** Save de campanha antiga completa (pré-PR46, campos faltando/null). */
function legacyPayload() {
  return {
    version: 2,
    savedAt: "2026-12-01T00:00:00.000Z",
    grid: { cols: 9999, rows: 9999 }, // grid divergente: explored zera, resto fica
    tokens: [{ id: "t1", name: "João", type: "player", col: 10, row: 10 }],
    pins: [],
    drawings: [
      // poste antigo: sem zOffset/alpha/faulty
      { id: "poste-velho", type: "pole", cx: -46.62, cy: -23.6575, height: 9, color: "#2b2b35" },
      // poste com height null (save torto/import)
      { id: "poste-null", type: "pole", cx: -46.6198, cy: -23.6575, height: null },
      { id: "poste-novo", type: "pole", cx: -46.6196, cy: -23.6575, height: 9, faulty: false, alpha: 0, zOffset: 0 },
      // automóvel antigo com farol aceso: sem scale (PR 46), sem faulty
      { id: "carro-velho", type: "car", cx: -46.619, cy: -23.657, rot: 0.5, lights: true, color: "#3355aa" },
      { id: "carro-null", type: "car", cx: -46.618, cy: -23.657, scale: null, lights: true },
      { id: "fogueira", type: "campfire", cx: -46.6185, cy: -23.6572, hx: 1.3, hy: 1.3, seed: 7 },
      { id: "predio", type: "building", cx: -46.617, cy: -23.656, hx: 6, hy: 6, height: 18, alpha: 40 },
      { id: "portal", type: "portal-interdimensional", cx: -46.616, cy: -23.656, hx: 4.5, hy: 4.5, height: 9 },
      { id: "muro", type: "wall", cx: -46.615, cy: -23.656, height: 3, pts: [[0, 0], [0.001, 0.0005]], w: null },
    ],
    exploredRLE: [],
    settings: {
      viewMode: "gm",
      lightPreset: "night",
      // O ponto: nomes desligados e salvos na campanha existente.
      showMapLabels: false,
      // sem mapPalette/mapColors (pré-PR46), sem visionFog dinâmico
      showGrid: true,
      showTrees: true,
      shadows: true,
    },
  };
}

/** Monta a mesa com a fiação real (mesma ordem do main.js). */
function makeLegacyTable() {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  const store = createStore({
    state, geo, region,
    deps: { sanitizeObject, isVehicle, maxObjects: MAX_OBJECTS },
    storage: createMemoryStorage(),
  });
  store.applyPayload(legacyPayload());
  const poleRuntime = createPoleRuntime();
  const doc = new FakeDocument();
  const hooks = { document: doc, getEl: (id) => doc.getElementById(id) };
  const poles = createPoles({ state, geo, runtime, poleRuntime, hooks });
  const drawings = createDrawings({ state, geo, runtime, poleRuntime, poles, hooks });
  const vehicles = createVehicles({ state, geo, runtime, poleRuntime, poles, hooks });
  hooks.refreshCars = vehicles.refreshCars;
  const wind = createWind({ state, geo, runtime, drawings, poles, hooks });
  const deps = { poles, drawings, vehicles, wind };
  const mapApp = createMapApp({
    state, geo, region, runtime,
    env: { playersMode: false },
    hooks: { ...hooks, mapLib: FakeMapLibre, createMarker: (el, opts) => new FakeMarker(el, opts) },
    deps,
  });
  const map = mapApp.initMap();
  // Estilo como o MapLibre REAL devolve: base + camadas do app.
  map.styleLayers = [
    { id: "background", type: "background" },
    { id: "poi-label", type: "symbol" },
    { id: "road-label", type: "symbol" },
    ...MAP_LAYER_ORDER.map((id) => ({
      id,
      type: id === "pole-glow" ? "symbol" : "fill-extrusion",
    })),
  ];
  // No MapLibre real as camadas base também existem (getLayer acha).
  for (const l of map.styleLayers) map.layers.add(l.id);
  map.fire("load");
  return { region, geo, state, runtime, store, poles, drawings, vehicles, wind, mapApp, map };
}

/**
 * Avaliador de expressões com a semântica real do MapLibre
 * para os operadores que o app usa: `get` ausente = null,
 * aritmética/comparação numérica com null lança o erro que o
 * Pablo viu no console.
 */
function evalExpr(expr, props = {}, zoom = 17) {
  if (!Array.isArray(expr)) return expr;
  const [op, ...a] = expr;
  const num = (v) => {
    if (typeof v !== "number" || Number.isNaN(v))
      throw new Error(
        `Expected value to be of type number, but found ${v === null ? "null" : typeof v} instead.`,
      );
    return v;
  };
  switch (op) {
    case "get":
      return props[a[0]] ?? null;
    case "coalesce": {
      for (const e of a) {
        const v = evalExpr(e, props, zoom);
        if (v !== null) return v;
      }
      return null;
    }
    case "zoom":
      return zoom;
    case "*":
      return a.reduce((acc, e) => acc * num(evalExpr(e, props, zoom)), 1);
    case "+":
      return a.reduce((acc, e) => acc + num(evalExpr(e, props, zoom)), 0);
    case "==":
      return evalExpr(a[0], props, zoom) === evalExpr(a[1], props, zoom);
    case "interpolate": {
      const input = num(evalExpr(a[1], props, zoom));
      const stops = [];
      for (let i = 2; i < a.length; i += 2)
        stops.push([a[i], evalExpr(a[i + 1], props, zoom)]);
      if (input <= stops[0][0]) return stops[0][1];
      if (input >= stops.at(-1)[0]) return stops.at(-1)[1];
      for (let i = 1; i < stops.length; i++) {
        if (input <= stops[i][0]) {
          const [z0, v0] = stops[i - 1];
          const [z1, v1] = stops[i];
          const base = Array.isArray(a[0]) && a[0][0] === "exponential" ? a[0][1] : 1;
          const t =
            base === 1
              ? (input - z0) / (z1 - z0)
              : (Math.pow(base, input) - Math.pow(base, z0)) /
                (Math.pow(base, z1) - Math.pow(base, z0));
          return num(v0) + (num(v1) - num(v0)) * t;
        }
      }
      return stops.at(-1)[1];
    }
    default:
      throw new Error(`operador não suportado no avaliador de teste: ${op}`);
  }
}

test("causa raiz: nomes desligados na campanha existente NÃO escondem a pole-glow", () => {
  const { state, wind, map } = makeLegacyTable();
  assert.equal(state.showMapLabels, false, "fixture: nomes desligados e salvos");
  assert.equal(state.lightPreset, "night");
  wind.applyMapLight();
  assert.equal(map.layout["poi-label"].visibility, "none", "rótulos do estilo base somem");
  assert.equal(map.layout["road-label"].visibility, "none");
  assert.notEqual(
    map.layout["pole-glow"]?.visibility,
    "none",
    "a poça de luz dos postes NÃO é rótulo: continua visível à noite",
  );
  // Ligar os nomes de volta também não mexe na luz.
  state.showMapLabels = true;
  wind.applyMapLight();
  assert.equal(map.layout["poi-label"].visibility, "visible");
  assert.notEqual(map.layout["pole-glow"]?.visibility, "none");
  // E desligar de novo (o caminho do checkbox) idem.
  state.showMapLabels = false;
  wind.applyMapLight();
  assert.notEqual(map.layout["pole-glow"]?.visibility, "none");
});

test("campanha antiga completa: luz acesa à noite (postes, fogueira, farol)", () => {
  const { state, poles, drawings, map } = makeLegacyTable();
  drawings.refreshDrawingsNow();
  poles.updateGlowOpacity();
  const glow = map.getSource("glow-source").data;
  assert.equal(glow.features.length, 4, "3 postes + 1 fogueira, 1 feição cada");
  for (const f of glow.features) {
    assert.ok(Number.isFinite(f.properties.r) && f.properties.r > 0, "raio finito > 0");
    assert.ok(Number.isFinite(f.properties.o) && f.properties.o > 0);
    assert.ok(map.hasImage(f.properties.icon), "textura da feição registrada");
  }
  const beams = map.getSource("beams-source").data;
  assert.equal(beams.features.length, 2, "PR 64: 2 carros antigos com farol = 1 gradiente cada");
  for (const f of beams.features) assert.ok(Number.isFinite(f.properties.o));
  // Opacidade noturna da camada > 0 para a feição real do poste antigo.
  const def = map.layerDefs["pole-glow"];
  const opacity = evalExpr(map.paint["pole-glow"]["icon-opacity"], glow.features[0].properties);
  assert.ok(opacity > 0.5, `centro da poça forte à noite: ${opacity}`);
  const size = evalExpr(def.layout["icon-size"], glow.features[0].properties, 17);
  assert.ok(size > 0, "tamanho da poça > 0 no zoom de jogo");
  assert.equal(state.drawings.length, 9, "nada da campanha antiga foi apagado");
});

test("nenhuma expressão das camadas do app derruba com feição sem propriedades", () => {
  const { poles, drawings, map } = makeLegacyTable();
  drawings.refreshDrawingsNow();
  poles.updateGlowOpacity();
  const exprs = [];
  for (const [id, def] of Object.entries(map.layerDefs)) {
    for (const [prop, value] of Object.entries(def.layout || {}))
      if (Array.isArray(value) && typeof value[0] === "string") exprs.push([`${id}.${prop}`, value]);
    for (const [prop, value] of Object.entries(def.paint || {}))
      if (Array.isArray(value) && typeof value[0] === "string") exprs.push([`${id}.${prop}`, value]);
    if (Array.isArray(def.filter)) exprs.push([`${id}.filter`, def.filter]);
  }
  // Expressões aplicadas depois via setPaintProperty (período do dia).
  for (const [id, props] of Object.entries(map.paint))
    for (const [prop, value] of Object.entries(props))
      if (Array.isArray(value) && typeof value[0] === "string") exprs.push([`${id}.${prop} (setPaint)`, value]);
  assert.ok(exprs.length >= 30, `varredura ampla: ${exprs.length} expressões`);
  for (const [name, expr] of exprs) {
    // Feição vazia (save antigo/import torto) e feição com nulls:
    // avaliar não pode lançar o erro do console do Pablo.
    assert.doesNotThrow(() => evalExpr(expr, {}), `${name} com feição vazia`);
    assert.doesNotThrow(
      () => evalExpr(expr, { r: null, o: null, base: null, height: null, color: null, icon: null, c: null, tier: null }),
      `${name} com nulls`,
    );
  }
});

test("sanitize: null é ausência, não zero (height/cx/scale de save antigo)", () => {
  const pole = sanitizeObject({ type: "pole", cx: -46.62, cy: -23.65, height: null }, 0);
  assert.equal(pole.height, 9, "poste sem altura nasce na altura padrão, não 0,5 m");
  assert.equal(
    sanitizeObject({ type: "pole", cx: null, cy: null, height: 9 }, 0),
    null,
    "coordenada null não vira objeto em (0,0)",
  );
  assert.equal(vehicleScale({ scale: null }), 1);
  const car = sanitizeObject({ type: "car", cx: -46.62, cy: -23.65, scale: null, lights: true }, 0);
  assert.equal(car.scale, 1, "carro antigo não encolhe para 0,4×");
  assert.ok(vehicleBeams(car)?.length === 1, "farol do carro antigo continua gerando feixe (PR 64: gradiente único)");
});

test("glowFeature: raio/coordenadas tortos viram feição avaliável", () => {
  const f = glowFeature(undefined, NaN, undefined);
  assert.equal(f.properties.r, 0);
  assert.deepEqual(f.geometry.coordinates, [0, 0]);
  assert.equal(glowFeature(-46.62, -23.65, 29.7).properties.r, 29.7);
});

test("sair do interior respeita nomes desligados (sem ressuscitar rótulos)", () => {
  const { state, mapApp, map } = makeLegacyTable();
  state.drawings.push(
    sanitizeObject({ type: "building", id: "casa", cx: -46.62, cy: -23.65, hx: 5, hy: 5, height: 6 }, 99),
  );
  mapApp.applyInteriorView({ parentId: "casa" });
  assert.equal(map.layout["pole-glow"].visibility, "none", "dentro do interior a cidade some");
  mapApp.applyInteriorView(null);
  assert.equal(map.layout["pole-glow"].visibility, "visible", "ao sair, a luz volta");
  assert.equal(map.layout["poi-label"].visibility, "none", "rótulos continuam desligados");
});

test("fiação real: main.js liga wind/poles e o load chama applyMapLight", () => {
  const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  assert.match(main, /createWind\(\{ state, geo, runtime, drawings, poles, hooks \}\)/);
  const mapSrc = readFileSync(new URL("../src/map/map.js", import.meta.url), "utf8");
  assert.match(mapSrc, /deps\.wind\.applyMapLight\(\)/);
  assert.ok(mapSrc.indexOf("ensureGlowImages(m)") < mapSrc.indexOf('id: "pole-glow"'),
    "textura registrada antes da camada no load");
  const windSrc = readFileSync(new URL("../src/map/wind.js", import.meta.url), "utf8");
  assert.match(windSrc, /MAP_LAYER_ORDER\.includes\(layer\.id\)/,
    "toggle de rótulos isenta as camadas do app");
});
