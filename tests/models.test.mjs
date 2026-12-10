/**
 * Xandre — tests/models.test.mjs
 * PR 20 (Modelos 3D refeitos + estruturas novas)
 *
 * Testes Node sem dependências (`node --test`). Cobre:
 * (a) a chama da fogueira refeita (`fireFeatures`): menor, mais
 *     baixa, afunilada em degraus — sem virar cilindro — e com a
 *     escala travada (não cresce com o tamanho do desenho);
 * (b) a palmeira (`palmParts`): folhas nascendo da copa e pontas
 *     caídas penduradas sob a folha, sem folga no ar;
 * (c) os matos (`grassParts`): tufos de lâminas com variação de
 *     altura/cor/comprimento por seed, sem estrela chapada;
 *     baixo < médio < alto preservado;
 * (d) as 5 estruturas novas do PR 20 (loja, sobrado, quiosque,
 *     ponto de ônibus, caixa-d'água): definição válida, registro,
 *     geometria própria, altura/tamanho de colocação e botões no
 *     `mapa3d.html` (padrão da tenda, PR 14).
 *
 * Rode junto com os demais testes numa árvore PR 1–19 + delta
 * PR 20 (que é o que a branch do PR 20 será sobre a `main`).
 */

"use strict";

import test from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
import { makeCtx, mapEvent } from "./fakes.mjs";
import {
  sanitizeObject,
  objectParts,
  fireFeatures,
  campfireParts,
  palmParts,
  grassParts,
} from "../src/entities/objects.js";
import {
  OBJ_TYPES,
  OBJ_LABEL,
  OBJ_COLOR,
  OBJ_DEF_H,
  BUILD_STATUS,
  SHAPE_MODES,
  POINT_MODES,
  PROP_TYPES,
  isVehicle,
} from "../src/entities/specs.js";
import {
  list,
  get,
} from "../src/entities/structures/index.js";
import { createRegistry } from "../src/entities/structures/registry.js";
import { loja } from "../src/entities/structures/loja.js";
import { sobrado } from "../src/entities/structures/sobrado.js";
import { quiosque } from "../src/entities/structures/quiosque.js";
import { pontoDeOnibus } from "../src/entities/structures/ponto-de-onibus.js";
import { caixaDagua } from "../src/entities/structures/caixa-dagua.js";
import { makeShape } from "../src/ui/build.js";

const D = (over = {}) => ({ cx: -46.62, cy: -23.65, ...over });
const fireObj = (over = {}) => sanitizeObject({ type: "campfire", hx: 1.3, hy: 1.3, height: 0.5, seed: 3, ...D(), ...over }, 0);

/** Área de um anel (polígono fechado) em lng/lat — só para comparar tamanhos relativos. */
const ringArea = (ring) => {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++)
    s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return Math.abs(s) / 2;
};

// ---------------------------------------------------------------------------
// fogueira: chama refeita
// ---------------------------------------------------------------------------

test("fogueira: chama tem 3 camadas × 3 degraus (9 features), não 3 cilindros", () => {
  const feats = fireFeatures(fireObj(), 1.5);
  assert.equal(feats.length, 9);
  assert.deepEqual(fireFeatures(fireObj(), 1.5), fireFeatures(fireObj(), 1.5)); // determinística no mesmo t
  // as 3 cores continuam as mesmas, na mesma ordem de camada
  assert.deepEqual([...new Set(feats.map((f) => f.properties.color))], ["#ff6a1a", "#ffa81f", "#fff0a0"]);
});

test("fogueira: chama baixa e com a escala travada (não cresce com o desenho)", () => {
  const small = fireFeatures(fireObj(), 1.5);
  const big = fireFeatures(fireObj({ hx: 4, hy: 4 }), 1.5); // antes: ~5,3 m de altura
  const maxH = (feats) => Math.max(...feats.map((f) => f.properties.height));
  assert.ok(maxH(small) <= 1.7, `chama padrão: ${maxH(small)} m`);
  assert.ok(maxH(big) <= 1.7, `chama grande: ${maxH(big)} m`);
  assert.ok(maxH(small) >= 0.9, `chama padrão não some: ${maxH(small)} m`);
  // nasce entre as toras, não no chão nem acima delas
  for (const f of small) assert.equal(f.properties.base >= 0.25, true);
});

test("fogueira: nenhum degrau é um cilindro alto; a chama afunila para a ponta", () => {
  const feats = fireFeatures(fireObj(), 1.5);
  for (const f of feats)
    assert.ok(f.properties.height - f.properties.base <= 0.6, `degrau alto: ${f.properties.height - f.properties.base} m`);
  // dentro de cada camada (cor), a área diminui conforme a base sobe
  for (const color of ["#ff6a1a", "#ffa81f", "#fff0a0"]) {
    const layer = feats
      .filter((f) => f.properties.color === color)
      .sort((a, b) => a.properties.base - b.properties.base);
    assert.equal(layer.length, 3);
    const areas = layer.map((f) => ringArea(f.geometry.coordinates[0]));
    assert.ok(areas[0] > areas[1] && areas[1] > areas[2], `${color}: ${areas}`);
  }
});

test("fogueira: chama tremeluz com o tempo, mas dentro do limite", () => {
  const a = fireFeatures(fireObj(), 1.5);
  const b = fireFeatures(fireObj(), 2.5);
  assert.notDeepEqual(a, b); // mexe com o tempo
  for (const feats of [a, b])
    assert.ok(Math.max(...feats.map((f) => f.properties.height)) <= 1.7);
});

test("fogueira: pedras e toras não mudaram (só a chama)", () => {
  assert.equal(campfireParts(fireObj()).length, 1 + 8 + 4);
  assert.deepEqual(campfireParts(fireObj()), campfireParts(fireObj()));
});

// ---------------------------------------------------------------------------
// palmeira: folhas reconectadas
// ---------------------------------------------------------------------------

test("palmeira: 22 peças, determinística, e nenhuma ponta caída flutuando", () => {
  const palm = sanitizeObject({ type: "palm", hx: 3, hy: 3, height: 9, seed: 5, ...D() }, 0);
  const parts = palmParts(palm);
  assert.equal(parts.length, 21); // 3 tronco + 1 cocos + 8×(folha + ponta) + 1 topo
  assert.deepEqual(parts, palmParts(palm));
  // tronco (0–2), cocos (3), depois folha/ponta por k
  for (let k = 0; k < 8; k++) {
    const leaf = parts[4 + 2 * k];
    const tip = parts[5 + 2 * k];
    // a ponta pendura SOB a folha: o topo dela passa da base da folha
    assert.ok(tip.height >= leaf.base, `folha ${k}: ponta termina em ${tip.height}, folha começa em ${leaf.base}`);
    assert.ok(tip.base < leaf.base, `folha ${k}: ponta tem que ficar abaixo da folha`);
    assert.ok(tip.base >= leaf.base - 0.5, `folha ${k}: ponta descolou (${tip.base} vs ${leaf.base})`);
  }
});

test("palmeira: cada folha nasce da copa, com comprimento coerente", () => {
  const R = 3;
  const palm = sanitizeObject({ type: "palm", hx: R, hy: R, height: 9, seed: 5, ...D() }, 0);
  const parts = palmParts(palm);
  const cocos = parts[3].pts;
  const crown = [cocos.reduce((s, p) => s + p[0], 0) / cocos.length, cocos.reduce((s, p) => s + p[1], 0) / cocos.length];
  const dist = ([x, y]) => Math.hypot(x - crown[0], y - crown[1]);
  for (let k = 0; k < 8; k++) {
    const leaf = parts[4 + 2 * k];
    const tip = parts[5 + 2 * k];
    // a base da folha é o centro da copa (meio entre os 2 vértices da base)
    const baseMid = [(leaf.pts[0][0] + leaf.pts[6][0]) / 2, (leaf.pts[0][1] + leaf.pts[6][1]) / 2];
    assert.ok(dist(baseMid) < 0.01, `folha ${k}: base a ${dist(baseMid)} m da copa`);
    // comprimento da folha: ponta a 0,92–1,12 × R da copa
    const Lf = dist(leaf.pts[3]);
    assert.ok(Lf >= 0.9 * R && Lf <= 1.15 * R, `folha ${k}: Lf ${Lf} m para R ${R} m`);
    // a ponta caída fica na ponta da folha, não em outro lugar
    const tipD = tip.pts.map(dist);
    assert.ok(Math.min(...tipD) >= 0.5 * Lf, `folha ${k}: ponta perto demais da copa`);
    assert.ok(Math.max(...tipD) <= 1.1 * Lf, `folha ${k}: ponta além da folha`);
  }
});

// ---------------------------------------------------------------------------
// matos: tufos de lâminas
// ---------------------------------------------------------------------------

test("matos: contagens novas (só pontinhas verticais, PR 28) e determinismo", () => {
  const mk = (type, height) => sanitizeObject({ type, hx: 3, hy: 3, height, seed: 5, ...D() }, 0);
  assert.equal(grassParts(mk("grassL", 0.5)).length, 9);
  assert.equal(grassParts(mk("grassM", 1.2)).length, 12);
  assert.equal(grassParts(mk("grassH", 2.6)).length, 15);
  const g = grassParts(mk("grassH", 2.6));
  assert.deepEqual(g, grassParts(mk("grassH", 2.6)));
});

test("matos: só triângulos finos e verticais, sem mancha de solo (PR 28)", () => {
  const g = grassParts(sanitizeObject({ type: "grassH", hx: 3, hy: 3, height: 2.6, seed: 5, ...D() }, 0));
  for (const blade of g) assert.equal(blade.pts.length, 3, "pontinha tem que ser um triângulo");
  // vertical: a ponta fica perto da base (desvio horizontal pequeno)
  for (const blade of g) {
    const mid = [(blade.pts[1][0] + blade.pts[2][0]) / 2, (blade.pts[1][1] + blade.pts[2][1]) / 2];
    const drift = Math.hypot(blade.pts[0][0] - mid[0], blade.pts[0][1] - mid[1]);
    assert.ok(drift < 0.3, `pontinha inclinada demais: ${drift}`);
  }
});

test("matos: baixo < médio < alto, com variação de altura/cor/comprimento por seed", () => {
  const mk = (type, height) => grassParts(sanitizeObject({ type, hx: 3, hy: 3, height, seed: 5, ...D() }, 0));
  const L = mk("grassL", 0.5), M = mk("grassM", 1.2), H = mk("grassH", 2.6);
  const maxH = (parts) => Math.max(...parts.map((p) => p.height));
  assert.ok(maxH(L) < maxH(M) && maxH(M) < maxH(H), `alturas: ${maxH(L)} / ${maxH(M)} / ${maxH(H)}`);
  assert.ok(maxH(L) <= 0.6 && maxH(H) >= 2.0, `alturas fora da escala: ${maxH(L)} / ${maxH(H)}`);
  // variação dentro do mato alto: alturas, cores e comprimentos diferentes
  const blades = H;
  assert.ok(new Set(blades.map((p) => p.height)).size >= 5, "alturas sem variação");
  assert.ok(new Set(blades.map((p) => p.color)).size >= 3, "cores sem variação");
  const lens = blades.map((p) => {
    const mid = [(p.pts[1][0] + p.pts[2][0]) / 2, (p.pts[1][1] + p.pts[2][1]) / 2];
    return Math.hypot(p.pts[0][0] - mid[0], p.pts[0][1] - mid[1]);
  });
  assert.ok(Math.max(...lens) < 0.3, `pontinhas devem ficar quase verticais: ${lens}`);
  // balanço: baixo não balança, médio/alto sim
  assert.ok(L.every((p) => p.sway === 0));
  assert.ok(H.every((p) => p.sway === 4));
});

// ---------------------------------------------------------------------------
// estruturas novas do PR 20
// ---------------------------------------------------------------------------

const NEW_DEFS = { loja, sobrado, quiosque, "ponto-de-onibus": pontoDeOnibus, "caixa-dagua": caixaDagua };
const NEW_IDS = ["loja", "sobrado", "quiosque", "ponto-de-onibus", "caixa-dagua"];

test("novas: definições válidas, registradas, e nada antigo mudou de lugar", () => {
  // a validação roda num registro novo: no singleton do jogo o id
  // já está registrado (é o comportamento certo — ver o teste da
  // tenda em structures.test.mjs).
  const r = createRegistry();
  for (const [id, def] of Object.entries(NEW_DEFS)) {
    assert.deepEqual(r.validateStructureDef(def), [], id);
    r.register(def);
    assert.deepEqual(get(id), def, id); // register guarda uma cópia congelada
  }
  assert.deepEqual(list().map((d) => d.id).slice(0, 19), [
    "rect", "circle", "triangle", "pole", "rock", "tree", "building", "car",
    "bus", "metro", "bike", "wall", "hut", "campfire", "palm", "grassL", "grassM", "grassH", "tent",
  ]);
  assert.deepEqual(list().map((d) => d.id).slice(19, 24), NEW_IDS); // PR 29: 4 tipos novos depois
  assert.deepEqual(list().map((d) => d.id).slice(24, 28), ["armario-duas-portas", "carteira-escolar", "mesa", "janela"]); // PR 29
  assert.deepEqual(list().map((d) => d.id).slice(28, 50), [
    "casa-terrea", "galpao-industrial", "posto-de-gasolina", "igreja", "torre-de-vigia",
    "semaforo", "banco-publico", "lixeira", "orelhao", "hidrante", "barraca-de-rua",
    "cacamba-de-entulho", "vaso-de-planta", "totem-excentrico", "maquina-desconhecida",
    "monumento-impossivel", "escultura-absurda", "trator", "rolo-compressor", "caminhao",
    "caixa-de-correio", "padaria",
  ]); // PR 30: 22 tipos novos
  assert.equal(list().length, 51); // PR 31: + portal interdimensional
  assert.equal(OBJ_TYPES.length, 51);
});

test("novas: aparecem na UI de construção sem tocar em build.js (modos, rótulos, dicas)", () => {
  assert.deepEqual(SHAPE_MODES.slice(-6), ["loja", "sobrado", "casa-terrea", "galpao-industrial", "posto-de-gasolina", "igreja"]); // PR 30: 4 shapes novos depois
  assert.deepEqual(POINT_MODES.slice(-26, -23), ["quiosque", "ponto-de-onibus", "caixa-dagua"]); // PR 29: 4 point novos depois; PR 30: 18 point novos depois; PR 31: portal depois
  assert.deepEqual(PROP_TYPES.slice(-29, -24), NEW_IDS); // PR 29: 4 props novos depois; PR 30: 19 props novos depois; PR 31: portal depois
  const expected = {
    loja: ["Loja", "#c98f4e", 5, "Loja: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera."],
    sobrado: ["Sobrado", "#a89a7e", 7, "Sobrado: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera."],
    quiosque: ["Quiosque", "#6a8a7a", 3.2, "Quiosque: clique no mapa para colocar."],
    "ponto-de-onibus": ["Ponto de ônibus", "#3f7fb5", 2.8, "Ponto de ônibus: clique no mapa para colocar."],
    "caixa-dagua": ["Caixa-d'água", "#33507a", 6, "Caixa-d'água: clique no mapa para colocar."],
  };
  for (const [id, [label, color, height, hint]] of Object.entries(expected)) {
    assert.equal(OBJ_LABEL[id], label, id);
    assert.equal(OBJ_COLOR[id], color, id);
    assert.equal(OBJ_DEF_H[id], height, id);
    assert.equal(BUILD_STATUS[id], hint, id);
    assert.equal(isVehicle({ type: id }), false, id);
  }
});

test("novas: sanitizeObject aceita e objectParts desenha cada uma (geometria própria)", () => {
  const cases = {
    loja: { hx: 6, hy: 4, height: 5 },
    sobrado: { hx: 5, hy: 4, height: 7 },
    quiosque: { hx: 2.2, hy: 2.2, height: 3.2 },
    "ponto-de-onibus": { hx: 2.5, hy: 1.2, height: 2.8 },
    "caixa-dagua": { hx: 1.5, hy: 1.5, height: 6 },
  };
  const counts = { loja: 7, sobrado: 9, quiosque: 7, "ponto-de-onibus": 5, "caixa-dagua": 6 };
  for (const [id, dims] of Object.entries(cases)) {
    const s = sanitizeObject({ type: id, ...D(), ...dims }, 0);
    assert.ok(s, id);
    assert.equal(s.height, dims.height, id);
    assert.equal(s.color, OBJ_COLOR[id], id);
    const parts = objectParts(s);
    assert.equal(parts.length, counts[id], `${id}: ${parts.length} peças`);
    assert.deepEqual(parts, objectParts(s), `${id}: determinística`);
  }
  // loja: placa acima de 3 m, toldo entre 2 e 3 m (H = 5)
  const shop = objectParts(sanitizeObject({ type: "loja", hx: 6, hy: 4, height: 5, ...D() }, 0));
  assert.ok(shop.some((p) => p.color === "#f5f0e6" && p.base >= 3), "placa da loja");
  assert.ok(shop.some((p) => p.base >= 2 && p.height <= 3 && p.color !== "#f5f0e6"), "toldo da loja");
  // sobrado: térreo termina onde o andar começa; telhado chega ao topo
  const house = objectParts(sanitizeObject({ type: "sobrado", hx: 5, hy: 4, height: 7, ...D() }, 0));
  assert.ok(house.some((p) => p.height === 7 * 0.48), "térreo do sobrado");
  assert.ok(house.some((p) => p.base === 7 * 0.48 && p.height === 7 * 0.8), "andar do sobrado");
  assert.ok(house.some((p) => p.height === 7), "telhado do sobrado");
  // quiosque: 4 postes + telhado acima de 75% da altura
  const kiosk = objectParts(sanitizeObject({ type: "quiosque", hx: 2.2, hy: 2.2, height: 3.2, ...D() }, 0));
  assert.ok(kiosk.filter((p) => p.height === 3.2 * 0.75).length === 4, "postes do quiosque");
  assert.ok(kiosk.some((p) => p.base >= 3.2 * 0.75 && p.height === 3.2), "telhado do quiosque");
  // ponto de ônibus: banco baixo e cobertura no topo
  const stop = objectParts(sanitizeObject({ type: "ponto-de-onibus", hx: 2.5, hy: 1.2, height: 2.8, ...D() }, 0));
  assert.ok(stop.some((p) => p.base >= 0.4 && p.height <= 0.6), "banco do ponto");
  assert.ok(stop.some((p) => p.height === 2.8), "cobertura do ponto");
  // caixa-d'água: tanque cilíndrico (12 vértices) + tampa, pés embaixo
  const tank = objectParts(sanitizeObject({ type: "caixa-dagua", hx: 1.5, hy: 1.5, height: 6, ...D() }, 0));
  assert.ok(tank.some((p) => p.pts.length === 12 && p.base === 6 * 0.55), "tanque");
  assert.ok(tank.some((p) => p.pts.length === 12 && p.height === 6), "tampa");
  assert.equal(tank.filter((p) => p.height === 6 * 0.55).length, 4, "pés da caixa");
});

test("novas: colocação real pelo build (ponto) e pelo arrasto (forma)", () => {
  const ctx = makeCtx();
  const { state, build } = ctx;
  // ponto: quiosque nasce com 2,2 m de lado (não 4×4)
  build.setDrawMode("quiosque");
  assert.equal(ctx.calls.status.at(-1), BUILD_STATUS.quiosque);
  build.handleBuildClick(mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 } }));
  const k = state.drawings.at(-1);
  assert.equal(k.type, "quiosque");
  assert.deepEqual([k.hx, k.hy, k.height], [2.2, 2.2, 3.2]);
  // ponto de ônibus: abrigo comprido e raso
  build.setDrawMode("ponto-de-onibus");
  build.handleBuildClick(mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 } }));
  const s = state.drawings.at(-1);
  assert.deepEqual([s.hx, s.hy, s.height], [2.5, 1.2, 2.8]);
  // caixa-d'água: tanque pequeno
  build.setDrawMode("caixa-dagua");
  build.handleBuildClick(mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 } }));
  const t = state.drawings.at(-1);
  assert.deepEqual([t.hx, t.hy, t.height], [1.5, 1.5, 6]);
  // forma: a altura do arrasto vem do registro (loja 5, sobrado 7, prédio 24, retângulo 12)
  const a = [-46.63, -23.66], b = [-46.62, -23.65];
  assert.equal(makeShape("loja", a, b).height, 5);
  assert.equal(makeShape("sobrado", a, b).height, 7);
  assert.equal(makeShape("building", a, b).height, 24);
  assert.equal(makeShape("rect", a, b).height, 12);
  assert.equal(makeShape("loja", a, b).color, "#c98f4e");
});

test("novas: botões no mapa3d.html (ícone no sprite + data-draw + rótulo)", () => {
  const html = readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "mapa3d.html"),
    "utf-8",
  );
  const buttons = {
    loja: ["i-loja", "Loja"],
    sobrado: ["i-sobrado", "Sobrado"],
    quiosque: ["i-quiosque", "Quiosque"],
    "ponto-de-onibus": ["i-bus-stop", "Ponto de ônibus"],
    "caixa-dagua": ["i-caixa-dagua", "Caixa-d'água"],
  };
  for (const [id, [symbol, label]] of Object.entries(buttons)) {
    assert.ok(html.includes(`data-draw="${id}"`), `falta o botão data-draw=${id}`);
    assert.ok(html.includes(`id="${symbol}"`), `falta o símbolo #${symbol} no sprite`);
    assert.ok(html.includes(`>${label}</span>`), `falta o rótulo ${label} no botão`);
  }
});
