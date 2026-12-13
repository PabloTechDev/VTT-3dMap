/**
 * Xandre — tests/pr49-correcao-iluminacao-postes.test.mjs
 * PR 49: regressão do "nenhuma luz à noite" reportado pelo Pablo
 * depois do PR 48 (print: rua preta, postes sem poça nenhuma).
 *
 * Causa raiz: a expressão de `icon-size` do PR 48 aninhava o
 * `interpolate` de zoom dentro de `["*", ["get","r"], …]`. A
 * spec do MapLibre só aceita `["zoom"]` como entrada de um
 * `interpolate`/`step` EXTERNO em layout/paint; fora disso a
 * camada inteira é rejeitada em silêncio (erro no console,
 * `addLayer` não adiciona). Fonte e postes estavam certos —
 * a camada `pole-glow` simplesmente nunca existiu no mapa real.
 * Os fakes aceitavam qualquer expressão, então a suíte passou.
 *
 * Este teste implementa a regra da spec e a aplica à camada
 * REAL criada pelo `initMap` (fiação de produção, não função
 * isolada): se alguém voltar a aninhar zoom, ele falha aqui —
 * que é exatamente o que teria pego o bug antes do merge.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import {
  GLOW_IMAGE_POLE,
  GLOW_TEXTURE_SIZE,
  glowIconSizeExpression,
  glowOpacityExpression,
} from "../src/map/light-glow.js";
import { createMapApp } from "../src/map/map.js";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState, createRuntime } from "../src/core/state.js";
import { FakeMapLibre, FakeDocument, FakeMarker } from "./fakes.mjs";

/**
 * Regra da spec (MapLibre Style Spec, "Camera expressions"):
 * em layout/paint, `["zoom"]` só pode aparecer como entrada de
 * um `interpolate`/`step` externo (ou dentro de `let` externo).
 * Retorna a lista de violações encontradas na expressão.
 */
function zoomRuleViolations(expr) {
  const violations = [];
  const isZoom = (e) => Array.isArray(e) && e.length === 1 && e[0] === "zoom";
  function walk(e, isOuterCurveInput) {
    if (!Array.isArray(e)) return;
    if (isZoom(e)) {
      if (!isOuterCurveInput) violations.push(JSON.stringify(e));
      return;
    }
    e.forEach((child, i) => walk(child, false));
  }
  if (Array.isArray(expr) && (expr[0] === "interpolate" || expr[0] === "step")) {
    // Entrada da curva externa pode ser ["zoom"]; todo o resto, não.
    expr.forEach((child, i) => walk(child, i === 2));
  } else if (Array.isArray(expr) && expr[0] === "let") {
    walk(expr[expr.length - 1], false);
    // (forma let+curva não é usada no projeto; se um dia for,
    // este validador deve ser estendido junto.)
    if (
      Array.isArray(expr[expr.length - 1]) &&
      (expr[expr.length - 1][0] === "interpolate" || expr[expr.length - 1][0] === "step")
    ) {
      violations.length = 0;
      expr[expr.length - 1].forEach((child, i) => walk(child, i === 2));
    }
  } else {
    walk(expr, false);
  }
  return violations;
}

/** Avalia a expressão de icon-size para um raio/zoom (forma atual). */
function evalIconSize(expr, r, zoom) {
  assert.equal(expr[0], "interpolate");
  const [, , , z0, out0, z1, out1] = expr;
  const v = (out) => out[2] * r; // ["*", ["get","r"], k]
  if (zoom <= z0) return v(out0);
  if (zoom >= z1) return v(out1);
  const t = (Math.pow(2, zoom) - Math.pow(2, z0)) / (Math.pow(2, z1) - Math.pow(2, z0));
  return v(out0) + (v(out1) - v(out0)) * t;
}

test("validador da spec pega a forma antiga do PR 48 (a que apagou a luz)", () => {
  const antiga = ["*", ["get", "r"], ["interpolate", ["exponential", 2], ["zoom"], 13, 0.001, 22, 0.5]];
  assert.equal(zoomRuleViolations(antiga).length, 1, "zoom aninhado = camada rejeitada pelo MapLibre");
  assert.equal(zoomRuleViolations(glowIconSizeExpression(-23.6575)).length, 0);
});

test("camada pole-glow REAL do initMap: expressões válidas, imagem registrada, tamanho > 0", () => {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  state.lightPreset = "night";
  const runtime = createRuntime(region);
  const doc = new FakeDocument();
  const mapApp = createMapApp({
    state, geo, region, runtime,
    env: { playersMode: false },
    hooks: {
      document: doc,
      getEl: (id) => doc.getElementById(id),
      mapLib: FakeMapLibre,
      createMarker: (el, opts) => new FakeMarker(el, opts),
    },
    deps: {},
  });
  const map = mapApp.initMap();
  map.styleLayers = [];
  map.fire("load");
  const def = map.layerDefs["pole-glow"];
  assert.ok(def, "camada pole-glow criada no load");
  // TODAS as expressões layout/paint da camada respeitam a regra do zoom.
  for (const [prop, value] of [
    ...Object.entries(def.layout || {}),
    ...Object.entries(def.paint || {}),
  ]) {
    assert.deepEqual(zoomRuleViolations(value), [], `${prop} violaria a spec e a camada sumiria`);
  }
  assert.equal(def.layout["icon-allow-overlap"], true, "sem colisão de símbolos apagando a poça");
  assert.equal(def.layout["icon-ignore-placement"], true);
  assert.ok(map.hasImage(GLOW_IMAGE_POLE), "textura registrada antes da camada");
  // Tamanho visível de verdade no zoom típico de jogo (print do Pablo ~z17–19):
  // poste de 9 m -> raio 29,7 m; diâmetro da poça em px bem acima de zero.
  for (const zoom of [15, 17, 19]) {
    const diameterPx = evalIconSize(def.layout["icon-size"], 29.7, zoom) * GLOW_TEXTURE_SIZE;
    assert.ok(diameterPx > 20, `poça visível no z${zoom}: ${diameterPx.toFixed(1)}px de diâmetro`);
  }
  // Opacidade à noite > 0 (centro da poça ≈ 0,8).
  assert.deepEqual(def.paint["icon-opacity"], glowOpacityExpression("night"));
  assert.ok(def.paint["icon-opacity"][2] > 1, "multiplicador noturno forte");
});

// ---------------------------------------------------------------------------
// Adendo PR 49: profundidade dos tokens (painter's algorithm)
// ---------------------------------------------------------------------------

import { tokenDepthKey } from "../src/entities/tokens.js";
import { makeCtx, token } from "./fakes.mjs";

test("profundidade: quem está perto da câmera fica na frente; girar 180° inverte", () => {
  const ctx = makeCtx();
  ctx.runtime.mapLoaded = true;
  // A ao norte, B ao sul (mesma longitude). A inserido primeiro,
  // B por último — antes o B ficava na frente para sempre.
  const a = token("a", { name: "A", col: 100, row: 160 });
  const b = token("b", { name: "B", col: 100, row: 40 });
  ctx.state.tokens = [a, b];
  ctx.map.bearing = 0; // câmera olhando para o norte (câmera ao sul): B perto
  ctx.tokens.syncTokenMarkers();
  const elA = ctx.runtime.tokenMarkers.get("a").el;
  const elB = ctx.runtime.tokenMarkers.get("b").el;
  assert.ok(Number(elB.style.zIndex) > Number(elA.style.zIndex), "B (perto) na frente de A (longe)");

  ctx.map.bearing = 180; // câmera do outro lado: A perto
  ctx.tokens.updateTokenDepthOrder();
  assert.ok(Number(elA.style.zIndex) > Number(elB.style.zIndex), "girando 180°, A passa para a frente");

  // Movimento pequeno não inverte nem reescreve (sem flicker).
  const zA = elA.style.zIndex;
  ctx.map.bearing = 172;
  ctx.tokens.updateTokenDepthOrder();
  assert.equal(elA.style.zIndex, zA, "ordem estável em movimento pequeno");
  assert.ok(Number(elA.style.zIndex) > Number(elB.style.zIndex));
});

test("tokenDepthKey: chave maior = mais longe no eixo da câmera", () => {
  const north = [-46.62, -23.64];
  const south = [-46.62, -23.66];
  assert.ok(tokenDepthKey(north, 0) > tokenDepthKey(south, 0));
  assert.ok(tokenDepthKey(north, 180) < tokenDepthKey(south, 180));
});
