/**
 * Xandre — tests/structures.test.mjs
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Testes Node sem dependências (`node --test`). Cobre:
 * (a) o registro (`register`/`get`/`list`/`listByCategory`) num
 *     registro novo (`createRegistry()`), sem poluir o singleton;
 * (b) a validação (`validateStructureDef`) — cada erro comum;
 * (c) o índice do jogo (os 18 tipos antigos + a tenda + as
 *     5 do PR 20);
 * (d) a compatibilidade dos exports antigos de `specs.js`,
 *     comparados contra os valores LITERAIS do original (PR 3);
 * (e) a tenda aparecendo sozinha na UI de construção — o que
 *     `build.js` lê (POINT_MODES/OBJ_LABEL/BUILD_STATUS) e o
 *     fluxo real de construção com a mesa de `tests/fakes.mjs`
 *     (PR 12), sem tocar em `build.js`.
 * (f) PR 20: as 5 estruturas novas (loja, sobrado, quiosque,
 *     ponto de ônibus, caixa-d'água) no índice e nos derivados
 *     de `specs.js` — o resto do arquivo é o teste do PR 14,
 *     com os valores do PR 20 acrescentados.
 *
 * Rode junto com os demais testes numa árvore PR 1–13 + delta
 * PR 14 (que é o que a branch do PR 14 será sobre a `main`).
 */

"use strict";

import test from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
import { makeCtx, mapEvent } from "./fakes.mjs";
import {
  createRegistry,
  CATEGORIES,
} from "../src/entities/structures/registry.js";
import {
  list,
  get,
  listByCategory,
  validateStructureDef,
} from "../src/entities/structures/index.js";
import { tent } from "../src/entities/structures/tent.js";
import {
  OBJ_TYPES,
  OBJ_LABEL,
  OBJ_COLOR,
  OBJ_DEF_H,
  BUILD_STATUS,
  VEHICLE_SPEC,
  SHAPE_MODES,
  PATH_MODES,
  POINT_MODES,
  PROP_TYPES,
  isVehicle,
  MAX_OBJECTS,
  MIN_HALF,
  POLE_TRIGGER_M,
  POLE_LIGHT_FACTOR,
  HL_ON,
  TL_ON,
  LAMP_ON,
  GHOST_TIERS,
} from "../src/entities/specs.js";
import { sanitizeObject, objectParts } from "../src/entities/objects.js";

// --- valores literais do original (PR 3, src/entities/specs.js) --------
const ORIGINAL_OBJ_TYPES = [
  "rect", "circle", "triangle", "pole", "rock", "tree", "building", "car",
  "bus", "metro", "bike", "wall", "hut", "campfire", "palm", "grassL", "grassM", "grassH",
];
const ORIGINAL_OBJ_LABEL = {
  rect: "Retângulo",
  circle: "Círculo",
  triangle: "Triângulo",
  pole: "Poste",
  rock: "Rocha",
  tree: "Árvore",
  building: "Prédio",
  car: "Carro",
  bus: "Ônibus",
  metro: "Metrô",
  bike: "Bicicleta",
  wall: "Muro/Cerca",
  hut: "Cabana",
  campfire: "Fogueira",
  palm: "Palmeira",
  grassL: "Mato baixo",
  grassM: "Mato médio",
  grassH: "Mato alto",
};
const ORIGINAL_OBJ_COLOR = {
  rect: "#6f5a8d",
  circle: "#6f5a8d",
  triangle: "#6f5a8d",
  pole: "#2b2b35",
  rock: "#7b7884",
  tree: "#1e6b3a",
  building: "#9a93a8",
  car: "#b83a4b",
  bus: "#d9a01e",
  metro: "#b9c0cf",
  bike: "#2f7fd0",
  wall: "#8a7f72",
  hut: "#8a5a33",
  campfire: "#6b4226",
  palm: "#3f9b4a",
  grassL: "#7cc455",
  grassM: "#4fa63f",
  grassH: "#2f8a3a",
};
const ORIGINAL_OBJ_DEF_H = {
  pole: 9, rock: 5, tree: 18, building: 24, car: 1.8, bus: 3.1, metro: 3.4, bike: 1.1,
  wall: 2.5, hut: 4.5, campfire: 0.5, palm: 9, grassL: 0.5, grassM: 1.2, grassH: 2.6,
};
const ORIGINAL_VEHICLE_SPEC = {
  car: { hx: 2.3, hy: 1, h: 1.8, cap: 8, speed: 18, turn: 7, label: "Carro", em: "dentro do carro", beam: 14 },
  bus: { hx: 6, hy: 1.3, h: 3.1, cap: 60, speed: 15, turn: 4, label: "Ônibus", em: "dentro do ônibus", beam: 18 },
  metro: { hx: 19.4, hy: 1.5, h: 3.4, cap: 99, speed: 22, turn: 2.2, label: "Metrô", em: "dentro do metrô", beam: 26 },
  bike: { hx: 1, hy: 0.35, h: 1.1, cap: 2, speed: 10, turn: 8, label: "Bicicleta", em: "na bicicleta", beam: 7, smoke: false, photo: true },
};
const ORIGINAL_BUILD_STATUS = {
  rect: "Retângulo: segure o botão esquerdo e arraste (fica alinhado com a sua tela) · Espaço + arrastar move a câmera.",
  circle: "Círculo: segure o botão esquerdo e arraste · Espaço + arrastar move a câmera.",
  triangle: "Triângulo: segure o botão esquerdo e arraste · Espaço + arrastar move a câmera.",
  pole: "Poste: clique no mapa para colocar.",
  rock: "Rocha: clique no mapa para colocar.",
  tree: "Árvore: clique no mapa para plantar.",
  building: "Prédio: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera.",
  car: "Carro: clique no mapa para colocar. Depois selecione tokens, clique no carro e dirija com WASD.",
  bus: "Ônibus: clique no mapa para colocar. Cabem muitos tokens; selecione-os, clique no ônibus e dirija com WASD.",
  metro: "Metrô (3 vagões): clique no mapa para colocar. Mesma mecânica do carro; a fumaça sai do último vagão.",
  bike: "Bicicleta: clique no mapa para colocar. Leva no máximo 2 tokens (mostra a foto de cada um).",
  wall: "Muro/Cerca: segure o botão esquerdo e arraste desenhando o caminho (vira um objeto só) · Espaço + arrastar move a câmera.",
  hut: "Cabana: clique no mapa para colocar.",
  campfire: "Fogueira: clique no mapa para acender (solta fumaça).",
  palm: "Palmeira: clique no mapa para plantar.",
  grassL: "Mato baixo: clique no mapa para colocar.",
  grassM: "Mato médio: clique no mapa para colocar.",
  grassH: "Mato alto: clique no mapa para colocar.",
};
const ORIGINAL_SHAPE_MODES = ["rect", "circle", "triangle", "building"];
const ORIGINAL_PATH_MODES = ["wall"];
const ORIGINAL_POINT_MODES = [
  "pole", "rock", "tree", "car", "bus", "metro", "bike", "hut", "campfire", "palm", "grassL", "grassM", "grassH",
];
const ORIGINAL_PROP_TYPES = ["pole", "rock", "tree", "building", "wall", "hut", "campfire", "palm", "grassL", "grassM", "grassH"];

/** Definição válida de teste (nunca registrada no singleton). */
const baseDef = (over = {}) => ({
  id: "teste-x",
  label: "Teste X",
  category: "natureza",
  color: "#123456",
  height: 3,
  geometry: "point",
  hint: "Teste X: clique no mapa para colocar.",
  ...over,
});
const vehicleDef = (over = {}) => baseDef({
  id: "teste-veiculo",
  label: "Teste Veículo",
  category: "veiculo",
  hx: 2, hy: 1, cap: 4, speed: 10, turn: 5, em: "dentro do teste", beam: 10,
  ...over,
});

// ---------------------------------------------------------------------------
// registro (num registro novo, para não poluir o singleton do jogo)
// ---------------------------------------------------------------------------

test("registro: register/get/list na ordem; get de inexistente é null", () => {
  const r = createRegistry();
  assert.equal(r.get("teste-x"), null);
  assert.deepEqual(r.list(), []);
  const a = r.register(baseDef());
  const b = r.register(baseDef({ id: "teste-y", label: "Teste Y" }));
  assert.equal(r.get("teste-x"), a);
  assert.deepEqual(r.list().map((d) => d.id), ["teste-x", "teste-y"]);
  assert.equal(r.get("teste-y"), b);
});

test("registro: listByCategory agrupa; categoria desconhecida lança", () => {
  const r = createRegistry();
  r.register(baseDef());
  r.register(vehicleDef());
  r.register(baseDef({ id: "teste-z", label: "Teste Z", category: "abrigo" }));
  assert.deepEqual(r.listByCategory("veiculo").map((d) => d.id), ["teste-veiculo"]);
  assert.deepEqual(r.listByCategory("abrigo").map((d) => d.id), ["teste-z"]);
  assert.deepEqual(r.listByCategory("forma"), []);
  assert.throws(() => r.listByCategory("inexistente"), /Categoria desconhecida: "inexistente"/);
  assert.throws(() => r.listByCategory("inexistente"), /forma, construcao, abrigo, veiculo, natureza, utilidade/);
});

test("registro: register rejeita id duplicado (e validateStructureDef acusa)", () => {
  const r = createRegistry();
  r.register(baseDef());
  assert.throws(() => r.register(baseDef()), /Estrutura inválida \(teste-x\): id: "teste-x" já está registrado\./);
  assert.ok(r.validateStructureDef(baseDef()).some((e) => e.includes("já está registrado")));
  assert.equal(r.list().length, 1);
});

test("registro: register congela a definição e guarda uma cópia", () => {
  const r = createRegistry();
  const def = baseDef();
  const stored = r.register(def);
  assert.ok(Object.isFrozen(stored));
  def.label = "Mudado depois";
  assert.equal(r.get("teste-x").label, "Teste X");
});

// ---------------------------------------------------------------------------
// validação
// ---------------------------------------------------------------------------

test("validação: definição válida (ponto, veículo e tenda) não tem erros", () => {
  const r = createRegistry();
  assert.deepEqual(r.validateStructureDef(baseDef()), []);
  assert.deepEqual(r.validateStructureDef(vehicleDef()), []);
  assert.deepEqual(r.validateStructureDef(tent), []);
  assert.deepEqual(r.validateStructureDef(baseDef({ id: "tenda-nova" })), []);
});

test("validação: definição inválida (não-objeto)", () => {
  const r = createRegistry();
  for (const bad of [null, undefined, "tent", 42, ["tent"]])
    assert.ok(r.validateStructureDef(bad).length >= 1, JSON.stringify(bad));
  assert.match(r.validateStructureDef(null)[0], /definição inválida/);
});

test("validação: id — ausente, maiúscula, espaço, underscore; kebab-case ok; legado ok", () => {
  const r = createRegistry();
  for (const [over, re] of [
    [{ id: undefined }, /id: .*obrigatório/],
    [{ id: "" }, /id: .*obrigatório/],
    [{ id: "Tenda" }, /id: .*kebab-case/],
    [{ id: "tenda nova" }, /id: .*kebab-case/],
    [{ id: "tenda_nova" }, /id: .*kebab-case/],
    [{ id: "1tenda" }, /id: .*kebab-case/],
  ]) {
    const errs = r.validateStructureDef(baseDef(over));
    assert.ok(errs.some((e) => re.test(e)), `${JSON.stringify(over)} -> ${errs}`);
  }
  assert.deepEqual(r.validateStructureDef(baseDef({ id: "tenda-nova" })), []);
  // ids históricos, anteriores à regra: continuam válidos
  for (const id of ["grassL", "grassM", "grassH"])
    assert.deepEqual(r.validateStructureDef(baseDef({ id })), [], id);
});

test("validação: label ausente/vazio", () => {
  const r = createRegistry();
  for (const label of [undefined, "", "   "])
    assert.ok(r.validateStructureDef(baseDef({ label })).some((e) => /label: /.test(e)));
});

test("validação: category ausente/desconhecida", () => {
  const r = createRegistry();
  assert.ok(r.validateStructureDef(baseDef({ category: undefined })).some((e) => /category: .*obrigatória/.test(e)));
  const errs = r.validateStructureDef(baseDef({ category: "magia" }));
  assert.ok(errs.some((e) => /category: "magia" desconhecida/.test(e)));
  assert.ok(errs.some((e) => /forma, construcao, abrigo, veiculo, natureza, utilidade/.test(e)));
  assert.deepEqual(CATEGORIES, ["forma", "construcao", "abrigo", "veiculo", "natureza", "utilidade"]);
});

test("validação: color ausente/inválida", () => {
  const r = createRegistry();
  for (const color of [undefined, "vermelho", "#fff", "#gggggg", "123456", "#12345"])
    assert.ok(r.validateStructureDef(baseDef({ color })).some((e) => /color: .*hexadecimal/.test(e)), color);
  assert.deepEqual(r.validateStructureDef(baseDef({ color: "#ABCDEF" })), []);
});

test("validação: height ausente/não-número/fora da faixa", () => {
  const r = createRegistry();
  for (const height of [undefined, "alto", NaN])
    assert.ok(r.validateStructureDef(baseDef({ height })).some((e) => /height: .*número/.test(e)), String(height));
  for (const height of [0.1, 0.49, 301, 1000])
    assert.ok(r.validateStructureDef(baseDef({ height })).some((e) => /height: .*fora da faixa 0.5–300/.test(e)), String(height));
  assert.deepEqual(r.validateStructureDef(baseDef({ height: 0.5 })), []);
  assert.deepEqual(r.validateStructureDef(baseDef({ height: 300 })), []);
});

test("validação: geometry ausente/desconhecida", () => {
  const r = createRegistry();
  assert.ok(r.validateStructureDef(baseDef({ geometry: undefined })).some((e) => /geometry: .*obrigatória/.test(e)));
  const errs = r.validateStructureDef(baseDef({ geometry: "voxel" }));
  assert.ok(errs.some((e) => /geometry: "voxel" desconhecida/.test(e)));
  assert.ok(errs.some((e) => /shape, path, point/.test(e)));
});

test("validação: hint ausente/vazia", () => {
  const r = createRegistry();
  for (const hint of [undefined, "", "  "])
    assert.ok(r.validateStructureDef(baseDef({ hint })).some((e) => /hint: /.test(e)));
});

test("validação: veículo sem cada campo obrigatório", () => {
  const r = createRegistry();
  for (const field of ["hx", "hy", "cap", "speed", "turn", "beam", "em"]) {
    const def = vehicleDef();
    delete def[field];
    const errs = r.validateStructureDef(def);
    assert.ok(errs.some((e) => e.startsWith(`${field}:`)), `${field} -> ${errs}`);
  }
  // cap precisa ser inteiro; números fora da faixa também falham
  assert.ok(r.validateStructureDef(vehicleDef({ cap: 2.5 })).some((e) => /cap: .*inteiro/.test(e)));
  assert.ok(r.validateStructureDef(vehicleDef({ cap: 0 })).some((e) => /cap: .*fora da faixa/.test(e)));
  assert.ok(r.validateStructureDef(vehicleDef({ speed: 0 })).some((e) => /speed: .*fora da faixa/.test(e)));
  assert.ok(r.validateStructureDef(vehicleDef({ beam: 101 })).some((e) => /beam: .*fora da faixa/.test(e)));
  // smoke/photo opcionais, mas booleanos quando presentes
  assert.ok(r.validateStructureDef(vehicleDef({ smoke: "não" })).some((e) => /smoke: /.test(e)));
  assert.deepEqual(r.validateStructureDef(vehicleDef({ smoke: false, photo: true })), []);
});

test("validação: campo de veículo em não-veículo é erro", () => {
  const r = createRegistry();
  for (const field of ["hx", "hy", "cap", "speed", "turn", "beam", "em"]) {
    const errs = r.validateStructureDef(baseDef({ [field]: field === "em" ? "dentro" : 1 }));
    assert.ok(errs.some((e) => e === `${field}: só vale para veículos (categoria "veiculo").`), `${field} -> ${errs}`);
  }
});

test("validação: register lança com a mensagem completa (campo + problema)", () => {
  const r = createRegistry();
  assert.throws(
    () => r.register(baseDef({ color: "azul", height: 999 })),
    /Estrutura inválida \(teste-x\): color: .*hexadecimal.*height: .*fora da faixa/,
  );
});

// ---------------------------------------------------------------------------
// índice do jogo (singleton): 18 tipos antigos + tenda
// ---------------------------------------------------------------------------

test("índice: 18 antigos + tenda + PR 20/29/30/31 + 21 do PR 59, na ordem original", () => {
  assert.deepEqual(list().map((d) => d.id), [...ORIGINAL_OBJ_TYPES, "tent", "loja", "sobrado", "quiosque", "ponto-de-onibus", "caixa-dagua", "armario-duas-portas", "carteira-escolar", "mesa", "janela", "casa-terrea", "galpao-industrial", "posto-de-gasolina", "igreja", "torre-de-vigia", "semaforo", "banco-publico", "lixeira", "orelhao", "hidrante", "barraca-de-rua", "cacamba-de-entulho", "vaso-de-planta", "totem-excentrico", "maquina-desconhecida", "monumento-impossivel", "escultura-absurda", "trator", "rolo-compressor", "caminhao", "caixa-de-correio", "padaria", "portal-interdimensional", "prateleira", "balcao-atendimento", "mesa-com-cadeiras", "cama", "sofa", "geladeira", "fogao", "estante-livros", "caixas-empilhadas", "barril", "troncos-fogueira", "container", "antena-parabolica", "muro-tijolos-portao", "sacos-lixo", "caminhao-comboio", "jipe-militar", "barricada-sacos-areia", "tenda-campanha", "caixa-municao", "moto"]);
  assert.deepEqual(get("tent"), tent); // register guarda uma cópia congelada
  assert.equal(get("tent").label, "Tenda");
  assert.equal(get("loja").label, "Loja");
  assert.equal(get("sobrado").label, "Sobrado");
  assert.equal(get("quiosque").label, "Quiosque");
  assert.equal(get("ponto-de-onibus").label, "Ponto de ônibus");
  assert.equal(get("caixa-dagua").label, "Caixa-d'água");
  assert.equal(get("armario-duas-portas").label, "Armário (2 portas)");
  assert.equal(get("carteira-escolar").label, "Carteira escolar");
  assert.equal(get("mesa").label, "Mesa");
  assert.equal(get("janela").label, "Janela");
  assert.equal(get("nave"), null);
  // o singleton já tem a tenda: validar a própria tenda nele acusa duplicata
  assert.ok(validateStructureDef(tent).some((e) => e.includes("já está registrado")));
});

test("índice: listByCategory no singleton", () => {
  assert.deepEqual(listByCategory("forma").map((d) => d.id), ["rect", "circle", "triangle"]);
  assert.deepEqual(listByCategory("construcao").map((d) => d.id), ["building", "wall", "loja", "sobrado", "quiosque", "casa-terrea", "galpao-industrial", "posto-de-gasolina", "igreja", "torre-de-vigia", "barraca-de-rua", "monumento-impossivel", "padaria", "container", "muro-tijolos-portao"]);
  assert.deepEqual(listByCategory("abrigo").map((d) => d.id), ["hut", "tent", "tenda-campanha"]);
  assert.deepEqual(listByCategory("veiculo").map((d) => d.id), ["car", "bus", "metro", "bike", "trator", "rolo-compressor", "caminhao", "caminhao-comboio", "jipe-militar", "moto"]);
  assert.deepEqual(listByCategory("natureza").map((d) => d.id), ["rock", "tree", "palm", "grassL", "grassM", "grassH", "troncos-fogueira"]);
  assert.deepEqual(listByCategory("utilidade").map((d) => d.id), ["pole", "campfire", "ponto-de-onibus", "caixa-dagua", "armario-duas-portas", "carteira-escolar", "mesa", "janela", "semaforo", "banco-publico", "lixeira", "orelhao", "hidrante", "cacamba-de-entulho", "vaso-de-planta", "totem-excentrico", "maquina-desconhecida", "escultura-absurda", "caixa-de-correio", "portal-interdimensional", "prateleira", "balcao-atendimento", "mesa-com-cadeiras", "cama", "sofa", "geladeira", "fogao", "estante-livros", "caixas-empilhadas", "barril", "antena-parabolica", "sacos-lixo", "barricada-sacos-areia", "caixa-municao"]);
});

// ---------------------------------------------------------------------------
// compatibilidade de specs.js com o original (PR 3)
// ---------------------------------------------------------------------------

test("specs: OBJ_TYPES — 18 primeiros idênticos ao original; 19º é a tenda; 20º–24º são do PR 20; 25º–28º são da PR 29; 29º–50º são da PR 30; 51º é o portal (PR 31); 52º–72º são do PR 59", () => {
  assert.deepEqual(OBJ_TYPES.slice(0, 18), ORIGINAL_OBJ_TYPES);
  assert.equal(OBJ_TYPES.length, 72); // PR 59
  assert.equal(OBJ_TYPES[18], "tent");
  assert.deepEqual(OBJ_TYPES.slice(19, 24), ["loja", "sobrado", "quiosque", "ponto-de-onibus", "caixa-dagua"]);
  assert.deepEqual(OBJ_TYPES.slice(24, 28), ["armario-duas-portas", "carteira-escolar", "mesa", "janela"]);
  assert.deepEqual(OBJ_TYPES.slice(28), [
    "casa-terrea", "galpao-industrial", "posto-de-gasolina", "igreja", "torre-de-vigia",
    "semaforo", "banco-publico", "lixeira", "orelhao", "hidrante", "barraca-de-rua",
    "cacamba-de-entulho", "vaso-de-planta", "totem-excentrico", "maquina-desconhecida",
    "monumento-impossivel", "escultura-absurda", "trator", "rolo-compressor", "caminhao",
    "caixa-de-correio", "padaria", "portal-interdimensional", "prateleira", "balcao-atendimento", "mesa-com-cadeiras", "cama", "sofa", "geladeira", "fogao", "estante-livros", "caixas-empilhadas", "barril", "troncos-fogueira", "container", "antena-parabolica", "muro-tijolos-portao", "sacos-lixo", "caminhao-comboio", "jipe-militar", "barricada-sacos-areia", "tenda-campanha", "caixa-municao", "moto",
  ]);
});

test("specs: OBJ_LABEL, OBJ_COLOR e OBJ_DEF_H idênticos ao original para os 18", () => {
  for (const id of ORIGINAL_OBJ_TYPES) {
    assert.equal(OBJ_LABEL[id], ORIGINAL_OBJ_LABEL[id], id);
    assert.equal(OBJ_COLOR[id], ORIGINAL_OBJ_COLOR[id], id);
  }
  for (const [id, h] of Object.entries(ORIGINAL_OBJ_DEF_H)) assert.equal(OBJ_DEF_H[id], h, id);
  assert.deepEqual(Object.keys(OBJ_DEF_H).sort(), [...Object.keys(ORIGINAL_OBJ_DEF_H), "tent", "loja", "sobrado", "quiosque", "ponto-de-onibus", "caixa-dagua", "armario-duas-portas", "carteira-escolar", "mesa", "janela", "casa-terrea", "galpao-industrial", "posto-de-gasolina", "igreja", "torre-de-vigia", "semaforo", "banco-publico", "lixeira", "orelhao", "hidrante", "barraca-de-rua", "cacamba-de-entulho", "vaso-de-planta", "totem-excentrico", "maquina-desconhecida", "monumento-impossivel", "escultura-absurda", "trator", "rolo-compressor", "caminhao", "caixa-de-correio", "padaria", "portal-interdimensional", "prateleira", "balcao-atendimento", "mesa-com-cadeiras", "cama", "sofa", "geladeira", "fogao", "estante-livros", "caixas-empilhadas", "barril", "troncos-fogueira", "container", "antena-parabolica", "muro-tijolos-portao", "sacos-lixo", "caminhao-comboio", "jipe-militar", "barricada-sacos-areia", "tenda-campanha", "caixa-municao", "moto"].sort());
  // formas livres não têm altura padrão (nascem do arrasto)
  assert.equal(OBJ_DEF_H.rect, undefined);
  assert.equal(OBJ_DEF_H.circle, undefined);
  assert.equal(OBJ_DEF_H.triangle, undefined);
  assert.equal(OBJ_DEF_H.tent, 2.6);
  // PR 20: alturas padrão das novas
  assert.equal(OBJ_DEF_H.loja, 5);
  assert.equal(OBJ_DEF_H.sobrado, 7);
  assert.equal(OBJ_DEF_H.quiosque, 3.2);
  assert.equal(OBJ_DEF_H["ponto-de-onibus"], 2.8);
  assert.equal(OBJ_DEF_H["caixa-dagua"], 6);
  // PR 20: rótulos e cores das novas
  assert.equal(OBJ_LABEL.loja, "Loja");
  assert.equal(OBJ_LABEL.sobrado, "Sobrado");
  assert.equal(OBJ_LABEL.quiosque, "Quiosque");
  assert.equal(OBJ_LABEL["ponto-de-onibus"], "Ponto de ônibus");
  assert.equal(OBJ_LABEL["caixa-dagua"], "Caixa-d'água");
  assert.equal(OBJ_COLOR.loja, "#c98f4e");
  assert.equal(OBJ_COLOR.sobrado, "#a89a7e");
  assert.equal(OBJ_COLOR.quiosque, "#6a8a7a");
  assert.equal(OBJ_COLOR["ponto-de-onibus"], "#3f7fb5");
  assert.equal(OBJ_COLOR["caixa-dagua"], "#33507a");
});

test("specs: SHAPE/PATH/POINT/PROP idênticos ao original (POINT e PROP ganham a tenda no fim; PR 20 acrescenta as 5; PR 30 acrescenta as 22)", () => {
  assert.deepEqual(SHAPE_MODES, [...ORIGINAL_SHAPE_MODES, "loja", "sobrado", "casa-terrea", "galpao-industrial", "posto-de-gasolina", "igreja"]);
  assert.deepEqual(PATH_MODES, ORIGINAL_PATH_MODES);
  assert.deepEqual(POINT_MODES.slice(0, 13), ORIGINAL_POINT_MODES);
  assert.deepEqual(POINT_MODES, [...ORIGINAL_POINT_MODES, "tent", "quiosque", "ponto-de-onibus", "caixa-dagua", "armario-duas-portas", "carteira-escolar", "mesa", "janela", "torre-de-vigia", "semaforo", "banco-publico", "lixeira", "orelhao", "hidrante", "barraca-de-rua", "cacamba-de-entulho", "vaso-de-planta", "totem-excentrico", "maquina-desconhecida", "monumento-impossivel", "escultura-absurda", "trator", "rolo-compressor", "caminhao", "caixa-de-correio", "padaria", "portal-interdimensional", "prateleira", "balcao-atendimento", "mesa-com-cadeiras", "cama", "sofa", "geladeira", "fogao", "estante-livros", "caixas-empilhadas", "barril", "troncos-fogueira", "container", "antena-parabolica", "muro-tijolos-portao", "sacos-lixo", "caminhao-comboio", "jipe-militar", "barricada-sacos-areia", "tenda-campanha", "caixa-municao", "moto"]);
  assert.deepEqual(PROP_TYPES.slice(0, 11), ORIGINAL_PROP_TYPES);
  assert.deepEqual(PROP_TYPES, [...ORIGINAL_PROP_TYPES, "tent", "loja", "sobrado", "quiosque", "ponto-de-onibus", "caixa-dagua", "armario-duas-portas", "carteira-escolar", "mesa", "janela", "casa-terrea", "galpao-industrial", "posto-de-gasolina", "igreja", "torre-de-vigia", "semaforo", "banco-publico", "lixeira", "orelhao", "hidrante", "barraca-de-rua", "cacamba-de-entulho", "vaso-de-planta", "totem-excentrico", "maquina-desconhecida", "monumento-impossivel", "escultura-absurda", "caixa-de-correio", "padaria", "portal-interdimensional", "prateleira", "balcao-atendimento", "mesa-com-cadeiras", "cama", "sofa", "geladeira", "fogao", "estante-livros", "caixas-empilhadas", "barril", "troncos-fogueira", "container", "antena-parabolica", "muro-tijolos-portao", "sacos-lixo", "barricada-sacos-areia", "tenda-campanha", "caixa-municao"]);
});

test("specs: VEHICLE_SPEC idêntico ao original", () => {
  // PR 30: VEHICLE_SPEC ganha os 3 veículos novos — os 4
  // originais continuam byte a byte iguais (ver
  // tests/entities.test.mjs e tests/pr30-structures.test.mjs
  // para os novos).
  for (const [id, spec] of Object.entries(ORIGINAL_VEHICLE_SPEC)) assert.deepEqual(VEHICLE_SPEC[id], spec, id);
});

test("specs: BUILD_STATUS — select/erase + 18 dicas idênticas; tenda tem dica", () => {
  assert.equal(
    BUILD_STATUS.select,
    "Selecionar: clique numa estrutura, arraste para mover · Shift/Ctrl + clique soma várias · Shift + arrastar faz caixa · Ctrl+D duplica · R gira · Delete apaga · Espaço + arrastar move a câmera.",
  );
  assert.equal(BUILD_STATUS.erase, "Limpar: clique na estrutura que quer apagar.");
  for (const [id, hint] of Object.entries(ORIGINAL_BUILD_STATUS)) assert.equal(BUILD_STATUS[id], hint, id);
  assert.equal(BUILD_STATUS.tent, "Tenda: clique no mapa para colocar.");
  // PR 20: dicas das novas
  assert.equal(BUILD_STATUS.loja, "Loja: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera.");
  assert.equal(BUILD_STATUS.sobrado, "Sobrado: segure o botão esquerdo e arraste a base · Espaço + arrastar move a câmera.");
  assert.equal(BUILD_STATUS.quiosque, "Quiosque: clique no mapa para colocar.");
  assert.equal(BUILD_STATUS["ponto-de-onibus"], "Ponto de ônibus: clique no mapa para colocar.");
  assert.equal(BUILD_STATUS["caixa-dagua"], "Caixa-d'água: clique no mapa para colocar.");
});

test("specs: isVehicle e constantes inalterados", () => {
  assert.equal(isVehicle({ type: "car" }), true);
  assert.equal(isVehicle({ type: "bus" }), true);
  assert.equal(isVehicle({ type: "metro" }), true);
  assert.equal(isVehicle({ type: "bike" }), true);
  assert.equal(isVehicle({ type: "tent" }), false);
  assert.equal(isVehicle({ type: "hut" }), false);
  assert.equal(isVehicle({ type: "loja" }), false);
  assert.equal(isVehicle({ type: "sobrado" }), false);
  assert.equal(isVehicle({ type: "quiosque" }), false);
  assert.equal(isVehicle({ type: "ponto-de-onibus" }), false);
  assert.equal(isVehicle({ type: "caixa-dagua" }), false);
  assert.equal(isVehicle({ type: "rect" }), false);
  assert.equal(isVehicle({ type: "nave" }), false);
  assert.equal(isVehicle(null), false);
  assert.equal(MAX_OBJECTS, 3000); // PR 58
  assert.equal(MIN_HALF, 0.75);
  assert.equal(POLE_TRIGGER_M, 100);
  assert.equal(POLE_LIGHT_FACTOR, 3.3);
  assert.equal(HL_ON, "#fff7c2");
  assert.equal(TL_ON, "#ff3b3b");
  assert.equal(LAMP_ON, "#fff1b0");
  assert.equal(GHOST_TIERS.join(","), "20,40,60,80");
});

// ---------------------------------------------------------------------------
// tenda na UI de construção — sem tocar em build.js
// ---------------------------------------------------------------------------

test("tenda: aparece na lista que build.js lê", () => {
  // É exatamente isto que build.js consulta: POINT_MODES para o
  // clique, OBJ_LABEL para o nome, BUILD_STATUS para a dica,
  // OBJ_DEF_H/OBJ_COLOR para o objeto criado.
  assert.ok(POINT_MODES.includes("tent"));
  assert.equal(OBJ_LABEL.tent, "Tenda");
  assert.equal(BUILD_STATUS.tent, "Tenda: clique no mapa para colocar.");
  assert.equal(OBJ_DEF_H.tent, 2.6);
  assert.equal(OBJ_COLOR.tent, "#b59a6a");
});

test("tenda: setDrawMode + clique colocam a tenda no mapa (build.js real)", () => {
  const ctx = makeCtx();
  const { state, build } = ctx;
  build.setDrawMode("tent");
  assert.equal(state.drawMode, "tent");
  assert.equal(ctx.calls.status.at(-1), BUILD_STATUS.tent);
  build.handleBuildClick(mapEvent({ lngLat: { lng: -46.62, lat: -23.6575 } }));
  assert.equal(state.drawings.length, 1);
  const t = state.drawings[0];
  assert.equal(t.type, "tent");
  assert.equal(t.height, 2.6);
  assert.equal(t.color, "#b59a6a");
  assert.equal(t.hx, 4);
  assert.equal(t.hy, 4);
  assert.equal(state.selectedObjectId, t.id); // placePointObject seleciona
  assert.ok(ctx.calls.persist >= 1);
});

test("tenda: placePointObject direto, sanitizeObject e objectParts (objects.js real)", () => {
  const ctx = makeCtx();
  ctx.build.placePointObject("tent", { lng: -46.62, lat: -23.6575 });
  assert.equal(ctx.state.drawings[0].type, "tent");
  const s = sanitizeObject({ type: "tent", cx: -46.62, cy: -23.65, hx: 4, hy: 4 }, 0);
  assert.equal(s.height, 2.6);
  assert.equal(s.color, "#b59a6a");
  assert.equal(s.alpha, 0);
  const parts = objectParts(s);
  assert.equal(parts.length, 11); // PR 31: geometria própria (lona do chão + 4 pernas + pirâmide em 3 degraus + faixa + topo + entrada), não mais o cilindro genérico
  assert.ok(parts.some((p) => p.height === 2.6), "topo da tenda chega a H");
  assert.ok(parts.some((p) => p.color === "#b59a6a"), "lona na cor do registro");
});

test("tenda: botão estático no mapa3d.html (ícone + data-draw)", () => {
  // O botão é 1 linha de HTML no delta do PR 14 (mesma linha vai no
  // delta do PR 15, para o merge sequencial não perdê-la). Sem ele a
  // tenda existiria no registro mas não seria clicável no painel.
  const html = readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "mapa3d.html"),
    "utf-8",
  );
  assert.ok(html.includes('data-draw="tent"'), "falta o botão data-draw=tent");
  assert.ok(html.includes('id="i-tent"'), "falta o símbolo #i-tent no sprite");
  assert.ok(html.includes(">Tenda</span>"), "falta o rótulo Tenda no botão");
});
