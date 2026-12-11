/**
 * Xandre — tests/pr36-extras.test.mjs
 * PR 36 (Expansão dos aplicativos dos celulares — frente 4,
 * implementador 3: Mapinha + logo como marca do aparelho +
 * interior preto e branco + aplicativos extras temáticos)
 *
 * Cobre: conteúdo determinístico por data (Gazeta Bizarra,
 * Horóscopo Bizarro, Clima Bizarro), cronômetro do Relógio,
 * registro dos apps em PHONE_APPS (Mapinha sem `soon`, ícones
 * em tons de cinza), Mapinha com host persistente e mapa
 * preguiçoso criado uma vez só (MapLibre falso), estado vazio
 * sem `mapLib`, fiação real via `createApp` (o `hooks.mapLib`
 * do main.js chega ao celular) e a logo na home/queixo com
 * altura em px + aspect-ratio + draggable="false".
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import {
  createPhone,
  PHONE_APPS,
  PHONE_MAP_STYLE,
  PHONE_MAP_CENTER,
} from "../src/phone/phone.js";
import {
  SIGNOS,
  gazetaDoDia,
  horoscopoDoDia,
  climaDoDia,
  createStopwatch,
  formatStopwatch,
  renderGazeta,
  renderHoroscopo,
  renderClima,
  renderRelogio,
} from "../src/phone/extras.js";
import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { makeCtx, FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeMarker } from "./fakes.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf-8");
const stripCssComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const DIA = new Date(2026, 11, 11, 9, 30); // 11/12/2026 local
const DIA_TARDE = new Date(2026, 11, 11, 23, 59);
const OUTRO_DIA = new Date(2026, 11, 12, 9, 30);

// ---------------------------------------------------------------------------
// Conteúdo determinístico por data
// ---------------------------------------------------------------------------

test("gazeta: mesma data → mesma edição; outro dia → edição diferente", () => {
  const a = gazetaDoDia(DIA);
  const b = gazetaDoDia(DIA_TARDE); // a hora não muda a edição
  assert.deepEqual(a, b);
  assert.ok(a.manchetes.length === 1 || a.manchetes.length === 2, "PR 38: 1 ou 2 notícias por dia");
  for (const m of a.manchetes) {
    assert.ok(m.titulo.length > 10, "manchete vazia");
    assert.ok(m.resumo.length > 10, "resumo vazio");
    assert.ok(m.editoria, "sem editoria");
  }
  // Sem manchete repetida na mesma edição.
  assert.equal(new Set(a.manchetes.map((m) => m.titulo)).size, a.manchetes.length);
  // Ao longo de um mês a gazeta muda (não é conteúdo fixo).
  const edicoes = new Set();
  for (let d = 1; d <= 28; d++)
    edicoes.add(gazetaDoDia(new Date(2026, 11, d)).manchetes.map((m) => m.titulo).join("|"));
  assert.ok(edicoes.size > 10, `só ${edicoes.size} edições distintas em 28 dias`);
  assert.notDeepEqual(gazetaDoDia(DIA).manchetes, gazetaDoDia(OUTRO_DIA).manchetes);
});

test("horóscopo: 12 signos, previsão semeada por data+signo", () => {
  assert.equal(SIGNOS.length, 12);
  assert.equal(new Set(SIGNOS.map((s) => s.id)).size, 12);
  const a = horoscopoDoDia("leao", DIA);
  assert.deepEqual(a, horoscopoDoDia("leao", DIA_TARDE));
  assert.ok(a.previsao.length > 20);
  assert.ok(a.pressagio.length > 3);
  assert.ok(a.numero >= 1 && a.numero <= 99);
  assert.ok(a.energia >= 1 && a.energia <= 5);
  // Signos diferentes no mesmo dia não recebem tudo igual.
  const previsoes = new Set(SIGNOS.map((s) => horoscopoDoDia(s.id, DIA).previsao));
  assert.ok(previsoes.size > 6, `só ${previsoes.size} previsões distintas`);
  // Signo desconhecido não lança: devolve null.
  assert.equal(horoscopoDoDia("serpentario", DIA), null);
});

test("clima: previsão fictícia de Diadema semeada por data, coerente", () => {
  const a = climaDoDia(DIA);
  assert.deepEqual(a, climaDoDia(DIA_TARDE));
  assert.ok(a.condicao.length > 3);
  assert.ok(a.min < a.max, `min ${a.min} !< max ${a.max}`);
  assert.ok(a.horas.length >= 4);
  for (const h of a.horas) assert.ok(h.temp >= a.min - 2 && h.temp <= a.max + 2);
  assert.ok(a.reviravolta.length > 15);
  const condicoes = new Set();
  for (let d = 1; d <= 28; d++) condicoes.add(climaDoDia(new Date(2026, 11, d)).condicao);
  assert.ok(condicoes.size > 3, `só ${condicoes.size} condições em 28 dias`);
});

test("renders dos extras: HTML com conteúdo de verdade (sem tela vazia)", () => {
  assert.match(renderGazeta(DIA), /Gazeta Bizarra/);
  assert.match(renderGazeta(DIA), /ph-news/);
  assert.match(renderHoroscopo("leao", DIA), /Horóscopo Bizarro/);
  assert.match(renderHoroscopo("leao", DIA), /data-signo="aries"/);
  assert.match(renderClima(DIA), /Clima Bizarro/);
  assert.match(renderClima(DIA), /Diadema/);
  assert.match(renderRelogio({ elapsed: 0, running: false }), /data-act="sw-toggle"/);
  assert.match(renderRelogio({ elapsed: 0, running: false }), /Iniciar/);
  assert.match(renderRelogio({ elapsed: 5000, running: true }), /Pausar/);
});

// ---------------------------------------------------------------------------
// Cronômetro
// ---------------------------------------------------------------------------

test("cronômetro: iniciar/pausar/retomar/zerar com relógio injetado", () => {
  let agora = 1000;
  const sw = createStopwatch(() => agora);
  assert.equal(sw.elapsed(), 0);
  assert.equal(sw.running(), false);
  sw.start();
  agora += 2500;
  assert.equal(sw.elapsed(), 2500);
  sw.pause();
  agora += 10000; // pausado: o tempo não anda
  assert.equal(sw.elapsed(), 2500);
  sw.start(); // retoma de onde parou
  agora += 500;
  assert.equal(sw.elapsed(), 3000);
  sw.reset();
  assert.equal(sw.elapsed(), 0);
  assert.equal(sw.running(), false);
  sw.toggle();
  assert.equal(sw.running(), true);
  agora += 100;
  sw.toggle();
  assert.equal(sw.elapsed(), 100);
});

test("formatStopwatch: mm:ss.d e horas quando passa de 1h", () => {
  assert.equal(formatStopwatch(0), "00:00.0");
  assert.equal(formatStopwatch(61234), "01:01.2");
  assert.equal(formatStopwatch(3661000), "1:01:01");
});

// ---------------------------------------------------------------------------
// Registro dos apps + ícones em cinza
// ---------------------------------------------------------------------------

test("PHONE_APPS: Mapinha sem soon + 4 extras registrados", () => {
  const ids = PHONE_APPS.map((a) => a.id);
  for (const id of ["maps", "gazeta", "horoscopo", "clima", "relogio"])
    assert.ok(ids.includes(id), `falta o app ${id}`);
  assert.equal(PHONE_APPS.find((a) => a.id === "maps").soon, undefined);
  for (const id of ["gazeta", "horoscopo", "clima", "relogio"])
    assert.equal(PHONE_APPS.find((a) => a.id === id).soon, undefined, `${id} não pode ser soon`);
});

test("PHONE_APPS: ícones só em tons de cinza (identidade P&B)", () => {
  for (const a of PHONE_APPS) {
    for (const hex of a.bg.match(/#[0-9a-f]{6}/gi) || []) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      assert.ok(r === g && g === b, `${a.id}: ${hex} não é cinza`);
    }
  }
});

// ---------------------------------------------------------------------------
// Mapinha
// ---------------------------------------------------------------------------

/** MapLibre falso que conta quantos mapas nasceram. */
function countingMapLib() {
  const created = [];
  class CountingMap extends FakeMapLibre.Map {
    constructor(opts) {
      super(opts);
      this.zoomInCalls = 0;
      this.zoomOutCalls = 0;
      this.resizeCalls = 0;
      created.push(this);
    }
    zoomIn() { this.zoomInCalls++; }
    zoomOut() { this.zoomOutCalls++; }
    resize() { this.resizeCalls++; }
  }
  return { lib: { ...FakeMapLibre, Map: CountingMap }, created };
}

function makePhone(over = {}) {
  const base = makeCtx();
  const hooks = { ...base.hooks, ...(over.hooks || {}) };
  if (over.mapLib !== undefined) hooks.mapLib = over.mapLib;
  const phone = createPhone({
    state: base.state,
    runtime: base.runtime,
    env: null,
    hooks,
    storage: createMemoryStorage(),
  });
  // O slot do Mapinha "existe" na tela (o FakeEl não parseia innerHTML).
  const slot = { getBoundingClientRect: () => ({ left: 10, top: 60, width: 200, height: 300 }) };
  base.doc.getElementById("ph-screen").querySelector = (sel) =>
    sel === ".ph-map-slot" ? slot : null;
  base.doc.getElementById("ph-screen").getBoundingClientRect = () => ({
    left: 0, top: 0, width: 220, height: 440,
  });
  return { ...base, phone, hooks };
}

test("mapinha: mapa preguiçoso, criado uma vez só, reusado ao voltar", () => {
  const { lib, created } = countingMapLib();
  const { phone, doc } = makePhone({ mapLib: lib });
  phone.phone.open = true;
  assert.equal(created.length, 0, "mapa não pode nascer antes de abrir o app");
  phone.phoneGo("maps");
  assert.equal(created.length, 1);
  const opts = created[0].opts;
  assert.equal(opts.container, "ph-map");
  assert.equal(opts.style, PHONE_MAP_STYLE);
  assert.match(opts.style, /openfreemap/);
  // Sem mapa principal acessível, abre em Diadema.
  assert.deepEqual(opts.center, PHONE_MAP_CENTER);
  // Host posicionado sobre o slot e visível.
  const host = doc.getElementById("ph-map-host");
  assert.equal(host.classList.contains("is-away"), false);
  assert.equal(host.style.left, "10px");
  assert.equal(host.style.width, "200px");
  // Trocar de app esconde o host; voltar não cria outro mapa.
  phone.phoneGo("home");
  assert.equal(host.classList.contains("is-away"), true);
  phone.phoneGo("maps");
  assert.equal(created.length, 1, "segunda abertura deveria reusar o mapa");
  assert.equal(host.classList.contains("is-away"), false);
  // Fechar o celular também esconde.
  phone.phoneToggle();
  assert.equal(host.classList.contains("is-away"), true);
});

test("mapinha: abre no centro do mapa principal quando acessível", () => {
  const { lib, created } = countingMapLib();
  const mainMap = { getCenter: () => ({ lng: -46.61, lat: -23.65 }), getZoom: () => 15.2 };
  const { phone } = makePhone({ mapLib: lib, hooks: { map: mainMap } });
  phone.phone.open = true;
  phone.phoneGo("maps");
  assert.deepEqual(created[0].opts.center, [-46.61, -23.65]);
  assert.ok(created[0].opts.zoom >= 12 && created[0].opts.zoom <= 17);
});

test("mapinha: sem mapLib, tela mostra estado vazio amigável (não lança)", () => {
  const { phone, doc } = makePhone({ mapLib: null });
  phone.phone.open = true;
  assert.doesNotThrow(() => phone.phoneGo("maps"));
  assert.match(doc.getElementById("ph-view").innerHTML, /Mapinha/);
  assert.match(doc.getElementById("ph-view").innerHTML, /indisponível|não carregou/i);
  assert.equal(doc.getElementById("ph-map-host").classList.contains("is-away"), true);
});

test("mapinha: botões de zoom e recentrar agem no mapa (alvos no HTML da tela)", () => {
  const { lib, created } = countingMapLib();
  const { phone, doc } = makePhone({ mapLib: lib });
  phone.phone.open = true;
  phone.phoneGo("maps");
  const html = doc.getElementById("ph-view").innerHTML;
  assert.match(html, /data-act="map-zoom-in"/);
  assert.match(html, /data-act="map-zoom-out"/);
  assert.match(html, /data-act="map-recenter"/);
  // Atribuição visível (o controle do MapLibre some na visão
  // dos jogadores: body.players-only esconde .maplibregl-control-container).
  assert.match(html, /OpenFreeMap/);
  assert.match(html, /OpenStreetMap/);
  phone.phoneMapZoom(1);
  phone.phoneMapZoom(-1);
  assert.equal(created[0].zoomInCalls, 1);
  assert.equal(created[0].zoomOutCalls, 1);
  phone.phoneMapRecenter();
  assert.ok(created[0].easeToCalls.length + created[0].flyToCalls.length >= 1);
});

test("mapinha: fiação real — createApp entrega hooks.mapLib ao celular", () => {
  FakeBroadcastChannel.reset();
  const { lib, created } = countingMapLib();
  const doc = new FakeDocument();
  const app = createApp({
    document: doc,
    window: new FakeWindow(),
    location: { href: "http://localhost/mapa3d.html?view=players", search: "?view=players" },
    storage: createMemoryStorage(),
    mapLib: lib,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: () => 0,
    setTimeout: (fn) => { fn(); return 0; },
    requestAnimationFrame: () => 0,
    now: () => 1000,
    registerDomContentLoaded: false,
  });
  assert.equal(app.hooks.mapLib, lib);
  const slot = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 300 }) };
  doc.getElementById("ph-screen").querySelector = (sel) => (sel === ".ph-map-slot" ? slot : null);
  app.phone.phone.open = true;
  app.phone.phoneGo("maps");
  assert.equal(created.length, 1, "o celular do app real deveria criar o Mapinha");
});

// ---------------------------------------------------------------------------
// Telas dos extras no celular + logo
// ---------------------------------------------------------------------------

test("extras: telas abrem pelo phoneGo e a home mostra a logo-marca", () => {
  const { phone, doc } = makePhone({ mapLib: null });
  phone.phone.open = true;
  phone.phoneGo("home");
  const home = doc.getElementById("ph-view").innerHTML;
  assert.match(home, /class="ph-brand"><img src="assets\/logo\.svg" alt="Xandre" draggable="false"/);
  for (const [view, titulo] of [
    ["gazeta", /Gazeta Bizarra/],
    ["horoscopo", /Horóscopo Bizarro/],
    ["clima", /Clima Bizarro/],
    ["relogio", /Relógio/],
  ]) {
    phone.phoneGo(view);
    assert.match(doc.getElementById("ph-view").innerHTML, titulo, `tela ${view}`);
  }
});

test("estático: host do Mapinha e logo no queixo existem no mapa3d.html", () => {
  const html = read("mapa3d.html");
  assert.match(html, /id="ph-map-host" class="is-away"><div id="ph-map"><\/div>/);
  assert.match(html, /class="ph-chin"><img src="assets\/logo\.svg" alt="Xandre" draggable="false"/);
});

test("estático: CSS da logo do aparelho (px + aspect-ratio + invert) e do Mapinha", () => {
  const css = stripCssComments(read("mapa3d.css"));
  assert.match(css, /\.ph-brand img\s*\{[^}]*height:\s*\d+px/);
  assert.match(css, /\.ph-brand img\s*\{[^}]*aspect-ratio:\s*375 \/ 212/);
  assert.match(css, /\.ph-brand img\s*\{[^}]*filter:\s*invert\(1\)/);
  assert.match(css, /\.ph-chin img\s*\{[^}]*height:\s*\d+px/);
  assert.match(css, /\.ph-chin img\s*\{[^}]*aspect-ratio:\s*375 \/ 212/);
  assert.match(css, /\.ph-chin img\s*\{[^}]*filter:\s*invert\(1\)/);
  // Host persistente como o da música + gesto do mapa não
  // briga com o scroll da .ph-view (touch-action: none).
  assert.match(css, /#ph-map-host\s*\{[^}]*position:\s*absolute/);
  assert.match(css, /#ph-map-host\s*\{[^}]*touch-action:\s*none/);
  assert.match(css, /#ph-map-host\.is-away\s*\{[^}]*pointer-events:\s*none/);
  // Botões de zoom com alvo de ~44px.
  assert.match(css, /\.ph-map-btn\s*\{[^}]*min-width:\s*44px/);
  assert.match(css, /\.ph-map-btn\s*\{[^}]*min-height:\s*44px/);
});
