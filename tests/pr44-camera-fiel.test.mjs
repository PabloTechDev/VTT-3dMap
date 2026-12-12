/**
 * Xandre — tests/pr44-camera-fiel.test.mjs
 * PR 44 (Câmera do celular fiel à tela)
 *
 * O bug: `captureScene` redesenhava cada token como círculo
 * colorido e recortava a imagem dentro dele (arc+clip+
 * drawImage quadrado) — o recorte em pé do PR 43 saía achatado
 * na foto, sem nome e sem sombra. Estes testes provam a foto
 * nova: figura em pé com transparência no retângulo real do
 * elemento (contain, pés embaixo, sem clip circular), sombra
 * elíptica, base, rótulo, inicial de quem não tem imagem,
 * oculto fora (FOV/veículo), ordem pela posição vertical,
 * recorte nas bordas, pins e fichinhas de ocupante — e a
 * FIAÇÃO REAL pelo `createApp`/`main.js`: o celular montado
 * pelo app captura os marcadores que o próprio app criou
 * (token, pin e badge de veículo), sem fake injetando a
 * conexão sob teste. Os fakes aqui só emulam o que o navegador
 * faria (layout via getBoundingClientRect, imagem decodificada,
 * canvas 2D gravando operações, MapLibre anexando o badge ao
 * contêiner do mapa).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { createPhone } from "../src/phone/phone.js";
import { createApp } from "../src/main.js";
import { createMemoryStorage } from "../src/core/store.js";
import { FakeDocument, FakeWindow, FakeBroadcastChannel, FakeMapLibre, FakeMarker, token } from "./fakes.mjs";

const IMG = "data:image/png;base64,iVBORw0KGgo=";

// ---------------------------------------------------------------------------
// Fakes de canvas/DOM que gravam o desenho
// ---------------------------------------------------------------------------

class RecCtx {
  constructor() {
    this.ops = [];
    this.globalAlpha = 1;
    this.shadowColor = "";
    this.shadowBlur = 0;
    this.shadowOffsetY = 0;
  }
  save() { this.ops.push({ op: "save" }); }
  restore() { this.ops.push({ op: "restore" }); }
  beginPath() { this.ops.push({ op: "beginPath" }); }
  closePath() { this.ops.push({ op: "closePath" }); }
  moveTo(x, y) { this.ops.push({ op: "moveTo", x, y }); }
  lineTo(x, y) { this.ops.push({ op: "lineTo", x, y }); }
  arc(x, y, r) { this.ops.push({ op: "arc", x, y, r }); }
  ellipse(x, y, rx, ry) { this.ops.push({ op: "ellipse", x, y, rx, ry }); }
  roundRect(x, y, w, h, r) { this.ops.push({ op: "roundRect", x, y, w, h, r }); }
  translate(x, y) { this.ops.push({ op: "translate", x, y }); }
  scale(x, y) { this.ops.push({ op: "scale", x, y }); }
  clip() { this.ops.push({ op: "clip" }); }
  fill() { this.ops.push({ op: "fill", style: this.fillStyle, alpha: this.globalAlpha }); }
  stroke() { this.ops.push({ op: "stroke", style: this.strokeStyle, lineWidth: this.lineWidth }); }
  drawImage(img, ...args) { this.ops.push({ op: "drawImage", img, args }); }
  fillText(text, x, y) { this.ops.push({ op: "fillText", text, x, y, style: this.fillStyle, font: this.font }); }
  measureText(text) { return { width: String(text).length * 6 }; }
  createRadialGradient() {
    const stops = [];
    this.ops.push({ op: "gradient", stops });
    return { addColorStop: (at, color) => stops.push([at, color]) };
  }
}

class RecCanvas {
  constructor(width = 800, height = 600) {
    this.width = width;
    this.height = height;
    this.ctx = new RecCtx();
    this.encoded = null;
  }
  getContext() { return this.ctx; }
  toDataURL(type, quality) {
    this.encoded = { type, quality, width: this.width, height: this.height };
    return "data:image/jpeg;base64,fake";
  }
  getBoundingClientRect() { return { left: 0, top: 0, width: this.width, height: this.height }; }
}

function el(className, rect, over = {}) {
  const node = {
    className,
    tagName: (over.tagName || "DIV").toUpperCase(),
    style: over.style || {},
    dataset: over.dataset || {},
    hidden: !!over.hidden,
    textContent: over.textContent || "",
    children: over.children || [],
    getBoundingClientRect: () => ({ left: rect[0], top: rect[1], width: rect[2], height: rect[3] }),
    querySelector(sel) {
      const want = sel.startsWith(".") ? sel.slice(1) : null;
      const walk = (n) => {
        for (const c of n.children || []) {
          if (want ? String(c.className).split(/\s+/).includes(want) : c.tagName === sel.toUpperCase()) return c;
          const deep = walk(c);
          if (deep) return deep;
        }
        return null;
      };
      return walk(this);
    },
    querySelectorAll(sel) {
      const want = sel.startsWith(".") ? sel.slice(1) : null;
      const out = [];
      const walk = (n) => {
        for (const c of n.children || []) {
          if (want && String(c.className).split(/\s+/).includes(want)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
  };
  return node;
}

function imgEl(naturalWidth, naturalHeight, src = IMG) {
  return { tagName: "IMG", className: "", complete: true, naturalWidth, naturalHeight, src, children: [] };
}

/** Elemento de token como o tokens.js monta: rótulo, figura, sombra?, base. */
function tokenEl({ name, x, y, figureW = 60, figureH = 90, image = null, display = "flex" }) {
  const label = el("tk-label", [x, y - 20, figureW, 16], { textContent: name });
  const figure = el("tk-figure", [x, y, figureW, figureH], {
    children: image
      ? [imgEl(image[0], image[1], image[2] || IMG)]
      : [el("tk-initial", [x + figureW / 2 - 22, y + figureH - 44, 44, 44], { textContent: name[0] })],
  });
  const kids = [label, figure];
  if (image) kids.push(el("tk-shadow", [x + 2, y + figureH - 6, figureW - 4, 14]));
  kids.push(el("tk-base", [x, y + figureH + 2, figureW, 18]));
  return el(image ? "tk has-image" : "tk", [x, y - 20, figureW, figureH + 40], {
    children: kids,
    style: { display, opacity: "1" },
  });
}

function makeCapture({ tokens = [], markers = [], pins = [], pinMarkers = [], badges = [], env = null, win = {} } = {}) {
  const mapCanvas = new RecCanvas(800, 600);
  const container = el("", [0, 0, 800, 600], { children: badges });
  const canvases = [];
  const phone = createPhone({
    state: { tokens, pins },
    runtime: {
      tokenMarkers: new Map(markers),
      pinMarkers: new Map(pinMarkers),
      map: { getCanvas: () => mapCanvas, getContainer: () => container },
    },
    env,
    hooks: {
      document: { getElementById: () => container, createElement: () => new RecCanvas() },
      window: win,
      getEl: () => ({ classList: { remove() {}, add() {}, contains: () => false }, offsetWidth: 10 }),
      createCanvas: () => {
        const c = new RecCanvas();
        canvases.push(c);
        return c;
      },
      setTimeout: () => 0,
      cloud: env ? { number: "11999998888", uid: "me", savePhone() {} } : null,
    },
    storage: createMemoryStorage(),
  });
  return { phone, canvases, mapCanvas, container };
}

const draws = (ctx) => ctx.ops.filter((o) => o.op === "drawImage");
const texts = (ctx) => ctx.ops.filter((o) => o.op === "fillText").map((o) => o.text);

// ---------------------------------------------------------------------------
// Token-imagem: em pé, sem clip circular, com sombra/base/rótulo
// ---------------------------------------------------------------------------

test("PR44 token-imagem: recorte em pé no retângulo real, SEM clip circular, com sombra, base e nome", () => {
  const joao = { id: "joao", name: "João", color: "#3a7bd5", image: IMG };
  const { phone, canvases } = makeCapture({
    tokens: [joao],
    // Figura 60×90 em (100,100); arte 200×400 (retrato) —
    // contain: escala 90/400=0,225 → 45×90, pés embaixo.
    markers: [["joao", { el: tokenEl({ name: "João", x: 100, y: 100, image: [200, 400] }) }]],
  });
  const data = phone.captureScene();
  assert.ok(data.startsWith("data:image/jpeg"));
  const ctx = canvases[0].ctx;
  // 1º drawImage é o canvas do mapa; o 2º é o personagem.
  assert.equal(draws(ctx).length, 2);
  assert.deepEqual(draws(ctx)[1].args, [107.5, 100, 45, 90]);
  assert.equal(ctx.ops.filter((o) => o.op === "clip").length, 0, "nada de recorte circular");
  // Sombra elíptica (gradiente radial) + base elíptica.
  assert.ok(ctx.ops.some((o) => o.op === "gradient"), "sombra com gradiente");
  assert.ok(ctx.ops.some((o) => o.op === "ellipse"), "base elíptica");
  assert.ok(texts(ctx).includes("João"), "rótulo de nome na foto");
});

test("PR44 escala do PR 43: figura maior na tela vira figura maior na foto (retângulo manda)", () => {
  const joao = { id: "joao", name: "João", color: "#3a7bd5", image: IMG };
  const { phone, canvases } = makeCapture({
    tokens: [joao],
    markers: [["joao", { el: tokenEl({ name: "João", x: 100, y: 60, figureW: 120, figureH: 180, image: [200, 400] }) }]],
  });
  phone.captureScene();
  // contain em 120×180: escala 0,45 → 90×180.
  assert.deepEqual(draws(canvases[0].ctx)[1].args, [115, 60, 90, 180]);
});

test("PR44 token sem imagem: círculo de inicial como na tela, com nome e base", () => {
  const morgana = { id: "morgana", name: "Morgana", color: "#8f63d9", image: "" };
  const { phone, canvases } = makeCapture({
    tokens: [morgana],
    markers: [["morgana", { el: tokenEl({ name: "Morgana", x: 200, y: 150 }) }]],
  });
  phone.captureScene();
  const ctx = canvases[0].ctx;
  assert.equal(draws(ctx).length, 1, "só o canvas do mapa");
  assert.ok(ctx.ops.some((o) => o.op === "arc" && o.r === 22), "círculo da inicial no tamanho da tela");
  assert.ok(ctx.ops.some((o) => o.op === "fill" && o.style === "#8f63d9"), "cor do token");
  assert.ok(texts(ctx).includes("M"), "inicial");
  assert.ok(texts(ctx).includes("Morgana"), "rótulo");
  assert.ok(ctx.ops.some((o) => o.op === "ellipse"), "base");
});

test("PR44 oculto fora da foto: display none (FOV/veículo/interior) não desenha nada", () => {
  const enemy = { id: "enemy", name: "Inimigo", color: "#b83a4b", image: IMG };
  const { phone, canvases } = makeCapture({
    tokens: [enemy],
    markers: [["enemy", { el: tokenEl({ name: "Inimigo", x: 100, y: 100, image: [200, 400], display: "none" }) }]],
  });
  phone.captureScene();
  const ctx = canvases[0].ctx;
  assert.equal(draws(ctx).length, 1);
  assert.deepEqual(texts(ctx), []);
});

test("PR44 ordem vertical: quem está mais embaixo na tela desenha por cima", () => {
  const a = { id: "a", name: "Atrás", color: "#111111", image: IMG };
  const b = { id: "b", name: "Frente", color: "#222222", image: IMG };
  const { phone, canvases } = makeCapture({
    tokens: [b, a], // ordem de inserção invertida de propósito
    markers: [
      ["b", { el: tokenEl({ name: "Frente", x: 110, y: 220, image: [200, 400] }) }],
      ["a", { el: tokenEl({ name: "Atrás", x: 100, y: 100, image: [200, 400] }) }],
    ],
  });
  phone.captureScene();
  const names = texts(canvases[0].ctx).filter((t) => t === "Atrás" || t === "Frente");
  assert.deepEqual(names, ["Atrás", "Frente"], "frente por último = por cima");
});

test("PR44 bordas: token meio fora da foto é desenhado recortado; totalmente fora, não", () => {
  const joao = { id: "joao", name: "João", color: "#3a7bd5", image: IMG };
  const longe = { id: "longe", name: "Longe", color: "#000000", image: IMG };
  const { phone, canvases } = makeCapture({
    tokens: [joao, longe],
    markers: [
      ["joao", { el: tokenEl({ name: "João", x: -40, y: 100, image: [200, 400] }) }],
      ["longe", { el: tokenEl({ name: "Longe", x: 900, y: 100, image: [200, 400] }) }],
    ],
  });
  phone.captureScene();
  const ctx = canvases[0].ctx;
  assert.equal(draws(ctx).length, 2, "só o meio-fora entra (canvas recorta)");
  assert.ok(draws(ctx)[1].args[0] < 0, "desenha com x negativo, recortado pela borda");
  assert.ok(!texts(ctx).includes("Longe"));
});

test("PR44 imagem https/não decodificada não mancha nem derruba a foto (sombra/base/nome ficam)", () => {
  const joao = { id: "joao", name: "João", color: "#3a7bd5", image: "https://exemplo.com/joao.png" };
  const { phone, canvases } = makeCapture({
    tokens: [joao],
    markers: [["joao", { el: tokenEl({ name: "João", x: 100, y: 100, image: [200, 400, "https://exemplo.com/joao.png"] }) }]],
  });
  assert.doesNotThrow(() => phone.captureScene());
  const ctx = canvases[0].ctx;
  assert.equal(draws(ctx).length, 1, "https de outra origem não é desenhada (taint)");
  assert.ok(texts(ctx).includes("João"));
  assert.ok(ctx.ops.some((o) => o.op === "ellipse"));
});

// ---------------------------------------------------------------------------
// Pins e fichinhas de ocupante
// ---------------------------------------------------------------------------

test("PR44 pin visível entra na foto (pílula, cor e nome); pin oculto fica fora", () => {
  const pin = { id: "pin-1", name: "Residência", color: "#d9ab3a" };
  const segredo = { id: "pin-2", name: "Segredo do mestre", color: "#ff0000" };
  const { phone, canvases } = makeCapture({
    pins: [pin, segredo],
    pinMarkers: [
      ["pin-1", { el: el("pin", [300, 200, 110, 24], { style: { display: "flex" } }) }],
      ["pin-2", { el: el("pin", [300, 300, 140, 24], { style: { display: "none" } }) }],
    ],
  });
  phone.captureScene();
  const ctx = canvases[0].ctx;
  assert.ok(texts(ctx).includes("Residência"));
  assert.ok(!texts(ctx).includes("Segredo do mestre"));
  assert.ok(ctx.ops.some((o) => o.op === "stroke" && o.style === "#d9ab3a"), "borda na cor do pin");
});

test("PR44 ocupante de veículo fechado/portal: fichinha de inicial na foto, token em pé fora", () => {
  const bia = { id: "bia", name: "Bia", color: "#2e9e5b", image: IMG };
  const badge = el("car-badge", [400, 180, 34, 34], {
    style: { display: "flex" },
    children: [el("cb-chip", [406, 186, 22, 22], { dataset: { tk: "bia" }, textContent: "B" })],
  });
  const { phone, canvases } = makeCapture({
    tokens: [bia],
    // Marcador grande oculto (dentro do carro), como o tokens.js faz.
    markers: [["bia", { el: tokenEl({ name: "Bia", x: 400, y: 200, image: [200, 400], display: "none" }) }]],
    badges: [badge],
  });
  phone.captureScene();
  const ctx = canvases[0].ctx;
  assert.equal(draws(ctx).length, 1, "personagem em pé NÃO aparece dentro do carro");
  assert.ok(texts(ctx).includes("B"), "inicial na fichinha");
  assert.ok(!texts(ctx).includes("Bia"), "sem rótulo do marcador oculto");
  assert.ok(ctx.ops.some((o) => o.op === "roundRect"), "pílula do badge");
});

test("PR44 ocupante de bicicleta: recorte inteiro dentro do círculo da fichinha (clip fiel à tela)", () => {
  const bia = { id: "bia", name: "Bia", color: "#2e9e5b", image: IMG };
  const badge = el("car-badge", [400, 180, 40, 40], {
    style: { display: "flex" },
    children: [el("cb-chip has-img", [406, 186, 28, 28], { dataset: { tk: "bia" } })],
  });
  const { phone, canvases } = makeCapture({
    tokens: [bia],
    markers: [["bia", { el: tokenEl({ name: "Bia", x: 400, y: 200, image: [200, 400], display: "none" }) }]],
    badges: [badge],
  });
  phone.captureScene();
  const ctx = canvases[0].ctx;
  assert.equal(draws(ctx).length, 2, "mapa + recorte no chip");
  // contain em 28×28 de arte 200×400 → 14×28, pés embaixo.
  assert.deepEqual(draws(ctx)[1].args.map((v) => Math.round(v * 100) / 100), [413, 186, 14, 28]);
  assert.equal(ctx.ops.filter((o) => o.op === "clip").length, 1, "clip só no círculo do chip, como na tela");
});

test("PR44 tema: color-mix resolvido como color(srgb…) vira rgba() que o canvas aceita", () => {
  const joao = { id: "joao", name: "João", color: "#3a7bd5", image: IMG };
  const { phone, canvases } = makeCapture({
    tokens: [joao],
    markers: [["joao", { el: tokenEl({ name: "João", x: 100, y: 100, image: [200, 400] }) }]],
    win: {
      getComputedStyle: () => ({
        display: "flex", visibility: "visible", opacity: "1",
        backgroundColor: "color(srgb 0.0705882 0.0705882 0.0705882 / 0.92)",
        color: "rgb(245, 245, 245)", borderTopColor: "rgb(58, 123, 213)",
        fontSize: "11px", fontWeight: "600",
      }),
    },
  });
  phone.captureScene();
  const ctx = canvases[0].ctx;
  assert.ok(
    ctx.ops.some((o) => o.op === "fill" && o.style === "rgba(18, 18, 18, 0.92)"),
    "fundo da pílula convertido (tema escuro), não ignorado pelo canvas",
  );
  const label = ctx.ops.find((o) => o.op === "fillText" && o.text === "João");
  assert.equal(label.style, "rgb(245, 245, 245)");
});

// ---------------------------------------------------------------------------
// Limites da foto intactos
// ---------------------------------------------------------------------------

test("PR44 limites intactos: online 520px q0.6, local 960 q0.78, galeria com teto", () => {
  const local = makeCapture();
  local.phone.captureScene();
  assert.deepEqual(local.canvases[0].encoded, { type: "image/jpeg", quality: 0.78, width: 800, height: 600 });
  const online = makeCapture({ env: { playersMode: true, playersOnline: true } });
  for (let i = 0; i < 8; i++) online.phone.phoneShoot();
  assert.equal(online.phone.phone.data.gallery.length, 6, "teto online da galeria");
  assert.equal(online.canvases[0].encoded.width, 520);
  assert.equal(online.canvases[0].encoded.quality, 0.6);
});

// ---------------------------------------------------------------------------
// Fiação real: createApp/main.js monta tudo, celular captura a cena
// ---------------------------------------------------------------------------

test("PR44 fiação real: app montado captura token-imagem, pin e fichinha criados pelo próprio app", () => {
  FakeBroadcastChannel.reset();
  const doc = new FakeDocument();
  const canvases = [];
  const realCreate = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    if (tag === "canvas") {
      const c = new RecCanvas();
      canvases.push(c);
      return c;
    }
    return realCreate(tag);
  };
  const storage = createMemoryStorage();
  const app = createApp({
    document: doc,
    window: new FakeWindow(),
    location: { href: "http://localhost/mapa3d.html", search: "" },
    storage,
    search: "",
    mapLib: FakeMapLibre,
    createMarker: (el2, opts) => new FakeMarker(el2, opts),
    BroadcastChannel: FakeBroadcastChannel,
    setInterval: () => 0,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    registerDomContentLoaded: false,
  });
  storage.setItem(app.store.storageKey, JSON.stringify({
    version: 3, exploredRLE: [], settings: {},
    pins: [{ id: "pin-residencia", name: "Residência", desc: "", icon: "pin", color: "#d9ab3a", coords: [-46.62, -23.6575], gmOnly: false }],
    drawings: [{ id: "car-1", type: "car", cx: -46.62, cy: -23.6575, hx: 2.3, hy: 1, rot: 0, height: 1.8, color: "#b83a4b" }],
    tokens: [
      token("joao", { name: "João", color: "#3a7bd5", col: 12, row: 10, image: IMG, representation: { kind: "image", scale: 1.5 } }),
      token("bia", { name: "Bia", color: "#2e9e5b", col: 14, row: 10, inCar: "car-1" }),
    ],
  }));
  app.bootstrap();
  if (app.runtime.map && !app.runtime.mapLoaded) app.runtime.map.fire("load");
  app.vehicles.syncCarBadges();

  // O app criou os marcadores de verdade.
  const joaoEntry = app.runtime.tokenMarkers.get("joao");
  assert.ok(joaoEntry, "marcador do João criado pelo app");
  assert.ok(joaoEntry.el.className.includes("has-image"));
  const biaEntry = app.runtime.tokenMarkers.get("bia");
  assert.equal(biaEntry.el.style.display, "none", "ocupante oculta em pé");
  const badge = app.vehicles._debug.carBadges.get("car-1");
  assert.ok(badge, "badge de ocupantes criado pelo app");
  assert.match(badge.el.innerHTML, /data-tk="bia"/);
  const pinEntry = app.runtime.pinMarkers.get("pin-residencia");
  assert.ok(pinEntry, "marcador do pin criado pelo app");

  // Emulação do navegador (só isto): layout dos elementos,
  // imagem decodificada, canvas do MapLibre e o badge anexado
  // ao contêiner do mapa com a fichinha já parseada.
  const setRect = (node, rect) => { node.getBoundingClientRect = () => ({ left: rect[0], top: rect[1], width: rect[2], height: rect[3] }); };
  const byClass = (node, cls) => (node.children || []).find((c) => String(c.className).split(/\s+/).includes(cls));
  setRect(byClass(joaoEntry.el, "tk-label"), [100, 80, 60, 16]);
  const figure = byClass(joaoEntry.el, "tk-figure");
  setRect(figure, [100, 100, 60, 90]);
  const img = figure.children.find((c) => c.tagName === "IMG");
  img.complete = true;
  img.naturalWidth = 200;
  img.naturalHeight = 400;
  setRect(byClass(joaoEntry.el, "tk-shadow"), [102, 184, 56, 14]);
  setRect(byClass(joaoEntry.el, "tk-base"), [100, 192, 60, 18]);
  setRect(pinEntry.el, [300, 200, 110, 24]);
  pinEntry.el.style.display = "flex";
  setRect(badge.el, [400, 180, 34, 34]);
  const chip = realCreate("button");
  chip.className = "cb-chip";
  chip.dataset.tk = "bia";
  chip.textContent = "B";
  setRect(chip, [406, 186, 22, 22]);
  badge.el.children = [chip];
  const mapEl = doc.getElementById("map");
  mapEl.children = [badge.el];
  app.runtime.map.getCanvas = () => new RecCanvas(800, 600);
  app.runtime.map.getContainer = () => mapEl;

  const data = app.phone.captureScene();
  assert.ok(data.startsWith("data:image/jpeg"));
  const ctx = canvases.at(-1).ctx;
  assert.equal(draws(ctx).length, 2, "mapa + João em pé (Bia não entra em pé)");
  assert.deepEqual(draws(ctx)[1].args, [107.5, 100, 45, 90], "recorte inteiro, sem achatar");
  assert.equal(ctx.ops.filter((o) => o.op === "clip").length, 0);
  assert.ok(texts(ctx).includes("João"), "rótulo do João");
  assert.ok(texts(ctx).includes("Residência"), "pin na foto");
  assert.ok(texts(ctx).includes("B"), "fichinha da ocupante");
  assert.ok(!texts(ctx).includes("Bia"), "sem rótulo da ocupante oculta");
});
