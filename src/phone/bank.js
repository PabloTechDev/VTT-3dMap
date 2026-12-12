/**
 * Xandre — src/phone/bank.js
 * PR 45 (Banco do celular + administração do mestre)
 *
 * Lógica pura do banco da mesa, sem DOM e sem Firebase (o
 * transporte vive em `src/online/cloud.js` e a tela em
 * `src/phone/phone.js`). Dinheiro é sempre centavos inteiros:
 * nada de float guardando saldo.
 *
 * Modelo (sem nó novo no Firebase, sem regra nova, padrão das
 * PRs 36–40): o livro-razão da mesa vive no nó do MESTRE,
 * `chats/bank_{uidDoMestre}/ledger` — a regra atual
 * `chats/$c.contains(auth.uid)` só libera a escrita para o
 * dono do nome, ou seja, só o mestre grava lançamento. O
 * jogador não escreve saldo nenhum: ele grava uma INTENÇÃO em
 * `chats/bank_{uid}/intent` (só ele escreve no próprio nó,
 * como o movimento da PR 40), o mestre valida (conta existe,
 * valor válido, saldo cobre) e só então lança no livro-razão
 * e grava o resultado em `chats/bank_{uidDoMestre}/results`.
 * Saldo e extrato são derivados do livro-razão por estas
 * funções — não existe campo "saldo" gravado para adulterar.
 *
 * Lançamento (`ledger/{pushKey}`):
 * - transferência: `{ id, kind:"transfer", from, to, cents,
 *   fromName, toName, fromNumber, toNumber, desc, t }`
 * - ajuste do mestre: `{ id, kind:"gm", account, deltaCents,
 *   name, number, desc, t }` (delta com sinal; "definir" vira
 *   o delta necessário, calculado na hora pelo mestre)
 * `id` da transferência é o id da intenção do jogador: o
 * mestre nunca lança o mesmo id duas vezes (idempotência se a
 * intenção for reentregue ao reabrir a sala).
 *
 * Conta de NPC: o uid derivado da PR 37
 * (`npc~{uidDoMestre}~{número}`) é a conta; o mesmo número em
 * vários celulares é a mesma conta. Ajustes do mestre valem
 * para jogador e NPC pelo mesmo caminho.
 */

"use strict";

/** Teto de uma operação (R$ 1.000.000,00) — trava de sanidade. */
export const BANK_MAX_CENTS = 100000000;
/** Descrição do lançamento (extrato). */
export const BANK_DESC_MAX = 80;

/**
 * "12,34" / "12.34" / "1.234,56" / "50" → centavos inteiros.
 * Devolve null para qualquer coisa inválida (texto, zero,
 * negativo, NaN, vazio, acima do teto) — quem chama recusa
 * com aviso e não altera nada.
 */
export function parseAmountToCents(raw) {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    const cents = Math.round(raw * 100);
    return cents > 0 && cents <= BANK_MAX_CENTS ? cents : null;
  }
  let s = String(raw ?? "").trim().replace(/^R\$\s*/i, "").replace(/\s+/g, "");
  if (!s || s.startsWith("-") || s.startsWith("+")) return null;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d+(,\d{1,2})?$/.test(s)) s = s.replace(",", ".");
  else if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return Number.isFinite(cents) && cents > 0 && cents <= BANK_MAX_CENTS ? cents : null;
}

/** Centavos → "R$ 1.234,56" (negativo com sinal na frente). */
export function formatBRL(cents) {
  const n = Math.trunc(Number(cents) || 0);
  const abs = Math.abs(n);
  const reais = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const cent = String(abs % 100).padStart(2, "0");
  return `${n < 0 ? "-" : ""}R$ ${reais},${cent}`;
}

const cleanText = (v, max) => String(v ?? "").trim().slice(0, max);
const centsOk = (v) => Number.isInteger(v) && v > 0 && v <= BANK_MAX_CENTS;
const timeOk = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;

/**
 * Lançamento bem-formado ou null. Lançamento forjado/malformado
 * no livro-razão é ignorado na leitura (nunca vira saldo).
 */
export function sanitizeBankEntry(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const id = cleanText(raw.id, 80);
  if (!id || !timeOk(raw.t)) return null;
  const desc = cleanText(raw.desc, BANK_DESC_MAX);
  if (raw.kind === "transfer") {
    const from = cleanText(raw.from, 120);
    const to = cleanText(raw.to, 120);
    if (!from || !to || from === to || !centsOk(raw.cents)) return null;
    return {
      id, kind: "transfer", from, to, cents: raw.cents, desc, t: raw.t,
      fromName: cleanText(raw.fromName, 40), toName: cleanText(raw.toName, 40),
      fromNumber: cleanText(raw.fromNumber, 11), toNumber: cleanText(raw.toNumber, 11),
    };
  }
  if (raw.kind === "gm") {
    const account = cleanText(raw.account, 120);
    const delta = raw.deltaCents;
    if (!account || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > BANK_MAX_CENTS) return null;
    return {
      id, kind: "gm", account, deltaCents: delta, desc, t: raw.t,
      name: cleanText(raw.name, 40), number: cleanText(raw.number, 11),
    };
  }
  return null;
}

/** Mapa do Firebase (`{pushKey: lançamento}`) → lista saneada, ordem cronológica. */
export function sanitizeLedger(rawMap) {
  const out = [];
  const seen = new Set();
  for (const raw of Object.values(rawMap || {})) {
    const e = sanitizeBankEntry(raw);
    if (!e || seen.has(e.id)) continue; // mesmo id nunca conta duas vezes
    seen.add(e.id);
    out.push(e);
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Saldos de todas as contas a partir do livro-razão (começa em 0). */
export function bankBalances(entries) {
  const balances = {};
  for (const e of entries || []) {
    if (e.kind === "transfer") {
      balances[e.from] = (balances[e.from] || 0) - e.cents;
      balances[e.to] = (balances[e.to] || 0) + e.cents;
    } else if (e.kind === "gm") {
      balances[e.account] = (balances[e.account] || 0) + e.deltaCents;
    }
  }
  return balances;
}

export const bankBalanceOf = (entries, account) => bankBalances(entries)[account] || 0;

/**
 * Extrato de uma conta, do mais recente para o mais antigo:
 * `{ id, t, deltaCents, counterparty, number, desc, kind }`
 * (delta positivo = entrou, negativo = saiu).
 */
export function bankStatement(entries, account) {
  const rows = [];
  for (const e of entries || []) {
    if (e.kind === "transfer" && e.from === account)
      rows.push({ id: e.id, t: e.t, deltaCents: -e.cents, counterparty: e.toName || "Conta da mesa", number: e.toNumber || "", desc: e.desc || "", kind: "transfer" });
    else if (e.kind === "transfer" && e.to === account)
      rows.push({ id: e.id, t: e.t, deltaCents: e.cents, counterparty: e.fromName || "Conta da mesa", number: e.fromNumber || "", desc: e.desc || "", kind: "transfer" });
    else if (e.kind === "gm" && e.account === account)
      rows.push({ id: e.id, t: e.t, deltaCents: e.deltaCents, counterparty: "Mestre da mesa", number: "", desc: e.desc || "", kind: "gm" });
  }
  return rows.sort((a, b) => b.t - a.t);
}

/**
 * Resolve um número de celular para a conta da mesa: jogador
 * da sala ou NPC administrado (mesmo número = mesma conta).
 * Devolve `{ account, name, number, npc }` ou null (número
 * inexistente na mesa — a transferência é recusada).
 */
export function resolveBankAccount({ players = {}, npcAdmin = {} } = {}, digits) {
  const number = String(digits || "").replace(/\D/g, "");
  if (number.length !== 11) return null;
  for (const [uid, p] of Object.entries(players || {}))
    if (p && String(p.number) === number)
      return { account: uid, name: cleanText(p.name, 40) || "Jogador", number, npc: false };
  for (const e of Object.values(npcAdmin || {}))
    if (e && e.number === number && typeof e.uid === "string" && e.uid)
      return { account: e.uid, name: cleanText(e.name, 40) || "NPC", number, npc: true };
  return null;
}

/** Contas de NPC únicas por número (para o painel do mestre). */
export function npcBankAccounts(npcAdmin = {}) {
  const byNumber = new Map();
  for (const e of Object.values(npcAdmin || {})) {
    if (!e || typeof e.number !== "string" || typeof e.uid !== "string" || !e.uid) continue;
    if (!byNumber.has(e.number))
      byNumber.set(e.number, { account: e.uid, name: cleanText(e.name, 40) || "NPC", number: e.number, npc: true });
  }
  return [...byNumber.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

/**
 * Valida uma transferência contra o livro-razão atual.
 * Devolve `{ ok:true }` ou `{ ok:false, error }` com o motivo
 * real para mostrar ao jogador — nada é alterado na recusa.
 */
export function validateTransfer({ entries = [], from = "", to = null, cents = null } = {}) {
  if (!from) return { ok: false, error: "Entre numa sala online para usar o banco." };
  if (!to || !to.account) return { ok: false, error: "Número não encontrado na mesa. Confira o número e tente de novo." };
  if (to.account === from) return { ok: false, error: "Esse número é o seu. Escolha outra conta." };
  if (!centsOk(cents)) return { ok: false, error: "Valor inválido: digite um valor maior que zero." };
  if (bankBalanceOf(entries, from) < cents)
    return { ok: false, error: `Saldo insuficiente: você tem ${formatBRL(bankBalanceOf(entries, from))}.` };
  return { ok: true };
}

/**
 * Delta de um ajuste do mestre ("add" | "remove" | "set").
 * Saldo nunca fica negativo: retirar mais do que tem e
 * definir negativo são recusados; definir o saldo que já é
 * também (nada para lançar).
 */
export function gmAdjustDelta({ entries = [], account = "", op = "", cents = null } = {}) {
  if (!account) return { ok: false, error: "Conta não encontrada na mesa." };
  if (!["add", "remove", "set"].includes(op)) return { ok: false, error: "Operação inválida." };
  if (op === "set" ? !(Number.isInteger(cents) && cents >= 0 && cents <= BANK_MAX_CENTS) : !centsOk(cents))
    return { ok: false, error: "Valor inválido: digite um valor maior que zero." };
  const balance = bankBalanceOf(entries, account);
  const deltaCents = op === "add" ? cents : op === "remove" ? -cents : cents - balance;
  if (deltaCents === 0) return { ok: false, error: `O saldo já é ${formatBRL(balance)}.` };
  if (balance + deltaCents < 0)
    return { ok: false, error: `Saldo insuficiente: a conta tem ${formatBRL(balance)}.` };
  return { ok: true, deltaCents, balance };
}
