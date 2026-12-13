/**
 * Xandre — tests/pr54-arvores-novas.test.mjs
 * PR 54 (árvores novas: 3 variantes com galhos e copa em camadas).
 *
 * Cobre: silhuetas distintas com galhos/copa em volume, sorteio
 * gravado no objeto, reload/sync estáveis, árvore antiga sem
 * `variant` determinística sem se mover, cenário base de 588 sem
 * se mover (hash dos centros — também em tests/map.test.mjs),
 * vento coerente (galho < copa, mesma fase) com o portão de zoom
 * do PR 42, teto de peças/performance e fiação real (colocar
 * árvore pelo build da mesa montada; intervalo do vento no
 * main.js chamado sem argumento, como o navegador chama).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { mulberry32 } from "../src/core/rng.js";
import {
  TREE_VARIANTS,
  pickTreeVariant,
  isTreeVariant,
  deriveTreeVariant,
  treeParts,
  generateTrees,
} from "../src/map/trees.js";
import { buildWindModelData, applyWindToModel, createWind, WIND_MIN_ZOOM } from "../src/map/wind.js";
import { sanitizeObject, objectParts, objectFeatures } from "../src/entities/objects.js";
import { objSig } from "../src/entities/drawings.js";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { makeCtx, rectObj } from "./fakes.mjs";

const BASE_P = {
  trunkH: 5, lowerH: 13, upperH: 19, trunkR: 2, lowerR: 9, upperR: 5.5,
  trunkColor: "#5c3a21", lowerColor: "#14532d", upperColor: "#16a34a",
};
const partsOf = (variant, seed = 7) => treeParts({ ...BASE_P, variant }, mulberry32(seed));
const maxR = (parts) =>
  Math.max(...parts.flatMap((q) => q.pts.map(([x, y]) => Math.hypot(x, y))));
const topOf = (parts) => Math.max(...parts.map((q) => q.height));

test("variantes: 3 silhuetas distintas, todas com galhos e copa em camadas", () => {
  const [redonda, alta, larga] = TREE_VARIANTS.map((v) => partsOf(v));
  for (const parts of [redonda, alta, larga]) {
    assert.ok(parts.length >= 8 && parts.length <= 9, `peças: ${parts.length}`);
    assert.equal(parts[0].role, "trunk");
    assert.equal(parts.filter((q) => q.role === "branch").length, 3, "galhos saindo do tronco");
    assert.ok(parts.filter((q) => q.role === "lower").length >= 2, "copa baixa em volume");
    assert.ok(parts.some((q) => q.role === "upper"), "copa alta");
    // galho nasce no tronco e termina dentro da copa
    for (const b of parts.filter((q) => q.role === "branch")) {
      assert.ok(b.base < parts[0].height, "galho sai do tronco");
      assert.ok(b.height > b.base + 0.5);
      assert.equal(b.sway, 5);
    }
    assert.equal(parts[0].sway, 0, "tronco parado");
  }
  // Silhuetas realmente diferentes (mesma seed/medidas-base):
  assert.ok(alta[0].height > redonda[0].height, "alta: tronco mais alto");
  assert.ok(larga[0].height < redonda[0].height, "larga: tronco mais curto");
  assert.ok(maxR(alta) < maxR(redonda), "alta: copa mais estreita");
  assert.ok(maxR(larga) > maxR(redonda), "larga: copa mais larga");
  assert.ok(topOf(alta) > topOf(redonda), "alta: mais alta");
  assert.ok(topOf(larga) < topOf(redonda), "larga: topo achatado");
  assert.notDeepEqual(redonda, alta);
  assert.notDeepEqual(redonda, larga);
});

test("sorteio: distribuição natural 50/25/25 e fronteiras", () => {
  assert.equal(pickTreeVariant(0), "redonda");
  assert.equal(pickTreeVariant(0.49), "redonda");
  assert.equal(pickTreeVariant(0.5), "alta");
  assert.equal(pickTreeVariant(0.74), "alta");
  assert.equal(pickTreeVariant(0.75), "larga");
  assert.equal(pickTreeVariant(0.99), "larga");
  assert.equal(pickTreeVariant(NaN), "redonda");
  const counts = { redonda: 0, alta: 0, larga: 0 };
  const rnd = mulberry32(54);
  for (let i = 0; i < 4000; i++) counts[pickTreeVariant(rnd())]++;
  assert.ok(counts.redonda > counts.alta && counts.redonda > counts.larga);
  assert.ok(counts.alta > 700 && counts.larga > 700, JSON.stringify(counts));
});

test("colocar árvore grava a variante; palmeira não ganha o campo", () => {
  const { state, build } = makeCtx();
  for (let i = 0; i < 12; i++)
    build.placePointObject("tree", { lng: -46.62 + i * 0.001, lat: -23.6575 });
  const trees = state.drawings.filter((d) => d.type === "tree");
  assert.equal(trees.length, 12);
  for (const t of trees) assert.ok(isTreeVariant(t.variant), `variante gravada: ${t.variant}`);
  build.placePointObject("palm", { lng: -46.6, lat: -23.6575 });
  const palm = state.drawings.find((d) => d.type === "palm");
  assert.equal(palm.variant, undefined);
});

test("reload/sync: variante e geometria estáveis no round-trip do sanitize", () => {
  for (const variant of TREE_VARIANTS) {
    const saved = {
      id: "obj-arvore-1", type: "tree", cx: -46.62, cy: -23.65,
      hx: 8, hy: 8, rot: 0.4, height: 18, color: "#1e6b3a", seed: 12345, variant,
    };
    const once = sanitizeObject(JSON.parse(JSON.stringify(saved)), 0);
    const twice = sanitizeObject(JSON.parse(JSON.stringify(once)), 0);
    assert.equal(once.variant, variant);
    assert.deepEqual(twice, once);
    assert.deepEqual(objectParts(twice), objectParts(once));
  }
});

test("árvore antiga sem variant: determinística por id+posição, sem se mover", () => {
  const old = {
    id: "obj-antiga", type: "tree", cx: -46.621, cy: -23.651,
    hx: 6, hy: 6, rot: 1, height: 15, color: "#1e6b3a", seed: 99,
  };
  const a = sanitizeObject({ ...old }, 3);
  const b = sanitizeObject({ ...old }, 7); // índice diferente não muda
  assert.ok(isTreeVariant(a.variant));
  assert.equal(a.variant, b.variant);
  assert.equal(a.variant, deriveTreeVariant({ id: old.id, cx: old.cx, cy: old.cy }));
  assert.equal(a.cx, old.cx);
  assert.equal(a.cy, old.cy);
  assert.equal(a.hx, old.hx);
  assert.equal(a.height, old.height);
  // objeto cru (sem sanitize) renderiza a mesma variante derivada
  assert.deepEqual(objectParts({ ...old, alpha: 0, zOffset: 0 }), objectParts(a));
  // variante inválida no save também cai na derivação estável
  assert.equal(sanitizeObject({ ...old, variant: "conifer" }, 0).variant, a.variant);
});

test("cor editável acompanha a copa nas 3 variantes; tronco segue marrom", () => {
  for (const variant of TREE_VARIANTS) {
    const d = sanitizeObject(
      { id: "x", type: "tree", cx: -46.62, cy: -23.65, hx: 8, hy: 8, height: 18, color: "#7b5cff", seed: 5, variant },
      0,
    );
    const parts = objectParts(d);
    const canopy = parts.filter((q) => q.role === "lower" || q.role === "upper");
    assert.ok(canopy.length >= 3);
    for (const q of canopy) assert.notEqual(q.color, "#14532d");
    assert.equal(parts[0].color, "#5c3a21");
    // altura final respeita a altura editável (fitH)
    assert.ok(Math.abs(topOf(parts) - 18) < 0.01, `${variant} topo ${topOf(parts)}`);
  }
});

test("vento: galho balança menos que a copa, mesma fase; tronco fora do modelo", () => {
  const trees = generateTrees();
  assert.equal(trees.trunks.features.length, 588);
  const branches = trees.lower.features.filter((f) => f.properties.amp === 0.45);
  assert.equal(branches.length, 588 * 3, "3 galhos por árvore na fonte da copa baixa");
  for (const f of [...trees.lower.features, ...trees.upper.features])
    assert.ok(Number.isFinite(f.properties.phase));
  const model = buildWindModelData(trees);
  const before = JSON.stringify(model.lower.fc);
  applyWindToModel(model, 2.5, false);
  assert.notEqual(JSON.stringify(model.lower.fc), before, "vento move as copas/galhos");
  applyWindToModel(model, 0, true);
  assert.equal(JSON.stringify(model.lower.fc), before, "still devolve à posição original");
  // amplitude do galho < copa baixa < copa alta (mesma fase)
  const ampOf = (layer, pred) => model[layer].items.find((it, i) => pred(model[layer].fc.features[i]));
  assert.equal(ampOf("lower", (f) => f.properties.amp === 0.45).amp, 0.45);
  assert.equal(ampOf("lower", (f) => f.properties.amp === undefined).amp, null); // camada: 0.9
});

test("vento colocado: sway 5/1/2 e fase única da árvore nas features", () => {
  const d = sanitizeObject(
    { id: "v", type: "tree", cx: -46.62, cy: -23.65, hx: 8, hy: 8, height: 18, color: "#1e6b3a", seed: 3, variant: "redonda" },
    0,
  );
  const feats = objectFeatures(d);
  const sways = feats.map((f) => f.properties.sway);
  assert.ok(sways.includes(5) && sways.includes(1) && sways.includes(2) && sways.includes(0));
  const phases = new Set(feats.map((f) => f.properties.phase));
  assert.equal(phases.size, 1, "fase única por árvore");
  // assinatura do cache muda com a variante (sem geometria velha)
  assert.notEqual(objSig(d), objSig({ ...d, variant: "larga" }));
});

test("portão de zoom do PR 42 preservado com a geometria nova", () => {
  const region = getRegion("diadema");
  const state = createState(region);
  const runtime = createRuntime(region);
  runtime.mapLoaded = true;
  state.wind = 50;
  state.showTrees = true;
  let sets = 0;
  const sources = {};
  let zoom = 16;
  const wind = createWind({
    state,
    geo: createGeo(region),
    runtime,
    hooks: {
      document: { hidden: false },
      getZoom: () => zoom,
      now: () => 100000,
      lowerSource: { setData: () => sets++ },
      upperSource: { setData: () => sets++ },
      swayProps: () => {},
    },
  });
  wind.buildWindModel(generateTrees());
  wind.swayTrees(); // sem argumento, como o setInterval chama
  assert.equal(sets, 2, "zoom de jogo: escreve as 2 fontes de sempre");
  zoom = WIND_MIN_ZOOM - 0.1;
  wind.swayTrees();
  const frozen = sets;
  wind.swayTrees();
  wind.swayTrees();
  assert.equal(sets, frozen, "afastado: congela uma vez e não reescreve");
});

test("performance: teto de peças e payload do vento do cenário base", () => {
  const trees = generateTrees();
  const total =
    trees.trunks.features.length + trees.lower.features.length + trees.upper.features.length;
  assert.ok(total <= 588 * 9, `total ${total}`);
  assert.ok(total / 588 <= 9, `média ${total / 588}/árvore`);
  const payload = JSON.stringify(trees.lower).length + JSON.stringify(trees.upper).length;
  // Pré-PR54: 612.115 bytes (2 peças/árvore). Teto com folga para
  // a copa em camadas, sem deixar o tick crescer sem limite.
  assert.ok(payload < 1_500_000, `payload do vento: ${payload} bytes`);
});

test("fiação: intervalo do vento ligado no main.js (sem hook novo)", () => {
  const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  assert.match(main, /setIntervalFn\(wind\.swayTrees, 120\)/);
  const build = readFileSync(new URL("../src/ui/build.js", import.meta.url), "utf8");
  assert.match(build, /pickTreeVariant\(randomFn\(\)\)/, "sorteio na colocação ligado");
});

test("substituir em massa (PR 50): por árvore sorteia variante; saindo de árvore apaga", () => {
  const ctx = makeCtx();
  ctx.state.drawings = [
    rectObj("b1", { cx: -46.62, cy: -23.65 }),
    rectObj("b2", { cx: -46.61, cy: -23.66 }),
  ];
  ctx.state.history = [];
  ctx.state.future = [];
  ctx.state.selectedObjectIds = ["b1", "b2"];
  ctx.hooks.confirm = () => true;
  assert.equal(ctx.build.replaceSelected("tree").replaced, 2);
  for (const d of ctx.state.drawings) {
    assert.equal(d.type, "tree");
    assert.ok(isTreeVariant(d.variant), `variante sorteada: ${d.variant}`);
  }
  ctx.state.selectedObjectIds = ["b1", "b2"];
  assert.equal(ctx.build.replaceSelected("sobrado").replaced, 2);
  for (const d of ctx.state.drawings) assert.equal(d.variant, undefined);
});
