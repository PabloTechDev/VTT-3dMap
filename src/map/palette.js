/**
 * Xandre — src/map/palette.js
 * PR 46 (cores do mapa mais vivas + editor de cores + paletas bizarras)
 *
 * Fonte única das cores do TERRENO (chão, grama, mata, água,
 * ruas, área urbana e prédios do estilo base). Antes os valores
 * viviam espalhados em `map.js` (`GROUND_FILL`, ruas, prédios,
 * manchas) e em `wind.js` (fundo de dia) — e o Pablo achou o
 * conjunto monótono. Agora:
 *
 * - `DEFAULT_MAP_COLORS`: a paleta padrão NOVA, bem mais viva
 *   (saturação alta, contraste entre grama/mata/água/rua), sem
 *   mexer na interface preto-e-branco.
 * - `MAP_PALETTES`: presets completos. O primeiro é o normal
 *   vivo; os demais são as "paletas bizarras" (Morioh, era
 *   antiga, futuro dourado, noite neon) que trocam TODAS as
 *   cores do mapa de uma vez — a preparação da feature de
 *   paleta por dimensão/era: no futuro, uma dimensão guarda o
 *   id de um preset (ou um conjunto próprio) e aplica com
 *   `applyMapPalette` (`map.js`), sem sistema de dimensões agora.
 * - O estado guarda `mapPalette` (id do preset ou "custom") e
 *   `mapColors` (o conjunto vigente, editável cor a cor no
 *   painel "Mapa e iluminação"). Editar uma cor vira "custom";
 *   aplicar preset substitui o conjunto inteiro; restaurar
 *   volta ao padrão vivo. Tudo em `settings` do save — persiste
 *   e sincroniza para os jogadores pelo mesmo caminho das
 *   outras configurações do mapa (luz, rótulos…).
 *
 * Módulo puro: sem mapa, sem DOM — testável em Node.
 */

"use strict";

/** Chaves editáveis, na ordem do editor (rótulo do painel). */
export const MAP_COLOR_KEYS = [
  ["ground", "Chão / fundo"],
  ["grass", "Grama e parques"],
  ["forest", "Mata e árvores"],
  ["water", "Água"],
  ["road", "Ruas"],
  ["avenue", "Avenidas"],
  ["urban", "Área urbana"],
  ["building", "Prédios"],
];

const HEX = /^#[0-9a-fA-F]{6}$/;
export const isHexColor = (v) => typeof v === "string" && HEX.test(v);

/**
 * Paleta padrão (PR 46): muito mais viva que a anterior
 * (fundo #ece3cc, grama #a6dc74, água #58b8e8, ruas brancas…).
 * Verde de grama saturado, mata profunda, água turquesa,
 * avenidas âmbar e área urbana quente — leitura de gameplay
 * preservada (rua clara sobre chão quente, água inconfundível).
 */
export const DEFAULT_MAP_COLORS = {
  ground: "#f2d492",
  grass: "#7ed321",
  forest: "#2e9e4f",
  water: "#12b5e5",
  road: "#fff6e0",
  avenue: "#ffb020",
  urban: "#f7c873",
  building: "#e8a87c",
};

/** Presets completos (normal + bizarras). Cada um tem as 8 chaves. */
export const MAP_PALETTES = [
  {
    id: "normal",
    label: "Diadema viva",
    colors: { ...DEFAULT_MAP_COLORS },
  },
  {
    id: "morioh",
    label: "Morioh bizarro",
    colors: {
      ground: "#ffe3f1",
      grass: "#3ee6c4",
      forest: "#7b5cff",
      water: "#ff5ca8",
      road: "#fff3b0",
      avenue: "#ff8a00",
      urban: "#ffc7e3",
      building: "#b388ff",
    },
  },
  {
    id: "antiga",
    label: "Era antiga (sépia)",
    colors: {
      ground: "#d9b380",
      grass: "#a8a04c",
      forest: "#6b7a3a",
      water: "#7fa8a0",
      road: "#e8d9b0",
      avenue: "#c98f3d",
      urban: "#cfa06a",
      building: "#a9744f",
    },
  },
  {
    id: "dourada",
    label: "Diadema dourada (futuro)",
    colors: {
      ground: "#ffe9a8",
      grass: "#b8e62e",
      forest: "#3fae6a",
      water: "#ffd700",
      road: "#ffffff",
      avenue: "#ff9500",
      urban: "#ffdf80",
      building: "#f5c542",
    },
  },
  {
    id: "neon",
    label: "Noite neon",
    colors: {
      ground: "#141433",
      grass: "#0f5f4d",
      forest: "#123f7b",
      water: "#00e5ff",
      road: "#3d3d8f",
      avenue: "#ff2e88",
      urban: "#23235c",
      building: "#7b2eff",
    },
  },
  {
    id: "inverno",
    label: "Inverno bizarro",
    colors: {
      ground: "#eaf6ff",
      grass: "#bfe8d8",
      forest: "#2f7f8f",
      water: "#4db8ff",
      road: "#ffffff",
      avenue: "#ffb3d9",
      urban: "#d6ecff",
      building: "#9fc7e8",
    },
  },
];

export const paletteById = (id) => MAP_PALETTES.find((p) => p.id === id) || null;

/** Normaliza um conjunto vindo do save/editor: só chaves conhecidas, hex válido, resto = padrão. */
export function sanitizeMapColors(raw) {
  const out = { ...DEFAULT_MAP_COLORS };
  if (raw && typeof raw === "object") {
    for (const [key] of MAP_COLOR_KEYS) {
      if (isHexColor(raw[key])) out[key] = raw[key].toLowerCase();
    }
  }
  return out;
}

/** Id de preset válido ou "custom" (conjunto editado à mão). */
export function sanitizeMapPalette(id) {
  return id === "custom" || paletteById(id) ? id : "normal";
}

/** Conjunto vigente a partir do estado (sempre completo e válido). */
export function resolveMapColors(state) {
  return sanitizeMapColors(state && state.mapColors);
}

/** Mistura duas cores hex (f=0 → a, f=1 → b). Para derivações (casing, manchas, prédio alto). */
export function mixHex(a, b, f) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const c = pa.map((v, i) => Math.round(v + (pb[i] - v) * f));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * PR 62/63 — cor do FUNDO do mapa (camada `background`, onde o
 * estilo base não desenha chão) por período. De dia é o
 * "ground" da paleta vigente; à noite é o fundo escuro fixo
 * pré-céu; o entardecer (PR 63, pedido do Pablo) é o
 * MEIO-TERMO entre os dois: mistura 50% do ground do dia da
 * paleta vigente com o fundo da noite, compensando o
 * `brightness(0.72)` do filtro `.map-dusk` (mapa3d.css) para o
 * resultado VISÍVEL ficar no meio do caminho — sem compensar,
 * fundo + filtro escureciam dobrado e a tarde ficava preta
 * igual à noite (o fundo fixo `#241c31` pré-céu, ainda por
 * cima do filtro). Como deriva da paleta, vale para qualquer
 * uma (viva, Morioh, personalizada): tarde é sempre o meio
 * daquela paleta, sem laranja-areia do céu removido. Fonte
 * única: `stylizeGround` (map.js, troca de paleta) e
 * `applyMapLight` (wind.js, troca de período) leem daqui, para
 * um caminho nunca pintar o fundo claro por cima do período
 * escuro (nem o contrário). O fundo é sempre OPACO — fundo
 * transparente foi o PR 60 (céu atrás do canvas tingindo o
 * chão: dia azul-água, tarde laranja-areia), removido no
 * PR 61 a pedido do Pablo.
 */
export const PERIOD_GROUND_BG = { night: "#080714" };
/** Mistura dia→noite do entardecer (0 = dia, 1 = noite). */
export const DUSK_GROUND_MIX = 0.5;
/** Brightness do filtro `.map-dusk` que o fundo compensa. */
export const DUSK_CANVAS_BRIGHTNESS = 0.72;
function scaleHex(hex, f) {
  const c = [1, 3, 5].map((i) =>
    Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * f)),
  );
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
export function groundBackgroundColor(lightPreset, colors) {
  const ground = (colors && colors.ground) || DEFAULT_MAP_COLORS.ground;
  if (lightPreset === "night") return PERIOD_GROUND_BG.night;
  if (lightPreset === "dusk")
    return scaleHex(
      mixHex(ground, PERIOD_GROUND_BG.night, DUSK_GROUND_MIX),
      1 / DUSK_CANVAS_BRIGHTNESS,
    );
  return ground;
}
