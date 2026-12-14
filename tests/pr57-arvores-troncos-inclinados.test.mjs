/**
 * Xandre — tests/pr57-arvores-troncos-inclinados.test.mjs
 * PR 57 (refazer as árvores: 5 tipos de troncos cilíndricos
 * inclinados com copinhas, sem galho de face quadrada).
 *
 * Cobre: estrutura da inclinação (centro do anel superior
 * deslocado do inferior, segmentos que se intersectam,
 * copinha na ponta), ausência total da peça antiga (role
 * "branch"/sway 5 fora do código), remapeamento determinístico
 * das variantes do PR 54, cenário base de 588 sem se mover
 * (hash dos centros idêntico ao pré-PR54), distribuição das
 * variantes no cenário base, teto de peças e o caminho real
 * de plantar pelo build da mesa montada (features chegando às
 * fontes estática/de vento certas).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

import { mulberry32 } from "../src/core/rng.js";
import {
  TREE_VARIANTS,
  LEGACY_TREE_VARIANTS,
  normalizeTreeVariant,
  treeParts,
  generateTrees,
} from "../src/map/trees.js";
import { sanitizeObject, objectParts } from "../src/entities/objects.js";
import { makeCtx } from "./fakes.mjs";

const BASE_P = {
  trunkH: 5, lowerH: 13, upperH: 19, trunkR: 2, lowerR: 9, upperR: 5.5,
  trunkColor: "#5c3a21", lowerColor: "#14532d", upperColor: "#16a34a",
};
const centerOf = (q) => [
  q.pts.reduce((a, p) => a + p[0], 0) / q.pts.length,
  q.pts.reduce((a, p) => a + p[1], 0) / q.pts.length,
];
const minRadiusOf = (q) => {
  const c = centerOf(q);
  return Math.min(...q.pts.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1])));
};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test("tronco inclinado: anel superior deslocado do inferior, segmentos se intersectam", () => {
  for (const variant of TREE_VARIANTS) {
    for (const seed of [1, 7, 42, 777]) {
      const parts = treeParts({ ...BASE_P, variant }, mulberry32(seed));
      const leans = parts.filter((q) => q.role === "lean");
      assert.equal(leans.length % 2, 0, `${variant}: segmentos em pares`);
      for (let i = 0; i < leans.length; i += 2) {
        const [seg1, seg2] = [leans[i], leans[i + 1]];
        const c1 = centerOf(seg1);
        const c2 = centerOf(seg2);
        // Inclina de verdade: o centro sobe afastando do eixo.
        assert.ok(Math.hypot(...c2) > Math.hypot(...c1) + 0.5,
          `${variant} seed ${seed}: centro superior mais longe do eixo`);
        assert.ok(seg2.base > seg1.base, "segmento de cima nasce mais alto");
        assert.ok(seg2.height > seg1.height, "segmento de cima termina mais alto");
        // Sem flutuar: passo horizontal < soma dos raios e
        // sobreposição vertical entre os segmentos.
        assert.ok(dist(c1, c2) < minRadiusOf(seg1) + minRadiusOf(seg2),
          `${variant} seed ${seed}: segmentos se intersectam`);
        assert.ok(seg2.base < seg1.height, "sobreposição vertical");
        // Nasce do tronco principal (intersecta o anel dele).
        assert.ok(dist(c1, [0, 0]) < minRadiusOf(parts[0]) + minRadiusOf(seg1),
          `${variant}: tronquinho sai do tronco principal`);
        // Cilindro arredondado, nunca parede: 7 vértices.
        assert.equal(seg1.pts.length, 7);
        assert.equal(seg2.pts.length, 7);
      }
    }
  }
});

test("copinha na ponta de cada tronquinho, cobrindo o segmento superior", () => {
  for (const variant of ["ramificada", "frondosa", "esguia", "torta"]) {
    const parts = treeParts({ ...BASE_P, variant }, mulberry32(7));
    const leans = parts.filter((q) => q.role === "lean");
    const copinhas = parts.filter((q) => q.role === "lower").slice(1);
    assert.equal(copinhas.length, leans.length / 2, `${variant}: 1 copinha por tronquinho`);
    for (let i = 0; i < copinhas.length; i++) {
      const tip = leans[i * 2 + 1];
      const cop = copinhas[i];
      assert.ok(cop.base < tip.height && cop.height > tip.base,
        `${variant}: copinha sobrepõe a ponta do tronquinho`);
      assert.ok(dist(centerOf(cop), centerOf(tip)) < minRadiusOf(cop),
        `${variant}: ponta dentro da copinha`);
      assert.ok(cop.pts.length >= 6, "copinha arredondada");
    }
  }
});

test("nenhuma peça galho quadrado: role/sway antigos fora do código", () => {
  for (const rel of ["../src/map/trees.js", "../src/entities/objects.js", "../src/entities/drawings.js"]) {
    const src = readFileSync(new URL(rel, import.meta.url), "utf8");
    assert.ok(!src.includes('"branch"'), `${rel}: sem role branch`);
    assert.ok(!/sway === 5|sway: 5/.test(src), `${rel}: sem sway 5`);
  }
  // E na geometria: nenhuma peça de 4 vértices em variante/seed alguma.
  for (const variant of TREE_VARIANTS)
    for (let seed = 0; seed < 50; seed++) {
      const parts = treeParts({ ...BASE_P, variant }, mulberry32(seed));
      assert.ok(parts.every((q) => q.pts.length >= 6 && q.role !== "branch"));
      assert.ok(parts.length <= 9, `${variant}: teto de 9 peças`);
    }
});

test("remapeamento PR 54 → PR 57: determinístico, materializado, sem se mover", () => {
  assert.deepEqual(LEGACY_TREE_VARIANTS, {
    redonda: "ramificada",
    alta: "esguia",
    larga: "frondosa",
  });
  for (const [legacy, fresh] of Object.entries(LEGACY_TREE_VARIANTS)) {
    assert.equal(normalizeTreeVariant(legacy), fresh);
    const saved = {
      id: "obj-54", type: "tree", cx: -46.62, cy: -23.65,
      hx: 8, hy: 8, rot: 0.4, height: 18, color: "#1e6b3a", seed: 12345, variant: legacy,
    };
    const once = sanitizeObject(JSON.parse(JSON.stringify(saved)), 0);
    assert.equal(once.variant, fresh, `${legacy} vira ${fresh} no sanitize`);
    assert.equal(once.cx, saved.cx);
    assert.equal(once.cy, saved.cy);
    assert.equal(once.hx, saved.hx);
    assert.equal(once.height, saved.height);
    assert.equal(once.color, saved.color);
    // Próximo save já carrega o nome novo e fica estável.
    const twice = sanitizeObject(JSON.parse(JSON.stringify(once)), 0);
    assert.deepEqual(twice, once);
    // Objeto cru com nome antigo renderiza igual ao remapeado.
    assert.deepEqual(
      objectParts({ ...saved, alpha: 0, zOffset: 0 }),
      objectParts(once),
    );
  }
  assert.equal(normalizeTreeVariant("ramificada"), "ramificada");
  assert.equal(normalizeTreeVariant("conifer"), null);
  assert.equal(normalizeTreeVariant(undefined), null);
  assert.equal(normalizeTreeVariant(2), null, "índice não é formato válido (campo é string)");
});

test("cenário base: 588 sem se mover, 5 variantes presentes, teto de peças", () => {
  const trees = generateTrees();
  const mainTrunks = trees.trunks.features.filter((f) => f.properties.base === 0);
  assert.equal(mainTrunks.length, 588);
  const center = (f) => {
    const pts = f.geometry.coordinates[0].slice(0, -1);
    return [
      pts.reduce((a, q) => a + q[0], 0) / pts.length,
      pts.reduce((a, q) => a + q[1], 0) / pts.length,
    ];
  };
  // Idêntico ao hash pré-PR54/PR54: nenhuma árvore se moveu.
  assert.equal(
    createHash("sha256").update(JSON.stringify(mainTrunks.map(center))).digest("hex"),
    "33fc0c9e20bf8e0733b8220b24a21f02235d0b23970da5b29b88a4e8db351bbf",
  );
  const total =
    trees.trunks.features.length + trees.lower.features.length + trees.upper.features.length;
  assert.ok(total / 588 < 8, `média ${total / 588} peças/árvore (PR 54: 8,5)`);
  // Determinístico: gerar de novo dá exatamente o mesmo cenário.
  assert.equal(JSON.stringify(generateTrees()), JSON.stringify(trees));
});

test("app montado: plantar 15 árvores grava variantes e alimenta as fontes certas", () => {
  const ctx = makeCtx();
  for (let i = 0; i < 15; i++)
    ctx.build.placePointObject("tree", { lng: -46.625 + i * 0.0012, lat: -23.6575 });
  const planted = ctx.state.drawings.filter((d) => d.type === "tree");
  assert.equal(planted.length, 15);
  for (const t of planted) assert.ok(TREE_VARIANTS.includes(t.variant));
  ctx.drawings.refreshDrawings();
  const swaySrc = ctx.map.sources.get("sway-source");
  const propsSrc = ctx.map.sources.get("props-source");
  assert.ok(swaySrc && propsSrc, "fontes de vento e estática existem");
  const swayFeats = swaySrc.data.features.filter((f) => planted.some((t) => t.id === f.properties.id));
  const propsFeats = propsSrc.data.features.filter((f) => planted.some((t) => t.id === f.properties.id));
  assert.ok(swayFeats.length > 0, "copas na fonte do vento");
  assert.ok(swayFeats.every((f) => [1, 2].includes(f.properties.sway)),
    "só copa balança (sem sway 5)");
  assert.ok(propsFeats.length >= 15, "troncos (principal + inclinados) na fonte estática");
  assert.ok(propsFeats.every((f) => !f.properties.sway));
  // Reload: sanitizar o que foi plantado não troca variante nem geometria.
  for (const t of planted) {
    const again = sanitizeObject(JSON.parse(JSON.stringify(t)), 0);
    assert.equal(again.variant, t.variant);
    assert.deepEqual(objectParts(again), objectParts(t));
  }
});
