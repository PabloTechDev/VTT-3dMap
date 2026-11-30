/* ==========================================================================
   JoJo VTT — Página inicial e painel (index.html)
   - Login (e-mail/senha e Google) com o mesmo Firebase do mapa.
   - Campanhas: salas em que a conta é a mestra (rooms/{código}/meta.master).
   - Personagens: salas em que a conta entrou como jogador.
   - Índice "minhas salas": userRooms/{uid}/{código} (regra nova no Firebase),
     com cópia no localStorage como reserva caso a regra ainda não esteja publicada.
   ========================================================================== */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const FB = window.JOJO_FIREBASE || {};
  const CLOUD_OK = !!(FB.apiKey && FB.databaseURL && window.firebase);
  const MAP = "mapa3d.html";
  const ONLINE_KEY = "jojo_vtt_online_v1"; // mesma chave que o mapa usa para "voltar direto à mesa"

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  const st = { auth: null, db: null, user: null, tab: "inicio", rooms: [], loading: false };

  const AUTH_ERR = {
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
  const authMsg = (e) => AUTH_ERR[e && e.code] || (e && e.message) || "Não foi possível concluir.";

  // ---------- avisos ----------
  function toast(msg, kind) {
    const t = document.createElement("div");
    t.className = `toast ${kind || ""}`;
    t.textContent = msg;
    $("toasts").appendChild(t);
    setTimeout(() => t.remove(), 3800);
  }

  // ---------- modal de formulário genérico ----------
  /** fields: [{name,label,placeholder,value,maxlength,upper}] → Promise com {name:valor} ou null (cancelado). */
  function openForm({ title, sub, fields = [], confirm = "Confirmar", validate }) {
    return new Promise((resolve) => {
      const modal = $("modal-form"),
        form = $("form-box"),
        err = $("form-err");
      $("form-title").textContent = title;
      $("form-sub").textContent = sub || "";
      $("form-sub").hidden = !sub;
      $("form-ok").textContent = confirm;
      err.textContent = "";
      $("form-fields").innerHTML = fields
        .map(
          (f) =>
            `<label>${esc(f.label)}<input name="${esc(f.name)}" type="text" maxlength="${f.maxlength || 40}" placeholder="${esc(f.placeholder || "")}" value="${esc(f.value || "")}" ${f.upper ? 'style="text-transform:uppercase"' : ""} /></label>`,
        )
        .join("");
      modal.hidden = false;
      const first = form.querySelector("input");
      if (first) setTimeout(() => first.focus(), 30);
      const done = (val) => {
        modal.hidden = true;
        form.removeEventListener("submit", onSubmit);
        modal.removeEventListener("click", onClick);
        document.removeEventListener("keydown", onKey);
        resolve(val);
      };
      const onSubmit = (e) => {
        e.preventDefault();
        const out = {};
        fields.forEach((f) => {
          let v = String(form.elements[f.name].value || "").trim();
          if (f.upper) v = v.toUpperCase();
          out[f.name] = v;
        });
        const bad = validate ? validate(out) : "";
        if (bad) {
          err.textContent = bad;
          return;
        }
        done(out);
      };
      const onClick = (e) => {
        if (e.target === modal || e.target.closest("[data-close]")) done(null);
      };
      const onKey = (e) => {
        if (e.key === "Escape") done(null);
      };
      form.addEventListener("submit", onSubmit);
      modal.addEventListener("click", onClick);
      document.addEventListener("keydown", onKey);
    });
  }

  // ---------- Firebase / conta ----------
  async function setup() {
    if (!CLOUD_OK) return;
    if (!window.firebase.apps.length) window.firebase.initializeApp(FB);
    st.auth = window.firebase.auth();
    try { await st.auth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL); } catch (_) {}
    st.db = window.firebase.database();
    st.auth.onAuthStateChanged(async (u) => {
      if (u && u.isAnonymous) { // sessões anônimas da versão antiga não valem mais
        try { await st.auth.signOut(); } catch (_) {}
        return;
      }
      st.user = u || null;
      renderShell();
    });
  }

  function displayName() {
    const u = st.user;
    return (u && (u.displayName || (u.email || "").split("@")[0])) || "";
  }

  // ---------- índice "minhas salas" ----------
  const idxKey = () => `jojo_portal_idx_v1_${st.user.uid}`;
  const idxLocalGet = () => { try { return JSON.parse(localStorage.getItem(idxKey()) || "{}") || {}; } catch (_) { return {}; } };
  const idxLocalSet = (o) => { try { localStorage.setItem(idxKey(), JSON.stringify(o)); } catch (_) {} };

  async function addIndex(code, data) {
    const row = { ...data, t: Date.now() };
    const loc = idxLocalGet();
    loc[code] = { ...(loc[code] || {}), ...row };
    idxLocalSet(loc);
    try { await st.db.ref(`userRooms/${st.user.uid}/${code}`).update(row); } catch (e) { console.warn("userRooms (publique a regra nova):", e.message); }
  }
  async function removeIndex(code) {
    const loc = idxLocalGet();
    delete loc[code];
    idxLocalSet(loc);
    try { await st.db.ref(`userRooms/${st.user.uid}/${code}`).remove(); } catch (_) {}
  }
  async function loadIndex() {
    let remote = {};
    try { remote = (await st.db.ref(`userRooms/${st.user.uid}`).once("value")).val() || {}; } catch (_) {}
    return { ...idxLocalGet(), ...remote };
  }

  async function loadRooms() {
    if (!st.user) return;
    st.loading = true;
    renderTab();
    const uid = st.user.uid;
    const idx = await loadIndex();
    const out = [];
    await Promise.all(
      Object.entries(idx).map(async ([code, info]) => {
        try {
          const meta = (await st.db.ref(`rooms/${code}/meta`).once("value")).val();
          if (!meta) return removeIndex(code); // sala encerrada
          const master = meta.master === uid;
          if (info.role === "master" && !master) return removeIndex(code);
          const e = { code, master, name: meta.name || `Campanha ${code}`, created: meta.created || 0, t: info.t || 0 };
          if (master) {
            const ps = (await st.db.ref(`rooms/${code}/players`).once("value")).val() || {};
            e.players = Object.keys(ps).length;
          } else {
            const me = (await st.db.ref(`rooms/${code}/players/${uid}`).once("value")).val() || {};
            e.char = me.name || info.name || "Sem nome";
          }
          out.push(e);
        } catch (err) {
          console.warn("Sala", code, err.message);
          out.push({ code, master: info.role === "master", name: info.name || `Campanha ${code}`, char: info.name || "Sem nome", players: 0, t: info.t || 0 });
        }
      }),
    );
    out.sort((a, b) => (b.t || 0) - (a.t || 0));
    st.rooms = out;
    st.loading = false;
    renderTab();
  }

  // ---------- ações ----------
  const randomCode = () => {
    const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let c = "";
    for (let i = 0; i < 6; i++) c += A[Math.floor(Math.random() * A.length)];
    return c;
  };

  async function createCampaign() {
    const v = await openForm({
      title: "Nova campanha",
      sub: "Dê um nome para a sua campanha. Você pode abrir a mesa em seguida.",
      fields: [{ name: "name", label: "Nome da campanha", placeholder: "Ex.: Fontes do Ipiranga", maxlength: 40 }],
      confirm: "Criar campanha",
      validate: (o) => (o.name ? "" : "Digite um nome."),
    });
    if (!v) return;
    try {
      let code = "";
      for (let i = 0; i < 8; i++) {
        code = randomCode();
        if (!(await st.db.ref(`rooms/${code}/meta`).once("value")).exists()) break;
      }
      await st.db.ref(`rooms/${code}/meta`).set({ master: st.user.uid, created: Date.now(), name: v.name });
      await addIndex(code, { role: "master", name: v.name });
      toast("Campanha criada.", "ok");
      st.tab = "campanhas";
      renderShell();
      loadRooms();
    } catch (e) {
      console.warn(e);
      toast("Não foi possível criar a campanha. Confira as regras do Firebase.", "warn");
    }
  }

  async function deleteCampaign(code) {
    const room = st.rooms.find((r) => r.code === code);
    const v = await openForm({
      title: "Excluir campanha?",
      sub: `"${room ? room.name : code}" será apagada com os celulares, contatos e conversas dos jogadores. Isso não pode ser desfeito. Digite o código ${code} para confirmar.`,
      fields: [{ name: "c", label: "Código da campanha", placeholder: code, maxlength: 8, upper: true }],
      confirm: "Excluir",
      validate: (o) => (o.c === code ? "" : "O código não confere."),
    });
    if (!v) return;
    try {
      await st.db.ref(`rooms/${code}`).remove();
      await removeIndex(code);
      try { if (localStorage.getItem("jojo_vtt_room_v1") === code) localStorage.removeItem("jojo_vtt_room_v1"); } catch (_) {}
      toast("Campanha excluída.", "ok");
      loadRooms();
    } catch (e) {
      console.warn(e);
      toast("Não foi possível excluir.", "warn");
    }
  }

  const playerLink = (code) => new URL(`${MAP}?view=players&room=${code}`, location.href).toString();

  function copyLink(code) {
    const link = playerLink(code);
    if (navigator.clipboard) navigator.clipboard.writeText(link).then(() => toast("Link copiado. Envie para os jogadores.", "ok"), () => window.prompt("Link da campanha:", link));
    else window.prompt("Link da campanha:", link);
  }

  function openMaster(code) {
    location.href = `${MAP}?room=${code}`;
  }

  function openPlayer(code, name) {
    try { localStorage.setItem(ONLINE_KEY, JSON.stringify({ room: code, name, uid: st.user.uid })); } catch (_) {}
    location.href = `${MAP}?view=players&room=${code}`;
  }

  async function joinByCode() {
    const v = await openForm({
      title: "Entrar em uma campanha",
      sub: "Peça o código (6 letras) ao mestre e escolha o nome do seu personagem.",
      fields: [
        { name: "code", label: "Código da campanha", placeholder: "Ex.: K7X2QM", maxlength: 8, upper: true },
        { name: "name", label: "Nome do personagem", placeholder: "Ex.: Breno", maxlength: 24, value: displayName().slice(0, 24) },
      ],
      confirm: "Entrar",
      validate: (o) => (o.code.length < 4 ? "Digite o código da campanha." : !o.name ? "Digite o nome do personagem." : ""),
    });
    if (!v) return;
    try {
      const meta = (await st.db.ref(`rooms/${v.code}/meta`).once("value")).val();
      if (!meta) return toast("Campanha não encontrada. Confira o código.", "warn");
      if (meta.master === st.user.uid) return openMaster(v.code);
      openPlayer(v.code, v.name);
    } catch (e) {
      console.warn(e);
      toast("Não foi possível entrar na campanha.", "warn");
    }
  }

  async function renameCharacter(code) {
    const r = st.rooms.find((x) => x.code === code);
    const v = await openForm({
      title: "Renomear personagem",
      fields: [{ name: "name", label: "Nome do personagem", maxlength: 24, value: r ? r.char : "" }],
      confirm: "Salvar",
      validate: (o) => (o.name ? "" : "Digite um nome."),
    });
    if (!v) return;
    try {
      await st.db.ref(`rooms/${code}/players/${st.user.uid}`).update({ name: v.name });
    } catch (e) { console.warn(e); }
    await addIndex(code, { name: v.name });
    toast("Personagem atualizado.", "ok");
    loadRooms();
  }

  async function leaveCampaign(code) {
    const r = st.rooms.find((x) => x.code === code);
    const v = await openForm({
      title: "Tirar da lista?",
      sub: `"${r ? r.name : code}" some desta lista. Seu personagem e seu número continuam salvos na campanha: se entrar de novo com o código, tudo volta.`,
      confirm: "Tirar da lista",
    });
    if (!v) return;
    await removeIndex(code);
    loadRooms();
  }

  // ---------- telas ----------
  function renderShell() {
    const logged = !!st.user;
    $("landing").hidden = logged;
    $("app").hidden = !logged;
    if (!logged) return;
    $("who").textContent = st.user.email || displayName();
    setTab(st.tab, true);
    loadRooms();
  }

  function setTab(tab, silent) {
    st.tab = tab;
    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("is-on", b.dataset.tab === tab));
    ["inicio", "campanhas", "personagens"].forEach((t) => ($(`tab-${t}`).hidden = t !== tab));
    if (!silent) window.scrollTo({ top: 0 });
    renderTab();
  }

  function renderTab() {
    if (!st.user) return;
    const masters = st.rooms.filter((r) => r.master),
      chars = st.rooms.filter((r) => !r.master);
    const loading = '<p class="loading">Carregando…</p>';

    if (st.tab === "inicio") {
      $("tab-inicio").innerHTML = `
        <div class="panel-head"><div><h1>Olá, ${esc(displayName())}</h1><p>O que vamos jogar hoje?</p></div></div>
        <div class="stats">
          <div class="stat"><b>${st.loading ? "–" : masters.length}</b><span>Campanhas que você mestra</span></div>
          <div class="stat"><b>${st.loading ? "–" : chars.length}</b><span>Personagens em campanhas</span></div>
        </div>
        <div class="quick">
          <button type="button" class="card" data-act="new"><div class="card-ico">＋</div><h3>Criar campanha</h3><p>Monte uma nova mesa e convide seus jogadores por link.</p></button>
          <button type="button" class="card" data-go="campanhas"><div class="card-ico">⚑</div><h3>Minhas campanhas</h3><p>Abra a mesa de uma campanha que você mestra.</p></button>
          <button type="button" class="card" data-act="join"><div class="card-ico">♟</div><h3>Entrar com um código</h3><p>Recebeu um código do mestre? Entre com o seu personagem.</p></button>
        </div>`;
      return;
    }

    if (st.tab === "campanhas") {
      $("tab-campanhas").innerHTML = `
        <div class="panel-head"><div><h1>Campanhas</h1><p>Mesas em que você é o mestre.</p></div>
          <button type="button" class="btn btn-gold" data-act="new">+ Nova campanha</button></div>
        ${
          st.loading
            ? loading
            : masters.length
              ? `<div class="list">${masters
                  .map(
                    (r) => `<article class="item" data-code="${esc(r.code)}">
                  <div class="item-top"><div><h3>${esc(r.name)}</h3><small>${r.players || 0} jogador(es) na mesa</small></div><span class="badge" title="Código da campanha">${esc(r.code)}</span></div>
                  <div class="item-actions">
                    <button type="button" class="btn btn-gold btn-sm" data-act="open-master">Abrir mesa</button>
                    <button type="button" class="btn btn-sm" data-act="copy">Copiar link</button>
                    <button type="button" class="btn btn-danger btn-sm" data-act="delete">Excluir</button>
                  </div></article>`,
                  )
                  .join("")}</div>`
              : `<div class="empty"><h3>Nenhuma campanha ainda</h3><p>Crie a sua primeira mesa e convide os jogadores.</p><button type="button" class="btn btn-gold" data-act="new">Criar campanha</button></div>`
        }`;
      return;
    }

    $("tab-personagens").innerHTML = `
      <div class="panel-head"><div><h1>Personagens</h1><p>Seus personagens, separados por campanha.</p></div>
        <button type="button" class="btn btn-gold" data-act="join">+ Entrar em campanha</button></div>
      ${
        st.loading
          ? loading
          : chars.length
            ? `<div class="list">${chars
                .map(
                  (r) => `<article class="item" data-code="${esc(r.code)}">
                <div class="item-top"><div><h3>${esc(r.char)}</h3><small>Campanha: ${esc(r.name)}</small></div><span class="badge" title="Código da campanha">${esc(r.code)}</span></div>
                <div class="item-actions">
                  <button type="button" class="btn btn-gold btn-sm" data-act="open-player">Entrar na mesa</button>
                  <button type="button" class="btn btn-sm" data-act="rename">Renomear</button>
                  <button type="button" class="btn btn-danger btn-sm" data-act="leave">Tirar da lista</button>
                </div></article>`,
                )
                .join("")}</div>`
            : `<div class="empty"><h3>Nenhum personagem ainda</h3><p>Quando você entrar em uma campanha como jogador, o personagem aparece aqui.</p><button type="button" class="btn btn-gold" data-act="join">Entrar com um código</button></div>`
      }`;
  }

  // ---------- login ----------
  let authMode = "login";
  function setAuthMode(mode) {
    authMode = mode;
    const login = mode === "login";
    $("auth-title").textContent = login ? "Entrar" : "Criar conta";
    $("auth-sub").textContent = login ? "Acesse sua conta para criar campanhas e jogar." : "Leva menos de um minuto. Sua conta guarda campanhas e personagens.";
    $("auth-submit").textContent = login ? "Entrar" : "Criar conta";
    $("auth-switch").textContent = login ? "Não tem conta? Criar conta" : "Já tem conta? Entrar";
    $("auth-form").elements.password.autocomplete = login ? "current-password" : "new-password";
    $("auth-err").textContent = "";
  }
  function openAuth(mode) {
    setAuthMode(mode || "login");
    $("auth-off").hidden = CLOUD_OK;
    $("modal-auth").hidden = false;
    setTimeout(() => $("auth-form").elements.email.focus(), 30);
  }
  function closeAuth() {
    $("modal-auth").hidden = true;
  }
  function bindAuth() {
    const form = $("auth-form"),
      err = $("auth-err");
    const msg = (t, ok) => {
      err.textContent = t || "";
      err.classList.toggle("ok", !!ok);
    };
    const busy = (b) => $("modal-auth").querySelectorAll("button").forEach((x) => { if (!x.hasAttribute("data-close")) x.disabled = b; });
    const run = async (fn) => {
      if (!CLOUD_OK) return msg("Firebase não configurado.");
      msg("");
      busy(true);
      try {
        await fn();
        form.elements.password.value = "";
        closeAuth();
      } catch (e) {
        console.warn(e);
        msg(authMsg(e));
      }
      busy(false);
    };
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const email = form.elements.email.value.trim(),
        pass = form.elements.password.value;
      run(() => (authMode === "login" ? st.auth.signInWithEmailAndPassword(email, pass) : st.auth.createUserWithEmailAndPassword(email, pass)));
    });
    $("auth-google").addEventListener("click", () => run(() => st.auth.signInWithPopup(new window.firebase.auth.GoogleAuthProvider())));
    $("auth-switch").addEventListener("click", () => setAuthMode(authMode === "login" ? "signup" : "login"));
    $("auth-reset").addEventListener("click", async () => {
      const email = form.elements.email.value.trim();
      if (!email) return msg("Digite seu e-mail acima e clique de novo.");
      try {
        await st.auth.sendPasswordResetEmail(email);
        msg("Enviamos um e-mail para você redefinir a senha.", true);
      } catch (e) {
        msg(authMsg(e));
      }
    });
    $("modal-auth").addEventListener("click", (e) => {
      if (e.target === $("modal-auth") || e.target.closest("[data-close]")) closeAuth();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("modal-auth").hidden) closeAuth();
    });
  }

  // ---------- eventos ----------
  function bind() {
    document.querySelectorAll("[data-open-auth]").forEach((b) => b.addEventListener("click", () => openAuth(b.dataset.openAuth)));
    $("btn-logout").addEventListener("click", async () => {
      try { await st.auth.signOut(); } catch (_) {}
      st.rooms = [];
      st.tab = "inicio";
    });
    document.querySelectorAll("[data-tab]").forEach((b) =>
      b.addEventListener("click", (e) => {
        e.preventDefault();
        setTab(b.dataset.tab);
      }),
    );
    $("app").addEventListener("click", (e) => {
      const go = e.target.closest("[data-go]");
      if (go) return setTab(go.dataset.go);
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const act = btn.dataset.act;
      const item = btn.closest("[data-code]");
      const code = item ? item.dataset.code : "";
      const room = st.rooms.find((r) => r.code === code);
      if (act === "new") createCampaign();
      else if (act === "join") joinByCode();
      else if (act === "open-master") openMaster(code);
      else if (act === "copy") copyLink(code);
      else if (act === "delete") deleteCampaign(code);
      else if (act === "open-player") openPlayer(code, room ? room.char : "");
      else if (act === "rename") renameCharacter(code);
      else if (act === "leave") leaveCampaign(code);
    });
    $("year").textContent = new Date().getFullYear();
  }

  window.addEventListener("DOMContentLoaded", () => {
    bind();
    bindAuth();
    setup().catch((e) => {
      console.warn("Firebase:", e);
      toast("Não foi possível conectar ao Firebase.", "warn");
    });
  });
})();
