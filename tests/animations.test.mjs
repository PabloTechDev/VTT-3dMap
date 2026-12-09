/**
 * Xandre — tests/animations.test.mjs
 * PR 13 (Painel / portal — identidade visual do XPRPG, reconstruída)
 *
 * Testes Node, sem dependências, de `src/portal/animations.js`:
 * navbar que encolhe ao rolar, tema claro/escuro persistido,
 * menu mobile, estrelas cadentes (WAAPI e fallback CSS),
 * reveal-on-scroll (com e sem IntersectionObserver) e o
 * `destroy()`. O DOM é o `FakeDocument`/`FakeEl`/`FakeWindow`
 * dos PRs anteriores, com `querySelectorAll` sobrescrito
 * por teste para devolver os elementos de cada cenário.
 * Nada disto vai para o jogo — só para os testes.
 */

"use strict";

import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeDocument, FakeEl, FakeWindow } from "./fakes.mjs";
import { createMemoryStorage } from "../src/core/store.js";
import {
  createAnimations,
  THEME_KEY,
  SCROLL_THRESHOLD,
  STAR_INTERVAL_MS,
} from "../src/portal/animations.js";
import { createPortalApp } from "../src/portal/main.js";

class FakeObserver {
  constructor(cb, opts) {
    this.cb = cb;
    this.opts = opts;
    this.observed = [];
    this.unobserved = [];
    this.disconnected = 0;
  }
  observe(el) { this.observed.push(el); }
  unobserve(el) { this.unobserved.push(el); }
  disconnect() { this.disconnected++; }
  fire(entries) { this.cb(entries); }
}

function makeAnim({ observer = FakeObserver, storage = null, docOverrides = {} } = {}) {
  const doc = new FakeDocument();
  const win = new FakeWindow();
  win.scrollY = 0;
  const timers = [];
  const intervals = [];
  const cleared = [];
  const anim = createAnimations({
    document: doc,
    window: win,
    storage: storage ?? createMemoryStorage(),
    IntersectionObserver: observer,
    setTimeout: (fn, ms) => { timers.push([fn, ms]); return timers.length; },
    setInterval: (fn, ms) => { intervals.push([fn, ms]); return intervals.length; },
    clearInterval: (id) => { cleared.push(id); },
    random: () => 0.5,
  });
  return { anim, doc, win, timers, intervals, cleared, ...docOverrides };
}

test("navbar: sem scroll não tem .scrolled; acima de 50px tem; voltando some", () => {
  const { anim, doc, win } = makeAnim();
  const nav = doc.getElementById("navbar");
  anim.init();
  assert.equal(nav.classList.contains("scrolled"), false);
  win.scrollY = SCROLL_THRESHOLD + 10;
  win.fire("scroll");
  assert.equal(nav.classList.contains("scrolled"), true);
  win.scrollY = 0;
  win.fire("scroll");
  assert.equal(nav.classList.contains("scrolled"), false);
  anim.destroy();
});

test("navbar: o listener de scroll é registrado no init e removido no destroy", () => {
  const { anim, win } = makeAnim();
  assert.equal((win.listeners.scroll || []).length, 0);
  anim.init();
  assert.equal(win.listeners.scroll.length, 1);
  anim.destroy();
  assert.equal((win.listeners.scroll || []).length, 0);
});

test("tema: padrão é claro; o toggle alterna e persiste; init lê o salvo", () => {
  const storage = createMemoryStorage();
  const { anim, doc } = makeAnim({ storage });
  const moon = new FakeEl();
  moon.dataset.themeIcon = "moon";
  const sun = new FakeEl();
  sun.dataset.themeIcon = "sun";
  const toggle = new FakeEl();
  doc.querySelectorAll = (sel) => {
    if (sel === "[data-theme-toggle]") return [toggle];
    if (sel === "[data-theme-icon]") return [moon, sun];
    return [];
  };
  anim.init();
  assert.equal(anim.getTheme(), "light");
  assert.equal(doc.body.classList.contains("dark-mode"), false);
  assert.equal(moon.classList.contains("hidden"), false);
  assert.equal(sun.classList.contains("hidden"), true);
  toggle.fire("click", {});
  assert.equal(anim.getTheme(), "dark");
  assert.equal(doc.body.classList.contains("dark-mode"), true);
  assert.equal(storage.getItem(THEME_KEY), "dark");
  assert.equal(moon.classList.contains("hidden"), true);
  assert.equal(sun.classList.contains("hidden"), false);
  toggle.fire("click", {});
  assert.equal(anim.getTheme(), "light");
  assert.equal(storage.getItem(THEME_KEY), "light");
  anim.destroy();

  // init com o tema escuro salvo aplica o escuro na hora
  storage.setItem(THEME_KEY, "dark");
  const second = makeAnim({ storage });
  second.anim.init();
  assert.equal(second.anim.getTheme(), "dark");
  assert.equal(second.doc.body.classList.contains("dark-mode"), true);
  second.anim.destroy();
});

test("tema: applyTheme/toggleTheme funcionam sem documento e sem storage", () => {
  const anim = createAnimations({ document: null, window: null, storage: null, IntersectionObserver: null });
  anim.init();
  assert.equal(anim.getTheme(), "light");
  assert.equal(anim.toggleTheme(), "dark");
  assert.equal(anim.applyTheme("claro"), "light");
  anim.destroy();
});

test("menu mobile: o toggle abre e fecha; link e clique fora fecham", () => {
  const { anim, doc } = makeAnim();
  const nav = doc.getElementById("navbar");
  const toggle = doc.getElementById("mobile-menu-toggle");
  const link = new FakeEl("a");
  doc.querySelectorAll = (sel) => (sel === ".nav-links a" ? [link] : []);
  anim.init();
  assert.equal(nav.classList.contains("menu-open"), false);
  toggle.fire("click", {});
  assert.equal(nav.classList.contains("menu-open"), true);
  toggle.fire("click", {});
  assert.equal(nav.classList.contains("menu-open"), false);
  toggle.fire("click", {});
  link.fire("click", {});
  assert.equal(nav.classList.contains("menu-open"), false);
  toggle.fire("click", {});
  const outside = new FakeEl("main");
  outside.closest = () => null;
  doc.listeners.click[0]({ target: outside });
  assert.equal(nav.classList.contains("menu-open"), false);
  anim.destroy();
});

test("reveal: com observer, observa e revela só quem entra na viewport", () => {
  const { anim, doc } = makeAnim();
  const el1 = new FakeEl("article");
  const el2 = new FakeEl("article");
  doc.querySelectorAll = (sel) => (sel === "[data-reveal]" ? [el1, el2] : []);
  let observer = null;
  const capturing = class extends FakeObserver {
    constructor(cb, opts) { super(cb, opts); observer = this; }
  };
  const anim2 = createAnimations({
    document: doc,
    window: new FakeWindow(),
    storage: createMemoryStorage(),
    IntersectionObserver: capturing,
    setTimeout: (fn) => { fn(); return 0; },
  });
  void anim;
  anim2.init();
  assert.deepEqual(observer.observed, [el1, el2]);
  assert.equal(el1.classList.contains("is-visible"), false);
  observer.fire([{ target: el1, isIntersecting: true }]);
  assert.equal(el1.classList.contains("is-visible"), true);
  assert.deepEqual(observer.unobserved, [el1]);
  assert.equal(el2.classList.contains("is-visible"), false);
  observer.fire([{ target: el2, isIntersecting: false }]);
  assert.equal(el2.classList.contains("is-visible"), false);
  anim2.destroy();
  assert.equal(observer.disconnected, 1);
});

test("reveal: sem IntersectionObserver, tudo aparece na hora (fallback)", () => {
  const { anim, doc } = makeAnim({ observer: null });
  const el1 = new FakeEl("article");
  const el2 = new FakeEl("article");
  doc.querySelectorAll = (sel) => (sel === "[data-reveal]" ? [el1, el2] : []);
  anim.init();
  assert.equal(el1.classList.contains("is-visible"), true);
  assert.equal(el2.classList.contains("is-visible"), true);
  anim.destroy();
});

test("estrelas: no escuro, nasce uma estrela a cada 300 ms (fallback CSS)", () => {
  const { anim, doc, timers, intervals } = makeAnim();
  const container = doc.getElementById("star-container");
  anim.applyTheme("dark");
  assert.equal(intervals.length, 1);
  assert.equal(intervals[0][1], STAR_INTERVAL_MS);
  const star = intervals[0][0]();
  assert.ok(star);
  assert.equal(star.className, "shooting-star");
  assert.equal(star.style.left, "50%");
  assert.equal(star.style.top, "50%");
  assert.equal(container.children.length, 1);
  assert.equal(timers.length, 1);
  assert.equal(timers[0][1], 3000);
  timers[0][0]();
  assert.equal(star.removed, true);
  anim.destroy();
});

test("estrelas: com Web Animations API, usa animate e remove no onfinish", () => {
  const animObjs = [];
  const origAnimate = FakeEl.prototype.animate;
  FakeEl.prototype.animate = function (frames, opts) {
    const animObj = { frames, opts, onfinish: null };
    animObjs.push(animObj);
    return animObj;
  };
  try {
    const { anim, doc, intervals } = makeAnim();
    const container = doc.getElementById("star-container");
    anim.applyTheme("dark");
    const star = intervals[0][0]();
    assert.equal(animObjs.length, 1);
    assert.equal(animObjs[0].opts.duration, 3000); // random() = 0.5 → 2000 + 1000
    assert.equal(animObjs[0].opts.easing, "ease-out");
    assert.equal(animObjs[0].frames.length, 3);
    assert.equal(container.children.length, 1);
    assert.equal(star.removed, false);
    animObjs[0].onfinish();
    assert.equal(star.removed, true);
    anim.destroy();
  } finally {
    if (origAnimate === undefined) delete FakeEl.prototype.animate;
    else FakeEl.prototype.animate = origAnimate;
  }
});

test("estrelas: no claro, o intervalo para; destroy limpa tudo", () => {
  const { anim, cleared } = makeAnim();
  anim.applyTheme("dark");
  assert.notEqual(anim.starTimer, null);
  anim.applyTheme("light");
  assert.equal(anim.starTimer, null);
  assert.equal(cleared.length, 1);
  anim.destroy();
});

test("portal main: createPortalApp monta as animações e o bootstrap as inicia", async () => {
  const doc = new FakeDocument();
  const win = new FakeWindow();
  win.location = { href: "http://localhost/" };
  const storage = createMemoryStorage();
  const app = createPortalApp({
    document: doc,
    window: win,
    location: win.location,
    storage,
    setTimeout: (fn) => { fn(); return 0; },
    registerDomContentLoaded: false,
  });
  assert.ok(app.animations);
  assert.equal(typeof app.animations.init, "function");
  app.bootstrap();
  assert.equal(app.animations.getTheme(), "light");
  assert.equal(doc.getElementById("navbar").classList.contains("scrolled"), false);
  app.animations.destroy();
});
