/**
 * Xandre — tests/integration.test.mjs
 * PR 11 (Integração — mapa3d.html passa a carregar src/main.js)
 * PR 13 (o portal passa a ter ids próprios no index.html)
 *
 * Teste estático, sem dependências e sem navegador: lê o
 * `mapa3d.html` do delta e os `src/` da árvore combinada e
 * prova que a integração fecha:
 * (a) o mapa é carregado como `<script type="module"
 *     src="src/main.js">` e o `mapa3d.js` não é mais carregado;
 * (b) MapLibre (head) + Firebase compat + `firebase-config.js`
 *     vêm antes do `main.js`;
 * (c) todo id de elemento acessado pelos módulos existe no
 *     HTML ou é criado dinamicamente pelo próprio módulo
 *     (celular) — cobertura 100%, nenhum id faltante.
 *     PR 13: os ids do portal (`navbar`, `star-container`,
 *     `mobile-menu-toggle`…) vivem no `index.html`, não no
 *     `mapa3d.html` — os dois HTMLs entram no conjunto;
 * (d) todo import relativo dos módulos resolve para um arquivo
 *     existente (grafo de imports fechado);
 * (e) nenhuma referência de código a `mapa3d.js` dentro de
 *     `src/` (menções em comentários são permitidas);
 * (f) o ponto de entrada do `main.js` existe: auto-montagem
 *     no navegador + fallback para o global `maplibregl`;
 * (g) as classes/ids que os módulos criam existem no
 *     `mapa3d.css` (o CSS não mudou neste PR).
 *
 * Os caminhos são resolvidos a partir deste arquivo: na raiz
 * do repo ficam `mapa3d.html`, `mapa3d.css` e `src/`.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
const HTML = readFileSync(path.join(ROOT, "mapa3d.html"), "utf-8");
// PR 13: os ids do portal vivem no index.html, não no mapa.
const PORTAL_HTML = readFileSync(path.join(ROOT, "index.html"), "utf-8");
const CSS = readFileSync(path.join(ROOT, "mapa3d.css"), "utf-8");
const MAIN = readFileSync(path.join(SRC, "main.js"), "utf-8");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith(".js")) out.push(p);
  }
  return out;
}
const SRC_FILES = walk(SRC);
const srcText = (p) => readFileSync(p, "utf-8");

// --- (a) o mapa é o módulo novo, não o monólito antigo ---
test("mapa3d.html carrega src/main.js como módulo e não carrega mapa3d.js", () => {
  assert.match(HTML, /<script\s+type="module"\s+src="src\/main\.js"><\/script>/);
  // comentários HTML não contam (o comentário de rollback cita o arquivo)
  const noComments = HTML.replace(/<!--[\s\S]*?-->/g, "");
  assert.doesNotMatch(noComments, /<script[^>]*src="mapa3d\.js"[^>]*>/);
  assert.doesNotMatch(noComments, /src="[^"]*mapa3d\.js"/);
});

// --- (b) ordem dos scripts ---
test("MapLibre, Firebase compat e firebase-config.js vêm antes do main.js", () => {
  const iMapLibre = HTML.indexOf("maplibre-gl@4.7.1/dist/maplibre-gl.js");
  const iFbApp = HTML.indexOf("firebase-app-compat.js");
  const iFbAuth = HTML.indexOf("firebase-auth-compat.js");
  const iFbDb = HTML.indexOf("firebase-database-compat.js");
  const iCfg = HTML.indexOf('<script src="firebase-config.js">');
  const iMain = HTML.indexOf('<script type="module" src="src/main.js">');
  for (const [name, i] of [
    ["maplibre", iMapLibre],
    ["firebase-app", iFbApp],
    ["firebase-auth", iFbAuth],
    ["firebase-database", iFbDb],
    ["firebase-config", iCfg],
    ["main.js", iMain],
  ]) assert.ok(i >= 0, `${name} ausente no HTML`);
  assert.ok(iMapLibre < iMain, "MapLibre deve vir antes do main.js");
  assert.ok(iFbApp < iFbAuth && iFbAuth < iFbDb, "compat na ordem app/auth/database");
  assert.ok(iFbDb < iCfg && iCfg < iMain, "firebase-config.js antes do main.js");
  assert.ok(iMapLibre < HTML.indexOf("</head>"), "MapLibre fica no <head>");
});

// --- HTML básico válido ---
test("HTML tem estrutura básica fechada", () => {
  assert.match(HTML, /<!DOCTYPE html>/);
  assert.ok(HTML.includes("</html>") && HTML.includes("</body>") && HTML.includes("</head>"));
  const opens = (HTML.match(/<div\b/g) || []).length;
  const closes = (HTML.match(/<\/div>/g) || []).length;
  assert.equal(opens, closes, `divs abertas (${opens}) != fechadas (${closes})`);
});

// --- (c) cobertura de ids ---
function accessedIds() {
  const ids = new Set();
  const patterns = [
    /\$\(\s*["']([^"']+)["']\s*\)/g,
    /getEl\(\s*["']([^"']+)["']\s*\)/g,
    /getElementById\(\s*["']([^"']+)["']\s*\)/g,
    /querySelector\(\s*["']#([^"'\s.\[]+)["']/g,
    /querySelectorAll\(\s*["']#([^"'\s.\[]+)["']/g,
    // campos de formulário lidos por helpers (setVal/val/checked)
    /(?:setVal|setChecked)\(\s*["']([^"']+)["']/g,
  ];
  for (const file of SRC_FILES) {
    const t = srcText(file);
    for (const re of patterns) {
      for (const m of t.matchAll(re)) ids.add(m[1].replace(/^#/, ""));
    }
    // val("...") / checked("...") — só os literais que são ids
    for (const m of t.matchAll(/(?:^|[^\w$.])(?:val|checked)\(\s*["']([^"']+)["']/gm)) {
      ids.add(m[1].replace(/^#/, ""));
    }
  }
  return ids;
}

function dynamicallyCreatedIds() {
  const ids = new Set();
  for (const file of SRC_FILES) {
    const t = srcText(file);
    for (const m of t.matchAll(/id=(?:\\?"|")([A-Za-z][\w-]*)/g)) ids.add(m[1]);
    for (const m of t.matchAll(/\.id\s*=\s*["']([^"']+)["']/g)) ids.add(m[1]);
  }
  return ids;
}

test("todo id acessado pelos módulos existe no HTML ou é criado pelo próprio módulo", () => {
  const htmlIds = new Set(
    [...HTML.matchAll(/\sid="([^"]+)"/g), ...PORTAL_HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]),
  );
  const dyn = dynamicallyCreatedIds();
  const accessed = accessedIds();
  const missing = [...accessed].filter((id) => !htmlIds.has(id) && !dyn.has(id));
  assert.ok(accessed.size > 100, `esperava >100 ids acessados, achei ${accessed.size}`);
  assert.deepEqual(missing, [], `ids faltantes: ${missing.join(", ")}`);
  // os 6 ids do celular são o único caso dinâmico — e estão cobertos
  for (const id of ["ph-add-name", "ph-add-num", "ph-add-err", "ph-msg-input", "ph-msgs", "ph-yt-url"]) {
    assert.ok(dyn.has(id), `${id} deveria ser criado pelo celular`);
    assert.ok(!htmlIds.has(id), `${id} não deveria estar no HTML estático`);
  }
});

// --- (d) grafo de imports fechado ---
test("todo import relativo dos módulos resolve para um arquivo existente", () => {
  let total = 0;
  const missing = [];
  for (const file of SRC_FILES) {
    const t = srcText(file);
    for (const m of t.matchAll(/from\s+["'](\.[^"']+)["']/g)) {
      total += 1;
      const target = path.resolve(path.dirname(file), m[1]);
      if (!existsSyncSafe(target)) missing.push(`${path.relative(SRC, file)} -> ${m[1]}`);
    }
    for (const m of t.matchAll(/import\(\s*["'](\.[^"']+)["']\s*\)/g)) {
      total += 1;
      const target = path.resolve(path.dirname(file), m[1]);
      if (!existsSyncSafe(target)) missing.push(`${path.relative(SRC, file)} -> ${m[1]} (dinâmico)`);
    }
  }
  assert.ok(total > 100, `esperava >100 imports, achei ${total}`);
  assert.deepEqual(missing, [], `imports sem arquivo: ${missing.join("; ")}`);
});

function existsSyncSafe(p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

// --- (e) nenhuma referência de código ao monólito antigo ---
test("nenhum código em src/ referencia mapa3d.js (só comentários)", () => {
  const offenders = [];
  for (const file of SRC_FILES) {
    const lines = srcText(file).split("\n");
    lines.forEach((line, i) => {
      if (!line.includes("mapa3d.js")) return;
      const code = line.split("//")[0];
      const stripped = line.trim();
      if (stripped.startsWith("*") || stripped.startsWith("/*")) return;
      if (/mapa3d\.js/.test(code)) offenders.push(`${path.relative(SRC, file)}:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, [], `referências de código: ${offenders.join("; ")}`);
});

// --- (f) ponto de entrada do main.js ---
test("main.js monta o app sozinho no navegador e resolve o MapLibre global", () => {
  assert.match(MAIN, /typeof document !== "undefined" && typeof window !== "undefined"/);
  assert.match(MAIN, /createApp\(\);/);
  assert.match(MAIN, /win\.maplibregl/);
  assert.match(MAIN, /typeof maplibregl !== "undefined"/);
  assert.match(MAIN, /export function createApp/);
});

// --- (g) classes/ids criados pelos módulos existem no CSS ---
test("classes e ids criados pelos módulos existem no mapa3d.css", () => {
  const need = [
    "toast", "empty", "item", "avatar", "meta", "name", "sub", "acts", "tag", "del",
    "ph-screen", "ph-view", "ph-grid", "ph-app", "ph-ico", "ph-name", "ph-badge",
    "ph-msgs", "ph-msg", "ph-compose", "ph-send", "ph-form", "ph-btn", "ph-empty",
    "ph-bigphoto", "ph-photos", "ph-thumb", "ph-dead", "ph-call", "ph-wall", "ph-yt-slot",
    "sel-box", "placing-banner", "rot-wheel", "rw-arm", "rw-knob", "rw-text",
    "measure-tooltip", "gm-phone", "pcam-car", "car-badge", "initiative-tracker",
    "join-card", "join-err", "auth-link", "auth-form",
  ];
  const missing = need.filter((c) => !CSS.includes(`.${c}`) && !CSS.includes(`#${c}`));
  assert.deepEqual(missing, [], `sem estilo no CSS: ${missing.join(", ")}`);
  // `token-count` / `pin-count` / `cf-extra` são ids no HTML cujo
  // estilo vem da classe do elemento (`.count` / `.check`), não
  // de um seletor com o próprio id — o original já era assim.
  assert.ok(CSS.includes(".count"), ".count (token-count/pin-count) ausente no CSS");
  assert.ok(CSS.includes(".check"), ".check (cf-extra) ausente no CSS");
  assert.ok(HTML.includes('class="count" id="token-count"'));
  assert.ok(HTML.includes('class="count" id="pin-count"'));
  assert.ok(HTML.includes('class="check" id="cf-extra"'));
});
