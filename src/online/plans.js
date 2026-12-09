/**
 * Xandre — src/online/plans.js
 * PR 10 (Online/Firebase — seção 12e de `mapa3d.js`)
 *
 * SEAM DE PLANOS (diretriz macro do Pablo — preparar o terreno,
 * NÃO implementar o gating agora): um único lugar que responde
 * "este plano pode usar este recurso?". Por enquanto, TUDO é
 * liberado — nenhum módulo chama `canUse` ainda, e nenhum
 * comportamento muda. Quando o sistema de planos for
 * implementado (depois da pausa de análise ao fim desta etapa),
 * a tabela abaixo vira a fonte canônica e os módulos passam a
 * consultá-la nos pontos documentados em `docs/PR10.md`,
 * em vez de espalhar `if (plan === ...)` pelo código.
 *
 * Planos observados no XPRpg (referência do Pablo):
 * - "iniciado" (R$ 0) — o plano gratuito;
 * - "aventureiro" (R$ 14,90/mês);
 * - "mestre-dos-magos" (R$ 24,90/mês) — o plano com mais
 *   recursos, que no futuro destrava as ações dinâmicas
 *   dentro do mapa.
 *
 * Recursos candidatos (ainda NÃO usados — só nomes, para a
 * discussão da pausa): "vision-radius-extended" (raio da
 * névoa de visão além do teto gratuito), "vision-gm-strength"
 * (força da névoa no mestre), "ai-assistant" (o assistente
 * de IA exclusivo de planos pagos), "dynamic-actions" (ações
 * dinâmicas no mapa), "extra-structures" (estruturas além
 * do limite gratuito).
 */

"use strict";

/** Planos conhecidos (nomes da referência XPRpg). */
export const PLANS = ["iniciado", "aventureiro", "mestre-dos-magos"];

/**
 * `canUse(feature, plan)` — por enquanto, libera tudo.
 * `feature` é o nome do recurso (ver o cabeçalho);
 * `plan` é um dos `PLANS` (ou `null`/desconhecido, que vale
 * como plano gratuito). Quando o gating for implementado,
 * esta função passa a consultar a tabela de planos — e só
 * ela muda; os chamadores já estarão no lugar certo.
 */
export function canUse(feature, plan) {
  void feature;
  void plan;
  return true;
}

/**
 * Plano de um usuário (ainda não implementado: devolve o
 * gratuito). Quando houver conta + assinatura no Firebase,
 * isto lerá o plano salvo no perfil do usuário.
 */
export function planOf(user) {
  void user;
  return "iniciado";
}
