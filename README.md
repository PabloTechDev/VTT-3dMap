# Xandre — Mapa 3D (VTT)

Mesa virtual de RPG com mapa 3D no navegador, hoje ambientada no
Parque Estadual das Fontes do Ipiranga / Diadema (SP).

Este repositório é a refatoração do `mapa3d.js` monolítico
(7.531 linhas) para ES Modules nativos, sem bundler e sem npm —
o deploy continua sendo arquivos estáticos (Vercel / Live Server).

> **Estado atual: PR 66 — Performance do mapa (diff por
> peça).** Editar uma estrutura com o mapa cheio reenviava a
> fonte inteira ao MapLibre (6,6 MB no cenário de 3.000
> estruturas); agora só as peças mudadas vão, pelo
> `updateData` do MapLibre 4.7.1 (2,5 KB medidos na mesma
> edição), com `setData` completo de reserva para fonte
> nova, interior, massa/importação e qualquer falha. Sem
> mudança visual, de celular, Firebase ou save. Detalhes,
> medição e limites honestos em `docs/PR66.md`. Nada para
> configurar no Firebase. Antes, PR 65 — Papel de parede
> próprio no celular e adicionar pessoa ao grupo do
> LilZap.** Em Ajustes,
> além de preto/grafite/branco, o jogador usa uma foto do
> aparelho real como fundo da tela inicial (prévia antes de
> aplicar, reduzida com teto seguro, só ele vê a dele, voltar
> às cores e remover a foto continuam possíveis); e qualquer
> membro adiciona um contato aceito da própria agenda a um
> grupo existente — quem já estava mantém o histórico inteiro
> mesclado, quem entra não vê conversa anterior, NPC continua
> fora. Detalhes, regras e limites honestos em
> `docs/PR65.md`. Nada para configurar no Firebase. Antes,
> PR 64 — Faróis em gradiente, giro vertical e neve.** O feixe dos faróis vira cone de gradiente
> suave igual à poça dos postes (sem os 2 cones/faixas,
> fundindo com postes e outros faróis); estruturas e veículos
> tombam para frente/lado (pitch/roll ±180°, alças ⤴/⤵ no
> gizmo, campos no painel, massa, interior acompanha, Ctrl+Z);
> e **Tempo → Neve** cai só onde a câmera olha, sincronizada
> para os jogadores, para a dimensão de inverno. Detalhes e
> limites honestos em `docs/PR64.md`. Nada para configurar no
> Firebase. Antes, PR 63 — Entardecer meio-termo na cor do
> chão.** A tarde ficava preta igual à noite (fundo escuro
> fixo ainda por cima do filtro do canvas); agora o fundo do
> entardecer deriva da paleta vigente — mistura 50% do ground
> do dia com o fundo da noite, compensando o
> `brightness(0.72)` para o visível ficar no meio do caminho
> (padrão `#ae9973`, Morioh `#b7a3b6`). Dia e noite
> inalterados, fundo opaco, sem céu. Detalhes em
> `docs/PR63.md`. Nada para configurar no Firebase. Antes,
> PR 62 — Cores do chão por período de volta ao pré-céu.** O
> fundo transparente do PR 60 fazia o horizonte do céu vazar
> onde não há chão (dia azul-água, tarde laranja-areia);
> fonte única em `palette.js`, fundo opaco e só o filtro
> básico de iluminação. Detalhes em `docs/PR62.md`. Antes,
> PR 61 — Céu removido, volta ao normal.**
> A pedido do Pablo (2026-12-14), o céu dos PRs 59/60 saiu:
> sem sol/lua/nuvens, sem botão "Olhar o céu", pitch máximo de
> volta a 70° e fundo do mapa opaco como antes. Ficam as 21
> estruturas do PR 59, a chuva do PR 56 e o marcador atrás da
> câmera sumindo (PR 60). Detalhes em `docs/PR61.md`. Nada para
> configurar no Firebase. Antes, PR 59 — Lote de estruturas.
> 21 estruturas novas (51 → 72 tipos): interiores de mercadinho/
> casa (prateleira, balcão, mesa com cadeiras, cama, sofá,
> geladeira, fogão, estante, caixas, barril), exteriores
> (troncos de fogueira, container, antena parabólica, muro com
> portão, sacos de lixo), militar (caminhão de comboio cap 12,
> jipe cap 5, barricada, tenda de campanha, caixa de munição)
> e **moto dirigível com garupa** (cap 2) — detalhes e
> roteiro em `docs/PR59.md` (a parte de céu/câmera dele foi
> removida no PR 61). Nada para configurar no
> Firebase. Antes, PR 58 — Limite de estruturas 800 → 3.000.
> Para preencher o mapa quase inteiro: teto global de 3.000
> (pais + filhos de interior, mesma semântica), com o refresh
> sem reenvio redundante de fontes ao MapLibre, corte de
> importação em uma passada e histórico serializando uma vez
> por lado — medição e limites em `docs/PR58.md`. Payload de
> 3.000 estruturas ≈ 533 KB, folgado para localStorage/nuvem.
> Nada para configurar no Firebase. Antes, PR 57 — Árvores
> refeitas (5 tipos, troncos inclinados). Os galhos de face quadrada do PR 54 saíram:
> agora são 1–3 troncos cilíndricos por árvore, os
> tronquinhos inclinados terminando em copinha arredondada —
> ramificada, frondosa, esguia, torta e jovem, sorteadas ao
> plantar e gravadas no objeto (nome antigo remapeado:
> redonda→ramificada, alta→esguia, larga→frondosa). As 588 do
> cenário base não se moveram (hash dos centros idêntico) e o
> payload do vento caiu ~49% (tronco firme, só copa balança).
> Nada para configurar no Firebase. Antes, PR 56 — Chuva e
> tempestade locais à câmera. Em "Mapa e iluminação → Tempo" o mestre liga
> Chuva ou Tempestade: gotas recicladas só no volume da
> tela (custo fixo, sem GeoJSON por frame), densidade por
> zoom — cheia no zoom de jogo, ~91% menos no mapa todo,
> para não lagar nem mestre nem jogadores. Tempestade tem
> véu escuro e raios ocasionais com clarão moderado;
> dentro de interior não chove; sincroniza para os
> jogadores pelo broadcast de settings. Nada para
> configurar no Firebase. Antes, PR 55 — Direção gradual
> + veículos no interior. A/D não giram mais 90° seco: toque curto gira
> poucos graus (~4° em 125 ms), segurar acelera a taxa até
> o teto de 150°/s (90° em ~0,86 s), soltar para a curva e
> reapertar recomeça do devagar — piloto, mestre, bicicleta
> e todos os veículos na mesma lógica, ré como volante de
> carro de verdade. E veículo pode ser guardado dentro de
> estrutura (bicicleta no galpão, caminhão na garagem):
> filho do pai, acompanha mover/girar/redimensionar,
> persiste e sincroniza, aparece só dentro do interior,
> embarca/desembarca lá dentro e não dirige lá dentro
> (recusa com aviso). Nada para configurar no Firebase.
> Antes, PR 54: árvores novas. A árvore comum
> ganhou 3 variantes de silhueta (redonda clássica, alta
> esguia tipo ipê, larga tipo figueira), todas com galhos
> saindo do tronco e copa com volume em camadas, balançando
> com o vento (galho menos que a copa, tronco parado).
> Plantar sorteia a variante e grava no objeto — reload/sync
> mostram a mesma árvore; árvore antiga ganha variante
> determinística sem se mover, e as 588 do cenário base
> também não se moveram (prova por hash dos centros dos
> troncos). Portão de zoom do vento (PR 42) intacto. Antes,
> PR 53: ícones SVG na landing + trava do link de mestre. Os cards da landing trocam os glifos que
> o celular renderizava como emoji colorido por SVG inline
> preto-e-branco. E abrir o link de mestre de uma campanha
> (`?room=CODIGO`) só monta a mesa para a conta dona dela
> (`meta/master`): outra conta/deslogado vê tela clara com
> login e caminho de jogador, nunca a interface de edição
> (antes o papel vinha só da URL). Empilhado sobre o PR 52
> — o merge deste PR traz o checkbox "Poste aceso" junto,
> que ainda não tinha chegado à main. Nada para configurar
> no Firebase. Antes, PR 52: checkbox "Poste aceso". Cada
> poste tem interruptor próprio no painel (padrão ligado,
> save antigo nasce aceso), independente de "Mostrar nomes":
> a visibilidade da luz é reafirmada a cada `applyMapLight`.
> Antes, PR 51: postes acendem na campanha existente.
> A campanha atual do Pablo não acendia os postes (a nova
> acendia): o toggle "Mostrar nomes de ruas e lugares"
> escondia todas as camadas `symbol` do estilo, e desde o
> PR 48 a poça de luz (`pole-glow`) é uma delas — campanha
> com nomes desligados e salvos ficava sem luz, mesmo com
> postes novos. Agora o toggle só mexe nos rótulos do estilo
> base, e toda expressão data-driven do app tem coalesce
> contra `null` de save antigo. Nada para apagar nem
> configurar. Antes, PR 50: construções existentes (lista
> agrupada, seleção múltipla, edição em massa, substituir).
> Antes, PR 49: correção da iluminação dos postes.
> O PR 48 tinha a expressão de tamanho da poça de luz numa
> forma que o MapLibre rejeita em silêncio (zoom aninhado),
> então a camada nunca existiu e os postes não iluminavam
> nada. Agora a poça de gradiente radial aparece de verdade:
> uma por fonte, borda sumindo, postes vizinhos fundindo.
> Junto, tokens ordenados por profundidade da câmera (perto
> na frente, girar inverte). Antes, PR 48: iluminação sem
> faixas; PR 47: token com tamanho fixo no mundo.
> Save antigo abre igual, nada para configurar. Ver
> `docs/PR56.md`, `docs/PR55.md`, `docs/PR54.md`, `docs/PR53.md`, `docs/PR52.md`, `docs/PR51.md`, `docs/PR50.md`, `docs/PR49.md`, `docs/PR48.md`, `docs/PR47.md`, `docs/PR46.md`, `docs/PR45.md`, `docs/PR44.md`, `docs/PR43.md`, `docs/PR42.md`, `docs/PR41.md`, `docs/PR40.md`,
> `docs/PR39.md`,
> `docs/PR38.md`, `docs/PR37.md`, `docs/PR36.md`,
> `docs/PR35.md`, `docs/PR34.md`, `docs/PR33.md`,
> `docs/PR32.md`, `docs/PR31.md`, `docs/PR30.md`,
> `docs/PR29.md`, `docs/PR28.md`, `docs/PR27.md`,
> `docs/PR26.md`, `docs/PR25.md`, `docs/PR24.md`,
> `docs/PR23.md`, `docs/PR22.md`, `docs/PR21.md`,
> `docs/PR20.md` e `docs/PR1.md` a `docs/PR19.md`.

## Estrutura

```
src/
  config/
    constants.js          # constantes puras (grade, visão, tamanhos, ícones)
    regions.js            # registro de regiões (só "diadema" por enquanto)
    regions/diadema.js    # Diadema: origem, PLAY_AREA, pins, vista inicial
  core/
    utils.js              # clamp, $, ic, escapeHTML, initials, validImage
    rng.js                # mulberry32 determinístico (árvores, estruturas)
    geo.js                # createGeo(region): grid, células, tokenPosition
    state.js              # createState() / createRuntime()
    store.js              # createStore(): save v3, RLE, migração v1 (`sanitizeCam` preserva `playerCam.interior`, PR 23)
    history.js            # pushHistory, undo/redo dos movimentos (PR 4) + snapshots de desenhos, Ctrl+Z (PR 24)
    index.js              # barrel para o main futuro
  map/
    trees.js              # generateTrees(), treeParts() — RNG intocável
    geojson.js            # máscara, moldura, grade, névoa, cellPolygon (predicado `visible`, PR 22)
    fog.js                # createFog(): névoa de guerra (na visão do jogador, desenha o FOV atual, PR 22)
    wind.js               # luz do mapa, vento (seção 9) — rótulos do estilo base não voltam dentro do interior (PR 23)
    map.js                # createMapApp(): initMap, chão, prédios (seção 10) — piso do interior abaixo de drawings-3d (PR 27); cores do terreno pela paleta, applyMapPalette() sem recriar o mapa (PR 46)
    palette.js            # paletas do mapa puras: 8 cores editáveis, padrão vivo, presets bizarros, sanitização (PR 46)
    weather.js            # chuva/tempestade de tela: gotas recicladas, densidade por zoom, raio contido (PR 56)
    light-glow.js         # luz de poste/fogueira: gradiente radial suave, textura compartilhada, tamanho no mundo (PR 48)
    vision-fog.js         # createVisionFog(): névoa de visão (seção 12d) + FOV dinâmico por horário (PR 19) + `isCellVisibleToPlayers` (PR 22)
    index.js              # barrel do mapa
  camera/
    camera.js             # câmera dos jogadores, câmera do carro (seção 12b) + câmera no interior (PR 23)
    sync.js               # sync mestre ↔ jogadores (seção 12b) + sessão de interior derivada do `playerCam` (PR 23)
    index.js              # barrel da câmera
  phone/
    phone.js              # celular do jogador: LilZap (1:1 + grupos), InstaGrão, galeria, Mapinha, Ajustes, câmera fiel à tela (PR 44), banco da mesa (PR 45), Spotifai, ligações (seção 12c + PR 36 + sementes/persona PR 38)
    bank.js               # banco puro: centavos, saldo/extrato do livro-razão, validação de transferência e ajuste do mestre (PR 45)
    extras.js             # Gazeta Bizarra (1–2/dia + notícia do mestre PR 39), Horóscopo Bizarro, Clima Bizarro com clima real Open-Meteo (PR 41), Relógio (PR 36 + PR 38)
    index.js              # barrel do celular
  online/
    cloud.js              # online/Firebase: conta, sala, persistência (PR 33), chat, grupos/feed sem nó novo (PR 36), ligações WebRTC/ocupado/timeout (PR 35) + reconciliação do aceite (PR 38), NPCs do mestre (PR 37), InstaGrão do mestre (PR 38), Gazeta do mestre (PR 39), banco do celular (PR 45)
    plans.js              # seam de planos: canUse(feature, plan), liberado por enquanto
    index.js              # barrel do online
  main.js                 # createApp(ctx): wiring + bootstrap (seção 13)
                          #  (`sendCars`/`broadcastStateSoon` ligados no PR 29 — sem eles, nada
                          #  saía durante a direção; `isEditingInterior` ligado no PR 29)
  portal/
    auth.js               # login/cadastro/Google/reset, modal de auth, sessão
    campaigns.js          # campanhas do mestre, índice userRooms, criar/excluir
    characters.js         # personagens do jogador, entrar/renomear/sair
    shell.js              # casca do painel, abas, render, eventos
    ui.js                 # toast, openForm genérico, esc
    animations.js         # navbar, tema, menu mobile, estrelas, reveal (PR 13)
    main.js               # createPortalApp(ctx): wiring + bootstrap
    index.js              # barrel do portal
styles/
  tokens.css              # design tokens preto e branco (fonte única de verdade)
  portal.css              # portal sobre os tokens (sem roxo/dourado)
  entities/
    structures/           # registro central de estruturas (PR 14)
      registry.js         # createRegistry, validateStructureDef, StructureDef
      index.js            # importa e registra as 28 definições
      rect.js circle.js triangle.js pole.js rock.js tree.js
      building.js car.js bus.js metro.js bike.js wall.js
      hut.js campfire.js palm.js grassL.js grassM.js grassH.js
      tent.js             # Tenda — prova da arquitetura (PR 14)
      loja.js sobrado.js quiosque.js ponto-de-onibus.js
      caixa-dagua.js      # 5 estruturas novas com geometria própria (PR 20)
      armario-duas-portas.js carteira-escolar.js mesa.js
      janela.js           # 4 estruturas novas com geometria própria (PR 29)
    specs.js              # exports antigos derivados do registro (compat.) + INTERIOR_PARENT_GHOST_TIER (PR 27)
    objects.js            # sanitizeObject, geometria, objectParts/Features
                          # (chama, palmeira e matos refeitos no PR 20;
                          #  matos refeitos de novo no PR 28: só pontinhas
                          #  verticais, 9/12/15, sem mancha de solo)
                          # (`children` do interior validado aqui, PR 21)
                          # (coordenadas locais `lx`/`ly`/`lrot` dos filhos, PR 25)
                          # (`zOffset` em sanitizeObject/features, PR 29; geometria do
                          #  armário, da carteira, da mesa e da janela, PR 29)
    interiors.js          # entrar/sair, filhos (veículo guardado incluso, PR 55), isolamento, piso, FOV (PR 21) + câmera dos jogadores no interior (PR 23)
                          # + filhos acoplados ao pai: `syncAfterMove`, `syncChildrenAbsolute`, `scaleChildrenFromSnapshot` (PR 25)
                          # + modo de edição (`editing`, `isParentLocked`, Esc em 2 níveis, PR 29)
    poles.js              # luz dos postes, flicker (createPoles) — a `fog-source` agora é escrita via `refreshFog` (PR 22; lâmpada soma `zOffset`, PR 29)
    drawings.js           # cache, refreshDrawings, vento, afterPayloadBuild (pai ativo vira fantasma dentro do interior, PR 27; `objSig` inclui `zOffset`, PR 29)
    vehicles.js           # carros, passageiros, direção gradual como automóvel real (PR 41 + PR 55), veículo guardado no interior, fumaça, seleção
                          # (`refreshCars`/`syncTokenMarkers` ligados no
                          #  `main.js` no PR 28 — sem eles, `cars-source`
                          #  ficava vazia e o token duplicava ao embarcar)
    tokens.js             # tokens: marcadores, movimento, alcance, diálogo (+ vínculo com jogador, PR 40; recorte/escala, PR 43)
    token-image.js        # token-imagem puro: validação/compressão do upload, representação kind/scale (PR 43)
    player-move.js        # movimentação do jogador: vínculo, intenções (com interior, PR 55), piloto/passageiro, joystick sem dica permanente (PR 40 + PR 41)
    pins.js               # pins editáveis: marcadores, lista, placing (visibilidade pelo FOV atual, PR 22; só dentro da pegada do pai lá dentro, PR 23)
    index.js              # barrel das entidades
  ui/
    build.js              # construção: formas, muros, modos, atalhos (empilha criar/mover/apagar/duplicar no histórico, PR 24; filhos acompanham o pai no arrasto, na duplicação e no giro do painel, PR 25; modo de edição de interior, Esc em 2 níveis, PageUp/PageDown, PR 29)
    gizmo.js              # seleção, hover, gizmo, roda, painel (empilha redimensionar/girar no histórico, PR 24; resize proporcional e giro em grupo arrastam os filhos, PR 25; alça `elevate` (⇕) + campo `obj-z`, PR 29; pai travado em edição não é selecionável, PR 29)
    initiative.js         # rastreador de iniciativa (por pontos)
    hover.js              # hover, medição, clique no mapa
    minimap.js            # minimapa
    toasts.js             # showToast (2800 ms, fade 0,25 s, remove 260 ms)
    dialogs.js            # openConfirm, confirmDialogOk
    status.js             # setStatus, applyToolUI/ViewMode/Layers/Sidebar (troca de vista recalcula a névoa, PR 22; camadas não voltam dentro do interior, PR 23)
    token-list.js         # renderTokenList
    events.js             # bindEvents, handleKeyDown, export/import save (troca de horário recalcula a névoa, PR 22; Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, PR 24)
    index.js              # barrel da UI
  adapter.js              # documentação executável de como integrar (PR 7)
tests/
  store.test.mjs          # 21 testes Node, sem dependências (PR 1)
  map.test.mjs            # 13 testes Node, sem dependências (PR 2)
  entities.test.mjs       # 26 testes Node, sem dependências (PR 3)
  tokens.test.mjs         # 29 testes Node, sem dependências (PR 4)
  pins.test.mjs           # 13 testes Node, sem dependências (PR 4 + PR 22)
  build.test.mjs          # 19 testes Node, sem dependências (PR 5)
  gizmo.test.mjs          # 19 testes Node, sem dependências (PR 5 + PR 18)
  token-list.test.mjs     # 5 testes Node, sem dependências (PR 18)
  section9.test.mjs       # 24 testes Node, sem dependências (PR 5)
  chrome.test.mjs         # 17 testes Node, sem dependências (PR 6)
  events.test.mjs         # 36 testes Node, sem dependências (PR 6 + PR 22)
  map-init.test.mjs       # 15 testes Node, sem dependências (PR 7)
  camera.test.mjs         # 25 testes Node, sem dependências (PR 7)
  main.test.mjs           # 15 testes Node, sem dependências (PR 7 + PR 8 + PR 9 + PR 10 + PR 29: varredura permanente de hooks)
  phone.test.mjs          # 44 testes Node, sem dependências (PR 8)
  vision-fog.test.mjs     # 26 testes Node, sem dependências (PR 9)
  vision-fov.test.mjs     # 26 testes Node, sem dependências (PR 19)
  vision-fov-realtime.test.mjs  # 15 testes Node, sem dependências (PR 22)
  cloud.test.mjs          # 42 testes Node, sem dependências (PR 10)
  integration.test.mjs    # 8 testes Node de integração estática (PR 11 + PR 13)
  structures.test.mjs     # 28 testes Node, sem dependências (PR 14 + PR 20)
  models.test.mjs         # 15 testes Node, sem dependências (PR 20)
  interiors.test.mjs      # 31 testes Node, sem dependências (PR 21)
  interiors-relative.test.mjs  # 31 testes Node, sem dependências (PR 25)
  interior-occlusion.test.mjs  # 10 testes Node, sem dependências (PR 27)
  token-move-wiring.test.mjs   # 5 testes no nível do app: fiação do movimento (PR 26)
  vehicle-sync-wiring.test.mjs # 4 testes no nível do app: fiação de veículos/tokens (PR 28)
  interior-edit.test.mjs  # 14 testes no nível do app: modo de edição de interiores (PR 29)
  z-offset.test.mjs       # 14 testes Node, sem dependências: eixo Z (PR 29)
  vehicle-chase-sync.test.mjs # 5 testes no nível do app: câmera acompanhando o veículo (PR 29)
  pr29-structures.test.mjs # 5 testes Node, sem dependências: 4 estruturas novas (PR 29)
  pr33-persistence.test.mjs # 12 testes: persistência da campanha por conta (PR 33)
  pr36-groups.test.mjs    # 13 testes: grupos do LilZap + preservação dos dados (PR 36)
  pr36-feed.test.mjs      # 22 testes: InstaGrão, galeria com importação, Ajustes (PR 36)
  pr36-extras.test.mjs    # 16 testes: Mapinha, logo-marca, apps extras (PR 36)
  pr38-calls.test.mjs     # 12 testes: chamadas solicitação→aceite nos dois sentidos (PR 38)
  pr38-content.test.mjs   # 8 testes: horóscopo/gazeta/sementes (PR 38)
  pr38-gm-feed.test.mjs   # 13 testes: InstaGrão do mestre + anti-forja (PR 38)
  pr23.test.mjs           # 17 testes Node, sem dependências (PR 23)
  history-undo.test.mjs   # 21 testes Node, sem dependências (PR 24)
  mobile.test.mjs         # 18 testes Node estáticos de mobile/desktop (PR 15)
  import-export.test.mjs  # 9 testes da importação/exportação (PR 16)
  logo.test.mjs           # 9 testes estáticos da logo (PR 17 + PR 28)
  portal.test.mjs         # 46 testes Node, sem dependências (PR 12 + PR 13)
  animations.test.mjs     # 11 testes Node, sem dependências (PR 13)
  fakes.mjs               # fakes de DOM/MapLibre + mesa real (PR 5 + PR 6 + PR 7 + PR 8 + PR 9 + PR 10 + PR 12 + PR 22)
docs/
  PR1.md                  # o que entra, decisões, invariantes, testes
  PR2.md                  # idem, com a prova de determinismo das árvores
  PR3.md                  # idem, com hooks e PRs futuros
  PR4.md                  # idem, com hooks de tokens/pins e o wiring
  PR5.md                  # idem, com hooks de UI/seção 9 e a correção do hover
  PR6.md                  # idem, com o inventário dos 47 handlers da seção 12
  PR7.md                  # idem, com ordem das camadas, ordem de init e hooks futuros
  PR8.md                  # idem, com o inventário da seção 12c e os hooks do cloud
  PR9.md                  # idem, com o inventário da seção 12d e a preparação para o futuro
  PR10.md                 # idem, com o inventário da seção 12e, o seam de planos e a preparação para o futuro
  PR11.md                 # idem, com a cobertura de ids, o grafo de imports, o rollback e o roteiro de teste manual
  PR12.md                 # idem, com o mapa portal.js → src/portal/, a marca Xandre, os tokens e a preparação para o futuro
  PR13.md                 # idem, com o visual do XPRPG reconstruído, o que foi NÃO copiado e as animações
  PR14.md                 # idem, com o registro de estruturas, a tenda e as decisões
  PR15.md                 # idem, com a auditoria mobile/desktop (antes/depois) e as pendências
  PR16.md                 # idem, com o diagnóstico da importação quebrada e a correção
  PR17.md                 # idem, com a integração da logo (PR 17)
  PR18.md                 # idem, com o diagnóstico das alças sumidas e do destaque da sidebar (PR 18)
  PR19.md                 # idem, com o FOV dinâmico, o ciclo do dia e o que muda/fica na névoa (PR 19)
  PR20.md                 # idem, com a chama, a palmeira e os matos refeitos e as 5 estruturas novas (PR 20)
  PR21.md                 # idem, com o interior (entrar/sair, filhos, isolamento, teto, FOV) e os próximos passos (PR 21)
  PR22.md                 # idem, com o diagnóstico do rastro permanente, a correção (FOV na `fog-layer` e nos pins) e o que muda/fica (PR 22)
  PR23.md                 # idem, com o diagnóstico do vazamento dos Pins, a câmera dos jogadores no interior e o que muda/fica (PR 23)
  PR24.md                 # idem, com o diagnóstico do history/redo (só tokens), o snapshot de desenhos, o Ctrl+Z e o que entra/não entra no histórico (PR 24)
  PR25.md                 # idem, com as coordenadas locais dos filhos, a migração na leitura e a investigação da transparência/oclusão (item 5) com a causa raiz (PR 25)
  PR26.md                 # idem, com o diagnóstico da regressão dos tokens (fiação faltando desde o PR 3 + PR 7) e a correção (PR 26)
  PR27.md                 # idem, com o pai fantasma dentro do interior e o piso abaixo do 3D, as decisões e a verificação fail-before (PR 27)
  PR28.md                 # idem, com o diagnóstico da logo sumindo (height: 100% numa linha de grid automática → img 500×500 recortado numa faixa transparente), a correção (altura em px + aspect-ratio do viewBox + sem arraste) e a prova de render; mais o diagnóstico da sincronização de veículos/tokens (hooks `refreshCars`/`syncTokenMarkers` faltando no `main.js`) e os matos refeitos como pontinhas verticais (PR 28)
  PR36.md                 # idem, com os aplicativos dos celulares (grupos, InstaGrão, galeria, Ajustes, Mapinha, extras), onde os dados vivem sem nó novo no Firebase, a preservação dos dados antigos e o roteiro de validação manual (PR 36)
  PR37.md                 # idem, com a administração dos celulares pelo mestre (NPCs por mensagem) (PR 37)
  PR38.md                 # idem, com a causa raiz das chamadas entre contas, conteúdo sem Stands, Gazeta 1–2/dia, sementes novas e InstaGrão do mestre (PR 38)
  PR29.md                 # idem, com o modo de edição de interiores (pai travado, Esc em 2 níveis), o eixo Z (`zOffset`, alça ⇕), a câmera acompanhando o veículo (hooks `sendCars`/`broadcastStateSoon` faltando no `main.js`), as 4 estruturas novas e a varredura permanente de hooks (PR 29)
  COMO-CRIAR-UMA-ESTRUTURA.md  # tutorial: como criar uma estrutura nova em 3 passos (PR 14)
  XPRPG-DESIGN.md         # engenharia reversa do XPRPG (xprpgofc) — fontes, paleta, botões, cards, animações (PR 13)
```

## Como rodar os testes

```sh
node --test tests/*.test.mjs
```

1133 testes (1130 pass + 3 skipped pré-existentes; base PR 1–57
medida com 1127 + 6 novos da PR 58), sem dependências, sem build.
Requer Node 18+ (ES Modules e `node:test`).

Os testes do PR 26 e do PR 28 montam o app real via `createApp`
e importam os módulos dos PRs 1 a 25
(`src/config`, `src/core/*`, `src/map/*`, `src/entities/*`,
`src/ui/*`, `src/camera/*`, `src/phone/*`, `src/online/*`,
`src/main.js`, `src/portal/*`), que já estão na `main`. Para
rodar fora do repositório, sobreponha esta pasta sobre uma
cópia da `main` (ou dos diretórios dos PRs 1 a 14) —
ver `docs/PR23.md`.

## Como criar uma estrutura nova

1. Copie `src/entities/structures/tent.js` para
   `src/entities/structures/<id>.js` e troque os dados
   (id em kebab-case, rótulo, categoria, cor, altura,
   geometria, dica).
2. Acrescente uma linha ao índice em
   `src/entities/structures/index.js`.
3. Rode `node --test tests/structures.test.mjs`.

Nenhum outro arquivo precisa mudar — a estrutura aparece
sozinha na UI de construção. Ver o tutorial completo em
`docs/COMO-CRIAR-UMA-ESTRUTURA.md`.

## Como adicionar uma região nova

1. Copie `src/config/regions/diadema.js` para
   `src/config/regions/<id>.js` e troque os dados.
2. Acrescente uma linha ao `REGIONS` em `src/config/regions.js`.
3. Passe o id para `getRegion(id)` / `createGeo()` / `createState()`.

Nenhum outro arquivo precisa mudar. Ver `docs/PR1.md`.

## Créditos

Criado por Pablo Vasconcelos.
