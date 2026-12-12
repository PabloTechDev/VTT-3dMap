/**
 * Xandre — tests/pr43-token-image.test.mjs
 * PR 43 (Token-imagem, Rota A — billboard/recorte de papel)
 *
 * Cobre: validação/compressão do upload (lógica pura +
 * `fileToDataURL` com stubs), representação extensível
 * (`kind`/`scale`, terreno da Rota B), escala editável com
 * clamp, round-trip save/export/import, save antigo sem o
 * campo, fallback sem imagem, render do recorte (sombra
 * elíptica, nome, escala), FOV escondendo inimigo com imagem
 * do jogador — e a FIAÇÃO REAL: o app montado pelo
 * `createApp`/`main.js` (sem fake injetando a conexão sob
 * teste) definindo imagem+escala pelo diálogo, persistindo,
 * transmitindo para a aba dos jogadores e restaurando a
 * prévia ao cancelar. Se o slider/preview sair do
 * `events.js` ou o sanitize perder a representação, estes
 * testes falham.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createApp } from "../src/main.js";
import { getRegion } from "../src/config/regions.js";
import { createGeo } from "../src/core/geo.js";
import { createState } from "../src/core/state.js";
import { createStore, createMemoryStorage, resolveEnv } from "../src/core/store.js";
import { sanitizeObject } from "../src/entities/objects.js";
import { isVehicle, MAX_OBJECTS } from "../src/entities/specs.js";
import { fileToDataURL, tokenSignature } from "../src/entities/tokens.js";
import {
  TOKEN_IMAGE_LIMITS,
  alphaBBox,
  clampTokenScale,
  normalizeRepresentation,
  pickTokenImageEncoding,
  tokenImageSizeSteps,
  validateTokenImageFile,
} from "../src/entities/token-image.js";
import { FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeMarker, makeCtx, token } from "./fakes.mjs";

const IMG = "data:image/png;base64,iVBORw0KGgo=";

// ---------------------------------------------------------------------------
// Validação e compressão (puro)
// ---------------------------------------------------------------------------

test("PR43 validateTokenImageFile: tipo, tamanho e arquivo sem type", () => {
  assert.equal(validateTokenImageFile({ type: "image/png", size: 1000 }), null);
  assert.equal(validateTokenImageFile({ type: "image/webp", size: 1000 }), null);
  assert.equal(validateTokenImageFile({ size: 1000 }), null); // sem type: quem decide é a decodificação
  assert.match(validateTokenImageFile({ type: "application/pdf", size: 10 }), /não é uma imagem/);
  assert.match(validateTokenImageFile({ type: "image/tiff", size: 10 }), /TIFF não suportado/);
  assert.match(
    validateTokenImageFile({ type: "image/png", size: 21 * 1024 * 1024 }),
    /grande demais \(21,0 MB; máx\. 20 MB\)/,
  );
  assert.match(validateTokenImageFile(null), /Nenhum arquivo/);
});

test("PR43 clampTokenScale/normalizeRepresentation: clamp, padrão e save antigo", () => {
  assert.equal(clampTokenScale(1.5), 1.5);
  assert.equal(clampTokenScale(99), 3);
  assert.equal(clampTokenScale(0.1), 0.4);
  assert.equal(clampTokenScale(undefined), 1);
  assert.equal(clampTokenScale("abc"), 1);
  assert.equal(clampTokenScale(0), 1);
  // Save pré-PR 43 (sem representation): comportamento de hoje.
  assert.deepEqual(normalizeRepresentation(undefined, IMG), { kind: "image", scale: 1 });
  assert.deepEqual(normalizeRepresentation(undefined, ""), { kind: "initial", scale: 1 });
  // Escala guardada sobrevive mesmo sem imagem (volta ao definir uma).
  assert.deepEqual(normalizeRepresentation({ kind: "image", scale: 2 }, ""), { kind: "initial", scale: 2 });
  // Kind de uma versão futura (Rota B "sprites"): não quebra,
  // cai para o que esta versão desenha e preserva a escala.
  assert.deepEqual(
    normalizeRepresentation({ kind: "sprites", scale: 1.25, directions: { n: IMG } }, IMG),
    { kind: "image", scale: 1.25 },
  );
});

test("PR43 alphaBBox: apara margem, detecta vazio e imagem justa", () => {
  const w = 4, h = 4;
  const data = new Uint8ClampedArray(w * h * 4);
  data[(1 * w + 2) * 4 + 3] = 255; // um pixel opaco em (2,1)
  assert.deepEqual(alphaBBox(data, w, h), { x: 2, y: 1, w: 1, h: 1 });
  assert.deepEqual(alphaBBox(new Uint8ClampedArray(w * h * 4), w, h), { x: 0, y: 0, w: 0, h: 0 });
  const full = new Uint8ClampedArray(w * h * 4).fill(255);
  assert.equal(alphaBBox(full, w, h), null);
});

test("PR43 pickTokenImageEncoding/steps: menor com alfa, teto e degraus", () => {
  const png = "data:image/png;base64," + "x".repeat(100);
  const webp = "data:image/webp;base64," + "x".repeat(40);
  const jpeg = "data:image/jpeg;base64," + "x".repeat(5);
  assert.equal(pickTokenImageEncoding([png, webp, jpeg]), webp); // JPEG nunca (achata o alfa)
  assert.equal(pickTokenImageEncoding([png], 50), null); // acima do teto: desce um degrau
  assert.equal(pickTokenImageEncoding(["lixo", null]), null);
  assert.deepEqual(tokenImageSizeSteps(512), [512, 384, 288, 216]);
  assert.ok(TOKEN_IMAGE_LIMITS.maxDataUrlChars < 600000); // abaixo do teto do InstaGrão
});

// Stubs de FileReader/Image/canvas para o fileToDataURL.
function stubUpload({ w = 1024, h = 2048, encode = null, alpha = null } = {}) {
  const canvases = [];
  class StubReader {
    readAsDataURL() { this.result = IMG; this.onload(); }
  }
  class StubImage {
    set src(v) { this._src = v; this.naturalWidth = w; this.naturalHeight = h; this.onload(); }
    get src() { return this._src; }
  }
  const createCanvas = (cw, ch) => {
    const canvas = {
      width: cw, height: ch,
      getContext: () => ({
        drawImage() {},
        ...(alpha ? { getImageData: () => ({ data: alpha(cw, ch) }) } : {}),
      }),
      toDataURL: (type) => (encode ? encode(type, cw, ch) : `data:${type};base64,ok`),
    };
    canvases.push(canvas);
    return canvas;
  };
  return { opts: { FileReader: StubReader, Image: StubImage, createCanvas }, canvases };
}

test("PR43 fileToDataURL: redimensiona p/ 512, prefere WebP menor e apara margem", async () => {
  const { opts, canvases } = stubUpload({
    encode: (type) => (type === "image/webp" ? "data:image/webp;base64,curto" : "data:image/png;base64," + "x".repeat(500)),
    // metade de baixo transparente: bbox corta a altura pela metade
    alpha: (cw, ch) => {
      const d = new Uint8ClampedArray(cw * ch * 4);
      for (let i = 3; i < (cw * ch * 4) / 2; i += 4) d[i] = 255;
      return d;
    },
  });
  const url = await fileToDataURL({ type: "image/png", size: 10 }, { ...opts, maxSide: 512 });
  assert.equal(url, "data:image/webp;base64,curto");
  assert.deepEqual([canvases[0].width, canvases[0].height], [256, 512]); // proporção mantida
  assert.deepEqual([canvases[1].width, canvases[1].height], [256, 256]); // margem aparada
});

test("PR43 fileToDataURL: acima do teto desce degraus; inválidos rejeitam com motivo", async () => {
  const big = stubUpload({
    encode: (type, cw) => `data:${type};base64,` + "x".repeat(cw > 200 ? TOKEN_IMAGE_LIMITS.maxDataUrlChars : 10),
  });
  const url = await fileToDataURL({ type: "image/png", size: 10 }, { ...big.opts, maxSide: 512 });
  assert.ok(url.length <= TOKEN_IMAGE_LIMITS.maxDataUrlChars);
  assert.ok(big.canvases.length > 1); // tentou 512, desceu

  const empty = stubUpload({ alpha: (cw, ch) => new Uint8ClampedArray(cw * ch * 4) });
  await assert.rejects(
    fileToDataURL({ type: "image/png", size: 10 }, { ...empty.opts, maxSide: 512 }),
    /toda transparente/,
  );
  const huge = stubUpload({ w: 9000, h: 9000 });
  await assert.rejects(
    fileToDataURL({ type: "image/png", size: 10 }, { ...huge.opts, maxSide: 512 }),
    /9000×9000 px/,
  );
  await assert.rejects(
    fileToDataURL({ type: "application/pdf", size: 10 }, stubUpload().opts),
    /não é uma imagem/,
  );
});

// ---------------------------------------------------------------------------
// Persistência: save local, export/import, save antigo
// ---------------------------------------------------------------------------

function makeStore(storage = createMemoryStorage()) {
  const region = getRegion("diadema");
  const geo = createGeo(region);
  const state = createState(region);
  const store = createStore({
    state, geo, region, storage, env: resolveEnv({ search: "" }),
    deps: { sanitizeObject, isVehicle, maxObjects: MAX_OBJECTS },
  });
  return { region, geo, state, store, storage };
}

test("PR43 round-trip: imagem+escala sobrevivem a save local e export/import", () => {
  const a = makeStore();
  a.state.tokens = [
    a.store.sanitizeToken({ id: "npc-1", name: "Vilão", type: "enemy", col: 5, row: 5, image: IMG, representation: { kind: "image", scale: 1.8 } }, 0),
    a.store.sanitizeToken({ id: "pc-1", name: "Herói", col: 6, row: 5 }, 1),
  ];
  a.store.persistState();
  // Recarrega do localStorage (mesma chave).
  const b = makeStore(a.storage);
  b.store.loadInitialState();
  assert.equal(b.state.tokens[0].image, IMG);
  assert.deepEqual(b.state.tokens[0].representation, { kind: "image", scale: 1.8 });
  assert.deepEqual(b.state.tokens[1].representation, { kind: "initial", scale: 1 });
  // Export .json → import em outra mesa (applyPayload é o caminho do import).
  const exported = JSON.stringify(a.store.buildSavePayload());
  const c = makeStore();
  c.store.applyPayload(JSON.parse(exported));
  assert.deepEqual(c.state.tokens[0].representation, { kind: "image", scale: 1.8 });
  assert.equal(c.state.tokens[0].image, IMG);
});

test("PR43 save antigo sem representation carrega igual a hoje; escala absurda é clampada", () => {
  const { state, store } = makeStore();
  store.applyPayload({
    version: 3, grid: { cols: 9999, rows: 9999 }, exploredRLE: [], pins: [], drawings: [], settings: {},
    tokens: [
      { id: "velho-img", name: "Antigo", col: 3, row: 3, image: IMG },
      { id: "velho-sem", name: "SemFoto", col: 4, row: 3, image: "" },
      { id: "absurdo", name: "Gigante", col: 5, row: 3, image: IMG, representation: { kind: "image", scale: 99 } },
    ],
  });
  assert.deepEqual(state.tokens[0].representation, { kind: "image", scale: 1 });
  assert.deepEqual(state.tokens[1].representation, { kind: "initial", scale: 1 });
  assert.deepEqual(state.tokens[2].representation, { kind: "image", scale: 3 });
});

// ---------------------------------------------------------------------------
// Render: recorte, sombra, nome, fallback, assinatura, FOV
// ---------------------------------------------------------------------------

test("PR43 createTokenElement: com imagem é recorte+sombra+escala; sem imagem é o de sempre", () => {
  const ctx = makeCtx();
  const comImg = token("a", { name: "João", image: IMG, representation: { kind: "image", scale: 1.6 } });
  const el = ctx.tokens.createTokenElement(comImg);
  assert.equal(el.className, "tk has-image");
  assert.equal(el.style["--tk-scale"], 1.6);
  const classes = el.children.map((c) => c.className);
  assert.deepEqual(classes, ["tk-label", "tk-figure", "tk-shadow", "tk-base"]);
  assert.equal(el.children[0].textContent, "João"); // nome não some
  const img = el.children[1].children.find((c) => c.tagName === "IMG");
  assert.ok(img && img.src === IMG && img.decoding === "async");

  const semImg = ctx.tokens.createTokenElement(token("b", { name: "Maria" }));
  assert.equal(semImg.className, "tk");
  assert.deepEqual(semImg.children.map((c) => c.className), ["tk-label", "tk-figure", "tk-base"]);
});

test("PR43 tokenSignature muda com imagem e com escala (marcador recria)", () => {
  const base = token("a", { image: IMG, representation: { kind: "image", scale: 1 } });
  assert.notEqual(tokenSignature(base), tokenSignature({ ...base, representation: { kind: "image", scale: 2 } }));
  assert.notEqual(tokenSignature(base), tokenSignature({ ...base, image: "" }));
  assert.equal(tokenSignature(base), tokenSignature({ ...base }));
});

test("PR43 FOV: inimigo com imagem some na visão do jogador e aparece na do mestre", () => {
  const ctx = makeCtx();
  const enemy = token("e1", { name: "Vilão", type: "enemy", col: 80, row: 80, vision: 0, image: IMG, representation: { kind: "image", scale: 2 } });
  const hero = token("p1", { name: "Herói", col: 10, row: 10, vision: 3 });
  ctx.state.tokens = [hero, enemy];
  ctx.tokens.syncTokenMarkers();
  const el = ctx.runtime.tokenMarkers.get("e1").el;
  ctx.state.viewMode = "gm";
  ctx.tokens.updateTokenVisibility();
  assert.equal(el.style.display, "flex");
  ctx.state.viewMode = "player";
  ctx.tokens.updateTokenVisibility();
  assert.equal(el.style.display, "none"); // fora da visão: oculto, imagem ou não
  // Dentro de veículo/portal o marcador some nos dois modos
  // (o ocupante vira chip — foto na bicicleta, inicial nos
  // fechados e no portal; ver docs/PR43.md).
  enemy.inCar = "car-1";
  ctx.state.viewMode = "gm";
  ctx.tokens.updateTokenVisibility();
  assert.equal(el.style.display, "none");
});

// ---------------------------------------------------------------------------
// Fiação real: createApp/main.js, diálogo → persistência → jogadores
// ---------------------------------------------------------------------------

function makeRealApp({ search = "", storage = createMemoryStorage() } = {}) {
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const app = createApp({
    document: doc,
    window: win,
    location: { href: `http://localhost/mapa3d.html${search}`, search },
    storage,
    search,
    mapLib: FakeMapLibre,
    createMarker: (el, opts) => new FakeMarker(el, opts),
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: () => 0,
    // RAF capturado (não roda): sem ele, o fallback do main.js
    // vira setTimeout em loop na câmera dos jogadores.
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    registerDomContentLoaded: false,
    // setTimeout real: o debounce de broadcast (120 ms) roda de verdade.
  });
  return { app, doc, storage };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("PR43 fiação real: diálogo define imagem+escala, persiste e o jogador vê igual", async () => {
  FakeBroadcastChannel.reset();
  const gm = makeRealApp();
  gm.storage.setItem(gm.app.store.storageKey, JSON.stringify({
    version: 3, exploredRLE: [], pins: [], drawings: [], settings: {},
    tokens: [token("npc-1", { name: "Vilão", type: "enemy", col: 12, row: 10, vision: 0 })],
  }));
  gm.app.bootstrap();
  if (gm.app.runtime.map && !gm.app.runtime.mapLoaded) gm.app.runtime.map.fire("load");

  const players = makeRealApp({ search: "?view=players&local=1" });
  players.app.bootstrap();
  if (players.app.runtime.map && !players.app.runtime.mapLoaded) players.app.runtime.map.fire("load");
  await sleep(200); // hello → estado do mestre

  // Mestre abre o diálogo do NPC (caminho real: openTokenDialog),
  // cola a imagem no draft (o upload em si é coberto acima),
  // arrasta o slider de escala e salva pelo submit do form.
  const npc = gm.app.state.tokens.find((t) => t.id === "npc-1");
  gm.app.tokens.openTokenDialog(npc);
  gm.app.runtime.tokenDraft.image = IMG;
  const slider = gm.doc.getElementById("tk-scale");
  slider.value = "1.75";
  slider.fire("input");
  assert.equal(gm.app.runtime.tokenDraft.scale, 1.75);
  assert.equal(gm.doc.getElementById("tk-scale-val").textContent, "175%");
  // Prévia ao vivo no marcador, sem persistir ainda.
  const gmEl = gm.app.runtime.tokenMarkers.get("npc-1").el;
  assert.equal(gmEl.style["--tk-scale"], 1.75);
  assert.equal(npc.representation.scale, 1);

  gm.doc.getElementById("form-token").fire("submit", { preventDefault() {} });
  assert.equal(npc.image, IMG);
  assert.deepEqual(npc.representation, { kind: "image", scale: 1.75 });
  // Persistiu no save local do mestre…
  const saved = JSON.parse(gm.storage.getItem(gm.app.store.storageKey));
  assert.deepEqual(saved.tokens[0].representation, { kind: "image", scale: 1.75 });
  assert.equal(saved.tokens[0].image, IMG);
  // …o marcador do mestre recriou como recorte…
  const gmEl2 = gm.app.runtime.tokenMarkers.get("npc-1").el;
  assert.equal(gmEl2.className.includes("has-image"), true);
  assert.equal(gmEl2.style["--tk-scale"], 1.75);

  // …e o broadcast levou imagem+escala para a aba dos jogadores,
  // que nunca escreve o save do mestre.
  await sleep(250);
  const seen = players.app.state.tokens.find((t) => t.id === "npc-1");
  assert.ok(seen, "jogador recebeu o token");
  assert.equal(seen.image, IMG);
  assert.deepEqual(seen.representation, { kind: "image", scale: 1.75 });
  const pEl = players.app.runtime.tokenMarkers.get("npc-1").el;
  assert.equal(pEl.className.includes("has-image"), true);
  assert.equal(pEl.style["--tk-scale"], 1.75);
  assert.equal(players.storage.getItem(players.app.store.storageKey), null);
});

test("PR43 fiação real: cancelar o diálogo restaura a escala da prévia", () => {
  FakeBroadcastChannel.reset();
  const gm = makeRealApp();
  gm.storage.setItem(gm.app.store.storageKey, JSON.stringify({
    version: 3, exploredRLE: [], pins: [], drawings: [], settings: {},
    tokens: [token("pc-1", { name: "Herói", image: IMG, representation: { kind: "image", scale: 1.2 } })],
  }));
  gm.app.bootstrap();
  if (gm.app.runtime.map && !gm.app.runtime.mapLoaded) gm.app.runtime.map.fire("load");
  gm.app.tokens.openTokenDialog(gm.app.state.tokens[0]);
  const slider = gm.doc.getElementById("tk-scale");
  assert.equal(Number(slider.value), 1.2); // slider nasce na escala gravada
  slider.value = "3";
  slider.fire("input");
  assert.equal(gm.app.runtime.tokenMarkers.get("pc-1").el.style["--tk-scale"], 3);
  gm.doc.getElementById("dlg-token").fire("close");
  assert.equal(gm.app.runtime.tokenMarkers.get("pc-1").el.style["--tk-scale"], 1.2);
  assert.equal(gm.app.state.tokens[0].representation.scale, 1.2);
});

test("PR43 HTML/CSS: slider de escala no diálogo e recorte com sombra no mapa", () => {
  const html = readFileSync(new URL("../mapa3d.html", import.meta.url), "utf8");
  assert.match(html, /id="tk-scale" type="range" min="0\.4" max="3"/);
  assert.match(html, /id="tk-scale-val"/);
  assert.match(html, /accept="image\/png,image\/webp/);
  const css = readFileSync(new URL("../mapa3d.css", import.meta.url), "utf8");
  assert.match(css, /\.tk\.has-image \.tk-figure \{[^}]*--tk-scale/);
  assert.match(css, /\.tk-shadow \{[^}]*radial-gradient\(ellipse/);
  assert.match(css, /\.tk-scale-row input\[type="range"\] \{[^}]*min-height: 44px/);
});
