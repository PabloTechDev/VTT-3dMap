/**
 * Xandre — src/entities/specs.js
 * PR 3 (Entidades: estruturas, postes e veículos)
 * PR 14 (Frente A — o registro de estruturas vira a fonte única de verdade)
 *
 * Constantes e especificações da seção 5a de `mapa3d.js`
 * (linhas 918–1019), copiadas VERBATIM no PR 3.
 *
 * PR 14: os valores que antes viviam aqui em listas planas
 * paralelas (OBJ_TYPES, OBJ_LABEL, OBJ_COLOR, OBJ_DEF_H,
 * BUILD_STATUS, VEHICLE_SPEC, SHAPE_MODES, PATH_MODES,
 * POINT_MODES, PROP_TYPES) agora são DERIVADOS do registro
 * central (`src/entities/structures/registry.js`, populado
 * por `src/entities/structures/index.js` — importado abaixo
 * pelo efeito colateral, para o registro existir antes de
 * qualquer derivação). Os exports continuam os mesmos —
 * mesmos nomes, mesmos valores para os 18 tipos originais —
 * só a origem mudou: uma estrutura nova registrada em
 * `structures/` (ex.: a tenda) aparece aqui automaticamente,
 * sem tocar neste arquivo. Nada que consome estes exports
 * (`objects.js`, `build.js`, `vehicles.js`, `gizmo.js`…)
 * precisou mudar.
 *
 * Regras da derivação (ver `structures/registry.js`):
 * - OBJ_TYPES: ids na ordem de registro (18 originais + tenda).
 * - SHAPE/PATH/POINT_MODES: por geometria ("shape"/"path"/"point").
 * - PROP_TYPES: todas as categorias menos "forma" e "veiculo"
 *   (formas livres vão para a camada de desenho; veículos, para
 *   a de carros — o resto é prop).
 * - OBJ_DEF_H: altura padrão de cada tipo, menos a categoria
 *   "forma" (retângulo/círculo/triângulo tiram a altura do
 *   arrasto; o padrão 12 continua em `makeShape`/`sanitizeObject`).
 * - BUILD_STATUS: "select"/"erase" continuam literais aqui
 *   (são modos, não estruturas); o resto vem do `hint` de cada
 *   definição. VEHICLE_SPEC vem dos campos de veículo da
 *   definição (`h` é o `height`).
 *
 * MAX_OBJECTS (PR 58: 3.000; era 800) é REAL, não só referência: a partir
 * do PR 3, `createStore()` do PR 1 pode recebê-lo como
 * `deps.maxObjects` (ver `docs/PR3.md` e o teste de integração
 * em `tests/entities.test.mjs`). Antes ele vivia em
 * `src/config/constants.js` só como valor documentado; aqui ele
 * mora junto com as estruturas, que é onde o original o usava.
 * Os dois exports têm o mesmo valor (3.000) — não há segunda
 * fonte de verdade divergente, só o mesmo número nos dois
 * lugares, como no original (que o definia uma única vez).
 *
 * `poleRuntime` (id -> { on, next }, o pisca dos postes) é
 * runtime e NUNCA vai para o save. Ele é criado por
 * `createPoleRuntime()` em `poles.js`, não aqui.
 */

"use strict";

import "./structures/index.js"; // registra as estruturas antes de derivar
import { list, get as getStructure } from "./structures/registry.js";

const ALL = list(); // ordem de registro = 18 tipos originais + tenda

export const OBJ_TYPES = ALL.map((d) => d.id);
export const SHAPE_MODES = ALL.filter((d) => d.geometry === "shape").map((d) => d.id);
export const PATH_MODES = ALL.filter((d) => d.geometry === "path").map((d) => d.id); // muro/cerca: desenhado à mão livre, vira UM objeto
export const POINT_MODES = ALL.filter((d) => d.geometry === "point").map((d) => d.id);
export const PROP_TYPES = ALL.filter((d) => d.category !== "forma" && d.category !== "veiculo").map((d) => d.id);
// Veículos (mesma mecânica: embarcar, dirigir com WASD, câmera 3ª pessoa, faróis, defeito).
// hx/hy = meias-medidas (m); h = altura; cap = passageiros; speed (m/s); turn (rad/s).
export const VEHICLE_SPEC = Object.fromEntries(
  ALL.filter((d) => d.category === "veiculo").map((d) => [
    d.id,
    {
      hx: d.hx,
      hy: d.hy,
      h: d.height,
      cap: d.cap,
      speed: d.speed,
      turn: d.turn,
      label: d.label,
      em: d.em,
      beam: d.beam,
      ...(d.smoke !== undefined ? { smoke: d.smoke } : {}),
      ...(d.photo !== undefined ? { photo: d.photo } : {}),
    },
  ]),
);

export const isVehicle = (d) => !!d && getStructure(d.type)?.category === "veiculo";
/** PR 46: escala editável do veículo (mesma faixa do token-imagem). */
export const VEHICLE_SCALE_MIN = 0.4;
export const VEHICLE_SCALE_MAX = 3;
export const vehicleScale = (d) => {
  // PR 51: `scale: null` (save antigo) é ausência, não 0 —
  // Number(null) === 0 encolhia o veículo para 0,4× no load.
  const raw = d && d.scale;
  const s = raw === null || raw === undefined || raw === "" ? NaN : Number(raw);
  return Number.isFinite(s) ? Math.min(VEHICLE_SCALE_MAX, Math.max(VEHICLE_SCALE_MIN, s)) : 1;
};
/** Aplica a escala derivando hx/hy/height do spec (fonte única). */
export function setVehicleScale(d, scale) {
  const vs = VEHICLE_SPEC[d && d.type];
  if (!vs) return d;
  d.scale = vehicleScale({ scale });
  d.hx = vs.hx * d.scale;
  d.hy = vs.hy * d.scale;
  d.height = vs.h * d.scale;
  return d;
}

/** Portal interdimensional (PR 31): área de ocupação compartilhada de tokens, sem cap. */
export const isPortal = (d) => !!d && d.type === "portal-interdimensional";

export const OBJ_LABEL = Object.fromEntries(ALL.map((d) => [d.id, d.label]));
export const OBJ_CATEGORY = Object.fromEntries(ALL.map((d) => [d.id, d.category]));
export const OBJ_COLOR = Object.fromEntries(ALL.map((d) => [d.id, d.color]));
export const OBJ_DEF_H = Object.fromEntries(
  ALL.filter((d) => d.category !== "forma").map((d) => [d.id, d.height]),
);
export const GHOST_TIERS = [20, 40, 60, 80]; // % de transparência (0 = sólido, camada normal)
// PR 27 (item 5): dentro de um interior, o pai OPACO é renderizado
// como fantasma neste tier (opacidade 1 - 80/100 = 0,2) para o
// telhado não ocluir os filhos no depth buffer compartilhado das
// fill-extrusions — ver `src/entities/drawings.js`. Tem de ser um
// dos GHOST_TIERS (é o nível mais transparente que existe).
export const INTERIOR_PARENT_GHOST_TIER = 80;
export const BUILD_STATUS = {
  select:
    "Selecionar: clique numa estrutura, arraste para mover · Shift/Ctrl + clique soma várias · Shift + arrastar faz caixa · Ctrl+D duplica · R gira · Delete apaga · Espaço + arrastar move a câmera.",
  erase: "Limpar: clique na estrutura que quer apagar.",
  ...Object.fromEntries(ALL.map((d) => [d.id, d.hint])),
};
export const MIN_HALF = 0.75; // metros
// PR 58: 800 → 3.000 (Pablo vai preencher o mapa quase inteiro).
// Conta pais + filhos de interior, como sempre. Medição e
// limites em docs/PR58.md.
export const MAX_OBJECTS = 3000;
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
