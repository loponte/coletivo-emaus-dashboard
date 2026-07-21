// Limites de uso (Step 9c) — o CLI consome a MESMA cota do plano Max que o operador usa pra
// trabalhar. Módulo separado do index.js (125) porque importar o index EXECUTA start() e
// conectaria no WhatsApp — assim estes limites ficam testáveis sem efeito colateral.
const MAX_MSG_HORA = 30;
const MAX_CLI_DIA = 200;
const msgsPorTelefone = new Map();   // ponytail: em memória, reseta no restart — ok pro protótipo
const chamadasCliDia = { dia: null, contagem: 0 };

export function excedeuLimiteTelefone(tel, agora = Date.now()) {
  const lista = (msgsPorTelefone.get(tel) ?? []).filter(t => agora - t < 60 * 60_000);
  // decide ANTES de gravar: a tentativa REJEITADA não pode ocupar vaga na janela. Antes o push
  // vinha primeiro, então quem insistia renovava a janela a cada tentativa e nunca mais era
  // atendido — medido: 0 aceitas em 4h insistindo 1×/min. Vira "30 por hora" de verdade, em
  // vez de "30 enquanto insistir". (125)
  if (lista.length >= MAX_MSG_HORA) { msgsPorTelefone.set(tel, lista); return true; }
  lista.push(agora);
  msgsPorTelefone.set(tel, lista);
  return false;
}

export function excedeuLimiteCliDia(agora = new Date()) {
  // dia no fuso de SÃO PAULO, não UTC. Com toISOString() o "dia" virava às 21h de Brasília: as
  // horas quentes (21h-00h) já contavam como o dia seguinte e um estouro às 10h calava o bot por
  // 11h. en-CA já devolve YYYY-MM-DD. (125)
  const hoje = agora.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  if (chamadasCliDia.dia !== hoje) { chamadasCliDia.dia = hoje; chamadasCliDia.contagem = 0; }
  // não incrementa depois de estourar — senão o contador vira lixo crescente enquanto o bot está mudo
  if (chamadasCliDia.contagem >= MAX_CLI_DIA) return true;
  chamadasCliDia.contagem += 1;
  return false;
}

/** Só para os testes: zera o estado entre casos (o módulo guarda estado global). */
export function _resetLimites() {
  msgsPorTelefone.clear();
  chamadasCliDia.dia = null;
  chamadasCliDia.contagem = 0;
}
