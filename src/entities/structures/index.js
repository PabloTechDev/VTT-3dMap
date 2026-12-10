/**
 * Xandre — src/entities/structures/index.js
 * PR 14 (Frente A — registro modular de estruturas)
 *
 * Índice das estruturas: importa cada definição e a registra
 * no registro central (`registry.js`), na ordem dos 18 tipos
 * originais — a tenda entra por último, como 19ª, e as 5 do
 * PR 20 (loja, sobrado, quiosque, ponto de ônibus e
 * caixa-d'água) como 20ª–24ª, os 4 móveis do PR 29 como
 * 25ª–28ª e as 22 da PR 30 como 29ª–50ª.
 *
 * Para criar uma estrutura, crie
 * `src/entities/structures/<id>.js` exportando a definição e
 * importe-a aqui (1 linha). Nada mais precisa mudar: rótulo,
 * cor, altura, dica e modo de construção chegam sozinhos a
 * `src/entities/specs.js` e a `src/ui/build.js`. O passo a
 * passo está em `docs/COMO-CRIAR-UMA-ESTRUTURA.md`.
 */
"use strict";

import { register } from "./registry.js";
import { rect } from "./rect.js";
import { circle } from "./circle.js";
import { triangle } from "./triangle.js";
import { pole } from "./pole.js";
import { rock } from "./rock.js";
import { tree } from "./tree.js";
import { building } from "./building.js";
import { car } from "./car.js";
import { bus } from "./bus.js";
import { metro } from "./metro.js";
import { bike } from "./bike.js";
import { wall } from "./wall.js";
import { hut } from "./hut.js";
import { campfire } from "./campfire.js";
import { palm } from "./palm.js";
import { grassL } from "./grassL.js";
import { grassM } from "./grassM.js";
import { grassH } from "./grassH.js";
import { tent } from "./tent.js";
import { loja } from "./loja.js";
import { sobrado } from "./sobrado.js";
import { quiosque } from "./quiosque.js";
import { pontoDeOnibus } from "./ponto-de-onibus.js";
import { caixaDagua } from "./caixa-dagua.js";
import { armarioDuasPortas } from "./armario-duas-portas.js";
import { carteiraEscolar } from "./carteira-escolar.js";
import { mesa } from "./mesa.js";
import { janela } from "./janela.js";
import { casaTerrea } from "./casa-terrea.js";
import { galpaoIndustrial } from "./galpao-industrial.js";
import { postoDeGasolina } from "./posto-de-gasolina.js";
import { igreja } from "./igreja.js";
import { torreDeVigia } from "./torre-de-vigia.js";
import { semaforo } from "./semaforo.js";
import { bancoPublico } from "./banco-publico.js";
import { lixeira } from "./lixeira.js";
import { orelhao } from "./orelhao.js";
import { hidrante } from "./hidrante.js";
import { barracaDeRua } from "./barraca-de-rua.js";
import { cacambaDeEntulho } from "./cacamba-de-entulho.js";
import { vasoDePlanta } from "./vaso-de-planta.js";
import { totemExcentrico } from "./totem-excentrico.js";
import { maquinaDesconhecida } from "./maquina-desconhecida.js";
import { monumentoImpossivel } from "./monumento-impossivel.js";
import { esculturaAbsurda } from "./escultura-absurda.js";
import { trator } from "./trator.js";
import { roloCompressor } from "./rolo-compressor.js";
import { caminhao } from "./caminhao.js";
import { caixaDeCorreio } from "./caixa-de-correio.js";
import { padaria } from "./padaria.js";
import { portalInterdimensional } from "./portal-interdimensional.js";

register(rect);
register(circle);
register(triangle);
register(pole);
register(rock);
register(tree);
register(building);
register(car);
register(bus);
register(metro);
register(bike);
register(wall);
register(hut);
register(campfire);
register(palm);
register(grassL);
register(grassM);
register(grassH);
register(tent);
register(loja);
register(sobrado);
register(quiosque);
register(pontoDeOnibus);
register(caixaDagua);
register(armarioDuasPortas);
register(carteiraEscolar);
register(mesa);
register(janela);
register(casaTerrea);
register(galpaoIndustrial);
register(postoDeGasolina);
register(igreja);
register(torreDeVigia);
register(semaforo);
register(bancoPublico);
register(lixeira);
register(orelhao);
register(hidrante);
register(barracaDeRua);
register(cacambaDeEntulho);
register(vasoDePlanta);
register(totemExcentrico);
register(maquinaDesconhecida);
register(monumentoImpossivel);
register(esculturaAbsurda);
register(trator);
register(roloCompressor);
register(caminhao);
register(caixaDeCorreio);
register(padaria);
register(portalInterdimensional);

export {
  register,
  get,
  list,
  listByCategory,
  validateStructureDef,
  createRegistry,
  CATEGORIES,
  GEOMETRIES,
  LEGACY_IDS,
} from "./registry.js";
