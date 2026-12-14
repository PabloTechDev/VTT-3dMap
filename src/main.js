/**
 * Xandre — src/main.js
 * PR 7 (main.js: init do mapa + câmera/sync + bootstrap)
 * + PR 8 (Celular do jogador — seção 12c)
 * + PR 9 (Névoa de visão — seção 12d)
 *
 * Ponto de entrada do app refatorado: cria todos os módulos
 * dos PRs 1–6 + PR 7 e liga uns aos outros, exatamente como
 * a seção 13 de `mapa3d.js` (linhas 7476–7531) fazia no
 * monólito — `bootstrapPlayers` e `bootstrap`, com a mesma
 * ordem de init (ver docs/PR7.md).
 *
 * Atualização do PR 8: o celular (seção 12c) agora é real —
 * `createPhone()` é criado aqui e `hooks.initPhone` /
 * `phoneToggle` / `phoneEscape` delegam para `boxes.phone`
 * (o hook `futureHooks.initPhone` só é usado se o celular
 * não existir, o que não acontece no app montado).
 *
 * Atualização do PR 9: a névoa de visão (seção 12d) agora é
 * real — `createVisionFog()` é criado aqui e
 * `hooks.addVisionFogLayers` / `drawVisionFogSoon` /
 * `applyVisionFogStrength` / `syncVisionFogUI` /
 * `bindVisionFogEvents` delegam para `boxes.visionFog` (os
 * hooks `futureHooks.*` só são usados se a névoa não existir,
 * o que não acontece no app montado).
 *
 * Atualização do PR 10: o online (seção 12e) agora é real —
 * `createCloud()` é criado aqui e `hooks.cloud` /
 * `cloudSend` / `bindOnlineEvents` / `cloudPlayerBoot`
 * delegam para `boxes.cloud` (os hooks `futureHooks.*` só
 * são usados se o cloud não existir, o que não acontece no
 * app montado). Com isso, o sync (PR 7) passa a enviar pela
 * nuvem quando há sala e o celular (PR 8) passa a usar o
 * Firebase de verdade, sem nenhuma mudança neles.
 *
 * Atualização do PR 21: o interior (seção "Entrar na
 * Estrutura") agora é real — `createInteriors()` é criado aqui
 * e `hooks.visibleDrawings` / `hooks.suppressVisionFog` /
 * `hooks.isInsideInterior` / `hooks.canEnterInterior` /
 * `hooks.enterInterior` / `hooks.exitInterior` /
 * `hooks.applyInteriorView` delegam para `boxes.interiors` /
 * `boxes.mapApp`. O `drawings` lê `hooks.visibleDrawings` a
 * cada refresh (só pai + filhos lá dentro), a névoa de visão
 * lê `hooks.suppressVisionFog` a cada recálculo (desligada lá
 * dentro) e o `build` recebe o factory para guardar o que é
 * construído dentro como filho do pai. Ver `docs/PR21.md`.
 *
 * Atualização do PR 23: o vazamento de camadas para o interior
 * e a câmera dos jogadores lá dentro — `hooks.interiorParent` /
 * `hooks.isPlayersMode` / `hooks.renderCamUI` delegam para
 * `boxes.interiors` / `env` / `boxes.camera`. O `status` e o
 * `wind` leem `hooks.isInsideInterior` a cada chamada (as
 * camadas da cidade não voltam lá dentro), os `pins` leem
 * `hooks.interiorParent` (só pins dentro da pegada aparecem),
 * a câmera grava `playerCam.interior` e o `sync` alinha a
 * sessão de interior da aba dos jogadores com ele. Ver
 * `docs/PR23.md`.
 *
 * `createApp(ctx)` é testável e NÃO toca no DOM real sem um
 * `ctx` injetado: `document`, `window`, `location`,
 * `localStorage`, `MapLibre`, `BroadcastChannel`,
 * `requestAnimationFrame` e os relógios vêm de `ctx`
 * (ou dos globais do navegador, quando existem). Em Node sem
 * `ctx`, o app monta com fakes nulos e o bootstrap não faz
 * nada que lance — as funções que precisam do DOM saem sem
 * efeito, como nos PRs 1–6.
 *
 * Ordem de criação (decidida pelas dependências capturadas
 * na criação — ver docs/PR7.md):
 * 1. `region` → `geo` → `state` → `runtime` (PR 1);
 * 2. `hooks` com delegações para as caixas mutáveis `boxes`
 *    (padrão do PR 4): `notify` → `toasts.showToast`,
 *    `setStatus` → `chrome.setStatus`, `onBroadcast` →
 *    `sync.broadcastStateSoon`, `persistState`/`persistSoon` →
 *    `store`, `onTokensVisibility`/`onPinsVisibility` →
 *    `tokens`/`pins`, `openConfirm` → `dialogs.openConfirm`,
 *    `refreshFog` → `fog.refreshFog`, `map` (getter) →
 *    `runtime.map`. Como os factories capturam essas funções
 *    NA CRIAÇÃO, elas precisam existir ANTES de qualquer
 *    factory — e delegar para `boxes`, que só é preenchida
 *    depois;
 * 3. `sync` (abre o `BroadcastChannel` aqui, não no
 *    `createRuntime` — ver `sync.js`);
 * 4. `store` (captura `onBroadcast`/`notify`/`saveInfoEl`);
 * 5. `poles` → `fog` → `visionFog` (PR 9) → `drawings` →
 *    `interiors` (PR 21) → `vehicles` → `tokens` → `pins` →
 *    `gizmo` → `build` → `initiative` → `minimap` → `wind` →
 *    `hover` → `chrome` → `toasts` → `dialogs` → `tokenList` →
 *    `events`;
 * 6. `camera` → `mapApp` (PR 7) → `phone` (PR 8) → `cloud` (PR 10).
 *
 * Atualização do PR 11 (INTEGRAÇÃO): o `mapa3d.html` passa a
 * carregar este `main.js` como `<script type="module">`. Duas
 * mudanças mínimas de ponto de entrada, só neste arquivo:
 * (1) o MapLibre agora é resolvido também do global
 * `window.maplibregl` criado pelo `<script>` clássico do
 * MapLibre no `<head>` do HTML — antes, `hooks.mapLib` só
 * vinha de `ctx.mapLib`, e no navegador seria `null`, ou
 * seja, `initMap()` não faria nada; (2) no fim do arquivo,
 * quando há `document`/`window` reais (navegador), o módulo
 * monta o app sozinho com `createApp()` — como o IIFE do
 * `mapa3d.js` original fazia. Em Node/testes não há
 * `document`/`window` globais, então nada muda lá: quem
 * importa `createApp` continua no controle.
 *
 * O que AINDA NÃO está ligado (ver docs/PR7.md): nada — a
 * seção 12e era o último pedaço do `mapa3d.js` e agora é
 * real. Falta só a INTEGRAÇÃO (PR 11): o `mapa3d.html`
 * passar a carregar este `main.js`.
 * O celular (12c) foi ligado no PR 8: `hooks.initPhone` /
 * `phoneToggle` / `phoneEscape` delegam para o `phone` real.
 * A névoa de visão (12d) foi ligada no PR 9:
 * `hooks.addVisionFogLayers` / `drawVisionFogSoon` /
 * `applyVisionFogStrength` / `syncVisionFogUI` /
 * `bindVisionFogEvents` delegam para o `visionFog` real.
 *
 * INTEGRAÇÃO: o `mapa3d.html` atual continua carregando o
 * `mapa3d.js` antigo — este PR NÃO muda o HTML e NÃO integra
 * o novo `main.js` ao mapa ainda. A integração é o próximo
 * passo, o PR 11.
 *
 * (PR 11: feito — ver o bloco de ponto de entrada no fim
 * deste arquivo e `docs/PR11.md`.)
 */

"use strict";

import { getRegion } from "./config/regions.js";
import { createGeo } from "./core/geo.js";
import { createState, createRuntime } from "./core/state.js";
import { createStore, resolveEnv } from "./core/store.js";
import { sanitizeObject } from "./entities/objects.js";
import { isVehicle, MAX_OBJECTS } from "./entities/specs.js";
import { createPoleRuntime, createPoles } from "./entities/poles.js";
import { createFog } from "./map/fog.js";
import { createVisionFog } from "./map/vision-fog.js";
import { createDrawings } from "./entities/drawings.js";
import { createInteriors, canEnter as canEnterInterior } from "./entities/interiors.js";
import { createVehicles } from "./entities/vehicles.js";
import { createPortal } from "./entities/portal.js";
import { createTokens } from "./entities/tokens.js";
import { createPlayerMove } from "./entities/player-move.js";
import { createPins } from "./entities/pins.js";
import { createGizmo, hitFootprint } from "./ui/gizmo.js";
import { createBuild } from "./ui/build.js";
import { createInitiative } from "./ui/initiative.js";
import { createMinimap } from "./ui/minimap.js";
import { createWind } from "./map/wind.js";
import { createWeather } from "./map/weather.js";
import { createSky } from "./map/sky.js";
import { createHover } from "./ui/hover.js";
import { createChrome } from "./ui/status.js";
import { createToasts } from "./ui/toasts.js";
import { createDialogs } from "./ui/dialogs.js";
import { createTokenList } from "./ui/token-list.js";
import { createEvents } from "./ui/events.js";
import { createMapApp } from "./map/map.js";
import { createCamera } from "./camera/camera.js";
import { createSync } from "./camera/sync.js";
import { createPhone } from "./phone/phone.js";
import { createCloud } from "./online/cloud.js";

/**
 * Monta o app. `ctx` (tudo opcional, exceto quando o teste
 * precisa de um comportamento observável):
 * - `region` / `regionId`: região do mapa (`"diadema"` por
 *   padrão); `env` (de `resolveEnv`) ou `search` + `firebaseConfig`
 *   + `firebaseGlobal` para resolvê-lo;
 * - `storage`: armazenamento do save (`localStorage` no
 *   navegador; em Node, o padrão do `createStore`);
 * - `document`, `window`, `location`, `getEl`;
 * - `mapLib` (MapLibre), `createMarker`;
 * - `BroadcastChannel` (canal entre abas);
 * - `setTimeout`, `setInterval`, `requestAnimationFrame`,
 *   `cancelAnimationFrame`, `now`;
 * - `hooks`: hooks futuros — `warn`, `notify` (fallback
 *   quando não há `toasts`). O online (12e) é real desde o
 *   PR 10: os hooks `cloud` / `cloudSend` /
 *   `bindOnlineEvents` / `cloudPlayerBoot` delegam para o
 *   `cloud` criado aqui (os `futureHooks.*` só são usados
 *   se o cloud não existir). A névoa de visão (12d)
 *   é real desde o PR 9: os hooks `addVisionFogLayers` /
 *   `drawVisionFogSoon` / `applyVisionFogStrength` /
 *   `syncVisionFogUI` / `bindVisionFogEvents` delegam para o
 *   `visionFog` criado aqui (os `futureHooks.*` só são usados
 *   se a névoa não existir). O celular (12c) é real desde o
 *   PR 8: os hooks `initPhone`/`phoneToggle`/`phoneEscape`
 *   delegam para o `phone` criado aqui (o
 *   `futureHooks.initPhone` só é usado se o celular não
 *   existir).
 * - `registerDomContentLoaded` (padrão `true`): registra
 *   `bootstrap` no `DOMContentLoaded`, como o original.
 */
export function createApp(ctx = {}) {
  const region = ctx.region || getRegion(ctx.regionId || "diadema");
  const doc =
    ctx.document !== undefined
      ? ctx.document
      : typeof document !== "undefined"
        ? document
        : null;
  const win =
    ctx.window !== undefined
      ? ctx.window
      : typeof window !== "undefined"
        ? window
        : null;
  const loc =
    ctx.location !== undefined
      ? ctx.location
      : win && win.location
        ? win.location
        : typeof location !== "undefined"
          ? location
          : null;
  const getEl =
    ctx.getEl ||
    (doc ? (id) => doc.getElementById(id) : () => null);
  const setTimeoutFn =
    ctx.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const setIntervalFn =
    ctx.setInterval ||
    (win && typeof win.setInterval === "function"
      ? (fn, ms) => win.setInterval(fn, ms)
      : (fn, ms) => setInterval(fn, ms));
  const rafFn =
    ctx.requestAnimationFrame ||
    (win && typeof win.requestAnimationFrame === "function"
      ? (fn) => win.requestAnimationFrame(fn)
      : typeof requestAnimationFrame !== "undefined"
        ? requestAnimationFrame
        : (fn) => setTimeout(() => fn(nowFn()), 16));
  const nowFn =
    ctx.now ||
    (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));

  const env =
    ctx.env ||
    resolveEnv({
      search: ctx.search !== undefined ? ctx.search : loc && loc.search ? loc.search : "",
      firebaseConfig:
        ctx.firebaseConfig !== undefined
          ? ctx.firebaseConfig
          : win && win.JOJO_FIREBASE
            ? win.JOJO_FIREBASE
            : null,
      firebaseGlobal:
        ctx.firebaseGlobal !== undefined
          ? ctx.firebaseGlobal
          : win && win.firebase
            ? win.firebase
            : null,
    });

  // MapLibre (PR 11): no navegador ele chega pelo `<script>`
  // clássico do `<head>` do HTML e vira o global
  // `window.maplibregl`. Antes, `hooks.mapLib` só vinha de
  // `ctx.mapLib` — sem ele, `initMap()` não faria nada no
  // navegador. O `ctx.mapLib` continua tendo prioridade
  // (testes o injetam).
  const mapLibResolved =
    ctx.mapLib ||
    (win && win.maplibregl) ||
    (typeof maplibregl !== "undefined" ? maplibregl : null);

  const geo = createGeo(region);
  const state = createState(region);
  const runtime = createRuntime(region);
  // Sem `ctx.storage`, o store usa o padrão do PR 1 (localStorage
  // no navegador, memória em Node). A aba dos jogadores NUNCA
  // grava o save porque `persistState()` retorna sem gravar
  // quando `env.playersMode` está ativo (PR 1) — não é preciso
  // trocar o storage aqui.
  const storage = ctx.storage !== undefined ? ctx.storage : undefined;
  const poleRuntime = createPoleRuntime();

  // Caixa mutável compartilhada entre câmera e sync (seção 12b).
  const camRuntime = {
    gmCamBackup: null,
    camSendRAF: 0,
    pcamMarker: null,
    chaseOn: false,
    chaseCur: null,
    chaseStart: 0,
    chaseLast: 0,
    lastRemoteSmoke: 0,
    playersGotFirst: false,
  };

  // Caixas mutáveis (padrão do PR 4): os factories capturam as
  // delegações abaixo na criação e leem `boxes` a cada chamada.
  const boxes = {};

  const futureHooks = ctx.hooks || {};
  const hooks = {
    document: doc,
    window: win,
    location: loc,
    getEl,
    setTimeout: setTimeoutFn,
    setInterval: setIntervalFn,
    requestAnimationFrame: rafFn,
    cancelAnimationFrame:
      ctx.cancelAnimationFrame ||
      (win && typeof win.cancelAnimationFrame === "function"
        ? (id) => win.cancelAnimationFrame(id)
        : (id) => clearTimeout(id)),
    now: nowFn,
    mapLib: mapLibResolved,
    // PR 41: clima real do celular (Open-Meteo, sem chave).
    // `ctx.fetch` nos testes; no navegador, o fetch da janela.
    fetch:
      ctx.fetch ||
      (win && typeof win.fetch === "function" ? win.fetch.bind(win) : null) ||
      (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null),
    // PR 41: fallback geométrico de `pickCar`/`pickPortal`.
    // Sem este hook no app real (só os fakes ligavam), clicar/
    // arrastar para um veículo cuja feature não estava
    // renderizada (névoa/zoom) não associava o token ao
    // veículo — o jogador não ganhava chip nem pilotava.
    hitFootprint,
    // PR 41: fichinhas de ocupantes (veículo/portal) pelo
    // mesmo caminho de marcador dos tokens, em vez de depender
    // só do global do CDN — igual nos dois lados da mesa.
    createBadgeMarker: (obj, el) => {
      const marker = ctx.createMarker
        ? ctx.createMarker(el, { anchor: "bottom", offset: [0, -16] })
        : mapLibResolved && mapLibResolved.Marker
          ? new mapLibResolved.Marker({ element: el, anchor: "bottom", offset: [0, -16] })
          : null;
      if (!marker) return null;
      if (typeof marker.setLngLat === "function") marker.setLngLat([obj.cx, obj.cy]);
      if (runtime.map && typeof marker.addTo === "function") marker.addTo(runtime.map);
      return marker;
    },
    // Pins/tokens criam marcadores por `hooks.createMarker(el, opts)`;
    // sem injeção, adapta o `Marker` do MapLibre (forma
    // `new Marker({ element, ...opts })`). Sem nenhum dos dois,
    // os factories usam o fallback do `maplibregl` global e, sem
    // ele, ignoram os marcadores em vez de lançar.
    createMarker:
      ctx.createMarker ||
      (mapLibResolved && mapLibResolved.Marker
        ? (el, opts = {}) => new mapLibResolved.Marker({ element: el, ...opts })
        : null),
    BroadcastChannel:
      ctx.BroadcastChannel !== undefined
        ? ctx.BroadcastChannel
        : typeof BroadcastChannel !== "undefined"
          ? BroadcastChannel
          : null,
    warn: futureHooks.warn || ((...args) => console.warn(...args)),
    // --- delegações para as caixas (lidas a cada chamada) ---
    notify: (message, variant = "") => {
      if (boxes.toasts) boxes.toasts.showToast(message, variant);
      else if (typeof futureHooks.notify === "function") futureHooks.notify(message, variant);
    },
    setStatus: (text) => {
      if (boxes.chrome) boxes.chrome.setStatus(text);
    },
    // PR 18: a lista de tokens da sidebar SÓ era renderizada no
    // bootstrap (`tokenList.renderTokenList()` direto, abaixo).
    // Todos os outros chamadores — `tokens`/`vehicles` (a cada
    // seleção) e `status` (modo de visão/camadas) — passam por
    // `hooks.renderTokenList`, que nunca existiu aqui: a lista
    // ficava congelada no primeiro render e o destaque não
    // acompanhava o token selecionado. O `fakes.mjs` dos testes
    // já ligava esse hook — por isso os 501 testes não viam
    // o bug. Mesmo padrão de delegação dos hooks vizinhos.
    renderTokenList: () => {
      if (boxes.tokenList) return boxes.tokenList.renderTokenList();
      if (typeof futureHooks.renderTokenList === "function") return futureHooks.renderTokenList();
    },
    // PR 26 (tokens não se movem — regressão crítica): `vehicles`
    // lê `hooks.moveTokenToCell` / `hooks.pushHistory` a cada
    // chamada (`groupMoveBy`, `src/entities/vehicles.js:297`), e
    // `hooks.selectToken` no clique do chip de passageiro do carro
    // (`vehicles.js:453`). Nenhum dos três existia aqui: com o
    // `snapToGrid` ligado (o padrão), o clique-para-mover e o WASD
    // eram no-ops silenciosos — o token não andava, sem erro e sem
    // aviso. A fiação faltava desde o PR 3 (que criou o leitor) +
    // PR 7 (que escreveu este `main.js` sem o provedor); só o
    // `tests/fakes.mjs:622-623` ligava estes hooks — por isso os
    // 668 testes não viam o bug. Delegação para `boxes.tokens`,
    // lida na hora da chamada, no mesmo padrão dos hooks vizinhos
    // (o `vehicles` nasce antes do `tokens`, mas só lê o hook
    // quando o jogador move — aí a caixa já existe).
    moveTokenToCell: (t, col, row, opts) => {
      if (boxes.tokens) return boxes.tokens.moveTokenToCell(t, col, row, opts);
      return null;
    },
    pushHistory: (action) => {
      if (boxes.tokens) return boxes.tokens.pushHistory(action);
    },
    selectToken: (id, additive) => {
      if (boxes.tokens) return boxes.tokens.selectToken(id, additive);
    },
    // PR 28 (veículos invisíveis / token duplicado ao embarcar):
    // `drawings.refreshDrawingsNow` exclui veículos da fonte de
    // desenhos e chama `hooks.refreshCars()` (`drawings.js:196`),
    // e `vehicles.boardCar`/`exitCar` chamam
    // `hooks.syncTokenMarkers()` para esconder/reexibir o marcador
    // do passageiro. Nenhum dos dois hooks existia aqui — só o
    // `tests/fakes.mjs` os ligava, mascarando o bug (mesmo padrão
    // dos PRs 18 e 26). Sem `refreshCars`, a fonte `cars-source`
    // ficava vazia na criação e no carregamento inicial (só
    // `driveStep`, que chama a função interna, fazia o veículo
    // aparecer ao dirigir/mover). Sem `syncTokenMarkers`, o
    // marcador do mapa nunca era escondido ao embarcar — o badge
    // do veículo aparecia E o token antigo continuava visível
    // (duplicação até o reload, quando o `map.js` chama
    // `syncTokenMarkers` no load).
    refreshCars: () => {
      if (boxes.vehicles) return boxes.vehicles.refreshCars();
    },
    syncTokenMarkers: () => {
      if (boxes.tokens) return boxes.tokens.syncTokenMarkers();
    },
    // PR 55: `drawings.afterPayloadBuild` e o desfazer
    // (`history.js`) leem este hook para as fichinhas
    // acompanharem carga/undo — sem ele aqui, era no-op
    // silencioso no app real (mesma classe do PR 28).
    syncCarBadges: () => {
      if (boxes.vehicles) return boxes.vehicles.syncCarBadges();
    },
    // PR 55 (mesma varredura): `vehicles.syncCarBadges` chama
    // este hook a cada embarque/desembarque para a lista de
    // câmeras de veículo acompanhar — também não existia aqui.
    renderCamCars: () => {
      if (boxes.camera) return boxes.camera.renderCamCars();
    },
    // PR 31 (portal): ocupantes do portal saem pelo mesmo gesto
    // de clique fora (`vehicles.moveSelectedTokensTo` lê este
    // hook). Delegação para `boxes.portal`, no mesmo padrão de
    // `refreshCars`/`syncTokenMarkers`.
    exitPortal: (tokens, cell, lngLat) => {
      if (boxes.portal) return boxes.portal.exitPortal(tokens, cell, lngLat);
    },
    // PR 40 — movimentação individual: quem é o token do
    // jogador desta aba, arrastar token/fichinha, reconciliação
    // otimista e jogadores da sala para o diálogo de token.
    isMyToken: (id) => (boxes.movement ? boxes.movement.isMyToken(id) : false),
    onTokenPointerDown: (id, e) => (boxes.movement ? boxes.movement.beginDrag(id, e, false) : false),
    onChipPointerDown: (id, e) => (boxes.movement ? boxes.movement.beginDrag(id, e, true) : false),
    onTokenDragEnd: (id, lngLat) => {
      if (!boxes.movement || !boxes.movement.isMyToken(id)) return false;
      const cell = geo.lngLatToCell(lngLat.lng, lngLat.lat);
      if (!cell) return false;
      const t = boxes.movement.myToken();
      return boxes.movement.sendIntent(t && (t.inCar || t.inPortal) ? "exit" : "drag", {
        col: cell.col, row: cell.row, lng: lngLat.lng, lat: lngLat.lat,
      });
    },
    reconcileLocalMove: (payload) => {
      if (boxes.movement) boxes.movement.reconcilePayload(payload);
    },
    isLocallyDriving: (carId) => (boxes.movement ? boxes.movement.isLocallyDriving(carId) : false),
    listRoomPlayers: () => {
      const c = boxes.cloud;
      if (!c || !c.players) return [];
      return Object.entries(c.players).map(([uid, p]) => ({
        uid,
        name: (p && p.name) || "Jogador",
        online: !!(p && p.online),
      }));
    },
    persistState: () => {
      if (boxes.store) boxes.store.persistState();
    },
    persistSoon: () => {
      if (boxes.store) boxes.store.persistSoon();
    },
    onBroadcast: () => {
      if (boxes.sync) boxes.sync.broadcastStateSoon();
    },
    // PR 29 (Frente 3 — câmera acompanhando o veículo): o
    // `driveStep` chama estes dois hooks durante a direção
    // (`vehicles.js:581,586`), mas nenhum dos dois existia aqui —
    // viravam no-op silencioso e a câmera dos jogadores só
    // atualizava no fim do movimento (stopDrive → persistState →
    // onBroadcast). Mesma classe de defeito dos PRs 18/26/28
    // (hook criado num módulo, nunca ligado aqui, mascarado
    // pelos fakes). Delegação para `boxes.sync`, lida na hora da
    // chamada, no mesmo padrão de `refreshCars`/`syncTokenMarkers`.
    sendCars: (car) => {
      if (boxes.sync) boxes.sync.sendCars(car);
    },
    broadcastStateSoon: () => {
      if (boxes.sync) boxes.sync.broadcastStateSoon();
    },
    onTokensVisibility: () => {
      if (boxes.tokens) boxes.tokens.updateTokenVisibility();
    },
    onPinsVisibility: () => {
      if (boxes.pins) boxes.pins.updatePinVisibility();
    },
    refreshFog: () => {
      if (boxes.fog) boxes.fog.refreshFog();
    },
    // PR 24 — desfazer de estruturas (`history.js`): a instância
    // do histórico vive no `tokens` (é ela que atende o botão e
    // o Ctrl+Z), e estes hooks são o caminho dela até o mapa.
    // `refreshDrawings`/`updatePoleLighting` são os módulos reais
    // (PR 3); `refreshSelection` reconstrói gizmo + painel a
    // partir da seleção podada; `validateInterior` fecha o
    // interior quando o desfazer apagou o pai aberto (PR 21).
    refreshDrawings: () => {
      if (boxes.drawings) boxes.drawings.refreshDrawings();
    },
    updatePoleLighting: () => {
      if (boxes.poles) boxes.poles.updatePoleLighting();
    },
    refreshSelection: () => {
      if (boxes.gizmo) {
        boxes.gizmo.setObjSelection(state.selectedObjectIds);
        boxes.gizmo.afterObjectsChange(state.drawings);
      }
    },
    validateInterior: () => {
      if (boxes.interiors && !boxes.interiors.validateActive())
        boxes.interiors.exitInterior();
    },
    openConfirm: (opts) => {
      if (boxes.dialogs) return boxes.dialogs.openConfirm(opts);
      return undefined;
    },
    bindCamEvents: () => {
      if (boxes.camera) boxes.camera.bindCamEvents();
    },
    // --- celular (12c, PR 8): delega para o phone real ---
    initPhone: () => {
      if (boxes.phone) return boxes.phone.initPhone();
      if (typeof futureHooks.initPhone === "function") return futureHooks.initPhone();
    },
    phoneToggle: () => {
      if (boxes.phone) return boxes.phone.phoneToggle();
      if (typeof futureHooks.phoneToggle === "function") return futureHooks.phoneToggle();
    },
    phoneEscape: () => {
      if (boxes.phone) return boxes.phone.phoneEscape();
      if (typeof futureHooks.phoneEscape === "function") return futureHooks.phoneEscape();
    },
    // --- névoa de visão (12d, PR 9): delega para o visionFog real ---
    addVisionFogLayers: () => {
      if (boxes.visionFog) return boxes.visionFog.addVisionFogLayers();
      if (typeof futureHooks.addVisionFogLayers === "function")
        return futureHooks.addVisionFogLayers();
    },
    drawVisionFogSoon: () => {
      if (boxes.visionFog) return boxes.visionFog.drawVisionFogSoon();
      if (typeof futureHooks.drawVisionFogSoon === "function")
        return futureHooks.drawVisionFogSoon();
    },
    applyVisionFogStrength: () => {
      if (boxes.visionFog) return boxes.visionFog.applyVisionFogStrength();
      if (typeof futureHooks.applyVisionFogStrength === "function")
        return futureHooks.applyVisionFogStrength();
    },
    syncVisionFogUI: () => {
      if (boxes.visionFog) return boxes.visionFog.syncVisionFogUI();
      if (typeof futureHooks.syncVisionFogUI === "function")
        return futureHooks.syncVisionFogUI();
    },
    bindVisionFogEvents: () => {
      if (boxes.visionFog) return boxes.visionFog.bindVisionFogEvents();
      if (typeof futureHooks.bindVisionFogEvents === "function")
        return futureHooks.bindVisionFogEvents();
    },
    // --- online (12e, PR 10): delega para o cloud real ---
    // `cloud` é um getter (como `map`): o sync (PR 7) e o
    // celular (PR 8) leem `hooks.cloud` a cada chamada e
    // sempre veem o cloud atual, mesmo tendo sido criados
    // antes dele.
    get cloud() {
      return boxes.cloud || futureHooks.cloud || null;
    },
    cloudSend: (msg) => {
      if (boxes.cloud) return boxes.cloud.cloudSend(msg);
      if (typeof futureHooks.cloudSend === "function") return futureHooks.cloudSend(msg);
    },
    bindOnlineEvents: () => {
      if (boxes.cloud) return boxes.cloud.bindOnlineEvents();
      if (typeof futureHooks.bindOnlineEvents === "function") return futureHooks.bindOnlineEvents();
    },
    cloudPlayerBoot: () => {
      if (boxes.cloud) return boxes.cloud.cloudPlayerBoot();
      if (typeof futureHooks.cloudPlayerBoot === "function") return futureHooks.cloudPlayerBoot();
    },
    // Firebase: os mesmos valores usados para resolver o `env`
    // (o cloud lê `hooks.firebaseConfig`/`hooks.firebaseGlobal`).
    firebaseConfig:
      ctx.firebaseConfig !== undefined
        ? ctx.firebaseConfig
        : win && win.JOJO_FIREBASE
          ? win.JOJO_FIREBASE
          : null,
    firebaseGlobal:
      ctx.firebaseGlobal !== undefined
        ? ctx.firebaseGlobal
        : win && win.firebase
          ? win.firebase
          : null,
    // O mapa nasce depois do `initMap()`; quem lê `hooks.map`
    // sempre vê o mapa atual (mesmo padrão do PR 5).
    get map() {
      return runtime.map;
    },
    saveInfoEl: getEl("save-info"),
  };

  // --- criação dos módulos (ordem documentada no cabeçalho) ---
  const sync = createSync({
    state, geo, region, runtime, env, hooks,
    deps: boxes,
    getStore: () => boxes.store || null,
    camRuntime,
  });
  boxes.sync = sync;

  // PR 16: o store precisa das dependências da seção 5a para importar.
  // Sem elas, `applyPayload()` com qualquer desenho lançava
  // "sanitizeObject ainda não migrado (PR 3)" e a importação de .json
  // falhava sempre (ver docs/PR16.md). `sanitizeObject`/`isVehicle`/
  // `MAX_OBJECTS` vêm do PR 3 (hoje derivados do registro do PR 14).
  const store = createStore({
    state, geo, region, storage, env, hooks,
    deps: { sanitizeObject, isVehicle, maxObjects: MAX_OBJECTS },
  });
  boxes.store = store;

  const poles = createPoles({ state, geo, runtime, poleRuntime, hooks });
  boxes.poles = poles;

  const fog = createFog({ state, geo, runtime, hooks });
  boxes.fog = fog;

  const visionFog = createVisionFog({ state, geo, runtime, poleRuntime, hooks });
  boxes.visionFog = visionFog;

  const drawings = createDrawings({ state, geo, runtime, poleRuntime, poles, hooks });
  boxes.drawings = drawings;

  // PR 21: o interior (entrar/sair, filhos, isolamento). Criado
  // depois de `drawings` (usa-o para redesenhar ao entrar/sair)
  // e antes de `build` (que recebe o factory para guardar o que
  // é construído dentro como filho). Os hooks de vista
  // (`visibleDrawings`, `suppressVisionFog`, `isInsideInterior`,
  // `canEnterInterior`, `enterInterior`, `exitInterior`) são
  // ligados aqui; `applyInteriorView` só existe depois do
  // `mapApp`, então é ligado após a criação dele, abaixo — o
  // interior só o lê na hora de entrar/sair, nunca na criação.
  const interiors = createInteriors({
    state, geo, region, runtime, hooks,
    deps: { sanitizeObject, maxObjects: MAX_OBJECTS, drawings },
  });
  boxes.interiors = interiors;
  hooks.visibleDrawings = () => interiors.visibleDrawings();
  hooks.suppressVisionFog = () => interiors.shouldSuppressVisionFog();
  hooks.isInsideInterior = () => interiors.isInside();
  // PR 29 — modo de edição: o gizmo/build leem este hook a cada
  // chamada para travar o pai (mesmo padrão de `isInsideInterior`).
  hooks.isEditingInterior = () => interiors.isEditingInterior();
  hooks.canEnterInterior = (d) => canEnterInterior(d);
  hooks.enterInterior = (id) => interiors.enterInterior(id);
  hooks.exitInterior = () => interiors.exitInterior();
  // PR 23: o pai do interior aberto (para os pins filtrarem pela
  // pegada dele) e o modo da aba (a barra não promete Esc/Sair
  // para os jogadores, que não têm o botão).
  hooks.interiorParent = () => interiors.activeParent();
  hooks.isPlayersMode = () => env.playersMode;

  const vehicles = createVehicles({ state, geo, runtime, poleRuntime, fog, poles, hooks });
  boxes.vehicles = vehicles;

  const tokens = createTokens({ state, geo, region, runtime, fog, poles, vehicles, store, hooks });
  boxes.tokens = tokens;

  const pins = createPins({ state, geo, region, runtime, hooks });
  boxes.pins = pins;

  // PR 40: movimentação individual dos personagens. Lê
  // vehicles/tokens/cloud de `boxes` na hora da chamada (o
  // cloud só nasce no fim); o sync e o cloud leem
  // `deps.movement` do mesmo jeito.
  const movement = createPlayerMove({ state, geo, runtime, env, hooks, deps: boxes });
  boxes.movement = movement;

  const gizmo = createGizmo({ state, geo, runtime, drawings, poles, store, hooks });
  boxes.gizmo = gizmo;

  // PR 31 — portal interdimensional: criado depois do `gizmo`
  // (o `selectObject` do embarque delega para ele) e antes do
  // `build`/`hover`, que recebem o factory (soltar ocupantes ao
  // apagar; clicar no portal para embarcar).
  const portal = createPortal({ state, geo, runtime, fog, poles, gizmo, hooks });
  boxes.portal = portal;

  const build = createBuild({ state, geo, runtime, drawings, poles, vehicles, portal, gizmo, store, interiors, hooks });
  boxes.build = build;

  const initiative = createInitiative({ state, geo, runtime, tokens, hooks });
  boxes.initiative = initiative;

  const minimap = createMinimap({ state, geo, runtime, hooks });
  boxes.minimap = minimap;

  const wind = createWind({ state, geo, runtime, drawings, poles, hooks });
  boxes.wind = wind;

  // PR 56: chuva/tempestade locais à câmera. O rAF é o mesmo
  // injetado do app (ctx) — um loop só, parado quando desligado.
  const weather = createWeather({
    state, runtime,
    hooks: { ...hooks, requestAnimationFrame: rafFn, devicePixelRatio: win ? win.devicePixelRatio : 1 },
  });
  boxes.weather = weather;
  // PR 59: céu por período (canvas de tela, faixa do horizonte).
  // applyWeather também reaplica o céu: chuva desbota o astro e
  // tempestade o esconde. applyMapLight (wind) chama
  // hooks.applySky a cada troca de período/paleta/sync.
  const sky = createSky({
    state, runtime,
    hooks: { ...hooks, requestAnimationFrame: rafFn, devicePixelRatio: win ? win.devicePixelRatio : 1 },
  });
  boxes.sky = sky;
  hooks.applySky = () => sky.applySky();
  hooks.applyWeather = () => { const m = weather.applyWeather(); sky.applySky(); return m; };

  const hover = createHover({ state, geo, runtime, fog, tokens, vehicles, portal, build, gizmo, pins, store, hooks });
  boxes.hover = hover;

  const chrome = createChrome({ state, geo, runtime, tokens, pins, fog, hooks });
  boxes.chrome = chrome;

  const toasts = createToasts({ hooks });
  boxes.toasts = toasts;

  const dialogs = createDialogs({ runtime, hooks });
  boxes.dialogs = dialogs;

  const tokenList = createTokenList({ state, geo, runtime, tokens, fog, vehicles, hooks });
  boxes.tokenList = tokenList;

  const events = createEvents({
    state, geo, region, runtime,
    store, fog, tokens, pins, vehicles, build, gizmo,
    initiative, wind, chrome, dialogs, drawings, hooks,
  });
  boxes.events = events;

  const camera = createCamera({ state, geo, region, runtime, env, hooks, deps: boxes, camRuntime });
  boxes.camera = camera;

  const mapApp = createMapApp({ state, geo, region, runtime, env, hooks, deps: boxes, mapLib: mapLibResolved });
  boxes.mapApp = mapApp;

  // PR 21: o isolamento das camadas da cidade só existe depois
  // do `mapApp` — ligado aqui, antes de qualquer bootstrap.
  hooks.applyInteriorView = (active) => mapApp.applyInteriorView(active);
  // PR 46: editor de cores/paletas (events.js) reaplica a paleta
  // no mapa real — ligado aqui, depois do mapApp existir.
  hooks.applyMapPalette = () => mapApp.applyMapPalette();
  // PR 23: a seção "Câmera dos Jogadores" muda o rótulo do botão
  // ao entrar/sair do interior (`interiors.js` chama este hook).
  hooks.renderCamUI = () => camera.renderCamUI();

  // O celular usa o mesmo storage do save (chave própria,
  // `PHONE_KEY`, nunca o save) — no navegador, o localStorage.
  const phone = createPhone({ state, runtime, env, hooks, storage });
  boxes.phone = phone;

  // O online usa o mesmo storage (chaves próprias,
  // `ONLINE_KEY`/`ROOM_KEY`, nunca o save) e lê o sync e o
  // celular de `boxes` na hora da chamada — por isso é criado
  // depois dos dois. Sem Firebase configurado, o cloud monta
  // do mesmo jeito e `cloudSetup()` lança "Firebase não
  // configurado" só quando chamado, como no original.
  const cloud = createCloud({ state, geo, region, runtime, env, hooks, deps: boxes, storage });
  boxes.cloud = cloud;

  // --- bootstrap (seção 13, ordem INVARIANTE) ---
  function bootstrapPlayers() {
    if (doc) {
      doc.body.classList.remove("sb-open");
      doc.body.classList.add("players-only");
      doc.title = "Xandre — Visão dos jogadores";
    }
    store.loadInitialState();
    // PR 34: a sala dos jogadores segue o mesmo tema da
    // interface (dark-mode / "Interface clara") — sem isto a
    // tela de entrada nascia sempre escura, ignorando o ajuste.
    // O sb-open que applySidebarUI religa pelo estado sai de
    // novo: aqui não há sidebar (nem scrim do drawer no mobile).
    chrome.applySidebarUI();
    if (doc && doc.body) doc.body.classList.remove("sb-open");
    state.viewMode = "player";
    state.selectedTokenId = null;
    state.selectedTokenIds = [];
    state.selectedObjectId = null;
    state.selectedObjectIds = [];
    setIntervalFn(wind.swayTrees, 120);
    setIntervalFn(poles.tickPoleFlicker, 70);
    setIntervalFn(vehicles.tickSmoke, 100);
    setIntervalFn(portal.tickPortal, 100);
    mapApp.initMap();
    weather.applyWeather(); // PR 56: tempo salvo/sincronizado já cai na abertura
    sky.applySky(); // PR 59: céu do período vigente na abertura
    movement.bindPlayerControls(); // PR 40 — WASD/setas/joystick/arrastar do próprio token
    hooks.initPhone(); // 12c — celular real desde o PR 8
    if (env.playersOnline) hooks.cloudPlayerBoot(); // 12e — cloud real desde o PR 10
    else if (runtime.syncChan) {
      runtime.syncChan.onmessage = sync.onSyncMessage;
      runtime.syncChan.postMessage({ t: "hello" }); // pede o estado atual ao mestre
    }
    if (win) win.addEventListener("keydown", camera.playersKeys);
    rafFn(camera.chaseTick);
  }

  // PR 53 (segurança): link de mestre (?room=CODIGO sem
  // view=players) com Firebase configurado só monta a mesa
  // depois que a trava do cloud confirma que a conta logada
  // é a dona da campanha (meta/master). Antes, qualquer aba
  // sem view=players nascia mestre — foi assim que um
  // jogador com o link de mestre entrou com poderes de
  // edição. Sem sala na URL (mapa local) ou sem Firebase
  // (só local), o comportamento é o de sempre. Ver
  // src/online/master-gate.js e docs/PR53.md.
  function bootstrap() {
    if (env.playersMode) {
      bootstrapPlayers();
      return;
    }
    if (env.roomParam && env.cloudOk && boxes.cloud) {
      boxes.cloud.bindMasterGate();
      boxes.cloud.masterGate(bootstrapMaster);
      return;
    }
    bootstrapMaster();
  }

  function bootstrapMaster() {
    pins.renderIconPicker();
    store.loadInitialState();
    events.bindEvents();
    chrome.applySidebarUI();
    chrome.applyToolUI();
    chrome.applyViewModeUI();
    chrome.applyLayersUI();
    const chkWind = getEl("chk-wind");
    if (chkWind) chkWind.checked = state.wind;
    const chkShadows = getEl("chk-shadows");
    if (chkShadows) chkShadows.checked = state.shadows;
    const chkLightSidebar = getEl("chk-light-sidebar");
    if (chkLightSidebar) chkLightSidebar.checked = state.lightSidebar;
    const chkMapLabels = getEl("chk-map-labels");
    if (chkMapLabels) chkMapLabels.checked = state.showMapLabels;
    build.syncBuildUI();
    tokens.updateHistoryButtons();
    setIntervalFn(wind.swayTrees, 120);
    setIntervalFn(poles.tickPoleFlicker, 70);
    setIntervalFn(vehicles.tickSmoke, 100);
    setIntervalFn(portal.tickPortal, 100);
    tokenList.renderTokenList();
    pins.renderPinList();
    fog.updateExploredBadge();
    mapApp.initMap();
    weather.applyWeather(); // PR 56
    sky.applySky(); // PR 59
  }

  const app = {
    region,
    geo,
    state,
    runtime,
    env,
    storage,
    poleRuntime,
    camRuntime,
    boxes,
    hooks,
    sync,
    store,
    poles,
    fog,
    visionFog,
    drawings,
    interiors,
    vehicles,
    portal,
    tokens,
    movement,
    pins,
    gizmo,
    build,
    initiative,
    minimap,
    wind,
    weather,
    sky,
    hover,
    chrome,
    toasts,
    dialogs,
    tokenList,
    events,
    camera,
    mapApp,
    phone,
    cloud,
    bootstrap,
    bootstrapMaster,
    bootstrapPlayers,
  };

  if (ctx.registerDomContentLoaded !== false && win && typeof win.addEventListener === "function") {
    win.addEventListener("DOMContentLoaded", bootstrap);
  }

  return app;
}

export default createApp;

// --- Ponto de entrada no navegador (PR 11) ---
// Quando este arquivo é carregado como
// `<script type="module" src="src/main.js">` pelo `mapa3d.html`,
// monta o app com os globais reais (`document`, `window`,
// `location`, `localStorage`, `window.maplibregl`,
// `window.firebase`, `window.JOJO_FIREBASE`) e registra o
// bootstrap no `DOMContentLoaded` — exatamente como o IIFE do
// `mapa3d.js` original fazia. Scripts `type="module"` são
// adiados por padrão, então o `DOMContentLoaded` ainda não
// disparou quando este bloco roda.
// Em Node/testes, `createApp` é importado e não há
// `document`/`window` globais: este bloco não roda e quem
// importa continua no controle.
if (typeof document !== "undefined" && typeof window !== "undefined") {
  createApp();
}
