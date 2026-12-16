/**
 * Xandre — src/entities/objects.js
 * PR 3 (Entidades: estruturas, postes e veículos)
 *
 * Geometria e validação das estruturas, extraídas VERBATIM da
 * seção 5a de `mapa3d.js` (linhas 1020–1562). Só o que era
 * global virou argumento:
 * - `state` → `getObject(state, id)` / `sanitizeObject` não lê
 *   `state` (só `d` e `idx`).
 * - `poleRuntime` (Map do pisca, seção 5a) → argumento de
 *   `poleIsOn(d, poleRuntime)` / `vehicleLit(d, poleRuntime)` /
 *   `objectParts(d, poleRuntime)` / `objectFeatures(d, poleRuntime)`.
 *   Sem ele, o comportamento é o do original quando o mapa ainda
 *   não registrou o pisca (`!rt` → aceso).
 * - `METERS_PER_DEG_*` vêm de `src/config/constants.js` (PR 1).
 * - `shade()` e `treeParts()` vêm de `src/map/trees.js` (PR 2)
 *   — NÃO duplicados aqui. `shade()` já vivia na seção 5a do
 *   original (linha 1038) e foi copiada para `trees.js` no PR 2
 *   porque `treeParts()` depende dela; o PR 3 a importa de lá.
 * - `mulberry32()` vem de `src/core/rng.js` (PR 2).
 *
 * `sanitizeObject()` é a dependência que o PR 1 injetava como
 * stub em `createStore({ deps })`: a partir deste PR ela existe
 * de verdade (ver o teste de integração em
 * `tests/entities.test.mjs`).
 *
 * PR 21: `sanitizeObject()` valida `children` recursivamente
 * (interior dentro do pai, ver `src/entities/interiors.js`) e
 * `getObject()` passa a achar também um filho dentro de um
 * interior — o resto continua VERBATIM.
 *
 * PR 25: `sanitizeObject()` deriva as coordenadas LOCAIS do
 * filho (`lx`/`ly`/`lrot`, ver `toLocalCoords`) quando o pai é
 * conhecido — é a migração de saves antigos (que só têm as
 * absolutas) e o que acopla o filho ao pai. O resto continua
 * VERBATIM.
 *
 * PR 20: `fireFeatures()` (chama da fogueira), `palmParts()`
 * (pontas das folhas) e `grassParts()` (matos) foram refeitos
 * — ver `docs/PR20.md` — e entram as peças das 5 estruturas
 * novas do PR 20 (`lojaParts`, `sobradoParts`,
 * `quiosqueParts`, `pontoDeOnibusParts`, `caixaDaguaParts`).
 * Os demais modelos (poste, árvore, prédio, veículos, muro,
 * cabana, rocha) continuam VERBATIM da seção 5a.
 *
 * Nada aqui toca no DOM ou no mapa: são funções puras (ou quase
 * puras — `newObjId()` usa `Date.now()`/`Math.random()`, como o
 * original). `tickFire()` é a única que fala com o mapa, e o faz
 * por hooks (ver o rodapé deste arquivo).
 */

"use strict";

import { clamp } from "../core/utils.js";
import { METERS_PER_DEG_LAT, METERS_PER_DEG_LON, INTERIOR_MAX_DEPTH } from "../config/constants.js";
import { mulberry32 } from "../core/rng.js";
import { shade, treeParts, circlePolygon, normalizeTreeVariant, deriveTreeVariant, treeSwayPhase } from "../map/trees.js";
import { EMPTY_FC } from "../map/geojson.js";
import { GLOW_IMAGE_BEAM, GLOW_BASE_OPACITY_BEAM } from "../map/light-glow.js";
import {
  OBJ_TYPES, VEHICLE_SPEC, isVehicle, vehicleScale, OBJ_COLOR, OBJ_DEF_H,
  GHOST_TIERS, MIN_HALF, MAX_OBJECTS, POLE_LIGHT_FACTOR, HL_ON, HL_OFF, TL_ON, TL_OFF,
} from "./specs.js";

/**
 * Busca uma estrutura por id — no nível superior OU dentro de um
 * interior (`children`, PR 21). A busca nos filhos é o que deixa
 * o gizmo selecionar/mover um objeto do interior e o token
 * embarcar num veículo filho; a seleção de nível superior
 * continua igual (o primeiro achado é o pai).
 */
export const getObject = (state, id) => {
  if (!state || !Array.isArray(state.drawings)) return null;
  const top = state.drawings.find((d) => d.id === id);
  if (top) return top;
  const search = (list) => {
    for (const d of list || []) {
      if (!Array.isArray(d.children)) continue;
      const found = d.children.find((c) => c.id === id);
      if (found) return found;
      const deep = search(d.children);
      if (deep) return deep;
    }
    return null;
  };
  return search(state.drawings);
};
export const newObjId = () =>
  `obj-${Date.now().toString(36)}${Math.floor(Math.random() * 1e5).toString(36)}`;
export const poleRadius = (d) => clamp(d.height * 0.04, 0.3, 1.2);
export const poleLightRadius = (d) => d.height * POLE_LIGHT_FACTOR;

/** Faróis acesos? Veículo com defeito pisca (usa o mesmo relógio do poste); senão vale o botão "Faróis". */
export function vehicleLit(d, poleRuntime = new Map()) {
  if (d.faulty) {
    const rt = poleRuntime.get(d.id);
    return !rt || rt.on !== false;
  }
  return !!d.lights;
}

/**
 * Poste aceso? PR 52: `lit` é o interruptor do mestre (checkbox
 * "Poste aceso" no painel), padrão LIGADO — save antigo/import
 * sem o campo nasce aceso (`lit !== false`). Desligado não
 * ilumina nem pisca, mesmo com defeito; aceso com defeito pisca
 * pelo `poleRuntime`. Independente do toggle de nomes do mapa.
 */
export const poleIsOn = (d, poleRuntime = new Map()) =>
  d.lit !== false &&
  (!d.faulty || !poleRuntime.has(d.id) || poleRuntime.get(d.id).on !== false);

export const rotDeg = (d) => (d.rot * 180) / Math.PI;

/**
 * PR 64 — giro vertical (pitch/roll). Limite ±180°: tombar até
 * deitar (90°) e até virar de cabeça para baixo (180°) cobre
 * qualquer pose; passar disso é a mesma pose de novo. Valor
 * ausente/inválido (save antigo, import torto) = 0, sem tombo.
 */
export const TILT_MAX_RAD = Math.PI;
export function normalizeTilt(v) {
  const n = Number(v);
  if (v === null || v === undefined || v === "" || typeof v === "boolean" || !Number.isFinite(n))
    return 0;
  const c = clamp(n, -TILT_MAX_RAD, TILT_MAX_RAD);
  return clamp(Math.round(c * 1e6) / 1e6, -TILT_MAX_RAD, TILT_MAX_RAD);
}
export const tiltOf = (d) => ({
  pitch: normalizeTilt(d && d.pitch),
  roll: normalizeTilt(d && d.roll),
});
export const hasTilt = (d) => {
  const t = tiltOf(d);
  return t.pitch !== 0 || t.roll !== 0;
};

/**
 * Gira um ponto local (u, v, z em metros) pelo pitch/roll em
 * torno do pivô (0, 0, pivotZ) — o centro do volume, como o
 * gizmo do Roblox: tombar não teleporta a estrutura, ela gira
 * no lugar (deitar um prédio de 12 m o deita em torno do meio
 * dele; use Elevação para encostar no chão se quiser).
 * Pitch positivo = topo tomba para a frente (+x local);
 * roll positivo = topo tomba para o lado (+y local).
 */
export function rotateTiltPoint(u, v, z, pitch, roll, pivotZ = 0) {
  const dz = z - pivotZ;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const u1 = u * cp + dz * sp;
  const z1 = -u * sp + dz * cp;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const v1 = v * cr + z1 * sr;
  const z2 = -v * sr + z1 * cr;
  return [u1, v1, z2 + pivotZ];
}
export const fcOf = (features) => ({ type: "FeatureCollection", features });

/** Valida/normaliza uma estrutura. Também converte o formato antigo (a/b).
 * `opts.depth` (PR 21) é a profundidade do desenho na árvore de
 * interiores (pai = 0): filhos são validados recursivamente com
 * `depth + 1` e descartados além de `INTERIOR_MAX_DEPTH`.
 * O 3º argumento pode chegar como o array de `.map()` (o store
 * faz `.map(deps.sanitizeObject)`) — nesse caso, ignora-se.
 */
export function sanitizeObject(d, idx, opts = {}) {
  const depth =
    opts && typeof opts === "object" && !Array.isArray(opts) && Number.isFinite(Number(opts.depth))
      ? Number(opts.depth)
      : 0;
  // PR 25 — o pai sanitizado (só quando se valida um FILHO, na
  // recursão de `children`): as coordenadas locais são derivadas
  // das absolutas — é a migração de saves antigos (ver abaixo).
  const parent =
    opts && typeof opts === "object" && !Array.isArray(opts) && opts.parent && typeof opts.parent === "object"
      ? opts.parent
      : null;
  if (!d || !OBJ_TYPES.includes(d.type)) return null;
  // PR 51: null/"" /boolean NÃO são número — `Number(null)` é 0,
  // então um save antigo com `height: null` virava poste de
  // 0,5 m (clamp) e `cx: null` virava objeto em (0, 0). Campo
  // ausente/inválido cai no default; coordenada inválida cai
  // no formato antigo a/b ou descarta o objeto, como antes.
  const isNum = (v) =>
    v !== null && v !== undefined && v !== "" && typeof v !== "boolean" && Number.isFinite(Number(v));
  const num = (v, def) => (isNum(v) ? Number(v) : def);
  let cx, cy, hx, hy, fx = 1, fy = 1, rot = 0;

  if (isNum(d.cx) && isNum(d.cy)) {
    cx = Number(d.cx);
    cy = Number(d.cy);
    hx = num(d.hx, 4);
    hy = num(d.hy, 4);
    rot = num(d.rot, 0);
    fx = d.fx === -1 ? -1 : 1;
    fy = d.fy === -1 ? -1 : 1;
  } else if (Array.isArray(d.a) && Array.isArray(d.b)) {
    // formato antigo: dois cantos em lng/lat
    const [x1, y1, x2, y2] = [d.a[0], d.a[1], d.b[0], d.b[1]].map(Number);
    if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
    const dxm = Math.abs(x2 - x1) * METERS_PER_DEG_LON;
    const dym = Math.abs(y2 - y1) * METERS_PER_DEG_LAT;
    if (d.type === "circle") {
      cx = x1;
      cy = y1;
      hx = dxm;
      hy = dym;
    } else {
      cx = (x1 + x2) / 2;
      cy = (y1 + y2) / 2;
      hx = dxm / 2;
      hy = dym / 2;
    }
    fx = x2 >= x1 ? 1 : -1;
    fy = y2 >= y1 ? 1 : -1;
  } else return null;

  const defH = OBJ_DEF_H[d.type] || 12;
  const out = {
    id: String(d.id || `obj-${Date.now().toString(36)}-${idx}`),
    type: d.type,
    cx,
    cy,
    hx: clamp(hx, MIN_HALF, 2000),
    hy: clamp(hy, MIN_HALF, 2000),
    rot,
    fx,
    fy,
    height: clamp(num(d.height, defH), 0.5, 300),
    // PR 29 — elevação vertical (eixo Z, metros a partir do chão;
    // pode ser negativa — afunda o objeto). Padrão 0: saves antigos
    // sem o campo migram sozinhos. Não muda a altura, só desloca
    // o volume inteiro (ver `objectFeatures`).
    zOffset: clamp(num(d.zOffset, 0), -300, 300),
    // PR 64 — giro vertical: `pitch` (tombar frente/trás, em
    // torno do eixo local Y) e `roll` (tombar para o lado, em
    // torno do eixo local X), em radianos como `rot`, clamp
    // ±180° (virar de cabeça para baixo é permitido, como no
    // Roblox; além disso repetiria a mesma pose). Padrão 0 =
    // comportamento de sempre; o campo só é materializado
    // quando diferente de zero, então save antigo abre e
    // regrava sem ganhar campo novo. Ver `objectFeatures`.
    ...(normalizeTilt(d.pitch) ? { pitch: normalizeTilt(d.pitch) } : null),
    ...(normalizeTilt(d.roll) ? { roll: normalizeTilt(d.roll) } : null),
    color: /^#[0-9a-fA-F]{6}$/.test(d.color) ? d.color : OBJ_COLOR[d.type],
  };
  if (d.type === "pole") {
    out.faulty = !!d.faulty;
    // PR 52: interruptor do poste, padrão aceso (save antigo sem
    // o campo migra aceso; só `false` explícito desliga).
    out.lit = d.lit !== false;
    out.hx = out.hy = poleRadius(out);
  }
  if (["rock", "tree", "building", "palm", "campfire", "grassL", "grassM", "grassH", "portal-interdimensional"].includes(d.type))
    out.seed = (Number(d.seed) >>> 0) || ((idx + 1) * 2654435761) >>> 0;
  // PR 54/57: variante da árvore gravada no objeto (save/
  // export/import/cloud/sync mostram a mesma árvore para
  // todos). Nome antigo do PR 54 é remapeado para a silhueta
  // nova equivalente e materializado aqui; save sem o campo:
  // derivada deterministicamente de id+posição — lugar,
  // tamanho e cor intactos nos dois casos.
  if (d.type === "tree")
    out.variant =
      normalizeTreeVariant(d.variant) ||
      deriveTreeVariant({ id: out.id, cx, cy });
  const vs = VEHICLE_SPEC[d.type];
  if (vs) {
    // PR 46: escala editável — `scale` é a fonte; hx/hy/height
    // são derivados do spec × escala, então hitbox, gizmo,
    // embarque e câmera acompanham sem código novo. Save antigo
    // sem `scale` nasce em 1 (tamanho de sempre).
    out.scale = vehicleScale(d);
    out.hx = vs.hx * out.scale;
    out.hy = vs.hy * out.scale;
    out.height = vs.h * out.scale;
    out.faulty = !!d.faulty;
    out.lights = !!d.lights;
  }
  // PR 31 — cores do portal interdimensional (só para ele): cor
  // secundária da energia, cor dos raios, cor das partículas,
  // intensidade do brilho e intensidade geral dos efeitos. Saves
  // antigos sem os campos migram sozinhos: os defaults são
  // derivados de `color` (ver `portalFxSettings`, abaixo) e
  // materializados aqui, então o próximo save já os carrega.
  if (d.type === "portal-interdimensional") {
    const s = portalFxSettings(d);
    out.portalColor2 = s.color2;
    out.portalBoltColor = s.bolt;
    out.portalParticleColor = s.particle;
    out.portalGlow = s.glow;
    out.portalFx = s.fx;
  }
  // transparência (0 = sólido); vale para estruturas comuns, não para veículos
  const al = Number(d.alpha);
  out.alpha = GHOST_TIERS.includes(al) && !vs && d.type !== "pole" ? al : 0;
  if (d.type === "wall") {
    if (!Array.isArray(d.pts)) return null;
    const pts = d.pts
      .slice(0, 150)
      .map((q) => (Array.isArray(q) ? [Number(q[0]), Number(q[1])] : null))
      .filter((q) => q && Number.isFinite(q[0]) && Number.isFinite(q[1]));
    if (pts.length < 2) return null;
    out.pts = pts;
    out.w = clamp(num(d.w, 1.2), 0.3, 8);
    out.hx = Math.max(MIN_HALF, ...pts.map((q) => Math.abs(q[0])));
    out.hy = Math.max(MIN_HALF, ...pts.map((q) => Math.abs(q[1])));
  }
  // PR 25 — coordenadas locais (ver `toLocalCoords`, abaixo):
  // todo filho validado COM o pai conhecido ganha `lx`/`ly`/
  // `lrot` — o modelo acoplado. Saves antigos só têm `cx`/`cy`/
  // `rot` (absolutas): as locais são derivadas delas aqui, na
  // leitura — a migração. Saves novos já trazem as duas; a
  // absoluta é a autoridade na leitura e a local é rederivada
  // (qualquer divergência se cura sozinha no próximo
  // carregamento). Desenhos de nível superior (sem pai) NÃO
  // ganham o campo.
  if (
    parent &&
    depth > 0 &&
    Number.isFinite(parent.cx) &&
    Number.isFinite(parent.cy) &&
    Number.isFinite(parent.rot)
  ) {
    Object.assign(out, toLocalCoords(parent, out.cx, out.cy, out.rot));
  }
  // PR 21 — interior (`children`): cada filho é um desenho no
  // MESMO formato (mesmas coordenadas lng/lat, mesma validação,
  // recursiva), guardado dentro do pai. Veículos não têm
  // interior (os filhos seriam descartados) e além de
  // `INTERIOR_MAX_DEPTH` os filhos são descartados — interiores
  // aninhados ficam para depois (ver `docs/PR21.md`). Pai sem
  // filhos válidos NÃO ganha o campo (saves antigos e desenhos
  // sem interior continuam byte a byte iguais).
  // PR 25: a recursão passa o pai sanitizado (`parent: out`) —
  // é ele que permite derivar as locais de cada filho (e, nos
  // netos, o pai é o filho sanitizado, com a absoluta final).
  if (Array.isArray(d.children) && !vs && depth < INTERIOR_MAX_DEPTH) {
    const kids = d.children
      .map((c, i) => sanitizeObject(c, i, { depth: depth + 1, parent: out }))
      .filter(Boolean)
      .slice(0, MAX_OBJECTS);
    if (kids.length) out.children = kids;
  }
  return out;
}

// ---------- geometria local (metros, girada) <-> lng/lat ----------
export function localToLngLat(d, u, v) {
  const c = Math.cos(d.rot),
    s = Math.sin(d.rot);
  return [
    d.cx + (u * c - v * s) / METERS_PER_DEG_LON,
    d.cy + (u * s + v * c) / METERS_PER_DEG_LAT,
  ];
}
export function lngLatToLocal(d, lng, lat) {
  const dx = (lng - d.cx) * METERS_PER_DEG_LON,
    dy = (lat - d.cy) * METERS_PER_DEG_LAT;
  const c = Math.cos(d.rot),
    s = Math.sin(d.rot);
  return [dx * c + dy * s, -dx * s + dy * c];
}

/**
 * PR 25 — coordenadas locais de um filho no referencial do pai.
 * `lx`/`ly` são metros a partir do centro do pai, nos eixos
 * girados do pai (o mesmo referencial de `lngLatToLocal`);
 * `lrot` é a rotação do filho relativa à do pai, em radianos,
 * normalizada para [-π, π]. Pura. Arredonda para 6 casas
 * (micrômetro) para o save não carregar ruído de ponto
 * flutuante — a absoluta rederivada difere da original por no
 * máximo ~1 µm, invisível no mapa.
 */
export function toLocalCoords(parent, cx, cy, rot) {
  const [lx, ly] = lngLatToLocal(parent, cx, cy);
  const lrot = Math.atan2(Math.sin(rot - parent.rot), Math.cos(rot - parent.rot));
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  return { lx: r6(lx), ly: r6(ly), lrot: r6(lrot) };
}

/**
 * PR 25 — inverso de `toLocalCoords`: absolutas (`cx`/`cy`/
 * `rot`) de um filho a partir das locais e do pai atual. É isto
 * que faz o filho acompanhar o pai quando ele move/gira: as
 * locais não mudam, as absolutas são rederivadas. Pura (não
 * arredonda as absolutas: 1e-6 grau ≈ 0,11 m, grosso demais
 * para lng/lat).
 */
export function toAbsoluteCoords(parent, lx, ly, lrot) {
  const [cx, cy] = localToLngLat(parent, lx, ly);
  const rot = Math.atan2(Math.sin(parent.rot + lrot), Math.cos(parent.rot + lrot));
  return { cx, cy, rot };
}
export function placeRing(d, pts) {
  const r = pts.map(([u, v]) => localToLngLat(d, u, v));
  r.push(r[0]);
  return r;
}
export const boxPts = (cx, cy, hx, hy) => [
  [cx - hx, cy - hy],
  [cx + hx, cy - hy],
  [cx + hx, cy + hy],
  [cx - hx, cy + hy],
];
export function ellipsePts(rx, ry, n = 20, off = 0) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = off + (i * Math.PI * 2) / n;
    pts.push([Math.cos(a) * rx, Math.sin(a) * ry]);
  }
  return pts;
}
export function localRing(d) {
  const { hx, hy, fx, fy } = d;
  if (d.type === "rect" || d.type === "building" || d.type === "hut" || d.type === "loja" || d.type === "sobrado" || d.type === "quiosque" || d.type === "ponto-de-onibus" || d.type === "armario-duas-portas" || d.type === "carteira-escolar" || d.type === "mesa" || d.type === "janela" || d.type === "casa-terrea" || d.type === "galpao-industrial" || d.type === "posto-de-gasolina" || d.type === "igreja" || d.type === "barraca-de-rua" || d.type === "totem-excentrico" || d.type === "maquina-desconhecida" || d.type === "monumento-impossivel" || d.type === "escultura-absurda" || d.type === "prateleira" || d.type === "balcao-atendimento" || d.type === "mesa-com-cadeiras" || d.type === "cama" || d.type === "sofa" || d.type === "geladeira" || d.type === "fogao" || d.type === "estante-livros" || d.type === "caixas-empilhadas" || d.type === "container" || d.type === "muro-tijolos-portao" || d.type === "caminhao-comboio" || d.type === "jipe-militar" || d.type === "barricada-sacos-areia" || d.type === "tenda-campanha" || d.type === "caixa-municao" || d.type === "moto" || isVehicle(d))
    return [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]];
  if (d.type === "triangle")
    return [[-fx * hx, -fy * hy], [fx * hx, fy * hy], [-fx * hx, fy * hy]];
  return ellipsePts(hx, hy, 20);
}

/** Peças 3D de cada estrutura (polígonos extrudados low-poly). */
export function objectParts(d, poleRuntime = new Map()) {
  if (d.type === "pole") {
    const r = poleRadius(d);
    return [
      { pts: ellipsePts(r * 2.2, r * 2.2, 8, Math.PI / 8), base: 0, height: 0.5, color: shade(d.color, 0.8) },
      { pts: ellipsePts(r, r, 8, Math.PI / 8), base: 0.4, height: d.height, color: d.color },
    ];
  }
  if (d.type === "tree") {
    const R = Math.max(d.hx, d.hy),
      H = d.height;
    return treeParts(
      {
        trunkH: Math.max(1.5, H * 0.26), lowerH: H * 0.78, upperH: H,
        trunkR: clamp(R * 0.2, 0.5, 2.6), lowerR: R, upperR: R * 0.6,
        trunkColor: "#5c3a21", lowerColor: shade(d.color, 0.8), upperColor: shade(d.color, 1.2),
        // PR 54/57: variante gravada (nome antigo remapeado);
        // objeto ainda não sanitizado (preview/sync cru) cai na
        // mesma derivação do sanitize.
        variant:
          normalizeTreeVariant(d.variant) ||
          deriveTreeVariant({ id: d.id, cx: d.cx, cy: d.cy }),
        fitH: H,
      },
      mulberry32(d.seed >>> 0),
      d.hx / R,
      d.hy / R,
    );
  }
  if (d.type === "building") {
    const rnd = mulberry32(d.seed >>> 0),
      H = d.height;
    const parts = [{ pts: boxPts(0, 0, d.hx, d.hy), base: 0, height: H, color: d.color }];
    let top;
    if (rnd() < 0.5) {
      const th = H * (0.18 + rnd() * 0.18);
      parts.push({
        pts: boxPts((rnd() - 0.5) * d.hx * 0.3, (rnd() - 0.5) * d.hy * 0.3, d.hx * 0.62, d.hy * 0.62),
        base: H * 0.98, height: H + th, color: shade(d.color, 1.08),
      });
      top = H + th;
    } else {
      parts.push({ pts: boxPts(0, 0, d.hx * 1.03, d.hy * 1.03), base: H, height: H + 0.7, color: shade(d.color, 0.75) });
      top = H + 0.7;
    }
    parts.push({
      pts: boxPts(
        (rnd() - 0.5) * d.hx * 0.8, (rnd() - 0.5) * d.hy * 0.8,
        Math.max(0.8, d.hx * (0.12 + rnd() * 0.1)), Math.max(0.8, d.hy * (0.12 + rnd() * 0.1)),
      ),
      base: top - 0.1, height: top + 2 + rnd() * 2, color: shade(d.color, 0.6),
    });
    return parts;
  }
  if (isVehicle(d)) return vehicleParts(d, poleRuntime);
  if (d.type === "wall") return wallParts(d);
  if (d.type === "hut") return hutParts(d);
  if (d.type === "campfire") return campfireParts(d);
  if (d.type === "palm") return palmParts(d);
  if (d.type === "grassL" || d.type === "grassM" || d.type === "grassH") return grassParts(d);
  if (d.type === "loja") return lojaParts(d);
  if (d.type === "sobrado") return sobradoParts(d);
  if (d.type === "quiosque") return quiosqueParts(d);
  if (d.type === "ponto-de-onibus") return pontoDeOnibusParts(d);
  if (d.type === "caixa-dagua") return caixaDaguaParts(d);
  if (d.type === "armario-duas-portas") return armarioDuasPortasParts(d);
  if (d.type === "carteira-escolar") return carteiraEscolarParts(d);
  if (d.type === "mesa") return mesaParts(d);
  if (d.type === "janela") return janelaParts(d);
  if (d.type === "casa-terrea") return casaTerreaParts(d);
  if (d.type === "posto-de-gasolina") return postoDeGasolinaParts(d);
  if (d.type === "igreja") return igrejaParts(d);
  if (d.type === "barraca-de-rua") return barracaDeRuaParts(d);
  if (d.type === "totem-excentrico") return totemExcentricoParts(d);
  if (d.type === "maquina-desconhecida") return maquinaDesconhecidaParts(d);
  if (d.type === "monumento-impossivel") return monumentoImpossivelParts(d);
  if (d.type === "escultura-absurda") return esculturaAbsurdaParts(d);
  if (d.type === "portal-interdimensional") return portalParts(d);
  if (d.type === "padaria") return padariaParts(d);
  if (d.type === "vaso-de-planta") return vasoDePlantaParts(d);
  if (d.type === "caixa-de-correio") return caixaDeCorreioParts(d);
  if (d.type === "orelhao") return orelhaoParts(d);
  if (d.type === "cacamba-de-entulho") return cacambaDeEntulhoParts(d);
  if (d.type === "hidrante") return hidranteParts(d);
  if (d.type === "banco-publico") return bancoPublicoParts(d);
  if (d.type === "lixeira") return lixeiraParts(d);
  if (d.type === "semaforo") return semaforoParts(d);
  if (d.type === "torre-de-vigia") return torreDeVigiaParts(d);
  if (d.type === "galpao-industrial") return galpaoIndustrialParts(d);
  if (d.type === "tent") return tentParts(d);
  if (d.type === "prateleira") return prateleiraParts(d);
  if (d.type === "balcao-atendimento") return balcaoAtendimentoParts(d);
  if (d.type === "mesa-com-cadeiras") return mesaComCadeirasParts(d);
  if (d.type === "cama") return camaParts(d);
  if (d.type === "sofa") return sofaParts(d);
  if (d.type === "geladeira") return geladeiraParts(d);
  if (d.type === "fogao") return fogaoParts(d);
  if (d.type === "estante-livros") return estanteLivrosParts(d);
  if (d.type === "caixas-empilhadas") return caixasEmpilhadasParts(d);
  if (d.type === "barril") return barrilParts(d);
  if (d.type === "troncos-fogueira") return troncosFogueiraParts(d);
  if (d.type === "container") return containerParts(d);
  if (d.type === "antena-parabolica") return antenaParabolicaParts(d);
  if (d.type === "muro-tijolos-portao") return muroTijolosPortaoParts(d);
  if (d.type === "sacos-lixo") return sacosLixoParts(d);
  if (d.type === "barricada-sacos-areia") return barricadaSacosAreiaParts(d);
  if (d.type === "tenda-campanha") return tendaCampanhaParts(d);
  if (d.type === "caixa-municao") return caixaMunicaoParts(d);
  if (d.type === "rock") {
    const rnd = mulberry32(d.seed >>> 0);
    const parts = [];
    const mk = (scale, ox, oy, base, h, f, n) => {
      const a0 = rnd() * Math.PI,
        pts = [];
      for (let i = 0; i < n; i++) {
        const ang = a0 + (i * Math.PI * 2) / n,
          r = 0.72 + rnd() * 0.28;
        pts.push([
          ox + Math.cos(ang) * d.hx * scale * r,
          oy + Math.sin(ang) * d.hy * scale * r,
        ]);
      }
      parts.push({ pts, base, height: h, color: shade(d.color, f) });
    };
    mk(1, 0, 0, 0, d.height * 0.62, 1, 8);
    mk(0.62, (rnd() - 0.5) * d.hx * 0.5, (rnd() - 0.5) * d.hy * 0.5, d.height * 0.5, d.height, 1.12, 7);
    mk(0.4, d.hx * 0.65 * (rnd() < 0.5 ? -1 : 1), d.hy * 0.55 * (rnd() < 0.5 ? -1 : 1), 0, d.height * 0.36, 0.88, 6);
    return parts;
  }
  return [{ pts: localRing(d), base: 0, height: d.height, color: d.color }];
}

// ---------- modelos novos: veículos, muro, cabana, fogueira, palmeira, mato ----------
export const ellAt = (cx, cy, rx, ry, n = 10, off = 0) =>
  ellipsePts(rx, ry, n, off).map(([u, v]) => [u + cx, v + cy]);
/** Caixa girada (centro, meio-comprimento, meia-largura, ângulo) em metros locais. */
export function rotBox(cx, cy, hl, hw, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([u, v]) => [cx + u * c - v * s, cy + u * s + v * c]);
}

function vehiclePartsBase(d, poleRuntime = new Map()) {
  // PR 46: a geometria nasce no tamanho do spec; a escala é
  // aplicada por fora (`vehicleParts`), proporcional em tudo.
  const vs = VEHICLE_SPEC[d.type];
  const L = vs ? vs.hx : d.hx, W = vs ? vs.hy : d.hy, on = vehicleLit(d, poleRuntime);
  const hl = on ? HL_ON : HL_OFF, tl = on ? TL_ON : TL_OFF;
  const wheel = "#15151a";
  const parts = [];
  if (d.type === "car") {
    // frente do carro = +x local
    parts.push(
      { pts: boxPts(0, 0, L, W * 0.95), base: 0.4, height: 1.15, color: d.color },
      { pts: boxPts(-L * 0.12, 0, L * 0.5, W * 0.82), base: 1.15, height: 1.8, color: "#26303f" },
      { pts: boxPts(-L * 0.12, 0, L * 0.44, W * 0.74), base: 1.8, height: 1.95, color: shade(d.color, 1.1) },
      { pts: boxPts(L * 0.93, -W * 0.6, 0.12, 0.22), base: 0.65, height: 0.95, color: hl },
      { pts: boxPts(L * 0.93, W * 0.6, 0.12, 0.22), base: 0.65, height: 0.95, color: hl },
      { pts: boxPts(-L * 0.95, -W * 0.6, 0.1, 0.2), base: 0.65, height: 0.95, color: tl },
      { pts: boxPts(-L * 0.95, W * 0.6, 0.1, 0.2), base: 0.65, height: 0.95, color: tl },
    );
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        parts.push({ pts: boxPts(sx * L * 0.58, sy * W * 0.95, 0.45, 0.18), base: 0, height: 0.55, color: wheel });
    return parts;
  }
  if (d.type === "bus") {
    const win = on ? "#ffe8a3" : "#1f2937";
    parts.push(
      { pts: boxPts(0, 0, L, W), base: 0.45, height: 1.4, color: d.color },
      { pts: boxPts(0, 0, L * 0.985, W * 0.95), base: 1.4, height: 2.7, color: win }, // faixa de janelas (recuada)
      { pts: boxPts(0, 0, L, W), base: 2.7, height: 3.1, color: shade(d.color, 1.1) },
      { pts: boxPts(L - 0.12, 0, 0.14, W * 0.9), base: 1.2, height: 2.75, color: "#17202c" }, // para-brisa
      { pts: boxPts(-L * 0.2, 0, L * 0.28, W * 0.5), base: 3.1, height: 3.4, color: shade(d.color, 0.8) },
      { pts: boxPts(L - 0.05, -W * 0.7, 0.12, 0.22), base: 0.7, height: 1.1, color: hl },
      { pts: boxPts(L - 0.05, W * 0.7, 0.12, 0.22), base: 0.7, height: 1.1, color: hl },
      { pts: boxPts(-L + 0.05, -W * 0.7, 0.12, 0.2), base: 0.7, height: 1.1, color: tl },
      { pts: boxPts(-L + 0.05, W * 0.7, 0.12, 0.2), base: 0.7, height: 1.1, color: tl },
    );
    for (const sx of [-0.62, 0.55])
      for (const sy of [-1, 1])
        parts.push({ pts: boxPts(sx * L, sy * W * 0.98, 0.7, 0.18), base: 0, height: 0.8, color: wheel });
    return parts;
  }
  if (d.type === "metro") {
    // 3 vagões ligados por engates. Frente = +x; o último vagão fica em -x.
    const wl = 6, gap = 1.4, pitch = wl * 2 + gap;
    const win = on ? "#ffe8a3" : "#1f2937";
    for (let i = 0; i < 3; i++) {
      const ox = (1 - i) * pitch;
      parts.push(
        { pts: boxPts(ox, 0, wl, W * 0.97), base: 0.45, height: 1.1, color: shade(d.color, 0.6) },
        { pts: boxPts(ox, 0, wl, W), base: 1.1, height: 1.7, color: d.color },
        { pts: boxPts(ox, 0, wl * 0.985, W * 0.93), base: 1.7, height: 2.9, color: win },
        { pts: boxPts(ox, 0, wl, W), base: 2.9, height: 3.4, color: shade(d.color, 1.1) },
        { pts: boxPts(ox, 0, wl * 0.35, W * 0.45), base: 3.4, height: 3.7, color: shade(d.color, 0.8) },
        { pts: boxPts(ox + wl * 0.62, 0, 1.3, W * 0.7), base: 0.1, height: 0.6, color: wheel },
        { pts: boxPts(ox - wl * 0.62, 0, 1.3, W * 0.7), base: 0.1, height: 0.6, color: wheel },
      );
      if (i < 2) {
        const mid = ox - pitch / 2; // meio do vão entre este vagão e o seguinte
        parts.push(
          { pts: boxPts(mid, 0, gap / 2 + 0.55, W * 0.62), base: 0.7, height: 3.0, color: "#2c2c36" }, // fole
          { pts: boxPts(mid, 0, gap / 2 + 0.55, 0.22), base: 0.35, height: 0.7, color: "#5a5a66" }, // engate
        );
      }
    }
    parts.push(
      { pts: boxPts(L - 0.12, 0, 0.14, W * 0.88), base: 1.5, height: 2.85, color: "#17202c" }, // cabine
      { pts: boxPts(L - 0.05, -W * 0.6, 0.12, 0.25), base: 1.0, height: 1.5, color: hl },
      { pts: boxPts(L - 0.05, W * 0.6, 0.12, 0.25), base: 1.0, height: 1.5, color: hl },
      { pts: boxPts(-L + 0.05, -W * 0.6, 0.12, 0.25), base: 1.0, height: 1.5, color: tl },
      { pts: boxPts(-L + 0.05, W * 0.6, 0.12, 0.25), base: 1.0, height: 1.5, color: tl },
    );
    return parts;
  }
  if (d.type === "trator") {
    // Frente = +x. O traço é a roda traseira bem maior que a
    // dianteira (elipses em planta, como as rodas da bicicleta).
    parts.push(
      { pts: boxPts(0, 0, L, W * 0.9), base: 0.5, height: 1.1, color: d.color }, // chassi
      { pts: boxPts(L * 0.55, 0, L * 0.35, W * 0.7), base: 1.1, height: 1.6, color: shade(d.color, 0.8) }, // capô
      { pts: boxPts(L * 0.9, 0, 0.08, W * 0.6), base: 1.1, height: 1.6, color: "#26303f" }, // grade
      { pts: boxPts(-L * 0.25, 0, L * 0.45, W * 0.8), base: 1.1, height: 2.3, color: "#26303f" }, // cabine (vidro)
      { pts: boxPts(-L * 0.25, 0, L * 0.45, W * 0.8), base: 2.3, height: 2.45, color: shade(d.color, 1.1) }, // teto
      { pts: boxPts(L * 0.35, -W * 0.5, 0.08, 0.08), base: 1.6, height: 2.6, color: "#2b2b35" }, // chaminé
      { pts: ellAt(-L * 0.55, -W * 0.95, 0.85, 0.22, 10), base: 0, height: 1.7, color: wheel }, // roda traseira
      { pts: ellAt(-L * 0.55, W * 0.95, 0.85, 0.22, 10), base: 0, height: 1.7, color: wheel },
      { pts: ellAt(L * 0.62, -W * 0.95, 0.5, 0.2, 10), base: 0, height: 1.0, color: wheel }, // roda dianteira
      { pts: ellAt(L * 0.62, W * 0.95, 0.5, 0.2, 10), base: 0, height: 1.0, color: wheel },
      { pts: boxPts(L * 0.93, -W * 0.6, 0.12, 0.22), base: 0.65, height: 0.95, color: hl },
      { pts: boxPts(L * 0.93, W * 0.6, 0.12, 0.22), base: 0.65, height: 0.95, color: hl },
      { pts: boxPts(-L * 0.95, -W * 0.6, 0.1, 0.2), base: 0.65, height: 0.95, color: tl },
      { pts: boxPts(-L * 0.95, W * 0.6, 0.1, 0.2), base: 0.65, height: 0.95, color: tl },
    );
    return parts;
  }
  if (d.type === "rolo-compressor") {
    // Frente = +x. Rolo compactador de asfalto de verdade: UM
    // cilindro metálico horizontal largo na frente (substitui as
    // rodas dianteiras do trator) e rodas SOMENTE atrás. Corpo
    // tipo trator (chassi + capô + cabine do operador), faróis
    // embutidos na face do capô — nada projetado para fora do
    // envelope hx/hy. Todas as peças têm |x| <= L e |y| <= W.
    const drum = "#8a8f98"; // cilindro metálico
    parts.push(
      // --- cilindro dianteiro: diâmetro 1.5 m = altura 1.5 m,
      // largura 2.28 m (~hy); centro x = +1.74 m.
      { pts: ellAt(L * 0.62, 0, 0.75, W * 0.95, 12), base: 0, height: 1.5, color: drum }, // rolo dianteiro
      { pts: ellAt(L * 0.62, 0, 0.68, W * 0.88, 12), base: 1.5, height: 1.56, color: shade(drum, 0.7) }, // tampa do rolo
      { pts: boxPts(L * 0.62 + 0.72, 0, 0.05, W * 0.85), base: 0.9, height: 1.0, color: "#2b2b35" }, // raspador do rolo
      // --- braços do garfo que ligam o chassi às laterais do rolo
      { pts: boxPts(L * 0.55, -W * 0.8, 0.35, 0.12), base: 0.7, height: 1.0, color: shade(d.color, 0.8) },
      { pts: boxPts(L * 0.55, W * 0.8, 0.35, 0.12), base: 0.7, height: 1.0, color: shade(d.color, 0.8) },
      // --- corpo tipo trator
      { pts: boxPts(-L * 0.12, 0, L * 0.5, W * 0.6), base: 0.9, height: 1.35, color: d.color }, // chassi
      { pts: boxPts(L * 0.18, 0, L * 0.16, W * 0.5), base: 1.35, height: 1.7, color: shade(d.color, 0.8) }, // capô
      { pts: boxPts(L * 0.15, 0, 0.07, 0.07), base: 1.7, height: 2.4, color: "#2b2b35" }, // chaminé
      { pts: boxPts(-L * 0.35, 0, L * 0.35, W * 0.72), base: 1.35, height: 2.3, color: "#26303f" }, // cabine (vidro)
      { pts: boxPts(-L * 0.35, 0, L * 0.35, W * 0.72), base: 2.3, height: 2.45, color: shade(d.color, 1.1) }, // teto
      { pts: boxPts(-L * 0.05, 0, 0.12, 0.3), base: 1.35, height: 1.55, color: "#2b2b35" }, // console do operador
      { pts: boxPts(-L * 0.88, 0, L * 0.1, W * 0.55), base: 0.9, height: 1.4, color: shade(d.color, 0.85) }, // contrapeso traseiro
      // --- rodas SOMENTE atrás (diâmetro 1.2 m = altura 1.2 m)
      { pts: ellAt(-L * 0.75, -W * 0.78, 0.6, 0.2, 10), base: 0, height: 1.2, color: wheel }, // roda traseira
      { pts: ellAt(-L * 0.75, W * 0.78, 0.6, 0.2, 10), base: 0, height: 1.2, color: wheel },
      { pts: ellAt(-L * 0.75, -W * 0.78, 0.3, 0.1, 10), base: 1.2, height: 1.28, color: "#5a5a66" }, // cubo
      { pts: ellAt(-L * 0.75, W * 0.78, 0.3, 0.1, 10), base: 1.2, height: 1.28, color: "#5a5a66" },
      { pts: boxPts(-L * 0.75, -W * 0.78, 0.65, 0.24), base: 1.2, height: 1.35, color: shade(d.color, 0.8) }, // para-lama
      { pts: boxPts(-L * 0.75, W * 0.78, 0.65, 0.24), base: 1.2, height: 1.35, color: shade(d.color, 0.8) },
      // --- faróis EMBUTIDOS na face do capô (x máx. 0.942 < face 0.952)
      { pts: boxPts(L * 0.315, -W * 0.35, 0.06, 0.16), base: 1.0, height: 1.3, color: hl },
      { pts: boxPts(L * 0.315, W * 0.35, 0.06, 0.16), base: 1.0, height: 1.3, color: hl },
      { pts: boxPts(-L * 0.97, -W * 0.5, 0.08, 0.16), base: 1.0, height: 1.3, color: tl },
      { pts: boxPts(-L * 0.97, W * 0.5, 0.08, 0.16), base: 1.0, height: 1.3, color: tl },
    );
    return parts;
  }
  if (d.type === "caminhao") {
    // Frente = +x. Cabine + baú bem separados, 6 rodas (3 eixos)
    // — é o que o distingue do carro/ônibus de 4 rodas.
    parts.push(
      { pts: boxPts(0, 0, L, W * 0.8), base: 0.35, height: 0.5, color: "#2b2b35" }, // longarina
      { pts: boxPts(L * 0.68, 0, L * 0.28, W * 0.95), base: 0.45, height: 1.9, color: d.color }, // cabine
      { pts: boxPts(L * 0.93, 0, 0.12, W * 0.85), base: 1.2, height: 1.85, color: "#17202c" }, // para-brisa
      { pts: boxPts(L * 0.68, 0, L * 0.28, W * 0.95), base: 1.9, height: 2.05, color: shade(d.color, 1.1) }, // teto
      { pts: boxPts(-L * 0.28, 0, L * 0.62, W * 0.98), base: 0.5, height: 3.0, color: "#c8c8ce" }, // baú
      { pts: boxPts(L * 0.62, -W * 0.98, 0.45, 0.18), base: 0, height: 0.8, color: wheel }, // eixo dianteiro
      { pts: boxPts(L * 0.62, W * 0.98, 0.45, 0.18), base: 0, height: 0.8, color: wheel },
      { pts: boxPts(-L * 0.5, -W * 0.98, 0.45, 0.18), base: 0, height: 0.8, color: wheel }, // eixo traseiro 1
      { pts: boxPts(-L * 0.5, W * 0.98, 0.45, 0.18), base: 0, height: 0.8, color: wheel },
      { pts: boxPts(-L * 0.8, -W * 0.98, 0.45, 0.18), base: 0, height: 0.8, color: wheel }, // eixo traseiro 2
      { pts: boxPts(-L * 0.8, W * 0.98, 0.45, 0.18), base: 0, height: 0.8, color: wheel },
      { pts: boxPts(L * 0.93, -W * 0.6, 0.12, 0.22), base: 0.7, height: 1.1, color: hl },
      { pts: boxPts(L * 0.93, W * 0.6, 0.12, 0.22), base: 0.7, height: 1.1, color: hl },
      { pts: boxPts(-L * 0.95, -W * 0.6, 0.1, 0.2), base: 0.7, height: 1.1, color: tl },
      { pts: boxPts(-L * 0.95, W * 0.6, 0.1, 0.2), base: 0.7, height: 1.1, color: tl },
    );
    return parts;
  }

  if (d.type === "caminhao-comboio") {
    // Frente = +x. Cabine + caçamba com lona arqueada (degraus)
    // + bancos laterais aparentes: transporte de tropa/carga,
    // distinto do baú fechado do caminhão comum. 18 peças.
    parts.push(
      { pts: boxPts(0, 0, L, W * 0.8), base: 0.35, height: 0.55, color: "#2b2b35" },
      { pts: boxPts(L * 0.72, 0, L * 0.24, W * 0.95), base: 0.5, height: 1.95, color: d.color }, // cabine
      { pts: boxPts(L * 0.94, 0, 0.1, W * 0.85), base: 1.25, height: 1.9, color: "#17202c" },
      { pts: boxPts(L * 0.72, 0, L * 0.24, W * 0.95), base: 1.95, height: 2.1, color: shade(d.color, 0.85) },
      { pts: boxPts(-L * 0.3, 0, L * 0.64, W * 0.98), base: 0.55, height: 1.45, color: shade(d.color, 0.9) }, // caçamba
      { pts: boxPts(-L * 0.3, 0, L * 0.64, W * 0.92), base: 1.45, height: 2.75, color: shade(d.color, 1.18) }, // lona
      { pts: boxPts(-L * 0.3, 0, L * 0.64, W * 0.55), base: 2.75, height: 3.35, color: shade(d.color, 1.28) }, // arco da lona
      { pts: boxPts(-L * 0.94, 0, 0.08, W * 0.7), base: 1.5, height: 2.7, color: "#23281c" }, // abertura traseira
    );
    for (const sx of [0.66, -0.42, -0.8]) for (const sy of [-1, 1])
      parts.push({ pts: boxPts(sx * L, sy * W * 0.98, 0.48, 0.18), base: 0, height: 0.85, color: wheel });
    parts.push(
      { pts: boxPts(L * 0.95, -W * 0.6, 0.1, 0.22), base: 0.75, height: 1.15, color: hl },
      { pts: boxPts(L * 0.95, W * 0.6, 0.1, 0.22), base: 0.75, height: 1.15, color: hl },
      { pts: boxPts(-L * 0.96, -W * 0.6, 0.08, 0.2), base: 0.75, height: 1.15, color: tl },
      { pts: boxPts(-L * 0.96, W * 0.6, 0.08, 0.2), base: 0.75, height: 1.15, color: tl },
    );
    return parts;
  }
  if (d.type === "jipe-militar") {
    // Frente = +x. Aberto: para-brisa dobrável, bancos, arco de
    // capota e estepe atrás — sem teto fechado (≠ carro). 18 peças.
    parts.push(
      { pts: boxPts(0, 0, L, W * 0.95), base: 0.4, height: 1.05, color: d.color }, // carroceria
      { pts: boxPts(L * 0.55, 0, L * 0.38, W * 0.9), base: 1.05, height: 1.3, color: shade(d.color, 1.1) }, // capô
      { pts: boxPts(L * 0.16, 0, 0.08, W * 0.85), base: 1.3, height: 2.0, color: "#26303f" }, // para-brisa
      { pts: boxPts(-L * 0.18, -W * 0.45, L * 0.3, W * 0.38), base: 1.05, height: 1.35, color: "#3a402e" }, // banco
      { pts: boxPts(-L * 0.18, W * 0.45, L * 0.3, W * 0.38), base: 1.05, height: 1.35, color: "#3a402e" },
      { pts: boxPts(-L * 0.68, 0, L * 0.26, W * 0.85), base: 1.05, height: 1.32, color: "#3a402e" }, // banco traseiro
      { pts: boxPts(-L * 0.42, -W * 0.92, 0.07, 0.07), base: 1.3, height: 2.05, color: "#2b2b35" }, // arco capota
      { pts: boxPts(-L * 0.42, W * 0.92, 0.07, 0.07), base: 1.3, height: 2.05, color: "#2b2b35" },
      { pts: boxPts(-L * 0.42, 0, 0.07, W * 0.92), base: 2.0, height: 2.08, color: "#2b2b35" },
      { pts: ellAt(-L * 1.0, 0, 0.16, W * 0.55, 10), base: 0.7, height: 1.55, color: wheel }, // estepe
    );
    for (const sx of [-0.62, 0.62]) for (const sy of [-1, 1])
      parts.push({ pts: ellAt(sx * L, sy * W * 0.98, 0.46, 0.2, 10), base: 0, height: 0.92, color: wheel });
    parts.push(
      { pts: boxPts(L * 0.96, -W * 0.62, 0.1, 0.2), base: 0.8, height: 1.15, color: hl },
      { pts: boxPts(L * 0.96, W * 0.62, 0.1, 0.2), base: 0.8, height: 1.15, color: hl },
      { pts: boxPts(-L * 0.96, -W * 0.62, 0.08, 0.18), base: 0.8, height: 1.15, color: tl },
      { pts: boxPts(-L * 0.96, W * 0.62, 0.08, 0.18), base: 0.8, height: 1.15, color: tl },
    );
    return parts;
  }
  if (d.type === "moto") {
    // Frente = +x. Duas rodas alinhadas, tanque, banco comprido
    // (piloto + garupa), guidão e farol redondo. 11 peças.
    parts.push(
      { pts: ellAt(L * 0.72, 0, 0.34, 0.09, 12), base: 0, height: 0.68, color: wheel },
      { pts: ellAt(-L * 0.72, 0, 0.34, 0.09, 12), base: 0, height: 0.68, color: wheel },
      { pts: boxPts(-L * 0.05, 0, L * 0.55, 0.16), base: 0.42, height: 0.72, color: "#2b2b35" }, // motor/quadro
      { pts: ellAt(L * 0.28, 0, L * 0.3, 0.24, 10), base: 0.72, height: 1.02, color: d.color }, // tanque
      { pts: boxPts(-L * 0.42, 0, L * 0.42, 0.2), base: 0.82, height: 1.0, color: "#17171c" }, // banco piloto+garupa
      { pts: boxPts(L * 0.58, 0, 0.07, 0.07), base: 0.6, height: 1.22, color: "#55555f" }, // garfo
      { pts: boxPts(L * 0.52, 0, 0.07, 0.42), base: 1.18, height: 1.3, color: "#23232c" }, // guidão
      { pts: ellAt(L * 0.78, 0, 0.13, 0.15, 10), base: 0.82, height: 1.12, color: hl }, // farol
      { pts: boxPts(-L * 0.88, 0, 0.07, 0.11), base: 0.78, height: 0.96, color: tl },
      { pts: boxPts(-L * 0.25, W * 0.75, L * 0.42, 0.09), base: 0.32, height: 0.46, color: "#8a8f98" }, // escapamento
      { pts: boxPts(L * 0.05, -W * 0.6, L * 0.3, 0.08), base: 0.3, height: 0.42, color: "#3a3a44" },
    );
    return parts;
  }
  // bicicleta (frente = +x)
  return [
    { pts: ellAt(L * 0.68, 0, 0.36, 0.05, 10), base: 0, height: 0.55, color: wheel },
    { pts: ellAt(-L * 0.68, 0, 0.36, 0.05, 10), base: 0, height: 0.55, color: wheel },
    { pts: boxPts(0, 0, L * 0.62, 0.05), base: 0.42, height: 0.5, color: d.color },
    { pts: boxPts(-L * 0.3, 0, 0.05, 0.05), base: 0.42, height: 0.85, color: d.color },
    { pts: boxPts(-L * 0.32, 0, 0.2, 0.09), base: 0.85, height: 0.93, color: "#1d1d22" },
    { pts: boxPts(L * 0.62, 0, 0.05, 0.05), base: 0.5, height: 0.98, color: "#555555" },
    { pts: boxPts(L * 0.62, 0, 0.06, 0.3), base: 0.98, height: 1.05, color: "#333333" },
    { pts: boxPts(L * 0.74, 0, 0.07, 0.1), base: 0.7, height: 0.88, color: hl },
    { pts: boxPts(-L * 0.78, 0, 0.05, 0.08), base: 0.55, height: 0.7, color: tl },
  ];
}

/**
 * PR 46: peças do veículo na escala editável (`d.scale`,
 * 0,4×–3×). Escala proporcional: planta, base e altura — um
 * carro 2× é o mesmo desenho duas vezes maior, rodas e
 * faróis inclusive. Sem `scale` (save antigo), idêntico a antes.
 */
export function vehicleParts(d, poleRuntime = new Map()) {
  const parts = vehiclePartsBase(d, poleRuntime);
  const s = vehicleScale(d);
  if (s === 1) return parts;
  return parts.map((p) => ({
    ...p,
    pts: p.pts.map(([u, v]) => [u * s, v * s]),
    base: p.base * s,
    height: p.height * s,
  }));
}

/**
 * PR 64 — feixe de luz no chão à frente do veículo com os
 * faróis acesos: UMA feição de gradiente (textura de cone
 * suave de `map/light-glow.js`, camada symbol deitada no
 * chão, igual à poça dos postes), no lugar dos 2 cones de
 * `fill` sobrepostos cujas bordas duras viravam faixas e se
 * cruzavam com a luz do poste vizinho. O ponto fica no centro
 * do alcance (`r` = metade do alcance em metros, a textura
 * quadrada cobre o cone inteiro), `rot` é o `icon-rotate` em
 * graus (horário; a textura aponta para +x/leste, então
 * rot = -graus do `rot` do veículo) e `o` a opacidade-base —
 * a intensidade por período entra na camada, como nos postes.
 * Acompanha direção, escala do veículo (alcance proporcional)
 * e vale para todo veículo com `beam` no spec. Veículo
 * tombado (pitch/roll) mantém o feixe no chão à frente, como
 * o glow do poste elevado (PR 29): é luz no chão, não volume.
 */
export function vehicleBeams(d, poleRuntime = new Map()) {
  if (!vehicleLit(d, poleRuntime)) return null;
  const spec = VEHICLE_SPEC[d.type];
  if (!spec || !Number.isFinite(Number(spec.beam))) return null;
  const s = vehicleScale(d);
  const L = (Number.isFinite(Number(d.hx)) ? Number(d.hx) : spec.hx * s);
  const B = Number(spec.beam) * s;
  // PR 51: null não é 0 — veículo torto sem centro não gera feixe.
  const isNum = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));
  if (!(B > 0) || !isNum(d.cx) || !isNum(d.cy)) return null;
  const [cx, cy] = localToLngLat(d, L - 0.2 * s + B / 2, 0);
  return [
    {
      type: "Feature",
      properties: {
        r: B / 2,
        o: GLOW_BASE_OPACITY_BEAM,
        rot: -((Number(d.rot) || 0) * 180) / Math.PI,
        icon: GLOW_IMAGE_BEAM,
      },
      geometry: { type: "Point", coordinates: [cx, cy] },
    },
  ];
}

/** Muro/cerca: caminho livre; cada trecho vira um retângulo fino (pontas quadradas), tudo no mesmo objeto. */
export function wallParts(d) {
  const hw = (d.w || 1.2) / 2,
    pts = d.pts || [],
    out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i],
      [x2, y2] = pts[i + 1];
    const len = Math.hypot(x2 - x1, y2 - y1) || 1e-6;
    const ux = (x2 - x1) / len,
      uy = (y2 - y1) / len;
    const ax = x1 - ux * hw, ay = y1 - uy * hw, bx = x2 + ux * hw, by = y2 + uy * hw;
    const nx = -uy * hw, ny = ux * hw;
    out.push({
      pts: [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]],
      base: 0,
      height: d.height,
      color: d.color,
    });
  }
  return out;
}

export function hutParts(d) {
  const H = d.height, wallH = H * 0.55, hx = d.hx, hy = d.hy;
  const roof = shade(d.color, 0.55);
  const parts = [{ pts: boxPts(0, 0, hx, hy), base: 0, height: wallH, color: d.color }];
  // telhado de duas águas em degraus (cumeeira ao longo de x)
  for (let k = 0; k < 3; k++)
    parts.push({
      pts: boxPts(0, 0, hx * 1.12, hy * (1.18 - 0.34 * k)),
      base: wallH + (k * (H - wallH)) / 3,
      height: wallH + ((k + 1) * (H - wallH)) / 3,
      color: shade(roof, 1 + 0.07 * k),
    });
  parts.push(
    { pts: boxPts(hx, 0, 0.14, Math.max(0.35, hy * 0.22)), base: 0, height: wallH * 0.78, color: "#3b2414" }, // porta (+x)
    { pts: boxPts(0, hy, Math.max(0.3, hx * 0.18), 0.12), base: wallH * 0.45, height: wallH * 0.82, color: "#cfe9ff" },
    { pts: boxPts(0, -hy, Math.max(0.3, hx * 0.18), 0.12), base: wallH * 0.45, height: wallH * 0.82, color: "#cfe9ff" },
    { pts: boxPts(-hx * 0.5, hy * 0.3, 0.45, 0.45), base: wallH, height: H + 0.7, color: "#6b6b73" }, // chaminé
  );
  return parts;
}

export function campfireParts(d) {
  const R = Math.max(d.hx, d.hy), rnd = mulberry32(d.seed >>> 0);
  const parts = [{ pts: ellAt(0, 0, R * 0.5, R * 0.5, 10), base: 0, height: 0.06, color: "#2a2420" }];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI * 2) / 8 + rnd() * 0.3;
    parts.push({
      pts: ellAt(Math.cos(a) * R * 0.88, Math.sin(a) * R * 0.88, R * 0.17, R * 0.15, 6, rnd()),
      base: 0, height: 0.28 + rnd() * 0.14, color: shade("#8c8c94", 0.85 + rnd() * 0.25),
    });
  }
  const a0 = rnd() * Math.PI;
  for (let k = 0; k < 4; k++) {
    const ang = a0 + (k * Math.PI) / 4 * (k % 2 ? 1 : 1) + (k >= 2 ? Math.PI / 2 : 0);
    parts.push({
      pts: rotBox(0, 0, R * 0.62, R * 0.09, ang),
      base: k >= 2 ? 0.26 : 0, height: k >= 2 ? 0.5 : 0.26,
      color: shade(d.color, 0.85 + (k % 2) * 0.25),
    });
  }
  return parts;
}

/**
 * Chamas (camada própria, atualizada a ~10 Hz só quando há fogueiras).
 *
 * PR 20 — refeita: antes cada chama era UM cilindro extrudado do
 * chão ao topo, com altura e raio escalando com o tamanho do
 * desenho (`sc = R/1.3` sem teto): uma fogueira de 4 m de raio
 * gerava uma chama de ~5 m de altura e 1,6 m de raio — um tubo
 * laranja, não fogo. Agora a chama é da fogueira, não do terreno:
 * a escala trava (0,7–1,4), a altura máxima é ~1,2 m no tamanho
 * padrão, e cada chama afunila em 3 degraus (base larga → ponta
 * fina), com uma leve oscilação lateral por degrau — um cone
 * tremeluzente, não um cilindro.
 */
export function fireFeatures(d, t) {
  const R = Math.max(d.hx, d.hy);
  const sc = clamp(R / 1.3, 0.7, 1.4); // escala da chama, travada
  // PR 29 — eixo Z: as chamas nascem sobre a fogueira elevada
  // (não passam por `objectFeatures`, então o offset entra aqui).
  const z = d.zOffset || 0;
  const ph = Math.abs(d.cx * 1e5) % 6.28;
  const fl = (k) => 0.78 + 0.22 * Math.sin(t * (7 + k * 2.3) + ph * (1 + k)) + 0.08 * Math.sin(t * 13 + ph + k);
  // [raio (fração do raio da fogueira, travado em 0,8–2,2 m), cor, altura máx. da chama (m), k]
  const layers = [
    [0.3, "#ff6a1a", 0.9, 0],
    [0.21, "#ffa81f", 0.68, 1],
    [0.12, "#fff0a0", 0.48, 2],
  ];
  // degraus da chama: [fração da altura inicial, fração da altura final, fração do raio]
  const steps = [
    [0, 0.5, 1],
    [0.5, 0.8, 0.68],
    [0.8, 1, 0.36],
  ];
  const out = [];
  for (const [rf, color, hh, k] of layers) {
    const r = clamp(R, 0.8, 2.2) * rf;
    const top = 0.25 + hh * sc * fl(k); // nasce entre as toras (0,25 m)
    for (let j = 0; j < steps.length; j++) {
      const [h0, h1, rr] = steps[j];
      // a ponta "lambe" para os lados um pouco mais que a base
      const ox = 0.06 * Math.sin(t * 5 + k + ph + j * 1.3) * sc;
      const oy = 0.06 * Math.cos(t * 4.3 + k + j) * sc;
      out.push({
        type: "Feature",
        properties: { color, base: z + 0.25 + (top - 0.25) * h0, height: z + 0.25 + (top - 0.25) * h1 },
        geometry: { type: "Polygon", coordinates: [placeRing(d, ellAt(ox, oy, r * rr, r * rr, 8, k * 0.4 + j * 0.2))] },
      });
    }
  }
  return out;
}

/**
 * Atualiza a camada de chamas das fogueiras.
 * Original (seção 5a): lia `mapLoaded`, `map` e `state` globais e
 * guardava `fireHad` num `let` do módulo. Aqui o estado do
 * "já tinha fogo" vive no objeto `fire` passado pelo chamador
 * (runtime de `createDrawings()`), e o mapa vem de `runtime.map`
 * ou de `hooks.fireSource`/`hooks.map`. Sem mapa carregado, não
 * faz nada — igual ao original.
 */
export function tickFire({ state, runtime = {}, hooks = {}, fire = null }, now) {
  const mapLoaded = runtime.mapLoaded || false;
  if (!mapLoaded) return;
  const map = hooks.map || runtime.map;
  const src = hooks.fireSource || (map && typeof map.getSource === "function" ? map.getSource("fire-source") : null);
  if (!src) return;
  const st = fire || { had: false };
  const list = state.drawings.filter((d) => d.type === "campfire");
  if (!list.length) {
    if (st.had) {
      st.had = false;
      src.setData(EMPTY_FC);
    }
    return;
  }
  st.had = true;
  const zoom = hooks.getZoom ? hooks.getZoom() : map && typeof map.getZoom === "function" ? map.getZoom() : 99;
  if (zoom < 15) return;
  const t = now / 1000;
  src.setData(fcOf(list.flatMap((d) => fireFeatures(d, t))));
}

/** Palmeira: tronco curvado em 3 segmentos + coroa de folhas (2 níveis + pontas caídas) + cocos.
 * PR 20: as pontas caídas agora nascem penduradas sob a folha (base = base da folha − 0,3 u,
 * com 0,1 u de sobreposição) — antes ficavam 0,8 u abaixo da folha, um triângulo solto no ar.
 * Todo o resto (tronco, cocos, folhas) continua VERBATIM da seção 5a. */
export function palmParts(d) {
  const H = d.height, R = Math.max(d.hx, d.hy), rnd = mulberry32(d.seed >>> 0);
  const u = H / 9;
  const tr = clamp(H * 0.035, 0.2, 0.7);
  const la = rnd() * Math.PI * 2, lean = H * 0.1;
  const off = (t) => [Math.cos(la) * lean * t * t, Math.sin(la) * lean * t * t];
  const parts = [];
  const segs = [[0, 0.36, 0], [0.34, 0.68, 0.45], [0.66, 0.93, 0.8]];
  segs.forEach(([b, t, o], i) => {
    const [ox, oy] = off(o);
    parts.push({ pts: ellAt(ox, oy, tr * (1 - 0.13 * i), tr * (1 - 0.13 * i), 8), base: b * H, height: t * H, color: i % 2 ? "#9b7a50" : "#8b6a43" });
  });
  const H0 = H * 0.93, [cx, cy] = off(1);
  parts.push({ pts: ellAt(cx, cy, tr * 1.7, tr * 1.7, 8), base: Math.max(0.05, H0 - 0.5 * u), height: H0 + 0.1 * u, color: "#5b3a1e" }); // cocos
  const n = 8, a0 = rnd() * Math.PI;
  for (let k = 0; k < n; k++) {
    const ang = a0 + (k * Math.PI * 2) / n + (rnd() - 0.5) * 0.25;
    const Lf = R * (0.92 + rnd() * 0.2);
    const upper = k % 2 === 0;
    const col = shade(d.color, upper ? 1.15 : 0.82);
    const c = Math.cos(ang), s = Math.sin(ang);
    const place = (loc) => loc.map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
    const w0 = R * 0.1, w1 = R * 0.26;
    const b = Math.max(0.05, H0 - (upper ? 0.15 : 0.7) * u);
    parts.push({
      pts: place([[0, -w0], [Lf * 0.38, -w1], [Lf * 0.78, -w1 * 0.6], [Lf, 0], [Lf * 0.78, w1 * 0.6], [Lf * 0.38, w1], [0, w0]]),
      base: b, height: b + 0.42 * u, color: col, sway: 3,
    });
    const tb = Math.max(0.05, b - 0.3 * u); // ponta caída: pendurada SOB a folha (encosta nela), não flutuando 0,8 u abaixo — antes era H0 - (1,35 ou 1,9) u e ficava um triângulo solto no ar
    parts.push({
      pts: place([[Lf * 0.6, -w1 * 0.7], [Lf * 1.04, 0], [Lf * 0.6, w1 * 0.7]]),
      base: tb, height: tb + 0.4 * u, color: shade(col, 0.9), sway: 3,
    });
  }
  parts.push({ pts: ellAt(cx, cy, R * 0.14, R * 0.14, 8), base: H0 + 0.1 * u, height: H0 + 0.5 * u, color: shade(d.color, 1.3), sway: 3 });
  return parts;
}

/**
 * Mato: pontinhas verticais mínimas.
 *
 * PR 28 — refeito a pedido: o desenho do PR 20 (mancha irregular
 * do solo + 9/11/14 tufos de 5 lâminas irradiando = 46/56/71
 * peças) era volumoso e poluído no mapa. Agora cada mato é só um
 * punhado de espetinhos verticais estreitos: triângulos finos com
 * a ponta quase sobre a base (desvio horizontal pequeno), sem
 * mancha de solo, em quantidade pequena (9/12/15) e com variação
 * discreta de altura/cor por seed. Baixo/médio/alto seguem se
 * diferenciando pela altura e pela quantidade; o balanço (sway)
 * do médio/alto é mantido.
 */
export function grassParts(d) {
  const rnd = mulberry32(d.seed >>> 0);
  const n = { grassL: 9, grassM: 12, grassH: 15 }[d.type];
  const sway = d.type === "grassL" ? 0 : 4;
  const parts = [];
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * 0.8;
    const px = Math.cos(a) * d.hx * rr, py = Math.sin(a) * d.hy * rr;
    // espetinho vertical: base estreita perpendicular a um desvio
    // horizontal bem pequeno — a ponta fica quase sobre a base.
    const lean = rnd() * Math.PI * 2;
    const drift = 0.04 + rnd() * 0.1;
    const w = 0.05 + rnd() * 0.05;
    const tip = [px + Math.cos(lean) * drift, py + Math.sin(lean) * drift];
    const nx = -Math.sin(lean) * w, ny = Math.cos(lean) * w;
    const h = Math.max(0.08, d.height * (0.65 + rnd() * 0.5));
    parts.push({
      pts: [tip, [px + nx, py + ny], [px - nx, py - ny]],
      base: 0,
      height: h,
      color: shade(d.color, 0.9 + rnd() * 0.2),
      sway,
    });
  }
  return parts;
}
/** Loja térrea (PR 20): paredes, laje, placa na fachada (+x), toldo, porta e vitrines. Determinística (sem seed). */
export function lojaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const winW = Math.max(0.3, hy * 0.2);
  return [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H * 0.88, color: d.color },
    { pts: boxPts(0, 0, hx * 1.04, hy * 1.04), base: H * 0.88, height: H, color: shade(d.color, 0.75) }, // laje
    { pts: boxPts(hx * 0.98, 0, 0.14, hy * 0.55), base: H * 0.68, height: H * 0.88, color: "#f5f0e6" }, // placa
    { pts: boxPts(hx * 1.02, 0, 0.35, hy * 0.85), base: H * 0.46, height: H * 0.49, color: shade(d.color, 0.7) }, // toldo
    { pts: boxPts(hx, 0, 0.14, Math.max(0.35, hy * 0.2)), base: 0, height: H * 0.44, color: "#3b2414" }, // porta
    { pts: boxPts(hx, -hy * 0.55, 0.12, winW), base: H * 0.18, height: H * 0.4, color: "#cfe9ff" }, // vitrine
    { pts: boxPts(hx, hy * 0.55, 0.12, winW), base: H * 0.18, height: H * 0.4, color: "#cfe9ff" }, // vitrine
  ];
}

/** Sobrado (PR 20): dois andares + telhado em 2 degraus, porta e janelas nos dois pisos. Determinística (sem seed). */
export function sobradoParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const roof = shade(d.color, 0.55);
  const win = (y, b, t) => ({ pts: boxPts(0, y, Math.max(0.3, hx * 0.15), 0.12), base: b, height: t, color: "#cfe9ff" });
  return [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H * 0.48, color: d.color }, // térreo
    { pts: boxPts(0, 0, hx * 0.92, hy * 0.92), base: H * 0.48, height: H * 0.8, color: shade(d.color, 1.08) }, // andar de cima
    { pts: boxPts(0, 0, hx * 1.02, hy * 1.1), base: H * 0.8, height: H * 0.9, color: roof }, // telhado (degrau 1)
    { pts: boxPts(0, 0, hx * 1.02, hy * 0.76), base: H * 0.9, height: H, color: shade(roof, 1.12) }, // telhado (degrau 2)
    { pts: boxPts(hx, 0, 0.14, Math.max(0.35, hy * 0.22)), base: 0, height: H * 0.3, color: "#3b2414" }, // porta (+x)
    win(hy, H * 0.2, H * 0.36),
    win(-hy, H * 0.2, H * 0.36),
    win(hy * 0.92, H * 0.56, H * 0.72),
    win(-hy * 0.92, H * 0.56, H * 0.72),
  ];
}

/** Quiosque de praça (PR 20): 4 postes, balcão e telhado com cumeeira. Determinística (sem seed). */
export function quiosqueParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const parts = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      parts.push({ pts: boxPts(sx * hx * 0.8, sy * hy * 0.8, 0.18, 0.18), base: 0, height: H * 0.75, color: shade(d.color, 0.6) });
  parts.push(
    { pts: boxPts(0, 0, hx * 0.62, hy * 0.62), base: 0, height: H * 0.34, color: shade(d.color, 0.8) }, // balcão
    { pts: boxPts(0, 0, hx * 1.12, hy * 1.12), base: H * 0.75, height: H * 0.88, color: d.color }, // telhado
    { pts: boxPts(0, 0, hx * 0.5, hy * 0.5), base: H * 0.88, height: H, color: shade(d.color, 1.1) }, // cumeeira
  );
  return parts;
}

/** Ponto de ônibus (PR 20): cobertura, painel traseiro, banco e 2 postes; frente aberta (+y). Determinística (sem seed). */
export function pontoDeOnibusParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const post = shade(d.color, 0.6);
  return [
    { pts: boxPts(0, 0, hx * 1.05, hy * 1.05), base: H * 0.86, height: H, color: shade(d.color, 0.8) }, // cobertura
    { pts: boxPts(0, -hy * 0.85, hx * 0.95, 0.08), base: 0, height: H * 0.86, color: d.color }, // painel traseiro
    { pts: boxPts(0, -hy * 0.4, hx * 0.8, 0.28), base: H * 0.16, height: H * 0.2, color: post }, // banco
    { pts: boxPts(-hx * 0.85, hy * 0.85, 0.12, 0.12), base: 0, height: H * 0.86, color: post }, // poste
    { pts: boxPts(hx * 0.85, hy * 0.85, 0.12, 0.12), base: 0, height: H * 0.86, color: post }, // poste
  ];
}

/** Caixa-d'água (PR 20): tanque cilíndrico com tampa sobre 4 pés. Determinística (sem seed). */
export function caixaDaguaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const parts = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      parts.push({ pts: boxPts(sx * hx * 0.55, sy * hy * 0.55, 0.14, 0.14), base: 0, height: H * 0.55, color: shade(d.color, 0.6) });
  parts.push(
    { pts: ellAt(0, 0, hx * 0.72, hy * 0.72, 12), base: H * 0.55, height: H * 0.88, color: d.color }, // tanque
    { pts: ellAt(0, 0, hx * 0.78, hy * 0.78, 12), base: H * 0.88, height: H, color: shade(d.color, 0.75) }, // tampa
  );
  return parts;
}

/**
 * Armário de duas portas (PR 29): corpo + 2 portas na frente
 * (+y) + 2 puxadores. Determinística (sem seed). As portas são
 * finas e mais escuras que o corpo, para se distinguirem de cima.
 */
export function armarioDuasPortasParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const door = shade(d.color, 0.72);
  const handle = "#2b2b35";
  return [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H, color: d.color }, // corpo
    { pts: boxPts(-hx * 0.48, hy * 0.98, hx * 0.44, 0.08), base: 0, height: H * 0.94, color: door }, // porta esquerda
    { pts: boxPts(hx * 0.48, hy * 0.98, hx * 0.44, 0.08), base: 0, height: H * 0.94, color: door }, // porta direita
    { pts: boxPts(-hx * 0.08, hy * 1.02, 0.05, 0.06), base: H * 0.42, height: H * 0.58, color: handle }, // puxador esquerdo
    { pts: boxPts(hx * 0.08, hy * 1.02, 0.05, 0.06), base: H * 0.42, height: H * 0.58, color: handle }, // puxador direito
    { pts: boxPts(0, 0, hx * 1.02, hy * 1.02), base: H, height: H * 1.04, color: shade(d.color, 0.85) }, // topo
  ];
}

/**
 * Carteira escolar (PR 29): tampo + 2 painéis laterais +
 * assento + encosto + 2 pés da cadeira, num só desenho.
 * A mesa fica na metade -y; a cadeira, na metade +y.
 * Determinística (sem seed).
 */
export function carteiraEscolarParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const leg = shade(d.color, 0.6);
  return [
    { pts: boxPts(0, -hy * 0.42, hx * 0.9, hy * 0.4), base: H * 0.62, height: H * 0.68, color: d.color }, // tampo
    { pts: boxPts(-hx * 0.82, -hy * 0.42, 0.08, hy * 0.38), base: 0, height: H * 0.62, color: leg }, // painel esquerdo
    { pts: boxPts(hx * 0.82, -hy * 0.42, 0.08, hy * 0.38), base: 0, height: H * 0.62, color: leg }, // painel direito
    { pts: boxPts(0, hy * 0.45, hx * 0.42, hy * 0.32), base: H * 0.38, height: H * 0.44, color: shade(d.color, 0.85) }, // assento
    { pts: boxPts(0, hy * 0.86, hx * 0.42, 0.08), base: H * 0.44, height: H, color: shade(d.color, 0.8) }, // encosto
    { pts: boxPts(-hx * 0.3, hy * 0.45, 0.06, 0.06), base: 0, height: H * 0.38, color: leg }, // pé da cadeira
    { pts: boxPts(hx * 0.3, hy * 0.45, 0.06, 0.06), base: 0, height: H * 0.38, color: leg }, // pé da cadeira
  ];
}

/** Mesa (PR 29): tampo + 4 pés. Determinística (sem seed). */
export function mesaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const leg = shade(d.color, 0.6);
  const parts = [{ pts: boxPts(0, 0, hx, hy), base: H * 0.82, height: H, color: d.color }]; // tampo
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      parts.push({ pts: boxPts(sx * hx * 0.8, sy * hy * 0.8, 0.12, 0.12), base: 0, height: H * 0.82, color: leg });
  return parts;
}

/**
 * Janela como prop de parede (PR 29, opção (a) do relatório
 * inv1): moldura baixa + vidro azul + 2 travessas. Vista de
 * cima, é um retângulo de vidro com moldura — quase invisível
 * como elemento fino, por isso virou prop de chão; ver
 * `docs/PR29.md`. Determinística (sem seed).
 */
export function janelaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const frame = "#8a6a4a";
  return [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H * 0.12, color: frame }, // moldura
    { pts: boxPts(0, 0, hx * 0.8, hy * 0.8), base: H * 0.12, height: H * 0.2, color: "#cfe9ff" }, // vidro
    { pts: boxPts(0, 0, hx * 0.8, 0.06), base: H * 0.2, height: H * 0.24, color: frame }, // travessa horizontal
    { pts: boxPts(0, 0, 0.06, hy * 0.8), base: H * 0.2, height: H * 0.24, color: frame }, // travessa vertical
  ];
}

// ---------------------------------------------------------------------------
// PR 30 — geometrias próprias da leva 1 (todas determinísticas, sem seed)
// ---------------------------------------------------------------------------

/**
 * Casa térrea (PR 30): 1 andar + telhado de 2 águas em degraus
 * + porta + 2 janelas + chaminé. Sem andar de cima — é o que a
 * distingue do sobrado (que tem térreo + andar + telhado).
 */
export function casaTerreaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const roof = shade(d.color, 0.55);
  return [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H * 0.62, color: d.color }, // corpo
    { pts: boxPts(0, 0, hx * 1.08, hy * 1.14), base: H * 0.62, height: H * 0.8, color: roof }, // telhado (degrau 1)
    { pts: boxPts(0, 0, hx * 1.08, hy * 0.6), base: H * 0.8, height: H, color: shade(roof, 1.12) }, // telhado (degrau 2)
    { pts: boxPts(hx, 0, 0.14, Math.max(0.35, hy * 0.22)), base: 0, height: H * 0.42, color: "#3b2414" }, // porta (+x)
    { pts: boxPts(0, hy, Math.max(0.3, hx * 0.18), 0.12), base: H * 0.2, height: H * 0.45, color: "#cfe9ff" }, // janela
    { pts: boxPts(0, -hy, Math.max(0.3, hx * 0.18), 0.12), base: H * 0.2, height: H * 0.45, color: "#cfe9ff" }, // janela
    { pts: boxPts(-hx * 0.5, hy * 0.3, 0.45, 0.45), base: H * 0.62, height: H + 0.6, color: "#6b6b73" }, // chaminé
  ];
}

/**
 * Posto de gasolina (PR 30): piso + cobertura sobre 4 pilares
 * + 2 bombas vermelhas + lojinha de conveniência ao fundo.
 */
export function postoDeGasolinaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const parts = [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: 0.3, color: shade(d.color, 0.7) }, // piso
    { pts: boxPts(0, 0, hx * 0.7, hy * 0.8), base: H * 0.72, height: H, color: d.color }, // cobertura
  ];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      parts.push({ pts: boxPts(sx * hx * 0.6, sy * hy * 0.65, 0.18, 0.18), base: 0.3, height: H * 0.72, color: shade(d.color, 0.6) }); // pilares
  parts.push(
    { pts: boxPts(hx * 0.25, -hy * 0.3, 0.5, 0.4), base: 0.3, height: 1.6, color: "#c23b2e" }, // bomba 1
    { pts: boxPts(hx * 0.25, hy * 0.3, 0.5, 0.4), base: 0.3, height: 1.6, color: "#c23b2e" }, // bomba 2
    { pts: boxPts(-hx * 0.6, 0, hx * 0.3, hy * 0.4), base: 0.3, height: H * 0.55, color: shade(d.color, 0.8) }, // lojinha
  );
  return parts;
}

/**
 * Igreja (PR 30): nave + telhado em 2 degraus + torre sineira
 * na frente (+x) com sino, topo piramidal e cruz no ponto mais
 * alto. Esboço em docs/PR30.md (invA §4.1).
 */
export function igrejaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const roof = shade(d.color, 0.55);
  return [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H * 0.55, color: d.color }, // nave
    { pts: boxPts(0, 0, hx * 1.02, hy * 1.1), base: H * 0.55, height: H * 0.65, color: roof }, // telhado (degrau 1)
    { pts: boxPts(0, 0, hx * 1.02, hy * 0.76), base: H * 0.65, height: H * 0.75, color: shade(roof, 1.12) }, // telhado (degrau 2)
    { pts: boxPts(hx * 0.75, 0, hx * 0.3, hy * 0.35), base: 0, height: H * 0.95, color: shade(d.color, 1.08) }, // torre
    { pts: boxPts(hx * 0.75, 0, hx * 0.32, hy * 0.37), base: H * 0.8, height: H * 0.9, color: "#26303f" }, // sino/abertura
    { pts: boxPts(hx * 0.75, 0, hx * 0.28, hy * 0.32), base: H * 0.95, height: H, color: roof }, // topo da torre
    { pts: boxPts(hx * 0.75, 0, 0.12, 0.12), base: H, height: H + 1.8, color: "#2b2b35" }, // cruz (haste)
    { pts: boxPts(hx * 0.75, 0, 0.12, 0.45), base: H + 1.2, height: H + 1.35, color: "#2b2b35" }, // cruz (travessa)
    { pts: boxPts(hx, 0, 0.14, Math.max(0.35, hy * 0.22)), base: 0, height: H * 0.43, color: "#3b2414" }, // porta (+x)
    { pts: boxPts(0, hy, Math.max(0.3, hx * 0.18), 0.12), base: H * 0.25, height: H * 0.45, color: "#cfe9ff" }, // janela
    { pts: boxPts(0, -hy, Math.max(0.3, hx * 0.18), 0.12), base: H * 0.25, height: H * 0.45, color: "#cfe9ff" }, // janela
  ];
}

/**
 * Barraca de rua (PR 30): 4 postes + balcão de feira com
 * produtos + lona listrada (2 listras claras). A lona listrada
 * e os produtos são o que a distinguem do quiosque.
 */
export function barracaDeRuaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const parts = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      parts.push({ pts: boxPts(sx * hx * 0.85, sy * hy * 0.85, 0.1, 0.1), base: 0, height: H * 0.75, color: shade(d.color, 0.6) });
  parts.push(
    { pts: boxPts(0, 0, hx * 0.8, hy * 0.7), base: 0, height: H * 0.4, color: shade(d.color, 0.75) }, // balcão
    { pts: boxPts(0, 0, hx * 1.1, hy * 1.1), base: H * 0.75, height: H * 0.88, color: d.color }, // lona
    { pts: boxPts(-hx * 0.55, 0, hx * 0.25, hy * 1.1), base: H * 0.88, height: H * 0.94, color: "#f5f0e6" }, // listra 1
    { pts: boxPts(hx * 0.55, 0, hx * 0.25, hy * 1.1), base: H * 0.88, height: H * 0.94, color: "#f5f0e6" }, // listra 2
    { pts: boxPts(0, 0, hx * 0.6, hy * 0.4), base: H * 0.4, height: H * 0.5, color: "#c96a1f" }, // produtos no balcão
  );
  return parts;
}

/**
 * Totem excêntrico (PR 30): 3 blocos empilhados com giros
 * diferentes em planta e cores alternadas + 2 olhos no bloco
 * do meio + topo. O giro em planta é o vocabulário nativo do
 * motor (cf. telhado da cabana).
 */
export function totemExcentricoParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H * 0.08, color: shade(d.color, 0.6) }, // pedestal
    { pts: rotBox(0, 0, hx * 0.9, hy * 0.9, 0), base: H * 0.08, height: H * 0.3, color: d.color }, // bloco 1
    { pts: rotBox(0, 0, hx * 0.7, hy * 0.7, 0.5), base: H * 0.3, height: H * 0.6, color: shade(d.color, 1.3) }, // bloco 2
    { pts: ellAt(hx * 0.7, -hy * 0.3, 0.18, 0.18, 8), base: H * 0.4, height: H * 0.5, color: "#fff0a0" }, // olho 1
    { pts: ellAt(hx * 0.7, hy * 0.3, 0.18, 0.18, 8), base: H * 0.4, height: H * 0.5, color: "#fff0a0" }, // olho 2
    { pts: rotBox(0, 0, hx * 0.5, hy * 0.5, 1.1), base: H * 0.6, height: H * 0.85, color: shade(d.color, 0.7) }, // bloco 3
    { pts: ellAt(0, 0, hx * 0.3, hy * 0.3, 8), base: H * 0.85, height: H, color: shade(d.color, 1.15) }, // topo
  ];
}

/**
 * Máquina desconhecida (PR 30): base escura + corpo + painel
 * + 2 tanques cilíndricos + chaminé com luz vermelha + 2 canos.
 * Conceito: máquina industrial enferrujada de função
 * desconhecida — o mestre decide o que ela faz.
 */
export function maquinaDesconhecidaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H * 0.3, color: "#2b2b35" }, // base
    { pts: boxPts(0, 0, hx * 0.8, hy * 0.8), base: H * 0.3, height: H * 0.7, color: d.color }, // corpo
    { pts: boxPts(0, hy * 0.8, hx * 0.5, 0.1), base: H * 0.4, height: H * 0.6, color: "#26303f" }, // painel
    { pts: ellAt(-hx * 0.4, 0, hx * 0.3, hy * 0.3, 12), base: H * 0.7, height: H * 0.95, color: shade(d.color, 1.15) }, // tanque 1
    { pts: ellAt(hx * 0.4, 0, hx * 0.3, hy * 0.3, 12), base: H * 0.7, height: H * 0.95, color: shade(d.color, 1.15) }, // tanque 2
    { pts: boxPts(hx * 0.5, hy * 0.5, 0.15, 0.15), base: H * 0.7, height: H + 0.8, color: "#8a8f98" }, // chaminé
    { pts: ellAt(hx * 0.5, hy * 0.5, 0.2, 0.2, 8), base: H + 0.8, height: H + 0.95, color: "#ff3b3b" }, // luz da chaminé
    { pts: rotBox(-hx * 0.2, 0, hx * 0.3, 0.08, 0.5), base: H * 0.7, height: H * 0.78, color: shade(d.color, 0.8) }, // cano 1
    { pts: rotBox(hx * 0.2, 0, hx * 0.3, 0.08, -0.5), base: H * 0.7, height: H * 0.78, color: shade(d.color, 0.8) }, // cano 2
  ];
}

/**
 * Monumento impossível (PR 30): pedestal + obelisco em 2
 * degraus + 2 blocos inclinados em planta + anel dourado
 * flutuando acima do obelisco (sem apoio — o "impossível").
 */
export function monumentoImpossivelParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H * 0.12, color: shade(d.color, 0.6) }, // pedestal
    { pts: boxPts(0, 0, hx * 0.35, hy * 0.35), base: H * 0.12, height: H * 0.7, color: d.color }, // obelisco
    { pts: boxPts(0, 0, hx * 0.22, hy * 0.22), base: H * 0.7, height: H * 0.85, color: shade(d.color, 1.15) }, // topo do obelisco
    { pts: rotBox(0, 0, hx * 0.6, hy * 0.25, 0.7), base: H * 0.3, height: H * 0.45, color: shade(d.color, 0.75) }, // bloco inclinado 1
    { pts: rotBox(0, 0, hx * 0.5, hy * 0.22, -0.9), base: H * 0.5, height: H * 0.62, color: shade(d.color, 1.25) }, // bloco inclinado 2
    { pts: ellAt(0, 0, hx * 0.9, hy * 0.9, 12), base: H * 0.88, height: H * 0.94, color: "#e0b32a" }, // anel flutuante
  ];
}

/**
 * Escultura absurda (PR 30): pedestal + cubo inclinado em
 * planta + esfera em 3 anéis empilhados decrescentes + anel
 * dourado no topo + haste torta atravessando a esfera.
 */
export function esculturaAbsurdaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: boxPts(0, 0, hx * 0.8, hy * 0.8), base: 0, height: H * 0.15, color: shade(d.color, 0.6) }, // pedestal
    { pts: rotBox(0, 0, hx * 0.5, hy * 0.5, 0.6), base: H * 0.15, height: H * 0.5, color: d.color }, // cubo inclinado
    { pts: ellAt(0, 0, hx * 0.45, hy * 0.45, 12), base: H * 0.5, height: H * 0.68, color: shade(d.color, 1.2) }, // esfera (degrau 1)
    { pts: ellAt(0, 0, hx * 0.32, hy * 0.32, 12), base: H * 0.68, height: H * 0.82, color: shade(d.color, 1.2) }, // esfera (degrau 2)
    { pts: ellAt(0, 0, hx * 0.18, hy * 0.18, 12), base: H * 0.82, height: H * 0.92, color: shade(d.color, 1.2) }, // esfera (degrau 3)
    { pts: ellAt(0, 0, hx * 0.9, hy * 0.9, 12), base: H * 0.92, height: H, color: "#e0b32a" }, // anel
    { pts: rotBox(0, 0, hx * 0.6, 0.08, 0.7), base: H * 0.55, height: H * 0.62, color: "#2b2b35" }, // haste torta
  ];
}

/**
 * PR 31 — configurações de cor/efeito do portal interdimensional.
 * Fonte única dos defaults: `color` é a cor principal da energia;
 * sem os campos opcionais, a secundária e a das partículas derivam
 * dela (clareadas) e os raios são brancos; as intensidades são 1.
 * Pura — usada por `sanitizeObject` (migração), `portalParts` e
 * pelo VFX (`src/entities/portal.js`).
 */
const PORTAL_HEX_RE = /^#[0-9a-fA-F]{6}$/;
export function portalFxSettings(d) {
  const color = PORTAL_HEX_RE.test(d.color) ? d.color : "#7b5cff";
  return {
    color,
    color2: PORTAL_HEX_RE.test(d.portalColor2) ? d.portalColor2 : shade(color, 1.4),
    bolt: PORTAL_HEX_RE.test(d.portalBoltColor) ? d.portalBoltColor : "#ffffff",
    particle: PORTAL_HEX_RE.test(d.portalParticleColor) ? d.portalParticleColor : shade(color, 1.6),
    glow: clamp(Number.isFinite(Number(d.portalGlow)) ? Number(d.portalGlow) : 1, 0, 1),
    fx: clamp(Number.isFinite(Number(d.portalFx)) ? Number(d.portalFx) : 1, 0, 1),
  };
}

/** Fatia de anel (coroa circular) em metros locais: arco externo + arco interno. */
export function annulusWedge(cx, cy, rOut, rIn, a0, a1, n = 3) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut]);
  }
  for (let i = n; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn]);
  }
  return pts;
}

/**
 * Portal interdimensional (PR 31): anel vertical grande, anéis
 * concêntricos, fragmentos flutuantes, inscrições no chão, peças
 * metálicas e superfície interna em CAMADAS com profundidade.
 *
 * O motor só extruda pegadas horizontais — o "anel vertical" é
 * 12 aduelas da coroa circular extrudadas do chão ao topo: em
 * planta lê como anel; em 3D, como parede circular alta. A
 * energia interna são 3 discos concêntricos em alturas
 * diferentes (cada um é uma camada), não um disco plano.
 * Determinística (seed do desenho).
 */
export function portalParts(d) {
  const s = portalFxSettings(d);
  const R = Math.max(d.hx, d.hy),
    H = d.height;
  const rnd = mulberry32(d.seed >>> 0);
  const parts = [
    { pts: ellAt(0, 0, R * 1.08, R * 1.08, 16), base: 0, height: 0.4, color: shade(s.color, 0.45) }, // pedestal
  ];
  // anel vertical: 12 aduelas, alternando o tom
  for (let k = 0; k < 12; k++) {
    const a0 = (k * Math.PI * 2) / 12,
      a1 = ((k + 1) * Math.PI * 2) / 12;
    parts.push({
      pts: annulusWedge(0, 0, R, R * 0.78, a0, a1),
      base: 0.4,
      height: H,
      color: k % 3 === 0 ? shade(s.color, 1.15) : shade(s.color, 0.85),
    });
  }
  // superfície interna em camadas: 3 discos concêntricos, cada
  // um numa altura — de cima, lê como profundidade
  const layers = [
    [R * 0.7, H * 0.25, s.color2],
    [R * 0.45, H * 0.5, s.color],
    [R * 0.25, H * 0.75, s.particle],
  ];
  for (const [r, h, color] of layers)
    parts.push({ pts: ellAt(0, 0, r, r, 16), base: h, height: h + 0.3, color });
  // anéis concêntricos finos, flutuando a meia altura (cor dos raios)
  for (const h of [H * 0.35, H * 0.65])
    for (let k = 0; k < 8; k++) {
      const a0 = (k * Math.PI * 2) / 8,
        a1 = ((k + 1) * Math.PI * 2) / 8;
      parts.push({
        pts: annulusWedge(0, 0, R * 0.88, R * 0.8, a0, a1),
        base: h,
        height: h + 0.15,
        color: s.bolt,
      });
    }
  // peças metálicas: 4 pilares ao redor + remate no topo
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    parts.push({
      pts: boxPts(Math.cos(a) * R * 1.15, Math.sin(a) * R * 1.15, 0.3, 0.3),
      base: 0.4,
      height: 1.4,
      color: "#8a8f98",
    });
  }
  parts.push({ pts: ellAt(0, 0, R * 0.15, R * 0.15, 8), base: H, height: H + 0.8, color: s.bolt });
  // fragmentos flutuantes ao redor do anel (determinísticos)
  for (let k = 0; k < 6; k++) {
    const a = rnd() * Math.PI * 2,
      h = 0.5 + rnd() * (H - 1),
      px = Math.cos(a) * R * 1.3,
      py = Math.sin(a) * R * 1.3;
    parts.push({
      pts: rotBox(px, py, 0.45, 0.3, a),
      base: h,
      height: h + 0.5,
      color: shade(s.color2, 0.9 + rnd() * 0.3),
    });
  }
  // inscrições: 8 placas finas no chão, ao redor do pedestal
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4 + 0.2;
    parts.push({
      pts: rotBox(Math.cos(a) * R * 1.22, Math.sin(a) * R * 1.22, 0.5, 0.12, a + Math.PI / 2),
      base: 0.4,
      height: 0.55,
      color: "#e8e4ff",
    });
  }
  return parts;
}

// ---------------------------------------------------------------------------
// PR 31 (Frente 1) — reconstruções de geometria: 12 estruturas que
// antes caíam no cilindro genérico do `localRing` (1 peça) ganham
// modelos próprios com várias peças. Todas determinísticas, sem
// seed. Nenhuma definição do registro (id/label/categoria/cor/
// altura) muda — só a geometria.
// ---------------------------------------------------------------------------

/**
 * Padaria (PR 31): construção comercial maior que a loja — paredes
 * + platibanda, letreiro claro na fachada (+x), toldo, porta
 * central, 2 vitrines de vidro, janela lateral e chaminé do forno
 * no fundo. O letreiro largo + as 2 vitrines simétricas é o que a
 * distingue da loja (placa estreita + toldo só).
 */
export function padariaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const winW = Math.max(0.3, hy * 0.2);
  return [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H * 0.8, color: d.color }, // paredes
    { pts: boxPts(0, 0, hx * 1.04, hy * 1.04), base: H * 0.8, height: H, color: shade(d.color, 0.75) }, // platibanda
    { pts: boxPts(hx * 0.98, 0, 0.14, hy * 0.7), base: H * 0.6, height: H * 0.8, color: "#f5f0e6" }, // letreiro
    { pts: boxPts(hx * 1.02, 0, 0.35, hy * 0.85), base: H * 0.44, height: H * 0.47, color: shade(d.color, 0.7) }, // toldo
    { pts: boxPts(hx, 0, 0.14, Math.max(0.35, hy * 0.2)), base: 0, height: H * 0.42, color: "#3b2414" }, // porta
    { pts: boxPts(hx, -hy * 0.55, 0.12, winW), base: H * 0.18, height: H * 0.4, color: "#cfe9ff" }, // vitrine
    { pts: boxPts(hx, hy * 0.55, 0.12, winW), base: H * 0.18, height: H * 0.4, color: "#cfe9ff" }, // vitrine
    { pts: boxPts(0, hy, Math.max(0.3, hx * 0.18), 0.12), base: H * 0.2, height: H * 0.45, color: "#cfe9ff" }, // janela lateral
    { pts: boxPts(-hx * 0.5, hy * 0.3, 0.45, 0.45), base: H * 0.95, height: H + 0.5, color: "#6b6b73" }, // chaminé do forno
  ];
}

/**
 * Vaso de planta (PR 31): vaso cilíndrico com borda mais larga,
 * disco de terra, caule e 5 folhas verdes radiando em alturas
 * diferentes. De cima: anel da borda + terra + folhas — não é
 * mais um cilindro liso.
 */
export function vasoDePlantaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const parts = [
    { pts: ellAt(0, 0, hx * 0.85, hy * 0.85, 12), base: 0, height: H * 0.55, color: d.color }, // vaso
    { pts: ellAt(0, 0, hx * 0.95, hy * 0.95, 12), base: H * 0.55, height: H * 0.65, color: shade(d.color, 0.7) }, // borda
    { pts: ellAt(0, 0, hx * 0.7, hy * 0.7, 12), base: H * 0.55, height: H * 0.58, color: "#3b2a1a" }, // terra
    { pts: ellAt(0, 0, 0.08, 0.08, 8), base: H * 0.58, height: H * 0.75, color: "#3f6b2f" }, // caule
  ];
  for (let k = 0; k < 5; k++) {
    const ang = (k * Math.PI * 2) / 5;
    const r = 0.3;
    parts.push({
      pts: rotBox(Math.cos(ang) * r, Math.sin(ang) * r, 0.35, 0.12, ang),
      base: H * (0.7 + 0.04 * (k % 3)),
      height: H * (0.86 + 0.04 * (k % 3)),
      color: k % 2 ? "#5a9a44" : "#3f7a34",
    });
  }
  return parts;
}

/**
 * Caixa de correio (PR 31): base + poste fino + corpo com tampa
 * arredondada (elipse sobre o corpo), faixa clara e abertura
 * escura para correspondências na frente (+x).
 */
export function caixaDeCorreioParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: boxPts(0, 0, 0.3, 0.3), base: 0, height: 0.08, color: shade(d.color, 0.6) }, // base do poste
    { pts: boxPts(0, 0, 0.09, 0.09), base: 0.08, height: H * 0.55, color: "#2b2b35" }, // poste
    { pts: boxPts(0, 0, hx * 0.85, hy * 0.85), base: H * 0.55, height: H * 0.92, color: d.color }, // corpo
    { pts: boxPts(0, 0, hx * 0.87, hy * 0.87), base: H * 0.6, height: H * 0.64, color: "#f5f0e6" }, // faixa clara
    { pts: ellAt(0, 0, hx * 0.9, hy * 0.9, 12), base: H * 0.92, height: H, color: shade(d.color, 0.75) }, // tampa arredondada
    { pts: boxPts(hx * 0.85, 0, 0.06, hy * 0.4), base: H * 0.68, height: H * 0.78, color: "#1f2937" }, // abertura
  ];
}

/**
 * Orelhão (PR 31): telefone público brasileiro — base + poste,
 * painel traseiro, 2 "orelhas" laterais anguladas em planta, capota
 * no topo, aparelho escuro na frente, monofone ao lado e
 * prateleira. As orelhas + capota são o traço do orelhão.
 */
export function orelhaoParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: boxPts(0, 0, hx * 0.5, hy * 0.5), base: 0, height: 0.15, color: shade(d.color, 0.6) }, // base
    { pts: boxPts(0, 0, 0.12, 0.12), base: 0.15, height: H * 0.45, color: "#2b2b35" }, // poste
    { pts: boxPts(-hx * 0.45, 0, 0.1, hy * 0.8), base: H * 0.3, height: H * 0.95, color: shade(d.color, 0.8) }, // painel traseiro
    { pts: rotBox(-0.1, -hy * 0.7, 0.45, 0.08, 0.6), base: H * 0.45, height: H * 0.95, color: shade(d.color, 1.1) }, // orelha esquerda
    { pts: rotBox(-0.1, hy * 0.7, 0.45, 0.08, -0.6), base: H * 0.45, height: H * 0.95, color: shade(d.color, 1.1) }, // orelha direita
    { pts: boxPts(0, 0, hx * 0.9, hy * 0.95), base: H * 0.95, height: H, color: shade(d.color, 1.15) }, // capota
    { pts: boxPts(hx * 0.15, 0, 0.22, 0.3), base: H * 0.5, height: H * 0.68, color: "#1f2937" }, // aparelho
    { pts: boxPts(hx * 0.28, hy * 0.28, 0.07, 0.14), base: H * 0.5, height: H * 0.62, color: "#2b2b35" }, // monofone
    { pts: boxPts(hx * 0.25, 0, 0.25, 0.35), base: H * 0.42, height: H * 0.46, color: shade(d.color, 0.7) }, // prateleira
  ];
}

/**
 * Caçamba de entulho (PR 31): fundo menor que a boca (degrau
 * afunilado), corpo metálico, cavidade escura (lê como oca de
 * cima), borda reforçada mais larga, 2 montes de entulho acima da
 * borda, 2 trilhos na base e 2 reforços laterais.
 */
export function cacambaDeEntulhoParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: boxPts(0, 0, hx * 0.85, hy * 0.8), base: 0, height: H * 0.3, color: shade(d.color, 0.7) }, // fundo (menor)
    { pts: boxPts(0, 0, hx, hy), base: H * 0.3, height: H * 0.85, color: d.color }, // corpo
    { pts: boxPts(0, 0, hx * 0.88, hy * 0.82), base: H * 0.7, height: H * 0.85, color: "#2b2b35" }, // cavidade
    { pts: boxPts(0, 0, hx * 1.04, hy * 1.06), base: H * 0.85, height: H, color: shade(d.color, 0.8) }, // borda reforçada
    { pts: ellAt(-hx * 0.4, 0, hx * 0.3, hy * 0.4, 10), base: H * 0.85, height: H * 1.08, color: "#8c8c94" }, // monte de entulho 1
    { pts: ellAt(hx * 0.45, hy * 0.2, hx * 0.25, hy * 0.35, 10), base: H * 0.85, height: H * 0.98, color: shade("#8c8c94", 0.85) }, // monte de entulho 2
    { pts: boxPts(0, -hy * 0.9, hx * 0.8, 0.12), base: 0, height: 0.18, color: "#2b2b35" }, // trilho da base
    { pts: boxPts(0, hy * 0.9, hx * 0.8, 0.12), base: 0, height: 0.18, color: "#2b2b35" }, // trilho da base
    { pts: boxPts(0, hy * 0.98, hx * 0.5, 0.1), base: H * 0.3, height: H * 0.85, color: shade(d.color, 0.75) }, // reforço lateral
    { pts: boxPts(0, -hy * 0.98, hx * 0.5, 0.1), base: H * 0.3, height: H * 0.85, color: shade(d.color, 0.75) }, // reforço lateral
  ];
}

/**
 * Hidrante (PR 31): flange na base + corpo cilíndrico vermelho,
 * tampa, porca no topo e 3 saídas (2 laterais + 1 frontal). As
 * saídas são o que o distinguem de um poste ou de um cilindro.
 */
export function hidranteParts(d) {
  const H = d.height;
  return [
    { pts: ellAt(0, 0, 0.32, 0.32, 12), base: 0, height: 0.08, color: shade(d.color, 0.7) }, // flange
    { pts: ellAt(0, 0, 0.24, 0.24, 12), base: 0.08, height: H * 0.72, color: d.color }, // corpo
    { pts: ellAt(0, 0, 0.26, 0.26, 12), base: H * 0.72, height: H * 0.85, color: shade(d.color, 0.8) }, // tampa
    { pts: boxPts(0, 0, 0.09, 0.09), base: H * 0.85, height: H, color: "#2b2b35" }, // porca do topo
    { pts: ellAt(0, -0.26, 0.12, 0.1, 8), base: H * 0.35, height: H * 0.55, color: shade(d.color, 1.1) }, // saída lateral 1
    { pts: ellAt(0, 0.26, 0.12, 0.1, 8), base: H * 0.35, height: H * 0.55, color: shade(d.color, 1.1) }, // saída lateral 2
    { pts: ellAt(0.26, 0, 0.1, 0.12, 8), base: H * 0.3, height: H * 0.5, color: shade(d.color, 1.15) }, // saída frontal
  ];
}

/**
 * Banco público (PR 31): 2 ripas de assento + 2 ripas de encosto,
 * 2 suportes metálicos e 2 braços nas pontas. As ripas separadas
 * (não uma laje) são o que lê como banco de praça de cima.
 */
export function bancoPublicoParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: boxPts(0, -hy * 0.35, hx * 0.9, hy * 0.22), base: H * 0.42, height: H * 0.5, color: d.color }, // assento (ripa 1)
    { pts: boxPts(0, hy * 0.35, hx * 0.9, hy * 0.22), base: H * 0.42, height: H * 0.5, color: d.color }, // assento (ripa 2)
    { pts: boxPts(0, -hy * 0.9, hx * 0.9, 0.1), base: H * 0.55, height: H * 0.68, color: shade(d.color, 0.85) }, // encosto (ripa 1)
    { pts: boxPts(0, -hy * 0.9, hx * 0.9, 0.1), base: H * 0.72, height: H * 0.88, color: shade(d.color, 0.85) }, // encosto (ripa 2)
    { pts: boxPts(-hx * 0.7, 0, 0.1, hy * 0.8), base: 0, height: H * 0.42, color: "#2b2b35" }, // suporte
    { pts: boxPts(hx * 0.7, 0, 0.1, hy * 0.8), base: 0, height: H * 0.42, color: "#2b2b35" }, // suporte
    { pts: boxPts(-hx * 0.9, 0, 0.08, hy * 0.75), base: H * 0.5, height: H * 0.68, color: "#2b2b35" }, // braço
    { pts: boxPts(hx * 0.9, 0, 0.08, hy * 0.75), base: H * 0.5, height: H * 0.68, color: "#2b2b35" }, // braço
  ];
}

/**
 * Lixeira (PR 31): base + poste + corpo cilíndrico, borda, tampa
 * com alça e abertura escura na frente (+x). A tampa + abertura
 * são o que a distinguem de um vaso ou de um poste.
 */
export function lixeiraParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: ellAt(0, 0, hx * 0.55, hy * 0.55, 12), base: 0, height: 0.08, color: shade(d.color, 0.6) }, // base
    { pts: boxPts(0, 0, 0.1, 0.1), base: 0.08, height: H * 0.3, color: "#2b2b35" }, // poste
    { pts: ellAt(0, 0, hx * 0.7, hy * 0.7, 12), base: H * 0.3, height: H * 0.8, color: d.color }, // corpo
    { pts: ellAt(0, 0, hx * 0.76, hy * 0.76, 12), base: H * 0.8, height: H * 0.86, color: shade(d.color, 0.75) }, // borda
    { pts: ellAt(0, 0, hx * 0.72, hy * 0.72, 12), base: H * 0.86, height: H * 0.96, color: shade(d.color, 0.8) }, // tampa
    { pts: boxPts(0, 0, 0.15, 0.06), base: H * 0.96, height: H, color: "#2b2b35" }, // alça da tampa
    { pts: boxPts(hx * 0.7, 0, 0.06, hy * 0.3), base: H * 0.55, height: H * 0.7, color: "#1f2937" }, // abertura
  ];
}

/**
 * Semáforo (PR 31): base + poste fino + braço horizontal (+x) +
 * cabeça escura na ponta do braço com as 3 luzes empilhadas na
 * face (+x): vermelha em cima, amarela no meio, verde embaixo.
 * Sem o braço + as 3 luzes, seria só um poste.
 */
export function semaforoParts(d) {
  const H = d.height, hx = d.hx;
  return [
    { pts: boxPts(0, 0, 0.3, 0.3), base: 0, height: 0.2, color: shade(d.color, 0.6) }, // base
    { pts: boxPts(0, 0, 0.1, 0.1), base: 0.2, height: H * 0.82, color: d.color }, // poste
    { pts: boxPts(hx * 0.9, 0, hx * 0.9, 0.09), base: H * 0.78, height: H * 0.86, color: shade(d.color, 0.8) }, // braço
    { pts: boxPts(hx * 1.7, 0, 0.22, 0.28), base: H * 0.6, height: H * 0.95, color: "#111116" }, // cabeça
    { pts: boxPts(hx * 1.92, 0, 0.05, 0.14), base: H * 0.85, height: H * 0.92, color: "#ff3b3b" }, // luz vermelha
    { pts: boxPts(hx * 1.92, 0, 0.05, 0.14), base: H * 0.72, height: H * 0.79, color: "#ffb020" }, // luz amarela
    { pts: boxPts(hx * 1.92, 0, 0.05, 0.14), base: H * 0.63, height: H * 0.7, color: "#2ecc40" }, // luz verde
  ];
}

/**
 * Torre de vigia (PR 31): 4 pernas + 2 travessas, plataforma mais
 * larga que a cabine, cabine com faixa de janelas nos dois lados,
 * telhado e escada externa (+x). A silhueta afunilada (pernas) +
 * cabine no topo é o traço da torre.
 */
export function torreDeVigiaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const parts = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      parts.push({ pts: boxPts(sx * hx * 0.75, sy * hy * 0.75, 0.14, 0.14), base: 0, height: H * 0.7, color: shade(d.color, 0.7) }); // pernas
  parts.push(
    { pts: boxPts(0, -hy * 0.75, hx * 0.75, 0.1), base: H * 0.32, height: H * 0.38, color: shade(d.color, 0.6) }, // travessa
    { pts: boxPts(0, hy * 0.75, hx * 0.75, 0.1), base: H * 0.55, height: H * 0.61, color: shade(d.color, 0.6) }, // travessa
    { pts: boxPts(0, 0, hx * 1.05, hy * 1.05), base: H * 0.7, height: H * 0.76, color: shade(d.color, 0.85) }, // plataforma
    { pts: boxPts(0, 0, hx * 0.85, hy * 0.85), base: H * 0.76, height: H * 0.92, color: d.color }, // cabine
    { pts: boxPts(0, hy * 0.85, hx * 0.6, 0.06), base: H * 0.8, height: H * 0.88, color: "#cfe9ff" }, // janelas
    { pts: boxPts(0, -hy * 0.85, hx * 0.6, 0.06), base: H * 0.8, height: H * 0.88, color: "#cfe9ff" }, // janelas
    { pts: boxPts(0, 0, hx * 1.0, hy * 1.0), base: H * 0.92, height: H, color: shade(d.color, 0.55) }, // telhado
    { pts: boxPts(hx * 1.15, 0, 0.18, 0.3), base: 0, height: H * 0.7, color: "#2b2b35" }, // escada
  );
  return parts;
}

/**
 * Galpão industrial (PR 31): paredes altas + telhado em 2 águas
 * em degraus com cumeeira, 2 portões grandes na frente (+x), faixa
 * de janelas na lateral, respiro no telhado e 4 pilastras nos
 * cantos. Os portões + pilastras são o que o distinguem da igreja
 * e da casa (telhado parecido, função diferente).
 */
export function galpaoIndustrialParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const roof = shade(d.color, 0.55);
  const parts = [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H * 0.7, color: d.color }, // paredes
    { pts: boxPts(0, 0, hx * 1.03, hy * 1.06), base: H * 0.7, height: H * 0.82, color: roof }, // telhado (degrau 1)
    { pts: boxPts(0, 0, hx * 1.03, hy * 0.6), base: H * 0.82, height: H * 0.95, color: shade(roof, 1.12) }, // telhado (degrau 2)
    { pts: boxPts(0, 0, hx * 1.0, hy * 0.25), base: H * 0.95, height: H, color: shade(d.color, 0.7) }, // cumeeira
    { pts: boxPts(hx, -hy * 0.45, 0.14, hy * 0.4), base: 0, height: H * 0.5, color: "#3a3f47" }, // portão 1
    { pts: boxPts(hx, hy * 0.45, 0.14, hy * 0.4), base: 0, height: H * 0.5, color: "#3a3f47" }, // portão 2
    { pts: boxPts(0, hy, hx * 0.6, 0.1), base: H * 0.45, height: H * 0.62, color: "#cfe9ff" }, // janelas
    { pts: boxPts(-hx * 0.5, 0, 0.4, 0.4), base: H * 0.95, height: H + 0.5, color: "#8a8f98" }, // respiro
  ];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      parts.push({ pts: boxPts(sx * hx * 0.98, sy * hy * 0.98, 0.18, 0.18), base: 0, height: H * 0.7, color: shade(d.color, 0.75) }); // pilastras
  return parts;
}

/**
 * Tenda (PR 31): NÃO é mais o cilindro genérico do `localRing`.
 * Lona de chão + 4 pernas nos cantos + cobertura de lona em
 * pirâmide de 3 degraus encolhendo (quadrados concêntricos de
 * cima) com faixa clara na base da lona, topo e entrada escura
 * na frente (+x). A pirâmide quadrada é o que a distingue da
 * cabana (telhado de 2 águas + paredes) e do quiosque (telhado
 * plano + balcão).
 */
// ---------------------------------------------------------------------------
// PR 59 — lote de estruturas (interiores, exteriores, militar, moto).
// Todas determinísticas (sem seed), cor chapada low-poly, teto de
// peças por item documentado em docs/PR59.md (máx. 18). A forma
// nasce proporcional a hx/hy/height: redimensionar/altura/massa/
// substituir/interior funcionam pelo caminho comum.
// ---------------------------------------------------------------------------

/** Prateleira de mercadinho: 2 laterais + 3 prateleiras + produtos coloridos (13 peças). */
export function prateleiraParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const frame = shade(d.color, 0.65);
  const parts = [
    { pts: boxPts(-hx * 0.94, 0, hx * 0.07, hy), base: 0, height: H, color: frame },
    { pts: boxPts(hx * 0.94, 0, hx * 0.07, hy), base: 0, height: H, color: frame },
    { pts: boxPts(0, -hy * 0.92, hx, hy * 0.08), base: 0, height: H, color: shade(d.color, 0.8) }, // fundo
  ];
  const prod = ["#d94f3d", "#f2b33d", "#3d9b6b", "#3d7bd9", "#b53dd9", "#e8e3d5"];
  [0.06, 0.38, 0.7].forEach((f, i) => {
    parts.push({ pts: boxPts(0, 0, hx, hy), base: H * f, height: H * (f + 0.05), color: d.color });
    for (let k = 0; k < 2; k++)
      parts.push({
        pts: boxPts((k ? 0.45 : -0.45) * hx, hy * 0.25, hx * 0.34, hy * 0.55),
        base: H * (f + 0.05), height: H * (f + 0.27), color: prod[i * 2 + k],
      });
  });
  parts.push({ pts: boxPts(0, 0, hx * 1.02, hy * 1.02), base: H * 0.97, height: H, color: frame }); // topo
  return parts;
}

/** Balcão de atendimento: frente + tampo largo + caixa registradora (5 peças). */
export function balcaoAtendimentoParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: boxPts(0, 0, hx * 0.94, hy * 0.88), base: 0, height: H * 0.86, color: d.color }, // corpo/frente
    { pts: boxPts(0, hy * 0.9, hx * 0.94, hy * 0.1), base: H * 0.12, height: H * 0.8, color: shade(d.color, 0.72) }, // painel frontal
    { pts: boxPts(0, 0, hx * 1.04, hy * 1.08), base: H * 0.86, height: H, color: shade(d.color, 1.25) }, // tampo
    { pts: boxPts(-hx * 0.62, -hy * 0.2, hx * 0.2, hy * 0.42), base: H, height: H * 1.34, color: "#2b2b35" }, // caixa
    { pts: boxPts(-hx * 0.62, hy * 0.28, hx * 0.17, hy * 0.08), base: H * 1.1, height: H * 1.42, color: "#9fe8c0" }, // visor
  ];
}

/** Mesa com 4 cadeiras (tampo + 4 pés + 4 assentos + 4 encostos = 13 peças). */
export function mesaComCadeirasParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const leg = shade(d.color, 0.6), chair = shade(d.color, 0.85);
  const parts = [{ pts: boxPts(0, 0, hx * 0.58, hy * 0.58), base: H * 0.82, height: H, color: d.color }];
  for (const sx of [-1, 1]) for (const sy of [-1, 1])
    parts.push({ pts: boxPts(sx * hx * 0.48, sy * hy * 0.48, 0.09, 0.09), base: 0, height: H * 0.82, color: leg });
  for (const [cx, cy, bx, by] of [[0, -hy * 0.82, hx * 0.3, hy * 0.16], [0, hy * 0.82, hx * 0.3, hy * 0.16], [-hx * 0.82, 0, hx * 0.16, hy * 0.3], [hx * 0.82, 0, hx * 0.16, hy * 0.3]]) {
    parts.push({ pts: boxPts(cx, cy, bx, by), base: H * 0.45, height: H * 0.55, color: chair }); // assento
    const ex = cx ? cx + Math.sign(cx) * hx * 0.14 : 0, ey = cy ? cy + Math.sign(cy) * hy * 0.14 : 0;
    parts.push({ pts: boxPts(ex, ey, cx ? hx * 0.05 : bx, cy ? hy * 0.05 : by), base: H * 0.55, height: H * 1.15, color: shade(d.color, 0.72) }); // encosto
  }
  return parts;
}

/** Cama: estrado + colchão + travesseiro + cobertor + cabeceira (5 peças). */
export function camaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H * 0.42, color: shade(d.color, 0.55) }, // estrado
    { pts: boxPts(0, 0, hx * 0.94, hy * 0.96), base: H * 0.42, height: H * 0.72, color: "#f2ede2" }, // colchão
    { pts: boxPts(0, hy * 0.28, hx * 0.96, hy * 0.66), base: H * 0.72, height: H * 0.88, color: d.color }, // cobertor
    { pts: boxPts(0, -hy * 0.72, hx * 0.62, hy * 0.2), base: H * 0.72, height: H * 1.0, color: "#ffffff" }, // travesseiro
    { pts: boxPts(0, -hy * 0.97, hx, hy * 0.06), base: 0, height: H * 1.7, color: shade(d.color, 0.5) }, // cabeceira
  ];
}

/** Sofá: base + encosto + 2 braços + 2 almofadas (6 peças). */
export function sofaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H * 0.5, color: d.color },
    { pts: boxPts(0, -hy * 0.82, hx, hy * 0.2), base: H * 0.5, height: H * 1.25, color: shade(d.color, 0.85) }, // encosto
    { pts: boxPts(-hx * 0.9, 0, hx * 0.12, hy), base: H * 0.5, height: H * 0.95, color: shade(d.color, 0.78) },
    { pts: boxPts(hx * 0.9, 0, hx * 0.12, hy), base: H * 0.5, height: H * 0.95, color: shade(d.color, 0.78) },
    { pts: boxPts(-hx * 0.42, hy * 0.18, hx * 0.36, hy * 0.62), base: H * 0.5, height: H * 0.66, color: shade(d.color, 1.18) },
    { pts: boxPts(hx * 0.42, hy * 0.18, hx * 0.36, hy * 0.62), base: H * 0.5, height: H * 0.66, color: shade(d.color, 1.1) },
  ];
}

/** Geladeira: corpo + porta do freezer + puxadores (5 peças). */
export function geladeiraParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H, color: d.color },
    { pts: boxPts(0, hy * 1.0, hx * 0.94, hy * 0.06), base: H * 0.68, height: H * 0.97, color: shade(d.color, 0.88) }, // freezer
    { pts: boxPts(0, hy * 1.0, hx * 0.94, hy * 0.06), base: H * 0.06, height: H * 0.65, color: shade(d.color, 0.95) }, // porta
    { pts: boxPts(hx * 0.72, hy * 1.08, 0.05, 0.05), base: H * 0.72, height: H * 0.92, color: "#5a5a66" },
    { pts: boxPts(hx * 0.72, hy * 1.08, 0.05, 0.05), base: H * 0.34, height: H * 0.6, color: "#5a5a66" },
  ];
}

/** Fogão: corpo + 4 bocas + forno com vidro + painel (8 peças). */
export function fogaoParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const parts = [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H * 0.92, color: d.color },
    { pts: boxPts(0, hy * 1.0, hx * 0.8, hy * 0.06), base: H * 0.14, height: H * 0.62, color: "#23232c" }, // vidro do forno
    { pts: boxPts(0, -hy * 0.88, hx, hy * 0.12), base: H * 0.92, height: H * 1.28, color: shade(d.color, 0.8) }, // painel traseiro
  ];
  for (const sx of [-1, 1]) for (const sy of [-1, 1])
    parts.push({ pts: ellAt(sx * hx * 0.48, sy * hy * 0.42, hx * 0.3, hy * 0.3, 10), base: H * 0.92, height: H, color: "#2b2b35" });
  parts.push({ pts: boxPts(0, hy * 1.06, hx * 0.7, 0.05), base: H * 0.68, height: H * 0.76, color: "#8a8f98" }); // puxador
  return parts;
}

/** Estante de livros: laterais + 3 prateleiras + lombadas coloridas (12 peças). */
export function estanteLivrosParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const frame = shade(d.color, 0.7);
  const parts = [
    { pts: boxPts(-hx * 0.94, 0, hx * 0.07, hy), base: 0, height: H, color: frame },
    { pts: boxPts(hx * 0.94, 0, hx * 0.07, hy), base: 0, height: H, color: frame },
    { pts: boxPts(0, -hy * 0.92, hx, hy * 0.08), base: 0, height: H, color: shade(d.color, 0.85) },
  ];
  const spines = ["#8a3b3b", "#3b5a8a", "#3b8a5a", "#8a7a3b", "#6b3b8a", "#a85a2e"];
  [0.05, 0.37, 0.69].forEach((f, i) => {
    parts.push({ pts: boxPts(0, 0, hx, hy), base: H * f, height: H * (f + 0.045), color: d.color });
    for (let k = 0; k < 2; k++)
      parts.push({
        pts: boxPts((k ? 0.42 : -0.42) * hx, hy * 0.15, hx * 0.36, hy * 0.6),
        base: H * (f + 0.045), height: H * (f + 0.29), color: spines[i * 2 + k],
      });
  });
  return parts;
}

/** Caixas empilhadas: 3 caixas desencontradas com fita (6 peças). */
export function caixasEmpilhadasParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const tape = shade(d.color, 0.7);
  return [
    { pts: boxPts(-hx * 0.3, -hy * 0.25, hx * 0.68, hy * 0.7), base: 0, height: H * 0.48, color: d.color },
    { pts: boxPts(-hx * 0.3, -hy * 0.25, hx * 0.68, hy * 0.14), base: H * 0.48, height: H * 0.53, color: tape },
    { pts: boxPts(hx * 0.38, hy * 0.32, hx * 0.58, hy * 0.62), base: 0, height: H * 0.4, color: shade(d.color, 0.9) },
    { pts: boxPts(hx * 0.38, hy * 0.32, hx * 0.58, hy * 0.12), base: H * 0.4, height: H * 0.45, color: tape },
    { pts: rotBox(-hx * 0.12, hy * 0.05, hx * 0.55, hy * 0.55, 0.28), base: H * 0.45, height: H * 0.92, color: shade(d.color, 1.1) },
    { pts: rotBox(-hx * 0.12, hy * 0.05, hx * 0.55, hy * 0.12, 0.28), base: H * 0.92, height: H, color: tape },
  ];
}

/** Barril: corpo bojudo em 3 faixas + 2 aros + tampa (6 peças). */
export function barrilParts(d) {
  const H = d.height, r = Math.max(d.hx, d.hy);
  return [
    { pts: ellAt(0, 0, r * 0.86, r * 0.86, 12), base: 0, height: H * 0.3, color: shade(d.color, 0.85) },
    { pts: ellAt(0, 0, r, r, 12), base: H * 0.3, height: H * 0.7, color: d.color },
    { pts: ellAt(0, 0, r * 0.86, r * 0.86, 12), base: H * 0.7, height: H * 0.96, color: shade(d.color, 0.92) },
    { pts: ellAt(0, 0, r * 0.98, r * 0.98, 12), base: H * 0.26, height: H * 0.34, color: "#3a3a44" }, // aro
    { pts: ellAt(0, 0, r * 0.98, r * 0.98, 12), base: H * 0.66, height: H * 0.74, color: "#3a3a44" }, // aro
    { pts: ellAt(0, 0, r * 0.8, r * 0.8, 12), base: H * 0.96, height: H, color: shade(d.color, 1.15) }, // tampa
  ];
}

/**
 * Troncos deitados ao redor da fogueira: 3 troncos horizontais
 * em U (cilindro deitado = elipse alongada extrudada baixa) com
 * pontas claras de corte nas extremidades (9 peças). Sentar-se
 * neles é leitura de forma: altura de banco (~0,45 m no padrão).
 */
export function troncosFogueiraParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const bark = shade(d.color, 0.75), cut = "#e8d3a8";
  const parts = [];
  const log = (cx, cy, hl, hw, ang) => {
    parts.push({ pts: rotBox(cx, cy, hl, hw, ang), base: 0, height: H * 0.82, color: bark });
    const c = Math.cos(ang), s = Math.sin(ang);
    for (const e of [-1, 1])
      parts.push({
        pts: ellAt(cx + e * hl * c, cy + e * hl * s, hw * 1.02, hw * 1.02, 10),
        base: 0, height: H * 0.86, color: cut, // ponta de corte clara
      });
  };
  log(0, -hy * 0.78, hx * 0.82, hy * 0.17, 0);
  log(-hx * 0.8, hy * 0.18, hy * 0.72, hx * 0.13, Math.PI / 2);
  log(hx * 0.8, hy * 0.18, hy * 0.72, hx * 0.13, Math.PI / 2);
  return parts;
}

/** Container: caixa corrugada (frisos) + portas na ponta + teto (10 peças). */
export function containerParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const parts = [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H * 0.94, color: d.color },
    { pts: boxPts(0, 0, hx * 1.01, hy * 1.02), base: H * 0.94, height: H, color: shade(d.color, 0.8) }, // teto
  ];
  for (let i = 0; i < 5; i++) {
    const x = -hx * 0.72 + i * hx * 0.36;
    parts.push({ pts: boxPts(x, hy * 1.0, hx * 0.07, hy * 0.05), base: H * 0.06, height: H * 0.9, color: shade(d.color, 0.78) }); // friso
    parts.push({ pts: boxPts(x, -hy * 1.0, hx * 0.07, hy * 0.05), base: H * 0.06, height: H * 0.9, color: shade(d.color, 0.78) });
  }
  // portas na ponta +x (2 folhas + travas) substituem 2 frisos do teto visual
  parts.push(
    { pts: boxPts(hx * 1.0, -hy * 0.48, hx * 0.04, hy * 0.46), base: H * 0.05, height: H * 0.92, color: shade(d.color, 0.88) },
    { pts: boxPts(hx * 1.0, hy * 0.48, hx * 0.04, hy * 0.46), base: H * 0.05, height: H * 0.92, color: shade(d.color, 0.88) },
  );
  return parts.slice(0, 14);
}

/** Antena parabólica: base + mastro + prato inclinado em degraus + braço/LNB (7 peças). */
export function antenaParabolicaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: ellAt(0, 0, hx * 0.42, hy * 0.42, 10), base: 0, height: H * 0.1, color: "#5a5a66" }, // base
    { pts: ellAt(0, 0, hx * 0.12, hy * 0.12, 8), base: H * 0.1, height: H * 0.52, color: "#8a8f98" }, // mastro
    { pts: ellAt(0, -hy * 0.18, hx * 0.95, hy * 0.8, 14), base: H * 0.52, height: H * 0.68, color: shade(d.color, 0.85) }, // prato (borda)
    { pts: ellAt(0, -hy * 0.1, hx * 0.72, hy * 0.6, 14), base: H * 0.68, height: H * 0.8, color: d.color }, // prato (meio)
    { pts: ellAt(0, -hy * 0.02, hx * 0.42, hy * 0.36, 12), base: H * 0.8, height: H * 0.9, color: shade(d.color, 1.08) }, // fundo do prato
    { pts: boxPts(0, hy * 0.42, 0.06, hy * 0.42), base: H * 0.72, height: H * 0.8, color: "#5a5a66" }, // braço
    { pts: ellAt(0, hy * 0.82, hx * 0.14, hy * 0.14, 8), base: H * 0.74, height: H * 0.9, color: "#2b2b35" }, // LNB
  ];
}

/** Muro de tijolos com portão: 2 trechos + pilares + portão de grade + fiadas (9 peças). */
export function muroTijolosPortaoParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const brick = d.color, mortar = shade(d.color, 1.3);
  const parts = [
    { pts: boxPts(-hx * 0.68, 0, hx * 0.32, hy), base: 0, height: H, color: brick },
    { pts: boxPts(hx * 0.68, 0, hx * 0.32, hy), base: 0, height: H, color: brick },
    { pts: boxPts(-hx * 0.68, 0, hx * 0.32, hy * 1.06), base: H * 0.42, height: H * 0.5, color: mortar }, // fiada
    { pts: boxPts(hx * 0.68, 0, hx * 0.32, hy * 1.06), base: H * 0.42, height: H * 0.5, color: mortar },
    { pts: boxPts(-hx * 0.36, 0, hx * 0.07, hy * 1.35), base: 0, height: H * 1.14, color: shade(brick, 0.8) }, // pilar
    { pts: boxPts(hx * 0.36, 0, hx * 0.07, hy * 1.35), base: 0, height: H * 1.14, color: shade(brick, 0.8) },
    { pts: boxPts(-hx * 0.36, 0, hx * 0.1, hy * 1.5), base: H * 1.14, height: H * 1.22, color: mortar }, // chapéu do pilar
    { pts: boxPts(hx * 0.36, 0, hx * 0.1, hy * 1.5), base: H * 1.14, height: H * 1.22, color: mortar },
  ];
  // portão: grade fina entre os pilares (3 barras verticais num bloco só + travessa)
  parts.push(
    { pts: boxPts(0, 0, hx * 0.3, hy * 0.22), base: H * 0.08, height: H * 0.9, color: "#2b2b35" },
    { pts: boxPts(0, hy * 0.3, hx * 0.3, hy * 0.1), base: H * 0.46, height: H * 0.56, color: "#55555f" },
  );
  return parts;
}

/** Sacos de lixo: 4 sacos pretos amarrados agrupados (corpo + nó) = 8 peças. */
export function sacosLixoParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const parts = [];
  const bag = (cx, cy, r, h, tone) => {
    parts.push({ pts: ellAt(cx, cy, r, r * 0.9, 10), base: 0, height: h * 0.82, color: shade(d.color, tone) });
    parts.push({ pts: ellAt(cx, cy, r * 0.34, r * 0.3, 8), base: h * 0.82, height: h, color: shade(d.color, tone * 1.7) }); // nó amarrado
  };
  bag(-hx * 0.45, -hy * 0.3, hx * 0.42, H, 1);
  bag(hx * 0.42, -hy * 0.38, hx * 0.38, H * 0.88, 1.25);
  bag(hx * 0.1, hy * 0.42, hx * 0.46, H * 0.94, 0.85);
  bag(-hx * 0.62, hy * 0.48, hx * 0.3, H * 0.7, 1.45);
  return parts;
}

/** Barricada de sacos de areia: fileiras desencontradas em pirâmide (10 peças). */
export function barricadaSacosAreiaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const parts = [];
  const row = (y, n, f0, f1, span) => {
    for (let i = 0; i < n; i++) {
      const x = n === 1 ? 0 : -span + (2 * span * i) / (n - 1);
      parts.push({
        pts: ellAt(x, y, (span / n) * 1.05, hy * 0.52, 10),
        base: H * f0, height: H * f1, color: shade(d.color, 0.9 + ((i + n) % 3) * 0.12),
      });
    }
  };
  row(-hy * 0.42, 4, 0, 0.36, hx * 0.78);
  row(hy * 0.42, 4, 0, 0.36, hx * 0.78);
  row(0, 3, 0.34, 0.68, hx * 0.58);
  row(0, 2, 0.66, 1.0, hx * 0.34);
  return parts.slice(0, 13);
}

/** Tenda de campanha militar: lona em 2 águas (degraus) + entrada + mastro (8 peças). */
export function tendaCampanhaParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: boxPts(0, 0, hx * 1.02, hy * 1.02), base: 0, height: 0.08, color: shade(d.color, 0.65) }, // lona do chão
    { pts: boxPts(0, 0, hx, hy), base: 0.08, height: H * 0.42, color: d.color }, // paredes
    { pts: boxPts(0, 0, hx * 1.04, hy * 0.78), base: H * 0.42, height: H * 0.68, color: shade(d.color, 1.08) }, // água 1
    { pts: boxPts(0, 0, hx * 1.04, hy * 0.48), base: H * 0.68, height: H * 0.88, color: shade(d.color, 1.16) }, // água 2
    { pts: boxPts(0, 0, hx * 1.04, hy * 0.16), base: H * 0.88, height: H, color: shade(d.color, 1.24) }, // cumeeira
    { pts: boxPts(hx * 0.99, 0, hx * 0.04, hy * 0.34), base: 0.08, height: H * 0.62, color: "#23281c" }, // entrada
    { pts: boxPts(hx * 0.99, -hy * 0.42, hx * 0.04, hy * 0.1), base: 0.08, height: H * 0.62, color: shade(d.color, 0.8) }, // aba
    { pts: ellAt(-hx * 0.9, 0, 0.09, 0.09, 8), base: H * 0.8, height: H * 1.18, color: "#3a3a44" }, // mastro/bandeira
  ];
}

/** Caixa de munição/suprimentos: caixa verde + tampa + alça + faixa (5 peças). */
export function caixaMunicaoParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  return [
    { pts: boxPts(0, 0, hx, hy), base: 0, height: H * 0.78, color: d.color },
    { pts: boxPts(0, 0, hx * 1.04, hy * 1.05), base: H * 0.78, height: H, color: shade(d.color, 0.82) }, // tampa
    { pts: boxPts(0, 0, hx * 0.42, hy * 0.16), base: H, height: H * 1.22, color: "#2b2b35" }, // alça
    { pts: boxPts(0, hy * 1.02, hx * 0.7, hy * 0.06), base: H * 0.3, height: H * 0.58, color: "#e8d98a" }, // faixa/rótulo
    { pts: boxPts(-hx * 0.72, hy * 1.02, hx * 0.1, hy * 0.06), base: H * 0.62, height: H * 0.95, color: "#3a3a44" }, // fecho
  ];
}

export function tentParts(d) {
  const H = d.height, hx = d.hx, hy = d.hy;
  const parts = [
    { pts: boxPts(0, 0, hx * 1.02, hy * 1.02), base: 0, height: 0.06, color: shade(d.color, 0.7) }, // lona do chão
  ];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      parts.push({ pts: boxPts(sx * hx * 0.8, sy * hy * 0.8, 0.1, 0.1), base: 0.06, height: H * 0.55, color: shade(d.color, 0.6) }); // pernas
  parts.push(
    { pts: boxPts(0, 0, hx * 0.95, hy * 0.95), base: H * 0.55, height: H * 0.72, color: d.color }, // lona (degrau 1)
    { pts: boxPts(0, 0, hx * 0.97, hy * 0.97), base: H * 0.55, height: H * 0.6, color: "#f5f0e6" }, // faixa clara na base da lona
    { pts: boxPts(0, 0, hx * 0.6, hy * 0.6), base: H * 0.72, height: H * 0.88, color: shade(d.color, 1.08) }, // lona (degrau 2)
    { pts: boxPts(0, 0, hx * 0.32, hy * 0.32), base: H * 0.88, height: H * 0.97, color: shade(d.color, 1.15) }, // lona (degrau 3)
    { pts: boxPts(0, 0, 0.15, 0.15), base: H * 0.97, height: H, color: shade(d.color, 0.7) }, // topo
    { pts: boxPts(hx * 0.95, 0, 0.08, hy * 0.3), base: 0.06, height: H * 0.45, color: "#3b2414" }, // entrada
  );
  return parts;
}

/**
 * PR 64 — quantas lâminas horizontais uma peça tombada vira.
 * A extrusão do MapLibre é sempre vertical (pegada + base +
 * altura): não existe prisma inclinado na spec. A inclinação
 * real sai fatiando cada peça em lâminas horizontais finas,
 * cada uma com a pegada deslocada pela rotação naquela altura
 * e base/altura cobrindo os cantos girados da lâmina — o
 * volume tomba de verdade (silhueta, pegada e altura batem
 * com a rotação), com degraus de no máximo ~0,5 m de
 * deslocamento lateral entre lâminas. Teto de 28 por peça:
 * só objeto tombado paga, e o custo é por objeto editado, não
 * por frame (cache por assinatura, como sempre).
 */
export function tiltSliceCount(thickness, pitch, roll) {
  const t = Math.max(0, Number(thickness) || 0);
  const sin = Math.max(Math.abs(Math.sin(pitch || 0)), Math.abs(Math.sin(roll || 0)));
  if (!t || !sin) return 1;
  return clamp(Math.ceil(Math.max(t / 1.5, (t * sin) / 0.5)), 1, 28);
}

export function objectFeatures(d, poleRuntime = new Map(), opts = {}) {
  const preview = d.id === "preview";
  // PR 29 — eixo Z: o volume inteiro desloca junto (base e
  // altura somam `zOffset`); o preview continua no chão.
  const z = Number.isFinite(Number(d.zOffset)) ? Number(d.zOffset) : 0;
  const fin = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  // PR 64 — giro vertical: `opts.parents` é a cadeia de pais
  // do interior (pai imediato primeiro). Filho acompanha o
  // tombo do pai por composição de transformações na
  // renderização — os dados do filho não são reescritos, então
  // destombar o pai devolve o interior exatamente como era.
  const parents = !preview && opts && Array.isArray(opts.parents) ? opts.parents.filter(Boolean) : [];
  const own = tiltOf(d);
  const tilted = !preview && (own.pitch || own.roll || parents.some((p) => hasTilt(p)));
  const propsOf = (p) => ({
    id: d.id,
    // PR 51: base/height sempre números finitos — peça de
    // objeto antigo/incompleto não derruba a camada 3D com
    // null/NaN na expressão fill-extrusion.
    color: typeof p.color === "string" && p.color ? p.color : "#8a8f98",
    // copas das árvores construídas balançam com a ventania
    // (1 = copa baixa, 2 = copa alta; 3 = palmeira; 4 = mato;
    // troncos, inclusive os inclinados do PR 57, são firmes).
    // A fase é a da árvore inteira, para as copas balançarem
    // coerentes.
    sway: preview ? 0 : p.sway || 0,
    ...(d.type === "tree" ? { phase: treeSwayPhase(d.cx, d.cy) } : null),
    tier: d.alpha || 0,
  });
  if (!tilted) {
    // PR 66: id estável por peça (estrutura + índice) — é o
    // endereço que o `updateData` do MapLibre usa para mandar
    // só a peça que mudou, sem reenviar a fonte inteira.
    // `properties.id` continua sendo o id da estrutura (clique,
    // seleção); geometria/cor/camada não mudam.
    return objectParts(d, poleRuntime).map((p, i) => ({
      type: "Feature",
      id: `${d.id}#${i}`,
      properties: {
        ...propsOf(p),
        base: preview ? 0 : fin(p.base) + z,
        height: preview ? 1 : fin(p.height) + z,
      },
      geometry: { type: "Polygon", coordinates: [placeRing(d, p.pts)] },
    }));
  }
  // Transforma um ponto local da peça (u, v, altura) para
  // lng/lat + altura final, aplicando o tombo próprio e o de
  // cada pai (do imediato ao avô), com pivô no centro do
  // volume de cada um (altura/2) e o `zOffset` de cada um.
  const transform = (u, v, zz) => {
    let [x, y, h] = rotateTiltPoint(u, v, zz, own.pitch, own.roll, fin(d.height) / 2);
    h += z;
    let cur = d;
    for (const parent of parents) {
      // ponto no referencial local do pai: deslocamento do
      // centro do filho + giro relativo (yaw) entre os dois
      const dxm = (cur.cx - parent.cx) * METERS_PER_DEG_LON;
      const dym = (cur.cy - parent.cy) * METERS_PER_DEG_LAT;
      const cp = Math.cos(parent.rot || 0), sp = Math.sin(parent.rot || 0);
      const ox = dxm * cp + dym * sp;
      const oy = -dxm * sp + dym * cp;
      const rel = (cur.rot || 0) - (parent.rot || 0);
      const cr = Math.cos(rel), sr = Math.sin(rel);
      const px = ox + x * cr - y * sr;
      const py = oy + x * sr + y * cr;
      const t = tiltOf(parent);
      [x, y, h] = rotateTiltPoint(px, py, h, t.pitch, t.roll, fin(parent.height) / 2);
      h += Number.isFinite(Number(parent.zOffset)) ? Number(parent.zOffset) : 0;
      cur = parent;
    }
    const [lng, lat] = localToLngLat(cur, x, y);
    return [lng, lat, h];
  };
  const maxPitch = Math.max(Math.abs(own.pitch), ...parents.map((p) => Math.abs(tiltOf(p).pitch)));
  const maxRoll = Math.max(Math.abs(own.roll), ...parents.map((p) => Math.abs(tiltOf(p).roll)));
  const out = [];
  for (const p of objectParts(d, poleRuntime)) {
    const base = fin(p.base), top = Math.max(base, fin(p.height));
    const n = tiltSliceCount(top - base, maxPitch, maxRoll);
    for (let k = 0; k < n; k++) {
      const z0 = base + ((top - base) * k) / n;
      const z1 = base + ((top - base) * (k + 1)) / n;
      const zm = (z0 + z1) / 2;
      const ring = p.pts.map(([u, v]) => {
        const [lng, lat] = transform(u, v, zm);
        return [lng, lat];
      });
      ring.push(ring[0]);
      // base/altura da lâmina cobrem os cantos girados dela
      // (pegada × os dois z da lâmina): é o que faz a extrusão
      // vertical representar o volume inclinado sem buraco.
      let lo = Infinity, hi = -Infinity;
      for (const [u, v] of p.pts)
        for (const zz of [z0, z1]) {
          const h = transform(u, v, zz)[2];
          if (h < lo) lo = h;
          if (h > hi) hi = h;
        }
      out.push({
        type: "Feature",
        id: `${d.id}#${out.length}`, // PR 66: id estável por peça (ver acima)
        properties: { ...propsOf(p), base: lo, height: Math.max(hi, lo + 0.01) },
        geometry: { type: "Polygon", coordinates: [ring] },
      });
    }
  }
  return out;
}

/** Casco convexo 2D (monotone chain) — contorno projetado do volume tombado. */
export function convexHull(pts) {
  const sorted = [...new Map(pts.map(([x, y]) => [`${x}|${y}`, [x, y]])).values()]
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return sorted;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}

export function outlinePts(d) {
  // PR 64: objeto tombado — o contorno de seleção/hover é a
  // projeção no chão do volume girado (pegada no chão e no
  // topo, casco convexo), não a pegada original: selecionar
  // um prédio deitado mostra a silhueta deitada.
  if (hasTilt(d) && d.type !== "wall") {
    const { pitch, roll } = tiltOf(d);
    const pivot = (Number.isFinite(Number(d.height)) ? Number(d.height) : 0) / 2;
    const base = d.type === "pole"
      ? ellipsePts(Math.max(poleRadius(d) * 3, 2.5), Math.max(poleRadius(d) * 3, 2.5), 16)
      : localRing(d);
    const pts = [];
    for (const [u, v] of base)
      for (const zz of [0, pivot * 2]) {
        const [x, y] = rotateTiltPoint(u, v, zz, pitch, roll, pivot);
        pts.push([x, y]);
      }
    const hull = convexHull(pts);
    if (hull.length >= 3) return hull;
  }
  if (d.type === "pole") {
    const r = Math.max(poleRadius(d) * 3, 2.5);
    return ellipsePts(r, r, 16);
  }
  if (["rock", "tree", "palm", "campfire", "grassL", "grassM", "grassH"].includes(d.type)) return ellipsePts(d.hx, d.hy, 20);
  if (d.type === "wall") return [...d.pts, ...d.pts.slice(0, -1).reverse()];
  return localRing(d);
}
export const outlineRing = (d) => placeRing(d, outlinePts(d));
export const lineFC = (ring) => ({
  type: "FeatureCollection",
  features: [
    { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ring } },
  ],
});

export default sanitizeObject;
