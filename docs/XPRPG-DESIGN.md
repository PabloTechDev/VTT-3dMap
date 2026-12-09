# XPRPG — Especificação visual (engenharia reversa)

PR 13 — fonte da identidade visual reconstruída no painel Xandre.

## Fonte

Repositório privado do Pablo, `PabloTechDev/xprpgofc` (o site
`https://xprpgofc.vercel.app/` é o deploy dele), commit
`4fe3565e3def618a8f6f1ddb2c80672b1fcabffa`, lido por
`get_file_contents` e analisado localmente. Arquivos usados:

- `index.html` (73 KB) — landing completa: navbar, hero,
  6 cards de mundos, seção de planos, chat do Oráculo, modal de
  perfil, menu de atmosfera.
- `atmosphere.css` (9,8 KB) — sistema de atmosferas (partículas).
- `planos.html` (17,8 KB) — página de planos (variante escura).
- `campanhas.html` (48 KB) — estrutura das telas internas.
- `utils.js` (3,4 KB) — bloqueio de recursos por plano.
- `vercel.json` — só CORS de `/api/*` (nada de visual).

O repo `PabloTechDev/XPRpg` é uma versão anterior do mesmo
projeto e não foi usado — o `xprpgofc` é o mais recente.

**Regra de ouro deste PR: nada foi copiado.** O código antigo
é legado e poluído (estilos inline por toda parte, CSS
duplicado em 3 `<style>`, JS em 2 `<script type="module">`
gigantes, `alert()` como feedback, e-mail de admin fixo no
código). Tudo abaixo foi reescrito do zero nos módulos
limpos dos PRs 1–12. Similaridade de *design* é intencional;
cópia literal de código, não.

## 1. Tipografia

- Família única: **Inter**, Google Fonts.
  - `index.html`: `Inter:wght@300;400;600;800`.
  - `planos.html`: `Inter:wght@300;400;600;800;900`.
  - Sem fonte display: os títulos são Inter 800, não Oswald.
- Título do hero: `4.5rem`, peso 800, `line-height: 1.1`,
  `letter-spacing: -2px`. A segunda linha (ou um `span`)
  usa cinza `#9ca3af` e peso 300 — o contraste entre o
  preto pesado e o cinza leve é a marca do hero.
- Logo: `1.5rem`, 800, `uppercase`, `letter-spacing: -1px`.
- Nav: `0.9rem`, 600, opacidade 0.7 (1 no hover).
- Corpo: `line-height: 1.6`, `overflow-x: hidden`,
  transição de `background-color`/`color` de 0.5s (troca de
  tema suave).

## 2. Paleta (claro — o padrão do site)

```css
--bg-color: #F3F4F6;   /* cinza bem claro, não branco puro */
--text-color: #0d0d0d;  /* quase preto */
--accent-color: #000000;/* a única "cor" da marca: preto */
--card-bg: #ffffff;
--card-border: #e5e7eb;
--nav-scrolled-bg: rgba(0, 0, 0, 0.95);
--nav-scrolled-text: #ffffff;
```

O dourado (`#ffd700`) aparece SÓ como decoração (partículas
e dados nas bordas dos cards de plano, botão "Painel" do
admin) — nunca como cor de marca ou de botão. Não foi
trazido para o Xandre: a identidade aqui é preto e branco
puro.

### Modo escuro (`body.dark-mode`)

```css
--bg-color: #121212;
--text-color: #e5e7eb;
--accent-color: #ffffff;
--card-bg: #1a1a1a;
--card-border: #333333;
--nav-scrolled-bg: rgba(255, 255, 255, 0.9);
--nav-scrolled-text: #000000;
```

(O `planos.html` usa uma variante escura própria:
`#0a0a0a` / `#e5e7eb` / `#141414` / `#2a2a2a`.)
Persistência: `localStorage["xprpg_theme"]` (`"dark"` ou
`"light"`). O Xandre usa a chave própria `xandre_theme`,
mesmo comportamento.

## 3. Navbar — o comportamento que define a fluidez

- `position: fixed`, `height: 90px`, `padding: 0 5%`,
  fundo **transparente** sobre o hero, `z-index: 1000`.
- Ao rolar (`window.scrollY > 50`, listener de `scroll`):
  ganha a classe `.scrolled` — fundo preto quase opaco
  (`rgba(0,0,0,0.95)`), `backdrop-filter: blur(10px)`,
  altura 70px, texto branco, sombra
  `0 10px 30px -10px rgba(0,0,0,0.3)`.
- Transição de **tudo** em `0.6s cubic-bezier(0.16, 1, 0.3, 1)`
  (o easing "expo-out" do site inteiro) — é o encolhimento
  suave do header que dá a sensação de fluidez.
- No mobile (≤768px): altura 70px, fundo já escuro, e o
  menu vira hambúrguer de 42px (3 traços que viram um X:
  `::before`/`span`/`::after` com `rotate(45deg)` /
  `opacity: 0` / `rotate(-45deg)`). O menu aberto é um painel
  flutuante (`border-radius: 12px`, sombra, `translateY(-8px)`
  → `0`, `opacity` 0 → 1).

## 4. Hero

- `padding: 180px 5% 100px`, `max-width: 1400px`,
  centralizado. (O respiro grande no topo existe porque a
  navbar é fixa e transparente.)
- Título `4.5rem` / 800 / `-2px` (ver §1), subtítulo `1.2rem`,
  `max-width: 600px`, `margin-bottom: 6rem`.
- Abaixo do subtítulo vem o grid de cards — o hero não tem
  ilustração lateral: os cards de mundo SÃO o visual.

## 5. Cards de mundo (o elemento mais marcante)

- Grid: `repeat(auto-fill, minmax(320px, 1fr))`, `gap: 2rem`.
- Card: `height: 420px`, `border-radius: 12px`,
  `border: 1px solid var(--card-border)`, `overflow: hidden`,
  `cursor: pointer`.
- A imagem ocupa o card inteiro (`position: absolute`,
  `inset: 0`, `object-fit: cover`) com
  `filter: grayscale(15%) brightness(0.72)`.
- Hover do card: `translateY(-6px)` + sombra
  `0 20px 40px -12px rgba(0,0,0,0.2)` (transição `0.4s`);
  hover da imagem: `scale(1.05)` + `grayscale(0%)`
  + `brightness(0.85)` (transição `0.6s ease`).
- Título sobre a imagem, embaixo, `padding: 2rem`,
  `1.5rem`, peso 700, branco sobre a foto escura.
- Os 6 mundos: Neon City 2077, Reinos Esquecidos, Sombras de
  Arkham, Vácuo Estelar, Gatilho Fantasma, Terra Devastada.
  (Imagens `.png` do repo — **não** entram no Xandre; o
  portal usa arte em CSS/gradiente, sem depender delas.)

## 6. Botões

- Ação principal (`.btn-save`, `.btn-upload`): fundo
  `var(--text-color)`, texto `var(--bg-color)`,
  `border-radius: 6px`, `padding: 0.8rem 2rem`, peso 700,
  sem borda. No escuro, inverte (fundo branco, texto preto).
- Secundário (`.btn-cancel`): transparente, borda
  `1px solid var(--card-border)`, raio 6, peso 600.
- Link (`.btn-link`): sem fundo, sublinhado, opacidade 0.7.
- Toggle de tema: sem fundo/borda, opacidade 0.7 → 1 no
  hover **e gira 15°** (`transform: rotate(15deg)`).
- Botão de atmosfera (`.atm-trigger-btn`): círculo de 40px,
  borda `1px solid var(--text-color)`; hover inverte as
  cores e ganha `box-shadow: 0 0 15px var(--accent-color)`.
- Não há botão com gradiente nem com cor de destaque: tudo
  é preto/branco/cinza.

## 7. Modais, dropdown e chat

- Overlay: `rgba(0,0,0,0.6)` + `backdrop-filter: blur(5px)`,
  `opacity` 0 → 1 em `0.3s`.
- Conteúdo: `max-width: 500px`, `padding: 2.5rem`,
  `border-radius: 16px`, sombra
  `0 25px 50px -12px rgba(0,0,0,0.25)`, entra de
  `translateY(20px)` para `0` com o easing de mola
  `cubic-bezier(0.34, 1.56, 0.64, 1)` (0.3s).
- Dropdown do usuário: 240px, raio 12, sombra
  `0 20px 40px -10px rgba(0,0,0,0.3)`, entra de
  `translateY(-10px) scale(0.95)` com o mesmo easing de
  mola. Avatar: círculo 40px, fundo = cor do texto.
- `.plan-pill`: `border-radius: 999px`,
  `background: rgba(128,128,128,0.12)`, peso 800.
- Chat do Oráculo (não portado — ver §10): FAB circular
  de 52px no canto inferior direito (`box-shadow:
  0 4px 20px rgba(0,0,0,0.25)`, hover `scale(1.08)`) e
  janela 340×480 com a mesma entrada de mola; bolhas do
  bot com canto superior-esquerdo reto (`3px 12px 12px
  12px`) e do usuário em roxo `#534AB7` (cor do assistente,
  não da marca).

## 8. Planos

- Seção `#planos`: `padding: 60px 20px`, centralizada,
  título "Escolha seu Destino".
- Grid: `repeat(auto-fit, minmax(300px, 1fr))`, `gap: 20px`.
- Card: fundo do card, borda 1px, preço grande, lista de
  recursos com `✓`, CTA de ação principal.
- Card popular (Aventureiro): borda de destaque + selo
  "POPULAR" absoluto (`top: -12px`, centralizado,
  `translateX(-50%)`).
- Preços (os mesmos do `src/online/plans.js`): Iniciado
  R$ 0 · Aventureiro R$ 14,90/mês · Mestre dos Magos
  R$ 24,90/mês.
- Recursos (landing): Iniciado — 1 campanha ativa,
  3 personagens, grid como player, fichas automatizadas.
  Aventureiro — 5 campanhas, personagens infinitos,
  personalização de cores, dashboard de inimigos,
  bestiário por campanha. Mestre dos Magos — tudo do
  Aventureiro, campanhas infinitas, mapa 2D em tempo
  real (no Xandre: **mapa 3D**), personalização de
  atmosfera animada, acesso antecipado a novidades.

## 9. Animações e movimento

- **Não há `IntersectionObserver` nem reveal-on-scroll no
  XPRPG.** Os "efeitos de scroll" do site são:
  1. a navbar que encolhe/escurece ao rolar (§3);
  2. as estrelas cadentes (§9b);
  3. os hovers de card/botão (§5–6);
  4. as entradas de mola de modal/dropdown/chat (§7).
- O reveal-on-scroll do PR 13 é uma adição **nova** (não
  existia no legado): elementos `[data-reveal]` entram
  com `opacity` 0 → 1 e `translateY(24px)` → 0 em 0.7s
  com o easing expo-out, via `IntersectionObserver`, com
  fallback que mostra tudo quando não há observer.
  Respeita `prefers-reduced-motion`.
- Easings canônicos do site:
  - expo-out: `cubic-bezier(0.16, 1, 0.3, 1)` (navbar,
    transições longas);
  - mola: `cubic-bezier(0.34, 1.56, 0.64, 1)` (modal,
    dropdown, chat, menu de atmosfera);
  - padrão: `ease` / `0.3s` (hovers).

### 9b. Estrelas cadentes

- `#star-container`: `position: fixed`, `inset: 0`,
  `pointer-events: none`, `z-index: -1`.
- A cada 300 ms (`setInterval`), cria-se uma
  `.shooting-star`: linha de 100×1px com gradiente
  `transparent → var(--text-color)`, animada pela Web
  Animations API — `translate(0,0) → translate(500px,
  500px) rotate(45deg)`, opacidade 0 → 1 → 0, duração
  2000–4000 ms, `ease-out`; removida no `onfinish`.
- Só aparecem no **modo escuro** (no claro o container
  fica `display: none`).

## 10. O que foi deliberadamente NÃO copiado

- **Sistema de atmosferas** (`atmosphere.css` + `AtmosphereManager`):
  partículas de fogo/neve/matrix/chuva/nuvens/pássaros e 7
  temas (`atm-fire`, `atm-matrix`, `atm-ocean`, `atm-storm`,
  `atm-snow`, `atm-sky`, `atm-void`), com persistência no
  Firestore por página e bloqueio por plano (`utils.js`,
  `secureAtmosphereControls` com `cloneNode` "nuclear" e
  `alert()`). É um recurso pago do XPRPG, acoplado ao
  Firestore — fora do escopo do painel. A costura fica
  pronta: os tokens aceitam `body.atm-*` no futuro.
- **Chat do Oráculo** (FAB + janela 340×480 + `/api`):
  assistente de IA do XPRPG. Não portado; o futuro
  assistente do Xandre usará o seam de `plans.js`
  (`ai-assistant`).
- **Dados decorativos e partículas douradas** (`.dice-decoration`,
  `.gold-particle`, `#ffd700`): decoração de plano pago.
- **Cadeado de recurso** (`.locked-feature` com overlay
  blur + emoji 🔒 e `alert()`): o bloqueio por plano no
  Xandre será feito por `canUse` (PR 10), sem `alert()`.
- **E-mail de admin fixo no código** (`pablothor2015@gmail.com`)
  e o botão "Painel" dourado do admin.
- **Estilos inline** em quase toda a landing e CSS duplicado
  em 3 blocos `<style>`: tudo virou `tokens.css` +
  `portal.css`, sem estilo inline (exceto o `style` de
  `text-transform` gerado pelo `openForm`, herdado do PR 12).
- **Imagens dos mundos** (`.png`): o portal não depende
  delas; os cards usam arte em CSS.

## 11. Ritmo vertical e responsivo

- Seções com `padding: 60px 20px` (planos) a `100px` de
  respiro no hero; footer preto (`background: #000`,
  `color: #fff`, `text-align: center`, `padding: 3rem`,
  `margin-top: 5rem`).
- Mobile (≤768px): navbar 70px já escura, hambúrguer,
  hero-title `3rem`, menu em painel flutuante.
- `scroll-behavior: smooth` não existe no XPRPG (as
  âncoras são diretas); o Xandre mantém o `smooth` do
  PR 12.
