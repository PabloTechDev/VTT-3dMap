/**
 * Xandre — tests/logo.test.mjs
 * PR 16 (Logo): testes estáticos da integração da logo.
 * PR 28 (Logo sumindo no painel): a causa raiz era o
 * `.logo-slot img { height: 100% }` — o img é um item de grid de uma
 * linha implícita com tamanho automático, então a % caía para o tamanho
 * intrínseco do SVG (500×500) e o slot (500×44, `overflow: hidden`) só
 * mostrava os 44px de cima da imagem, que são transparentes (a tinta
 * do SVG, medido no render, vai de y≈111 a y≈388). A logo era
 * clicável/arrastável ali (o fantasma de arraste do Chrome mostra a
 * imagem inteira, sem o recorte do slot), mas invisível parada. Os
 * testes novos travam a correção: altura definida em px + aspect-ratio
 * do viewBox no img, e arraste nativo desligado nos dois slots.
 *
 * Cobre: o arquivo `assets/logo.svg` existe e é um SVG válido sem fundo
 * branco; o `index.html` usa a logo nos dois slots e não traz mais o
 * texto "Xandre" ao lado dela; o rodapé mantém o crédito; o CSS inverte
 * a logo no modo escuro (a arte é preta sobre transparente).
 */

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf-8");

test("logo: assets/logo.svg existe e é um SVG válido sem fundo branco", () => {
  const path = join(root, "assets/logo.svg");
  assert.ok(existsSync(path), "assets/logo.svg não existe");
  const svg = read("assets/logo.svg");
  assert.match(svg, /<svg[\s>]/, "não parece um SVG");
  assert.match(svg, /viewBox="0 80 375 212"/, "viewBox não está recortado na arte");
  assert.ok(!/<rect[^>]*fill="#ffffff"/.test(svg),
    "ainda há retângulo de fundo branco no SVG");
  // O "N" branco da palavra ANDRÉ é parte da arte (letra vazada sobre o
  // traço preto) e deve continuar — só o fundo foi removido.
  assert.ok(svg.includes('<g fill="#ffffff"'), "a letra vazada sumiu do SVG");
  assert.ok(svg.includes("#000000"), "a arte preta sumiu do SVG");
});

test("logo: index.html usa a logo nos dois slots", () => {
  const html = read("index.html");
  assert.ok(html.includes('<span class="logo-slot" id="logo-slot"><img src="assets/logo.svg" alt="Xandre" draggable="false">'),
    "slot da navbar sem a logo");
  assert.ok(html.includes('<span class="logo-slot" id="logo-slot-app"><img src="assets/logo.svg" alt="Xandre" draggable="false">'),
    "slot do painel sem a logo");
});

test("logo: sem texto 'Xandre' ao lado da logo e no rodapé", () => {
  const html = read("index.html");
  assert.ok(!html.includes("brand-name"), "ainda há <span class=\"brand-name\"> no HTML");
  assert.ok(!html.includes("LOGO</span>"), "ainda há placeholder LOGO no HTML");
  assert.ok(html.includes("Criado por Pablo Vasconcelos"), "o crédito sumiu do rodapé");
  assert.ok(!html.includes("Xandre · Criado"), "o rodapé ainda traz 'Xandre ·' antes do crédito");
});

test("logo: modo escuro inverte a logo (arte preta some no fundo preto)", () => {
  const css = read("styles/portal.css");
  assert.ok(css.includes("body.dark-mode .logo-slot img"), "falta a regra de dark-mode da logo");
  assert.ok(css.includes("filter: invert(1)"), "falta o invert(1) no dark-mode");
});

// --- PR 28: a logo sumia no painel (e na landing) -------------------------
// Reprodução estática da causa raiz (PR 28): `.logo-slot img` usava
// `height: 100%` dentro de um slot `display: grid` cuja linha implícita
// tem tamanho automático. A % não resolve contra os 44px do slot: o
// navegador cai no tamanho intrínseco do SVG (500×500) e o slot vira
// 500×44 com `overflow: hidden` — só os 44px de cima da imagem ficam
// visíveis, e essa faixa é transparente (a tinta começa em y≈111, medida
// no render). O `aspect-ratio` do viewBox + altura em px travam o
// tamanho real do img no tamanho do slot.

/** Extrai o bloco de uma regra CSS simples (`seletor { ... }`). */
function cssRule(css, selector) {
  const at = css.indexOf(selector);
  assert.ok(at >= 0, `falta a regra ${selector} no CSS`);
  const open = css.indexOf("{", at);
  const close = css.indexOf("}", open);
  assert.ok(open >= 0 && close > open, `regra ${selector} malformada`);
  return css.slice(open + 1, close);
}

test("logo (PR 28): o img tem altura definida em px, não height: 100%", () => {
  const css = read("styles/portal.css");
  const imgRule = cssRule(css, ".logo-slot img");
  assert.ok(!/height\s*:\s*100%/.test(imgRule),
    "o img ainda usa height: 100% — a % não resolve numa linha de grid automática e o img volta a 500px");
  const slotRule = cssRule(css, ".logo-slot");
  const slotH = slotRule.match(/height\s*:\s*(\d+)px/);
  const imgH = imgRule.match(/height\s*:\s*(\d+)px/);
  assert.ok(slotH, "o slot perdeu a altura de 44px");
  assert.ok(imgH, "o img precisa de altura definida em px (igual à do slot)");
  assert.equal(imgH[1], slotH[1], "a altura do img tem que ser a altura do slot (44px)");
});

test("logo (PR 28): o img usa o aspect-ratio do viewBox, não o intrínseco 1:1", () => {
  const svg = read("assets/logo.svg");
  const vb = svg.match(/viewBox="0\s+(\d+)\s+(\d+)\s+(\d+)"/);
  assert.ok(vb, "não achei o viewBox do SVG");
  const [, , vbW, vbH] = vb.map(Number);
  const css = read("styles/portal.css");
  const imgRule = cssRule(css, ".logo-slot img");
  const ar = imgRule.match(/aspect-ratio\s*:\s*(\d+)\s*\/\s*(\d+)/);
  assert.ok(ar, "falta aspect-ratio no img da logo");
  // O SVG tem width/height 500×500 (razão 1:1), mas o viewBox é
  // 375×212: sem aspect-ratio o img renderiza 44×44 e a arte fica
  // letterboxed (só ~25px de altura). Com o aspect-ratio do viewBox,
  // a arte preenche os 44px de altura do slot.
  assert.equal(Number(ar[1]) / Number(ar[2]), vbW / vbH,
    `aspect-ratio (${ar[1]}/${ar[2]}) tem que ser o do viewBox (${vbW}/${vbH})`);
});

test("logo (PR 28): o viewBox mapeia inteiro dentro do slot de 44px", () => {
  const svg = read("assets/logo.svg");
  const vb = svg.match(/viewBox="([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)"/);
  assert.ok(vb, "não achei o viewBox do SVG");
  const [, , , vbW, vbH] = vb.map(Number);
  const css = read("styles/portal.css");
  const imgRule = cssRule(css, ".logo-slot img");
  const imgH = Number(imgRule.match(/height\s*:\s*(\d+)px/)?.[1]);
  const ar = imgRule.match(/aspect-ratio\s*:\s*(\d+)\s*\/\s*(\d+)/);
  assert.ok(imgH && ar, "sem altura em px + aspect-ratio não dá para mapear o viewBox");
  // Com preserveAspectRatio="meet", o viewBox é escalado para caber no
  // box do img: escala = min(imgW/vbW, imgH/vbH). Se o img tem a razão
  // do viewBox, a escala é igual nos dois eixos e a arte ocupa o box
  // inteiro — nada fica fora da faixa visível do slot.
  const imgW = imgH * (Number(ar[1]) / Number(ar[2]));
  const scale = Math.min(imgW / vbW, imgH / vbH);
  const artH = vbH * scale;
  assert.ok(artH <= imgH + 0.01, `a arte (${artH.toFixed(1)}px) estoura a altura do img (${imgH}px)`);
  assert.ok(artH >= imgH - 0.01, `a arte (${artH.toFixed(1)}px) não preenche a altura do img (${imgH}px)`);
  assert.ok(Math.abs(imgW - vbW * scale) < 0.01, "a arte não preenche a largura do img");
});

test("logo (PR 28): o img não é arrastável (sem fantasma de arraste)", () => {
  const html = read("index.html");
  const imgs = [...html.matchAll(/<img[^>]*src="assets\/logo\.svg"[^>]*>/g)];
  assert.equal(imgs.length, 2, "esperava 2 imgs da logo (landing + painel)");
  for (const [tag] of imgs) {
    assert.ok(tag.includes('draggable="false"'), `img da logo sem draggable="false": ${tag}`);
  }
  const css = read("styles/portal.css");
  const imgRule = cssRule(css, ".logo-slot img");
  assert.ok(imgRule.includes("-webkit-user-drag: none"),
    "falta -webkit-user-drag: none no img da logo");
  assert.ok(imgRule.includes("user-drag: none"),
    "falta user-drag: none no img da logo");
});

test("logo (PR 28): o slot não encolhe no flex do cabeçalho", () => {
  const css = read("styles/portal.css");
  const slotRule = cssRule(css, ".logo-slot");
  assert.ok(/flex\s*:\s*none/.test(slotRule) || /flex-shrink\s*:\s*0/.test(slotRule),
    "o slot precisa de flex: none (ou flex-shrink: 0) para o .brand não espremê-lo");
});
