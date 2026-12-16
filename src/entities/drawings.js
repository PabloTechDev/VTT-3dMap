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
 *
 * PR 66 (performance do mapa): editar UMA estrutura reenviava
 * a fonte inteira (`props`: 16.875 feições / 6,6 MB no cenário
 * de 3.000 estruturas medido) para o MapLibre reindexar no
 * worker. Agora `sendSource` calcula o diff entre o último
 * conjunto confirmado e o novo (refs do cache dizem o que
 * mudou, mesma base do PR 58) e usa
 * `GeoJSONSource.updateData(diff)` do MapLibre 4.7.1 — só
 * `add`/`update`/`remove` das peças mudadas, endereçadas pelo
 * id estável por peça (`<estrutura>#<índice>`, em
 * `objectFeatures`). `setData` completo continua sendo o
 * caminho quando: fonte recém-criada (ou outra fonte), troca
 * de interior (a lista visível muda inteira), diff grande
 * (massa/importação/undo de lote), feição sem id ou id
 * duplicado, ordem das peças retidas mudou, ou `updateData`
 * não existe/falha — nunca fica tela vazia. O debounce de
 * 16 ms continua coalescendo edições rápidas e o diff sempre
 * parte do último conjunto confirmado (`lastSent`), então
 * diff velho nunca é aplicado sobre estado novo. A fonte das
 * copas (`sway`) continua em `setData`: o vento já a reenvia
 * inteira a cada tick (120 ms) com as coordenadas mexidas, e
 * diff ali brigaria com o reset dos anéis. Sem mudança
 * visual, de celular, Firebase ou save.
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

/**
 * PR 66: teto de peças mudadas para o diff valer a pena.
 * Acima dele (ou de 1/4 da fonte, o que for maior) o
 * `setData` completo é mais barato que montar/aplicar um
 * diff gigante — massa, importação e undo de lote caem aí.
 * Uma estrutura sozinha tem no máximo ~51 peças (portal
 * interdimensional; tombada pode fatiar mais), então edição
 * simples sempre fica no diff.
 */
export const DIFF_MAX_FEATURES = 256;

/**
 * PR 66: diff no formato do `GeoJSONSource.updateData` do
 * MapLibre (`{ add, remove, update }`, com `update` sendo
 * `{ id, newGeometry, addOrUpdateProperties, removeProperties }`)
 * entre o último conjunto confirmado e o novo. A comparação
 * é por referência (cache por assinatura do PR 58): peça com
 * a mesma ref não mudou; ref nova com mesmo id vira `update`
 * só do que difere (geometria por ref, propriedades por
 * valor). Devolve `null` quando o diff não é seguro — feição
 * sem id, id duplicado num dos lados, ou a ordem das peças
 * retidas mudou (o `updateData` não reordena) — e quem chama
 * cai para o `setData` completo. Diff vazio devolve `{}`.
 */
export function diffFeatures(prevFeats, nextFeats) {
  // Trecho mudado: prefixo/sufixo com a MESMA ref nos dois
  // lados não mudou (cache por assinatura) — só o meio entra
  // nos mapas. Sem isso, montar dois mapas de 16 mil feições
  // custava ~11 ms por edição no cenário de 3.000 estruturas,
  // comendo boa parte do ganho. A varredura de ids fora do
  // trecho (conjunto simples) mantém a recusa de id
  // ausente/duplicado/colidindo com o trecho mudado.
  let start = 0;
  const minLen = Math.min(prevFeats.length, nextFeats.length);
  while (start < minLen && prevFeats[start] === nextFeats[start]) start++;
  let prevEnd = prevFeats.length - 1;
  let nextEnd = nextFeats.length - 1;
  while (prevEnd >= start && nextEnd >= start && prevFeats[prevEnd] === nextFeats[nextEnd]) {
    prevEnd--;
    nextEnd--;
  }
  const prevMid = prevFeats.slice(start, prevEnd + 1);
  const nextMid = nextFeats.slice(start, nextEnd + 1);
  const prevById = new Map();
  for (const f of prevMid) {
    if (!f || f.id === undefined || f.id === null || prevById.has(f.id)) return null;
    prevById.set(f.id, f);
  }
  const nextById = new Map();
  for (const f of nextMid) {
    if (!f || f.id === undefined || f.id === null || nextById.has(f.id)) return null;
    nextById.set(f.id, f);
  }
  // Fora do trecho: id ausente ou colidindo com o trecho
  // mudado recusa o diff. Duplicado só entre peças intactas
  // (estado já quebrado antes, ids de estrutura repetidos) é
  // recusado pelo próprio MapLibre no `updateData` — quem
  // chama cai para o `setData` completo.
  for (let i = 0; i < prevFeats.length; i++) {
    if (i >= start && i <= prevEnd) continue;
    const f = prevFeats[i];
    if (!f || f.id === undefined || f.id === null) return null;
    if (prevById.has(f.id) || nextById.has(f.id)) return null;
  }
  // Ordem das retidas no trecho: se mudou, só o setData
  // preserva o desenho (fora do trecho a ordem é a mesma).
  const prevKept = prevMid.filter((f) => nextById.has(f.id)).map((f) => f.id);
  const nextKept = nextMid.filter((f) => prevById.has(f.id)).map((f) => f.id);
  for (let i = 0; i < prevKept.length; i++) if (prevKept[i] !== nextKept[i]) return null;

  const add = [];
  const update = [];
  for (const f of nextMid) {
    const prev = prevById.get(f.id);
    if (!prev) {
      add.push(f);
      continue;
    }
    if (prev === f) continue;
    const entry = { id: f.id };
    if (prev.geometry !== f.geometry) entry.newGeometry = f.geometry;
    const prevProps = prev.properties || {};
    const nextProps = f.properties || {};
    const changedProps = [];
    for (const k of Object.keys(nextProps))
      if (!Object.is(prevProps[k], nextProps[k])) changedProps.push({ key: k, value: nextProps[k] });
    if (changedProps.length) entry.addOrUpdateProperties = changedProps;
    const removedProps = Object.keys(prevProps).filter((k) => !(k in nextProps));
    if (removedProps.length) entry.removeProperties = removedProps;
    // Ref nova mas conteúdo igual (clone fantasma do pai do
    // interior, recriado a cada refresh): nada a mandar.
    if (entry.newGeometry || entry.addOrUpdateProperties || entry.removeProperties) update.push(entry);
  }
  const remove = [];
  for (const f of prevMid) if (!nextById.has(f.id)) remove.push(f.id);
  const diff = {};
  if (add.length) diff.add = add;
  if (remove.length) diff.remove = remove;
  if (update.length) diff.update = update;
  return diff;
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
    id: f.id, // PR 66: id estável da peça também no clone da copa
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
  // Últimas feições enviadas por fonte (refs, não cópias) — o
  // último conjunto CONFIRMADO: o diff do PR 66 sempre parte
  // dele, então edição rápida em sequência (coalescida no
  // debounce de 16 ms) nunca aplica diff velho sobre o novo.
  const lastSent = { shapes: null, props: null, ghost: null, sway: null };
  // PR 66: pai do interior no último envio (null = fora).
  let lastInteriorParentId = null;
  function sendSource(name, key, feats, forceFull = false) {
    const src = mapSource(name);
    const prev = lastSent[key];
    // Fonte recriada (outro objeto) recebe de novo, mesmo com as
    // mesmas feições — senão a camada nasceria vazia.
    if (prev && prev.src === src && sameRefs(prev.feats, feats)) return false;
    // PR 66: diff pequeno vai por `updateData` (só as peças
    // mudadas); todo o resto continua no `setData` completo —
    // fonte nova/outra, interior (forceFull), diff grande
    // (massa/importação), sem `updateData` ou diff inseguro
    // (sem id, duplicado, reordenou).
    if (!forceFull && prev && src && prev.src === src && typeof src.updateData === "function") {
      const diff = diffFeatures(prev.feats, feats);
      if (diff) {
        const changed =
          (diff.add ? diff.add.length : 0) +
          (diff.remove ? diff.remove.length : 0) +
          (diff.update ? diff.update.length : 0);
        const ceiling = Math.max(DIFF_MAX_FEATURES, Math.floor(Math.max(prev.feats.length, feats.length) / 4));
        if (changed === 0) {
          // Refs novas, conteúdo igual (clones fantasma): o
          // worker já tem exatamente isto; só atualiza a base.
          lastSent[key] = { src, feats };
          return false;
        }
        if (changed <= ceiling) {
          lastSent[key] = { src, feats };
          try {
            const result = src.updateData(diff);
            if (result && typeof result.catch === "function")
              result.catch(() => {
                // Falha assíncrona: se este ainda é o conjunto
                // vigente, reenvia inteiro; se já houve edição
                // mais nova, invalida a base e o próximo
                // refresh manda o `setData` completo.
                if (lastSent[key] && lastSent[key].feats === feats) {
                  try { src.setData(fcOf(feats)); } catch { lastSent[key] = null; }
                } else lastSent[key] = null;
              });
          } catch {
            // `updateData` recusou (ex.: fonte sem ids únicos):
            // cai para o completo — nunca fica tela vazia.
            src.setData(fcOf(feats));
          }
          return true;
        }
      }
    }
    lastSent[key] = { src, feats };
    if (src) src.setData(fcOf(feats));
    return true;
  }
  // PR 27: clona uma feição com o `tier` sobrescrito — a geometria
  // é compartilhada (não é mutada); só `properties` é copiado.
  const cloneGhost = (f, tier) => ({
    type: "Feature",
    id: f.id, // PR 66: id estável da peça também no clone fantasma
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
    // PR 66: entrar/sair de interior troca a lista visível
    // inteira (cidade ↔ pai+filhos) — `setData` completo,
    // como sempre foi. Só marca a troca no envio de verdade
    // (preview retorna antes e não consome a marca).
    const interiorChanged = interiorParentId !== lastInteriorParentId;
    lastInteriorParentId = interiorParentId;
    // PR 58: fonte com as mesmas feições (refs) não é reenviada
    // — editar um sobrado não reindexa props/fantasmas/copas no
    // MapLibre. Quem mudou, muda de ref (cache por assinatura).
    // PR 66: quem mudou pouco vai por diff (`updateData`).
    sendSource("drawings-source", "shapes", shapes, interiorChanged);
    sendSource("props-source", "props", props, interiorChanged);
    sendSource("ghost-source", "ghost", ghost, interiorChanged);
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
