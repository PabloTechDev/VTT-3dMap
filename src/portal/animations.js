/**
 * Xandre — src/portal/animations.js
 * PR 13 (Painel / portal — identidade visual do XPRPG, reconstruída)
 *
 * O comportamento interativo da landing do XPRPG, reescrito do
 * zero (não é cópia do legado — ver docs/XPRPG-DESIGN.md):
 *
 * 1. Navbar que encolhe e escurece ao rolar: o `index.html`
 *    do XPRPG liga `scroll` e adiciona `.scrolled` ao header
 *    quando `window.scrollY > 50` (o header passa de 90px
 *    transparente para 70px preto com blur — a transição de
 *    0.6s com o easing expo-out é o que dá a fluidez).
 * 2. Tema claro/escuro: `body.dark-mode` (vars invertidas em
 *    `styles/tokens.css`), persistido em localStorage — no
 *    XPRPG a chave é `xprpg_theme`; aqui é `xandre_theme`,
 *    mesmo comportamento. O botão gira 15° no hover (CSS).
 * 3. Menu mobile: o hambúrguer vira um X e abre o painel de
 *    navegação flutuante; clicar num link ou fora fecha.
 * 4. Estrelas cadentes: a cada 300 ms nasce uma estrela na
 *    `#star-container` (linha de 100px, Web Animations API,
 *    2–4 s, `translate(500px, 500px) rotate(45deg)`), removida
 *    no `onfinish` — só no modo escuro, como no XPRPG. Sem
 *    `animate` (ou sem `document`), usa a animação CSS
 *    `.shooting-star` como fallback.
 * 5. Reveal-on-scroll: ADIÇÃO NOVA do PR 13 (não existia no
 *    legado): elementos `[data-reveal]` entram com fade +
 *    subida de 24px via `IntersectionObserver`; sem observer,
 *    tudo aparece na hora (fallback). Respeita
 *    `prefers-reduced-motion` pelo CSS.
 *
 * Tudo injetável e testável: `document`, `window`,
 * `localStorage`, `IntersectionObserver`, relógios e
 * `Math.random` vêm de `ctx` (ou dos globais do navegador).
 * Sem documento, tudo sai sem efeito — nunca lança.
 * `destroy()` remove os listeners, o intervalo das estrelas
 * e desconecta o observer.
 */

"use strict";

export const THEME_KEY = "xandre_theme";
export const SCROLL_THRESHOLD = 50;
export const STAR_INTERVAL_MS = 300;

/** Cria o controlador de animações do portal. `ctx` (tudo opcional). */
export function createAnimations(ctx = {}) {
  const doc =
    ctx.document !== undefined
      ? ctx.document
      : typeof document !== "undefined"
        ? document
        : null;
  const win =
    ctx.window !== undefined
      ? ctx.window
      : typeof window !== "undefined"
        ? window
        : null;
  const storage =
    ctx.storage !== undefined
      ? ctx.storage
      : typeof localStorage !== "undefined"
        ? localStorage
        : null;
  const Observer =
    ctx.IntersectionObserver !== undefined
      ? ctx.IntersectionObserver
      : typeof IntersectionObserver !== "undefined"
        ? IntersectionObserver
        : null;
  const later = ctx.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const every = ctx.setInterval || ((fn, ms) => setInterval(fn, ms));
  const clearEvery = ctx.clearInterval || ((id) => clearInterval(id));
  const random = ctx.random || Math.random;

  const body = doc ? doc.body : null;
  let theme = "light";
  let starTimer = null;
  let observer = null;
  let bound = false;

  // --- tema ------------------------------------------------------------
  function syncThemeIcons() {
    if (!doc || typeof doc.querySelectorAll !== "function") return;
    const dark = theme === "dark";
    for (const el of doc.querySelectorAll("[data-theme-icon]")) {
      const icon = el.dataset ? el.dataset.themeIcon : el.getAttribute ? el.getAttribute("data-theme-icon") : null;
      if (!icon || !el.classList) continue;
      // Lua aparece no claro (clique → escuro); sol no escuro.
      el.classList.toggle("hidden", icon === "moon" ? dark : !dark);
    }
  }

  function applyTheme(next) {
    theme = next === "dark" ? "dark" : "light";
    if (body && body.classList) body.classList.toggle("dark-mode", theme === "dark");
    if (storage && typeof storage.setItem === "function") {
      try {
        storage.setItem(THEME_KEY, theme);
      } catch (e) {
        void e;
      }
    }
    syncThemeIcons();
    if (theme === "dark") startStars();
    else stopStars();
    return theme;
  }

  function toggleTheme() {
    return applyTheme(theme === "dark" ? "light" : "dark");
  }

  function readTheme() {
    let saved = null;
    if (storage && typeof storage.getItem === "function") {
      try {
        saved = storage.getItem(THEME_KEY);
      } catch (e) {
        void e;
      }
    }
    return saved === "dark" ? "dark" : "light";
  }

  // --- navbar ao rolar ---------------------------------------------------
  function onScroll() {
    const nav = doc ? doc.getElementById("navbar") : null;
    if (!nav || !nav.classList) return;
    const y = win && typeof win.scrollY === "number" ? win.scrollY : 0;
    nav.classList.toggle("scrolled", y > SCROLL_THRESHOLD);
  }

  // --- menu mobile -------------------------------------------------------
  // PR 15 (Frente B): o botão sincroniza `aria-expanded` com o estado
  // do menu (antes o leitor de tela não sabia se estava aberto).
  function syncMenuExpanded() {
    const toggle = doc ? doc.getElementById("mobile-menu-toggle") : null;
    const nav = doc ? doc.getElementById("navbar") : null;
    if (!toggle || !nav || !nav.classList || typeof toggle.setAttribute !== "function") return;
    toggle.setAttribute(
      "aria-expanded",
      nav.classList.contains("menu-open") ? "true" : "false",
    );
  }

  function closeMenu() {
    const nav = doc ? doc.getElementById("navbar") : null;
    if (nav && nav.classList) nav.classList.remove("menu-open");
    syncMenuExpanded();
  }

  function onDocClick(e) {
    const nav = doc ? doc.getElementById("navbar") : null;
    if (!nav || !e || !e.target || typeof e.target.closest !== "function") return;
    if (!e.target.closest("#navbar")) closeMenu();
  }

  function bindMobileMenu() {
    if (!doc) return;
    const toggle = doc.getElementById("mobile-menu-toggle");
    const nav = doc.getElementById("navbar");
    if (toggle && typeof toggle.addEventListener === "function") {
      toggle.addEventListener("click", (e) => {
        if (e && typeof e.stopPropagation === "function") e.stopPropagation();
        if (nav && nav.classList) nav.classList.toggle("menu-open");
        syncMenuExpanded();
      });
    }
    if (typeof doc.querySelectorAll === "function") {
      for (const link of doc.querySelectorAll(".nav-links a")) {
        if (typeof link.addEventListener === "function") {
          link.addEventListener("click", closeMenu);
        }
      }
    }
  }

  // --- estrelas cadentes ---------------------------------------------------
  function createStar() {
    if (!doc) return null;
    const container = doc.getElementById("star-container");
    if (!container) return null;
    const star = doc.createElement("div");
    star.className = "shooting-star";
    star.style.left = `${random() * 100}%`;
    star.style.top = `${random() * 100}%`;
    container.appendChild(star);
    const duration = 2000 + random() * 2000;
    if (typeof star.animate === "function") {
      const anim = star.animate(
        [
          { transform: "translate(0,0) rotate(45deg)", opacity: 0 },
          { transform: "translate(100px, 100px) rotate(45deg)", opacity: 1, offset: 0.1 },
          { transform: "translate(500px, 500px) rotate(45deg)", opacity: 0 },
        ],
        { duration, easing: "ease-out" },
      );
      if (anim) anim.onfinish = () => star.remove();
      else later(() => star.remove(), duration);
    } else {
      // Fallback CSS: a classe `.shooting-star` já anima
      // (`star-fall`, 3 s) — só remove o nó no fim.
      later(() => star.remove(), 3000);
    }
    return star;
  }

  function startStars() {
    if (starTimer !== null || !doc) return;
    starTimer = every(createStar, STAR_INTERVAL_MS);
  }

  function stopStars() {
    if (starTimer === null) return;
    clearEvery(starTimer);
    starTimer = null;
  }

  // --- reveal-on-scroll -----------------------------------------------------
  function revealAll() {
    if (!doc || typeof doc.querySelectorAll !== "function") return [];
    const els = doc.querySelectorAll("[data-reveal]");
    for (const el of els) {
      if (el.classList) el.classList.add("is-visible");
    }
    return els;
  }

  function bindReveal() {
    if (!doc || typeof doc.querySelectorAll !== "function") return;
    const els = doc.querySelectorAll("[data-reveal]");
    if (!els.length) return;
    if (!Observer) {
      revealAll();
      return;
    }
    observer = new Observer(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.target && entry.target.classList) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.15, rootMargin: "0px 0px -8% 0px" },
    );
    for (const el of els) {
      const delay = el.dataset ? el.dataset.revealDelay : null;
      if (delay && el.style) el.style.transitionDelay = `${delay}ms`;
      observer.observe(el);
    }
  }

  // --- ciclo de vida ----------------------------------------------------------
  function init() {
    if (bound) return;
    bound = true;
    theme = readTheme();
    if (body && body.classList) body.classList.toggle("dark-mode", theme === "dark");
    syncThemeIcons();
    if (win && typeof win.addEventListener === "function") {
      win.addEventListener("scroll", onScroll);
    }
    if (doc && typeof doc.addEventListener === "function") {
      doc.addEventListener("click", onDocClick);
    }
    if (typeof doc?.querySelectorAll === "function") {
      for (const btn of doc.querySelectorAll("[data-theme-toggle]")) {
        if (typeof btn.addEventListener === "function") {
          btn.addEventListener("click", toggleTheme);
        }
      }
    }
    bindMobileMenu();
    bindReveal();
    onScroll();
    if (theme === "dark") startStars();
  }

  function destroy() {
    bound = false;
    stopStars();
    if (win && typeof win.removeEventListener === "function") {
      win.removeEventListener("scroll", onScroll);
    }
    if (doc && typeof doc.removeEventListener === "function") {
      doc.removeEventListener("click", onDocClick);
    }
    if (observer && typeof observer.disconnect === "function") {
      observer.disconnect();
      observer = null;
    }
  }

  return {
    init,
    destroy,
    applyTheme,
    toggleTheme,
    getTheme: () => theme,
    onScroll,
    createStar,
    startStars,
    stopStars,
    revealAll,
    get starTimer() {
      return starTimer;
    },
  };
}

export default createAnimations;
