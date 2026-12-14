/**
 * Xandre — tests/pr30-structures.test.mjs
 * PR 30 (Biblioteca de estruturas — leva 1: 22 tipos novos)
 *
 * Fail-before: na árvore PR 1–29 não existe nenhuma das 22
 * estruturas — o registro tem 28 tipos e o sanitize descarta
 * os ids novos; os 3 veículos novos renderizariam como
 * bicicleta (fallthrough de `vehicleParts`) sem ramo próprio.
 *
 * Padrão: tests/models.test.mjs (PR 20) e
 * tests/pr29-structures.test.mjs (PR 29). Veículos que dirigem:
 * padrão tests/vehicle-chase-sync.test.mjs (PR 29) — app REAL
 * via `createApp`, sem injetar os hooks sob teste no ctx.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { list, get, createRegistry } from "../src/entities/structures/registry.js";
import { casaTerrea } from "../src/entities/structures/casa-terrea.js";
import { galpaoIndustrial } from "../src/entities/structures/galpao-industrial.js";
import { postoDeGasolina } from "../src/entities/structures/posto-de-gasolina.js";
import { igreja } from "../src/entities/structures/igreja.js";
import { torreDeVigia } from "../src/entities/structures/torre-de-vigia.js";
import { semaforo } from "../src/entities/structures/semaforo.js";
import { bancoPublico } from "../src/entities/structures/banco-publico.js";
import { lixeira } from "../src/entities/structures/lixeira.js";
import { orelhao } from "../src/entities/structures/orelhao.js";
import { hidrante } from "../src/entities/structures/hidrante.js";
import { barracaDeRua } from "../src/entities/structures/barraca-de-rua.js";
import { cacambaDeEntulho } from "../src/entities/structures/cacamba-de-entulho.js";
import { vasoDePlanta } from "../src/entities/structures/vaso-de-planta.js";
import { totemExcentrico } from "../src/entities/structures/totem-excentrico.js";
import { maquinaDesconhecida } from "../src/entities/structures/maquina-desconhecida.js";
import { monumentoImpossivel } from "../src/entities/structures/monumento-impossivel.js";
import { esculturaAbsurda } from "../src/entities/structures/escultura-absurda.js";
import { trator } from "../src/entities/structures/trator.js";
import { roloCompressor } from "../src/entities/structures/rolo-compressor.js";
import { caminhao } from "../src/entities/structures/caminhao.js";
import { caixaDeCorreio } from "../src/entities/structures/caixa-de-correio.js";
import { padaria } from "../src/entities/structures/padaria.js";
import {
  OBJ_TYPES, OBJ_LABEL, OBJ_COLOR, OBJ_DEF_H, BUILD_STATUS,
  SHAPE_MODES, POINT_MODES, PROP_TYPES, VEHICLE_SPEC, isVehicle,
} from "../src/entities/specs.js";
import { sanitizeObject, objectParts, localRing } from "../src/entities/objects.js";
import { makeShape } from "../src/ui/build.js";
import { makeCtx, mapEvent } from "./fakes.mjs";
import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeMarker, token } from "./fakes.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf-8");
const D = () => ({ cx: -46.62, cy: -23.6575, hx: 1, hy: 1, rot: 0, fx: 1, fy: 1 });

const NEW_DEFS = {
  "casa-terrea": casaTerrea,
  "galpao-industrial": galpaoIndustrial,
  "posto-de-gasolina": postoDeGasolina,
  igreja,
  "torre-de-vigia": torreDeVigia,
  semaforo,
  "banco-publico": bancoPublico,
  lixeira,
  orelhao,
  hidrante,
  "barraca-de-rua": barracaDeRua,
  "cacamba-de-entulho": cacambaDeEntulho,
  "vaso-de-planta": vasoDePlanta,
  "totem-excentrico": totemExcentrico,
  "maquina-desconhecida": maquinaDesconhecida,
  "monumento-impossivel": monumentoImpossivel,
  "escultura-absurda": esculturaAbsurda,
  trator,
  "rolo-compressor": roloCompressor,
  caminhao,
  "caixa-de-correio": caixaDeCorreio,
  padaria,
};
const NEW_IDS = Object.keys(NEW_DEFS);
const NEW_SHAPES = ["casa-terrea", "galpao-industrial", "posto-de-gasolina", "igreja"];
const NEW_POINTS = NEW_IDS.filter((id) => NEW_DEFS[id].geometry === "point");
const NEW_PROPS = NEW_IDS.filter((id) => NEW_DEFS[id].category !== "veiculo");
const NEW_VEHICLES = ["trator", "rolo-compressor", "caminhao"];

test("pr30: definições válidas, registradas como 29ª–50ª, e nada antigo mudou de lugar", () => {
  const r = createRegistry();
  for (const [id, def] of Object.entries(NEW_DEFS)) {
    assert.deepEqual(r.validateStructureDef(def), [], id);
    r.register(def);
    assert.deepEqual(get(id), def, id);
  }
  assert.equal(list().length, 72); // PR 59: + 21 estruturas
  assert.equal(OBJ_TYPES.length, 72); // PR 59
  assert.deepEqual(list().map((d) => d.id).slice(0, 28), [
    "rect", "circle", "triangle", "pole", "rock", "tree", "building", "car",
    "bus", "metro", "bike", "wall", "hut", "campfire", "palm", "grassL", "grassM", "grassH", "tent",
    "loja", "sobrado", "quiosque", "ponto-de-onibus", "caixa-dagua",
    "armario-duas-portas", "carteira-escolar", "mesa", "janela",
  ]);
  assert.deepEqual(list().map((d) => d.id).slice(28, 50), NEW_IDS);
  assert.deepEqual(SHAPE_MODES.slice(-4), NEW_SHAPES);
  assert.deepEqual(POINT_MODES.slice(-40, -22), NEW_POINTS);
  assert.deepEqual(PROP_TYPES.slice(-38, -19), NEW_PROPS);
  const expected = {
    "casa-terrea": ["Casa térrea", "#b5654a", 4, "Casa térrea: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera."],
    "galpao-industrial": ["Galpão industrial", "#5a6a7a", 9, "Galpão industrial: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera."],
    "posto-de-gasolina": ["Posto de gasolina", "#e8e4da", 5.5, "Posto de gasolina: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera."],
    igreja: ["Igreja", "#d8d2c4", 12, "Igreja: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera."],
    "torre-de-vigia": ["Torre de vigia", "#9a938a", 10, "Torre de vigia: clique no mapa para colocar."],
    semaforo: ["Semáforo", "#1f2937", 4.5, "Semáforo: clique no mapa para colocar."],
    "banco-publico": ["Banco público", "#6b4a2f", 1, "Banco público: clique no mapa para colocar."],
    lixeira: ["Lixeira", "#3f6b4a", 1.2, "Lixeira: clique no mapa para colocar."],
    orelhao: ["Orelhão", "#7a4a8a", 2.4, "Orelhão: clique no mapa para colocar."],
    hidrante: ["Hidrante", "#c23b2e", 1, "Hidrante: clique no mapa para colocar."],
    "barraca-de-rua": ["Barraca de rua", "#2e8b6b", 3, "Barraca de rua: clique no mapa para colocar."],
    "cacamba-de-entulho": ["Caçamba de entulho", "#4a4a55", 1.5, "Caçamba de entulho: clique no mapa para colocar."],
    "vaso-de-planta": ["Vaso de planta", "#a85a3a", 1, "Vaso de planta: clique no mapa para colocar."],
    "totem-excentrico": ["Totem excêntrico", "#7a5a6a", 4, "Totem excêntrico: clique no mapa para colocar."],
    "maquina-desconhecida": ["Máquina desconhecida", "#6b5a4a", 4, "Máquina desconhecida: clique no mapa para colocar."],
    "monumento-impossivel": ["Monumento impossível", "#6f6a7a", 10, "Monumento impossível: clique no mapa para colocar."],
    "escultura-absurda": ["Escultura absurda", "#c9a86a", 5, "Escultura absurda: clique no mapa para colocar."],
    trator: ["Trator", "#c96a1f", 2.6, "Trator: clique no mapa para colocar. Leva no máximo 2 tokens; dirija com WASD."],
    "rolo-compressor": ["Rolo compressor", "#8a8f98", 2.4, "Rolo compressor: clique no mapa para colocar. Leva no máximo 1 token; dirija com WASD."],
    caminhao: ["Caminhão", "#4a7a3f", 3.2, "Caminhão: clique no mapa para colocar. Cabem 3 tokens; dirija com WASD."],
    "caixa-de-correio": ["Caixa de correio", "#2f5f8a", 1.2, "Caixa de correio: clique no mapa para colocar."],
    padaria: ["Padaria", "#b08954", 4, "Padaria: clique no mapa para colocar."],
  };
  for (const [id, [label, color, height, hint]] of Object.entries(expected)) {
    assert.equal(OBJ_LABEL[id], label, id);
    assert.equal(OBJ_COLOR[id], color, id);
    assert.equal(OBJ_DEF_H[id], height, id);
    assert.equal(BUILD_STATUS[id], hint, id);
    assert.equal(isVehicle({ type: id }), NEW_VEHICLES.includes(id), id);
  }
  // Veículos: VEHICLE_SPEC deriva do registro (h = height).
  assert.deepEqual(VEHICLE_SPEC.trator, { hx: 2.2, hy: 1.1, h: 2.6, cap: 2, speed: 8, turn: 5, label: "Trator", em: "no trator", beam: 12 });
  assert.deepEqual(VEHICLE_SPEC["rolo-compressor"], { hx: 2.8, hy: 1.2, h: 2.4, cap: 1, speed: 6, turn: 3.5, label: "Rolo compressor", em: "no rolo compressor", beam: 10 });
  assert.deepEqual(VEHICLE_SPEC.caminhao, { hx: 4.5, hy: 1.3, h: 3.2, cap: 3, speed: 16, turn: 3.5, label: "Caminhão", em: "no caminhão", beam: 16 });
});

test("pr30: cor única (hex exato) — as 22 novas não repetem nenhuma das 28 nem entre si", () => {
  // Exceção pré-existente (não desta PR): rect/circle/triangle
  // já compartilham #6f5a8d desde o original — por isso o teste
  // não exige unicidade global, e sim que nenhuma cor NOVA
  // colida com uma existente ou com outra nova.
  const oldColors = list().slice(0, 28).map((d) => d.color);
  const newColors = NEW_IDS.map((id) => OBJ_COLOR[id]);
  assert.equal(new Set(newColors).size, 22, `novas duplicadas entre si: ${newColors.filter((c, i) => newColors.indexOf(c) !== i)}`);
  for (const c of newColors)
    assert.ok(!oldColors.includes(c), `cor nova ${c} colide com uma existente`);
  for (const c of newColors) assert.match(c, /^#[0-9a-f]{6}$/, c);
});

test("pr30: geometria PRÓPRIA — contagem exata, determinismo e marcas de cada tipo", () => {
  const cases = {
    "casa-terrea": { hx: 6, hy: 5, height: 4 },
    "posto-de-gasolina": { hx: 8, hy: 6, height: 5.5 },
    igreja: { hx: 6, hy: 4, height: 12 },
    "barraca-de-rua": { hx: 2, hy: 1.5, height: 3 },
    "totem-excentrico": { hx: 1.2, hy: 1.2, height: 4 },
    "maquina-desconhecida": { hx: 2, hy: 1.5, height: 4 },
    "monumento-impossivel": { hx: 2, hy: 2, height: 10 },
    "escultura-absurda": { hx: 1.5, hy: 1.5, height: 5 },
  };
  // casa 7 (corpo + 2 telhado + porta + 2 janelas + chaminé);
  // posto 9 (piso + cobertura + 4 pilares + 2 bombas + lojinha);
  // igreja 11 (nave + 2 telhado + torre + sino + topo + cruz×2 +
  // porta + 2 janelas); barraca 9 (4 postes + balcão + lona +
  // 2 listras + produtos); totem 7 (pedestal + 3 blocos + 2 olhos
  // + topo); máquina 9 (base + corpo + painel + 2 tanques +
  // chaminé + luz + 2 canos); monumento 6 (pedestal + obelisco +
  // topo + 2 blocos + anel); escultura 7 (pedestal + cubo +
  // 3 anéis da esfera + anel + haste).
  const counts = {
    "casa-terrea": 7, "posto-de-gasolina": 9, igreja: 11,
    "barraca-de-rua": 9, "totem-excentrico": 7,
    "maquina-desconhecida": 9, "monumento-impossivel": 6,
    "escultura-absurda": 7,
  };
  for (const [id, dims] of Object.entries(cases)) {
    const s = sanitizeObject({ type: id, ...D(), ...dims }, 0);
    assert.ok(s, id);
    assert.equal(s.height, dims.height, id);
    const parts = objectParts(s);
    assert.equal(parts.length, counts[id], `${id}: ${parts.length} peças`);
    assert.deepEqual(parts, objectParts(s), `${id}: determinística`);
    // Pegada retangular (não elipse): o anel local tem 4 cantos.
    assert.equal(localRing(s).length, 4, `${id}: localRing retangular`);
  }
  // Casa térrea: telhado chega ao topo, chaminé passa dele — e não
  // tem andar de cima (nada entre 0,48H e 0,8H com a cor do corpo
  // além do próprio corpo, que termina em 0,62H).
  const house = objectParts(sanitizeObject({ type: "casa-terrea", ...D(), hx: 6, hy: 5, height: 4 }, 0));
  assert.ok(house.some((p) => p.height === 4), "telhado da casa no topo");
  assert.ok(house.some((p) => p.height > 4), "chaminé da casa acima do telhado");
  assert.ok(house.some((p) => p.color === "#3b2414" && p.base === 0), "porta da casa");
  // Posto: cobertura no topo, 4 pilares, 2 bombas baixas.
  const station = objectParts(sanitizeObject({ type: "posto-de-gasolina", ...D(), hx: 8, hy: 6, height: 5.5 }, 0));
  assert.ok(station.some((p) => p.height === 5.5), "cobertura do posto no topo");
  assert.equal(station.filter((p) => p.color === "#c23b2e").length, 2, "2 bombas do posto");
  assert.ok(station.some((p) => p.base === 0.3 && p.height <= 2), "bomba baixa");
  // Igreja: torre alta com cruz no topo (o ponto mais alto).
  const church = objectParts(sanitizeObject({ type: "igreja", ...D(), hx: 6, hy: 4, height: 12 }, 0));
  assert.ok(church.some((p) => p.height === 12 * 0.95), "torre da igreja");
  assert.ok(church.some((p) => p.height === 12 + 1.8), "cruz da igreja no topo");
  assert.ok(church.some((p) => p.color === "#26303f"), "sino/abertura da torre");
  assert.ok(church.some((p) => p.height === 12 * 0.55), "nave da igreja");
  // Barraca: lona listrada (2 listras claras sobre a lona) + balcão.
  const stall = objectParts(sanitizeObject({ type: "barraca-de-rua", ...D(), hx: 2, hy: 1.5, height: 3 }, 0));
  assert.equal(stall.filter((p) => p.color === "#f5f0e6").length, 2, "2 listras da lona");
  assert.equal(stall.filter((p) => p.height === 3 * 0.75).length, 4, "4 postes da barraca");
  assert.ok(stall.some((p) => p.color === "#c96a1f"), "produtos no balcão");
  // Totem: 3 blocos girados (ângulos diferentes) + 2 olhos claros.
  const totem = objectParts(sanitizeObject({ type: "totem-excentrico", ...D(), hx: 1.2, hy: 1.2, height: 4 }, 0));
  assert.equal(totem.filter((p) => p.color === "#fff0a0").length, 2, "2 olhos do totem");
  assert.ok(totem.some((p) => p.height === 4), "topo do totem");
  // Máquina: 2 tanques cilíndricos (12 vértices) + chaminé com luz.
  const machine = objectParts(sanitizeObject({ type: "maquina-desconhecida", ...D(), hx: 2, hy: 1.5, height: 4 }, 0));
  assert.equal(machine.filter((p) => p.pts.length === 12).length, 2, "2 tanques da máquina");
  assert.ok(machine.some((p) => p.color === "#ff3b3b"), "luz da chaminé");
  assert.ok(machine.some((p) => p.height === 4 + 0.8), "chaminé da máquina");
  // Monumento: anel flutua acima do obelisco (base do anel acima
  // do topo do obelisco).
  const monument = objectParts(sanitizeObject({ type: "monumento-impossivel", ...D(), hx: 2, hy: 2, height: 10 }, 0));
  const ring = monument.find((p) => p.color === "#e0b32a");
  assert.ok(ring, "anel do monumento");
  assert.ok(ring.base > 10 * 0.85, "anel flutua acima do obelisco");
  // Escultura: esfera em 3 anéis decrescentes + anel dourado no topo.
  const sculpture = objectParts(sanitizeObject({ type: "escultura-absurda", ...D(), hx: 1.5, hy: 1.5, height: 5 }, 0));
  const sphere = sculpture.filter((p) => p.pts.length === 12 && p.base >= 5 * 0.5 && p.height <= 5 * 0.92);
  assert.equal(sphere.length, 3, "esfera em 3 anéis");
  const ringArea = (pts) => {
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
      s += x1 * y2 - x2 * y1;
    }
    return Math.abs(s) / 2;
  };
  const areas = sphere.map((p) => ringArea(p.pts));
  assert.ok(areas[0] > areas[1] && areas[1] > areas[2], `esfera afunila: ${areas}`);
  assert.ok(sculpture.some((p) => p.color === "#e0b32a" && p.height === 5), "anel dourado no topo");
});

test("pr31: as 11 genéricas do PR 30 agora têm geometria PRÓPRIA (não mais 1 peça)", () => {
  // PR 31 (Frente 1) reconstruiu todas: contagens e peças-chave estão
  // em tests/pr31-rebuilds.test.mjs. Aqui só o invariante: nenhuma das
  // 11 cai mais no cilindro genérico de 1 peça.
  const generic = {
    "galpao-industrial": { hx: 10, hy: 8, height: 9 },
    "torre-de-vigia": { hx: 1.5, hy: 1.5, height: 10 },
    semaforo: { hx: 0.75, hy: 0.75, height: 4.5 },
    "banco-publico": { hx: 1.2, hy: 0.75, height: 1 },
    lixeira: { hx: 0.75, hy: 0.75, height: 1.2 },
    orelhao: { hx: 0.8, hy: 0.8, height: 2.4 },
    hidrante: { hx: 0.75, hy: 0.75, height: 1 },
    "cacamba-de-entulho": { hx: 1.8, hy: 1.2, height: 1.5 },
    "vaso-de-planta": { hx: 0.75, hy: 0.75, height: 1 },
    "caixa-de-correio": { hx: 0.75, hy: 0.75, height: 1.2 },
    padaria: { hx: 2.5, hy: 2.5, height: 4 },
  };
  for (const [id, dims] of Object.entries(generic)) {
    const s = sanitizeObject({ type: id, ...D(), hx: dims.hx, hy: dims.hy, height: dims.height }, 0);
    assert.ok(s, id);
    const parts = objectParts(s);
    assert.ok(parts.length > 1, `${id}: geometria própria tem ${parts.length} peças`);
    assert.deepEqual(parts, objectParts(s), `${id}: determinística`);
  }
});

test("pr30: veículos novos têm geometria PRÓPRIA (não caem no fallthrough da bicicleta)", () => {
  const cases = {
    trator: { hx: 2.2, hy: 1.1, height: 2.6 },
    "rolo-compressor": { hx: 2.8, hy: 1.2, height: 2.4 },
    caminhao: { hx: 4.5, hy: 1.3, height: 3.2 },
  };
  // trator 14 (chassi + capô + grade + cabine + teto + chaminé +
  // 4 rodas + 4 faróis/lanternas); rolo 22 (cilindro + tampa +
  // raspador + 2 braços + chassi + capô + chaminé + cabine + teto +
  // console + contrapeso + 2 rodas + 2 cubos + 2 para-lamas +
  // 2 faróis + 2 lanternas); caminhão 15 (longarina + cabine +
  // para-brisa + teto + baú + 6 rodas + 4 faróis/lanternas).
  // A bicicleta tem 9 — qualquer um com 9 peças seria o fallthrough.
  const counts = { trator: 14, "rolo-compressor": 22, caminhao: 15 };
  for (const [id, dims] of Object.entries(cases)) {
    const s = sanitizeObject({ type: id, ...D(), ...dims }, 0);
    assert.ok(s, id);
    assert.deepEqual([s.hx, s.hy, s.height], [dims.hx, dims.hy, dims.height], `${id}: tamanho fixo da spec`);
    const parts = objectParts(s);
    assert.equal(parts.length, counts[id], `${id}: ${parts.length} peças`);
    assert.notEqual(parts.length, 9, `${id}: caiu no fallthrough da bicicleta`);
    assert.deepEqual(parts, objectParts(s), `${id}: determinística`);
  }
  // Trator: rodas traseiras bem maiores que as dianteiras.
  const tractor = objectParts(sanitizeObject({ type: "trator", ...D(), hx: 2.2, hy: 1.1, height: 2.6 }, 0));
  const rear = tractor.filter((p) => p.height === 1.7);
  const front = tractor.filter((p) => p.height === 1.0);
  assert.equal(rear.length, 2, "2 rodas traseiras grandes");
  assert.equal(front.length, 2, "2 rodas dianteiras pequenas");
  assert.ok(tractor.some((p) => p.height === 2.6 && p.color === "#2b2b35"), "chaminé do trator no topo");
  // Rolo: 1 cilindro metálico largo (12 vértices) nascendo do chão.
  const roller = objectParts(sanitizeObject({ type: "rolo-compressor", ...D(), hx: 2.8, hy: 1.2, height: 2.4 }, 0));
  assert.equal(roller.filter((p) => p.color === "#8a8f98" && p.base === 0).length, 1, "1 cilindro dianteiro");
  assert.ok(roller.some((p) => p.pts.length === 12 && p.base === 0), "rolo é elipse de 12 vértices");
  // Caminhão: 6 rodas + baú cinza alto + cabine na cor.
  const truck = objectParts(sanitizeObject({ type: "caminhao", ...D(), hx: 4.5, hy: 1.3, height: 3.2 }, 0));
  assert.equal(truck.filter((p) => p.color === "#15151a").length, 6, "6 rodas do caminhão");
  assert.ok(truck.some((p) => p.color === "#c8c8ce" && p.height === 3.0), "baú do caminhão");
  assert.ok(truck.some((p) => p.color === "#4a7a3f" && p.height === 1.9), "cabine do caminhão na cor");
});

test("pr30: colocação real pelo build (ponto) e pelo arrasto (forma)", () => {
  const ctx = makeCtx();
  const { state, build } = ctx;
  const cases = {
    "torre-de-vigia": [1.5, 1.5],
    semaforo: [0.5, 0.5],
    "banco-publico": [1.2, 0.5],
    lixeira: [0.6, 0.6],
    orelhao: [0.8, 0.8],
    hidrante: [0.5, 0.5],
    "barraca-de-rua": [2, 1.5],
    "cacamba-de-entulho": [1.8, 1.2],
    "vaso-de-planta": [0.5, 0.5],
    "totem-excentrico": [1.2, 1.2],
    "maquina-desconhecida": [2, 1.5],
    "monumento-impossivel": [2, 2],
    "escultura-absurda": [1.5, 1.5],
    "caixa-de-correio": [0.5, 0.4],
    padaria: [2.5, 2.5],
  };
  for (const [id, [hx, hy]] of Object.entries(cases)) {
    build.setDrawMode(id);
    assert.equal(ctx.calls.status.at(-1), BUILD_STATUS[id], id);
    build.handleBuildClick(mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 } }));
    const o = state.drawings.at(-1);
    assert.equal(o.type, id);
    assert.deepEqual([o.hx, o.hy], [hx, hy], id);
    assert.equal(o.height, OBJ_DEF_H[id], id);
  }
  // Veículos pelo build: tamanho fixo da spec, não 4×4.
  for (const [id, [hx, hy]] of Object.entries({ trator: [2.2, 1.1], "rolo-compressor": [2.8, 1.2], caminhao: [4.5, 1.3] })) {
    build.setDrawMode(id);
    build.handleBuildClick(mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 } }));
    const o = state.drawings.at(-1);
    assert.equal(o.type, id);
    assert.deepEqual([o.hx, o.hy], [hx, hy], id);
  }
  // Formas: a altura do arrasto vem do registro.
  const a = [-46.63, -23.66], b = [-46.62, -23.65];
  assert.equal(makeShape("casa-terrea", a, b).height, 4);
  assert.equal(makeShape("galpao-industrial", a, b).height, 9);
  assert.equal(makeShape("posto-de-gasolina", a, b).height, 5.5);
  assert.equal(makeShape("igreja", a, b).height, 12);
  assert.equal(makeShape("igreja", a, b).color, "#d8d2c4");
});

test("pr30: botões no mapa3d.html (ícone no sprite + data-draw + rótulo, dentro de #build-grid)", () => {
  const html = read("mapa3d.html");
  const grid = html.split('id="build-grid"')[1].split("</div>")[0];
  const buttons = {
    "casa-terrea": ["i-casa-terrea", "Casa térrea"],
    "galpao-industrial": ["i-galpao", "Galpão industrial"],
    "posto-de-gasolina": ["i-posto", "Posto de gasolina"],
    igreja: ["i-igreja", "Igreja"],
    "torre-de-vigia": ["i-torre", "Torre de vigia"],
    semaforo: ["i-semaforo", "Semáforo"],
    "banco-publico": ["i-banco", "Banco público"],
    lixeira: ["i-lixeira", "Lixeira"],
    orelhao: ["i-orelhao", "Orelhão"],
    hidrante: ["i-hidrante", "Hidrante"],
    "barraca-de-rua": ["i-barraca", "Barraca de rua"],
    "cacamba-de-entulho": ["i-cacamba", "Caçamba de entulho"],
    "vaso-de-planta": ["i-vaso", "Vaso de planta"],
    "totem-excentrico": ["i-totem", "Totem excêntrico"],
    "maquina-desconhecida": ["i-maquina", "Máquina desconhecida"],
    "monumento-impossivel": ["i-monumento", "Monumento impossível"],
    "escultura-absurda": ["i-escultura", "Escultura absurda"],
    trator: ["i-trator", "Trator"],
    "rolo-compressor": ["i-rolo", "Rolo compressor"],
    caminhao: ["i-caminhao", "Caminhão"],
    "caixa-de-correio": ["i-correio", "Caixa de correio"],
    padaria: ["i-padaria", "Padaria"],
  };
  for (const [id, [symbol, label]] of Object.entries(buttons)) {
    assert.ok(html.includes(`id="${symbol}"`), `${id}: falta o símbolo ${symbol}`);
    assert.ok(grid.includes(`data-draw="${id}"`), `${id}: botão fora de #build-grid`);
    assert.ok(grid.includes(`>${label}</span>`), `${id}: falta o rótulo ${label}`);
  }
  // Ordem dos botões = ordem de registro (após a janela, 28ª; o portal da PR 31 vem depois).
  const order = [...grid.matchAll(/data-draw="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(order.slice(-44, -22), NEW_IDS);
});

// ---------------------------------------------------------------------------
// veículos que dirigem — app REAL via createApp (padrão PR 28/29)
// ---------------------------------------------------------------------------

function mountAppWithVehicle(vehicle, extraTokens = 1) {
  FakeBroadcastChannel.reset();
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const storage = createMemoryStorage();
  const app = createApp({
    document: doc,
    window: win,
    location: { href: "http://localhost/mapa3d.html", search: "" },
    storage,
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: () => 0,
    setTimeout: (fn) => { fn(); return 0; },
    requestAnimationFrame: () => 0,
    now: () => 1000,
    registerDomContentLoaded: false,
  });
  const tokens = [];
  for (let i = 0; i < extraTokens; i++)
    tokens.push(token(`tok-${i + 1}`, { name: `Jogador ${i + 1}`, col: 10 + i, row: 10 }));
  storage.setItem("jojo_vtt_fontes_ipiranga_v2", JSON.stringify({
    version: 3,
    tokens,
    pins: [],
    drawings: [vehicle],
    exploredRLE: [],
    settings: {},
  }));
  app.bootstrap();
  if (app.runtime.map && !app.runtime.mapLoaded) app.runtime.map.fire("load");
  return app;
}

function carsSourceData(app) {
  const map = app.runtime.map;
  const src = map && map.getSource("cars-source");
  return src && src.data ? src.data : { features: [] };
}

function driveForward(app, id, frames = 10) {
  app.state.selectedObjectId = id;
  app.state.selectedObjectIds = [id];
  assert.equal(app.vehicles.driveKey({ key: "w", preventDefault() {} }), true, `${id}: driveKey`);
  let now = 1016;
  for (let i = 0; i < frames; i++) {
    assert.equal(app.vehicles.driveStep(now), true, `${id}: driveStep ${i}`);
    now += 16;
  }
  app.vehicles._debug.driveKeys.clear();
  app.vehicles.driveStep(now + 16); // solta: stopDrive
}

for (const [id, spec] of Object.entries({
  trator: { hx: 2.2, hy: 1.1, cap: 2 },
  "rolo-compressor": { hx: 2.8, hy: 1.2, cap: 1 },
  caminhao: { hx: 4.5, hy: 1.3, cap: 3 },
})) {
  test(`pr30: ${id} dirige no app real (load → cars-source → WASD → movimento)`, () => {
    const vehicle = {
      id: `${id}-1`, type: id, cx: -46.62, cy: -23.6575,
      hx: spec.hx, hy: spec.hy, rot: Math.PI / 2,
      height: VEHICLE_SPEC[id].h, color: OBJ_COLOR[id],
    };
    const app = mountAppWithVehicle(vehicle, spec.cap + 1);
    const v = app.state.drawings.find((d) => d.id === `${id}-1`);
    assert.ok(v, "o veículo do save deve carregar");
    const feats = carsSourceData(app).features || [];
    assert.ok(
      feats.some((f) => f.properties && f.properties.id === `${id}-1`),
      "cars-source deve conter o veículo logo no load (sem mover/dirigir antes)",
    );
    const cy0 = v.cy;
    driveForward(app, `${id}-1`);
    assert.ok(v.cy > cy0, `${id} não andou: ${v.cy} vs ${cy0}`);
    assert.ok(v.cy - cy0 < 0.001, `${id} andou demais num teleporte: ${v.cy - cy0}`);
  });

  test(`pr30: ${id} respeita o cap ${spec.cap} no boardCar`, () => {
    const vehicle = {
      id: `${id}-1`, type: id, cx: -46.62, cy: -23.6575,
      hx: spec.hx, hy: spec.hy, rot: 0,
      height: VEHICLE_SPEC[id].h, color: OBJ_COLOR[id],
    };
    const app = mountAppWithVehicle(vehicle, spec.cap + 1);
    const v = app.state.drawings.find((d) => d.id === `${id}-1`);
    const all = [...app.state.tokens];
    app.vehicles.boardCar(all, v);
    const aboard = app.state.tokens.filter((t) => t.inCar === `${id}-1`);
    assert.equal(aboard.length, spec.cap, `${id}: embarcaram ${aboard.length}, cap ${spec.cap}`);
    assert.equal(app.state.tokens.length - aboard.length, 1, `${id}: 1 token ficou de fora`);
  });

  test(`pr30: ${id} com defeito não anda`, () => {
    const vehicle = {
      id: `${id}-1`, type: id, cx: -46.62, cy: -23.6575,
      hx: spec.hx, hy: spec.hy, rot: Math.PI / 2, faulty: true,
      height: VEHICLE_SPEC[id].h, color: OBJ_COLOR[id],
    };
    const app = mountAppWithVehicle(vehicle, 1);
    const v = app.state.drawings.find((d) => d.id === `${id}-1`);
    app.state.selectedObjectId = `${id}-1`;
    app.state.selectedObjectIds = [`${id}-1`];
    assert.equal(app.vehicles.driveKey({ key: "w", preventDefault() {} }), true);
    assert.equal(app.vehicles.driveStep(1016), false, "faulty não anda");
    assert.equal(v.cy, -23.6575, "faulty não moveu");
  });
}
