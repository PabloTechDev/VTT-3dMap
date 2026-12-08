/**
 * Xandre — src/entities/specs.js
 * PR 3 (Entidades: estruturas, postes e veículos)
 *
 * Constantes e especificações da seção 5a de `mapa3d.js`
 * (linhas 918–1019), copiadas VERBATIM.
 *
 * MAX_OBJECTS = 800 agora é REAL, não só referência: a partir
 * deste PR, `createStore()` do PR 1 pode recebê-lo como
 * `deps.maxObjects` (ver `docs/PR3.md` e o teste de integração
 * em `tests/entities.test.mjs`). Antes ele vivia em
 * `src/config/constants.js` só como valor documentado; aqui ele
 * mora junto com as estruturas, que é onde o original o usava.
 * Os dois exports têm o mesmo valor (800) — não há segunda
 * fonte de verdade divergente, só o mesmo número nos dois
 * lugares, como no original (que o definia uma única vez).
 *
 * `poleRuntime` (id -> { on, next }, o pisca dos postes) é
 * runtime e NUNCA vai para o save. Ele é criado por
 * `createPoleRuntime()` em `poles.js`, não aqui.
 */

"use strict";

export const OBJ_TYPES = [
  "rect", "circle", "triangle", "pole", "rock", "tree", "building", "car",
  "bus", "metro", "bike", "wall", "hut", "campfire", "palm", "grassL", "grassM", "grassH",
];
export const SHAPE_MODES = ["rect", "circle", "triangle", "building"];
export const PATH_MODES = ["wall"]; // muro/cerca: desenhado à mão livre, vira UM objeto
export const POINT_MODES = [
  "pole", "rock", "tree", "car", "bus", "metro", "bike", "hut", "campfire", "palm", "grassL", "grassM", "grassH",
];
export const PROP_TYPES = ["pole", "rock", "tree", "building", "wall", "hut", "campfire", "palm", "grassL", "grassM", "grassH"];
// Veículos (mesma mecânica: embarcar, dirigir com WASD, câmera 3ª pessoa, faróis, defeito).
// hx/hy = meias-medidas (m); h = altura; cap = passageiros; speed (m/s); turn (rad/s).
export const VEHICLE_SPEC = {
  car: { hx: 2.3, hy: 1, h: 1.8, cap: 8, speed: 18, turn: 7, label: "Carro", em: "dentro do carro", beam: 14 },
  bus: { hx: 6, hy: 1.3, h: 3.1, cap: 60, speed: 15, turn: 4, label: "Ônibus", em: "dentro do ônibus", beam: 18 },
  metro: { hx: 19.4, hy: 1.5, h: 3.4, cap: 99, speed: 22, turn: 2.2, label: "Metrô", em: "dentro do metrô", beam: 26 },
  bike: { hx: 1, hy: 0.35, h: 1.1, cap: 2, speed: 10, turn: 8, label: "Bicicleta", em: "na bicicleta", beam: 7, smoke: false, photo: true },
};

export const isVehicle = (d) => !!d && !!VEHICLE_SPEC[d.type];

export const OBJ_LABEL = {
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
export const OBJ_COLOR = {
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
export const OBJ_DEF_H = {
  pole: 9, rock: 5, tree: 18, building: 24, car: 1.8, bus: 3.1, metro: 3.4, bike: 1.1,
  wall: 2.5, hut: 4.5, campfire: 0.5, palm: 9, grassL: 0.5, grassM: 1.2, grassH: 2.6,
};
export const GHOST_TIERS = [20, 40, 60, 80]; // % de transparência (0 = sólido, camada normal)
export const BUILD_STATUS = {
  select:
    "Selecionar: clique numa estrutura, arraste para mover · Shift/Ctrl + clique soma várias · Shift + arrastar faz caixa · Ctrl+D duplica · R gira · Delete apaga · Espaço + arrastar move a câmera.",
  erase: "Limpar: clique na estrutura que quer apagar.",
  rect: "Retângulo: segure o botão esquerdo e arraste (fica alinhado com a sua tela) · Espaço + arrastar move a câmera.",
  circle: "Círculo: segure o botão esquerdo e arraste · Espaço + arrastar move a câmera.",
  triangle:
    "Triângulo: segure o botão esquerdo e arraste · Espaço + arrastar move a câmera.",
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
export const MIN_HALF = 0.75; // metros
export const MAX_OBJECTS = 800;
export const POLE_TRIGGER_M = 100; // jogador a até 100 m enxerga o que o poste ilumina
export const POLE_LIGHT_FACTOR = 3.3; // raio iluminado = altura × 3,3 (poste de 9 m → ~30 m)
export const HL_ON = "#fff7c2"; // farol aceso
export const HL_OFF = "#b8b4a4"; // farol apagado
export const TL_ON = "#ff3b3b"; // lanterna traseira acesa
export const TL_OFF = "#7a2a2e";
export const LAMP_ON = "#fff1b0";
export const LAMP_OFF = "#3b3b46";
export const WHEEL_R = 68;
export const PICK_LAYERS = ["drawings-3d", "props-3d", "sway-3d", "cars-3d", "lamps-3d", ...GHOST_TIERS.map((a) => `ghost-${a}`)];

export default VEHICLE_SPEC;
