/**
 * Xandre — src/online/master-gate.js
 * PR 53 (segurança: link de mestre só abre para o dono)
 *
 * Decisão pura de papel ao abrir o mapa pelo link de mestre
 * (`mapa3d.html?room=CODIGO`, sem `view=players`).
 *
 * Antes do PR 53 o papel era decidido SÓ pela URL:
 * `resolveEnv` (`src/core/store.js`) marcava
 * `playersMode = params.get("view") === "players"` e o
 * `bootstrap()` do `main.js` montava a mesa do mestre para
 * qualquer aba sem esse parâmetro — logada ou não, dona ou
 * não. A única checagem de dono era no `cloudResumeRoom`
 * (não transmitir por cima da campanha de outra conta), mas
 * a interface de edição abria inteira: foi assim que um
 * jogador com o link de mestre entrou "com poderes de
 * mestre".
 *
 * Agora, havendo `?room=` e Firebase configurado, o
 * `main.js` NÃO monta a mesa antes desta decisão:
 * - `owner`   — `meta/master` é o uid logado: mesa do mestre.
 * - `claim`   — sala antiga SEM `meta` registrado, mas esta
 *               conta consta como mestre no índice dela
 *               (`userRooms/{uid}/{código}` role "master") E
 *               este navegador tem a evidência local do
 *               mestre (sala gravada + save local da
 *               campanha): reivindica gravando o `meta`.
 *               Nunca basta o link: quem só tem o link
 *               vazado não tem nenhuma das duas evidências.
 * - `login`   — deslogado: tela de login da trava.
 * - `other`   — logado, mas a campanha é de outra conta:
 *               tela clara + caminho de jogador.
 * - `no-owner`— `meta` existe sem `master`, ou sala sem
 *               `meta` e sem evidência de reivindicação:
 *               bloqueado (nada de "primeiro que abrir vira
 *               dono").
 *
 * Limite honesto: isto é proteção no cliente. A escrita do
 * estado na nuvem já era protegida pelas regras do Firebase
 * (`state`/`cam`/`cars`/`images` só escrevem para
 * `meta/master`); ver docs/PR53.md para o risco residual.
 */

"use strict";

/**
 * Decide o papel. Entradas (todas já lidas por quem chama):
 * - `uid`: uid logado ou null/"" (deslogado);
 * - `meta`: valor de `rooms/{código}/meta` ou null;
 * - `indexRole`: `userRooms/{uid}/{código}.role` ou null;
 * - `localEvidence`: este navegador guarda a sala como sala
 *   do mestre E o save local da campanha.
 */
export function decideMasterAccess({ uid = null, meta = null, indexRole = null, localEvidence = false } = {}) {
  if (!uid) return "login";
  if (meta && typeof meta === "object") {
    if (meta.master) return meta.master === uid ? "owner" : "other";
    return "no-owner";
  }
  // Sem meta: só reivindica quem já consta como dono nos
  // dados existentes (índice da própria conta + evidência
  // local deste navegador). Link vazado não reivindica nada.
  if (indexRole === "master" && localEvidence) return "claim";
  return "no-owner";
}
