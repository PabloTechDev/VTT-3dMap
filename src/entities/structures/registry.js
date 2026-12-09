/**
 * Xandre — src/entities/structures/registry.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Registro central das estruturas do mapa. Antes deste PR, os
 * tipos viviam em listas planas paralelas em
 * `src/entities/specs.js` (OBJ_TYPES, OBJ_LABEL, OBJ_COLOR,
 * OBJ_DEF_H, BUILD_STATUS, VEHICLE_SPEC, SHAPE_MODES,
 * PATH_MODES, POINT_MODES, PROP_TYPES) — adicionar um tipo
 * exigia editar várias listas, e era fácil esquecer uma.
 *
 * Agora cada tipo vive num arquivo próprio
 * (`src/entities/structures/<id>.js`) e é registrado aqui
 * (ver `index.js`). `src/entities/specs.js` DERIVA os exports
 * antigos deste registro, então nada que os consumia precisou
 * mudar — e uma estrutura nova aparece na UI de construção
 * sozinha, sem tocar em `build.js`.
 *
 * Padrão do projeto: factory com estado próprio
 * (`createRegistry()`), como `createStore()` (PR 1). O
 * singleton `registry` é o registro do jogo; os testes usam
 * `createRegistry()` para registrar sem poluir o singleton.
 */

"use strict";

/**
 * Categorias conhecidas. A categoria decide o que é
 * obrigatório na definição e de onde a estrutura sai em
 * `specs.js` (ex.: `PROP_TYPES` são todas as categorias
 * menos "forma" e "veiculo"; `VEHICLE_SPEC` é só "veiculo").
 */
export const CATEGORIES = ["forma", "construcao", "abrigo", "veiculo", "natureza", "utilidade"];

/** Geometrias conhecidas: "shape" (arrastar), "path" (caminho livre), "point" (clique). */
export const GEOMETRIES = ["shape", "path", "point"];

/**
 * Ids históricos, anteriores à regra do kebab-case, mantidos
 * para não quebrar saves antigos. Ids NOVOS devem ser
 * kebab-case — o validador recusa o resto.
 */
export const LEGACY_IDS = new Set(["grassL", "grassM", "grassH"]);

const ID_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
// Campos que só fazem sentido para veículos.
const VEHICLE_FIELDS = ["hx", "hy", "cap", "speed", "turn", "beam", "em"];
// Faixas iguais aos clamps do original (`sanitizeObject`, PR 3).
const HEIGHT_MIN = 0.5;
const HEIGHT_MAX = 300;

/**
 * Formato padrão de uma definição de estrutura.
 *
 * @typedef {Object} StructureDef
 * @property {string} id - id único, kebab-case (ex.: "tent").
 * @property {string} label - rótulo na UI (ex.: "Tenda").
 * @property {string} category - uma de CATEGORIES.
 * @property {string} color - cor hexadecimal "#rrggbb".
 * @property {number} height - altura padrão em metros (0.5–300).
 * @property {string} geometry - "shape" | "path" | "point".
 * @property {string} hint - dica da barra de status ao construir.
 * @property {number} [hx] - veículos: meia-medida no comprimento (m).
 * @property {number} [hy] - veículos: meia-medida na largura (m).
 * @property {number} [cap] - veículos: passageiros (inteiro).
 * @property {number} [speed] - veículos: velocidade (m/s).
 * @property {number} [turn] - veículos: giro (rad/s).
 * @property {number} [beam] - veículos: alcance do farol (m).
 * @property {string} [em] - veículos: "dentro do carro", "na bicicleta"...
 * @property {boolean} [smoke] - veículos: false desliga a fumaça.
 * @property {boolean} [photo] - veículos: true mostra a foto dos passageiros.
 */

export function createRegistry() {
  const byId = new Map();

  /**
   * Valida uma definição e devolve a lista de erros (vazia =
   * válida). Cada erro diz o campo e o problema, ex.:
   * `color: "#zzz" não é uma cor hexadecimal válida (...)`.
   * O id duplicado é verificado contra ESTE registro.
   */
  function validateStructureDef(def) {
    if (!def || typeof def !== "object" || Array.isArray(def))
      return ["definição inválida: esperado um objeto com id, label, category, color, height, geometry e hint."];
    const errors = [];
    const err = (field, problem) => errors.push(`${field}: ${problem}`);

    if (typeof def.id !== "string" || !def.id)
      err("id", "obrigatório e deve ser uma string não vazia.");
    else if (!ID_RE.test(def.id) && !LEGACY_IDS.has(def.id))
      err("id", `"${def.id}" deve ser kebab-case (minúsculas, com hífens): ex. "tenda".`);
    else if (byId.has(def.id))
      err("id", `"${def.id}" já está registrado.`);

    if (typeof def.label !== "string" || !def.label.trim())
      err("label", "obrigatório e deve ser um texto não vazio.");

    if (typeof def.category !== "string" || !def.category)
      err("category", "obrigatória.");
    else if (!CATEGORIES.includes(def.category))
      err("category", `"${def.category}" desconhecida; use uma de: ${CATEGORIES.join(", ")}.`);

    if (typeof def.color !== "string" || !COLOR_RE.test(def.color))
      err("color", `"${def.color}" não é uma cor hexadecimal válida (ex.: "#b59a6a").`);

    if (!Number.isFinite(def.height))
      err("height", "obrigatória e deve ser um número.");
    else if (def.height < HEIGHT_MIN || def.height > HEIGHT_MAX)
      err("height", `${def.height} fora da faixa ${HEIGHT_MIN}–${HEIGHT_MAX} m.`);

    if (typeof def.geometry !== "string" || !def.geometry)
      err("geometry", "obrigatória.");
    else if (!GEOMETRIES.includes(def.geometry))
      err("geometry", `"${def.geometry}" desconhecida; use uma de: ${GEOMETRIES.join(", ")}.`);

    if (typeof def.hint !== "string" || !def.hint.trim())
      err("hint", "obrigatória e deve ser um texto não vazio (é a dica da barra de status).");

    if (def.category === "veiculo") {
      const num = (field, min, max) => {
        if (!Number.isFinite(def[field]))
          err(field, "obrigatório para veículos e deve ser um número.");
        else if (def[field] < min || def[field] > max)
          err(field, `${def[field]} fora da faixa ${min}–${max}.`);
      };
      num("hx", 0.1, 50);
      num("hy", 0.1, 50);
      if (!Number.isInteger(def.cap))
        err("cap", "obrigatório para veículos e deve ser um número inteiro.");
      else if (def.cap < 1 || def.cap > 200)
        err("cap", `${def.cap} fora da faixa 1–200.`);
      num("speed", 1, 60);
      num("turn", 0.1, 20);
      num("beam", 1, 100);
      if (typeof def.em !== "string" || !def.em.trim())
        err("em", `obrigatório para veículos (ex.: "dentro do carro").`);
      if (def.smoke !== undefined && typeof def.smoke !== "boolean")
        err("smoke", "deve ser true/false.");
      if (def.photo !== undefined && typeof def.photo !== "boolean")
        err("photo", "deve ser true/false.");
    } else {
      for (const f of VEHICLE_FIELDS)
        if (def[f] !== undefined)
          err(f, `só vale para veículos (categoria "veiculo").`);
    }
    return errors;
  }

  /** Registra uma definição válida (lança Error se inválida) e devolve uma cópia congelada dela. */
  function register(def) {
    const errors = validateStructureDef(def);
    if (errors.length)
      throw new Error(`Estrutura inválida (${def && def.id ? def.id : "?"}): ${errors.join(" ")}`);
    const frozen = Object.freeze({ ...def });
    byId.set(frozen.id, frozen);
    return frozen;
  }

  /** A definição com este id, ou null se não existe. */
  function get(id) {
    return byId.get(id) || null;
  }

  /** Todas as definições, na ordem de registro. */
  function list() {
    return [...byId.values()];
  }

  /** Definições de uma categoria, na ordem de registro. Categoria desconhecida lança Error. */
  function listByCategory(category) {
    if (!CATEGORIES.includes(category))
      throw new Error(`Categoria desconhecida: "${category}"; use uma de: ${CATEGORIES.join(", ")}.`);
    return list().filter((d) => d.category === category);
  }

  return { register, get, list, listByCategory, validateStructureDef };
}

/** O registro do jogo — populado por `src/entities/structures/index.js`. */
export const registry = createRegistry();
export const register = registry.register;
export const get = registry.get;
export const list = registry.list;
export const listByCategory = registry.listByCategory;
export const validateStructureDef = registry.validateStructureDef;
