/**
 * Xandre — src/entities/poles.js
 * PR 3 (Entidades: estruturas, postes e veículos)
 *
 * Luz dos postes, extraída VERBATIM da seção 5a de `mapa3d.js`
 * (linhas 1703–1820): `refreshPoleVisuals`,
 * `updateGlowOpacity`, `updatePoleLighting`, `tickPoleFlicker`,
 * mais `poleRadius`/`poleLightRadius`/`poleIsOn` (que vivem em
 * `objects.js` e são re-exportados aqui por conveniência).
 *
 * O que era global virou argumento, no padrão do PR 1/2:
 * - `state`, `geo`, `runtime` (com `poleLit`, `map`,
 *   `mapLoaded`) entram em `createPoles({ state, geo, runtime, hooks })`.
 * - `poleRuntime` (id -> { on, next }) é criado por
 *   `createPoleRuntime()` e passado ao factory — é runtime e
 *   NUNCA vai para o save. `afterPayloadBuild()` (drawings.js)
 *   o limpa com `.clear()`.
 * - `updateTokenVisibility()` (seção 7, PR 4) →
 *   `hooks.onTokensVisibility` (default no-op).
 * - `fogGeoJSON()` (PR 2) é importado de `src/map/geojson.js`;
 *   a fonte `fog-source` vem de `runtime.map` ou de
 *   `hooks.fogSource`.
 * - PR 22: `updatePoleLighting()` NÃO escreve mais na
 *   `fog-source` direto — quem escreve nela é só o `refreshFog`
 *   (`map/fog.js`, via `hooks.refreshFog`, ligado no `main.js`),
 *   para a névoa da visão do jogador não voltar a ser a de
 *   `explored` quando um poste pisca. Sem o hook (uso isolado /
 *   testes antigos), mantém a escrita direta com o `fogGeoJSON`
 *   original.
 * - `refreshCars()` (vehicles.js) → `hooks.refreshCars`
 *   (default no-op; a ligação real acontece no `main.js` do
 *   PR 7, que recebe os dois factories e os conecta — o objeto
 *   `hooks` é guardado por referência, então atribuir
 *   `hooks.refreshCars = vehicles.refreshCars` depois de criar
 *   o factory funciona).
 * - Relógio e aleatoriedade de `tickPoleFlicker()`:
 *   `hooks.now` (default `performance.now()`) e `hooks.random`
 *   (default `Math.random`), para os testes injetarem valores
 *   fixos sem esperar o tempo real.
 *
 * DIVERGÊNCIA INTENCIONAL (documentada): no original,
 * `updatePoleLighting()` fazia `poleLit = lit` — REATRIBUÍA o
 * `let` global. Aqui `runtime.poleLit` é o mesmo `Uint8Array`
 * do `createRuntime()` (PR 1) e é atualizado IN PLACE com
 * `.set(lit)`. O efeito observável é idêntico para quem lê
 * `runtime.poleLit`, e evita o problema do PR 2: `createFog()`
 * capturou a referência do array na criação, e uma reatribuição
 * deixaria a névoa lendo o array velho (vazio). Nenhum outro
 * lugar do código original lia `poleLit` por reatribuição.
 */

"use strict";

import { METERS_PER_DEG_LAT, METERS_PER_DEG_LON, CELL_METERS } from "../config/constants.js";
import { tokenPosition } from "../core/geo.js";
import { fogGeoJSON } from "../map/geojson.js";
import { ensureGlowImages, glowFeature, glowOpacityExpression } from "../map/light-glow.js";
import { POLE_TRIGGER_M, LAMP_ON, LAMP_OFF, isVehicle } from "./specs.js";
import {
  poleRadius, poleLightRadius, poleIsOn, ellipsePts, placeRing,
  getObject as getObjectDeep, hasTilt, tiltOf, rotateTiltPoint,
} from "./objects.js";

export { poleRadius, poleLightRadius, poleIsOn } from "./objects.js";

/**
 * PR 42 — de quanto em quanto tempo `tickPoleFlicker` refaz a
 * varredura completa dos drawings procurando faulty. Entre
 * varreduras, o tick itera só a lista cacheada de faulty (o
 * caso comum, nenhum faulty, vira retorno imediato). Um faulty
 * novo/ligado entra em até este intervalo — imperceptível: o
 * primeiro flicker dele já nascia agendado para 500–3500 ms
 * depois da detecção.
 */
export const FAULTY_RESCAN_MS = 1000;

/** Cria o runtime do pisca dos postes (id -> { on, next }). Não é salvo. */
export function createPoleRuntime() {
  return new Map();
}

export function createPoles({ state, geo, runtime = {}, poleRuntime = new Map(), hooks = {} } = {}) {
  if (!state || !geo) {
    throw new Error("createPoles({ state, geo }): state e geo são obrigatórios.");
  }
  const doc =
    hooks.document !== undefined
      ? hooks.document
      : typeof document !== "undefined"
        ? document
        : null;
  const onTokensVisibility = hooks.onTokensVisibility || (() => {});
  const nowFn = hooks.now || (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const randomFn = hooks.random || Math.random;

  function mapSource(name) {
    if (hooks[`${name}Source`]) return hooks[`${name}Source`];
    const map = hooks.map || runtime.map;
    return map && typeof map.getSource === "function" ? map.getSource(name) : null;
  }

  /** Cabeça acesa/apagada dos postes + poça de luz no chão. */
  function refreshPoleVisuals() {
    if (!runtime.mapLoaded) return;
    const lamps = [],
      glow = [];
    for (const d of state.drawings) {
      // PR 48: uma feição de luz por fonte (gradiente radial suave,
      // ver map/light-glow.js) — antes eram 3 discos concêntricos
      // com bordas duras que viravam faixas no chão.
      if (d.type === "campfire") glow.push(glowFeature(d.cx, d.cy, 9, { campfire: true }));
      if (d.type !== "pole") continue;
      const on = poleIsOn(d, poleRuntime),
        r = poleRadius(d);
      // PR 29 — eixo Z: a lâmpada sobe junto com o poste elevado
      // (o glow fica no chão por definição, como o feixe do farol).
      const z = Number.isFinite(Number(d.zOffset)) ? Number(d.zOffset) : 0;
      const h = Number.isFinite(Number(d.height)) ? Number(d.height) : 0;
      // PR 64: poste tombado (pitch/roll) leva a cabeça junto
      // — centro no topo girado; a poça de luz fica no chão
      // sob o poste, como o glow do poste elevado (PR 29).
      let lampPts = ellipsePts(r * 2.4, r * 2.4, 8, Math.PI / 8);
      let lampBase = h + z, lampTop = h + z + r * 2.6;
      if (hasTilt(d)) {
        const { pitch, roll } = tiltOf(d);
        const [tx, ty, tz] = rotateTiltPoint(0, 0, h, pitch, roll, h / 2);
        lampPts = lampPts.map(([u, v]) => [u + tx, v + ty]);
        lampBase = tz + z - r * 1.3;
        lampTop = tz + z + r * 1.3;
      }
      lamps.push({
        type: "Feature",
        properties: { id: d.id, base: lampBase, height: lampTop, color: on ? LAMP_ON : LAMP_OFF },
        geometry: { type: "Polygon", coordinates: [placeRing(d, lampPts)] },
      });
      if (on) glow.push(glowFeature(d.cx, d.cy, poleLightRadius(d)));
    }
    const fc = (features) => ({ type: "FeatureCollection", features });
    const l = mapSource("lamps-source");
    if (l) l.setData(fc(lamps));
    const g = mapSource("glow-source");
    if (g) g.setData(fc(glow));
  }

  function updateGlowOpacity() {
    const map = hooks.map || runtime.map;
    if (!runtime.mapLoaded || !map || typeof map.getLayer !== "function" || !map.getLayer("pole-glow")) return;
    // PR 48: a camada virou symbol com gradiente; a intensidade
    // por período vive em GLOW_OPACITY_BY_PRESET (light-glow.js).
    // PR 51: textura garantida em todo caminho de entrada
    // (campanha nova, restaurada local/cloud, importada) —
    // idempotente, só registra se faltar.
    ensureGlowImages(map);
    // PR 52 — independência provada, não só isenção: o PR 51
    // isentou a `pole-glow` do toggle "Mostrar nomes", mas
    // isentar não REEXIBE uma camada já escondida na sessão
    // (estado preso de interior/toggle anterior). Aqui, fora de
    // interior, a visibilidade da luz é reafirmada em todo
    // `applyMapLight` (load, período, sync, restauração): nomes
    // desligados + poste aceso = luz visível. Dentro de
    // interior quem manda é o `applyInteriorView` (cidade some).
    const insideInterior =
      typeof hooks.isInsideInterior === "function" && hooks.isInsideInterior();
    if (!insideInterior && typeof map.setLayoutProperty === "function")
      map.setLayoutProperty("pole-glow", "visibility", "visible");
    map.setPaintProperty("pole-glow", "icon-opacity", glowOpacityExpression(state.lightPreset));
    // PR 64: o feixe virou symbol em gradiente igual aos
    // postes — mesma intensidade por período e mesma
    // reafirmação de visibilidade (PR 52). O feixe aparece
    // também dentro de interior (veículo guardado, PR 55: a
    // fonte já é filtrada pela vista), então a reafirmação
    // dele não depende de estar fora.
    if (map.getLayer("beam-glow")) {
      if (typeof map.setLayoutProperty === "function")
        map.setLayoutProperty("beam-glow", "visibility", "visible");
      map.setPaintProperty("beam-glow", "icon-opacity", glowOpacityExpression(state.lightPreset));
    }
  }

  // ---------- mecânica dos postes: luz só aparece para quem chega perto ----------
  function updatePoleLighting() {
    const lit = new Uint8Array(geo.cols * geo.rows);
    const players = state.tokens.filter((t) => t.type === "player").map((t) =>
      tokenPosition(geo, t, {
        getObject: (id) => getObjectDeep(state, id), // PR 55: veículo filho também
        snapToGrid: state.snapToGrid,
      }),
    );
    if (players.length) {
      for (const d of state.drawings) {
        if (d.type !== "pole" || !poleIsOn(d, poleRuntime)) continue;
        const near = players.some(
          ([lng, lat]) =>
            Math.hypot((lng - d.cx) * METERS_PER_DEG_LON, (lat - d.cy) * METERS_PER_DEG_LAT) <= POLE_TRIGGER_M,
        );
        if (!near) continue;
        const R = poleLightRadius(d);
        const col0 = Math.floor((d.cx - geo.bounds.west) / geo.dlon);
        const row0 = Math.floor((d.cy - geo.bounds.south) / geo.dlat);
        const rc = Math.ceil(R / CELL_METERS) + 1;
        for (let row = Math.max(0, row0 - rc); row <= Math.min(geo.rows - 1, row0 + rc); row++) {
          for (let col = Math.max(0, col0 - rc); col <= Math.min(geo.cols - 1, col0 + rc); col++) {
            const [lng, lat] = geo.cellToCenter(col, row);
            if (Math.hypot((lng - d.cx) * METERS_PER_DEG_LON, (lat - d.cy) * METERS_PER_DEG_LAT) <= R)
              lit[geo.cellIndex(col, row)] = 1;
          }
        }
      }
    }
    const poleLit = runtime.poleLit;
    let changed = false;
    if (poleLit && poleLit.length === lit.length) {
      for (let i = 0; i < lit.length; i++)
        if (lit[i] !== poleLit[i]) {
          changed = true;
          break;
        }
      if (!changed) return false;
      // Divergência intencional: atualização IN PLACE (ver cabeçalho).
      poleLit.set(lit);
    } else {
      // Sem runtime.poleLit pré-criado: guarda o novo array no runtime.
      runtime.poleLit = lit;
      changed = true;
    }
    if (runtime.mapLoaded) {
      // PR 22: a `fog-source` tem UM escritor — `refreshFog`
      // (`map/fog.js`), que na visão do jogador desenha o FOV atual
      // em vez de `explored`. Escrever aqui direto com o `fogGeoJSON`
      // original faria a névoa voltar ao rastro permanente toda vez
      // que um poste piscasse. Sem o hook (uso isolado), a escrita
      // direta continua valendo (vista do mestre / testes antigos).
      if (typeof hooks.refreshFog === "function") hooks.refreshFog();
      else {
        const src = mapSource("fog-source");
        if (src) src.setData(fogGeoJSON({ state, geo, poleLit: runtime.poleLit }));
      }
    }
    onTokensVisibility();
    return true;
  }

  // PR 42: cache dos faulty (ver FAULTY_RESCAN_MS). Runtime,
  // nunca salvo; reconstruído na revarredura a partir do estado
  // atual, então criar/ligar/apagar faulty se reflete em ≤ 1 s
  // sem precisar invalidar de cada caminho de edição.
  let faultyCache = null,
    lastFaultyScan = -Infinity;

  /** Postes com defeito: acendem e apagam em tempos aleatórios. */
  function tickPoleFlicker() {
    if (!runtime.mapLoaded) return;
    // PR 42: aba oculta não pisca nem varre; ao voltar, o
    // flicker atrasado acontece no primeiro tick visível.
    if (doc && doc.hidden) return;
    const now = nowFn();
    if (!faultyCache || now - lastFaultyScan >= FAULTY_RESCAN_MS) {
      lastFaultyScan = now;
      faultyCache = state.drawings.filter(
        // PR 52: poste desligado (lit === false) não pisca.
        (d) => (d.type === "pole" || isVehicle(d)) && d.faulty && d.lit !== false,
      );
    }
    if (!faultyCache.length) return;
    let changed = false,
      vchanged = false;
    for (const d of faultyCache) {
      if (!d.faulty || d.lit === false) continue; // defeito/poste desligado depois da varredura
      let rt = poleRuntime.get(d.id);
      if (!rt) {
        rt = { on: true, next: now + 500 + randomFn() * 3000 };
        poleRuntime.set(d.id, rt);
      }
      if (now >= rt.next) {
        rt.on = !rt.on;
        rt.next =
          now +
          (rt.on
            ? randomFn() < 0.55 ? 60 + randomFn() * 200 : 1200 + randomFn() * 4500
            : randomFn() < 0.6 ? 70 + randomFn() * 220 : 500 + randomFn() * 2800);
        if (d.type === "pole") changed = true;
        else vchanged = true;
      }
    }
    if (changed) {
      refreshPoleVisuals();
      updatePoleLighting();
    }
    if (vchanged && typeof hooks.refreshCars === "function") hooks.refreshCars();
  }

  return {
    poleRuntime,
    refreshPoleVisuals,
    updateGlowOpacity,
    updatePoleLighting,
    tickPoleFlicker,
  };
}

export default createPoles;
