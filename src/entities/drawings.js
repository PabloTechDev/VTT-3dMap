/**
 * Xandre — src/entities/drawings.js
 * PR 3 (Entidades: estruturas, postes e veículos)
 *
 * Desenho das estruturas no mapa, extraído VERBATIM da seção 5a
 * de `mapa3d.js` (linhas 1564–1820, mais `afterPayloadBuild()`,
 * linhas 2561–2575): `featCache`, `objSig`, `cachedFeatures`,
 * `cloneSway`, `refreshDrawings`/`refreshDrawingsNow`,
 * `buildPropsWind`, `propsWindStep`, `swayProps`, e o
 * orquestrador `afterPayloadBuild()`.
 *
 * O que era global virou argumento/closure de
 * `createDrawings({ state, geo, runtime, hooks, poles })`:
 * - `featCache`, `propsWind`, `propsFC`, `drawTimer`,
 *   `drawPreview`, `fire` (estado do `tickFire`) vivem dentro
 *   do factory — um factory por mesa, como um `state` por mesa.
 * - `refreshCars()` (vehicles.js) → `hooks.refreshCars`
 *   (default no-op; ligar no PR 7 — o objeto `hooks` é guardado
 *   por referência, então atribuir depois funciona).
 * - `refreshPoleVisuals()` → `poles.refreshPoleVisuals` quando
 *   o factory de postes é passado, senão `hooks.refreshPoleVisuals`.
 * - Fontes do mapa (`drawings-source`, `props-source`,
 *   `ghost-source`, `sway-source`) → `runtime.map` ou
 *   `hooks.<name>Source`; sem mapa carregado, as funções saem
 *   cedo — igual ao original (`if (!mapLoaded) return`).
 * - `setTimeout` do debounce de 16 ms → `hooks.setTimeout`
 *   (default global), para os testes controlarem o relógio.
 * - `afterPayloadBuild()` chama funções de UI do PR 5
 *   (`clearGizmo`, `closeWheel`, `syncBuildUI`,
 *   `refreshSelectionOutline`, `$("obj-panel").hidden`) — todas
 *   viram hooks com default no-op (e `objPanelEl` opcional).
 *   `poleRuntime.clear()` é feito no `poleRuntime` passado ao
 *   factory (ou ao de `poles`, se fornecido).
 *
 * Cache das peças 3D por estrutura (só recalcula o que mudou) e
 * junta várias chamadas seguidas num único envio ao mapa:
 * arrastar/redimensionar com muitas estruturas fica leve.
 * A regra de limpeza do cache (só quando `featCache.size >
 * drawings.length + 60`) é a original, verbatim.
 *
 * PR 21: `refreshDrawingsNow()` renderiza a lista de
 * `hooks.visibleDrawings()` quando ela existe — dentro de um
 * interior, só o pai e os filhos; fora, `state.drawings` como
 * antes (ver `src/entities/interiors.js`).
 *
 * PR 27 (item 5, causa 1): dentro de um interior, o pai ATIVO
 * (via `hooks.interiorParent`, o mesmo hook que o `main.js` já
 * liga para os pins) é roteado para o balde fantasma com
 * `INTERIOR_PARENT_GHOST_TIER` (opacidade 0,2) — o telhado opaco
 * ocluiria os filhos no depth buffer compartilhado das
 * fill-extrusions. As feições são CLONADAS com o tier
 * sobrescrito (`cloneGhost`): as em cache são compartilhadas e
 * não podem ser mutadas, senão o pai voltaria fantasma ao sair.
 * Pai que já é fantasma (`alpha > 0`) mantém o tier que o
 * mestre escolheu; fora do interior (ou sem o hook), nada muda.
 */

"use strict";

import { METERS_PER_DEG_LAT, METERS_PER_DEG_LON } from "../config/constants.js";
import { PROP_TYPES, isVehicle, INTERIOR_PARENT_GHOST_TIER } from "./specs.js";
import { fcOf, objectFeatures } from "./objects.js";
import { flattenDrawings, findParentOf } from "./interiors.js";

export function createFeatCache() {
  return new Map();
}

/** Assinatura de uma estrutura: mudou qualquer campo relevante → recalcula as peças. */
export function objSig(d, poleRuntime = new Map()) {
  // `vehicleLit` precisa do poleRuntime; reimplementado aqui sem
  // importar o ciclo objects→drawings: o valor é o mesmo que
  // `vehicleLit(d, poleRuntime) ? 1 : 0` para veículos.
  const lit = isVehicle(d)
    ? d.faulty
      ? !poleRuntime.get(d.id) || poleRuntime.get(d.id).on !== false
      : !!d.lights
    : false;
  return [
    d.type, d.cx, d.cy, d.hx, d.hy, d.rot, d.fx, d.fy, d.height, d.color, d.seed,
    d.faulty ? 1 : 0, d.lights ? 1 : 0, d.alpha || 0, d.w || 0, d.zOffset || 0,
    d.pts ? d.pts.length : 0, lit ? 1 : 0,
    // PR 31: as cores do portal entram na geometria — mudar uma
    // delas tem de invalidar o cache, senão o refresh mostraria
    // o portal com a cor velha.
    d.portalColor2 || "", d.portalBoltColor || "", d.portalParticleColor || "",
    d.variant || "", // PR 54: variante da árvore muda a geometria
    d.pitch || 0, d.roll || 0, // PR 64: giro vertical muda a geometria
  ].join("|");
}

export function createDrawings({ state, geo, runtime = {}, poleRuntime = new Map(), poles = null, hooks = {} } = {}) {
  if (!state) throw new Error("createDrawings({ state }): state é obrigatório.");
  const featCache = hooks.featCache || new Map();
  const setTimeoutFn = hooks.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const nowFn = hooks.now || (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const refreshCars = () => {
    if (typeof hooks.refreshCars === "function") hooks.refreshCars();
  };
  const refreshPoleVisuals = () => {
    if (poles && typeof poles.refreshPoleVisuals === "function") poles.refreshPoleVisuals();
    else if (typeof hooks.refreshPoleVisuals === "function") hooks.refreshPoleVisuals();
  };
  const updatePoleLighting = () => {
    if (poles && typeof poles.updatePoleLighting === "function") return poles.updatePoleLighting();
    if (typeof hooks.updatePoleLighting === "function") return hooks.updatePoleLighting();
    return false;
  };

  function mapSource(name) {
    if (hooks[`${name}Source`]) return hooks[`${name}Source`];
    const map = hooks.map || runtime.map;
    return map && typeof map.getSource === "function" ? map.getSource(name) : null;
  }

  function cachedFeatures(d, parents = null) {
    // PR 64: filho de interior acompanha o tombo do pai na
    // renderização — a cadeia de pais entra na assinatura,
    // senão tombar o pai não invalidaria o cache do filho.
    const chain = parents || parentChainOf(d);
    const sig = objSig(d, poleRuntime) +
      (chain.length ? "|" + chain.map((p) => `${p.id}:${p.pitch || 0}:${p.roll || 0}:${p.zOffset || 0}`).join(",") : "");
    const c = featCache.get(d.id);
    if (c && c.sig === sig) return c.feats;
    const feats = objectFeatures(d, poleRuntime, { parents: chain });
    featCache.set(d.id, { sig, feats, swayClones: new Map() });
    return feats;
  }
  /** Cadeia de pais (imediato primeiro) — só dentro de interior a vista renderiza filhos. */
  function parentChainOf(d) {
    if (typeof hooks.interiorParent !== "function" || !hooks.interiorParent()) return [];
    const chain = [];
    let cur = d;
    for (let i = 0; i < 4; i++) {
      const parent = findParentOf(state, cur.id);
      if (!parent) break;
      chain.push(parent);
      cur = parent;
    }
    return chain;
  }
  const cloneSway = (f) => ({
    type: "Feature",
    properties: f.properties,
    geometry: { type: "Polygon", coordinates: [f.geometry.coordinates[0].map((q) => [q[0], q[1]])] },
  });
  // PR 58 (teto de 3.000): o clone da copa que o vento muta é
  // CACHEADO junto das feições do objeto — antes, cada refresh
  // clonava todas as copas (2.160 clones no cenário de 3.000) e
  // reenviava todas as fontes ao MapLibre, que reindexa tudo.
  // Com refs estáveis, `refreshDrawingsNow` só reenvia a fonte
  // cujas feições mudaram de verdade. O anel original fica no
  // WeakMap para resetar o clone quando o conjunto muda (o
  // vento já mexeu nas coordenadas dele).
  const swayOriginalRing = new WeakMap();
  function cachedSwayClone(d, f) {
    const entry = featCache.get(d.id);
    if (!entry) return cloneSway(f);
    let clone = entry.swayClones.get(f);
    if (!clone) {
      clone = cloneSway(f);
      swayOriginalRing.set(clone, f.geometry.coordinates[0]);
      entry.swayClones.set(f, clone);
    }
    return clone;
  }
  const sameRefs = (a, b) =>
    !!a && !!b && a.length === b.length && a.every((f, i) => f === b[i]);
  // Últimas feições enviadas por fonte (refs, não cópias).
  const lastSent = { shapes: null, props: null, ghost: null, sway: null };
  function sendSource(name, key, feats) {
    const src = mapSource(name);
    const prev = lastSent[key];
    // Fonte recriada (outro objeto) recebe de novo, mesmo com as
    // mesmas feições — senão a camada nasceria vazia.
    if (prev && prev.src === src && sameRefs(prev.feats, feats)) return false;
    lastSent[key] = { src, feats };
    if (src) src.setData(fcOf(feats));
    return true;
  }
  // PR 27: clona uma feição com o `tier` sobrescrito — a geometria
  // é compartilhada (não é mutada); só `properties` é copiado.
  const cloneGhost = (f, tier) => ({
    type: "Feature",
    properties: { ...f.properties, tier },
    geometry: f.geometry,
  });

  let drawTimer = 0,
    drawPreview = null;
  function refreshDrawings(preview = null) {
    if (!runtime.mapLoaded) return;
    drawPreview = preview;
    if (drawTimer) return;
    drawTimer = setTimeoutFn(() => {
      drawTimer = 0;
      const pv = drawPreview;
      drawPreview = null;
      refreshDrawingsNow(pv);
    }, 16);
  }
  function refreshDrawingsNow(preview = null) {
    if (!runtime.mapLoaded) return;
    const shapes = [],
      props = [],
      sway = [],
      ghost = [];
    if (featCache.size > state.drawings.length + 60) {
      // PR 21: o cache também guarda peças de filhos do interior
      // — os ids deles entram no conjunto, senão o cache do
      // interior seria podado a cada refresh.
      const ids = new Set(flattenDrawings(state.drawings).map((d) => d.id));
      for (const k of featCache.keys()) if (!ids.has(k)) featCache.delete(k);
    }
    // PR 21: dentro de um interior, só o pai e os filhos dele
    // são renderizados — a cidade não vai para as fontes (ver
    // `src/entities/interiors.js`, `visibleDrawings`). Fora do
    // interior, `hooks.visibleDrawings` não existe e a lista é
    // `state.drawings`, como antes. O cache NÃO é podado pela
    // lista visível (usa `state.drawings`, acima): ao sair, a
    // cidade volta sem recalcular as peças.
    const list =
      typeof hooks.visibleDrawings === "function" ? hooks.visibleDrawings() : state.drawings;
    // PR 27 (item 5, causa 1): o pai do interior ativo, se houver
    // (`hooks.interiorParent`, ligado no `main.js` — o mesmo hook
    // que os pins usam). Sem ele, nada muda.
    const interiorParent = typeof hooks.interiorParent === "function" ? hooks.interiorParent() : null;
    const interiorParentId = interiorParent ? interiorParent.id : null;
    for (const d of list) {
      if (isVehicle(d)) continue; // veículos vão por refreshCars
      const feats = cachedFeatures(d);
      if (interiorParentId && d.id === interiorParentId && !d.alpha) {
        // Pai opaco dentro do interior: TODAS as peças (formas,
        // props e sway — um pai pode até ser árvore, `canEnter`
        // só exclui veículos) vão para o balde fantasma, clonadas
        // com o tier do interior. O cache não é tocado: ao sair,
        // o próximo refresh roteia o pai para o balde opaco de
        // novo, sozinho. Pai que já é fantasma cai no ramo de
        // baixo, com o tier que o mestre escolheu.
        for (const f of feats) ghost.push(cloneGhost(f, INTERIOR_PARENT_GHOST_TIER));
        continue;
      }
      if (d.alpha > 0 && d.type !== "pole") ghost.push(...feats);
      else if (PROP_TYPES.includes(d.type))
        for (const f of feats) (f.properties.sway ? sway : props).push(f.properties.sway ? cachedSwayClone(d, f) : f);
      else shapes.push(...feats);
    }
    const a = mapSource("drawings-source");
    if (preview) {
      // pré-visualização durante o arrasto: só a camada das formas muda
      if (a) a.setData(fcOf([...shapes, ...objectFeatures(preview, poleRuntime)]));
      lastSent.shapes = null; // o próximo refresh completo reenvia
      return;
    }
    refreshCars();
    // PR 58: fonte com as mesmas feições (refs) não é reenviada
    // — editar um sobrado não reindexa props/fantasmas/copas no
    // MapLibre. Quem mudou, muda de ref (cache por assinatura).
    sendSource("drawings-source", "shapes", shapes);
    sendSource("props-source", "props", props);
    sendSource("ghost-source", "ghost", ghost);
    if (!sameRefs(lastSent.sway && lastSent.sway.feats, sway) || (lastSent.sway && lastSent.sway.src !== mapSource("sway-source"))) {
      // Conjunto de copas mudou: reseta os anéis que o vento já
      // mexeu, reconstrói o vento e envia. Conjunto igual: o
      // tick do vento (swayProps) é quem reenvia, no ritmo dele.
      for (const clone of sway) {
        const ring = swayOriginalRing.get(clone);
        if (ring) clone.geometry.coordinates[0] = ring.map((q) => [q[0], q[1]]);
      }
      buildPropsWind(sway);
      if (state.wind && propsWind.length) propsWindStep(nowFn() / 1000, false);
      propsFC = fcOf(sway); // fonte própria das copas/folhas/mato: o vento só reenvia isto
      const s = mapSource("sway-source");
      lastSent.sway = { src: s, feats: sway };
      if (s) s.setData(propsFC);
    }
    refreshPoleVisuals();
  }

  // ---------- ventania nas árvores CONSTRUÍDAS (mesma ondulação das árvores do mapa) ----------
  let propsWind = [],
    propsFC = null,
    propsWindWasOn = false;
  function buildPropsWind(props) {
    propsWind = [];
    for (const f of props) {
      const sw = f.properties.sway;
      if (!sw) continue;
      const ring = f.geometry.coordinates[0];
      const n = ring.length - 1;
      let cx = 0,
        cy = 0;
      for (let k = 0; k < n; k++) {
        cx += ring[k][0];
        cy += ring[k][1];
      }
      cx /= n;
      cy /= n;
      propsWind.push({
        base: ring.map((q) => [q[0], q[1]]),
        work: ring, // é o próprio anel da feature: alterá-lo move a copa
        cx,
        cy,
        n,
        amp: sw === 1 ? 0.9 : sw === 3 ? 0.6 : sw === 4 ? 0.3 : 1.8, // 2 = copa alta
        // PR 54/57: árvore declara a fase do centro dela (copas
        // coerentes); palmeira/mato seguem a do anel.
        phase: Number.isFinite(f.properties.phase)
          ? f.properties.phase
          : Math.abs(cx * 1e5 * 0.37 + cy * 1e5 * 0.71) % (Math.PI * 2),
      });
    }
  }
  function propsWindStep(t, still) {
    const wx = Math.cos(0.5),
      wy = Math.sin(0.5);
    for (const it of propsWind) {
      const gust = 0.55 + 0.45 * Math.sin(t * 0.6 + it.cx * 4000 + it.cy * 3000);
      const sway = 0.6 * Math.sin(t * 1.9 + it.phase) + 0.4 * Math.sin(t * 3.1 + it.phase * 1.7);
      const lean = still ? 0 : it.amp * gust * (0.5 + 0.5 * sway);
      const side = still ? 0 : it.amp * gust * 0.18 * Math.sin(t * 1.3 + it.phase);
      for (let k = 0; k <= it.n; k++) {
        const kk = k === it.n ? 0 : k;
        const bx = it.base[kk][0],
          by = it.base[kk][1];
        const rx = (bx - it.cx) * METERS_PER_DEG_LON,
          ry = (by - it.cy) * METERS_PER_DEG_LAT;
        const rl = Math.hypot(rx, ry) || 1;
        const fl = still ? 0 : 0.3 * gust * Math.sin(t * 4.2 + it.phase + kk * 1.3);
        it.work[k][0] = bx + (lean * wx - side * wy + (fl * rx) / rl) / METERS_PER_DEG_LON;
        it.work[k][1] = by + (lean * wy + side * wx + (fl * ry) / rl) / METERS_PER_DEG_LAT;
      }
    }
  }
  function swayProps(forceStill = false) {
    if (!propsWind.length) {
      propsWindWasOn = false;
      return;
    }
    // PR 42: portão de zoom do vento (wind.js) — congela os
    // props na posição original uma vez, como desligar o vento.
    if (forceStill) {
      if (!propsWindWasOn) return;
      propsWindWasOn = false;
      propsWindStep(0, true);
      const srcStill = mapSource("sway-source");
      if (srcStill && propsFC) srcStill.setData(propsFC);
      return;
    }
    if (state.wind) propsWindWasOn = true;
    else if (propsWindWasOn) propsWindWasOn = false;
    else return;
    propsWindStep(state.wind ? nowFn() / 1000 : 0, !state.wind);
    const src = mapSource("sway-source");
    if (src && propsFC) src.setData(propsFC);
  }

  /**
   * Orquestrador fino chamado depois de carregar/aplicar um save
   * (original, linhas 2561–2575). As chamadas de UI do PR 5
   * (`clearGizmo`, `closeWheel`, `syncBuildUI`,
   * `refreshSelectionOutline`) são hooks no-op por padrão; as de
   * entidades (`refreshDrawings`, `updatePoleLighting`,
   * `syncCarBadges`) são reais — `syncCarBadges` vem de
   * `hooks.syncCarBadges` (vehicles.js, ligado no PR 7).
   */
  function afterPayloadBuild() {
    poleRuntime.clear();
    state.selectedObjectId = null;
    state.selectedObjectIds = [];
    if (typeof hooks.clearGizmo === "function") hooks.clearGizmo();
    if (typeof hooks.closeWheel === "function") hooks.closeWheel();
    const panel = hooks.objPanelEl !== undefined ? hooks.objPanelEl : null;
    if (panel) panel.hidden = true;
    if (typeof hooks.syncBuildUI === "function") hooks.syncBuildUI();
    refreshDrawings();
    if (typeof hooks.refreshSelectionOutline === "function") hooks.refreshSelectionOutline();
    updatePoleLighting();
    if (typeof hooks.syncCarBadges === "function") hooks.syncCarBadges();
  }

  return {
    featCache,
    poleRuntime,
    objSig: (d) => objSig(d, poleRuntime),
    cachedFeatures,
    cloneSway,
    refreshDrawings,
    refreshDrawingsNow,
    buildPropsWind,
    propsWindStep,
    swayProps,
    afterPayloadBuild,
    // Introspecção para testes (não faz parte da API do mapa).
    _debug: {
      get propsWind() { return propsWind; },
      get propsFC() { return propsFC; },
      get drawTimer() { return drawTimer; },
    },
  };
}

export default createDrawings;
