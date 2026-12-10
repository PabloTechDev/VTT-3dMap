/**
 * Xandre — tests/pr31-rebuilds.test.mjs
 * PR 31 (Frente 1 — reconstrução de 12 estruturas)
 *
 * Fail-before: na árvore PR 1–30 as 12 estruturas caem no
 * cilindro genérico do `localRing` em `objectParts` (1 peça,
 * elipse) — todo teste de contagem/peças-chave falha lá. O
 * `tent` é o caso mais visível: geometria genérica que lê como
 * cilindro. Rode o fail-before copiando este arquivo para a
 * árvore-base (`~/workspace/xandre-pr31-build/`) e rodando
 * `node --test tests/pr31-rebuilds.test.mjs` lá.
 *
 * Padrão: tests/models.test.mjs (PR 20) e
 * tests/pr30-structures.test.mjs (PR 30). Os desenhos usam os
 * tamanhos de colocação de `src/ui/build.js` (via
 * `sanitizeObject`, o caminho real) e a altura/cor do registro.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeObject, objectParts } from "../src/entities/objects.js";
import { padaria } from "../src/entities/structures/padaria.js";
import { vasoDePlanta } from "../src/entities/structures/vaso-de-planta.js";
import { caixaDeCorreio } from "../src/entities/structures/caixa-de-correio.js";
import { orelhao } from "../src/entities/structures/orelhao.js";
import { cacambaDeEntulho } from "../src/entities/structures/cacamba-de-entulho.js";
import { hidrante } from "../src/entities/structures/hidrante.js";
import { bancoPublico } from "../src/entities/structures/banco-publico.js";
import { lixeira } from "../src/entities/structures/lixeira.js";
import { semaforo } from "../src/entities/structures/semaforo.js";
import { torreDeVigia } from "../src/entities/structures/torre-de-vigia.js";
import { galpaoIndustrial } from "../src/entities/structures/galpao-industrial.js";
import { tent } from "../src/entities/structures/tent.js";

const D = (over = {}) => ({ cx: -46.62, cy: -23.6575, rot: 0, fx: 1, fy: 1, ...over });
// Tamanhos de colocação (src/ui/build.js); o sanitize aplica o
// piso MIN_HALF = 0,75 m nos menores, como no app real.
const PLACE = {
  padaria: { hx: 2.5, hy: 2.5 },
  "vaso-de-planta": { hx: 0.5, hy: 0.5 },
  "caixa-de-correio": { hx: 0.5, hy: 0.4 },
  orelhao: { hx: 0.8, hy: 0.8 },
  "cacamba-de-entulho": { hx: 1.8, hy: 1.2 },
  hidrante: { hx: 0.5, hy: 0.5 },
  "banco-publico": { hx: 1.2, hy: 0.5 },
  lixeira: { hx: 0.6, hy: 0.6 },
  semaforo: { hx: 0.5, hy: 0.5 },
  "torre-de-vigia": { hx: 1.5, hy: 1.5 },
  "galpao-industrial": { hx: 6, hy: 4 },
  tent: { hx: 4, hy: 4 },
};
const DEFS = [
  padaria, vasoDePlanta, caixaDeCorreio, orelhao, cacambaDeEntulho,
  hidrante, bancoPublico, lixeira, semaforo, torreDeVigia,
  galpaoIndustrial, tent,
];
const byId = Object.fromEntries(DEFS.map((d) => [d.id, d]));

/** Desenho sanitizado (caminho real) + peças do modelo. */
const partsOf = (id) => {
  const def = byId[id];
  const d = sanitizeObject({ type: id, height: def.height, color: def.color, ...PLACE[id], ...D() }, 0);
  assert.ok(d, `${id}: sanitize não pode descartar o desenho`);
  assert.equal(d.type, id);
  return objectParts(d);
};
const withColor = (parts, color) => parts.filter((p) => p.color === color);
const extent = (pts) => Math.max(...pts.flatMap(([u, v]) => [Math.abs(u), Math.abs(v)]));
const approx = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test("pr31: nenhuma das 12 é mais o cilindro genérico de 1 peça", () => {
  for (const def of DEFS) {
    const parts = partsOf(def.id);
    assert.ok(parts.length > 1, `${def.id}: ${parts.length} peça(s), esperado > 1`);
    // O genérico era 1 elipse de 20 pontos do chão ao topo.
    assert.ok(
      !(parts.length === 1 && parts[0].pts.length === 20),
      `${def.id}: ainda é o cilindro genérico`,
    );
  }
});

test("pr31: padaria — 9 peças: letreiro, toldo, porta, 2 vitrines, chaminé do forno", () => {
  const parts = partsOf("padaria");
  assert.equal(parts.length, 9);
  assert.equal(withColor(parts, "#f5f0e6").length, 1, "letreiro claro na fachada");
  assert.equal(withColor(parts, "#cfe9ff").length, 3, "2 vitrines + janela lateral");
  assert.equal(withColor(parts, "#3b2414").length, 1, "porta");
  assert.ok(Math.max(...parts.map((p) => p.height)) > 4, "chaminé do forno passa do topo (H + 0,5)");
  assert.ok(parts[0].base === 0 && parts[0].height === 3.2, "paredes 0 → 3,2 m");
});

test("pr31: vaso-de-planta — 9 peças: vaso, borda, terra, caule e 5 folhas", () => {
  const parts = partsOf("vaso-de-planta");
  assert.equal(parts.length, 9);
  assert.equal(parts[0].pts.length, 12, "vaso é cilíndrico (elipse)");
  assert.ok(extent(parts[1].pts) > extent(parts[0].pts), "borda mais larga que o vaso");
  assert.equal(parts[2].color, "#3b2a1a", "disco de terra");
  const leaves = parts.filter((p) => p.color === "#3f7a34" || p.color === "#5a9a44");
  assert.equal(leaves.length, 5, "5 folhas verdes");
  assert.ok(new Set(leaves.map((p) => p.base)).size > 1, "folhas em alturas diferentes");
});

test("pr31: caixa-de-correio — 6 peças: poste, corpo, tampa arredondada e abertura", () => {
  const parts = partsOf("caixa-de-correio");
  assert.equal(parts.length, 6);
  assert.equal(withColor(parts, "#1f2937").length, 1, "abertura escura na frente");
  assert.equal(parts[4].pts.length, 12, "tampa arredondada (elipse sobre o corpo)");
  assert.ok(parts[1].height < parts[2].base + 0.01, "poste sustenta o corpo");
});

test("pr31: orelhão — 9 peças: painel, 2 orelhas, capota, aparelho e monofone", () => {
  const parts = partsOf("orelhao");
  assert.equal(parts.length, 9);
  assert.equal(withColor(parts, "#1f2937").length, 1, "aparelho");
  assert.equal(withColor(parts, "#2b2b35").length, 2, "poste + monofone");
  assert.equal(Math.max(...parts.map((p) => p.height)), 2.4, "capota fecha no topo (H)");
  // As orelhas são retângulos girados em planta (rotBox), não
  // caixas alinhadas: os 4 cantos não formam um retângulo axial.
  for (const wing of [parts[3], parts[4]]) {
    const xs = wing.pts.map(([u]) => u), ys = wing.pts.map(([, v]) => v);
    assert.ok(new Set(xs.map((x) => x.toFixed(3))).size > 2, "orelha angulada em planta");
    assert.ok(new Set(ys.map((y) => y.toFixed(3))).size > 2, "orelha angulada em planta");
  }
});

test("pr31: caçamba-de-entulho — 10 peças: fundo afunilado, cavidade, borda e entulho", () => {
  const parts = partsOf("cacamba-de-entulho");
  assert.equal(parts.length, 10);
  assert.ok(extent(parts[0].pts) < extent(parts[1].pts), "fundo menor que a boca (paredes inclinadas em degrau)");
  assert.ok(extent(parts[2].pts) < extent(parts[1].pts), "cavidade menor que o corpo (lê como oca)");
  assert.ok(extent(parts[3].pts) > extent(parts[1].pts), "borda reforçada mais larga que o corpo");
  assert.equal(withColor(parts, "#2b2b35").length, 3, "cavidade + 2 trilhos da base");
  assert.equal(parts.filter((p) => p.base >= 1.275 && p.height > 1.5).length, 1, "monte de entulho acima da borda");
});

test("pr31: hidrante — 7 peças: corpo cilíndrico, tampa, porca e 3 saídas", () => {
  const parts = partsOf("hidrante");
  assert.equal(parts.length, 7);
  assert.equal(parts[1].pts.length, 12, "corpo cilíndrico");
  const outlets = parts.filter((p) => p.base >= 0.3 && p.height <= 0.55 && p.pts.length === 8);
  assert.equal(outlets.length, 3, "2 saídas laterais + 1 frontal");
  assert.equal(parts[3].color, "#2b2b35", "porca do topo");
});

test("pr31: banco-público — 8 peças: 2 ripas de assento, 2 de encosto, suportes e braços", () => {
  const parts = partsOf("banco-publico");
  assert.equal(parts.length, 8);
  assert.equal(withColor(parts, "#6b4a2f").length, 2, "2 ripas de assento na cor do registro");
  assert.equal(parts.filter((p) => p.base === 0 && p.color === "#2b2b35").length, 2, "2 suportes metálicos");
  assert.equal(parts.filter((p) => p.base === 0.5).length, 2, "2 braços");
});

test("pr31: lixeira — 7 peças: poste, corpo cilíndrico, tampa com alça e abertura", () => {
  const parts = partsOf("lixeira");
  assert.equal(parts.length, 7);
  assert.equal(parts[2].pts.length, 12, "corpo cilíndrico");
  assert.equal(withColor(parts, "#1f2937").length, 1, "abertura escura na frente");
  assert.ok(parts[4].base > parts[2].height, "tampa acima do corpo");
  assert.equal(parts[5].color, "#2b2b35", "alça da tampa");
});

test("pr31: semáforo — 7 peças: poste, braço, cabeça e 3 luzes empilhadas", () => {
  const parts = partsOf("semaforo");
  assert.equal(parts.length, 7);
  const lights = ["#ff3b3b", "#ffb020", "#2ecc40"].map((c) => withColor(parts, c)[0]);
  assert.ok(lights.every(Boolean), "3 luzes (vermelha, amarela, verde)");
  assert.ok(lights[0].base > lights[1].base && lights[1].base > lights[2].base, "vermelha em cima, verde embaixo");
  assert.ok(extent(parts[2].pts) > 1, "braço se estende para +x além do poste");
  assert.ok(parts[3].height > 4, "cabeça chega perto do topo (H = 4,5)");
});

test("pr31: torre-de-vigia — 12 peças: 4 pernas, travessas, plataforma, cabine e escada", () => {
  const parts = partsOf("torre-de-vigia");
  assert.equal(parts.length, 12);
  assert.equal(parts.slice(0, 4).filter((p) => p.base === 0 && approx(p.height, 7)).length, 4, "4 pernas 0 → 7 m");
  assert.ok(extent(parts[6].pts) > extent(parts[7].pts), "plataforma mais larga que a cabine");
  assert.equal(withColor(parts, "#cfe9ff").length, 2, "faixa de janelas nos dois lados da cabine");
  assert.equal(parts[11].color, "#2b2b35", "escada externa");
});

test("pr31: galpão-industrial — 12 peças: paredes, telhado em degraus, 2 portões e pilastras", () => {
  const parts = partsOf("galpao-industrial");
  assert.equal(parts.length, 12);
  assert.ok(
    Math.max(...parts[2].pts.map(([, v]) => Math.abs(v))) <
      Math.max(...parts[1].pts.map(([, v]) => Math.abs(v))),
    "telhado afunila no degrau 2 (2 águas, cumeeira ao longo de x)",
  );
  assert.equal(withColor(parts, "#3a3f47").length, 2, "2 portões grandes na frente");
  assert.equal(withColor(parts, "#cfe9ff").length, 1, "faixa de janelas na lateral");
  assert.equal(parts.slice(-4).filter((p) => p.base === 0 && approx(p.height, 6.3)).length, 4, "4 pilastras nos cantos");
  assert.ok(parts[7].height > 9, "respiro passa do topo (H + 0,5)");
});

test("pr31: tent — 11 peças: pirâmide quadrada de lona, NÃO cilindro", () => {
  const parts = partsOf("tent");
  assert.equal(parts.length, 11);
  assert.equal(parts[0].pts.length, 4, "lona do chão é quadrada, não elipse");
  assert.equal(parts.filter((p) => approx(p.base, 0.06) && approx(p.height, 1.43)).length, 4, "4 pernas nos cantos");
  const roof = [parts[5], parts[7], parts[8]];
  assert.ok(
    extent(roof[0].pts) > extent(roof[1].pts) && extent(roof[1].pts) > extent(roof[2].pts),
    "pirâmide: degraus encolhem para o topo",
  );
  assert.equal(withColor(parts, "#f5f0e6").length, 1, "faixa clara na base da lona");
  assert.equal(withColor(parts, "#3b2414").length, 1, "entrada escura na frente");
});

test("pr31: modelos determinísticos e invariantes de peça", () => {
  for (const def of DEFS) {
    const d = sanitizeObject({ type: def.id, height: def.height, color: def.color, ...PLACE[def.id], ...D() }, 0);
    const a = objectParts(d), b = objectParts(d);
    assert.deepEqual(a, b, `${def.id}: objectParts não é determinístico`);
    for (const p of a) {
      assert.ok(p.base >= 0, `${def.id}: base negativa (${p.base})`);
      assert.ok(p.height > p.base, `${def.id}: altura <= base`);
      assert.ok(p.pts.length >= 3, `${def.id}: peça com menos de 3 pontos`);
      // Nenhum modelo passa de H + 0,6 (chaminé/respiro/monte).
      assert.ok(p.height <= def.height + 0.6, `${def.id}: peça acima de H + 0,6 (${p.height} > ${def.height})`);
      assert.match(p.color, /^#[0-9a-f]{6}$/, `${def.id}: cor inválida ${p.color}`);
    }
  }
});
