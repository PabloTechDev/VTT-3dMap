# PR 8 — Celular do jogador (seção 12c)

## Escopo

Este PR migra o celular dos jogadores (seção 12c de `mapa3d.js`,
linhas 5894–6459, 566 linhas) para `src/phone/phone.js`
(`createPhone()`), e o liga de verdade no `main.js` — os hooks
`initPhone` / `phoneToggle` / `phoneEscape`, que o PR 7 deixou
no-op, agora delegam para o celular real.

Nada além disso. **Não** entram neste PR:

- **12d névoa de visão** (linhas 7337–7475:
  `bindVisionFogEvents`, `addVisionFogLayers`,
  `drawVisionFogSoon`);
- **12e online/Firebase** (linhas 6460–7336: `cloud`,
  `cloudPlayerBoot`, `cloudSend`, `bindOnlineEvents` e as
  funções do celular que vivem lá — ver "Hooks e PRs futuros").

O `mapa3d.html` atual continua carregando o `mapa3d.js`
antigo — este PR **não** muda o HTML e **não** integra o
novo `main.js` ao mapa ainda. A integração é o próximo passo,
depois dos PRs 9+ (ver "Próximo passo").

## Mapa seção/linhas → arquivo

| Original (`mapa3d.js`) | Novo arquivo | O que foi |
|---|---|---|
| Seção 12c, 5894–6459 | `src/phone/phone.js` | Todo o estado (`phone`, `PHONE_KEY`, `RINGTONE_SRC`, `PHONE_APPS`, `PHONE_CONTACTS`) e todas as funções abaixo |
| — | `src/phone/index.js` | barrel do celular |
| Seção 13 (PR 7) | `src/main.js` | atualizado: cria o `phone` e liga `initPhone`/`phoneToggle`/`phoneEscape` reais |
| — | `src/core/index.js` | barrel atualizado (acrescenta `phone/`) |
| — | `tests/fakes.mjs` | estendido (ver "Fakes") |
| — | `tests/main.test.mjs` | atualizado (ver "Testes do PR 7 atualizados") |
| — | `tests/phone.test.mjs` | 44 testes novos |
| — | `docs/PR8.md` | este documento |

### Inventário completo da seção 12c (nada ficou de fora)

Estado: `PHONE_KEY`, `RINGTONE_SRC`, `PHONE_APPS` (8 apps),
`PHONE_CONTACTS` (5 contatos), `phone`, `contactStatus`,
`contactByUid`, `pendingRequests`, `fmtNumber`, `genNumber`,
`phoneNumber`, `phoneDead`, `phoneLoad`, `phoneFill`,
`phoneSaveTimer`, `phoneSave`, `phoneToggle`, `phoneEscape`,
`phoneApplyShell`, `phoneGo`, `phoneClock`, `phoneApplyHealth`,
`phoneNotify`, `ytPlayer`, `ytApi`, `ytId`, `ytLoadApi`,
`ytPlay`, `phoneMusicNow`, `ytCmd`, `phonePlaceMusic`,
`phoneRender`, `lastCloudMsg`, `captureScene`, `phoneShoot`,
`phoneAddContact`, `phoneSendMessage`, `ringAudio`, `callTick`,
`ringStart`, `ringStop`, `callShow`, `callClear`,
`phoneCallStart`, `initPhone`.

Conferência por grep: **255 literais de linha única** do
original estão todos no novo arquivo; **9 `addEventListener`**
nos dois lados, na mesma divisão (6 click, 1 input, 1 resize,
1 submit); `PHONE_APPS` e `PHONE_CONTACTS` byte a byte
(verificados pelos testes de constantes).

## Decisões

### 1. O cloud virou um adaptador injetado (`hooks.cloud`)

No monólito, `cloud` é um objeto global da seção 12e que
sempre existe. Aqui ele é `hooks.cloud` (lido a cada chamada,
como os demais hooks): com `number`, `uid` e os métodos
`savePhone`, `lookupNumber`, `playerName`, `sendRequest`,
`listenChat`, `watchRequest`, `sendChat`, `callStart`,
`callAccept`, `callEnd`, `onRequestAccepted`,
`onRequestDeclined`. Sem ele, o celular funciona em modo
local (offline): `phoneNumber()` usa `phone.data.number`,
`phoneSave()` grava no `PHONE_KEY`, e as ações online viram
no-op ou o erro "Número não encontrado." — como no original
quando não há Firebase. `PLAYERS_ONLINE` virou
`env.playersOnline` (PR 1, `resolveEnv`).

### 2. `phoneAcceptRequest` / `phoneDeclineRequest` (12e) — só a parte do celular

Essas duas funções vivem na seção 12e (linhas 7057–7095),
não na 12c — mas o `initPhone` da 12c as chama. Aqui elas
existem com **só a parte do estado do celular** (contatos,
`requests`, `reqNames`, `phoneSave`, `phoneRender`) e chamam
`hooks.cloud.onRequestAccepted` / `onRequestDeclined` quando
existem. A parte do Firebase (`rref(...).update(...)` e
`cloudListenChat`) fica para o PR 12e, que a acrescentará
nesse gancho sem tocar no resto.

### 3. `initPhone` guarda a visão do jogador

Além de só ser chamado pelo `bootstrapPlayers` (seção 13),
`initPhone` agora guarda `env.playersMode`: com `env`
presente e `playersMode` falso, carrega os dados mas não
liga nenhum listener. Sem `env` (uso isolado/testes), liga
normalmente.

### 4. DOM / Audio / YouTube / canvas injetados

`document`, `window`, `localStorage`, `setTimeout` /
`clearTimeout` / `setInterval` / `clearInterval`, `Audio`,
`window.YT` e o mapa (`hooks.map` ou `runtime.map`) vêm de
`hooks` ou dos globais. Sem documento, as funções de tela
saem sem efeito em vez de lançar (mesma divergência
intencional do PR 1). `captureScene` usa
`hooks.createCanvas` quando presente (o fake de `document`
dos testes não cria canvas de verdade); sem ele, usa
`document.createElement("canvas")`, como o original. O
`ytLoadApi` sem navegador devolve uma promessa resolvida e
o `ytPlay` sai sem efeito — sem ele, o `ytPlay` penduraria
numa promessa que nunca resolve.

### 5. `phoneSave` e o storage

O celular usa o **mesmo storage do save** (no navegador, o
`localStorage`), mas com chave própria (`PHONE_KEY`) — nunca
o save do mapa. O `main.js` passa o `storage` que já usa
para o store. Sem storage injetado e sem `localStorage`
(Node), usa um storage em memória local ao módulo.

### 6. `main.js`: hooks do celular viraram delegação

`hooks.initPhone` / `phoneToggle` / `phoneEscape` delegam
para `boxes.phone` (lido a cada chamada, padrão do PR 4) e
só usam o `futureHooks.*` se o celular não existir — o que
não acontece no app montado. A câmera (12b, PR 7) já chamava
`hooks.phoneToggle` / `phoneEscape` (teclas `P` / `Escape`):
agora elas chegam no celular real, sem mudar a câmera.
Ordem de criação: `camera` → `mapApp` → `phone` (o celular
é criado por último porque só depende de `state`, `runtime`,
`env` e `hooks`).

## Tempos (invariantes)

| Onde | Valor |
|---|---|
| Debounce do save online | 400 ms |
| `phonePlaceMusic` ao abrir | 300 ms |
| Rerender após a foto | 250 ms |
| Ligação falsa → "não atende" | 3.500 ms |
| Ligação falsa → limpar a tela | 2.500 ms |
| Tick da ligação | 1.000 ms |
| Relógio do celular | 20.000 ms |
| Foto offline / online | máx. 12 / 6 fotos; captura 960 px @ 0,78 / 520 px @ 0,6 |

## Invariantes

- O celular **nunca** grava o save do mapa: grava só
  `PHONE_KEY`. A aba dos jogadores continua sem gravar o
  save (PR 1, testado em `main.test.mjs`).
- `phoneFill` ignora o número do raw quando online (o
  número vem do cloud); offline, aceita o número salvo.
- Galeria: só `data:image/`, máx. 12 itens no fill; sem
  espaço no storage, descarta a foto mais antiga (até 6
  tentativas).
- Bateria 0 = morto (`is-dead`, tela "Sem bateria", volta
  desabilitada); quebrado sem bateria 0 = `is-broken`.
- `phoneRender` da tela de ligação: com ligação ativa e
  `view !== "call"`, força `view = "call"`.
- `RINGTONE_SRC = "audio/ringtone.mp4"` — o arquivo de
  áudio **não** entra no delta (já existe no repo, em
  `audio/`).
- Nenhum dado reintroduzido; nenhum texto, número ou tempo
  mudado.

## Fakes

`tests/fakes.mjs` (PR 8): `FakeEl` ganhou `focus()` e
`offsetWidth`; `FakeDocument` ganhou `head` e `title`;
`FakeContext` ganhou `drawImage`/`clip`/`fillText`/`font`/
`textAlign`/`textBaseline`; `FakeCanvas` ganhou `toDataURL`
e `getBoundingClientRect` — tudo para `captureScene`,
`ytLoadApi` e `phoneShoot`. Os testes do PR 8 ainda usam
`makeCtx()` (PRs 5–7) e montam o celular por cima, com
relógio falso (`FakeTimer`), áudio falso (`FakeAudio`),
player falso (`FakeYTPlayer`) e `AudioContext` falso.

## Testes

`node --test tests/*.test.mjs`: **306 pass, 0 fail** — **44
novos** (`phone.test.mjs`) + **262 anteriores sem regressão**.

Cobertura do `phone.test.mjs`: constantes; `fmtNumber` /
`genNumber` / `phoneNumber` (offline/online/sem cloud);
`phoneLoad` / `phoneFill` (filtros, online, raw inválido);
`phoneSave` (quota local, debounce online); contatos
(`contactStatus` / `contactByUid` / `pendingRequests`);
toggle/escape; todas as telas (`home`, `cam`, `gallery`,
`photo`, `zap`, `chat`, `call`,
`notes`, `music`, app futuro); bateria/morto/quebrado;
relógio; mensagens (falso/real, truncagem 200);
`phoneAddContact` (inválido, próprio número, não
encontrado, conhecido, pedido pendente); accept/decline;
`lastCloudMsg`; ringtone; `callShow`/`callClear`;
ligação falsa (3.500 ms → "não atende", 2.500 ms → limpa);
ligação real (só com aceite); `ytId` (5 formatos);
`ytPlay` (inválido/válido/reuso); `ytLoadApi` (script);
`ytCmd` (toggle/back/fwd); `phonePlaceMusic`;
`captureScene` (JPEG, 520 px); `phoneShoot` (12/6 fotos,
flash, sem mapa); `phoneNotify` (sem/com `AudioContext`);
`initPhone` (listeners, navegação por clique, submit do
chat, input de notas, modo mestre, sem documento).

### Testes do PR 7 atualizados

`tests/main.test.mjs` (PR 8): o teste do
`bootstrapPlayers` não conta mais chamadas do hook futuro
`initPhone` — prova que o celular **real** rodou (número
gerado, salvo na chave própria, listener do `phone-fab`).
Os intervalos do `bootstrapPlayers` passaram a ser
`[120, 70, 100, 20000]`: o quarto é o relógio do celular
(`phoneClock`, 20.000 ms), que o `initPhone` real registra.
O bootstrap mestre continua `[120, 70, 100]` (não chama o
`initPhone`). O teste de montagem (`createApp`) agora exige
também o módulo `phone`.

## Riscos

- **Dois testes do PR 8 foram corrigidos, não o código:**
  `phoneSendMessage` (as mensagens fixas do contato vivem
  em `PHONE_CONTACTS`, não em `data.chats` — o teste somava
  as duas fontes) e `phoneAcceptRequest` (o nome vem do
  argumento, que no `initPhone` é o `reqNames` digitado —
  o teste passava `""` e esperava o nome do `reqNames`).
- **`phoneRender` assume o DOM do celular**: no navegador
  os elementos existem (o `mapa3d.html` já os tem); sem
  documento, a função sai sem efeito. Se um id faltar no
  HTML futuro, o comportamento é o mesmo do original
  (lança) — não foi adicionada guarda além da de documento
  ausente.
- **O `ytLoadApi` real não foi testado contra o YouTube**:
  só contra fakes (script injetado + callback). O
  comportamento no navegador é o mesmo do original
  (mesma URL, mesmo `onYouTubeIframeAPIReady`).

## Próximo passo

**PR 9 — 12d névoa de visão** (`bindVisionFogEvents`,
`addVisionFogLayers`, `drawVisionFogSoon`, linhas
7337–7475) ou **PR 10 — 12e online/Firebase**
(`cloud`, `cloudPlayerBoot`, `bindOnlineEvents`, linhas
6460–7336, incluindo a parte do Firebase de
`phoneAcceptRequest`/`phoneDeclineRequest` e os métodos do
`hooks.cloud`). Depois dos dois, a integração do novo
`main.js` no `mapa3d.html`.
