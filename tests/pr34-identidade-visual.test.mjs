/**
 * Xandre — tests/pr34-identidade-visual.test.mjs
 * PR 34 (Padronização visual preto e branco + logo)
 *
 * O editor e as salas dos jogadores ainda usavam a identidade
 * antiga (roxo/amarelo): `mapa3d.css` tinha paleta própria no
 * `:root` (--gold/--violet sobre fundos roxos), overlays do mapa
 * em dourado/violeta/ciano e nenhuma logo fora do portal.
 *
 * A PR 34 reconstrói o cromo sobre `styles/tokens.css` (a fonte
 * única de verdade do portal desde a PR 13): `mapa3d.html`
 * carrega os tokens, o tema usa a MESMA classe do portal
 * (`body.dark-mode`; o mapa nasce escuro, preservando o
 * comportamento atual, e o ajuste existente "Interface clara"
 * — antigo "Sidebar clara", `state.lightSidebar` — clareia
 * toda a interface), e a logo entra no topo do painel do
 * mestre, nos cartões de entrada da sala e num selo discreto
 * na visão dos jogadores.
 *
 * Fora do escopo (documentado em docs/PR34.md): o interior do
 * celular (frente 4 — aplicativos redesenhados lá), as cores
 * de conteúdo (estruturas, tokens, pins, portal, névoa) e o
 * terreno 3D, que mantém as cores.
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { makeCtx } from "./fakes.mjs";
import { createMinimap } from "../src/ui/minimap.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf-8");
const stripCssComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

// Paleta antiga do cromo (roxo/amarelo). O interior do celular
// (frente 4) usa outros valores (#3b1f6e, #cbbfe2, #fde68a...)
// e não entra nesta lista de propósito.
const OLD_CHROME =
  /#110b1c|#171024|#20163a|#0e0918|#34264d|#4b3770|#ece7f6|#9b8fb5|#d9ab3a|#8f63d9|#5b3a9c|#6b45b4|#2b1f45|#2a1e4a|#1d1433|#1a1030|#1b1203|#120b1e|#14101f|#f5f1fb|#e9e1f5|#cabddc|#a58cc2|#251833|#685879|#eee6f8|#c4a6f5|#a78bfa|#22d3ee|#3d8fa5|#a7e3f2|--gold|--violet|sidebar-light|Oswald/i;

test("estático: mapa3d.css não tem mais a paleta antiga do cromo", () => {
  const css = stripCssComments(read("mapa3d.css"))
    // Única exceção documentada: o botão interno do celular
    // mantém a cor atual até a frente 4 redesenhar os apps.
    .replace("background: #5b3a9c;", "background: /* celular, frente 4 */;");
  assert.doesNotMatch(css, OLD_CHROME);
  assert.doesNotMatch(css, /rgba\(6,\s*3,\s*12|rgba\(17,\s*11,\s*28|rgba\(217,\s*171,\s*58/);
  // O cromo consome os tokens compartilhados.
  assert.match(css, /var\(--accent\)/);
  assert.match(css, /var\(--panel\)/);
  assert.match(css, /var\(--text\)/);
});

test("estático: JS de interface/overlays sem roxo, dourado ou ciano antigos", () => {
  for (const file of [
    "src/map/map.js",
    "src/ui/hover.js",
    "src/ui/gizmo.js",
    "src/ui/minimap.js",
    "src/ui/status.js",
  ]) {
    const src = read(file);
    assert.doesNotMatch(
      src,
      /#d9ab3a|#8f63d9|#a78bfa|#c4a6f5|#22d3ee|#110b1c|#382b53|sidebar-light/i,
      `${file} ainda traz cor da identidade antiga`,
    );
  }
});

test("estático: mapa3d.html carrega tokens.css antes do mapa3d.css e nasce escuro", () => {
  const html = read("mapa3d.html");
  const tokensAt = html.indexOf('href="styles/tokens.css"');
  const mapCssAt = html.indexOf('href="mapa3d.css"');
  assert.ok(tokensAt !== -1, "mapa3d.html não carrega styles/tokens.css");
  assert.ok(mapCssAt !== -1 && tokensAt < mapCssAt, "tokens.css precisa vir antes de mapa3d.css");
  // Mesmo comportamento atual: o editor nasce no tema escuro
  // (a classe é a mesma do portal; "Interface clara" a remove).
  assert.match(html, /<body class="sb-open dark-mode">/);
  assert.doesNotMatch(html, /Oswald/);
  assert.match(html, /<title>Xandre — Fontes do Ipiranga<\/title>/);
  assert.match(html, /Interface clara/);
  assert.doesNotMatch(html, /Sidebar clara/);
});

test("estático: logo no painel do mestre, na entrada da sala e na visão dos jogadores", () => {
  const html = read("mapa3d.html");
  const logos = html.match(/<img src="assets\/logo\.svg" alt="Xandre" draggable="false">/g) || [];
  // Painel do mestre + 2 cartões de entrada + selo do jogador.
  assert.equal(logos.length, 4, `esperava 4 logos, achei ${logos.length}`);
  assert.match(html, /class="brand-logo sb-brand"/);
  assert.match(html, /id="player-brand"/);
  // A marca antiga sai do topo do painel (a logo já diz XANDRÉ).
  assert.doesNotMatch(html, /JoJo VTT/);
});

test("estático: CSS da logo segue a lição da PR 28 (altura em px + aspect-ratio + invert)", () => {
  const css = stripCssComments(read("mapa3d.css"));
  assert.match(css, /\.brand-logo img\s*\{[^}]*aspect-ratio:\s*375 \/ 212/);
  assert.match(css, /\.sb-brand img\s*\{[^}]*height:\s*30px/);
  assert.match(css, /\.join-logo img\s*\{[^}]*height:\s*44px/);
  assert.match(css, /#player-brand img\s*\{[^}]*height:\s*24px/);
  assert.match(css, /body\.dark-mode \.brand-logo img\s*\{[^}]*filter:\s*invert\(1\)/);
  // O selo do jogador só aparece na visão dos jogadores e nunca
  // intercepta toque/clique no mapa.
  assert.match(css, /#player-brand\s*\{[^}]*display:\s*none/);
  assert.match(css, /body\.players-only #player-brand\s*\{[^}]*display:\s*block/);
  assert.match(css, /#player-brand\s*\{[^}]*pointer-events:\s*none/);
});

test("applySidebarUI: lightSidebar alterna dark-mode (mesma classe do portal)", () => {
  const ctx = makeCtx();
  ctx.state.lightSidebar = false;
  ctx.chrome.applySidebarUI();
  assert.equal(ctx.doc.body.classList.contains("dark-mode"), true);
  assert.equal(ctx.doc.body.classList.contains("sidebar-light"), false);
  ctx.state.lightSidebar = true;
  ctx.chrome.applySidebarUI();
  assert.equal(ctx.doc.body.classList.contains("dark-mode"), false);
  assert.equal(ctx.doc.body.classList.contains("sidebar-light"), false);
});

test("minimapa: paleta vem dos tokens CSS do tema atual", () => {
  const ctx = makeCtx();
  const { state, geo, runtime, hooks, doc } = ctx;
  const fills = [];
  const strokes = [];
  const canvas = {
    width: 100,
    height: 100,
    getContext: () => ({
      set fillStyle(v) { fills.push(v); },
      set strokeStyle(v) { strokes.push(v); },
      fillRect() {},
      strokeRect() {},
      beginPath() {},
      arc() {},
      fill() {},
    }),
  };
  const vars = {
    "--panel": "#ffffff",
    "--line-strong": "#a3a3a3",
    "--accent": "#000000",
  };
  const minimap = createMinimap({
    state,
    geo,
    runtime,
    hooks: {
      ...hooks,
      canvas,
      document: doc,
      getComputedStyle: () => ({
        getPropertyValue: (name) => vars[name] || "",
      }),
    },
  });
  state.explored.fill(1);
  minimap.drawMinimap();
  assert.equal(fills[0], "#ffffff", "fundo do minimapa deveria ser var(--panel)");
  assert.ok(fills.includes("#a3a3a3"), "explorado deveria ser var(--line-strong)");
  assert.equal(strokes[0], "#000000", "moldura deveria ser var(--accent)");
});

test("minimapa: sem getComputedStyle, cai na paleta escura neutra (sem roxo)", () => {
  const ctx = makeCtx();
  const { state, geo, runtime, hooks, doc } = ctx;
  const fills = [];
  const strokes = [];
  const canvas = {
    width: 100,
    height: 100,
    getContext: () => ({
      set fillStyle(v) { fills.push(v); },
      set strokeStyle(v) { strokes.push(v); },
      fillRect() {},
      strokeRect() {},
      beginPath() {},
      arc() {},
      fill() {},
    }),
  };
  const minimap = createMinimap({
    state,
    geo,
    runtime,
    hooks: { ...hooks, canvas, document: doc, getComputedStyle: null },
  });
  state.explored.fill(1);
  minimap.drawMinimap();
  assert.equal(fills[0], "#1a1a1a");
  assert.ok(fills.includes("#4b5563"));
  assert.equal(strokes[0], "#ffffff");
});
