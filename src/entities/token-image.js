/**
 * Xandre — src/entities/token-image.js
 * PR 43 (Token-imagem, Rota A — billboard/recorte de papel)
 *
 * Lógica pura do token-imagem, separada de `tokens.js` para o
 * `store.js` (sanitize do save/broadcast/nuvem) e o `tokens.js`
 * (render/diálogo/upload) lerem a MESMA regra sem ciclo de
 * importação:
 *
 * - `representation`: o campo extensível do token. Hoje:
 *   `{ kind: "image" | "initial", scale: number }`.
 *   `kind: "image"` = recorte de papel em pé (billboard) usando
 *   `token.image` como fonte (o campo antigo continua sendo a
 *   fonte da verdade da imagem — é ele que o `cloud.js` troca
 *   pela referência `@img:{id}` no nó `rooms/{code}/images`, que
 *   o chip de ocupante do veículo e a lista de tokens leem).
 *   `kind: "initial"` = círculo com a inicial, como sempre foi.
 *   Terreno da Rota B (estúdio STL/OBJ fora do mapa exportando
 *   sprites): o futuro `kind: "sprites"` entra NESTE objeto, com
 *   um mapa `directions` (n/ne/e/se/s/sw/w/nw) ao lado de
 *   `scale` — sem campo novo no token e sem migração quebrante,
 *   porque quem lê hoje já normaliza `kind`/`scale` e ignora o
 *   resto, e quem ler amanhã só acrescenta o ramo novo.
 * - `scale`: escala editável do recorte (0,4×–3×, padrão 1×),
 *   persistida e sincronizada junto com o token. Só afeta a
 *   figura com imagem; token sem imagem continua exatamente
 *   como hoje (a escala guardada volta a valer se uma imagem
 *   for definida depois).
 * - Validação/compressão do upload: mesmo padrão de imagem do
 *   celular/InstaGrão (data URL no Firebase Realtime Database,
 *   sem Firebase Storage), mas preservando transparência —
 *   por isso WebP/PNG, nunca JPEG (o JPEG do celular achata o
 *   alfa em fundo branco, o que destruiria o recorte).
 */

"use strict";

import { clamp, validImage } from "../core/utils.js";

/** Limites do upload de imagem do token (documentados em docs/PR43.md). */
export const TOKEN_IMAGE_LIMITS = {
  // Arquivo de origem: arte de personagem exportada (Canva Pro
  // etc.) fica bem abaixo disso; o teto é o mesmo da importação
  // de foto da galeria do celular (PR 36).
  maxFileBytes: 20 * 1024 * 1024,
  // Maior lado depois do redimensionamento no cliente. 512 px
  // cobre a figura no zoom de jogo mesmo na escala máxima
  // (80 px de largura × 3 de escala = 240 px na tela, 360 px de
  // altura) sem guardar pixel que ninguém vê.
  maxSide: 512,
  // Teto do data URL guardado (caracteres). Abaixo do teto do
  // InstaGrão (600 mil) e bem abaixo do `validImage` (1,5 M):
  // o save local guarda TODOS os tokens juntos no localStorage,
  // então cada imagem precisa ser leve. Se a codificação passar
  // do teto, o lado cai em degraus (512 → 384 → 288 → 216)
  // até caber.
  maxDataUrlChars: 350000,
  // Dimensão de origem absurda (imagem-bomba) é recusada antes
  // de desenhar no canvas.
  maxSourceSide: 8192,
  // Qualidade do WebP quando o navegador sabe codificar.
  webpQuality: 0.85,
};

export const TOKEN_SCALE_MIN = 0.4;
export const TOKEN_SCALE_MAX = 3;
export const TOKEN_SCALE_DEFAULT = 1;

/**
 * PR 47 — tamanho fixo no mundo, com trava mínima de tela.
 *
 * A figura do token tem altura ancorada no mundo: a largura
 * de referência é o tamanho S/M/L do token em metros
 * (`SIZE_METERS`: 3/5/9 m — a escala de miniatura exagerada
 * do mapa, célula de 15 m) e a altura da figura é 1,5× essa
 * largura, multiplicada pela escala editável. Ou seja, um
 * token M em 1× mede 5 m de largura de referência e 7,5 m
 * de altura de figura NO MUNDO, em qualquer zoom — a mesma
 * proporção em relação à bike (2 m), ao carro e às
 * estruturas, perto ou longe. É exatamente o tamanho que ele
 * já tinha no zoom de gameplay (a fórmula `--size-m × --ppm`
 * já existia); o que quebrava a imersão era o
 * `clamp(16px, …, 80px)` do CSS: o teto de 80 px fazia o
 * token encolher em relação ao mundo ao dar zoom, e o piso
 * de 16 px fazia ele inflar em relação ao mundo de longe.
 *
 * Altura "realista" de 1,8 m foi descartada de propósito:
 * no zoom de gameplay (ppm ≈ 4–15) ela daria 7–27 px de
 * figura — um encolhimento de ~4× em relação ao visual que
 * o Pablo aprovou, e a trava mínima dominaria quase todo o
 * zoom útil, voltando ao tamanho constante de tela. Quem
 * quiser personagem menor usa o slider (0,4× ≈ 3 m de altura
 * no M) ou o tamanho S.
 *
 * Trava mínima: a figura nunca fica abaixo de 32 px de
 * altura na tela, só para continuar reconhecível/clicável
 * no zoom de cidade. Acima disso, tamanho de mundo puro —
 * sem teto: dar zoom faz o token crescer junto com o mundo.
 * O CSS (`mapa3d.css`, `.tk` / `.tk.has-image`) implementa
 * exatamente estas fórmulas; os testes amarram os dois.
 */
export const TOKEN_FIGURE_ASPECT = 1.5; // altura = 1,5 × largura de referência
export const TOKEN_MIN_FIGURE_HEIGHT_PX = 32;

/** Altura da figura do token em metros no mundo. Pura. */
export function tokenFigureHeightMeters(sizeMeters, scale) {
  const size = Number(sizeMeters) > 0 ? Number(sizeMeters) : 5;
  return size * TOKEN_FIGURE_ASPECT * clampTokenScale(scale);
}

/**
 * Altura da figura em px na tela: altura no mundo × ppm
 * (pixels por metro da câmera), com a trava mínima de
 * 32 px. Sem teto. Pura.
 */
export function tokenFigureHeightPx(sizeMeters, scale, ppm) {
  const worldPx = tokenFigureHeightMeters(sizeMeters, scale) * (Number(ppm) > 0 ? Number(ppm) : 0);
  return Math.max(worldPx, TOKEN_MIN_FIGURE_HEIGHT_PX);
}

/**
 * Unidade de largura `--tk` em px (a figura mede `--tk` de
 * largura e `1,5 × --tk × escala` de altura no CSS): o
 * maior entre a largura no mundo e o piso que garante a
 * trava mínima de altura. Pura — espelho da fórmula do CSS.
 */
export function tokenWidthUnitPx(sizeMeters, scale, ppm) {
  const size = Number(sizeMeters) > 0 ? Number(sizeMeters) : 5;
  const worldPx = size * (Number(ppm) > 0 ? Number(ppm) : 0);
  const floorPx = TOKEN_MIN_FIGURE_HEIGHT_PX / (TOKEN_FIGURE_ASPECT * clampTokenScale(scale));
  return Math.max(worldPx, floorPx);
}

/** Tipos aceitos no upload (transparência preservada). */
export const TOKEN_IMAGE_TYPES = ["image/png", "image/webp", "image/gif", "image/jpeg", "image/avif"];

/** Escala válida do token: número finito clampado, padrão 1. Pura. */
export function clampTokenScale(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return TOKEN_SCALE_DEFAULT;
  // Duas casas: o slider anda de 0,05 em 0,05 e o save não
  // guarda dízima de float.
  return Math.round(clamp(n, TOKEN_SCALE_MIN, TOKEN_SCALE_MAX) * 100) / 100;
}

/**
 * Normaliza a representação de um token (save antigo, import,
 * broadcast, nuvem — tudo passa por aqui via `sanitizeToken`).
 * Save sem o campo (pré-PR 43) vira o comportamento de hoje:
 * imagem se houver `image` válida, inicial se não houver,
 * escala 1. `kind` desconhecido (save de uma versão futura,
 * ex.: "sprites") NÃO é apagado nem quebra: cai para o que esta
 * versão sabe desenhar — imagem se houver, senão inicial — e a
 * escala é preservada. Pura.
 */
export function normalizeRepresentation(raw, image) {
  const hasImage = validImage(image);
  const scale = clampTokenScale(raw && typeof raw === "object" ? raw.scale : undefined);
  return { kind: hasImage ? "image" : "initial", scale };
}

/** Escala efetiva de um token (aceita token cru, sem sanitize). Pura. */
export function tokenScale(token) {
  if (!token || typeof token !== "object") return TOKEN_SCALE_DEFAULT;
  const rep = token.representation;
  return clampTokenScale(rep && typeof rep === "object" ? rep.scale : undefined);
}

/** O token se desenha como recorte de papel? Pura. */
export function tokenHasImage(token) {
  return !!token && validImage(token.image);
}

/**
 * Valida o arquivo escolhido ANTES de ler (tipo e tamanho).
 * Devolve `null` se pode seguir, ou a mensagem de erro em
 * pt-BR para mostrar ao mestre (erro real, não genérico).
 * Arquivo sem `type` (alguns navegadores/Android) não é
 * recusado aqui — quem decide é a decodificação no canvas.
 * Pura.
 */
export function validateTokenImageFile(file) {
  if (!file) return "Nenhum arquivo escolhido.";
  const type = typeof file.type === "string" ? file.type.toLowerCase() : "";
  if (type && !TOKEN_IMAGE_TYPES.includes(type)) {
    return type.startsWith("image/")
      ? `Formato ${type.replace("image/", "").toUpperCase()} não suportado para o token. Use PNG (com fundo removido), WebP ou JPG.`
      : "Esse arquivo não é uma imagem. Use PNG (com fundo removido), WebP ou JPG.";
  }
  const size = Number(file.size);
  if (Number.isFinite(size) && size > TOKEN_IMAGE_LIMITS.maxFileBytes) {
    return `Essa imagem é grande demais (${(size / 1024 / 1024).toFixed(1).replace(".", ",")} MB; máx. 20 MB). Exporte menor e tente de novo.`;
  }
  return null;
}

/**
 * Tamanho final de uma imagem redimensionada para caber em
 * `maxSide` (o maior lado vira `maxSide`, proporção mantida,
 * mínimo 1 px). Pura — a matemática do upload. (Morava em
 * `tokens.js`; continua reexportada de lá.)
 */
export function resizeImageSize(width, height, maxSide = 320) {
  const k = Math.min(1, maxSide / Math.max(width, height));
  return {
    w: Math.max(1, Math.round(width * k)),
    h: Math.max(1, Math.round(height * k)),
  };
}

/**
 * Caixa envolvente dos pixels com alfa > limiar (recorte das
 * margens transparentes da arte — sem isso o personagem "flutua"
 * acima da base quando o PNG tem margem embaixo). `data` é o
 * `Uint8ClampedArray` de um `getImageData`. Devolve `null` se a
 * imagem é toda transparente ou já está justa. Pura.
 */
export function alphaBBox(data, width, height, threshold = 8) {
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[row + x * 4 + 3] > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return { x: 0, y: 0, w: 0, h: 0 };
  if (minX === 0 && minY === 0 && maxX === width - 1 && maxY === height - 1) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/**
 * Escolhe a codificação final entre os candidatos do canvas
 * (WebP e/ou PNG, ambos com alfa): a menor que couber no teto;
 * se nenhuma couber, devolve `null` para o chamador descer um
 * degrau de dimensão. Candidato que não é data URL de imagem
 * com alfa (ex.: navegador sem WebP devolve PNG ao pedir WebP —
 * continua válido; JPEG nunca entra) é ignorado. Pura.
 */
export function pickTokenImageEncoding(candidates, maxChars = TOKEN_IMAGE_LIMITS.maxDataUrlChars) {
  const valid = (Array.isArray(candidates) ? candidates : []).filter(
    (c) => typeof c === "string" && /^data:image\/(png|webp);/.test(c),
  );
  if (!valid.length) return null;
  const sorted = valid.slice().sort((a, b) => a.length - b.length);
  return sorted[0].length <= maxChars ? sorted[0] : null;
}

/** Degraus de dimensão da compressão (do maior para o menor). Pura. */
export function tokenImageSizeSteps(maxSide = TOKEN_IMAGE_LIMITS.maxSide) {
  const steps = [];
  let side = maxSide;
  while (side >= 192) {
    steps.push(side);
    side = Math.round(side * 0.75);
  }
  return steps;
}
