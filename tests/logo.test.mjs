/**
 * Xandre — tests/logo.test.mjs
 * PR 16 (Logo): testes estáticos da integração da logo.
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
  assert.ok(html.includes('<span class="logo-slot" id="logo-slot"><img src="assets/logo.svg" alt="Xandre">'),
    "slot da navbar sem a logo");
  assert.ok(html.includes('<span class="logo-slot" id="logo-slot-app"><img src="assets/logo.svg" alt="Xandre">'),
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
