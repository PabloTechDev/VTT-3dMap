/**
 * Xandre — src/portal/auth.js
 * PR 12 (Painel / portal — index.html + portal.css + portal.js)
 *
 * Conta e login do portal, extraídos VERBATIM de `portal.js`:
 * `setup()` (inicializa o Firebase compat, persiste a sessão
 * LOCAL e escuta `onAuthStateChanged`), `setAuthMode` /
 * `openAuth` / `closeAuth` / `bindAuth` (modal de login,
 * cadastro, Google e reset de senha) e `displayName`.
 *
 * O Firebase NÃO é importado aqui: chega por `ctx` como
 * `firebaseConfig` (`window.JOJO_FIREBASE`) e `firebaseGlobal`
 * (`window.firebase`), exatamente como o `createCloud` do PR 10
 * faz — sem eles, `setup()` sai sem efeito e o modal avisa
 * que o Firebase não está configurado, como no original.
 * Sem documento, `bindAuth`/`openAuth` saem sem efeito.
 *
 * `state` é o estado compartilhado do portal (criado pelo
 * `main.js` do portal): `{ auth, db, user }` — o mesmo `st`
 * do original, sem `tab`/`rooms`/`loading` (esses vivem no
 * shell/campaigns). `hooks.onUserChanged` é chamado quando a
 * sessão muda (o `main.js` liga para o `renderShell`).
 */

"use strict";

export const AUTH_ERR = {
  "auth/invalid-email": "E-mail inválido.",
  "auth/missing-email": "Digite o e-mail.",
  "auth/missing-password": "Digite a senha.",
  "auth/weak-password": "Senha fraca: use pelo menos 6 caracteres.",
  "auth/email-already-in-use": "Este e-mail já tem conta. Use Entrar.",
  "auth/user-not-found": "E-mail ou senha incorretos.",
  "auth/wrong-password": "E-mail ou senha incorretos.",
  "auth/invalid-credential": "E-mail ou senha incorretos.",
  "auth/invalid-login-credentials": "E-mail ou senha incorretos.",
  "auth/too-many-requests": "Muitas tentativas. Espere um pouco e tente de novo.",
  "auth/network-request-failed": "Sem conexão com a internet.",
  "auth/popup-closed-by-user": "A janela do Google foi fechada.",
  "auth/cancelled-popup-request": "A janela do Google foi fechada.",
  "auth/popup-blocked": "O navegador bloqueou o pop-up. Libere pop-ups para este site.",
  "auth/unauthorized-domain": "Este endereço não está autorizado no Firebase (Authentication → Configurações → Domínios autorizados).",
  "auth/operation-not-allowed": "Esse tipo de login não está ativado no Firebase.",
};

export const authMsg = (e) => AUTH_ERR[e && e.code] || (e && e.message) || "Não foi possível concluir.";

export function createAuth({
  state,
  document: doc = null,
  getEl = null,
  window: win = null,
  firebaseConfig = null,
  firebaseGlobal = null,
  hooks = {},
} = {}) {
  if (!state) throw new Error("createAuth({ state }): state é obrigatório.");
  const get = getEl || (doc ? (id) => doc.getElementById(id) : () => null);
  const later = hooks.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const warn = hooks.warn || ((...args) => console.warn(...args));
  const FB = firebaseConfig || {};
  const firebase = firebaseGlobal || null;
  const CLOUD_OK = !!(FB.apiKey && FB.databaseURL && firebase);

  function displayName() {
    const u = state.user;
    return (u && (u.displayName || (u.email || "").split("@")[0])) || "";
  }

  // ---------- Firebase / conta ----------
  async function setup() {
    if (!CLOUD_OK) return;
    if (!firebase.apps.length) firebase.initializeApp(FB);
    state.auth = firebase.auth();
    try { await state.auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL); } catch (_) {}
    state.db = firebase.database();
    state.auth.onAuthStateChanged(async (u) => {
      if (u && u.isAnonymous) { // sessões anônimas da versão antiga não valem mais
        try { await state.auth.signOut(); } catch (_) {}
        return;
      }
      state.user = u || null;
      if (typeof hooks.onUserChanged === "function") hooks.onUserChanged();
    });
  }

  // ---------- login ----------
  let authMode = "login";
  function setAuthMode(mode) {
    authMode = mode;
    const login = mode === "login";
    const title = get("auth-title");
    if (!title) return;
    title.textContent = login ? "Entrar" : "Criar conta";
    get("auth-sub").textContent = login ? "Acesse sua conta para criar campanhas e jogar." : "Leva menos de um minuto. Sua conta guarda campanhas e personagens.";
    get("auth-submit").textContent = login ? "Entrar" : "Criar conta";
    get("auth-switch").textContent = login ? "Não tem conta? Criar conta" : "Já tem conta? Entrar";
    get("auth-form").elements.password.autocomplete = login ? "current-password" : "new-password";
    get("auth-err").textContent = "";
  }
  function openAuth(mode) {
    setAuthMode(mode || "login");
    const off = get("auth-off");
    if (off) off.hidden = CLOUD_OK;
    const modal = get("modal-auth");
    if (!modal) return;
    modal.hidden = false;
    // Entrada de mola (PR 13), igual ao openForm do ui.js.
    later(() => modal.classList.add("open"), 0);
    later(() => get("auth-form").elements.email.focus(), 30);
  }
  function closeAuth() {
    const modal = get("modal-auth");
    if (modal) {
      modal.classList.remove("open");
      modal.hidden = true;
    }
  }
  function bindAuth() {
    const form = get("auth-form"),
      err = get("auth-err");
    if (!form || !err) return;
    const msg = (t, ok) => {
      err.textContent = t || "";
      err.classList.toggle("ok", !!ok);
    };
    const busy = (b) => get("modal-auth").querySelectorAll("button").forEach((x) => { if (!x.hasAttribute("data-close")) x.disabled = b; });
    const run = async (fn) => {
      if (!CLOUD_OK) return msg("Firebase não configurado.");
      msg("");
      busy(true);
      try {
        await fn();
        form.elements.password.value = "";
        closeAuth();
      } catch (e) {
        warn(e);
        msg(authMsg(e));
      }
      busy(false);
    };
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const email = form.elements.email.value.trim(),
        pass = form.elements.password.value;
      run(() => (authMode === "login" ? state.auth.signInWithEmailAndPassword(email, pass) : state.auth.createUserWithEmailAndPassword(email, pass)));
    });
    get("auth-google").addEventListener("click", () => run(() => state.auth.signInWithPopup(new firebase.auth.GoogleAuthProvider())));
    get("auth-switch").addEventListener("click", () => setAuthMode(authMode === "login" ? "signup" : "login"));
    get("auth-reset").addEventListener("click", async () => {
      const email = form.elements.email.value.trim();
      if (!email) return msg("Digite seu e-mail acima e clique de novo.");
      try {
        await state.auth.sendPasswordResetEmail(email);
        msg("Enviamos um e-mail para você redefinir a senha.", true);
      } catch (e) {
        msg(authMsg(e));
      }
    });
    get("modal-auth").addEventListener("click", (e) => {
      if (e.target === get("modal-auth") || e.target.closest("[data-close]")) closeAuth();
    });
    if (doc) {
      doc.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !get("modal-auth").hidden) closeAuth();
      });
    }
  }

  return {
    setup,
    authMsg,
    displayName,
    setAuthMode,
    openAuth,
    closeAuth,
    bindAuth,
    isCloudOk: () => CLOUD_OK,
    getMode: () => authMode,
  };
}
