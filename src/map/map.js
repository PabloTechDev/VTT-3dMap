/**
 * Xandre — src/map/map.js
 * PR 7 (main.js: init do mapa + câmera/sync + bootstrap)
 *
 * Mapa 3D, extraído VERBATIM da seção 10 de `mapa3d.js`
 * (linhas 4510–5028): `updateScaleVars`, `initMap`,
 * `stylizeGround`, `addGroundPatches`, `enhanceBuildings`.
 *
 * Ordem das camadas (INVARIANTE — ver docs/PR7.md): o MapLibre
 * não aceita `fill-extrusion-opacity` por feição, por isso há
 * uma camada por nível de transparência (`ghost-20/40/60/80`) e
 * a ordem de `addLayer` é a ordem de desenho. `pole-glow`,
 * `beam-glow` e `interior-floor` são inseridas ANTES de
 * `drawings-3d` (argumento `beforeId`), então na renderização
 * elas ficam ABAIXO das estruturas, embora sejam adicionadas
 * depois de `drawings-3d` na lista de chamadas. `MAP_LAYER_ORDER`
 * registra a ordem das CHAMADAS; o comentário em `initMap`
 * registra a ordem efetiva.
 *
 * `GROUND_BG_DAY` NÃO é definida aqui: ela já vive em
 * `src/map/wind.js` (PR 5, seção 9, onde `applyMapLight` a
 * usa) — este módulo não precisa dela e não a duplica.
 *
 * O que era global virou argumento/closure de
 * `createMapApp({ state, geo, region, runtime, env, hooks, deps })`:
 * - `map` vive em `runtime.map` (PR 1) e é criado por
 *   `hooks.mapLib.Map` (injetado via `ctx.mapLib` no `main.js`).
 *   Sem `mapLib`, `initMap()` não faz nada em vez de lançar
 *   `ReferenceError` — mesma divergência intencional do PR 1.
 * - `deps` é a caixa mutável compartilhada do `main.js` (PR 4):
 *   `wind`, `fog`, `tokens`, `pins`, `drawings`, `gizmo`,
 *   `poles`, `vehicles`, `minimap`, `camera`, `sync`. O handler
 *   de `load` lê `deps` A CADA CHAMADA, então o `main.js` pode
 *   preencher a caixa depois de criar o mapa — a ordem de
 *   criação não importa, só a ordem de `initMap()`.
 * - `addVisionFogLayers()` (seção 12d) e `drawVisionFogSoon()`
 *   (seção 12d) ainda não migraram: são `hooks.addVisionFogLayers`
 *   / `hooks.drawVisionFogSoon` (no-op por padrão; PR da névoa
 *   de visão os ligará). Sem eles, o mapa nasce sem a segunda
 *   névoa, exatamente como nasceria se as funções não existissem.
 * - `PLAYERS_MODE` vem de `env.playersMode` (PR 1, `resolveEnv`).
 *
 * PR 21: `initMap` cria a camada `interior-floor` (piso escuro
 * do interior, vazia e invisível até entrar) e `createMapApp`
 * ganha `applyInteriorView(active)` — dentro do interior, as
 * camadas da cidade somem e só pai + filhos são renderizados
 * (ver `src/entities/interiors.js`, `interiorHiddenLayers`).
 */

"use strict";

import { $ } from "../core/utils.js";
import { DLON, DLAT, METERS_PER_DEG_LAT, METERS_PER_DEG_LON } from "../config/constants.js";
import { generateTrees } from "./trees.js";
import { gridLinesGeoJSON, fogGeoJSON, worldMaskGeoJSON, boardFrameGeoJSON, EMPTY_FC } from "./geojson.js";
import { GHOST_TIERS } from "../entities/specs.js";
import { explorationFogOpacity } from "./vision-fog.js";
import { interiorFloorFeature, interiorHiddenLayers } from "../entities/interiors.js";
import { mulberry32 } from "../core/rng.js";
import { fcOf } from "../entities/objects.js";
import { resolveMapColors, mixHex, groundBackgroundColor } from "./palette.js";
import { ensureGlowImages, glowIconSizeExpression, glowOpacityExpression, GLOW_IMAGE_POLE, GLOW_IMAGE_BEAM } from "./light-glow.js";

/** Ordem das CHAMADAS de `addLayer` em `initMap()` (seção 10). */
export const MAP_LAYER_ORDER = [
  "grid-lines",
  "stand-range-fill",
  "stand-range-outline",
  "hover-cell-fill",
  "hover-cell-outline",
  "measure-line",
  "drawings-3d",
  "pole-glow",
  "beam-glow",
  "props-3d",
  "sway-3d",
  "ghost-20",
  "ghost-40",
  "ghost-60",
  "ghost-80",
  "fire-3d",
  "lamps-3d",
  "cars-3d",
  "smoke-3d",
  "portal-3d",
  "trees-trunks",
  "trees-canopy-lower",
  "trees-canopy-upper",
  "fog-layer",
  "world-mask-fill",
  "board-frame-glow",
  "board-frame-line",
  "interior-floor",
  "selected-outline-casing",
  "selected-outline",
  "obj-hover-line",
];

/** Camadas da cidade que somem dentro de um interior (PR 21) — reexportado de `interiors.js` para os testes. */
export { interiorHiddenLayers };

/** Ordem EFETIVA de desenho: igual à de chamadas, exceto que
 *  `pole-glow`, `beam-glow` e `interior-floor` ficam ABAIXO de
 *  `drawings-3d` (foram inseridas com `beforeId: "drawings-3d"`).
 *  O piso abaixo do 3D é o PR 27 (item 5, causa 2): um `fill`
 *  translúcido (0,95) listado DEPOIS do 3D é desenhado no passe
 *  translúcido DEPOIS das texturas 3D e as cobre — a "capa
 *  invisível" sobre pai + filhos dentro do interior. */
export const MAP_RENDER_ORDER = [
  "grid-lines",
  "stand-range-fill",
  "stand-range-outline",
  "hover-cell-fill",
  "hover-cell-outline",
  "measure-line",
  "pole-glow",
  "beam-glow",
  "interior-floor",
  "drawings-3d",
  "props-3d",
  "sway-3d",
  "ghost-20",
  "ghost-40",
  "ghost-60",
  "ghost-80",
  "fire-3d",
  "lamps-3d",
  "cars-3d",
  "smoke-3d",
  "portal-3d",
  "trees-trunks",
  "trees-canopy-lower",
  "trees-canopy-upper",
  "fog-layer",
  "world-mask-fill",
  "board-frame-glow",
  "board-frame-line",
  "selected-outline-casing",
  "selected-outline",
  "obj-hover-line",
];

export function createMapApp({ state, geo, region, runtime = {}, env = {}, hooks = {}, deps = {}, mapLib = null } = {}) {
  if (!state || !geo) {
    throw new Error("createMapApp({ state, geo }): state e geo são obrigatórios.");
  }
  if (!region) {
    throw new Error("createMapApp({ state, geo, region }): region é obrigatória.");
  }
  const bounds = geo.bounds;
  const getEl = hooks.getEl || $;
  const mapLibResolved = () => mapLib || hooks.mapLib || null;
  const map = () => runtime.map || null;
  const mapLoaded = () => !!runtime.mapLoaded;
  const playersMode = !!env.playersMode;

  function updateScaleVars() {
    const m = map();
    if (!m) return;
    // Metros por pixel (tiles de 512 px) na latitude do centro.
    const mpp =
      (78271.517 * Math.cos((m.getCenter().lat * Math.PI) / 180)) /
      Math.pow(2, m.getZoom());
    const ppm = 1 / mpp;
    const el = getEl("map");
    if (!el) return;
    el.style.setProperty("--ppm", ppm.toFixed(4));
    el.classList.toggle("zoomed-out", ppm < 6); // abaixo disso um token de 5 m tem < 30 px
  }

  function initMap() {
    const lib = mapLibResolved();
    if (!lib || typeof lib.Map !== "function") return null;
    const padded = [
      [bounds.west - 0.005, bounds.south - 0.005],
      [bounds.east + 0.005, bounds.north + 0.005],
    ];

    const m = new lib.Map({
      container: "map",
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: region.initialView.center,
      zoom: region.initialView.zoom,
      pitch: region.initialView.pitch,
      bearing: region.initialView.bearing,
      minZoom: 13.4,
      maxZoom: 22,
      maxPitch: 70, // teto normal (PR 61 removeu o céu e o pitch 85 do PR 59)
      maxBounds: padded,
      antialias: true,
      // no mestre limita a resolução a 1,5x (telas retina com 2x-3x pesam muito); na aba dos jogadores mantém a nítida
      ...(playersMode ? {} : { pixelRatio: Math.min((typeof window !== "undefined" ? window.devicePixelRatio : 0) || 1, 1.5) }),
      boxZoom: false, // Shift + arrastar passa a selecionar vários tokens
      // PR 40: a câmera dos jogadores continua do mestre, mas o
      // mapa precisa receber clique/toque para o personagem
      // andar/entrar no veículo — `interactive:false` mataria
      // até o clique. Interativo com todos os gestos de câmera
      // desligados logo abaixo dá o mesmo resultado visual.
      interactive: true,
      preserveDrawingBuffer: playersMode, // permite o "print" do celular
    });
    runtime.map = m;
    if (playersMode) {
      for (const h of ["dragPan", "scrollZoom", "boxZoom", "dragRotate", "keyboard", "doubleClickZoom", "touchZoomRotate", "touchPitch"]) {
        if (m[h] && typeof m[h].disable === "function") m[h].disable();
      }
    }

    if (!playersMode)
      m.addControl(
        new lib.NavigationControl({ visualizePitch: true }),
        "top-right",
      );
    if (!playersMode)
      m.addControl(
        new lib.ScaleControl({ unit: "metric", maxWidth: 120 }),
        "bottom-right",
      );

    m.on("zoom", updateScaleVars);
    m.on("move", () => {
      if (deps.gizmo) {
        if (typeof deps.gizmo.positionGizmo === "function") deps.gizmo.positionGizmo();
        if (typeof deps.gizmo.positionWheel === "function") deps.gizmo.positionWheel();
      }
    });
    m.on("move", () => {
      updateScaleVars();
      if (deps.minimap && typeof deps.minimap.drawMinimap === "function") deps.minimap.drawMinimap();
      // PR 49: profundidade dos tokens acompanha a câmera
      // (`move` cobre arrastar, girar, inclinar e zoom).
      if (deps.tokens && typeof deps.tokens.updateTokenDepthOrder === "function")
        deps.tokens.updateTokenDepthOrder();
    });
    m.on("move", () => {
      if (state.camControl && !playersMode && deps.camera && typeof deps.camera.onControlledMove === "function")
        deps.camera.onControlledMove();
    });
    m.on("pitch", () => {
      const p = Math.round(m.getPitch());
      const rng = getEl("rng-pitch");
      const out = getEl("out-pitch");
      if (rng) rng.value = p;
      if (out) out.textContent = `${p}°`;
    });

    m.on("load", () => {
      runtime.mapLoaded = true;
      enhanceBuildings();
      stylizeGround();

      // Grid de 15 m: some de longe para não virar uma massa de linhas
      m.addSource("grid-source", {
        type: "geojson",
        data: gridLinesGeoJSON(geo),
      });
      m.addLayer({
        id: "grid-lines",
        type: "line",
        source: "grid-source",
        layout: { visibility: state.showGrid ? "visible" : "none" },
        paint: {
          "line-color": "#000000",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            15,
            0.4,
            18,
            0.9,
            21,
            1.6,
          ],
          "line-opacity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            14.5,
            0,
            16,
            0.22,
            18,
            0.4,
          ],
        },
      });

      m.addSource("stand-range-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer({
        id: "stand-range-fill",
        type: "fill",
        source: "stand-range-source",
        // Cor inicial neutra: o alcance usa a cor do token
        // (updateStandRange sobrescreve a cada seleção).
        paint: { "fill-color": "#ffffff", "fill-opacity": 0.2 },
      });
      m.addLayer({
        id: "stand-range-outline",
        type: "line",
        source: "stand-range-source",
        paint: {
          "line-color": "#ffffff",
          "line-width": 2.5,
          "line-opacity": 0.9,
        },
      });

      m.addSource("hover-cell-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer({
        id: "hover-cell-fill",
        type: "fill",
        source: "hover-cell-source",
        paint: { "fill-color": "#000000", "fill-opacity": 0.28 },
      });
      m.addLayer({
        id: "hover-cell-outline",
        type: "line",
        source: "hover-cell-source",
        paint: {
          "line-color": "#000000",
          "line-width": 2,
          "line-opacity": 0.9,
        },
      });

      m.addSource("measure-line-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer({
        id: "measure-line",
        type: "line",
        source: "measure-line-source",
        paint: {
          "line-color": "#000000",
          "line-width": 3,
          "line-dasharray": [2, 2],
          "line-opacity": 0.95,
        },
      });

      m.addSource("drawings-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer({
        id: "drawings-3d",
        type: "fill-extrusion",
        source: "drawings-source",
        paint: {
          "fill-extrusion-color": ["coalesce", ["get", "color"], "#8a8f98"],
          "fill-extrusion-base": ["coalesce", ["get", "base"], 0],
          "fill-extrusion-height": ["coalesce", ["get", "height"], 0],
          "fill-extrusion-opacity": 1, // cor sólida (sem transparência); sem linha de contorno
        },
      });

      // Luz dos postes/fogueiras (PR 48): gradiente radial suave
      // deitado no chão (symbol com pitch-alignment "map"), uma
      // feição por fonte — sem os 3 discos concêntricos de antes,
      // cujas bordas duras viravam faixas que se cruzavam entre
      // postes vizinhos. Textura compartilhada registrada uma vez.
      // Continua ABAIXO de drawings-3d e da fog-layer: o brilho
      // não vaza por cima da névoa/FOV do jogador.
      // PR 51: toda expressão data-driven das camadas do app
      // usa coalesce com default seguro — uma feição de save
      // antigo sem a propriedade vira invisível/neutra em vez
      // de derrubar a camada inteira na avaliação ("Expected
      // value to be of type number, but found null instead").
      ensureGlowImages(m);
      m.addSource("glow-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer(
        {
          id: "pole-glow",
          type: "symbol",
          source: "glow-source",
          layout: {
            "icon-image": ["coalesce", ["get", "icon"], GLOW_IMAGE_POLE],
            "icon-size": glowIconSizeExpression(region.initialView.center[1]),
            "icon-pitch-alignment": "map",
            "icon-rotation-alignment": "map",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
          paint: { "icon-opacity": glowOpacityExpression(state.lightPreset) },
        },
        "drawings-3d",
      );
      // PR 64 — feixe dos faróis em gradiente (só visual, no
      // chão): mesma técnica aprovada dos postes (PR 48-52) —
      // camada symbol deitada no chão com textura de cone
      // suave que termina em zero, no lugar dos 2 cones de
      // `fill` com bordas/faixas. Uma feição por veículo,
      // `icon-rotate` aponta o cone para a frente, tamanho
      // ancorado no mundo pela mesma expressão (interpolate
      // externo com zoom, PR 49; coalesce em tudo, PR 51).
      // Continua abaixo de drawings-3d e da fog-layer: não
      // vaza pela névoa/FOV. Como symbol do app, está isenta
      // do toggle de nomes (MAP_LAYER_ORDER, PR 51) e a
      // visibilidade é reafirmada em `updateGlowOpacity`.
      m.addSource("beams-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer(
        {
          id: "beam-glow",
          type: "symbol",
          source: "beams-source",
          layout: {
            "icon-image": ["coalesce", ["get", "icon"], GLOW_IMAGE_BEAM],
            "icon-size": glowIconSizeExpression(region.initialView.center[1]),
            "icon-rotate": ["coalesce", ["get", "rot"], 0],
            "icon-pitch-alignment": "map",
            "icon-rotation-alignment": "map",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
          paint: { "icon-opacity": glowOpacityExpression(state.lightPreset) },
        },
        "drawings-3d",
      );
      m.addSource("props-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer({
        id: "props-3d",
        type: "fill-extrusion",
        source: "props-source",
        paint: {
          "fill-extrusion-color": ["coalesce", ["get", "color"], "#8a8f98"],
          "fill-extrusion-base": ["coalesce", ["get", "base"], 0],
          "fill-extrusion-height": ["coalesce", ["get", "height"], 0],
          "fill-extrusion-opacity": 1, // opaco: o MapLibre desenha 2x quando a opacidade é < 1
        },
      });
      // copas, folhas de palmeira e mato (balançam com a ventania: fonte própria para não reenviar tudo)
      m.addSource("sway-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer({
        id: "sway-3d",
        type: "fill-extrusion",
        source: "sway-source",
        paint: {
          "fill-extrusion-color": ["coalesce", ["get", "color"], "#8a8f98"],
          "fill-extrusion-base": ["coalesce", ["get", "base"], 0],
          "fill-extrusion-height": ["coalesce", ["get", "height"], 0],
          "fill-extrusion-opacity": 1,
        },
      });
      // estruturas com transparência ajustada pelo mestre (opacidade não é por feição: 1 camada por nível)
      m.addSource("ghost-source", { type: "geojson", data: EMPTY_FC });
      GHOST_TIERS.forEach((a) =>
        m.addLayer({
          id: `ghost-${a}`,
          type: "fill-extrusion",
          source: "ghost-source",
          filter: ["==", ["get", "tier"], a],
          paint: {
            "fill-extrusion-color": ["coalesce", ["get", "color"], "#8a8f98"],
            "fill-extrusion-base": ["coalesce", ["get", "base"], 0],
            "fill-extrusion-height": ["coalesce", ["get", "height"], 0],
            "fill-extrusion-opacity": 1 - a / 100,
          },
        }),
      );
      // chamas da fogueira
      m.addSource("fire-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer({
        id: "fire-3d",
        type: "fill-extrusion",
        source: "fire-source",
        paint: {
          "fill-extrusion-color": ["coalesce", ["get", "color"], "#8a8f98"],
          "fill-extrusion-base": ["coalesce", ["get", "base"], 0],
          "fill-extrusion-height": ["coalesce", ["get", "height"], 0],
          "fill-extrusion-opacity": 1,
          "fill-extrusion-vertical-gradient": false,
        },
      });
      m.addSource("lamps-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer({
        id: "lamps-3d",
        type: "fill-extrusion",
        source: "lamps-source",
        paint: {
          "fill-extrusion-color": ["coalesce", ["get", "color"], "#8a8f98"],
          "fill-extrusion-base": ["coalesce", ["get", "base"], 0],
          "fill-extrusion-height": ["coalesce", ["get", "height"], 0],
          "fill-extrusion-opacity": 1,
          "fill-extrusion-vertical-gradient": false,
        },
      });

      // Carros e fumaça
      m.addSource("cars-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer({
        id: "cars-3d",
        type: "fill-extrusion",
        source: "cars-source",
        paint: {
          "fill-extrusion-color": ["coalesce", ["get", "color"], "#8a8f98"],
          "fill-extrusion-base": ["coalesce", ["get", "base"], 0],
          "fill-extrusion-height": ["coalesce", ["get", "height"], 0],
          "fill-extrusion-opacity": 1,
        },
      });
      m.addSource("smoke-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer({
        id: "smoke-3d",
        type: "fill-extrusion",
        source: "smoke-source",
        paint: {
          "fill-extrusion-color": ["coalesce", ["get", "color"], "#8a8f98"],
          "fill-extrusion-base": ["coalesce", ["get", "base"], 0],
          "fill-extrusion-height": ["coalesce", ["get", "height"], 0],
          "fill-extrusion-opacity": 0.5,
          "fill-extrusion-vertical-gradient": false,
        },
      });

      // VFX do portal interdimensional (PR 31): raios, partículas
      // e energia interna — uma única fonte, atualizada pelo
      // `tickPortal` a 100 ms (mesmo padrão da fumaça).
      m.addSource("portal-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer({
        id: "portal-3d",
        type: "fill-extrusion",
        source: "portal-source",
        paint: {
          "fill-extrusion-color": ["coalesce", ["get", "color"], "#8a8f98"],
          "fill-extrusion-base": ["coalesce", ["get", "base"], 0],
          "fill-extrusion-height": ["coalesce", ["get", "height"], 0],
          "fill-extrusion-opacity": 0.85,
          "fill-extrusion-vertical-gradient": false,
        },
      });

      // Árvores
      const trees = generateTrees();
      runtime.treesData = trees;
      runtime.treesWindOrigin =
        typeof structuredClone === "function"
          ? structuredClone(trees)
          : JSON.parse(JSON.stringify(trees));
      if (deps.wind && typeof deps.wind.buildWindModel === "function") deps.wind.buildWindModel(trees);
      const vis = state.showTrees ? "visible" : "none";
      m.addSource("trees-trunks-src", {
        type: "geojson",
        data: trees.trunks,
      });
      m.addSource("trees-lower-src", { type: "geojson", data: trees.lower });
      m.addSource("trees-upper-src", { type: "geojson", data: trees.upper });
      const treeLayer = (id, src, opacity) =>
        m.addLayer({
          id,
          type: "fill-extrusion",
          source: src,
          layout: { visibility: vis },
          paint: {
            "fill-extrusion-color": ["coalesce", ["get", "color"], "#8a8f98"],
            "fill-extrusion-base": ["coalesce", ["get", "base"], 0],
            "fill-extrusion-height": ["coalesce", ["get", "height"], 0],
            "fill-extrusion-opacity": opacity,
          },
        });
      treeLayer("trees-trunks", "trees-trunks-src", 1);
      treeLayer("trees-canopy-lower", "trees-lower-src", 1);
      treeLayer("trees-canopy-upper", "trees-upper-src", 1);

      // Névoa: mais alta (60 m), mais escura e sem gradiente vertical.
      // PR 19: a opacidade inicial segue `explorationFogOpacity()` —
      // na visão do jogador com a névoa de visão ligada, a exploração
      // nasce apagada (o FOV dinâmico manda); com ela desligada, 0.99.
      // PR 22: o DADO inicial também segue a vista — `deps.fog`
      // (quando existe) devolve o GeoJSON da vista atual (na visão
      // do jogador, o FOV atual; no mestre, `explored`). Sem ele,
      // cai no `fogGeoJSON` original (vista do mestre / testes).
      const fogData =
        deps.fog && typeof deps.fog.fogGeoJSON === "function"
          ? deps.fog.fogGeoJSON()
          : fogGeoJSON({ state, geo, poleLit: runtime.poleLit });
      m.addSource("fog-source", { type: "geojson", data: fogData });
      m.addLayer({
        id: "fog-layer",
        type: "fill-extrusion",
        source: "fog-source",
        paint: {
          "fill-extrusion-color": "#0a0514",
          "fill-extrusion-base": 0,
          "fill-extrusion-height": 60,
          "fill-extrusion-opacity": explorationFogOpacity(state),
          "fill-extrusion-vertical-gradient": false,
        },
      });

      if (typeof hooks.addVisionFogLayers === "function") hooks.addVisionFogLayers();

      m.addSource("world-mask-source", {
        type: "geojson",
        data: worldMaskGeoJSON(region),
      });
      m.addLayer({
        id: "world-mask-fill",
        type: "fill",
        source: "world-mask-source",
        paint: { "fill-color": "#07040f", "fill-opacity": 0.96 },
      });

      m.addSource("board-frame-source", {
        type: "geojson",
        data: boardFrameGeoJSON(region),
      });
      m.addLayer({
        id: "board-frame-glow",
        type: "line",
        source: "board-frame-source",
        paint: {
          "line-color": "#ffffff",
          "line-width": 8,
          "line-blur": 6,
          "line-opacity": 0.7,
        },
      });
      m.addLayer({
        id: "board-frame-line",
        type: "line",
        source: "board-frame-source",
        paint: {
          "line-color": "#ffffff",
          "line-width": 2,
          "line-opacity": 0.95,
        },
      });

      // PR 21 — piso do interior: a pegada do pai, escura, sobre
      // o chão da cidade. Nasce vazio e invisível; `applyInteriorView`
      // o preenche/mostra ao entrar e o esvazia/esconde ao sair.
      // PR 27 (item 5, causa 2): inserido ABAIXO de `drawings-3d`
      // (`beforeId`) — como `fill` translúcido (0,95), se ficasse
      // listado depois do 3D o passe translúcido o desenharia POR
      // CIMA das texturas 3D e cobriria pai + filhos com 95% de
      // fill escuro. Abaixo do 3D, o piso aparece só onde não há
      // estrutura por cima: o chão escuro fica, os móveis aparecem.
      m.addSource("interior-floor-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer({
        id: "interior-floor",
        type: "fill",
        source: "interior-floor-source",
        layout: { visibility: "none" },
        paint: { "fill-color": ["coalesce", ["get", "color"], "#8a8f98"], "fill-opacity": 0.95 },
      }, "drawings-3d");

      // Contorno da estrutura selecionada e destaque ao passar o
      // mouse. PR 34: preto/branco com contraste garantido sobre
      // qualquer terreno — seleção é linha branca sobre caixa
      // preta; hover é linha preta (apagar continua vermelho,
      // via setPaintProperty no gizmo).
      m.addSource("selected-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer({
        id: "selected-outline-casing",
        type: "line",
        source: "selected-source",
        paint: { "line-color": "#000000", "line-width": 5.5, "line-opacity": 0.9 },
      });
      m.addLayer({
        id: "selected-outline",
        type: "line",
        source: "selected-source",
        paint: { "line-color": "#ffffff", "line-width": 3, "line-opacity": 0.95 },
      });
      m.addSource("obj-hover-source", { type: "geojson", data: EMPTY_FC });
      m.addLayer({
        id: "obj-hover-line",
        type: "line",
        source: "obj-hover-source",
        paint: { "line-color": "#000000", "line-width": 3, "line-opacity": 0.95 },
      });

      if (deps.pins && typeof deps.pins.buildPinMarkers === "function") deps.pins.buildPinMarkers();
      if (deps.tokens && typeof deps.tokens.syncTokenMarkers === "function") deps.tokens.syncTokenMarkers();
      if (deps.fog && typeof deps.fog.updateExploredBadge === "function") deps.fog.updateExploredBadge();
      updateScaleVars();
      if (deps.wind && typeof deps.wind.applyMapLight === "function") deps.wind.applyMapLight();
      if (deps.minimap && typeof deps.minimap.drawMinimap === "function") deps.minimap.drawMinimap();
      if (deps.drawings && typeof deps.drawings.refreshDrawings === "function") deps.drawings.refreshDrawings();
      if (deps.gizmo && typeof deps.gizmo.refreshSelectionOutline === "function") deps.gizmo.refreshSelectionOutline();
      if (deps.poles && typeof deps.poles.updatePoleLighting === "function") deps.poles.updatePoleLighting();
      if (deps.vehicles && typeof deps.vehicles.syncCarBadges === "function") deps.vehicles.syncCarBadges();
      if (deps.camera && typeof deps.camera.updatePcamMarker === "function") deps.camera.updatePcamMarker();
      if (typeof hooks.drawVisionFogSoon === "function") hooks.drawVisionFogSoon();
      if (playersMode && deps.sync && !deps.sync.playersGotFirst && state.camMode === "free") {
        const jump = deps.camera && typeof deps.camera.camToJump === "function"
          ? deps.camera.camToJump(state.playerCam)
          : { center: state.playerCam.center, zoom: state.playerCam.zoom, pitch: state.playerCam.pitch, bearing: state.playerCam.bearing };
        m.jumpTo(jump);
      }
    });

    if (playersMode) {
      // PR 40: a câmera continua do mestre (mapa não-interativo),
      // mas o clique vale para o personagem do jogador — clicar
      // num veículo entra nele, clicar fora anda/sai. O gesto é
      // validado no player-move (só o token vinculado dele).
      m.on("click", (e) => {
        if (deps.movement && typeof deps.movement.handlePlayerMapClick === "function") {
          deps.movement.handlePlayerMapClick(e);
        }
      });
      return m;
    }
    m.on("mousemove", (e) => {
      if (deps.hover && typeof deps.hover.handleMouseMove === "function") deps.hover.handleMouseMove(e);
    });
    m.on("mouseout", () => {
      if (deps.hover && typeof deps.hover.clearHoverHelpers === "function") deps.hover.clearHoverHelpers();
    });
    m.on("click", (e) => {
      if (deps.hover && typeof deps.hover.handleMapClick === "function") deps.hover.handleMapClick(e);
    });
    m.on("mousedown", (e) => {
      if (deps.hover && typeof deps.hover.beginMeasure === "function") deps.hover.beginMeasure(e);
    });
    m.on("mouseup", (e) => {
      if (deps.hover && typeof deps.hover.finishMeasure === "function") deps.hover.finishMeasure(e);
    });
    m.on("contextmenu", (e) => {
      e.preventDefault();
      if (deps.tokens && typeof deps.tokens.deselectToken === "function") deps.tokens.deselectToken();
    });
    return m;
  }

  // ---------- visual do chão: cores da paleta vigente (PR 46) ----------
  // [regex do id da camada, chave da paleta]; a primeira que casar
  // vale. Derivações (cemitério mais claro que a grama etc.) saem
  // de `mixHex` sobre a chave — editar a cor base move o conjunto.
  const GROUND_KEYS = [
    [/water|ocean|lake|river|reservoir|canal|stream|pond/i, "water"],
    [/wood|forest|tree/i, "forest"],
    [/cemetery|grave/i, "grass"],
    [/pitch|golf|playground|recreation/i, "grass"],
    [/grass|meadow|park|garden|greenspace|village_green|zoo|nature|reserve/i, "grass"],
    [/scrub|heath|wetland|farm|orchard|vineyard|allotment|agri/i, "grass"],
    [/sand|beach/i, "ground"],
    [/rock|bare|quarry|glacier|ice/i, "urban"],
    [/hospital|clinic/i, "urban"],
    [/school|college|university|kindergarten/i, "urban"],
    [/industrial|commercial|retail|railway/i, "building"],
    [/residential|suburb|neighbourhood|neighborhood|landuse|urban/i, "urban"],
  ];
  const groundFillColor = (colors, key, id) => {
    if (/cemetery|grave/i.test(id)) return mixHex(colors.grass, "#ffffff", 0.35);
    if (/pitch|golf|playground|recreation/i.test(id)) return mixHex(colors.grass, "#ffffff", 0.18);
    if (/scrub|heath|wetland|farm|orchard|vineyard|allotment|agri/i.test(id))
      return mixHex(colors.grass, colors.ground, 0.45);
    if (/sand|beach/i.test(id)) return mixHex(colors.ground, "#ffffff", 0.25);
    if (/hospital|clinic/i.test(id)) return mixHex(colors.urban, "#ff8fa3", 0.35);
    if (/school|college|university|kindergarten/i.test(id)) return mixHex(colors.urban, "#ffffff", 0.3);
    return colors[key];
  };
  // Compatibilidade (testes/leitores antigos): o preenchimento do
  // padrão vigente, derivado das chaves — não é mais fonte de cor.
  const GROUND_FILL = GROUND_KEYS.map(([re, key]) => [re, resolveMapColors(state)[key]]);
  const ROAD_RE = /road|bridge|tunnel|highway|motorway|trunk|primary|secondary|tertiary|street|service|path|track|rail|transit|aeroway|runway|taxiway|pedestrian/i;
  function stylizeGround() {
    try {
      const m = map();
      if (!m) return;
      const colors = resolveMapColors(state);
      const layers = m.getStyle().layers || [];
      for (const layer of layers) {
        const id = layer.id;
        if (layer.type === "background") {
          // PR 62: fundo OPACO e na cor do período vigente
          // (fonte única em palette.js) — trocar de paleta no
          // entardecer/noite não pinta o fundo claro do dia por
          // cima, e nada de fundo transparente (céu removido).
          m.setPaintProperty(id, "background-color", groundBackgroundColor(state.lightPreset, colors));
          m.setPaintProperty(id, "background-opacity", 1);
        } else if (layer.type === "fill" && !/building|mask|frame/i.test(id) && id !== "ground-patches") {
          const rule = GROUND_KEYS.find(([re]) => re.test(id));
          if (rule) m.setPaintProperty(id, "fill-color", groundFillColor(colors, rule[1], id));
        } else if (layer.type === "line") {
          if (/water|river|stream|canal/i.test(id) && !ROAD_RE.test(id)) m.setPaintProperty(id, "line-color", colors.water);
          else if (ROAD_RE.test(id)) {
            const casing = /casing|outline|border/i.test(id);
            const big = /motorway|trunk|primary/i.test(id);
            const mid = /secondary|tertiary/i.test(id);
            const rail = /rail|transit/i.test(id);
            m.setPaintProperty(
              id,
              "line-color",
              rail
                ? mixHex(colors.building, "#7b5cff", 0.45)
                : casing
                  ? mixHex(big ? colors.avenue : colors.road, "#8a6a3b", 0.45)
                  : big
                    ? colors.avenue
                    : mid
                      ? mixHex(colors.avenue, colors.road, 0.55)
                      : colors.road,
            );
          }
        }
      }
      addGroundPatches(layers);
    } catch (err) {
      console.warn("Estilização opcional do chão ignorada:", err);
    }
  }
  /**
   * PR 46 — reaplica a paleta vigente sem recriar o mapa: só
   * `setPaintProperty` nas camadas do estilo base + prédios +
   * manchas (a fonte das manchas é reescrita com os novos
   * tons, mesma geometria determinística). Chamado pelo editor
   * de cores, pelos presets e ao receber estado sincronizado.
   */
  function applyMapPalette() {
    if (!mapLoaded()) return;
    stylizeGround();
    enhanceBuildings();
  }
  /** Manchas largas e suaves de cor (determinísticas) sobre o terreno, para quebrar a monotonia. */
  function addGroundPatches(layers) {
    const m = map();
    if (!m) return;
    const rnd = mulberry32(20260101);
    // PR 46: tons derivados da paleta vigente (antes fixos) —
    // trocar de paleta tinge as manchas junto, mesma geometria.
    const colors = resolveMapColors(state);
    const tints = [
      mixHex(colors.grass, "#ffffff", 0.25),
      colors.forest,
      mixHex(colors.ground, "#ffffff", 0.2),
      mixHex(colors.grass, colors.forest, 0.5),
      mixHex(colors.urban, "#ffffff", 0.3),
      colors.grass,
    ];
    const features = [];
    const { west, south, east, north } = bounds;
    for (let i = 0; i < 420; i++) {
      const lng = west + rnd() * (east - west),
        lat = south + rnd() * (north - south);
      const R = 50 + rnd() * 130;
      const n = 9;
      const rot = rnd() * Math.PI;
      const ring = [];
      for (let k = 0; k < n; k++) {
        const a = rot + (k * Math.PI * 2) / n;
        const r = R * (0.65 + rnd() * 0.5);
        ring.push([lng + (Math.cos(a) * r * (0.8 + rnd() * 0.5)) / METERS_PER_DEG_LON, lat + (Math.sin(a) * r) / METERS_PER_DEG_LAT]);
      }
      ring.push(ring[0]);
      features.push({
        type: "Feature",
        properties: { c: tints[Math.floor(rnd() * tints.length)] },
        geometry: { type: "Polygon", coordinates: [ring] },
      });
    }
    // fica logo abaixo da água/estradas: tinge só o terreno
    const before = layers.find((l) => /water|waterway/i.test(l.id) || (l.type === "line" && ROAD_RE.test(l.id)));
    if (!before) return;
    // PR 46: reaplicar a paleta reescreve a fonte existente
    // (mesma geometria, novos tons) em vez de tentar adicionar
    // fonte/camada duplicadas.
    const existing = typeof m.getSource === "function" ? m.getSource("ground-patches-source") : null;
    const hasLayer = typeof m.getLayer === "function" && m.getLayer("ground-patches");
    if (existing && hasLayer && typeof existing.setData === "function") {
      existing.setData(fcOf(features));
      return;
    }
    m.addSource("ground-patches-source", { type: "geojson", data: fcOf(features) });
    m.addLayer(
      { id: "ground-patches", type: "fill", source: "ground-patches-source", minzoom: 13, paint: { "fill-color": ["coalesce", ["get", "c"], "#8a8f98"], "fill-opacity": 0.2, "fill-antialias": false } },
      before.id,
    );
  }

  function enhanceBuildings() {
    try {
      const m = map();
      if (!m) return;
      for (const layer of m.getStyle().layers || []) {
        if (
          layer.type === "fill-extrusion" &&
          layer.id.toLowerCase().includes("building")
        ) {
          m.setLayerZoomRange(layer.id, 13.2, 24);
          m.setPaintProperty(layer.id, "fill-extrusion-opacity", 1);
          // cor por altura a partir da paleta (PR 46): baixo =
          // "prédios", alto = prédios puxando para o roxo
          const colors = resolveMapColors(state);
          m.setPaintProperty(layer.id, "fill-extrusion-color", [
            "interpolate", ["linear"], ["coalesce", ["get", "render_height"], ["get", "height"], 8],
            0, mixHex(colors.building, "#ffffff", 0.35),
            20, colors.building,
            50, mixHex(colors.building, "#7b5cff", 0.4),
            120, mixHex(colors.building, "#7b5cff", 0.7),
          ]);
        }
      }
    } catch (err) {
      console.warn("Ajuste opcional dos prédios ignorado:", err);
    }
  }

  /**
   * PR 21 — isola a renderização dentro de um interior.
   * `active` é a sessão (`runtime.activeInterior`, com
   * `parentId`) ou `null` ao sair. Dentro: esconde as camadas
   * da cidade (`interiorHiddenLayers()` + as camadas do estilo
   * base — ruas/prédios do OpenFreeMap), apaga a névoa de
   * exploração e mostra o piso escuro do interior; fora: devolve
   * tudo (grade e árvores conforme o estado). As FONTES de
   * desenho já só trazem pai + filhos lá dentro (ver
   * `drawings.js` / `hooks.visibleDrawings`); aqui some o resto.
   * Sem mapa carregado, não faz nada e devolve `false`.
   */
  function applyInteriorView(active) {
    const m = map();
    if (!m || !mapLoaded()) return false;
    const parent =
      active && active.parentId
        ? state.drawings.find((d) => d.id === active.parentId) || null
        : null;
    const inside = !!parent;
    const setVis = (id, vis) => {
      if (m.getLayer && m.getLayer(id)) m.setLayoutProperty(id, "visibility", vis);
    };
    for (const id of interiorHiddenLayers()) setVis(id, inside ? "none" : "visible");
    // Camadas do estilo base (ruas, água, prédios do tile):
    // não estão em MAP_LAYER_ORDER; somem dentro também.
    try {
      const styleLayers = (m.getStyle() || {}).layers || [];
      for (const layer of styleLayers) {
        if (layer.id === "interior-floor") continue;
        if (MAP_LAYER_ORDER.includes(layer.id)) continue;
        // PR 51: ao sair, os rótulos do estilo base voltam
        // conforme o toggle salvo — não "visible" seco (senão
        // campanha com nomes desligados ganhava rótulos ao sair
        // de um interior, até o próximo applyMapLight).
        setVis(
          layer.id,
          inside
            ? "none"
            : layer.type === "symbol" && state.showMapLabels === false
              ? "none"
              : "visible",
        );
      }
    } catch (_) {
      // estilo sem camadas: nada a esconder
    }
    // Grade e árvores voltam conforme o estado (não "visible" seco).
    if (!inside) {
      setVis("grid-lines", state.showGrid ? "visible" : "none");
      const treeVis = state.showTrees ? "visible" : "none";
      setVis("trees-trunks", treeVis);
      setVis("trees-canopy-lower", treeVis);
      setVis("trees-canopy-upper", treeVis);
    }
    // Névoa de exploração: apagada dentro (o interior é escuro
    // por si só), de volta à opacidade da vista ao sair.
    if (m.getLayer("fog-layer"))
      m.setPaintProperty(
        "fog-layer",
        "fill-extrusion-opacity",
        inside ? 0 : explorationFogOpacity(state),
      );
    // Piso do interior (pegada do pai, escura).
    const floorSrc = m.getSource ? m.getSource("interior-floor-source") : null;
    if (floorSrc)
      floorSrc.setData(
        inside ? { type: "FeatureCollection", features: [interiorFloorFeature(parent)] } : EMPTY_FC,
      );
    setVis("interior-floor", inside ? "visible" : "none");
    return true;
  }

  return {
    updateScaleVars,
    initMap,
    applyInteriorView,
    stylizeGround,
    applyMapPalette,
    addGroundPatches,
    enhanceBuildings,
    GROUND_FILL,
    ROAD_RE,
    MAP_LAYER_ORDER,
    MAP_RENDER_ORDER,
    // Introspecção para testes (não faz parte da API do mapa).
    _debug: {
      get map() { return runtime.map; },
      get mapLoaded() { return runtime.mapLoaded; },
    },
  };
}

export default createMapApp;
