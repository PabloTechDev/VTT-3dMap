/**
 * Xandre — src/map/sky.js
 * PR 59 — céu por período (dia/entardecer/noite) + câmera que
 * inclina até o horizonte.
 * PR 60 — céu como FUNDO de verdade: o canvas vai ATRÁS do
 * canvas do mapa (z 0, primeiro filho do #map) e a camada
 * `background` do estilo fica transparente, então estrutura,
 * árvore e token que cruzam o horizonte desenham POR CIMA do
 * céu — nada é cortado por uma linha reta (print do Pablo).
 * O céu pinta a tela inteira: gradiente até a linha do
 * horizonte e, abaixo dela, a cor do horizonte tingida pelo
 * chão (é o fundo que aparece onde o mapa não tem chão).
 *
 * Técnica (mesma família da chuva do PR 56): um único
 * <canvas> atrás do mapa — sem camada GeoJSON, sem setData,
 * sem alocação por frame (nuvens/estrelas pré-alocadas).
 * Sol/lua/nuvens/estrelas só vivem na FAIXA DO HORIZONTE: a
 * parte da tela que, com o pitch atual, olha acima da linha
 * do horizonte (recorte no desenho). Com o campo de visão
 * vertical do MapLibre (~36,87°), o horizonte só entra na tela
 * com pitch > ~71,6° — por isso o pitch máximo subiu de 70°
 * (horizonte nunca visível) para 85° (teto do MapLibre; faixa
 * de céu ≈ 36% da altura). Abaixo disso o canvas fica limpo e
 * o loop parado: custo zero no jogo normal (um redesenho por
 * troca de período/tempo), e o céu NUNCA cobre terreno — ele
 * está atrás do mapa, então não revela área oculta nem vaza
 * névoa/FOV (a máscara do mundo e a névoa desenham por cima).
 *
 * Períodos (o mesmo `state.lightPreset` de sempre — quem manda
 * é o mestre, sincroniza pelo broadcast/settings existentes;
 * jogador não controla):
 * - dia: céu claro, sol visível, nuvens brancas;
 * - entardecer: céu alaranjado, sol baixo e grande, nuvens
 *   mantidas e rosadas, luz caindo (o applyMapLight já escurece
 *   o terreno);
 * - noite: céu escuro, lua, estrelas discretas, nuvens quase
 *   invisíveis.
 * Trocar de período faz transição suave das cores (~1,2 s de
 * interpolação no tick), não um corte seco.
 *
 * Paletas bizarras (PR 46) — regra: o céu NÃO recolore o
 * terreno e a paleta NÃO recolore o céu inteiro; só a cor do
 * horizonte é tingida de leve pela cor do chão vigente (mix de
 * 8–18%), para a faixa de céu assentar sobre um chão Morioh
 * rosa sem brigar com ele. Sol/lua/nuvens mantêm a identidade
 * do período.
 *
 * Chuva/tempestade (PR 56) por cima de tudo: o canvas da
 * chuva tem z-index maior que mapa e céu. Com chuva o sol/lua desbotam (25%) e as
 * nuvens escurecem; na tempestade o sol/lua somem, o céu
 * escurece e as nuvens ficam cinza-chumbo — o véu e os raios
 * continuam sendo do weather.js.
 *
 * Sol/lua têm azimute fixo no mundo: girar a câmera (bearing)
 * desloca o astro na tela e ele some atrás do observador —
 * olhar para o lado certo importa, como no céu de verdade.
 *
 * Performance: redesenho no máximo a cada 100 ms (nuvens andam
 * ~2 px/s), 1 gradiente + ≤ 7 nuvens (28 elipses) + sol/lua +
 * ≤ 90 estrelas (só à noite) por redesenho. Aba oculta: rAF
 * não dispara e o tick retorna cedo. Interior: céu escondido
 * (teto existe). Zoom afastado não muda o custo (é tela).
 * A foto do celular (PR 44) compõe este canvas ANTES do mapa
 * e dos tokens — mesma ordem da tela, foto com céu atrás.
 */

"use strict";

import { mixHex, resolveMapColors } from "./palette.js";
import { sanitizeWeather } from "./weather.js";

/** Pitch máximo novo (era 70): teto do MapLibre GL. */
export const MAX_PITCH = 85;
/** Campo de visão vertical do MapLibre (graus). */
export const CAMERA_FOV_DEG = 36.87;
/** Pitch a partir do qual o horizonte entra na tela. */
export const HORIZON_PITCH = 90 - CAMERA_FOV_DEG / 2; // ≈ 71,57

/**
 * Fração da altura da tela que é céu (acima do horizonte) para
 * um pitch. 0 até ~71,6°, ~0,23 a 80°, ~0,36 a 85°. Pura.
 */
export function horizonFraction(pitch) {
  const p = Number.isFinite(Number(pitch)) ? Number(pitch) : 0;
  const f = (p + CAMERA_FOV_DEG / 2 - 90) / CAMERA_FOV_DEG;
  return Math.min(0.6, Math.max(0, f));
}

/** Cena do céu por período (cores + astros + nuvens). */
export const SKY_PRESETS = {
  day: {
    top: "#4fa8e0", horizon: "#cfeaf7", groundMix: 0.18,
    sun: 1, sunColor: "#fff3b0", sunAzimuth: 150, sunHeight: 0.62, sunR: 26,
    moon: 0, moonAzimuth: 40, stars: 0,
    cloud: "rgba(255,255,255,0.92)", cloudAlpha: 0.95, cloudCount: 6,
  },
  dusk: {
    top: "#4a3a6b", horizon: "#ff9a4a", groundMix: 0.12,
    sun: 1, sunColor: "#ffb347", sunAzimuth: 262, sunHeight: 0.2, sunR: 34,
    moon: 0.25, moonAzimuth: 80, stars: 0.25,
    cloud: "rgba(255,183,165,0.85)", cloudAlpha: 0.85, cloudCount: 6,
  },
  night: {
    top: "#060818", horizon: "#1b2340", groundMix: 0.08,
    sun: 0, sunColor: "#fff3b0", sunAzimuth: 150, sunHeight: 0.62, sunR: 26,
    moon: 1, moonAzimuth: 55, stars: 1,
    cloud: "rgba(40,48,78,0.55)", cloudAlpha: 0.4, cloudCount: 4,
  },
};

/**
 * Cena vigente a partir do estado: período + tempo (chuva/
 * tempestade escondem o astro) + tingimento do horizonte pela
 * paleta. Pura e testável.
 */
export function skySceneFor(state) {
  const preset = SKY_PRESETS[state && state.lightPreset] || SKY_PRESETS.day;
  const weather = sanitizeWeather(state && state.weather);
  const ground = resolveMapColors(state || {}).ground;
  const scene = {
    ...preset,
    horizon: mixHex(preset.horizon, ground, preset.groundMix),
    weather,
    darken: 0,
  };
  if (weather === "rain") {
    scene.sun *= 0.25;
    scene.moon *= 0.25;
    scene.stars *= 0.2;
    scene.cloud = "rgba(150,162,178,0.92)";
    scene.cloudCount = 7;
    scene.darken = 0.12;
  } else if (weather === "storm") {
    scene.sun = 0;
    scene.moon = 0;
    scene.stars = 0;
    scene.cloud = "rgba(72,80,98,0.96)";
    scene.cloudCount = 7;
    scene.darken = 0.34;
  }
  return scene;
}

/**
 * Posição do astro na tela a partir do bearing da câmera:
 * azimute fixo no mundo, x desliza com o giro e o astro some
 * quando está atrás do observador (|Δ| > ~100°). Pura.
 */
export function astroScreenPos(azimuth, bearing, heightFrac) {
  let d = ((azimuth - (Number.isFinite(Number(bearing)) ? Number(bearing) : 0)) % 360 + 540) % 360 - 180;
  const alpha = Math.max(0, 1 - Math.max(0, Math.abs(d) - 70) / 40);
  return { xFrac: 0.5 + Math.sin((d * Math.PI) / 180) * 0.42, yFrac: heightFrac, alpha };
}

const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lerp = (a, b, f) => a + (b - a) * f;
function mixRgb(a, b, f) {
  return `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], f))).join(",")})`;
}

export const MAX_CLOUDS = 7;
export const MAX_STARS = 90;
/** Redesenho no máximo a cada 100 ms (nuvem anda ~2 px/s). */
export const SKY_REDRAW_MS = 100;
/** Duração da transição entre períodos (ms). */
export const SKY_TRANSITION_MS = 1200;

export function createSky({ state, runtime, hooks = {} }) {
  const doc = hooks.document || (typeof document !== "undefined" ? document : null);
  const getEl =
    hooks.getEl || ((id) => (doc && typeof doc.getElementById === "function" ? doc.getElementById(id) : null));
  const raf =
    hooks.requestAnimationFrame ||
    (typeof requestAnimationFrame !== "undefined" ? requestAnimationFrame : null);
  const nowFn = typeof hooks.now === "function" ? hooks.now : () => performance.now();

  // Pré-alocação única e determinística: nuvens [xFrac, yFrac,
  // escala, velocidade] e estrelas [xFrac, yFrac, raio, fase].
  const clouds = new Float32Array(MAX_CLOUDS * 4);
  const stars = new Float32Array(MAX_STARS * 4);
  {
    let seed = 1234567;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < MAX_CLOUDS; i++) {
      clouds[i * 4] = rnd();
      clouds[i * 4 + 1] = 0.12 + rnd() * 0.62;
      clouds[i * 4 + 2] = 0.7 + rnd() * 0.9;
      clouds[i * 4 + 3] = 0.004 + rnd() * 0.006; // frações de tela/s
    }
    for (let i = 0; i < MAX_STARS; i++) {
      stars[i * 4] = rnd();
      stars[i * 4 + 1] = rnd() * 0.92;
      stars[i * 4 + 2] = 0.6 + rnd() * 1.1;
      stars[i * 4 + 3] = rnd() * Math.PI * 2;
    }
  }

  let canvas = null;
  let ctx = null;
  let running = false;
  let lastDraw = -1e9;
  let lastT = 0;
  let cleared = true;
  let draws = 0;
  // Transição: cena exibida (cores RGB + alphas) perseguindo a alvo.
  let shown = null; // {top:[r,g,b], horizon:[r,g,b], sun, moon, stars, darken}
  let transitionFrom = null;
  let transitionStart = 0;
  let targetKey = "";

  function ensureCanvas() {
    if (canvas) return canvas;
    const host = getEl("map");
    if (!host || !doc || typeof doc.createElement !== "function") return null;
    canvas = doc.createElement("canvas");
    canvas.className = "sky-canvas";
    canvas.setAttribute?.("aria-hidden", "true");
    // PR 60: primeiro filho do #map = atrás do canvas do
    // MapLibre (que entra depois) e de qualquer marcador.
    if (typeof host.insertBefore === "function" && host.firstChild)
      host.insertBefore(canvas, host.firstChild);
    else if (typeof host.appendChild === "function") host.appendChild(canvas);
    ctx = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
    return canvas;
  }

  function viewport() {
    const host = getEl("map");
    return {
      w: (host && (host.clientWidth || host.offsetWidth)) || 0,
      h: (host && (host.clientHeight || host.offsetHeight)) || 0,
    };
  }

  function pitchBearing() {
    const m = runtime && runtime.map;
    return {
      pitch: m && typeof m.getPitch === "function" ? m.getPitch() : 0,
      bearing: m && typeof m.getBearing === "function" ? m.getBearing() : 0,
    };
  }

  function insideInterior() {
    return typeof hooks.isInsideInterior === "function" && hooks.isInsideInterior();
  }

  function sceneSnapshot(scene) {
    return {
      top: hexRgb(scene.top), horizon: hexRgb(scene.horizon),
      sun: scene.sun, moon: scene.moon, stars: scene.stars, darken: scene.darken,
    };
  }

  /** Um redesenho. Chamado pelo rAF como o navegador chama. */
  function tickSky(t) {
    const now = typeof t === "number" ? t : nowFn();
    const { pitch, bearing } = pitchBearing();
    const frac = insideInterior() ? 0 : horizonFraction(pitch);
    if ((doc && doc.hidden) || insideInterior()) {
      if (ctx && canvas && !cleared) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        cleared = true;
      }
      lastT = now;
      return false;
    }
    if (now - lastDraw < SKY_REDRAW_MS && shown) return true; // throttle
    if (!ensureCanvas() || !ctx) return false;
    const { w, h } = viewport();
    if (!w || !h) return false;
    const dpr = Math.min(1.5, (hooks.devicePixelRatio || 1) || 1);
    const cw = Math.round(w * dpr), ch = Math.round(h * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    const scene = skySceneFor(state);
    const key = `${state.lightPreset}|${scene.weather}|${scene.horizon}`;
    if (!shown) {
      shown = sceneSnapshot(scene);
      targetKey = key;
    } else if (key !== targetKey) {
      transitionFrom = shown;
      transitionStart = now;
      targetKey = key;
    }
    const target = sceneSnapshot(scene);
    if (transitionFrom) {
      const f = Math.min(1, Math.max(0, (now - transitionStart) / SKY_TRANSITION_MS));
      const e = f * f * (3 - 2 * f); // smoothstep
      shown = {
        top: transitionFrom.top.map((v, i) => lerp(v, target.top[i], e)),
        horizon: transitionFrom.horizon.map((v, i) => lerp(v, target.horizon[i], e)),
        sun: lerp(transitionFrom.sun, target.sun, e),
        moon: lerp(transitionFrom.moon, target.moon, e),
        stars: lerp(transitionFrom.stars, target.stars, e),
        darken: lerp(transitionFrom.darken, target.darken, e),
      };
      if (f >= 1) transitionFrom = null;
    } else {
      shown = target;
    }

    const dt = Math.min(0.5, Math.max(0, (now - lastT) / 1000 || 0));
    lastT = now;
    lastDraw = now;
    draws++;

    const skyH = Math.ceil(h * frac);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    cleared = false;
    // PR 60: tela inteira atrás do mapa. Gradiente do topo até
    // a linha do horizonte; abaixo dela, a cor do horizonte
    // (tingida pelo chão) segue até o fim — é o fundo onde o
    // mapa não desenha chão, sem linha de corte sobre objetos:
    // quem cruza o horizonte é desenhado pelo mapa, por cima.
    const grad = ctx.createLinearGradient
      ? ctx.createLinearGradient(0, 0, 0, Math.max(1, skyH))
      : null;
    if (grad && typeof grad.addColorStop === "function") {
      grad.addColorStop(0, mixRgb(shown.top, shown.top, 0));
      grad.addColorStop(1, mixRgb(shown.horizon, shown.horizon, 0));
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = mixRgb(shown.horizon, shown.horizon, 0);
    }
    ctx.fillRect(0, 0, w, Math.max(1, skyH));
    ctx.fillStyle = mixRgb(shown.horizon, shown.horizon, 0);
    if (skyH < h) ctx.fillRect(0, skyH, w, h - skyH);
    if (shown.darken > 0.01) {
      ctx.fillStyle = `rgba(10,14,26,${shown.darken.toFixed(3)})`;
      ctx.fillRect(0, 0, w, Math.max(1, skyH));
    }
    // Astros/nuvens/estrelas vivem só acima do horizonte.
    if (skyH <= 0) return true;
    if (typeof ctx.save === "function" && typeof ctx.beginPath === "function" &&
        typeof ctx.rect === "function" && typeof ctx.clip === "function") {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, skyH);
      ctx.clip();
    }

    // Estrelas discretas (só noite/entardecer tardio).
    if (shown.stars > 0.02) {
      ctx.fillStyle = "#ffffff";
      for (let i = 0; i < MAX_STARS; i++) {
        const y = stars[i * 4 + 1] * skyH;
        const tw = 0.55 + 0.45 * Math.sin(now / 900 + stars[i * 4 + 3]);
        ctx.globalAlpha = shown.stars * tw * (1 - y / (skyH * 1.4));
        ctx.beginPath();
        ctx.arc(stars[i * 4] * w, y, stars[i * 4 + 2], 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // Sol e lua (azimute do mundo; some atrás do observador).
    const astro = (alpha, azimuth, heightFrac, r, color, crescent) => {
      if (alpha <= 0.02) return;
      const pos = astroScreenPos(azimuth, bearing, heightFrac);
      const a = alpha * pos.alpha;
      if (a <= 0.02) return;
      const x = pos.xFrac * w;
      const y = skyH * (1 - pos.yFrac);
      ctx.globalAlpha = a;
      if (!crescent && ctx.createRadialGradient) {
        const glow = ctx.createRadialGradient(x, y, r * 0.4, x, y, r * 3.2);
        glow.addColorStop(0, "rgba(255,220,130,0.55)");
        glow.addColorStop(1, "rgba(255,220,130,0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, r * 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      if (crescent) {
        ctx.globalAlpha = a * 0.92;
        ctx.fillStyle = mixRgb(shown.top, shown.horizon, 0.35);
        ctx.beginPath();
        ctx.arc(x + r * 0.45, y - r * 0.22, r * 0.86, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    astro(shown.sun, scene.sunAzimuth, scene.sunHeight, scene.sunR, scene.sunColor, false);
    astro(shown.moon, scene.moonAzimuth, 0.66, 17, "#f4f1e4", true);

    // Nuvens: 4 elipses por nuvem, deriva lenta com wrap.
    const count = Math.min(MAX_CLOUDS, scene.cloudCount);
    ctx.fillStyle = scene.cloud;
    for (let i = 0; i < count; i++) {
      const o = i * 4;
      clouds[o] = (clouds[o] + clouds[o + 3] * dt) % 1.3;
      const cx = (clouds[o] - 0.15) * w;
      const cy = clouds[o + 1] * skyH;
      const s = clouds[o + 2] * Math.min(1, w / 900 + 0.45);
      ctx.globalAlpha = scene.cloudAlpha;
      ctx.beginPath();
      for (const [dx, dy, rx, ry] of [[0, 0, 62, 17], [-42, 5, 40, 13], [44, 5, 44, 14], [6, -12, 38, 15]]) {
        if (typeof ctx.ellipse === "function")
          ctx.ellipse(cx + dx * s, cy + dy * s, rx * s, ry * s, 0, 0, Math.PI * 2);
        else ctx.arc(cx + dx * s, cy + dy * s, rx * s, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (typeof ctx.restore === "function") ctx.restore();
    return true;
  }

  function frame(t) {
    if (!running) return;
    const visible = tickSky(typeof t === "number" ? t : nowFn());
    const { pitch } = pitchBearing();
    // Sem horizonte e sem transição, um desenho basta (fundo
    // atrás do mapa): loop parado, custo zero no jogo normal.
    if (!visible || (horizonFraction(pitch) <= 0 && !transitionFrom)) {
      running = false;
      return;
    }
    if (raf) raf(frame);
  }

  /**
   * Reavalia o céu (período/tempo/pitch mudaram). Barato: só
   * liga o loop quando há horizonte na tela; fora isso limpa
   * uma vez e para. Chamado pelo applyMapLight (período/paleta/
   * sync), pelo applyWeather e pelo move do mapa (pitch/giro).
   */
  function applySky() {
    // PR 60: o céu é o fundo — existe mesmo sem horizonte na
    // tela (aparece onde o mapa não tem chão). Só o interior
    // esconde (teto existe).
    const visible = !insideInterior();
    const c = ensureCanvas();
    if (c && c.style) c.style.display = visible ? "" : "none";
    if (!visible) {
      if (ctx && canvas && !cleared) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        cleared = true;
      }
      // Interior: ao sair, o céu já nasce no período vigente.
      shown = null;
      targetKey = "";
      transitionFrom = null;
      return false;
    }
    lastDraw = -1e9; // redesenha já no próximo frame
    if (!running && raf) {
      running = true;
      lastT = nowFn();
      raf(frame);
    } else if (!raf) {
      tickSky(nowFn());
    }
    return true;
  }

  return {
    applySky,
    tickSky,
    _debug: {
      get running() { return running; },
      get canvas() { return canvas; },
      get draws() { return draws; },
      get shown() { return shown; },
      get cleared() { return cleared; },
    },
  };
}

export default createSky;
