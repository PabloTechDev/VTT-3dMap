/**
 * Xandre — tests/pr66-performance-update-data.test.mjs
 * PR 66 (performance do mapa): editar 1 estrutura mandava a
 * fonte `props` inteira (16.875 feições / 6,6 MB no cenário
 * de 3.000 estruturas) para o MapLibre reindexar. Agora o
 * `sendSource` usa `GeoJSONSource.updateData(diff)` com só
 * as peças mudadas (id estável por peça), e o `setData`
 * completo continua sendo a reserva: fonte nova, interior,
 * massa/importação, diff inseguro, sem `updateData` ou
 * falha dele. Sem mudança visual/celular/Firebase/save.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { cloneDrawings, pushDrawingsHistory, undoMove } from "../src/core/history.js";
import { sanitizeObject, objectFeatures } from "../src/entities/objects.js";
import { createDrawings, diffFeatures, DIFF_MAX_FEATURES } from "../src/entities/drawings.js";
import { FakeDocument, FakeWindow, FakeMap, FakeMapLibre, FakeMarker, FakeSource } from "./fakes.mjs";

const CX = -46.62, CY = -23.6575;
const CITY_TYPES = ["sobrado", "loja", "building", "pole", "tree", "casa-terrea", "galpao-industrial", "car"];

function city(n) {
  return Array.from({ length: n }, (_, i) =>
    sanitizeObject(
      {
        id: `obj-${i}`, type: CITY_TYPES[i % CITY_TYPES.length],
        cx: -46.63 + (i % 60) * 0.00045, cy: -23.675 + Math.floor(i / 60) * 0.00045,
        hx: 7, hy: 6, rot: 0, height: 9, color: "#b5654d", seed: i * 7919, variant: "ramificada",
      },
      i,
    ),
  ).filter(Boolean);
}

/** createDrawings com fontes falsas que aplicam o diff como o MapLibre. */
function makeDrawings(drawings, hooksExtra = {}) {
  const state = { drawings, wind: true };
  const sources = {};
  const hooks = {
    map: { getSource: (name) => (sources[name] ??= new FakeSource()) },
    ...hooksExtra,
  };
  const dr = createDrawings({ state, geo: {}, runtime: { mapLoaded: true }, hooks });
  return { state, sources, dr };
}

const idsOf = (src) => src.data.features.map((f) => f.id);
const assertUniqueIds = (src, label) => {
  const ids = idsOf(src);
  assert.equal(new Set(ids).size, ids.length, `${label}: peça duplicada na fonte`);
  assert.ok(ids.every((id) => typeof id === "string" && id.includes("#")), `${label}: peça sem id estável`);
};

// ---------------------------------------------------------------- ids/diff

test("id por peça: estável, único, properties.id continua o da estrutura (inclusive tombado)", () => {
  const d = sanitizeObject({ id: "casa-1", type: "sobrado", cx: CX, cy: CY, hx: 7, hy: 6, rot: 0, height: 9, color: "#b5654d" }, 0);
  const feats = objectFeatures(d);
  assert.ok(feats.length > 1);
  assert.deepEqual(feats.map((f) => f.id), feats.map((_, i) => `casa-1#${i}`));
  assert.ok(feats.every((f) => f.properties.id === "casa-1"));
  // mover não muda os ids (é o endereço do update)
  const moved = objectFeatures({ ...d, cx: CX + 0.001 });
  assert.deepEqual(moved.map((f) => f.id), feats.map((f) => f.id));
  // tombado fatia em lâminas, ids continuam únicos e estáveis
  const tilted = objectFeatures(sanitizeObject({ id: "casa-1", type: "sobrado", cx: CX, cy: CY, hx: 7, hy: 6, rot: 0, height: 9, color: "#b5654d", pitch: 0.6 }, 0));
  assert.ok(tilted.length > feats.length);
  assert.equal(new Set(tilted.map((f) => f.id)).size, tilted.length);
});

test("diffFeatures: add/update/remove no formato do MapLibre; inseguro devolve null", () => {
  const feat = (id, color = "#111111", x = 0, extra = {}) => ({
    type: "Feature", id,
    properties: { id: id.split("#")[0], color, base: 0, height: 9, ...extra },
    geometry: { type: "Polygon", coordinates: [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 0]]] },
  });
  const a = feat("a#0"), b = feat("b#0"), c = feat("c#0");
  const b2 = feat("b#0", "#222222", 5); // geometria + cor novas
  const d = feat("d#0");
  const diff = diffFeatures([a, b, c], [a, b2, d]);
  assert.deepEqual(diff.remove, ["c#0"]);
  assert.deepEqual(diff.add, [d]);
  assert.equal(diff.update.length, 1);
  assert.equal(diff.update[0].id, "b#0");
  assert.equal(diff.update[0].newGeometry, b2.geometry);
  assert.deepEqual(diff.update[0].addOrUpdateProperties, [{ key: "color", value: "#222222" }]);

  // propriedade que some vira removeProperties; clone de conteúdo igual não manda nada
  const withPhase = feat("a#0", "#111111", 0, { phase: 1.5 });
  const noPhase = { ...feat("a#0"), geometry: withPhase.geometry };
  assert.deepEqual(diffFeatures([withPhase], [noPhase]).update[0].removeProperties, ["phase"]);
  const clone = { type: "Feature", id: "a#0", properties: { ...a.properties }, geometry: a.geometry };
  assert.deepEqual(diffFeatures([a], [clone]), {});
  assert.deepEqual(diffFeatures([a, b], [a, b]), {});

  // inseguro: sem id, duplicado, reordenou, colide com peça intacta
  assert.equal(diffFeatures([a], [{ type: "Feature", properties: {}, geometry: a.geometry }]), null);
  assert.equal(diffFeatures([a, b], [a, feat("b#0"), feat("b#0", "#333333")]), null);
  assert.equal(diffFeatures([a, b, c], [b, a, c]), null);
  assert.equal(diffFeatures([a, b], [a, b, feat("a#0", "#444444")]), null);
});

// ---------------------------------------------------------------- envio

test("editar/apagar/adicionar 1 estrutura vai por diff; nada some nem duplica", () => {
  const drawings = city(400);
  const { sources, dr } = makeDrawings(drawings);
  dr.refreshDrawingsNow();
  const props = sources["props-source"];
  assert.equal(props.sets, 1, "primeiro envio é setData completo");
  assert.equal(props.updates, 0);
  const total = props.data.features.length;
  assertUniqueIds(props, "props inicial");

  // editar 1 sobrado: só update das peças dele
  const sobrado = drawings.find((d) => d.type === "sobrado");
  sobrado.cx += 0.0002;
  dr.refreshDrawingsNow();
  assert.equal(props.sets, 1, "edição simples não reenvia a fonte inteira");
  assert.equal(props.updates, 1);
  const diff = props.diffs.at(-1);
  assert.ok(!diff.add && !diff.remove, "só update");
  assert.ok(diff.update.length >= 1 && diff.update.length <= 20, `update de ${diff.update.length} peças`);
  assert.ok(diff.update.every((u) => u.id.startsWith(`${sobrado.id}#`)));
  assert.equal(props.data.features.length, total, "nenhuma peça some/duplica");
  assertUniqueIds(props, "props após editar");
  // a geometria na fonte é a nova (comparada com geração fresca)
  const fresh = objectFeatures(sobrado);
  for (const f of fresh) {
    const inSource = props.data.features.find((x) => x.id === f.id);
    assert.deepEqual(inSource.geometry, f.geometry);
    assert.deepEqual(inSource.properties, f.properties);
  }

  // apagar 1 loja: só remove das peças dela
  const idx = drawings.findIndex((d) => d.type === "loja");
  const [removed] = drawings.splice(idx, 1);
  dr.refreshDrawingsNow();
  assert.equal(props.sets, 1);
  assert.equal(props.updates, 2);
  assert.ok(props.diffs.at(-1).remove.every((id) => id.startsWith(`${removed.id}#`)));
  assert.ok(!idsOf(props).some((id) => id.startsWith(`${removed.id}#`)));
  assertUniqueIds(props, "props após apagar");

  // adicionar de volta: só add
  drawings.splice(idx, 0, removed);
  dr.refreshDrawingsNow();
  assert.equal(props.sets, 1);
  assert.equal(props.updates, 3);
  assert.ok(props.diffs.at(-1).add.every((f) => f.id.startsWith(`${removed.id}#`)));
  assert.equal(props.data.features.length, total);
  assertUniqueIds(props, "props após adicionar");

  // refresh sem mudança não manda nada (PR 58 preservado)
  dr.refreshDrawingsNow();
  assert.equal(props.sets, 1);
  assert.equal(props.updates, 3);

  // transparência: peça sai de props (remove) e entra no
  // fantasma (add); voltar desfaz os dois lados, sem duplicar
  const ghost = sources["ghost-source"];
  sobrado.alpha = 40;
  dr.refreshDrawingsNow();
  assert.ok(props.diffs.at(-1).remove.every((id) => id.startsWith(`${sobrado.id}#`)));
  assert.ok(ghost.diffs.at(-1).add.every((f) => f.id.startsWith(`${sobrado.id}#`)));
  assert.ok(!idsOf(props).some((id) => id.startsWith(`${sobrado.id}#`)));
  assertUniqueIds(ghost, "ghost com sobrado transparente");
  sobrado.alpha = 0;
  dr.refreshDrawingsNow();
  assert.ok(idsOf(props).some((id) => id.startsWith(`${sobrado.id}#`)));
  assert.ok(!idsOf(ghost).some((id) => id.startsWith(`${sobrado.id}#`)));
  assert.equal(props.data.features.length, total);
  assertUniqueIds(props, "props após transparência ida e volta");
});

test("massa e importação vão por setData completo", () => {
  const drawings = city(400);
  const { state, sources, dr } = makeDrawings(drawings);
  dr.refreshDrawingsNow();
  const props = sources["props-source"];
  assert.equal(props.sets, 1);

  // massa: apagar metade da cidade de uma vez (diff grande
  // demais para valer a pena -> setData; lote pequeno continua
  // no diff, que é mais barato que reenviar tudo)
  state.drawings = drawings.slice(200);
  dr.refreshDrawingsNow();
  assert.equal(props.sets, 2, "massa usa setData");
  assert.equal(props.updates, 0);
  assertUniqueIds(props, "props após massa");

  // importação: lista inteira trocada (ids novos)
  state.drawings = city(400).map((d, i) => ({ ...d, id: `importado-${i}` }));
  dr.refreshDrawingsNow();
  assert.equal(props.sets, 3, "importação usa setData");
  assert.equal(props.updates, 0);
  assertUniqueIds(props, "props após importação");
  assert.ok(DIFF_MAX_FEATURES >= 51, "teto do diff acima da maior estrutura sozinha");
});

test("interior: entrar/sair usa setData; editar filho dentro usa diff", () => {
  const parent = sanitizeObject({
    id: "galpao", type: "galpao-industrial", cx: CX, cy: CY, hx: 15, hy: 12, rot: 0, height: 8, color: "#666666",
    children: [
      { id: "mesa", type: "mesa", cx: CX, cy: CY, hx: 2, hy: 2, rot: 0, height: 1, color: "#9a7a52" },
      { id: "cama", type: "cama", cx: CX + 0.0002, cy: CY, hx: 2, hy: 2, rot: 0, height: 1, color: "#7a6a9a" },
    ],
  }, 0);
  const drawings = [parent, ...city(60)];
  let inside = false;
  const { sources, dr } = makeDrawings(drawings, {
    visibleDrawings: () => (inside ? [parent, ...parent.children] : drawings),
    interiorParent: () => (inside ? parent : null),
  });
  dr.refreshDrawingsNow();
  const props = sources["props-source"];
  const ghost = sources["ghost-source"];
  const setsFora = props.sets;

  inside = true;
  dr.refreshDrawingsNow();
  assert.equal(props.sets, setsFora + 1, "entrar no interior é setData");
  assert.equal(props.updates, 0);
  assert.ok(ghost.data.features.some((f) => f.properties.id === "galpao"), "pai fantasma dentro");
  assert.ok(props.data.features.some((f) => f.properties.id === "mesa"), "filho opaco dentro");
  assertUniqueIds(props, "props dentro");
  assertUniqueIds(ghost, "ghost dentro");

  // editar 1 filho dentro: diff pequeno, sem setData
  parent.children[0].cx += 0.0001;
  const setsDentro = props.sets;
  dr.refreshDrawingsNow();
  assert.equal(props.sets, setsDentro, "editar filho dentro não reenvia tudo");
  assert.equal(props.updates, 1);
  assert.ok(props.diffs.at(-1).update.every((u) => u.id.startsWith("mesa#")));
  // refresh repetido dentro: clones fantasma do pai não geram envio
  const ghostSets = ghost.sets, ghostUpdates = ghost.updates;
  dr.refreshDrawingsNow();
  assert.equal(ghost.sets, ghostSets);
  assert.equal(ghost.updates, ghostUpdates);

  inside = false;
  dr.refreshDrawingsNow();
  assert.equal(props.sets, setsDentro + 1, "sair do interior é setData");
  assert.ok(!ghost.data.features.some((f) => f.properties.id === "galpao"), "pai sai do fantasma");
  assertUniqueIds(props, "props fora de novo");
});

test("fonte recriada recebe setData; sem updateData ou com falha cai para setData", async () => {
  const drawings = city(80);
  const { sources, dr } = makeDrawings(drawings);
  dr.refreshDrawingsNow();
  const sobrado = drawings.find((d) => d.type === "sobrado");

  // fonte recriada (outro objeto, como style reload): completa
  sources["props-source"] = new FakeSource();
  sobrado.cx += 0.0002;
  dr.refreshDrawingsNow();
  assert.equal(sources["props-source"].sets, 1);
  assert.equal(sources["props-source"].updates, 0);
  assert.ok(sources["props-source"].data.features.length > 100);

  // sem updateData (MapLibre antigo/fake simples): setData como antes
  const semUpdate = { sets: 0, data: null, setData(fc) { this.sets++; this.data = fc; } };
  sources["props-source"] = semUpdate;
  sobrado.cx += 0.0002;
  dr.refreshDrawingsNow(); // fonte nova: setData
  sobrado.cx += 0.0002;
  dr.refreshDrawingsNow(); // edição simples sem updateData: setData
  assert.equal(semUpdate.sets, 2);
  assert.ok(semUpdate.data.features.some((f) => f.id.startsWith(`${sobrado.id}#`)));

  // updateData que lança: cai para setData na mesma edição
  const quebrado = new FakeSource();
  sources["props-source"] = quebrado;
  sobrado.cx += 0.0002;
  dr.refreshDrawingsNow(); // setData (fonte nova)
  quebrado.updateData = () => { throw new Error("sem ids únicos"); };
  sobrado.cx += 0.0002;
  dr.refreshDrawingsNow();
  assert.equal(quebrado.sets, 2, "falha síncrona do diff reenvia completo");
  assertUniqueIds(quebrado, "props após falha síncrona");

  // updateData que rejeita (assíncrono): reenvia completo
  const rejeita = new FakeSource();
  sources["props-source"] = rejeita;
  sobrado.cx += 0.0002;
  dr.refreshDrawingsNow();
  rejeita.updateData = () => Promise.reject(new Error("worker recusou"));
  sobrado.cx += 0.0002;
  dr.refreshDrawingsNow();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(rejeita.sets, 2, "falha assíncrona do diff reenvia completo");
  assertUniqueIds(rejeita, "props após falha assíncrona");
});

test("debounce de 16 ms coalesce: diff parte do último confirmado para o estado final", () => {
  const drawings = city(120);
  const timers = [];
  const { sources, dr } = makeDrawings(drawings, {
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
  });
  dr.refreshDrawingsNow();
  const props = sources["props-source"];
  const sobrado = drawings.find((d) => d.type === "sobrado");
  const loja = drawings.find((d) => d.type === "loja");

  // três edições rápidas antes do timer disparar
  sobrado.cx += 0.0001;
  dr.refreshDrawings();
  sobrado.cx += 0.0001;
  loja.color = "#123456";
  dr.refreshDrawings();
  drawings.splice(drawings.indexOf(loja), 1);
  dr.refreshDrawings();
  assert.equal(timers.length, 1, "um timer só (coalescido)");
  assert.equal(timers[0].ms, 16);
  timers[0].fn(); // como o navegador chama: sem argumento
  assert.equal(props.sets, 1);
  assert.equal(props.updates, 1, "um diff só, do confirmado ao final");
  const diff = props.diffs.at(-1);
  assert.ok(diff.update.every((u) => u.id.startsWith(`${sobrado.id}#`)));
  assert.ok(diff.remove.every((id) => id.startsWith(`${loja.id}#`)));
  assertUniqueIds(props, "props após coalescer");
});

test("undo, massa e substituir íntegros na fonte", () => {
  const drawings = city(200);
  const { state, sources, dr } = makeDrawings(drawings);
  state.history = [];
  state.redo = [];
  dr.refreshDrawingsNow();
  const props = sources["props-source"];
  const total = props.data.features.length;

  // editar 1 + Ctrl+Z: diff de ida e de volta, fonte igual ao início
  const before = cloneDrawings(state.drawings);
  const sobrado = state.drawings.find((d) => d.type === "sobrado");
  sobrado.cx += 0.001;
  assert.equal(pushDrawingsHistory(state, before), true);
  dr.refreshDrawingsNow();
  assert.equal(props.updates, 1);
  undoMove(state, {});
  dr.refreshDrawingsNow();
  assert.equal(props.sets, 1, "undo de 1 edição também é diff");
  assert.equal(props.updates, 2);
  assert.equal(props.data.features.length, total);
  const restored = state.drawings.find((d) => d.id === sobrado.id);
  for (const f of objectFeatures(restored)) {
    const inSource = props.data.features.find((x) => x.id === f.id);
    assert.deepEqual(inSource.geometry, f.geometry);
  }

  // substituir (PR 50): mesmo lugar, tipo/id novos -> remove+add
  const idx = state.drawings.findIndex((d) => d.type === "loja");
  const old = state.drawings[idx];
  state.drawings[idx] = sanitizeObject(
    { id: "substituto", type: "padaria", cx: old.cx, cy: old.cy, hx: old.hx, hy: old.hy, rot: old.rot, height: old.height, color: old.color },
    idx,
  );
  dr.refreshDrawingsNow();
  const diff = props.diffs.at(-1);
  assert.ok(diff.remove.every((id) => id.startsWith(`${old.id}#`)));
  assert.ok(diff.add.every((f) => f.id.startsWith("substituto#")));
  assertUniqueIds(props, "props após substituir");

  // massa apagar + Ctrl+Z: setData nos dois sentidos, tudo volta
  const beforeMass = cloneDrawings(state.drawings);
  const totalBeforeMass = props.data.features.length;
  state.drawings = state.drawings.slice(120);
  pushDrawingsHistory(state, beforeMass);
  const setsBefore = props.sets;
  dr.refreshDrawingsNow();
  assert.equal(props.sets, setsBefore + 1, "apagar em massa é setData");
  undoMove(state, {});
  dr.refreshDrawingsNow();
  assert.equal(props.sets, setsBefore + 2, "undo da massa é setData");
  assert.equal(props.data.features.length, totalBeforeMass, "tudo voltou, nada duplicou");
  assertUniqueIds(props, "props após undo da massa");
});

// ---------------------------------------------------------------- app montado

test("app montado (createApp): editar estrutura usa diff pela fiação real", () => {
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const app = createApp({
    document: doc,
    window: win,
    location: { href: "http://localhost/mapa3d.html", search: "" },
    search: "",
    storage: createMemoryStorage(),
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: null,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    now: () => 100000,
    registerDomContentLoaded: false,
    hooks: {},
  });
  app.bootstrapMaster();
  app.runtime.mapLoaded = true;
  app.runtime.map = new FakeMap();
  app.runtime.map.zoom = 17;

  app.state.drawings.push(...city(200));
  app.drawings.refreshDrawingsNow();
  const props = app.runtime.map.getSource("props-source");
  assert.equal(props.sets, 1, "primeiro envio completo pela fiação real");
  assert.ok(props.data.features.length > 500);
  assertUniqueIds(props, "props no app montado");

  const sobrado = app.state.drawings.find((d) => d.type === "sobrado");
  sobrado.cx += 0.0005;
  app.drawings.refreshDrawingsNow();
  assert.equal(props.sets, 1, "edição simples não reenvia a fonte inteira");
  assert.equal(props.updates, 1, "diff aplicado pela fiação real (sem hook injetado)");
  assertUniqueIds(props, "props no app montado após editar");
  const fresh = objectFeatures(sobrado);
  for (const f of fresh)
    assert.deepEqual(props.data.features.find((x) => x.id === f.id).geometry, f.geometry);
});
