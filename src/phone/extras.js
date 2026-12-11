/**
 * Xandre — src/phone/extras.js
 * PR 36 (Expansão dos aplicativos dos celulares — frente 4,
 * implementador 3: aplicativos extras temáticos)
 *
 * Quatro aplicativos do celular do jogador, sem tocar nos
 * dados existentes do aparelho (contatos, mensagens,
 * galeria, notas): Gazeta Bizarra, Horóscopo Bizarro, Clima
 * Bizarro e Relógio (cronômetro). A notícia do dia do mestre
 * na Gazeta (PR 39) chega pronta do cloud (`cloud.gmNews`);
 * o clima (PR 41) vem da Open-Meteo (gratuita, sem chave),
 * buscado pelo `phone.js` — este módulo só monta a URL,
 * saneia a resposta e desenha. A previsão fictícia semeada
 * por data continua existindo como reserva offline e como
 * a "reviravolta do dia" que tempera o dado real.
 *
 * O conteúdo fictício é determinístico por data: a mesma
 * edição vale o dia inteiro e para todo mundo na mesa, e
 * muda no dia seguinte — sem servidor, sem sorteio a cada
 * abertura. A semente vem da data local (ano-mês-dia + o
 * nome do aplicativo) e alimenta o `mulberry32` do núcleo,
 * o mesmo gerador das árvores.
 *
 * Este módulo é conteúdo + render (HTML em string, padrão
 * do `phoneRender`); quem registra os aplicativos em
 * `PHONE_APPS`, despacha cliques e guarda o estado do
 * cronômetro é o `phone.js`. Nada aqui lê nem grava
 * storage.
 */

"use strict";

import { mulberry32 } from "../core/rng.js";
import { escapeHTML } from "../core/utils.js";

/** Chave do dia local (a hora não muda a edição do dia). */
export function chaveDoDia(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Semente estável a partir de texto (FNV-1a de 32 bits). */
function semente(texto) {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Gerador do dia para um aplicativo (e um recorte opcional). */
function rngDoDia(app, date, recorte = "") {
  return mulberry32(semente(`${app}:${chaveDoDia(date)}${recorte ? `:${recorte}` : ""}`));
}

const escolhe = (rng, lista) => lista[Math.floor(rng() * lista.length)];

/** `n` itens distintos, embaralhados pelo gerador do dia. */
function amostra(rng, lista, n) {
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia.slice(0, n);
}

// ---------------------------------------------------------------------------
// Gazeta Bizarra — notícias de Diadema com tom de lore
// ---------------------------------------------------------------------------

const MANCHETES = [
  { editoria: "Cidade", titulo: "Homem é visto andando de costas pela Av. Fábio Eduardo Ramos Esquivel e ninguém consegue alcançá-lo", resumo: "Testemunhas juram que ele não corre: é a rua que fica mais longa atrás dele. A prefeitura nega envolvimento e pede que os moradores evitem contato visual." },
  { editoria: "Cidade", titulo: "Ponto de ônibus do Centro amanhece com banco extra que não estava no projeto", resumo: "Quem senta no banco novo relata ouvir o próximo ônibus chegando antes de ele virar a esquina. A empresa de transporte diz que o banco 'sempre esteve lá'." },
  { editoria: "Mistério", titulo: "Relógios do Parque das Fontes do Ipiranga atrasam exatamente 7 minutos, só às terças", resumo: "Pesquisadores não encontram explicação. Um senhor que alimenta os patos garante: 'é o parque respirando'. A administração recomenda conferir o celular." },
  { editoria: "Cidade", titulo: "Fila da padaria anda para trás e cliente sai com o pão de ontem", resumo: "O pão estava quente, mas a nota fiscal era da véspera. O dono, filosófico, declarou: 'aqui o tempo também faz fila'." },
  { editoria: "Esporte", titulo: "Time de várzea vence por 3 a 0 com gols marcados no mesmo minuto", resumo: "O árbitro anotou os três gols às 16h42. A súmula foi aceita sem contestação porque ninguém, nem o time perdedor, lembra de ter visto a bola entrar." },
  { editoria: "Mistério", titulo: "Sombra de morador chega em casa 10 minutos antes dele, todo dia", resumo: "A família já se acostumou e deixa a porta destrancada para a sombra. 'Ela é pontual, ele é que atrasa', explica a esposa." },
  { editoria: "Cidade", titulo: "Semáforo do cruzamento principal passa a abrir só para quem acena", resumo: "Motoristas que buzinam ficam parados; quem cumprimenta com a mão passa. A CET estuda incluir 'educação' no manual de trânsito." },
  { editoria: "Cultura", titulo: "Estátua da praça muda de pose durante a madrugada, afirma vigia noturno", resumo: "Fotos de dias diferentes mostram o braço em ângulos distintos. O escultor, procurado, respondeu apenas: 'ela sempre foi expressiva'." },
  { editoria: "Mistério", titulo: "Chuva cai só dentro do guarda-chuva de uma moradora do Taboão", resumo: "Do lado de fora, céu limpo. A moradora, resignada, passou a carregar o guarda-chuva fechado e uma toalha." },
  { editoria: "Cidade", titulo: "Ônibus circular completa a volta e retorna com passageiros de 1987", resumo: "Os passageiros desceram confusos com o preço da passagem, mas elogiaram o ar-condicionado. A viação investiga o itinerário." },
  { editoria: "Economia", titulo: "Feirante vende 'tempo engarrafado' e esgota o estoque em uma hora", resumo: "Clientes relatam que o produto funciona, mas só para atrasos de até 15 minutos. A segunda leva já tem lista de espera." },
  { editoria: "Mistério", titulo: "Eco do viaduto responde com a frase que a pessoa ia dizer", resumo: "Moradores testaram gritando perguntas e receberam as próprias respostas adiantadas. O eco se recusa a comentar." },
  { editoria: "Cidade", titulo: "Cachorro de rua é eleito síndico honorário e aprova todas as pautas dormindo", resumo: "A assembleia foi unânime. A primeira medida do novo síndico foi uma soneca de três horas no hall, considerada 'gestão presente'." },
  { editoria: "Cultura", titulo: "Biblioteca municipal recebe livro que ninguém escreveu, com dedicatória ao leitor", resumo: "Cada pessoa que abre o livro encontra o próprio nome na primeira página. O empréstimo é de 7 dias, 'ou até ele terminar de te ler', diz a bibliotecária." },
  { editoria: "Mistério", titulo: "Luzes do estádio acendem sozinhas e formam constelação desconhecida", resumo: "Astrônomos amadores mapearam o desenho: parece uma seta apontando para o centro da cidade. Ninguém sabe o que há lá — ou todo mundo finge que não sabe." },
  { editoria: "Cidade", titulo: "Morador planta árvore no quintal e colhe chaves de portas que não existem", resumo: "São 23 chaves até agora, todas diferentes. Ele guarda numa caixa 'para quando as portas aparecerem'." },
  { editoria: "Esporte", titulo: "Corredor completa maratona local sem sair do quarteirão", resumo: "O GPS registrou 42 km; as câmeras mostram o atleta parado, amarrando o tênis, por 2 horas. A medalha foi entregue mesmo assim." },
  { editoria: "Mistério", titulo: "Telefone público fora de serviço toca toda noite às 3h33", resumo: "Quem atende ouve a própria voz dizendo 'não atende amanhã'. A operadora promete remover o aparelho 'quando ele deixar'." },
];

/**
 * Edição do dia da Gazeta Bizarra (PR 38): só 1 ou 2 notícias
 * por dia. A quantidade alterna pela paridade do dia (número
 * de dias desde a epoch, pela data local), então a virada do
 * dia sempre muda a edição — sem depender da edição anterior
 * e igual para a mesa inteira. Quais manchetes entram continua
 * semeado pela data.
 */
export function gazetaDoDia(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const rng = rngDoDia("gazeta", d);
  const diaNumero = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  const quantidade = 1 + (Math.abs(diaNumero) % 2);
  return { data: chaveDoDia(d), manchetes: amostra(rng, MANCHETES, quantidade) };
}

// ---------------------------------------------------------------------------
// PR 39 — notícia do dia do mestre (área administrativa da Gazeta)
// ---------------------------------------------------------------------------

/** Tetos da notícia do mestre (título e conteúdo). */
export const GM_NEWS_TITLE_MAX = 120;
export const GM_NEWS_BODY_MAX = 2000;

/**
 * Saneia a notícia do mestre vinda do Firebase (ou do
 * formulário do painel): título numa linha só, conteúdo com
 * parágrafos preservados (linha em branco separa), tetos
 * cortados. Sem título ou sem conteúdo, `null` — notícia
 * inválida nunca aparece na Gazeta nem é gravada.
 */
export function sanitizeGmNews(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = String(raw.title || "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, GM_NEWS_TITLE_MAX);
  const body = String(raw.body || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, GM_NEWS_BODY_MAX);
  if (!title || !body) return null;
  return { title, body, t: typeof raw.t === "number" ? raw.t : 0 };
}

// ---------------------------------------------------------------------------
// Horóscopo Bizarro — tradicional, com presságios do universo bizarro (PR 38)
// ---------------------------------------------------------------------------

export const SIGNOS = [
  { id: "aries", nome: "Áries", ico: "♈", datas: "21 mar – 19 abr" },
  { id: "touro", nome: "Touro", ico: "♉", datas: "20 abr – 20 mai" },
  { id: "gemeos", nome: "Gêmeos", ico: "♊", datas: "21 mai – 20 jun" },
  { id: "cancer", nome: "Câncer", ico: "♋", datas: "21 jun – 22 jul" },
  { id: "leao", nome: "Leão", ico: "♌", datas: "23 jul – 22 ago" },
  { id: "virgem", nome: "Virgem", ico: "♍", datas: "23 ago – 22 set" },
  { id: "libra", nome: "Libra", ico: "♎", datas: "23 set – 22 out" },
  { id: "escorpiao", nome: "Escorpião", ico: "♏", datas: "23 out – 21 nov" },
  { id: "sagitario", nome: "Sagitário", ico: "♐", datas: "22 nov – 21 dez" },
  { id: "capricornio", nome: "Capricórnio", ico: "♑", datas: "22 dez – 19 jan" },
  { id: "aquario", nome: "Aquário", ico: "♒", datas: "20 jan – 18 fev" },
  { id: "peixes", nome: "Peixes", ico: "♓", datas: "19 fev – 20 mar" },
];

const PREVISÕES = [
  "O dia amanhece com um presságio no ar: algo que você perdeu volta sozinho para o seu bolso. Confira os bolsos antes de sair — e não estranhe se encontrar algo que nunca foi seu.",
  "No amor, uma coincidência se repete três vezes. Na terceira, não é coincidência: é convite. Aceite com cautela e repare se a sombra da pessoa combina com ela.",
  "Alguém do passado volta com uma proposta estranha. Ouça tudo, aceite só metade — e desconfie se a pessoa souber coisas que você nunca contou.",
  "Dia de guardar energia: as forças misteriosas da cidade rendem o dobro depois do pôr do sol. Evite decisões importantes antes do almoço.",
  "Um objeto comum vai parecer importante demais. É porque é. Guarde no bolso e não mostre para ninguém até entender o porquê.",
  "Sua presença está chamativa hoje: aliados se aproximam, rivais também. Escolha bem quem fica a menos de 2 metros de você.",
  "O caminho mais curto está bloqueado por algo inexplicável. O desvio, por outro lado, guarda exatamente o que você procura.",
  "No trabalho, uma frase dita sem pensar vai ser lembrada por todo mundo. Fale com o coração, mas escolha as palavras como quem desarma uma armadilha.",
  "Dinheiro esquecido em lugar improvável tende a reaparecer hoje. Se o valor for maior do que você lembra, não gaste: pode ser de outra época.",
  "Dia favorável para revelar um segredo guardado há tempos — mas só um. O resto continua sendo segredo, e a cidade agradece.",
  "O humor comanda o dia: se você rir, as coisas estranhas ficam do seu lado. Leve os problemas a sério, você não.",
  "Evite espelhos, vidraças e superfícies que devolvem o olhar por tempo demais. Hoje, o reflexo pisca primeiro.",
];

const PRESSAGIOS_DO_DIA = [
  "uma sombra que chega em casa antes do dono",
  "um eco que responde antes da pergunta",
  "um relógio que atrasa exatamente 7 minutos",
  "uma porta que só aparece para quem não está procurando",
  "um vento que sussurra o seu nome na esquina",
  "uma moeda antiga que sempre cai do mesmo lado",
  "um cachorro que encara o nada — e o nada encara de volta",
  "uma luz acesa numa janela que ontem não existia",
];

const CONSELHOS = [
  "Anote o nome de quem te ajudar hoje. Dívida de gratidão também é poder.",
  "Carregue o celular: uma ligação importante vem de um número desconhecido.",
  "Não aceite desafios de estranhos com chapéu chamativo.",
  "Coma bem antes de sair. Presságio nenhum se cumpre de barriga vazia.",
  "Se ouvir música vinda de lugar nenhum, siga o ritmo — mas de longe.",
  "Guarde uma foto do céu de hoje. Amanhã ele pode estar diferente.",
  "Confie em quem lembra do seu aniversário sem olhar o celular.",
  "Evite atalhos pelo parque depois das 18h. Hoje o parque está esquisito.",
];

/** Previsão do dia do signo, ou `null` para signo desconhecido. */
export function horoscopoDoDia(signoId, date = new Date()) {
  const signo = SIGNOS.find((s) => s.id === signoId);
  if (!signo) return null;
  const rng = rngDoDia("horoscopo", date, signo.id);
  return {
    signo,
    previsao: escolhe(rng, PREVISÕES),
    pressagio: escolhe(rng, PRESSAGIOS_DO_DIA),
    conselho: escolhe(rng, CONSELHOS),
    numero: 1 + Math.floor(rng() * 99),
    energia: 1 + Math.floor(rng() * 5),
  };
}

// ---------------------------------------------------------------------------
// Clima Bizarro — previsão fictícia de Diadema
// ---------------------------------------------------------------------------

const CONDICOES = [
  { condicao: "Ensolarado com nuvens em forma de seta", icone: "☀️" },
  { condicao: "Nublado, com chance de eco", icone: "☁️" },
  { condicao: "Chuva localizada (só sobre quem merece)", icone: "🌦️" },
  { condicao: "Vento que sussurra nomes", icone: "💨" },
  { condicao: "Neblina dramática ao amanhecer", icone: "🌫️" },
  { condicao: "Sol forte e sombras atrasadas", icone: "🌤️" },
  { condicao: "Tempestade contida em um quarteirão", icone: "⛈️" },
  { condicao: "Céu limpo, lua adiantada", icone: "🌙" },
];

const REVIRAVOLTAS = [
  "Às 15h, uma nuvem em forma de mão aponta para o centro. Quem seguir a direção encontra o que perdeu na semana passada.",
  "A temperatura cai 5 graus só dentro das sombras. Aproveite para pensar na vida — ou para fugir de alguém.",
  "Rajadas de vento carregam pétalas de uma árvore que não existe na cidade. Colecione uma: dá sorte em batalha.",
  "O pôr do sol dura o dobro do normal hoje. Dá tempo de fazer a pose, o discurso e ainda chegar para o jantar.",
  "Uma chuva rápida molha só o lado esquerdo das pessoas. O lado direito permanece seco e confuso.",
  "O arco-íris de hoje tem uma cor a mais. Não olhe diretamente para a cor nova por muito tempo.",
  "À noite, as estrelas formam uma constelação em forma de seta. Astrônomos negam, mas todo mundo viu.",
  "Um trovão soa exatamente quando alguém mente em voz alta na cidade. Dia difícil para políticos e vilões.",
];

/** Previsão fictícia do dia para Diadema. */
export function climaDoDia(date = new Date()) {
  const rng = rngDoDia("clima", date);
  const { condicao, icone } = escolhe(rng, CONDICOES);
  const min = 14 + Math.floor(rng() * 7); // 14–20 °C
  const max = min + 5 + Math.floor(rng() * 6); // min+5 a min+10
  const horas = [6, 9, 12, 15, 18, 21].map((hora) => {
    // Curva simples do dia: frio cedo, pico às 15h, cai à noite.
    const fracao = 1 - Math.abs(hora - 15) / 12;
    const temp = Math.round(min + (max - min) * Math.max(0.1, fracao) + (rng() * 2 - 1));
    return { hora, temp: Math.max(min - 1, Math.min(max + 1, temp)), icone };
  });
  return {
    condicao,
    icone,
    min,
    max,
    sensacao: max + Math.floor(rng() * 3),
    vento: 4 + Math.floor(rng() * 22), // km/h
    umidade: 45 + Math.floor(rng() * 45), // %
    reviravolta: escolhe(rng, REVIRAVOLTAS),
    horas,
  };
}

// ---------------------------------------------------------------------------
// PR 41 — clima real de Diadema (Open-Meteo, sem chave)
// ---------------------------------------------------------------------------
//
// Investigação: até a PR 40 o app de clima NÃO atualizava em
// tempo real — era só a previsão fictícia acima, semeada pela
// data (nenhum fetch no projeto). A PR 41 busca o clima real
// de Diadema na Open-Meteo (API gratuita, sem chave de API,
// CORS liberado — mesmo espírito do OpenFreeMap do Mapinha),
// nas coordenadas do centro da campanha. Quem busca, guarda
// cache e agenda a atualização é o `phone.js`; aqui ficam a
// URL, o saneamento da resposta e o render.

/** Coordenadas do centro da campanha (Diadema/SP). */
export const WEATHER_LAT = -23.6575;
export const WEATHER_LON = -46.62;
/** Cache/atualização automática: 15 min (não martela a API). */
export const WEATHER_REFRESH_MS = 15 * 60 * 1000;
export const OPEN_METEO_URL =
  `https://api.open-meteo.com/v1/forecast?latitude=${WEATHER_LAT}&longitude=${WEATHER_LON}` +
  "&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m" +
  "&hourly=temperature_2m,weather_code" +
  "&daily=temperature_2m_max,temperature_2m_min" +
  "&timezone=America%2FSao_Paulo&forecast_days=2";

/** Código WMO da Open-Meteo → condição/ícone em pt-BR. */
export function weatherCodeInfo(code, isDay = true) {
  const c = Number(code);
  if (c === 0) return { condicao: isDay ? "Céu limpo" : "Noite limpa", icone: isDay ? "☀️" : "🌙" };
  if (c === 1) return { condicao: "Predominantemente limpo", icone: isDay ? "🌤️" : "🌙" };
  if (c === 2) return { condicao: "Parcialmente nublado", icone: "⛅" };
  if (c === 3) return { condicao: "Nublado", icone: "☁️" };
  if (c === 45 || c === 48) return { condicao: "Neblina", icone: "🌫️" };
  if ([51, 53, 55].includes(c)) return { condicao: "Garoa", icone: "🌦️" };
  if ([56, 57].includes(c)) return { condicao: "Garoa congelante", icone: "🌦️" };
  if ([61, 63, 65].includes(c)) return { condicao: c === 65 ? "Chuva forte" : "Chuva", icone: "🌧️" };
  if ([66, 67].includes(c)) return { condicao: "Chuva congelante", icone: "🌧️" };
  if ([71, 73, 75, 77].includes(c)) return { condicao: "Neve", icone: "❄️" };
  if ([80, 81, 82].includes(c)) return { condicao: c === 82 ? "Pancadas fortes de chuva" : "Pancadas de chuva", icone: "🌦️" };
  if ([85, 86].includes(c)) return { condicao: "Pancadas de neve", icone: "🌨️" };
  if (c === 95) return { condicao: "Tempestade", icone: "⛈️" };
  if ([96, 99].includes(c)) return { condicao: "Tempestade com granizo", icone: "⛈️" };
  return { condicao: "Tempo instável", icone: "🌦️" };
}

const numOrNull = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Saneia um dado de clima já normalizado (cache local).
 * Devolve `null` se não der para confiar nos campos.
 */
export function sanitizeWeatherData(raw) {
  if (!raw || typeof raw !== "object") return null;
  const temp = numOrNull(raw.temp);
  if (temp === null) return null;
  const horas = Array.isArray(raw.horas)
    ? raw.horas
        .map((h) => {
          const t = numOrNull(h && h.temp);
          const hora = numOrNull(h && h.hora);
          if (t === null || hora === null) return null;
          return { hora: Math.floor(hora), temp: Math.round(t), icone: String(h.icone || "🌦️").slice(0, 8) };
        })
        .filter(Boolean)
        .slice(0, 6)
    : [];
  return {
    temp: Math.round(temp),
    feels: Math.round(numOrNull(raw.feels) ?? temp),
    humidity: Math.round(numOrNull(raw.humidity) ?? 0),
    wind: Math.round(numOrNull(raw.wind) ?? 0),
    min: Math.round(numOrNull(raw.min) ?? temp),
    max: Math.round(numOrNull(raw.max) ?? temp),
    condicao: String(raw.condicao || "Tempo instável").slice(0, 80),
    icone: String(raw.icone || "🌦️").slice(0, 8),
    observedAt: String(raw.observedAt || "").slice(0, 32),
    horas,
  };
}

/**
 * Resposta da Open-Meteo → dado normalizado do app, ou
 * `null` se a resposta não tiver o mínimo (temperatura atual).
 * `fetchedAt` é só carimbo de quem buscou (cache/idade).
 */
export function parseOpenMeteoWeather(payload, fetchedAt = Date.now()) {
  const current = payload && typeof payload === "object" ? payload.current : null;
  if (!current || numOrNull(current.temperature_2m) === null) return null;
  const isDay = Number(current.is_day) !== 0;
  const info = weatherCodeInfo(current.weather_code, isDay);
  const hourly = payload.hourly && typeof payload.hourly === "object" ? payload.hourly : {};
  const times = Array.isArray(hourly.time) ? hourly.time : [];
  const temps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
  const codes = Array.isArray(hourly.weather_code) ? hourly.weather_code : [];
  const currentTime = String(current.time || "");
  let start = times.findIndex((t) => String(t) >= currentTime.slice(0, 13) + ":00");
  if (start < 0) start = Math.max(0, times.length - 6);
  const horas = [];
  for (let i = start; i < times.length && horas.length < 6; i++) {
    const temp = numOrNull(temps[i]);
    const hora = Number(String(times[i]).slice(11, 13));
    if (temp === null || !Number.isFinite(hora)) continue;
    horas.push({ hora, temp: Math.round(temp), icone: weatherCodeInfo(codes[i], hora >= 6 && hora < 18).icone });
  }
  const daily = payload.daily && typeof payload.daily === "object" ? payload.daily : {};
  const max = numOrNull(Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max[0] : null);
  const min = numOrNull(Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min[0] : null);
  const data = sanitizeWeatherData({
    temp: current.temperature_2m,
    feels: current.apparent_temperature,
    humidity: current.relative_humidity_2m,
    wind: current.wind_speed_10m,
    min: min ?? current.temperature_2m,
    max: max ?? current.temperature_2m,
    condicao: info.condicao,
    icone: info.icone,
    observedAt: currentTime,
    horas,
  });
  return data ? { ...data, fetchedAt } : null;
}

// ---------------------------------------------------------------------------
// Relógio — cronômetro de sessão
// ---------------------------------------------------------------------------

/**
 * Cronômetro puro com relógio injetável (no celular, o
 * `hooks.now` do app — monotônico no navegador). Pausar
 * congela o acumulado; retomar continua de onde parou.
 */
export function createStopwatch(nowFn = () => Date.now()) {
  let acumulado = 0;
  let inicio = null; // null = pausado
  const elapsed = () => acumulado + (inicio === null ? 0 : Math.max(0, nowFn() - inicio));
  const start = () => {
    if (inicio === null) inicio = nowFn();
  };
  const pause = () => {
    acumulado = elapsed();
    inicio = null;
  };
  return {
    start,
    pause,
    toggle() {
      if (inicio === null) start();
      else pause();
    },
    reset() {
      acumulado = 0;
      inicio = null;
    },
    elapsed,
    running: () => inicio !== null,
  };
}

/** `mm:ss.d` até 1h; depois, `h:mm:ss`. */
export function formatStopwatch(ms) {
  const total = Math.max(0, Math.floor(ms));
  const decimos = Math.floor((total % 1000) / 100);
  const segundos = Math.floor(total / 1000) % 60;
  const minutos = Math.floor(total / 60000) % 60;
  const horas = Math.floor(total / 3600000);
  const mm = String(minutos).padStart(2, "0");
  const ss = String(segundos).padStart(2, "0");
  return horas > 0 ? `${horas}:${mm}:${ss}` : `${mm}:${ss}.${decimos}`;
}

// ---------------------------------------------------------------------------
// Render (HTML em string, padrão do phoneRender)
// ---------------------------------------------------------------------------

const dataLonga = (date) =>
  date.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });

/**
 * Gazeta do celular. Composição (PR 39): a notícia do dia do
 * mestre (quando existe) é a manchete principal, destacada no
 * topo; a edição automática de 1–2 notícias (PR 38) continua
 * abaixo, intacta. Sem notícia do mestre, a tela é exatamente
 * a da PR 38.
 */
export function renderGazeta(date = new Date(), gmNews = null) {
  const { manchetes } = gazetaDoDia(date);
  const noticia = sanitizeGmNews(gmNews);
  const destaque = noticia
    ? `<article class="ph-news ph-news-gm"><span class="ph-news-tag ph-news-tag-gm">⭐ Notícia do dia</span>
      <h5>${escapeHTML(noticia.title)}</h5>${noticia.body
        .split(/\n{2,}/)
        .map((p) => `<p>${escapeHTML(p.replace(/\n/g, " "))}</p>`)
        .join("")}</article>`
    : "";
  return `<div class="ph-page ph-extra"><h4>🗞️ Gazeta Bizarra</h4>
    <p class="ph-extra-sub">Diadema · ${escapeHTML(dataLonga(date))}</p>
    ${destaque}${manchetes
      .map(
        (m) => `<article class="ph-news"><span class="ph-news-tag">${escapeHTML(m.editoria)}</span>
      <h5>${escapeHTML(m.titulo)}</h5><p>${escapeHTML(m.resumo)}</p></article>`,
      )
      .join("")}
    <p class="ph-empty">A Gazeta Bizarra não se responsabiliza por fenômenos inexplicáveis ocorridos durante a leitura.</p></div>`;
}

export function renderHoroscopo(signoId, date = new Date()) {
  const h = horoscopoDoDia(signoId, date) || horoscopoDoDia("aries", date);
  return `<div class="ph-page ph-extra"><h4>🔮 Horóscopo Bizarro</h4>
    <div class="ph-signos">${SIGNOS.map(
      (s) =>
        `<button type="button" class="ph-signo${s.id === h.signo.id ? " is-on" : ""}" data-signo="${s.id}" aria-pressed="${s.id === h.signo.id}"><span>${s.ico}</span><small>${escapeHTML(s.nome)}</small></button>`,
    ).join("")}</div>
    <div class="ph-extra-card">
      <h5>${h.signo.ico} ${escapeHTML(h.signo.nome)} <small>${escapeHTML(h.signo.datas)}</small></h5>
      <p>${escapeHTML(h.previsao)}</p>
      <p><b>Presságio do dia:</b> ${escapeHTML(h.pressagio)}.</p>
      <p><b>Conselho:</b> ${escapeHTML(h.conselho)}</p>
      <div class="ph-extra-nums"><span>Número <b>${h.numero}</b></span><span>Energia <b>${"★".repeat(h.energia)}${"☆".repeat(5 - h.energia)}</b></span></div>
    </div></div>`;
}

/**
 * Tela do clima. Com dado real (`live.data`), mostra a
 * temperatura/condição de Diadema da Open-Meteo, a fonte e o
 * horário da observação, mantendo a "reviravolta do dia"
 * fictícia como tempero do RPG. Sem dado (carregando ou sem
 * conexão), mostra a previsão fictícia como RESERVA,
 * rotulada como tal — nunca fingindo ser o clima de verdade.
 * `live`: { status: "loading"|"ready"|"stale"|"offline",
 * data, fetchedAt } (quem busca é o `phone.js`).
 */
export function renderClima(date = new Date(), live = null) {
  const ficcao = climaDoDia(date);
  const data = live ? sanitizeWeatherData(live.data) : null;
  const observed = data && data.observedAt ? data.observedAt.slice(11, 16) : "";
  const statusLine = !live
    ? "Previsão fictícia da redação bizarra. Para o clima de verdade, olhe pela janela."
    : live.status === "ready"
      ? `Clima real de Diadema · Open-Meteo${observed ? ` · observação das ${observed}` : ""} · atualiza sozinho a cada 15 min.`
      : live.status === "stale"
        ? `Sem conexão agora — mostrando a última atualização real${observed ? ` (${observed})` : ""}. Tentando de novo automaticamente.`
        : live.status === "loading"
          ? "Atualizando o clima real de Diadema… abaixo, a reserva fictícia da redação bizarra."
          : "Sem conexão — não consegui atualizar o clima real. Abaixo, a reserva fictícia da redação bizarra.";
  if (data) {
    return `<div class="ph-page ph-extra"><h4>🌦️ Clima Bizarro</h4>
    <p class="ph-extra-sub">Diadema · ${escapeHTML(dataLonga(date))}</p>
    <div class="ph-clima-top"><span class="ph-clima-ico">${data.icone}</span>
      <span class="ph-clima-temp">${data.temp}°</span>
      <span class="ph-clima-cond">${escapeHTML(data.condicao)}<br /><small>mín. ${data.min}° · máx. ${data.max}° · sensação ${data.feels}°</small></span></div>
    ${data.horas.length ? `<div class="ph-clima-horas">${data.horas
      .map((h) => `<span><small>${h.hora}h</small>${h.icone}<b>${h.temp}°</b></span>`)
      .join("")}</div>` : ""}
    <div class="ph-extra-nums"><span>Vento <b>${data.wind} km/h</b></span><span>Umidade <b>${data.humidity}%</b></span></div>
    <div class="ph-extra-card"><h5>Reviravolta do dia</h5><p>${escapeHTML(ficcao.reviravolta)}</p></div>
    <p class="ph-empty">${escapeHTML(statusLine)}</p></div>`;
  }
  const c = ficcao;
  return `<div class="ph-page ph-extra"><h4>🌦️ Clima Bizarro</h4>
    <p class="ph-extra-sub">Diadema · ${escapeHTML(dataLonga(date))}</p>
    <div class="ph-clima-top"><span class="ph-clima-ico">${c.icone}</span>
      <span class="ph-clima-temp">${c.max}°</span>
      <span class="ph-clima-cond">${escapeHTML(c.condicao)}<br /><small>mín. ${c.min}° · sensação ${c.sensacao}°</small></span></div>
    <div class="ph-clima-horas">${c.horas
      .map((h) => `<span><small>${h.hora}h</small>${h.icone}<b>${h.temp}°</b></span>`)
      .join("")}</div>
    <div class="ph-extra-nums"><span>Vento <b>${c.vento} km/h</b></span><span>Umidade <b>${c.umidade}%</b></span></div>
    <div class="ph-extra-card"><h5>Reviravolta do dia</h5><p>${escapeHTML(c.reviravolta)}</p></div>
    <p class="ph-empty">${escapeHTML(statusLine)}</p></div>`;
}

export function renderRelogio({ elapsed = 0, running = false } = {}) {
  return `<div class="ph-page ph-extra"><h4>⏱️ Relógio</h4>
    <p class="ph-extra-sub">Cronômetro da sessão</p>
    <div class="ph-sw-time" id="ph-sw-time">${formatStopwatch(elapsed)}</div>
    <div class="ph-row">
      <button type="button" class="ph-btn" data-act="sw-toggle">${running ? "Pausar" : elapsed > 0 ? "Retomar" : "Iniciar"}</button>
      <button type="button" class="ph-btn" data-act="sw-reset">Zerar</button>
    </div>
    <p class="ph-empty">Ele continua contando enquanto você usa outros aplicativos do celular.</p></div>`;
}
