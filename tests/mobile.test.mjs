/**
 * Xandre — tests/mobile.test.mjs
 * PR 15 (Frente B — auditoria e correção mobile-first / desktop)
 *
 * Teste estático, sem dependências e sem navegador: lê o
 * `mapa3d.css`, o `styles/portal.css`, o `index.html` e o
 * `mapa3d.html` da árvore combinada e prova que o delta
 * mobile-first fecha:
 * (a) os pontos de quebra existem (767px no mapa — alinhado ao
 *     `state.js`, que abre a sidebar só com `innerWidth >= 768` —,
 *     480px no portal, e os antigos 760px/900px/768px intactos);
 * (b) as regras de toque mínimo de 44px existem (botão da sidebar,
 *     toolbar, botões, hambúrguer, fechar do modal, abas);
 * (c) a safe-area (`env(safe-area-inset-*)`) está nas peças fixas
 *     dos dois CSS e o `viewport-fit=cover` está nos dois HTMLs;
 * (d) não há rolagem horizontal em mobile (`overflow-x: hidden`
 *     no mapa e no portal);
 * (e) os ids do drawer mobile existem nos HTMLs e são os mesmos
 *     que os módulos acessam (`sb-scrim`, `btn-sidebar-close`,
 *     `mobile-menu-toggle`);
 * (f) as correções pontuais da auditoria estão no CSS (gizmo e
 *     celular com toque, diálogos em uma coluna, fonte 16px nos
 *     inputs contra o zoom do iOS, seletor do rastreador de
 *     iniciativa corrigido, rótulo da toolbar escondido no mobile,
 *     celular do jogador em telas baixas, sidebar mais larga no
 *     desktop);
 * (g) nenhum id acessado pelos módulos tocados neste PR falta nos
 *     HTMLs.
 *
 * Os caminhos são resolvidos a partir deste arquivo: na raiz do
 * repo ficam `mapa3d.html`, `mapa3d.css`, `index.html` e `styles/`.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAP_CSS = readFileSync(path.join(ROOT, "mapa3d.css"), "utf-8");
const PORTAL_CSS = readFileSync(path.join(ROOT, "styles", "portal.css"), "utf-8");
const MAP_HTML = readFileSync(path.join(ROOT, "mapa3d.html"), "utf-8");
const PORTAL_HTML = readFileSync(path.join(ROOT, "index.html"), "utf-8");
const EVENTS = readFileSync(path.join(ROOT, "src", "ui", "events.js"), "utf-8");
const STATUS = readFileSync(path.join(ROOT, "src", "ui", "status.js"), "utf-8");
const ANIMATIONS = readFileSync(path.join(ROOT, "src", "portal", "animations.js"), "utf-8");

/** Junta o conteúdo de todos os blocos `@media (<query>) { ... }`. */
function mediaBlocks(css, query) {
  const needle = `@media (${query}) {`;
  const out = [];
  let from = 0;
  for (;;) {
    const start = css.indexOf(needle, from);
    if (start < 0) break;
    let depth = 0;
    let i = start + needle.length - 1; // no `{` de abertura
    for (; i < css.length; i++) {
      if (css[i] === "{") depth += 1;
      else if (css[i] === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    out.push(css.slice(start, i + 1));
    from = i + 1;
  }
  return out.join("\n");
}

// --- (a) pontos de quebra ---
test("mapa3d.css tem o ponto de quebra mobile de 767px e mantém 760px/900px", () => {
  assert.ok(MAP_CSS.includes("@media (max-width: 767px)"), "falta o bloco 767px");
  assert.ok(MAP_CSS.includes("@media (max-width: 760px)"), "o bloco 760px sumiu");
  assert.ok(MAP_CSS.includes("@media (max-width: 900px)"), "o bloco 900px sumiu");
  assert.ok(MAP_CSS.includes("@media (min-width: 1280px)"), "falta o bloco desktop 1280px");
});

test("portal.css tem o ponto de quebra de 480px e mantém 768px/880px", () => {
  assert.ok(PORTAL_CSS.includes("@media (max-width: 480px)"), "falta o bloco 480px");
  assert.ok(PORTAL_CSS.includes("@media (max-width: 768px)"), "o bloco 768px sumiu");
  assert.ok(PORTAL_CSS.includes("@media (max-width: 880px)"), "o bloco 880px sumiu");
});

// --- (b) toque mínimo de 44px ---
test("mapa: alvos de toque de 44px no bloco mobile", () => {
  const mobile = mediaBlocks(MAP_CSS, "max-width: 767px");
  assert.ok(mobile.length > 500, "bloco mobile do mapa vazio ou não encontrado");
  for (const [sel, rule] of [
    ["#btn-sidebar", /#btn-sidebar\s*{[^}]*width:\s*44px/],
    ["#btn-sidebar", /#btn-sidebar\s*{[^}]*height:\s*44px/],
    [".seg button", /\.seg button\s*{[^}]*min-height:\s*44px/],
    [".seg button", /\.seg button\s*{[^}]*min-width:\s*44px/],
    [".btn", /\.btn\s*{[^}]*min-height:\s*44px/],
    [".build-grid button", /\.build-grid button\s*{[^}]*min-height:\s*44px/],
    [".item .acts button", /\.item \.acts button\s*{[^}]*min-height:\s*44px/],
    [".tracker-head button", /\.tracker-head button\s*{[^}]*min-height:\s*44px/],
    [".icon-picker .opt", /\.icon-picker \.opt\s*{[^}]*height:\s*44px/],
  ]) {
    assert.match(mobile, rule, `${sel}: falta a regra de 44px`);
  }
});

test("portal: alvos de toque de 44px no bloco mobile", () => {
  const mobile = mediaBlocks(PORTAL_CSS, "max-width: 768px");
  for (const [sel, rule] of [
    [".mobile-menu-toggle", /\.mobile-menu-toggle\s*{[^}]*width:\s*44px/],
    [".mobile-menu-toggle", /\.mobile-menu-toggle\s*{[^}]*height:\s*44px/],
    [".theme-toggle", /\.theme-toggle\s*{[^}]*min-height:\s*44px/],
    [".btn", /\.btn\s*{[^}]*min-height:\s*44px/],
    [".tab", /\.tab\s*{[^}]*min-height:\s*44px/],
    [".modal-x", /\.modal-x\s*{[^}]*width:\s*44px/],
    [".modal-x", /\.modal-x\s*{[^}]*height:\s*44px/],
  ]) {
    assert.match(mobile, rule, `${sel}: falta a regra de 44px`);
  }
});

test("gizmo e celular: toque ampliado sem mudar o desenho", () => {
  const coarse = mediaBlocks(MAP_CSS, "pointer: coarse");
  assert.ok(coarse.length > 100, "falta o bloco pointer: coarse");
  assert.match(coarse, /\.gz-edge\s*{[^}]*width:\s*28px/);
  assert.match(coarse, /\.gz-h-inner\s*{[^}]*width:\s*36px/);
  assert.match(coarse, /#rw-hit\s*{[^}]*stroke-width:\s*44/);
  assert.match(coarse, /\.cb-chip::after\s*{[^}]*inset:\s*-11px/);
  assert.match(coarse, /\.ph-corner::after/);
});

// --- (c) safe-area ---
test("safe-area nas peças fixas do mapa e viewport-fit no HTML", () => {
  for (const inset of ["top", "bottom", "left", "right"]) {
    assert.ok(
      MAP_CSS.includes(`env(safe-area-inset-${inset})`),
      `mapa3d.css sem safe-area-inset-${inset}`,
    );
  }
  assert.match(MAP_HTML, /viewport-fit=cover/);
  // peças fixas que encostam na borda usam a safe-area
  assert.match(MAP_CSS, /#btn-sidebar\s*{[^}]*env\(safe-area-inset-top\)/);
  assert.match(MAP_CSS, /#toolbar\s*{[^}]*env\(safe-area-inset-top\)/);
  assert.match(MAP_CSS, /#footer\s*{[^}]*env\(safe-area-inset-bottom\)/);
  assert.match(MAP_CSS, /#toasts\s*{[^}]*env\(safe-area-inset-bottom\)/);
  assert.match(MAP_CSS, /#phone-fab\s*{[^}]*env\(safe-area-inset-bottom\)/);
});

test("safe-area nas peças fixas do portal e viewport-fit no HTML", () => {
  for (const inset of ["top", "bottom", "left", "right"]) {
    assert.ok(
      PORTAL_CSS.includes(`env(safe-area-inset-${inset})`),
      `portal.css sem safe-area-inset-${inset}`,
    );
  }
  assert.match(PORTAL_HTML, /viewport-fit=cover/);
  assert.match(PORTAL_CSS, /\.navbar\s*{[^}]*env\(safe-area-inset-left\)/);
  assert.match(PORTAL_CSS, /\.modal\s*{[^}]*env\(safe-area-inset-top\)/);
  assert.match(PORTAL_CSS, /#toasts\s*{[^}]*env\(safe-area-inset-bottom\)/);
});

// --- (d) sem rolagem horizontal ---
test("sem rolagem horizontal em mobile", () => {
  const mobile = mediaBlocks(MAP_CSS, "max-width: 767px");
  assert.match(mobile, /overflow-x:\s*hidden/);
  assert.match(PORTAL_CSS, /body\s*{[^}]*overflow-x:\s*hidden/);
  // as grades do portal não estouram viewports de 320px
  const narrow = mediaBlocks(PORTAL_CSS, "max-width: 480px");
  assert.match(narrow, /\.card-grid\s*{[^}]*grid-template-columns:\s*1fr/);
  assert.match(narrow, /\.pricing-grid\s*{[^}]*grid-template-columns:\s*1fr/);
});

// --- (e) ids do drawer mobile ---
test("drawer mobile: scrim e botão de fechar existem no HTML e no JS", () => {
  assert.ok(MAP_HTML.includes('id="sb-scrim"'), "falta #sb-scrim no mapa3d.html");
  assert.ok(MAP_HTML.includes('id="btn-sidebar-close"'), "falta #btn-sidebar-close no mapa3d.html");
  assert.ok(EVENTS.includes('getEl("sb-scrim")'), "events.js não liga o scrim");
  assert.ok(EVENTS.includes('getEl("btn-sidebar-close")'), "events.js não liga o botão de fechar");
  assert.ok(EVENTS.includes('getEl("sidebar")'), "events.js não liga o deslize na sidebar");
  assert.ok(STATUS.includes('classList.add("js-map-ready")'), "status.js não marca js-map-ready");
  assert.match(MAP_CSS, /body:not\(\.js-map-ready\) #sidebar/);
  assert.match(MAP_CSS, /body\.sb-open #sb-scrim/);
  assert.match(MAP_CSS, /#sidebar\s*{[^}]*width:\s*min\(var\(--sb-width\), calc\(100vw - 56px\)\)/);
});

test("portal mobile: hambúrguer com aria-expanded existe no HTML e no JS", () => {
  assert.ok(PORTAL_HTML.includes('id="mobile-menu-toggle"'), "falta #mobile-menu-toggle no index.html");
  assert.match(PORTAL_HTML, /id="mobile-menu-toggle"[^>]*aria-expanded="false"/);
  assert.ok(ANIMATIONS.includes('getElementById("mobile-menu-toggle")'), "animations.js não acha o toggle");
  assert.ok(ANIMATIONS.includes('setAttribute'), "animations.js não sincroniza aria-expanded");
  assert.ok(ANIMATIONS.includes('"aria-expanded"'), "animations.js não usa aria-expanded");
});

// --- (f) correções pontuais da auditoria ---
test("diálogos do mapa: uma coluna e botões em largura total no mobile", () => {
  const mobile = mediaBlocks(MAP_CSS, "max-width: 767px");
  assert.match(mobile, /\.grid2,\s*\.grid3\s*{[^}]*grid-template-columns:\s*1fr/);
  assert.match(mobile, /\.dlg-actions\s*{[^}]*flex-wrap:\s*wrap/);
  assert.match(mobile, /\.dlg-actions \.btn\s*{[^}]*flex:\s*1/);
});

test("inputs com 16px no mobile (sem zoom automático do iOS)", () => {
  const mobile = mediaBlocks(MAP_CSS, "max-width: 767px");
  assert.match(mobile, /font-size:\s*16px/);
  assert.ok(mobile.includes(".field input"), "a regra de 16px não cobre .field");
});

test("rastreador de iniciativa: seletor de classe corrigido para id", () => {
  assert.doesNotMatch(MAP_CSS, /\.initiative-tracker\s*{/);
  assert.ok(MAP_CSS.includes("#initiative-tracker"), "falta #initiative-tracker no CSS");
});

test("toolbar mobile: rótulo escondido e rolagem de segurança", () => {
  const mobile = mediaBlocks(MAP_CSS, "max-width: 767px");
  assert.match(mobile, /#view-label\s*{[^}]*display:\s*none/);
  assert.match(mobile, /#toolbar\s*{[^}]*overflow-x:\s*auto/);
  assert.match(mobile, /#placing-banner\s*{[^}]*top:\s*max\(76px/);
});

test("celular do jogador: encolhe em telas baixas e respeita dvh", () => {
  const short = mediaBlocks(MAP_CSS, "max-height: 540px");
  assert.match(short, /--ph-h:\s*min\(470px, calc\(100dvh - 32px\)\)/);
  assert.match(MAP_CSS, /#phone\.is-max\s*{[^}]*min\(90dvh, 880px\)/);
  assert.match(MAP_CSS, /dialog\s*{[^}]*max-height:\s*calc\(100dvh - 24px\)/);
});

test("desktop: sidebar mais larga a partir de 1280px", () => {
  const wide = mediaBlocks(MAP_CSS, "min-width: 1280px");
  assert.match(wide, /--sb-width:\s*340px/);
});

test("portal estreito: hero menor e cards mais baixos", () => {
  const narrow = mediaBlocks(PORTAL_CSS, "max-width: 480px");
  assert.match(narrow, /\.hero-title\s*{[^}]*font-size:\s*2\.5rem/);
  assert.match(narrow, /\.card\s*{[^}]*height:\s*340px/);
  assert.match(narrow, /\.modal-box\s*{[^}]*padding:\s*1\.5rem/);
});

// --- (g) ids dos módulos tocados existem nos HTMLs ---
test("nenhum id acessado por events.js, status.js e animations.js falta nos HTMLs", () => {
  const htmlIds = new Set(
    [...MAP_HTML.matchAll(/\sid="([^"]+)"/g), ...PORTAL_HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]),
  );
  const dyn = new Set();
  for (const src of [EVENTS, STATUS, ANIMATIONS]) {
    for (const m of src.matchAll(/\.id\s*=\s*["']([^"']+)["']/g)) dyn.add(m[1]);
    for (const m of src.matchAll(/id=(?:\\?"|")([A-Za-z][\w-]*)/g)) dyn.add(m[1]);
  }
  const accessed = new Set();
  for (const src of [EVENTS, STATUS, ANIMATIONS]) {
    for (const re of [
      /\$\(\s*["']([^"']+)["']\s*\)/g,
      /getEl\(\s*["']([^"']+)["']\s*\)/g,
      /getElementById\(\s*["']([^"']+)["']\s*\)/g,
    ]) {
      for (const m of src.matchAll(re)) accessed.add(m[1].replace(/^#/, ""));
    }
  }
  const missing = [...accessed].filter((id) => !htmlIds.has(id) && !dyn.has(id));
  assert.deepEqual(missing, [], `ids faltantes: ${missing.join(", ")}`);
  assert.ok(accessed.size > 50, `esperava >50 ids, achei ${accessed.size}`);
});
