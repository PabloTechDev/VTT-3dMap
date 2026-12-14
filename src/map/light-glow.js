/**
 * Xandre — src/map/light-glow.js
 * PR 48 (Iluminação dos postes sem faixas)
 *
 * Antes, a poça de luz de cada poste/fogueira eram 3 discos
 * concêntricos de `fill` com opacidades fixas (1 / 0,62 / 0,3 do
 * raio). Cada disco tinha borda dura: viam-se 3 faixas no chão e,
 * com 2–3 postes perto, as bordas se cruzavam ("se comendo") e o
 * chão ficava poluído — desenho geométrico, não iluminação.
 *
 * Agora cada fonte de luz é UM ponto com uma textura radial de
 * gradiente suave (alpha caindo até zero na borda), desenhada por
 * uma camada `symbol` com `icon-pitch-alignment: "map"` (deitada
 * no chão, acompanha a perspectiva) e tamanho ancorado no mundo
 * (expressão por zoom: diâmetro = 2 × raio em metros × px/m).
 * Sem borda, sobreposições só somam brilho (composição alpha de
 * gradientes que terminam em zero) — postes vizinhos fundem numa
 * área iluminada contínua, como luz de verdade.
 *
 * Por que não blending aditivo de verdade: a especificação de
 * estilo do MapLibre não expõe modo de mistura por camada (não há
 * `*-blend-mode` no paint). Um custom layer WebGL daria aditivo,
 * mas custaria reimplementar projeção/pitch/ordem com a névoa e
 * pesaria no mobile. A composição alpha de gradientes suaves
 * entrega o efeito visual pedido (brilho que soma e funde, sem
 * faixas) com uma textura compartilhada de 256² gerada uma vez —
 * nenhum canvas por poste, nenhum custo por frame.
 *
 * A textura é gerada matematicamente (RGBA puro), sem canvas:
 * o mesmo código roda no navegador e nos testes Node, e a curva
 * de queda é testável número a número.
 */

"use strict";

/** Lado da textura radial compartilhada (px). Uma só para todos. */
export const GLOW_TEXTURE_SIZE = 256;

/** Ids das texturas registradas no mapa (uma por cor de luz). */
export const GLOW_IMAGE_POLE = "xandre-glow-pole";
export const GLOW_IMAGE_CAMPFIRE = "xandre-glow-campfire";
/** PR 64: textura do feixe de farol (cone em gradiente). */
export const GLOW_IMAGE_BEAM = "xandre-glow-beam";

/** Cor quente de lâmpada de rua / laranja de fogueira. */
export const GLOW_COLOR_POLE = "#ffd27a";
export const GLOW_COLOR_CAMPFIRE = "#ff9a3c";
/** PR 64: branco quente do farol (mesma família do #fff1b8 antigo). */
export const GLOW_COLOR_BEAM = "#fff1b8";

/**
 * Intensidade por período do dia (multiplica o `o` da feição).
 * De dia a poça quase some; à noite é o brilho principal da cena.
 */
export const GLOW_OPACITY_BY_PRESET = { day: 0.35, dusk: 0.95, night: 1.6 };

/** Opacidade-base da feição (centro do gradiente, antes do preset). */
export const GLOW_BASE_OPACITY_POLE = 0.5;
export const GLOW_BASE_OPACITY_CAMPFIRE = 0.45;
/** PR 64: opacidade-base do feixe (centro perto do farol). */
export const GLOW_BASE_OPACITY_BEAM = 0.5;

/**
 * Curva de queda do gradiente: alpha em função da distância
 * normalizada t (0 = centro, 1 = borda do raio). (1 − t²)² é
 * suave no centro E na borda (derivada zero nos dois extremos),
 * então não aparece nem anel no meio nem corte na extremidade.
 */
export function glowAlphaAt(t) {
  if (!(t >= 0) || t >= 1) return 0;
  const u = 1 - t * t;
  return u * u;
}

function hexToRgb(hex) {
  const n = parseInt(String(hex).replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Gera a imagem RGBA do gradiente radial (formato que o
 * `map.addImage` do MapLibre aceita: { width, height, data }).
 * Pura e determinística — mesma entrada, mesmos bytes.
 */
export function makeGlowImage({ size = GLOW_TEXTURE_SIZE, color = GLOW_COLOR_POLE } = {}) {
  const [r, g, b] = hexToRgb(color);
  const data = new Uint8Array(size * size * 4);
  const half = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - half) / half;
      const dy = (y + 0.5 - half) / half;
      const t = Math.hypot(dx, dy);
      const i = (y * size + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = Math.round(255 * glowAlphaAt(t));
    }
  }
  return { width: size, height: size, data };
}

/**
 * PR 64 — feixe de farol em gradiente (mesma técnica dos
 * postes, PR 48): antes eram 2 cones de `fill` sobrepostos
 * (alcance cheio + 62%), cujas bordas duras viravam faixas no
 * chão e se cruzavam com a poça do poste vizinho. Agora é UMA
 * textura de cone suave: `s` = distância ao longo do feixe
 * (0 = farol, 1 = fim do alcance), `v` = distância lateral
 * normalizada (-1..1 na textura quadrada). A largura do cone
 * cresce com `s` (estreito no farol, aberto no fim, como o
 * cone antigo: meia-largura final ≈ 0,38 × alcance) e o alpha
 * cai suavemente nos dois eixos até ZERO em toda a borda —
 * sem borda, o feixe funde com poças de poste e com outros
 * faróis só somando brilho (composição alpha).
 */
export function beamAlphaAt(s, v) {
  if (!(s >= 0) || s >= 1) return 0;
  const halfWidth = 0.08 + 0.68 * s; // em fração da meia-textura
  const t = Math.abs(v) / halfWidth;
  if (t >= 1) return 0;
  const lateral = (1 - t * t) * (1 - t * t);
  // Longitudinal: forte perto do farol, sumindo no fim do
  // alcance; entrada suave nos primeiros 4% para não nascer
  // com corte atrás do para-choque.
  const along = Math.pow(1 - s, 1.35) * Math.min(1, s / 0.04);
  return Math.min(1, 1.15 * lateral * along);
}

/**
 * Textura do feixe: quadrada (o `icon-size` do MapLibre é
 * escalar), feixe apontando para +x (direita) a partir da
 * borda esquerda — o ponto da feição fica no centro do
 * alcance e o `icon-rotate` aponta para a frente do veículo.
 * Pura e determinística, como `makeGlowImage`.
 */
export function makeBeamImage({ size = GLOW_TEXTURE_SIZE, color = GLOW_COLOR_BEAM } = {}) {
  const [r, g, b] = hexToRgb(color);
  const data = new Uint8Array(size * size * 4);
  const half = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = (x + 0.5) / size;
      const v = (y + 0.5 - half) / half;
      const i = (y * size + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = Math.round(255 * beamAlphaAt(s, v));
    }
  }
  return { width: size, height: size, data };
}

/**
 * Registra as texturas de luz no mapa, uma única vez cada.
 * Idempotente e tolerante a mapa sem addImage (testes antigos /
 * uso isolado): sem textura, a camada symbol simplesmente não
 * desenha — nunca lança.
 */
export function ensureGlowImages(map) {
  if (!map || typeof map.addImage !== "function") return false;
  const defs = [
    [GLOW_IMAGE_POLE, () => makeGlowImage({ color: GLOW_COLOR_POLE })],
    [GLOW_IMAGE_CAMPFIRE, () => makeGlowImage({ color: GLOW_COLOR_CAMPFIRE })],
    [GLOW_IMAGE_BEAM, () => makeBeamImage()], // PR 64: faróis
  ];
  for (const [id, make] of defs) {
    if (typeof map.hasImage === "function" && map.hasImage(id)) continue;
    map.addImage(id, make());
  }
  return true;
}

/**
 * Expressão de `icon-size` ancorada no mundo: o diâmetro da poça
 * em px é 2 × raio(m) × px-por-metro(zoom, latitude), e o
 * icon-size é esse diâmetro dividido pelo lado da textura.
 * Mesma fórmula de metros-por-pixel do `updateScaleVars`
 * (tiles de 512 px): mpp = 78271,517 × cos(lat) / 2^zoom.
 * Interpolação exponencial base 2 = crescimento exato por zoom.
 *
 * PR 49 — FORMA DA EXPRESSÃO (causa do "nenhuma luz" do PR 48):
 * a spec do MapLibre só aceita `["zoom"]` como entrada de um
 * `interpolate`/`step` EXTERNO (top-level) em layout/paint. O
 * PR 48 aninhou o interpolate dentro de `["*", ["get","r"], …]`
 * e o MapLibre rejeitou a camada `pole-glow` inteira em silêncio
 * (erro no console, camada nunca adicionada): postes acesos, fonte
 * alimentada, nenhuma poça no chão. A forma composta válida é o
 * interpolate por fora, com saídas data-driven:
 * `["interpolate", …, ["zoom"], 13, ["*",["get","r"],k13], …]`.
 */
export function glowIconSizeExpression(latitude) {
  const cos = Math.cos(((Number(latitude) || 0) * Math.PI) / 180);
  const perMeterAt = (zoom) =>
    (2 * Math.pow(2, zoom)) / (78271.517 * cos * GLOW_TEXTURE_SIZE);
  return [
    "interpolate",
    ["exponential", 2],
    ["zoom"],
    // PR 51: coalesce — uma feição sem `r` (save antigo/import
    // torto) vira tamanho 0 (invisível) em vez de derrubar a
    // camada inteira com "Expected value to be of type number,
    // but found null instead" na avaliação da expressão.
    13,
    ["*", ["coalesce", ["get", "r"], 0], perMeterAt(13)],
    22,
    ["*", ["coalesce", ["get", "r"], 0], perMeterAt(22)],
  ];
}

/** Expressão de `icon-opacity` para um período do dia. */
export function glowOpacityExpression(lightPreset) {
  const k = GLOW_OPACITY_BY_PRESET[lightPreset] ?? 1;
  // PR 51: coalesce pelo mesmo motivo do icon-size — `o`
  // ausente não pode derrubar a camada (default = opacidade
  // base do poste, a luz continua acesa).
  return ["*", ["coalesce", ["get", "o"], GLOW_BASE_OPACITY_POLE], k];
}

/**
 * Uma feição de luz: ponto no centro da fonte, com raio em metros
 * (`r`), opacidade-base (`o`) e textura (`icon`). Um poste = uma
 * feição (antes eram 3 discos); fogueira idem.
 */
export function glowFeature(cx, cy, radiusMeters, { campfire = false } = {}) {
  // PR 51: a feição nasce sempre avaliável — raio/coordenadas
  // não-finitos (objeto antigo com height/cx torto) viram 0 em
  // vez de NaN/null, que o MapLibre rejeita na expressão.
  const r = Number.isFinite(Number(radiusMeters)) ? Math.max(0, Number(radiusMeters)) : 0;
  const x = Number.isFinite(Number(cx)) ? Number(cx) : 0;
  const y = Number.isFinite(Number(cy)) ? Number(cy) : 0;
  return {
    type: "Feature",
    properties: {
      r,
      o: campfire ? GLOW_BASE_OPACITY_CAMPFIRE : GLOW_BASE_OPACITY_POLE,
      icon: campfire ? GLOW_IMAGE_CAMPFIRE : GLOW_IMAGE_POLE,
    },
    geometry: { type: "Point", coordinates: [x, y] },
  };
}
