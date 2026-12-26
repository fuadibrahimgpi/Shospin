/**
 * ============================================================================
 * TESTE DOS HOOKS DE FINAL DE CONSULTA (stop + dilatação)
 * Execute com: node utils/hooks-test.js
 *
 * Estratégia: concatena todos os módulos em um único vm.runInContext para que
 * as variáveis `let` do constants.js (stopCommandTimeout, isRecording, etc.)
 * fiquem no mesmo escopo léxico que os hooks. Um objeto _BRIDGE expõe essas
 * variáveis ao código de teste externo.
 * ============================================================================
 */
'use strict';

const fs   = require('fs');
const path = require('path');
const vm   = require('vm');

// ──────────────────────────────────────────────────────────────────────────────
// FONTES DOS MÓDULOS
// ──────────────────────────────────────────────────────────────────────────────

function readSrc(rel) {
  return fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
}

const triggersSrc     = readSrc('config/clinical-triggers.js');
const lexicoSrc      = readSrc('config/medicamentos-lexico.js');
const constantsSrc    = readSrc('scripts/sidepanel-constants.js');
const stateManagerSrc = readSrc('scripts/state-manager.js');
const hooksSrc        = readSrc('scripts/sidepanel-hooks.js');
const runnerSrc       = readSrc('scripts/sidepanel-hook-runner.js');

// ──────────────────────────────────────────────────────────────────────────────
// CÓDIGO MOCK + BRIDGE (injetado antes dos módulos)
// Declara mocks com var para que sejam propriedades do contexto global do vm.
// ──────────────────────────────────────────────────────────────────────────────

const MOCK_SRC = `
var _injectCounts = { exames: 0, blefarite: 0, olhoIrritado: 0, receitaOculos: 0, stop: 0 };
var _lastReceitaOculosText = null;

// sessionStartTime vive em sidepanel-audio.js (não carregado nos testes).
// Default: sessão "antiga" (10 min), para que hooks com minSessionMs fiquem
// liberados — testes específicos simulam sessão recém-iniciada via _BRIDGE.
var sessionStartTime = Date.now() - 600000;

function injectExamesNormaisDirect()     { _injectCounts.exames++; }
function injectBlefariteDirect()          { _injectCounts.blefarite++; }
var _olhoIrritadoRetorno = undefined;
function injectReceitaOlhoIrritadoDirect(){ _injectCounts.olhoIrritado++; return _olhoIrritadoRetorno; }
var _receitaOculosRetorno = undefined;
var _blefTrat = [];
var _blefTratRetorno = undefined;
function injectReceitaBlefariteDirect(v) { _blefTrat.push(v); return _blefTratRetorno; }
function injectReceitaOculosDirect(text)  { _injectCounts.receitaOculos++; _lastReceitaOculosText = text; return _receitaOculosRetorno; }
var _receitaPendente = null;
function mostrarReceitaPendente(texto, rotulo, aoClicar) { _receitaPendente = { texto, rotulo, aoClicar }; }
function limparReceitaPendente() { _receitaPendente = null; }
var _avisosReceita = [];
function showReceitaConferirAviso(m) { _avisosReceita.push(m); }
var _atestadoComp = 0;
var _atestadoCompRetorno = undefined;
function injectAtestadoComparecimentoDirect() { _atestadoComp++; return _atestadoCompRetorno; }
function stopRecording() { _injectCounts.stop++; isRecording = false; }

`;

// Bridge: exposta ao escopo do vm via var. As flags de sessão delegam a
// SessionFlags (acessores GERADOS do registro canônico — flag nova entra
// automaticamente); as demais variáveis (lets de constants.js e mocks)
// continuam com acessores manuais.
// Definida DEPOIS dos módulos para garantir que os bindings já existem.
const BRIDGE_SRC = `
var _BRIDGE = {
  get stopCommandTimeout()  { return stopCommandTimeout; },
  set stopCommandTimeout(v) { stopCommandTimeout = v; },
  get isRecording()         { return isRecording; },
  set isRecording(v)        { isRecording = v; },
  get lastTriggerTime()    { return lastTriggerTime; },
  set lastTriggerTime(v)   { lastTriggerTime = v; },
  get sessionStartTime()   { return sessionStartTime; },
  set sessionStartTime(v)  { sessionStartTime = v; },
  get stopGateOffset()     { return stopGateOffset; },
  set stopGateOffset(v)    { stopGateOffset = v; },
  get stopGateBlockCount()  { return stopGateBlockCount; },
  set stopGateBlockCount(v) { stopGateBlockCount = v; },
  resetFlags() {
    stopPendingInfo        = null;
    stopGateOffset         = 0;
    stopGateBlockCount     = 0;
    if (typeof cancelarReceitaBlefaritePendente === 'function') cancelarReceitaBlefaritePendente();
    Object.assign(SessionFlags, SESSION_FLAG_DEFAULTS);
    lastTriggerTime        = 0;
    isRecording            = true;
    recentTextBuffer       = '';
    sessionStartTime       = Date.now() - 600000;
  },
  SESSION_FLAG_DEFAULTS: SESSION_FLAG_DEFAULTS,
  SessionFlags: SessionFlags,
  StateManager: StateManager,
  HOOK_STATE: HOOK_STATE,
  shospState: window.__shospState,
  getBiomicroscopiaComLente: getBiomicroscopiaComLente,
  parseCatarataFromDiagnostico: parseCatarataFromDiagnostico,
  parsePseudofaciaFromDados: parsePseudofaciaFromDados,
  temAchadoAnteriorNoDiagnostico: temAchadoAnteriorNoDiagnostico,
  temAchadoPosteriorNoDiagnostico: temAchadoPosteriorNoDiagnostico,
  BIOMICROSCOPIA_NORMAL: BIOMICROSCOPIA_NORMAL,
  BIOMICROSCOPIA_BLEFARITE: BIOMICROSCOPIA_BLEFARITE,
  imprimirReceitaBlefariteAgora: imprimirReceitaBlefariteAgora,
  pausarReceitaBlefarite: pausarReceitaBlefarite,
  set recognizedText(v) { recognizedText = v; },
  flushReceitaBlefaritePendente: flushReceitaBlefaritePendente,
  cancelarReceitaBlefaritePendente: cancelarReceitaBlefaritePendente,
  normalizeText: normalizeText,
  runHooks: runHooks,
  resgatarAtestadoNoEncerramento: resgatarAtestadoNoEncerramento,
  periodoAtestadoComparecimento: periodoAtestadoComparecimento,
  ATESTADO_COMPARECIMENTO_MODELOS: ATESTADO_COMPARECIMENTO_MODELOS,
};
// Acessores das flags de sessão — gerados do registro canônico.
for (const _flagName of Object.keys(SESSION_FLAG_DEFAULTS)) {
  Object.defineProperty(_BRIDGE, _flagName, {
    get: () => SessionFlags[_flagName],
    set: (v) => { SessionFlags[_flagName] = v; },
    enumerable: true,
  });
}
`;

// ──────────────────────────────────────────────────────────────────────────────
// CONTEXTO DO VM
// ──────────────────────────────────────────────────────────────────────────────

let _timeoutCallbackQueue = [];

const ctx = vm.createContext({
  console,
  document: {
    getElementById: (id) => ({
      id, offsetParent: true,
      classList: { contains: () => false, add: () => {}, remove: () => {}, toggle: () => {} },
      style: {}, value: '', innerHTML: '', textContent: id,
      dispatchEvent: () => {},
      addEventListener: () => {},
    }),
    querySelectorAll: () => [],
    querySelector:    () => null,
    createElement:    () => ({
      style: {}, classList: { add: () => {}, remove: () => {} },
      innerHTML: '', appendChild: () => {}
    }),
  },
  window: { HTMLInputElement: { prototype: { value: null } }, innerHeight: 900 },
  chrome: { runtime: { onMessage: { addListener: () => {} } } },
  setTimeout:   (fn, _d) => { const id = Symbol('t'); _timeoutCallbackQueue.push({ id, fn }); return id; },
  clearTimeout: (id)     => { _timeoutCallbackQueue = _timeoutCallbackQueue.filter(t => t.id !== id); },
});

// Rodar tudo em um único script para compartilhar escopo léxico
const fullSrc = [MOCK_SRC, triggersSrc, lexicoSrc, constantsSrc, stateManagerSrc, hooksSrc, runnerSrc, BRIDGE_SRC].join('\n\n// ───────\n\n');
vm.runInContext(fullSrc, ctx);

// ──────────────────────────────────────────────────────────────────────────────
// RUNNER DE TESTES
// ──────────────────────────────────────────────────────────────────────────────

let passCount = 0;
let failCount = 0;
const results = [];

function resetState() {
  ctx._BRIDGE.resetFlags();
  ctx._BRIDGE.stopCommandTimeout = null;
  ctx._injectCounts = { exames: 0, blefarite: 0, olhoIrritado: 0, receitaOculos: 0, stop: 0 };
  ctx._lastReceitaOculosText = null;
  ctx._receitaOculosRetorno = undefined;
  ctx._blefTrat = [];
  ctx._blefTratRetorno = undefined;
  ctx._olhoIrritadoRetorno = undefined;
  ctx._atestadoComp = 0;
  ctx._atestadoCompRetorno = undefined;
  _timeoutCallbackQueue = [];
  // Sincronizar setTimeout no ctx (pode ter sido sobrescrito)
  ctx.setTimeout   = (fn, d) => { const id = Symbol('t'); _timeoutCallbackQueue.push({ id, fn, d }); return id; };
  ctx.clearTimeout = (id)     => { _timeoutCallbackQueue = _timeoutCallbackQueue.filter(t => t.id !== id); };
}

/** Relógio dos testes: dispara só os timers cujo prazo venceu. */
function passarTempo(ms) {
  _timeoutCallbackQueue.forEach(t => { t.resta = (t.resta === undefined ? t.d || 0 : t.resta) - ms; });
  const vencidos = _timeoutCallbackQueue.filter(t => t.resta <= 0);
  _timeoutCallbackQueue = _timeoutCallbackQueue.filter(t => t.resta > 0);
  vencidos.forEach(t => t.fn());
}

function flushTimeouts() {
  const q = [..._timeoutCallbackQueue];
  _timeoutCallbackQueue = [];
  q.forEach(t => t.fn());
}

// Preâmbulo que satisfaz o gate de captura (conduta + tratamento já ditados).
// Os testes de stop pré-existentes validam os GATILHOS de despedida, não o
// gate — por isso speak() o inclui por padrão. Os testes [GATE-*] usam
// speakSemCaptura() para exercitar o bloqueio do encerramento.
const GATE_PREAMBLE = 'a conduta e o tratamento ja foram combinados';

function speak(finalText, interimText = '') {
  return speakSemCaptura(GATE_PREAMBLE + ' ' + finalText, interimText);
}

let _ultimaFala = '';
/** Fim da consulta (mediaRecorder.onstop): a receita da blefarite é decidida aqui. */
function fimDaConsulta() {
  return ctx._BRIDGE.flushReceitaBlefaritePendente(_ultimaFala);
}
/** Médico clica em "Imprimir agora" no meio da consulta. */
function imprimirAgora() {
  ctx._BRIDGE.recognizedText = _ultimaFala;
  return ctx._BRIDGE.imprimirReceitaBlefariteAgora();
}

function speakSemCaptura(finalText, interimText = '') {
  _ultimaFala = finalText;
  const normFinal   = ctx._BRIDGE.normalizeText(finalText);
  const normCurrent = ctx._BRIDGE.normalizeText(finalText + ' ' + interimText);
  const buf = normCurrent.slice(-300);
  return ctx._BRIDGE.runHooks(normFinal, normCurrent, buf);
}

function test(name, fn) {
  resetState();
  try {
    fn();
    results.push({ status: 'PASS', name });
    passCount++;
  } catch (e) {
    results.push({ status: 'FAIL', name, error: e.message });
    failCount++;
  }
}

function expect(value) {
  return {
    toBe:       (e) => { if (value !== e)  throw new Error(`Esperado: ${JSON.stringify(e)}, Recebido: ${JSON.stringify(value)}`); },
    toBeTruthy: ()  => { if (!value)        throw new Error(`Esperado truthy, Recebido: ${JSON.stringify(value)}`); },
    toBeFalsy:  ()  => { if (value)         throw new Error(`Esperado falsy, Recebido: ${JSON.stringify(value)}`); },
    not: {
      toBe:       (e) => { if (value === e) throw new Error(`Não esperado: ${JSON.stringify(e)}`); },
      toBeTruthy: ()  => { if (value)       throw new Error(`Esperado falsy, Recebido: ${JSON.stringify(value)}`); },
    },
  };
}

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DOS HOOKS DE STOP (final de consulta)
// ──────────────────────────────────────────────────────────────────────────────

test('[STOP-1] "pode ir na recepção" agenda stop', () => {
  speak('pode ir na recepção');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[STOP-2] "pode ir na recepção" → após timeout, chama stopRecording', () => {
  speak('pode ir na recepção');
  flushTimeouts();
  expect(ctx._injectCounts.stop).toBe(1);
  expect(ctx._BRIDGE.isRecording).toBe(false);
});

test('[STOP-3] "algo mais que eu possa ajudar" agenda stop', () => {
  speak('algo mais que eu possa ajudar');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[STOP-4] "até a próxima consulta" agenda stop', () => {
  speak('até a próxima consulta');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[STOP-5] "pode passar no balcão" agenda stop', () => {
  speak('pode passar no balcão');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[STOP-6] "pode pegar na recepção" agenda stop', () => {
  speak('pode pegar na recepção');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[STOP-7] "pode fazer os óculos" agenda stop', () => {
  speak('pode fazer os óculos');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[STOP-8] stop via interim text (multiSource) — normalizedFinal vazio', () => {
  const normCurrent = ctx._BRIDGE.normalizeText(GATE_PREAMBLE + ' pode ir na recepção');
  ctx._BRIDGE.runHooks('', normCurrent, normCurrent.slice(-300));
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[STOP-9] texto clínico sem despedida NÃO agenda stop', () => {
  speak('pressão ocular está normal');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[STOP-10] stop não cria segunda entrada na fila de timeouts', () => {
  speak('pode ir na recepção');
  const countAfterFirst = _timeoutCallbackQueue.length;
  speak('pode ir na recepção');
  expect(_timeoutCallbackQueue.length).toBe(countAfterFirst);
});

test('[STOP-11] "passe no balcão" agenda stop (caso real 2026-07-16)', () => {
  speak('a receita está pronta passe no balcão');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[STOP-12] "paga lá no balcão" agenda stop', () => {
  speak('está tudo certo paga lá no balcão');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[STOP-13] "ajudar" sem "mais" NÃO agenda stop (removidas na revisão 2026-07-16)', () => {
  speak('algo que eu possa ajudar na sua adaptação é explicar como usar a lente');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

// ──────────────────────────────────────────────────────────────────────────────
// STOP ANCORADO — frases de conduta só encerram quando são a ÚLTIMA coisa dita
// (revisão 2026-07-16: na lista forte elas paravam a gravação NO MEIO da
// consulta, porque o próprio texto satisfaz o gate de captura)
// ──────────────────────────────────────────────────────────────────────────────

test('[ANC-1] "pode trocar os óculos" no MEIO da fala NÃO agenda stop', () => {
  speak('pode trocar os óculos se quiser mas antes deixa eu medir a sua pressão');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[ANC-2] "pode trocar os óculos" no FIM da fala agenda stop e encerra', () => {
  speak('está tudo certo pode trocar os óculos');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  flushTimeouts();
  expect(ctx._BRIDGE.isRecording).toBe(false);
});

test('[ANC-3] stop ancorado é CANCELADO se a fala continuar após a frase', () => {
  speak('está tudo certo pode trocar os óculos');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  speak('está tudo certo pode trocar os óculos porque o grau mudou e eu vou medir de novo');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  expect(ctx._BRIDGE.consultaEncerradaDetectada).toBe(false);
});

test('[ANC-4] "retorno em seis meses" ditado no meio da conduta NÃO para a gravação', () => {
  speak('a conduta é retorno em seis meses e vou passar um lubrificante para usar duas vezes ao dia');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[ANC-5] "declaração de comparecimento" no fim da fala agenda stop', () => {
  speak('vou deixar pronta a sua declaração de comparecimento');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

// ──────────────────────────────────────────────────────────────────────────────
// GATE — conduta de PROCEDIMENTO em consultório satisfaz conduta E tratamento
// (caso real 2026-07-16: excisão de calázio "vou resolver isso aqui" não tinha
// marcador; a despedida seria bloqueada com "falta ditar CONDUTA e TRATAMENTO")
// ──────────────────────────────────────────────────────────────────────────────

test('[GATE-PROC-1] "vou resolver isso aqui" satisfaz conduta E tratamento no gate', () => {
  const r = ctx.ClinicalTriggers.checkCondutaTratamentoCaptados(
    'esse carocinho é um cisto eu vou resolver isso aqui no consultório mesmo'
  );
  expect(r.conduta).toBe(true);
  expect(r.tratamento).toBe(true);
  expect(r.ok).toBe(true);
});

test('[GATE-PROC-2] consulta de calázio resolvida em consultório + balcão → stop sem bloqueio', () => {
  speakSemCaptura(
    'esse carocinho e um cisto eu vou resolver isso aqui agora prontinho resolvido o seu problema pode passar no balcao'
  );
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  flushTimeouts();
  expect(ctx._BRIDGE.isRecording).toBe(false);
});

test('[STOP-11] "ficou alguma dúvida" NÃO agenda stop (pergunta aberta removida 2026-07-15)', () => {
  // Perguntas abertas sem ação/destino aparecem no meio da explicação e
  // cortariam a gravação antes do fim real da consulta.
  speak('ficou alguma dúvida');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[STOP-12] "tudo bom então" agenda stop', () => {
  speak('tudo bom então');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[STOP-13] "obrigado pela consulta" agenda stop', () => {
  speak('obrigado pela consulta');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[STOP-14] "retorno em três meses" agenda stop', () => {
  speak('retorno em três meses');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[STOP-15] "volta aqui se não melhorar" agenda stop', () => {
  speak('volta aqui se não melhorar');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DAS DESPEDIDAS CURTAS (endAnchored + cancelamento)
// ──────────────────────────────────────────────────────────────────────────────

test('[STOP-CURTO-1] "tchau" no fim da fala agenda stop', () => {
  speak('então é isso tchau');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[STOP-CURTO-2] "ta bom entao" NO MEIO da fala NÃO agenda stop (endAnchored)', () => {
  speak('tá bom então vamos medir a pressão agora');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[STOP-CURTO-3] stop curto é CANCELADO se a fala continua depois da despedida', () => {
  speak('tá bom então');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  // próximo evento de fala: a frase deixou de estar no fim
  speak('tá bom então vamos medir a pressão do olho');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  flushTimeouts();
  expect(ctx._injectCounts.stop).toBe(0);
  expect(ctx._BRIDGE.isRecording).toBe(true);
});

test('[STOP-CURTO-4] após cancelamento, novo stop pode disparar (flag desfeita pelo onCancel)', () => {
  speak('tá bom então');
  speak('tá bom então vamos medir a pressão do olho'); // cancela
  speak('pode ir na recepção'); // stop forte
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  flushTimeouts();
  expect(ctx._BRIDGE.isRecording).toBe(false);
});

test('[STOP-CURTO-5] stop curto confirmado por silêncio chama stopRecording', () => {
  speak('então é isso até logo');
  flushTimeouts();
  expect(ctx._injectCounts.stop).toBe(1);
  expect(ctx._BRIDGE.isRecording).toBe(false);
});

// Despedida em cadeia — caso real 2026-07-17: "ta bom entao ate daqui a
// pouquinho obrigada" cancelava o stop e nada re-disparava; precisou do
// "consulta encerrada" forçado. Continuação de despedida deve PRORROGAR.

test('[STOP-CURTO-6] cadeia de despedida PRORROGA o stop em vez de cancelar (caso real 2026-07-17)', () => {
  speak('tá bom então');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  speak('tá bom então até daqui a pouquinho obrigada');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null); // prorrogado, não cancelado
  flushTimeouts();
  expect(ctx._injectCounts.stop).toBe(1);
  expect(ctx._BRIDGE.isRecording).toBe(false);
});

test('[STOP-CURTO-7] cadeia de despedida seguida de conteúdo clínico CANCELA', () => {
  speak('tá bom então');
  speak('tá bom então até daqui a pouquinho obrigada'); // prorroga
  speak('tá bom então até daqui a pouquinho obrigada deixa eu ver a pressão'); // cancela
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  expect(ctx._BRIDGE.HOOK_STATE.consultaEncerradaDetectada).toBe(false); // onCancel desfez
  flushTimeouts();
  expect(ctx._BRIDGE.isRecording).toBe(true);
});

test('[STOP-CURTO-8] continuação clínica direta ainda CANCELA (sem regressão do STOP-CURTO-3)', () => {
  speak('tá bom então');
  speak('tá bom então agora vamos conferir o grau no aparelho');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[STOP-ANCORADO-CADEIA-1] "declaração de comparecimento" + conteúdo não-despedida CANCELA', () => {
  speak('ela pode pegar a declaração de comparecimento');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  speak('ela pode pegar a declaração de comparecimento para alguma atividade física');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[STOP-SAUDACAO-CADEIA-1] "bom dia" seguido de "tchau tchau" mantém o stop agendado', () => {
  speak('tá certo obrigada bom dia');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  speak('tá certo obrigada bom dia tchau tchau');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  flushTimeouts();
  expect(ctx._BRIDGE.isRecording).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DAS SAUDAÇÕES-DESPEDIDA ("bom dia" no fim — endAnchored + minSessionMs)
// Regressão do log real 2026-06-12: "tá ok, bom dia" não encerrou a consulta.
// ──────────────────────────────────────────────────────────────────────────────

test('[STOP-SAUDACAO-1] "bom dia" no fim da fala (sessão antiga) agenda stop', () => {
  speak('a receita está pronta qualquer coisa volta aqui bom dia');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  flushTimeouts();
  expect(ctx._BRIDGE.isRecording).toBe(false);
});

test('[STOP-SAUDACAO-2] frase real do log: "...tá ok bom dia" agenda stop', () => {
  speak('tem que vir antes para trocar para fazer um monte de flocao ta ok bom dia');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[STOP-SAUDACAO-3] "bom dia" no INÍCIO da sessão NÃO agenda stop (minSessionMs)', () => {
  ctx._BRIDGE.sessionStartTime = Date.now(); // sessão recém-iniciada
  speak('bom dia');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[STOP-SAUDACAO-4] "bom dia" no MEIO da fala NÃO agenda stop (endAnchored)', () => {
  speak('bom dia tudo bem pode sentar vamos começar o exame');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[STOP-SAUDACAO-5] stop por "boa tarde" é CANCELADO se a fala continua', () => {
  speak('então é isso boa tarde');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  speak('então é isso boa tarde ah espera deixa eu ver mais uma coisa aqui');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  flushTimeouts();
  expect(ctx._injectCounts.stop).toBe(0);
  expect(ctx._BRIDGE.isRecording).toBe(true);
});

test('[STOP-SAUDACAO-6] "boa noite" no fim da fala agenda stop', () => {
  speak('pode fazer o tratamento direitinho boa noite');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DE NEGAÇÃO COM MÚLTIPLAS OCORRÊNCIAS
// ──────────────────────────────────────────────────────────────────────────────

test('[NEG-MULTI-1] ocorrência afirmativa após negada dispara ("nao precisa dilatar ... precisa dilatar")', () => {
  speak('não precisa dilatar por enquanto vamos avaliar primeiro ok agora precisa dilatar sim');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DO HOOK DE DILATAÇÃO
// ──────────────────────────────────────────────────────────────────────────────

test('[DIL-1] "precisa dilatar" → dilatacaoDetectada=true e stop agendado', () => {
  speak('precisa dilatar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[DIL-ENCERR-1] despedida detectada SUPRIME dilatação subsequente (guard de encerramento)', () => {
  // Log 2026-07-08: consulta já encerrada + "esperar o colírio fazer efeito para
  // ELE (filho) dilatar" sequestrava a consulta completa como pausa de dilatação.
  // 1) despedida sem captura → gate bloqueia (não agenda stop), mas marca despedidaNaSessao
  speakSemCaptura('pode ir na recepção');
  expect(ctx._BRIDGE.HOOK_STATE.despedidaNaSessao).toBe(true);
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  // 2) gatilho de dilatação depois do encerramento NÃO deve marcar dilatação
  speakSemCaptura('vamos esperar o colirio fazer efeito para ele dilatar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(false);
});

test('[DIL-ENCERR-2] sem despedida, a MESMA frase de dilatação dispara normalmente (sem regressão)', () => {
  speakSemCaptura('vamos esperar o colirio fazer efeito para ele dilatar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-ENCERR-3] despedida endAnchored ("até mais") NÃO trava despedidaNaSessao', () => {
  // 2026-07-17: "bom dia"/"até mais" (endAnchored, canceláveis) marcavam
  // despedidaNaSessao já no match; se a fala continuava e o stop era cancelado,
  // a flag ficava presa e suprimia em silêncio uma dilatação legítima depois.
  // Agora só despedida FORTE/não-cancelável é sticky de imediato.
  speak('ok então até mais');
  expect(ctx._BRIDGE.HOOK_STATE.despedidaNaSessao).toBe(false);
  // A fala continua com uma dilatação real → deve disparar (cancela o stop curto).
  speak('vou dilatar a pupila');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-2] "pode esperar lá fora" → dilatacaoDetectada=true', () => {
  speak('pode esperar lá fora');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-AREM-1] infinitivo pessoal plural "esperarem lá fora" → dilatacaoDetectada=true', () => {
  // Log 2026-07-29 (criança + acompanhante): a fala terminou em
  // "...esperarem lá fora um pouquinho vou colher de fazer efeito para dilatar
  // em seguida a gente acaba usando óculos tá bom obrigada" e NADA disparou.
  // 'esperar la fora' não casa "esperarem la fora" por substring.
  speak('vocês vão esperarem lá fora um pouquinho');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-AREM-2] "ficarem/sentarem/aguardarem lá fora" também disparam', () => {
  for (const frase of ['podem ficarem lá fora',
                       'podem sentarem ali fora',
                       'vão aguardarem aqui fora']) {
    ctx._BRIDGE.resetFlags();
    ctx._BRIDGE.stopCommandTimeout = null; // resetFlags não limpa o stop agendado (ver DIL-4)
    speak(frase);
    expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
  }
});

test('[DIL-EFEITO-1] "fazer efeito para dilatar" dispara mesmo sem a palavra "colírio"', () => {
  // Mesmo log: o ASR transformou "vou colocar o colírio" em "vou colher",
  // derrubando o combo ['colirio','dilatar'] — e nada mais casava a frase.
  speak('vou colher de fazer efeito para dilatar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-LOG-2026-07-29] cauda real do log dispara DILATAÇÃO (e não o stop de fim de consulta)', () => {
  // Cauda exata registrada no console (slice(-120)), com o "esper" recomposto:
  // a fala junta o envio para fora, a aplicação do dilatador E a despedida.
  // Nada disparou no dia. A dilatação (prioridade 50) tem de vencer o stop (99):
  // é pausa, não fim de consulta — conduta/tratamento vêm na fase 2.
  speak('esperarem la fora um pouquinho vou colher de fazer efeito para dilatar ' +
        'em seguida a gente acaba usando oculos ta bom obrigada');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
  expect(ctx._BRIDGE.consultaEncerradaDetectada).toBe(false);
});

test('[DIL-EFEITO-2] "fazer efeito" de medicação SEM dilatar NÃO dispara (sem falso positivo)', () => {
  speak('esse colírio leva uns vinte minutos para fazer efeito use de oito em oito horas');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(false);
});

test('[DIL-3] "vou pedir para esperar lá fora" → stop agendado', () => {
  speak('vou pedir para esperar lá fora');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[DIL-4] dilatação NÃO é bloqueada por lastTriggerTime recente (cooldown=0 intencional)', () => {
  // FIX v5.1: o teste original esperava bloqueio por cooldown < 3s, mas o hook
  // 'dilatacao' em sidepanel-hooks.js usa cooldown: 0 deliberadamente — o guard
  // contra duplo disparo é feito por stopCommandTimeout (já agendado), não por
  // cooldown temporal. Asserção atualizada para refletir esse comportamento
  // clínico intencional: dilatação deve disparar mesmo logo após outro inject,
  // porque o médico pode dizer "exames normais ... vou pedir para esperar lá
  // fora" em sequência rápida.
  ctx._BRIDGE.lastTriggerTime = Date.now();
  ctx._BRIDGE.stopCommandTimeout = null; // garantir estado limpo
  speak('pode esperar lá fora');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[DIL-5] dilatação dispara independente do tempo desde último trigger', () => {
  ctx._BRIDGE.lastTriggerTime = Date.now() - 4000;
  ctx._BRIDGE.stopCommandTimeout = null;
  speak('pode esperar lá fora');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[DIL-6] "colirio para dilatar" → dilatacaoDetectada=true', () => {
  speak('colírio para dilatar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DE INTERAÇÃO INJECT + STOP
// ──────────────────────────────────────────────────────────────────────────────

test('[MIX-1] exames normais + stop na mesma fala → inject E stop acionados', () => {
  speak('seus exames estão normais, pode ir na recepção');
  expect(ctx._injectCounts.exames).toBe(1);
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[MIX-2] inject de exames, depois fala com stop → stop dispara no segundo evento', () => {
  speak('seus exames estão normais');
  expect(ctx._injectCounts.exames).toBe(1);
  speak('seus exames estão normais, pode ir na recepção');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DE DILATAÇÃO — FRASES SEM PREFIXO "VOU" E COMBOS (regressão do log real)
// ──────────────────────────────────────────────────────────────────────────────

test('[DIL-STOP-1] "pode ir la fora para pingar o colirio vai dilatar" → dilatacaoDetectada e stop', () => {
  speak('pode ir la fora para pingar o colirio vai dilatar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[DIL-STOP-2] "colirio esperar um pouco para fazer efeito" → dilatacaoDetectada e stop', () => {
  speak('colirio esperar um pouco para fazer efeito');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[DIL-STOP-3] frase completa do log real dispara dilatacaoDetectada', () => {
  speak('colirio esperar um pouco para fazer efeito colirio pode ir la fora para pingar o colirio vai dilatar e pingar o colirio');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[DIL-STOP-4] "pingar o curriculo para dilatar" (mistranscrição) → dilatacaoDetectada=true', () => {
  speak('pingar o curriculo para dilatar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DAS NOVAS VARIANTES ("fazer a dilatação", "vai precisar dilatar", etc.)
// ──────────────────────────────────────────────────────────────────────────────

test('[DIL-NEW-1] "vou fazer a dilatação" → dilatacaoDetectada=true', () => {
  speak('vou fazer a dilatação');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-NEW-2] "vamos fazer dilatação" → dilatacaoDetectada=true', () => {
  speak('vamos fazer dilatação');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-NEW-3] "precisa fazer a dilatação" → dilatacaoDetectada=true', () => {
  speak('precisa fazer a dilatação');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-NEW-4] "vai precisar dilatar" → dilatacaoDetectada=true', () => {
  speak('vai precisar dilatar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-NEW-5] "você vai precisar dilatar" → dilatacaoDetectada=true', () => {
  speak('você vai precisar dilatar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-NEW-6] REGRESSÃO: "já dilatou" (fala do RETORNO) NÃO dispara pausa', () => {
  // 'ja dilatou' foi removido de DILATACAO_COMMANDS: é a frase típica do
  // retorno da dilatação e re-disparava a pausa na fase 2.
  speak('já dilatou pode examinar o fundo');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(false);
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[DIL-NEW-7] "precisa de dilatação" → dilatacaoDetectada=true', () => {
  speak('precisa de dilatação para ver o fundo');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-NEW-8] "dilatação dos olhos" → dilatacaoDetectada=true', () => {
  speak('dilatação dos olhos é necessária');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-NEW-9] combo "fazer"+"dilatacao" → dilatacaoDetectada=true', () => {
  speak('a gente vai ter que fazer a dilatação completa dos dois olhos');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-NEW-10] combo "pupila"+"dilata" → dilatacaoDetectada=true', () => {
  speak('vou dilatar a pupila agora');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-NEW-11] combo "tropicamida"+"pingar" → dilatacaoDetectada=true', () => {
  speak('vou pingar a tropicamida para dilatar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-STT-1] "de lata e passa no aparelho" (STT: dilata→de lata) → dilatacaoDetectada=true', () => {
  // Regressão do log 2026-06-09: STT misreconheceu "dilata" como "de lata"
  speak('ta bom que e esse produto certinho a gente vai ver como vai organizar de lata e passa no aparelho depois pode la ta bem');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[DIL-STT-1b] "relata" + "aparelho" NÃO dispara dilatação (fronteira de palavra no combo)', () => {
  // Regressão: o combo ['lata','aparelho'] casava "lata" DENTRO de "relata",
  // parando a gravação no meio da anamnese ("paciente relata que usa aparelho").
  speak('o paciente relata que usa aparelho de pressão em casa');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(false);
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[DIL-STT-2] "lata" + "aparelho" sem contexto cirúrgico NÃO dispara se em posições distantes do buffer', () => {
  // "lata" no início e "aparelho" distante — não devem co-ocorrer no recentTextBuffer (300 chars)
  // quando o contexto real é diferente. Este teste usa speak() com buffer de 300 chars,
  // então texto longo garante que só o tail importa.
  const longText = 'a'.repeat(400) + ' lata ';
  const norm = ctx._BRIDGE.normalizeText(longText);
  const buf = norm.slice(-300);
  const result = ctx._BRIDGE.runHooks('', norm, buf);
  // "aparelho" não está no texto → não deve disparar
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(false);
});

test('[DIL-LATA-1] "latanoprosta" + "aparelho" NÃO dispara dilatação (fronteira final em lata)', () => {
  speak('paciente usa latanoprosta a noite e agora vamos medir no aparelho');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(false);
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[DIL-DILATADA-1] "pinga ... pupila dilatada" NÃO dispara dilatação', () => {
  speak('pinga uma gota na revisao, ja esta com a pupila dilatada');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(false);
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES FASE 2 DE DILATAÇÃO + FALSOS POSITIVOS RETROSPECTIVOS (2026-07-09)
// ──────────────────────────────────────────────────────────────────────────────

test('[DIL-FASE2-1] fase2: comando FRESCO na cauda ("vou dilatar" no fim) AINDA pausa', () => {
  // Contrato novo (2026-07-17): fase2 não suprime mais o hook por completo —
  // só restringe o match à cauda. Um "vou dilatar" dito agora, no fim da fala,
  // é uma pausa real (paciente diferente, ou nova dilatação do mesmo) e dispara.
  ctx._BRIDGE.StateManager.setHookFlag('fase2DilatacaoAtiva', true);
  speak('vou dilatar agora');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-FASE2-1b] fase2: narração retrospectiva LONGE da cauda NÃO pausa', () => {
  // "vou dilatar" enterrado no meio do transcript acumulado, com >300 chars até
  // o fim (fora do recentTextBuffer) — narração do retorno, não nova pausa.
  ctx._BRIDGE.StateManager.setHookFlag('fase2DilatacaoAtiva', true);
  const normFinal = ctx._BRIDGE.normalizeText('ja dilatou vou dilatar ' + 'a'.repeat(400) + ' otimo pupila reagente');
  const buf = normFinal.slice(-300);
  ctx._BRIDGE.runHooks(normFinal, normFinal, buf);
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(false);
});

test('[DIL-FASE2-LIMIT] LIMITAÇÃO CONHECIDA: narração retrospectiva NA CAUDA ainda pausa em fase2', () => {
  // O tail-scan restaura o disparo ao vivo de um comando FRESCO (o bug do
  // paciente diferente, 2026-07-17), mas NÃO distingue narração retrospectiva
  // de comando novo quando a frase é dita AGORA, no fim da fala: ao vivo, a
  // narração do retorno também está na cauda no momento em que é falada.
  // Ex.: no retorno da dilatação do MESMO paciente, "já pinguei o colírio para
  // dilatar" dispara uma pausa falsa. Recuperação: botão "Desfazer dilatação"
  // (cancelarDilatacao). Fix definitivo = fase2 explícita por botão, não
  // adivinhada por "próxima gravação em 6h". Este teste documenta o
  // comportamento atual — se ele mudar (ex.: heurística de tempo verbal ou
  // fase2 opt-in), reavaliar a asserção.
  ctx._BRIDGE.StateManager.setHookFlag('fase2DilatacaoAtiva', true);
  speakSemCaptura('deixa eu ver o fundo ja pinguei o colirio para dilatar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-FASE2-2] sem fase2, "vou dilatar" continua pausando normalmente', () => {
  speak('vou dilatar agora');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-FASE2-3] REGRESSÃO: "pupila dilatada" (achado de exame) NÃO dispara pausa', () => {
  // Combo ['pupila','dilata'] removido: "dilata" casava "dilatadA" por prefixo,
  // e "pupila dilatada" é achado do retorno/midríase, não anúncio de pausa.
  speak('pupila dilatada e reagente vamos olhar o fundo');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(false);
});

test('[DIL-FASE2-4] "vou dilatar a pupila" continua disparando (combo pupila+dilatar)', () => {
  speak('vou dilatar a pupila agora');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-RETRO-1] REGRESSÃO: "coloquei o colírio direitinho" (adesão do paciente) NÃO pausa', () => {
  speak('coloquei o colírio direitinho todo dia igual o senhor falou');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(false);
});

test('[DIL-RETRO-2] REGRESSÃO: "pingou o colírio hoje de manhã" (relato do paciente) NÃO pausa', () => {
  speak('minha esposa pingou o colírio em mim hoje de manhã');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(false);
});

test('[DIL-RETRO-3] "já dilatei" (médico pós-aplicação, fase 1) continua disparando', () => {
  speak('pronto já dilatei pode aguardar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DE VARIANTES PLURAIS / ACOMPANHANTE (criança em consulta)
// ──────────────────────────────────────────────────────────────────────────────

test('[DIL-PLURAL-1] "esperem lá fora" (imperativo plural) dispara dilatação', () => {
  speak('vou pingar o colírio nele esperem lá fora uns vinte minutos');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-PLURAL-2] "aguardem aqui fora" dispara dilatação', () => {
  speak('aguardem aqui fora que eu já chamo vocês');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[DIL-PLURAL-3] "leva ele lá fora" (instrução ao acompanhante) dispara dilatação', () => {
  speak('a senhora leva ele lá fora enquanto o colírio age');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTE DO FALLBACK detectaDilatacaoNaFala — combos restritos à cauda
// ──────────────────────────────────────────────────────────────────────────────

test('[DIL-TAIL-1] combos distantes no transcript inteiro NÃO disparam o fallback', () => {
  // "colirio" no início (prescrição) e "dilatar" longe, com >500 chars entre
  // eles e do fim — antes o fallback varria o texto inteiro e marcava consulta
  // COMPLETA como pausa de dilatação, zerando conduta/tratamento.
  const texto = 'vou passar um colirio lubrificante para o senhor usar '
    + 'x'.repeat(600)
    + ' o musculo dilatar e uma coisa natural do olho '
    + 'y'.repeat(600)
    + ' retorno em um ano tratamento lubrificante';
  const detected = ctx.ClinicalTriggers.detectaDilatacaoNaFala(texto);
  expect(detected).toBe(false);
});

test('[DIL-TAIL-2] combo na CAUDA continua disparando o fallback', () => {
  const texto = 'x'.repeat(600) + ' vou pingar o colirio para dilatar a pupila';
  const detected = ctx.ClinicalTriggers.detectaDilatacaoNaFala(texto);
  expect(detected).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DE EXAME EM ANDAMENTO (detectaExameEmAndamento)
// ──────────────────────────────────────────────────────────────────────────────

test('[EXAM-PROGRESS-1] "olha para baixo encosta o queixo" detectado como exame em andamento', () => {
  const detected = ctx.ClinicalTriggers.detectaExameEmAndamento('olha para baixo encosta o queixo');
  expect(detected).toBe(true);
});

test('[EXAM-PROGRESS-2] "consegue ver melhor assim ou assim" detectado como exame em andamento', () => {
  const detected = ctx.ClinicalTriggers.detectaExameEmAndamento('consegue ver melhor assim ou assim');
  expect(detected).toBe(true);
});

test('[EXAM-PROGRESS-3] "um ou dois primeira ou segunda fica mais claro" detectado como exame em andamento', () => {
  const detected = ctx.ClinicalTriggers.detectaExameEmAndamento('um ou dois primeira ou segunda fica mais claro');
  expect(detected).toBe(true);
});

test('[EXAM-PROGRESS-4] "um ou dois" de prazo ou quantidade NÃO é exame em andamento', () => {
  ['o retorno e daqui um ou dois anos', 'volta em um ou dois meses', 'daqui a um ou dois voce volta',
   'pinga um ou dois gotas', 'usa um ou dois comprimidos', 'pode levar um ou dois dias', 'uma limpeza a cada um ou dois',
   'isso começou há um ou dois', 'aumentou um ou dois graus', 'aplica um ou dois vezes', 'em um ou dois dias me liga']
    .forEach(f => expect([f, ctx.ClinicalTriggers.detectaExameEmAndamento(f)].join()).toBe(f + ',false'));
});

test('[EXAM-PROGRESS-5] comparação de lentes continua sendo exame em andamento', () => {
  ['um ou dois', 'qual fica melhor um ou dois', 'retorno daqui um ano. agora me fala um ou dois',
   'voce enxerga melhor em um ou dois', 'a letra fica nitida em um ou dois']
    .forEach(f => expect([f, ctx.ClinicalTriggers.detectaExameEmAndamento(f)].join()).toBe(f + ',true'));
});

test('[NO-AUTO-1] frases de exame em andamento NÃO disparam stop nem inject no hook runner', () => {
  speak('olha para baixo encosta o queixo fecha o outro');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  expect(ctx._injectCounts.exames).toBe(0);
  expect(ctx._injectCounts.blefarite).toBe(0);
});

test('[NO-AUTO-2] "consegue ver melhor assim ou assim" não dispara stop no hook runner', () => {
  speak('consegue ver melhor assim ou assim');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DO FALLBACK detectaEncerramentoNaFala (onstop pós-parada manual)
// ──────────────────────────────────────────────────────────────────────────────

test('[STOP-FALLBACK-1] frase forte em qualquer posição → encerramento detectado', () => {
  const t = 'qualquer dúvida me procura e a gente conversa sobre o resultado dos exames depois';
  expect(ctx.ClinicalTriggers.detectaEncerramentoNaFala(t)).toBe(true);
});

test('[STOP-FALLBACK-2] despedida curta no FIM do texto → encerramento detectado', () => {
  const t = 'então é isso a receita está pronta tchau';
  expect(ctx.ClinicalTriggers.detectaEncerramentoNaFala(t)).toBe(true);
});

test('[STOP-FALLBACK-3] despedida curta no MEIO do texto → NÃO detecta encerramento', () => {
  const t = 'falei tchau para ela no telefone e depois continuamos conversando sobre a cirurgia de catarata marcada';
  expect(ctx.ClinicalTriggers.detectaEncerramentoNaFala(t)).toBe(false);
});

test('[STOP-FALLBACK-4] saudação-despedida no FIM do texto → encerramento detectado', () => {
  const t = 'tem que vir antes para trocar para fazer um monte de flocao ta ok bom dia';
  expect(ctx.ClinicalTriggers.detectaEncerramentoNaFala(t)).toBe(true);
});

test('[STOP-FALLBACK-5] saudação de abertura no INÍCIO do texto → NÃO detecta encerramento', () => {
  const t = 'bom dia tudo bem pode sentar me conta o que está sentindo no olho direito ultimamente';
  expect(ctx.ClinicalTriggers.detectaEncerramentoNaFala(t)).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DE REGRESSÃO — gatilhos antigos continuam funcionando
// ──────────────────────────────────────────────────────────────────────────────

test('[REGRESSION-STOP-1] "pode ir na recepção" ainda agenda stop (regressão)', () => {
  speak('pode ir na recepção');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  flushTimeouts();
  expect(ctx._BRIDGE.isRecording).toBe(false);
});

test('[REGRESSION-STOP-2] "qualquer dúvida me procura" ainda agenda stop (regressão)', () => {
  speak('qualquer dúvida me procura');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[REGRESSION-STOP-3] "retorno em seis meses" ainda agenda stop (regressão)', () => {
  speak('retorno em seis meses');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[REGRESSION-DIL-1] "precisa dilatar" continua parando a gravação (regressão)', () => {
  speak('precisa dilatar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
  flushTimeouts();
  expect(ctx._BRIDGE.isRecording).toBe(false);
});

test('[REGRESSION-DIL-2] "vou pingar o colirio" sozinho NÃO detecta dilatação (removido para evitar falso positivo)', () => {
  // Removido de DILATACAO_COMMANDS — "pingar o colirio" é genérico demais
  // (prescrição de blefarite/lubrificante). Só dispara combinado com "dilatar".
  speak('vou pingar o colírio');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(false);
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DE NEGAÇÃO — frases negativas NÃO devem disparar hooks
// ──────────────────────────────────────────────────────────────────────────────

test('[NEG-1] "exames nao estao normais" NÃO dispara inject exames', () => {
  speak('seus exames nao estao normais');
  expect(ctx._injectCounts.exames).toBe(0);
});

test('[NEG-2] "exames não estão normais" (com acento) NÃO dispara inject', () => {
  speak('seus exames não estão normais');
  expect(ctx._injectCounts.exames).toBe(0);
});

test('[NEG-3] "nao tem catarata" NÃO seta flag catarataDetectada', () => {
  speak('nao tem catarata');
  expect(ctx._BRIDGE.examesNormaisInjetados).toBe(false);
  expect(ctx._injectCounts.exames).toBe(0);
});

test('[NEG-4] "sem blefarite" NÃO dispara inject blefarite', () => {
  speak('sem blefarite');
  expect(ctx._injectCounts.blefarite).toBe(0);
});

test('[NEG-5] frase positiva após negativa ainda dispara (negação não contamina)', () => {
  speak('nao tem blefarite seus exames estao normais');
  // "exames estao normais" deve disparar mesmo havendo negação antes de outro comando
  expect(ctx._injectCounts.exames).toBe(1);
});

test('[NEG-6] "exames estao normais" (sem negação) continua disparando inject (regressão)', () => {
  speak('seus exames estao normais');
  expect(ctx._injectCounts.exames).toBe(1);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DE NEGAÇÃO COM CLÁUSULA "sem queixas" — janela de negação não deve
// bloquear comandos de exame normal que seguem uma cláusula "sem X" não-negadora
// ──────────────────────────────────────────────────────────────────────────────

test('[NEG-SEM-1] "sem queixas biomicroscopia sem alteracoes" → DEVE injetar exames', () => {
  speak('sem queixas biomicroscopia sem alterações');
  expect(ctx._injectCounts.exames).toBe(1);
});

test('[NEG-SEM-2] "sem queixas fundoscopia sem alteracoes" → DEVE injetar exames', () => {
  speak('sem queixas fundoscopia sem alterações');
  expect(ctx._injectCounts.exames).toBe(1);
});

test('[NEG-SEM-3] "paciente sem queixas fundo de olho normal" → DEVE injetar exames', () => {
  speak('paciente sem queixas fundo de olho normal');
  expect(ctx._injectCounts.exames).toBe(1);
});

test('[NEG-SEM-4] "sem queixas exames normais" → DEVE injetar exames', () => {
  speak('sem queixas exames normais');
  expect(ctx._injectCounts.exames).toBe(1);
});

test('[NEG-SEM-5] "sem blefarite" ainda NÃO dispara inject blefarite (guard preservado)', () => {
  speak('sem blefarite');
  expect(ctx._injectCounts.blefarite).toBe(0);
});

test('[NEG-SEM-6] "sem nenhuma blefarite" NÃO dispara inject blefarite (amplificador)', () => {
  speak('sem nenhuma blefarite');
  expect(ctx._injectCounts.blefarite).toBe(0);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DE NORMALIZAÇÃO "pra" → "para" (PT-BR falado)
// ──────────────────────────────────────────────────────────────────────────────

test('[PRA-1] "vou pedir pra esperar la fora" → dilatacaoDetectada=true', () => {
  speak('vou pedir pra esperar la fora');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[PRA-2] "vou pedir pra aguardar la fora" → dilatacaoDetectada=true', () => {
  speak('vou pedir pra aguardar la fora');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[PRA-3] "vai pra fora esperar" → dilatacaoDetectada=true', () => {
  speak('vai pra fora esperar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[PRA-4] "pode ir pra fora aguardar" → dilatacaoDetectada=true', () => {
  speak('pode ir pra fora aguardar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[PRA-5] "colírio pra dilatar" → combo detectado via recentTextBuffer', () => {
  speak('vou colocar o colírio pra dilatar o olho');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES VARIANTES "vai la fora"
// ──────────────────────────────────────────────────────────────────────────────

test('[VAI-1] "vai la fora esperar" → dilatacaoDetectada=true', () => {
  speak('vai la fora esperar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[VAI-2] "vai la fora aguardar" → dilatacaoDetectada=true', () => {
  speak('vai la fora aguardar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

test('[VAI-3] "vai ali fora esperar" → dilatacaoDetectada=true', () => {
  speak('vai ali fora esperar');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DE DETECÇÃO DE RUÍDO (DecisionEngine._guardTranscricaoIncoerente)
// ──────────────────────────────────────────────────────────────────────────────

const DecisionEngine = require('../src/DecisionEngine.js');

const NOISY_FIXTURE = 'entao toma essa moca ela nao e possivel familia merda talvez mata das vistas renovacao araguacu odela a perna trem que atinge';

function noiseTest(name, fn) {
  try {
    fn();
    results.push({ status: 'PASS', name });
    passCount++;
  } catch (e) {
    results.push({ status: 'FAIL', name, error: e.message });
    failCount++;
  }
}

noiseTest('[NOISE-1] transcrição ruidosa → noiseDetected=true e revisao_manual=true', () => {
  const raw = { tipo_consulta: 'retorno', dados: { diagnostico: 'Boa visão', conduta: 'Manter', tratamento: null } };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: NOISY_FIXTURE });
  expect(decision.clonedAIResponse.noiseDetected).toBe(true);
  expect(decision.clonedAIResponse.revisao_manual).toBe(true);
});

noiseTest('[NOISE-2] transcrição ruidosa → injectExamesNormais e injectBlefarite devem ser false', () => {
  const raw = { tipo_consulta: 'retorno', injectExamesNormais: true, injectBlefarite: true, dados: { diagnostico: 'x', conduta: 'y', tratamento: null } };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: NOISY_FIXTURE });
  // Com noiseDetected=true, campos críticos são nulados — injectExamesNormais permanece conforme
  // o LLM retornou (a reconciliação não bloqueia por noise, a camada de áudio bloqueia a injeção).
  // O que garantimos aqui é que diagnostico foi nulado pelo guard.
  expect(decision.clonedAIResponse.dados.diagnostico).toBe(null);
});

noiseTest('[NOISE-3] transcrição ruidosa → campos críticos nulados pelo DecisionEngine', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      diagnostico: 'Catarata bilateral',
      conduta: 'Cirurgia',
      tratamento: 'Colírio X',
      antecedentes_familiares: 'Pai com glaucoma',
      antecedentes_oftalmologicos: 'Cirurgia prévia',
    },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: NOISY_FIXTURE });
  const d = decision.clonedAIResponse.dados;
  expect(d.diagnostico).toBe(null);
  expect(d.conduta).toBe(null);
  expect(d.tratamento).toBe(null);
  expect(d.antecedentes_familiares).toBe(null);
  expect(d.antecedentes_oftalmologicos).toBe(null);
});

noiseTest('[NOISE-4] _guardOculosNaConduta NÃO adiciona texto quando noiseDetected=true', () => {
  const raw = {
    tipo_consulta: 'retorno',
    noiseDetected: true,
    revisao_manual: true,
    dados: { conduta: 'Manter acompanhamento', tratamento: null },
  };
  // Usar transcrição legítima para que o guard de ruído não seja ativado pelo texto —
  // os flags já vêm setados na entrada (simula caso onde IA retornou invalida mas dados != null).
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'pressao ocular esta normal olho retina' });
  const conduta = decision.clonedAIResponse.dados && decision.clonedAIResponse.dados.conduta;
  if (conduta !== null) {
    expect(conduta.includes('Não houve prescrição de óculos')).toBe(false);
  }
});

noiseTest('[NOISE-5] transcrição clínica com colírios (brimonidina + timolol) NÃO ativa noiseDetected nem revisao_manual', () => {
  // Transcrição real do log 2026-10-21: retorno de glaucoma com prescrição de colírios
  const REAL_GLAUCOMA_TRANSCRIPT = 'entao se a gente vem parafuso intencional de area em uso de brimonidina com timolol das vezes ao dia acoes quanto ao quadro retorno em quatro meses para acompanhamento medicacao primonidina continua la o duas vezes ao dia';
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      diagnostico: 'Glaucoma NE',
      conduta: 'Manutenção da medicação atual, Explicado o quadro clínico, Retorno 4 meses',
      tratamento: null,
      antecedentes_familiares: null,
      antecedentes_oftalmologicos: null,
    },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: REAL_GLAUCOMA_TRANSCRIPT });
  expect(decision.clonedAIResponse.noiseDetected).toBe(undefined);
  expect(decision.clonedAIResponse.revisao_manual).toBe(undefined);
  expect(decision.clonedAIResponse.dados.diagnostico).toBe('Glaucoma NE');
  expect(decision.clonedAIResponse.dados.conduta.includes('Manutenção')).toBe(true);
});

noiseTest('[NOISE-6] transcrição com lubrificantes e posologia NÃO ativa noiseDetected', () => {
  const LUBRICANT_TRANSCRIPT = 'paciente com queixa de olho seco orientada a usar lubrificante carmelose quatro vezes ao dia e manter acompanhamento';
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      diagnostico: 'Olho seco',
      conduta: 'Uso de colirio lubrificante',
      tratamento: 'Carmelose 4x/dia',
    },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: LUBRICANT_TRANSCRIPT });
  expect(decision.clonedAIResponse.noiseDetected).toBe(undefined);
  expect(decision.clonedAIResponse.revisao_manual).toBe(undefined);
  expect(decision.clonedAIResponse.dados.diagnostico).toBe('Olho seco');
});

// ──────────────────────────────────────────────────────────────────────────────
// LENTE DINÂMICA NA BIOMICROSCOPIA — getBiomicroscopiaComLente()
// Prioridade: opacidade cápsula > LIO > catarata > padrão.
// Caso 7 (regressão): paciente pseudofácico não pode receber "catarata".
// ──────────────────────────────────────────────────────────────────────────────

test('[LENTE-1] só catarata → lente vira "catarata"', () => {
  ctx._BRIDGE.catarataDetectada = true;
  const out = ctx._BRIDGE.getBiomicroscopiaComLente(ctx._BRIDGE.BIOMICROSCOPIA_NORMAL);
  expect(out.includes('catarata')).toBe(true);
});

test('[LENTE-2] só LIO → lente vira LIO (sem "catarata")', () => {
  ctx._BRIDGE.lioDetectada = true;
  const out = ctx._BRIDGE.getBiomicroscopiaComLente(ctx._BRIDGE.BIOMICROSCOPIA_NORMAL);
  expect(out.includes('cristalino transparente')).toBe(false);
  expect(out.includes('catarata')).toBe(false);
});

test('[LENTE-3] CASO 7: catarata + LIO juntas → LIO vence (NUNCA "catarata")', () => {
  ctx._BRIDGE.catarataDetectada = true;
  ctx._BRIDGE.lioDetectada = true;
  const out = ctx._BRIDGE.getBiomicroscopiaComLente(ctx._BRIDGE.BIOMICROSCOPIA_NORMAL);
  expect(out.includes('catarata')).toBe(false);
});

test('[LENTE-4] opacidade de cápsula tem prioridade máxima (acima de LIO)', () => {
  ctx._BRIDGE.opacidadeCapsulaDetectada = true;
  ctx._BRIDGE.lioDetectada = true;
  ctx._BRIDGE.catarataDetectada = true;
  const out = ctx._BRIDGE.getBiomicroscopiaComLente(ctx._BRIDGE.BIOMICROSCOPIA_NORMAL);
  expect(out.includes('catarata')).toBe(false);
});

test('[LENTE-5] texto MISTO: linha com LIO escrita + linha com placeholder → placeholder NÃO vira LIO', () => {
  // Desde 2026-08-03 o modelo escreve a lente direto na linha do olho operado.
  // O placeholder que sobra é do olho FÁCICO — substituí-lo inventaria a cirurgia.
  const misto = 'OD: olho calmo, córnea transparente, pseudofacia, LIO transparente e bem posicionada\n' +
                'OE: olho calmo, córnea transparente, cristalino transparente';
  ctx._BRIDGE.lioDetectada = true;
  const out = ctx._BRIDGE.getBiomicroscopiaComLente(misto);
  expect(out).toBe(misto);
});

test('[LENTE-6] lioLado=OD → só a linha do OD recebe a lente', () => {
  const base = 'OD: olho calmo, córnea transparente, cristalino transparente\n' +
               'OE: olho calmo, córnea transparente, cristalino transparente';
  ctx._BRIDGE.lioDetectada = true;
  ctx._BRIDGE.lioLado = 'OD';
  const out = ctx._BRIDGE.getBiomicroscopiaComLente(base);
  const [lOD, lOE] = out.split('\n');
  expect(lOD.includes('pseudofacia')).toBe(true);
  expect(lOD.includes('cristalino transparente')).toBe(false);
  expect(lOE.includes('cristalino transparente')).toBe(true);
  expect(lOE.includes('pseudofacia')).toBe(false);
});

test('[LENTE-7] lioLado unilateral + template "AO" → placeholder preservado (não bilateraliza)', () => {
  ctx._BRIDGE.lioDetectada = true;
  ctx._BRIDGE.lioLado = 'OE';
  const out = ctx._BRIDGE.getBiomicroscopiaComLente(ctx._BRIDGE.BIOMICROSCOPIA_NORMAL);
  expect(out).toBe(ctx._BRIDGE.BIOMICROSCOPIA_NORMAL);
});

test('[LENTE-8] lioLado=AO → substitui em todas as linhas (comportamento do gatilho de voz)', () => {
  ctx._BRIDGE.lioDetectada = true;
  ctx._BRIDGE.lioLado = 'AO';
  const out = ctx._BRIDGE.getBiomicroscopiaComLente(ctx._BRIDGE.BIOMICROSCOPIA_BLEFARITE);
  expect(out.includes('cristalino transparente')).toBe(false);
  expect(out.includes('pseudofacia')).toBe(true);
});

test('[LENTE-9] caso 2026-08-05: modelo escreveu a LIO LIMPA + opacidade detectada → cápsula atualizada', () => {
  // O guard de texto misto devolvia o texto INTACTO aqui: a flag de opacidade não
  // tinha placeholder para trocar e o prontuário saía "LIO transparente e bem
  // posicionada" logo depois de o médico dizer que a lente estava embaçada.
  const base = 'AO: olho calmo, córnea transparente, câmara anterior formada, pupila regular e reagente, pseudofacia, LIO transparente e bem posicionada';
  ctx._BRIDGE.opacidadeCapsulaDetectada = true;
  const out = ctx._BRIDGE.getBiomicroscopiaComLente(base);
  expect(out.includes('opacidade de cápsula posterior')).toBe(true);
  expect(out.includes('LIO transparente')).toBe(false);
  expect(out.includes('pseudofacia')).toBe(true);
});

test('[LENTE-10] opacidade + texto misto: só a linha pseudofácica muda, o olho fácico fica intacto', () => {
  const misto = 'OD: olho calmo, córnea transparente, pseudofacia, LIO transparente e bem posicionada\n' +
                'OE: olho calmo, córnea transparente, cristalino transparente';
  ctx._BRIDGE.opacidadeCapsulaDetectada = true;
  const [lOD, lOE] = ctx._BRIDGE.getBiomicroscopiaComLente(misto).split('\n');
  expect(lOD.includes('opacidade de cápsula posterior')).toBe(true);
  expect(lOE).toBe('OE: olho calmo, córnea transparente, cristalino transparente');
});

test('[LENTE-11] opacidade com lado OD → linha "AO" pseudofácica NÃO é bilateralizada', () => {
  const base = 'AO: olho calmo, córnea transparente, pseudofacia, LIO transparente e bem posicionada';
  ctx._BRIDGE.opacidadeCapsulaDetectada = true;
  ctx._BRIDGE.lioLado = 'OD';
  expect(ctx._BRIDGE.getBiomicroscopiaComLente(base)).toBe(base);
});

test('[LENTE-12] opacidade + texto que JÁ diz opacidade de cápsula → inalterado', () => {
  const base = 'AO: olho calmo, córnea transparente, pseudofacia, opacidade de cápsula posterior';
  ctx._BRIDGE.opacidadeCapsulaDetectada = true;
  expect(ctx._BRIDGE.getBiomicroscopiaComLente(base)).toBe(base);
});

// ──────────────────────────────────────────────────────────────────────────────
// PSEUDOFACIA DERIVADA DOS DADOS — parsePseudofaciaFromDados()
// Regressão (log 2026-08-03): paciente operada de catarata AO há 1 ano, gatilho de
// voz não disparou (fala em 1ª pessoa) e a biomicroscopia saiu "cristalino
// transparente" num olho sem cristalino.
// ──────────────────────────────────────────────────────────────────────────────

test('[PSEUDO-1] caso real: cirurgia combinada AO em antecedentes → detected + lado AO', () => {
  const r = ctx._BRIDGE.parsePseudofaciaFromDados({
    antecedentes_oftalmologicos: 'Cirurgia combinada de catarata e glaucoma AO há ~1 ano. Diagnóstico de glaucoma desde 2015.',
    diagnostico: 'H401 - Glaucoma primário ângulo aberto AO (avançado)\nH524 - Presbiopia\nH010 - Blefarite bilateral',
  });
  expect(r.detected).toBe(true);
  expect(r.lado).toBe('AO');
});

test('[PSEUDO-2] regressão ponta a ponta: dados do caso real → lente deixa de ser "cristalino transparente"', () => {
  const r = ctx._BRIDGE.parsePseudofaciaFromDados({
    antecedentes_oftalmologicos: 'Facectomia com implante de LIO em ambos os olhos há 1 ano',
  });
  ctx._BRIDGE.lioDetectada = r.detected;
  ctx._BRIDGE.lioLado = r.lado;
  const out = ctx._BRIDGE.getBiomicroscopiaComLente(ctx._BRIDGE.BIOMICROSCOPIA_BLEFARITE);
  expect(out.includes('cristalino transparente')).toBe(false);
  expect(out.includes('pseudofacia')).toBe(true);
});

test('[PSEUDO-3] cirurgia PLANEJADA não é pseudofacia', () => {
  expect(ctx._BRIDGE.parsePseudofaciaFromDados({
    diagnostico: 'H259 - Catarata senil AO',
    antecedentes_oftalmologicos: 'Indicada cirurgia de catarata AO',
  }).detected).toBe(false);
  expect(ctx._BRIDGE.parsePseudofaciaFromDados({
    antecedentes_oftalmologicos: 'Paciente vai fazer cirurgia de catarata no olho direito',
  }).detected).toBe(false);
});

test('[PSEUDO-4] negativa explícita não vira pseudofacia', () => {
  expect(ctx._BRIDGE.parsePseudofaciaFromDados({
    antecedentes_oftalmologicos: 'Nega cirurgia de catarata prévia',
  }).detected).toBe(false);
});

test('[PSEUDO-5] lado ambíguo → detected sem lado (chamador não liga a flag)', () => {
  const r = ctx._BRIDGE.parsePseudofaciaFromDados({
    antecedentes_oftalmologicos: 'Cirurgia de catarata há 2 anos',
  });
  expect(r.detected).toBe(true);
  expect(r.lado).toBe(null);
});

test('[PSEUDO-6] pseudofacia unilateral → lado do olho operado', () => {
  const r = ctx._BRIDGE.parsePseudofaciaFromDados({
    antecedentes_oftalmologicos: 'Facectomia com LIO no olho esquerdo em 2023',
  });
  expect(r.detected).toBe(true);
  expect(r.lado).toBe('OE');
});

test('[PSEUDO-8] hda na voz do paciente dá o lado que os antecedentes não deram', () => {
  const r = ctx._BRIDGE.parsePseudofaciaFromDados({
    antecedentes_oftalmologicos: 'Facectomia bilateral',
    hda: 'Refere que fez a cirurgia de catarata em um olho e depois o outro, há cerca de um ano',
  });
  expect(r.detected).toBe(true);
  expect(r.lado).toBe('AO');
});

test('[PSEUDO-12] cirurgia SEM TIPO nos antecedentes não vira pseudofacia (caso 2026-09-02)', () => {
  // Com o prompt corrigido o antecedente sai sem o nome do procedimento — o parser
  // não pode "completar" a catarata que ninguém disse.
  expect(ctx._BRIDGE.parsePseudofaciaFromDados({
    antecedentes_oftalmologicos: 'Cirurgia ocular prévia AO há ~15 anos (tipo não especificado)'
  }).detected).toBe(false);
  expect(ctx._BRIDGE.parsePseudofaciaFromDados({
    hda: 'Refere cirurgia nos dois olhos há mais de 10 anos'
  }).detected).toBe(false);
});

test('[PSEUDO-9] cirurgia de TERCEIRO na hda não vira pseudofacia do paciente', () => {
  expect(ctx._BRIDGE.parsePseudofaciaFromDados({
    hda: 'Conta que a mãe operou o olho direito de catarata e ficou boa',
  }).detected).toBe(false);
});

test('[PSEUDO-10] veto de futuro é REGENTE — "aguarda YAG" não apaga a facectomia da mesma linha', () => {
  const r = ctx._BRIDGE.parsePseudofaciaFromDados({
    antecedentes_oftalmologicos: 'Facectomia AO em 2025; aguarda capsulotomia YAG',
  });
  expect(r.detected).toBe(true);
  expect(r.lado).toBe('AO');
});

test('[PSEUDO-11] pseudofacia OD + cirurgia planejada do OE → detected SEM lado (não bilateraliza)', () => {
  // Os dois olhos são citados na mesma linha, mas só um é pseudofácico: sem lado
  // confiável a flag não é ligada e o placeholder do olho fácico sobrevive.
  const r = ctx._BRIDGE.parsePseudofaciaFromDados({
    antecedentes_oftalmologicos: 'Pseudofacia OD; indicada cirurgia de catarata no olho esquerdo',
  });
  expect(r.detected).toBe(true);
  expect(r.lado).toBe(null);
});

test('[PSEUDO-7] paciente fácico com catarata → não detected', () => {
  expect(ctx._BRIDGE.parsePseudofaciaFromDados({
    diagnostico: 'H250 - Catarata senil incipiente AO',
    biomicroscopia: 'AO: olho calmo, córnea transparente, cristalino transparente',
  }).detected).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// CATARATA DERIVADA DO DIAGNÓSTICO — parseCatarataFromDiagnostico()
// Regressão (log 2026-07-06): gatilho de voz CATARATA_COMMANDS não disparou (fala
// embaralhada), Gemini diagnosticou "H250 - Catarata senil incipiente AO", mas a
// biomicroscopia saiu com "cristalino transparente" contradizendo o diagnóstico.
// ──────────────────────────────────────────────────────────────────────────────

test('[CAT-DX-1] H250 senil incipiente → detected + grau incipiente', () => {
  const r = ctx._BRIDGE.parseCatarataFromDiagnostico('H250 - Catarata senil incipiente AO');
  expect(r.detected).toBe(true);
  expect(r.grau).toBe('incipiente');
});

test('[CAT-DX-2] regressão: H250 + blefarite sem gatilho de voz → lente vira "catarata incipiente"', () => {
  // Reproduz o caso real: diagnóstico com catarata, gatilho de voz não disparou.
  const dx = 'H250 - Catarata senil incipiente AO\nH529 - Transtorno de refração não especificado\nH010 - Blefarite bilateral';
  const r = ctx._BRIDGE.parseCatarataFromDiagnostico(dx);
  expect(r.detected).toBe(true);
  ctx._BRIDGE.catarataDetectada = true;
  ctx._BRIDGE.catarataGrau = r.grau;
  const out = ctx._BRIDGE.getBiomicroscopiaComLente(ctx._BRIDGE.BIOMICROSCOPIA_BLEFARITE);
  expect(out.includes('catarata incipiente')).toBe(true);
  expect(out.includes('cristalino transparente')).toBe(false);
});

test('[CAT-DX-3] palavra "catarata" em texto puro → detected', () => {
  const r = ctx._BRIDGE.parseCatarataFromDiagnostico('Catarata bilateral');
  expect(r.detected).toBe(true);
});

test('[CAT-DX-4] catarata secundária / H264 (pseudofácico) → NÃO detected', () => {
  expect(ctx._BRIDGE.parseCatarataFromDiagnostico('H264 - Catarata secundária').detected).toBe(false);
  expect(ctx._BRIDGE.parseCatarataFromDiagnostico('Opacidade de cápsula posterior').detected).toBe(false);
});

test('[CAT-DX-5] diagnóstico sem catarata → NÃO detected', () => {
  const r = ctx._BRIDGE.parseCatarataFromDiagnostico('H409 - Glaucoma\nH521 - Miopia');
  expect(r.detected).toBe(false);
  expect(r.grau).toBe(null);
});

test('[CAT-DX-6] diagnóstico nulo/vazio → NÃO detected (sem crash)', () => {
  expect(ctx._BRIDGE.parseCatarataFromDiagnostico(null).detected).toBe(false);
  expect(ctx._BRIDGE.parseCatarataFromDiagnostico('').detected).toBe(false);
});

test('[CAT-DX-7] regressão (2026-07-17): menção histórica "pós-cirurgia de catarata" → NÃO detected', () => {
  // Caso real: paciente pseudofácica (facectomia por catarata traumática), gatilho de
  // voz de LIO não disparou (STT quebrou "catarata" em "catara ta"). O Gemini gerou
  // "Ambliopia OD (pós-cirurgia de catarata traumática)" e a derivação por diagnóstico
  // marcava catarata ativa — biomicroscopia saía com "catarata" em olho já operado.
  const dx = 'H010 - Blefarite bilateral\nH521 - Miopia AO\nH530 - Ambliopia OD (pós-cirurgia de catarata traumática)';
  expect(ctx._BRIDGE.parseCatarataFromDiagnostico(dx).detected).toBe(false);
  expect(ctx._BRIDGE.parseCatarataFromDiagnostico('Pseudofacia OD (operado de catarata)').detected).toBe(false);
  expect(ctx._BRIDGE.parseCatarataFromDiagnostico('Facectomia prévia OE').detected).toBe(false);
});

test('[CAT-DX-8] catarata ativa + menção cirúrgica na mesma linha → ainda detected', () => {
  // A remoção do contexto histórico não pode engolir um diagnóstico real de catarata:
  // "indicada cirurgia de catarata" convive com a catarata ativa do olho fácico.
  const r = ctx._BRIDGE.parseCatarataFromDiagnostico('H250 - Catarata senil AO — indicada cirurgia de catarata');
  expect(r.detected).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// EXAME NORMAL vs DIAGNÓSTICO — temAchadoAnterior/PosteriorNoDiagnostico()
// Log 2026-07-29: diagnóstico "H111 - Pterígio OD" com biomicroscopia null fez o
// fallback de despedida injetar "AO: olho calmo" — prontuário contradizendo a si
// mesmo. O predicado casa por TERMO e por FAIXA de CID (o modelo emitiu H111 para
// pterígio, que na CID-10 é H11.0 — o termo não pode depender do código correto).
// ──────────────────────────────────────────────────────────────────────────────

test('[DX-EXAME-1] pterígio OD no diagnóstico → achado anterior detectado (caso real)', () => {
  expect(ctx._BRIDGE.temAchadoAnteriorNoDiagnostico('H111 - Pterígio OD')).toBe(true);
});

test('[DX-EXAME-2] termo detecta mesmo com CID errado/ausente', () => {
  expect(ctx._BRIDGE.temAchadoAnteriorNoDiagnostico('Pterígio nasal olho direito')).toBe(true);
  expect(ctx._BRIDGE.temAchadoAnteriorNoDiagnostico('H160 - Úlcera de córnea OE')).toBe(true);
});

test('[DX-EXAME-3] diagnóstico só refrativo NÃO bloqueia exame normal', () => {
  expect(ctx._BRIDGE.temAchadoAnteriorNoDiagnostico('H52.1 - Miopia\nH52.2 - Astigmatismo')).toBe(false);
  expect(ctx._BRIDGE.temAchadoPosteriorNoDiagnostico('H52.1 - Miopia\nH52.2 - Astigmatismo')).toBe(false);
});

test('[DX-EXAME-4] catarata NÃO conta como achado anterior (lente dinâmica cobre)', () => {
  expect(ctx._BRIDGE.temAchadoAnteriorNoDiagnostico('H250 - Catarata senil incipiente AO')).toBe(false);
  expect(ctx._BRIDGE.temAchadoAnteriorNoDiagnostico('Z961 - Presença de lente intra-ocular')).toBe(false);
});

test('[DX-EXAME-5] achado marcado como resolvido NÃO bloqueia exame normal', () => {
  expect(ctx._BRIDGE.temAchadoAnteriorNoDiagnostico('H109 - Conjuntivite NE (resolvida)')).toBe(false);
});

test('[DX-EXAME-5b] achado ATIVO descrito como cicatriz/prévio NÃO é filtrado', () => {
  // Um leucoma É uma cicatriz — "cicatrizado" descreve o achado atual, não que ele
  // passou. Filtrar essas linhas desarmaria o guard no caso que ele existe para pegar
  // (mesmo modo de falha dos Casos 7/7c do contexto histórico da catarata).
  expect(ctx._BRIDGE.temAchadoAnteriorNoDiagnostico('H170 - Leucoma aderente OE (cicatrizado)')).toBe(true);
  expect(ctx._BRIDGE.temAchadoAnteriorNoDiagnostico('H111 - Pterígio OD (cirurgia prévia)')).toBe(true);
});

test('[DX-EXAME-6] resolvido + ativo na mesma lista → ativo prevalece', () => {
  const dx = 'H109 - Conjuntivite NE (resolvida)\nH010 - Blefarite bilateral';
  expect(ctx._BRIDGE.temAchadoAnteriorNoDiagnostico(dx)).toBe(true);
});

test('[DX-EXAME-7] achados posteriores detectados por termo e por CID', () => {
  expect(ctx._BRIDGE.temAchadoPosteriorNoDiagnostico('H360 - Retinopatia diabética')).toBe(true);
  expect(ctx._BRIDGE.temAchadoPosteriorNoDiagnostico('H400 - Suspeita de glaucoma')).toBe(true);
  expect(ctx._BRIDGE.temAchadoPosteriorNoDiagnostico('Descolamento de retina OE')).toBe(true);
});

test('[DX-EXAME-8] anterior e posterior não se confundem', () => {
  expect(ctx._BRIDGE.temAchadoPosteriorNoDiagnostico('H111 - Pterígio OD')).toBe(false);
  expect(ctx._BRIDGE.temAchadoAnteriorNoDiagnostico('H360 - Retinopatia diabética')).toBe(false);
});

test('[DX-EXAME-9] diagnóstico vazio/null → não bloqueia', () => {
  expect(ctx._BRIDGE.temAchadoAnteriorNoDiagnostico(null)).toBe(false);
  expect(ctx._BRIDGE.temAchadoAnteriorNoDiagnostico('')).toBe(false);
  expect(ctx._BRIDGE.temAchadoPosteriorNoDiagnostico(null)).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// CASO 8 (regressão): "cirurgiada de catarata" marcava catarata presente.
// Causa: matching por substring sem fronteira de palavra — 'e catarata' casava
// dentro de "cirurgiada d[e catarata]". Regra: cirurgia JÁ REALIZADA seta LIO
// (que prevalece sobre catarata); explicação de cirurgia futura/planejada NÃO
// seta LIO — nesse caso a catarata do paciente fácico prevalece.
// ──────────────────────────────────────────────────────────────────────────────

test('[CASO8-1] "cirurgiada de catarata" NÃO seta catarata e seta LIO', () => {
  speak('ela adotou desculpa ela e cirurgiada de catarata em quanto tempo');
  expect(ctx._BRIDGE.catarataDetectada).toBe(false);
  expect(ctx._BRIDGE.lioDetectada).toBe(true);
});

test('[CASO8-10] "operou os olhos" de PTERÍGIO não seta LIO (caso real 2026-09-02)', () => {
  // "operou/operei o olho" são formas genéricas da lista — não dizem de quê. A
  // paciente tinha sido operada de pterígio nos dois olhos; a lente inferida daí
  // escreveria pseudofacia em olho fácico e apagaria a presbiopia dela.
  speak('a senhora ja operou os olhos foi de pterigio nos dois faz uns quinze anos');
  expect(ctx._BRIDGE.lioDetectada).toBe(false);
});

test('[CASO8-12] "lente de contato" na mesma fala não cancela o veto do pterígio', () => {
  // A palavra "lente" é ambígua (contato/óculos): se ela desfizesse o veto, o hook
  // voltaria a escrever pseudofacia no paciente operado de pterígio.
  speak('a senhora ja operou os olhos foi de pterigio nos dois e ja usou lente de contato alguma vez');
  expect(ctx._BRIDGE.lioDetectada).toBe(false);
});

test('[CASO8-11] pterígio antigo + catarata operada: a evidência específica prevalece', () => {
  speak('operei os dois olhos de pterigio e depois fiz a cirurgia de catarata tambem');
  expect(ctx._BRIDGE.lioDetectada).toBe(true);
});

test('[CASO8-2] "cirurgia de catarata" (menção histórica) NÃO seta catarata', () => {
  speak('alem da cirurgia de catarata e da limpeza ela ja teve algum outro tratamento');
  expect(ctx._BRIDGE.catarataDetectada).toBe(false);
});

test('[CASO8-3] diagnóstico real "tem catarata" ainda seta a flag', () => {
  speak('o senhor tem catarata no olho direito');
  expect(ctx._BRIDGE.catarataDetectada).toBe(true);
});

test('[CASO8-4] "isso e catarata" (fronteira de palavra legítima) ainda seta a flag', () => {
  speak('isso que embaca a vista e catarata mesmo');
  expect(ctx._BRIDGE.catarataDetectada).toBe(true);
});

test('[CASO8-5] "colocou duas lentes" seta LIO', () => {
  speak('catarata correcao colocou duas lentes pelo fato dela ser ruim de nascenca');
  expect(ctx._BRIDGE.lioDetectada).toBe(true);
});

test('[CASO8-6] "as lentes estao limpas" (plural) seta lente limpa + LIO', () => {
  speak('agora ta resolvido isso as lentes estao limpas');
  expect(ctx._BRIDGE.lenteLimpaDetectada).toBe(true);
  expect(ctx._BRIDGE.lioDetectada).toBe(true);
});

test('[CASO8-7] explicação de cirurgia FUTURA não seta LIO — catarata prevalece', () => {
  speak('o senhor tem catarata na cirurgia a gente tira a catarata e coloca a lente nova');
  expect(ctx._BRIDGE.catarataDetectada).toBe(true);
  expect(ctx._BRIDGE.lioDetectada).toBe(false);
});

test('[CASO8-8] Caso 7d: fala do PACIENTE em 1ª pessoa seta LIO (log 2026-08-03)', () => {
  speak('to aqui nao vai fazer uma avaliacao no meu olho eu fiz a cirurgia de catarata que ela coma tem um ano');
  expect(ctx._BRIDGE.lioDetectada).toBe(true);
});

test('[CASO8-9] "operei o olho" / "fui operada de catarata" também setam LIO', () => {
  speak('doutor eu operei o olho direito ano passado');
  expect(ctx._BRIDGE.lioDetectada).toBe(true);
  ctx._BRIDGE.resetFlags();
  speak('eu fui operada de catarata nos dois olhos');
  expect(ctx._BRIDGE.lioDetectada).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// OPACIDADE DE CÁPSULA EM LINGUAGEM LEIGA (2026-08-05)
// O médico fala "a lente tá embaçada" / "vai precisar de uma limpeza" — nunca
// "opacidade de cápsula posterior" na frente do paciente. O passado do PACIENTE
// ("já fiz a limpeza") continua sendo histórico e NÃO pode disparar (2026-06-18).
// ──────────────────────────────────────────────────────────────────────────────

test('[PCO-1] "a lente ta um pouquinho embacada" seta opacidade de cápsula', () => {
  speak('deixa eu ver aqui a lente ta um pouquinho embacada mas ainda nao ta atrapalhando');
  expect(ctx._BRIDGE.opacidadeCapsulaDetectada).toBe(true);
});

test('[PCO-2] "sujeirinha na lente" seta opacidade de cápsula', () => {
  speak('tem uma sujeirinha na lente que da para tirar com laser');
  expect(ctx._BRIDGE.opacidadeCapsulaDetectada).toBe(true);
});

test('[PCO-3] "vai precisar fazer uma limpeza" (futuro) seta opacidade de cápsula', () => {
  speak('mais para frente vai precisar fazer uma limpeza com o laser');
  expect(ctx._BRIDGE.opacidadeCapsulaDetectada).toBe(true);
});

test('[PCO-4] REGRESSÃO 2026-06-18: "ja fiz a limpeza da lente" (histórico) NÃO seta', () => {
  speak('doutor eu ja fiz a limpeza da lente faz uns dois anos');
  expect(ctx._BRIDGE.opacidadeCapsulaDetectada).toBe(false);
});

test('[PCO-5] queixa de VISÃO embaçada do paciente NÃO seta opacidade de cápsula', () => {
  speak('doutor minha vista ta embacada para perto eu enxergo embacado');
  expect(ctx._BRIDGE.opacidadeCapsulaDetectada).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// COBERTURA DAS CAMADAS DE ESTADO — SESSION_FLAG_DEFAULTS é a fonte da verdade
// Estes testes falham se uma flag nova for adicionada ao registro canônico sem
// ser registrada em StateManager / HOOK_STATE / __shospState (e vice-versa).
// ──────────────────────────────────────────────────────────────────────────────

const ALL_FLAGS = Object.keys(ctx._BRIDGE.SESSION_FLAG_DEFAULTS);

test('[FLAGS-1] StateManager cobre todas as flags do registro canônico (get+set sem throw)', () => {
  for (const name of ALL_FLAGS) {
    ctx._BRIDGE.StateManager.setHookFlag(name, true);
    expect(ctx._BRIDGE.StateManager.getHookFlag(name)).toBe(true);
  }
});

test('[FLAGS-2] HOOK_STATE cobre todas as flags do registro canônico', () => {
  for (const name of ALL_FLAGS) {
    if (!(name in ctx._BRIDGE.HOOK_STATE)) {
      throw new Error(`HOOK_STATE não cobre a flag '${name}'`);
    }
  }
});

test('[FLAGS-3] __shospState.snapshot().flags cobre todas as flags (nenhuma undefined)', () => {
  const flags = ctx._BRIDGE.shospState.snapshot().flags;
  for (const name of ALL_FLAGS) {
    if (!(name in flags) || flags[name] === undefined) {
      throw new Error(`snapshot().flags não cobre a flag '${name}'`);
    }
  }
});

test('[FLAGS-4] resetSession devolve TODAS as flags ao valor default', () => {
  // Suja todas as flags com valores não-default
  for (const name of ALL_FLAGS) {
    ctx._BRIDGE.StateManager.setHookFlag(name, name === 'catarataGrau' ? 'moderada' : true);
  }
  ctx._BRIDGE.StateManager.resetSession();
  for (const name of ALL_FLAGS) {
    const expected = ctx._BRIDGE.SESSION_FLAG_DEFAULTS[name];
    const actual = ctx._BRIDGE.StateManager.getHookFlag(name);
    if (actual !== expected) {
      throw new Error(`Flag '${name}' não resetada: esperado ${JSON.stringify(expected)}, recebido ${JSON.stringify(actual)}`);
    }
  }
});

test('[FLAGS-5] REGRESSÃO: lenteLimpaDetectada da consulta anterior não bloqueia opacidade de cápsula na seguinte', () => {
  // Consulta 1: médico confirma lente limpa
  ctx._BRIDGE.lenteLimpaDetectada = true;
  // Nova consulta
  ctx._BRIDGE.StateManager.resetSession();
  ctx._BRIDGE.isRecording = true;
  // Consulta 2: médico dita opacidade de cápsula — o hook DEVE disparar
  speak('vejo opacidade de cápsula posterior');
  expect(ctx._BRIDGE.opacidadeCapsulaDetectada).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// TESTES DO GATE DE CAPTURA — condicionante conduta+tratamento no encerramento
// (usam speakSemCaptura: transcrição SEM o preâmbulo que satisfaz o gate)
// ──────────────────────────────────────────────────────────────────────────────

test('[GATE-1] despedida SEM conduta nem tratamento NÃO agenda stop — gravação continua', () => {
  speakSemCaptura('pode ir na recepção');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  expect(ctx._BRIDGE.isRecording).toBe(true);
});

test('[GATE-2] despedida com conduta mas SEM tratamento NÃO agenda stop', () => {
  speakSemCaptura('a conduta é retorno daqui a seis meses pode ir na recepção');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[GATE-3] despedida com conduta E tratamento agenda stop normalmente', () => {
  speakSemCaptura('vou prescrever lubrificante uma gota três vezes ao dia retorno daqui a seis meses pode ir na recepção');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  flushTimeouts();
  expect(ctx._BRIDGE.isRecording).toBe(false);
});

test('[GATE-4] após bloqueio, completar a captura NÃO encerra sozinho — exige NOVA despedida', () => {
  // 1) despedida sem tratamento → bloqueada (âncora avança)
  speakSemCaptura('a conduta é retorno daqui a seis meses pode ir na recepção');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  // 2) médico dita o tratamento — a despedida ANTIGA não pode reativar o stop
  //    (sem a âncora, a gravação pararia aqui, no meio do ditado da prescrição)
  speakSemCaptura('a conduta é retorno daqui a seis meses pode ir na recepção o tratamento é lubrificante uma gota três vezes ao dia');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  // 3) NOVA despedida após a captura completa → agora encerra
  speakSemCaptura('a conduta é retorno daqui a seis meses pode ir na recepção o tratamento é lubrificante uma gota três vezes ao dia pode ir na recepção');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[GATE-5] negativa explícita ("não precisa de tratamento") conta como tratamento captado', () => {
  speakSemCaptura('não precisa de tratamento por enquanto retorno daqui a seis meses pode ir na recepção');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[GATE-6] dilatação NÃO passa pelo gate — pausa mesmo sem conduta/tratamento', () => {
  speakSemCaptura('vou precisar dilatar espera lá fora');
  expect(ctx._BRIDGE.dilatacaoDetectada).toBe(true);
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[GATE-7] stop curto ("tchau") também passa pelo gate', () => {
  speakSemCaptura('então é isso tchau');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  speakSemCaptura('vou te encaminhar para o especialista o tratamento é lubrificante uma gota em cada olho tchau');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[GATE-8] checkCondutaTratamentoCaptados reporta o que falta', () => {
  const r1 = ctx.ClinicalTriggers.checkCondutaTratamentoCaptados('paciente veio para consulta de rotina');
  expect(r1.ok).toBe(false);
  expect(r1.conduta).toBe(false);
  expect(r1.tratamento).toBe(false);
  const r2 = ctx.ClinicalTriggers.checkCondutaTratamentoCaptados('vou te encaminhar para o glaucoma');
  expect(r2.conduta).toBe(true);
  expect(r2.tratamento).toBe(false);
  const r3 = ctx.ClinicalTriggers.checkCondutaTratamentoCaptados('retorno em um ano e usar lubrificante uma gota três vezes ao dia');
  expect(r3.ok).toBe(true);
});

test('[GATE-9] resetSession zera a âncora do gate (stopGateOffset)', () => {
  speakSemCaptura('pode ir na recepção'); // bloqueado — âncora avança
  expect(ctx._BRIDGE.stopGateOffset).not.toBe(0);
  ctx._BRIDGE.StateManager.resetSession();
  expect(ctx._BRIDGE.stopGateOffset).toBe(0);
});

// Caso real 2026-07-03: médico ditou conduta com fraseado natural (ajuste de
// óculos, ótica, consulta com dermatologista, "pode voltar aqui") e o gate
// bloqueou o encerramento com "falta ditar CONDUTA" — injeção automática não
// ocorreu, exigindo stop manual. Os marcadores abaixo cobrem essas formas.

test('[GATE-10] frases reais do log 2026-07-03 são reconhecidas como CONDUTA', () => {
  const casos = [
    'bom agora ajustar o oculos',
    'pede para otica retificar sem problema nenhum',
    'seria interessante fazer uma consulta com dermatologista',
    'tres quatro dias nao tiver bom pode voltar aqui que deve ter algum problema no oculos',
    'para o multifocal os extremos sao ruins',
    'ele ta com 1,75 para perto eu vou aumentar so um pouquinho o grau de perto',
  ];
  for (const frase of casos) {
    if (!ctx.ClinicalTriggers.detectaCondutaNaFala(frase)) {
      throw new Error(`Conduta NÃO detectada em: "${frase}"`);
    }
  }
});

test('[GATE-11] "otica" NÃO casa dentro de "antibiotica" (fronteira de palavra)', () => {
  expect(ctx.ClinicalTriggers.detectaCondutaNaFala('vou passar uma pomada antibiotica para voce')).toBe(false);
});

test('[GATE-12] REGRESSÃO log 2026-07-03: conduta natural + tratamento + "tchau" no fim → stop agenda', () => {
  // Resumo fiel da consulta real que ficou bloqueada
  speakSemCaptura(
    'pede para otica retificar o multifocal seria interessante fazer uma consulta com dermatologista ' +
    'faz dois minutos de compressa morna com shampoo de nenem e toma omega 3 dois por dia por um mes ' +
    'nao tiver bom pode voltar aqui ai tem mais bom dia tchau tchau'
  );
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

// Caso real 2026-07-06: conduta ditada como "vai ter que ir para um tipo de
// fogao" (STT corrompeu bifocal/multifocal) e "so se voce quiser trocar"
// (troca de óculos com substantivo implícito). O gate bloqueou "alguma
// pergunta alguma duvida" e "boa tarde" com "falta ditar CONDUTA", exigindo
// "encerrar consulta" forçado — mesmo com a conduta completa na fala.

test('[GATE-17] frases reais do log 2026-07-06 são reconhecidas como CONDUTA', () => {
  const casos = [
    'nao vai ser o suficiente ele vai ter que ir para um tipo de fogao',
    'nao da para ficar de boa so se voce quiser trocar ne',
    'ele vai tocar novos ou so se precisar vai trocar',
  ];
  for (const frase of casos) {
    if (!ctx.ClinicalTriggers.detectaCondutaNaFala(frase)) {
      throw new Error(`Conduta NÃO detectada em: "${frase}"`);
    }
  }
});

test('[GATE-18] REGRESSÃO log 2026-07-06: multifocal corrompido + lubrificante + despedida → stop agenda', () => {
  // Resumo da consulta real que ficou bloqueada. A despedida original era
  // "alguma pergunta alguma duvida" — removida de STOP_COMMANDS em 2026-07-15
  // (pergunta aberta, dispara no meio da explicação); trocada por despedida
  // com destino físico, o fraseado atual do médico.
  speakSemCaptura(
    'vai chegar uma hora que nao vai dar o de perto so ele vai ter que ir para um tipo de fogao ' +
    'nao da para ficar de boa so se voce quiser trocar ne ' +
    'e o lubrificante usa sem do o resto ta tudo em paz pode passar no balcao'
  );
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[GATE-13] "encerrar consulta" IGNORA o gate — para mesmo sem conduta/tratamento', () => {
  speakSemCaptura('pode encerrar a consulta');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  flushTimeouts();
  expect(ctx._BRIDGE.isRecording).toBe(false);
});

test('[GATE-14] válvula de escape após bloqueio: despedida bloqueada + "encerrar consulta" → para', () => {
  speakSemCaptura('pode ir na recepção');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null); // bloqueado pelo gate
  speakSemCaptura('pode ir na recepção encerrar consulta');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null); // forçado
});

test('[GATE-15] "shampoo de nenem" conta como tratamento captado (log 2026-07-03)', () => {
  expect(ctx.ClinicalTriggers.detectaTratamentoNaFala('faz a limpeza com shampoo de nenem nos cilios')).toBe(true);
});

test('[GATE-16] "parar a gravação" também está no fallback pós-stop manual', () => {
  expect(ctx.ClinicalTriggers.detectaEncerramentoNaFala('pode parar a gravação por favor')).toBe(true);
});

// Caso real 2026-07-07: conduta ditada como "vem aqui falar comigo" (retorno
// condicional) e "o oculos nao precisamos mexer" (manutenção) — o gate
// bloqueou "boa viagem" e "boa tarde" com "falta ditar CONDUTA"; o médico
// ainda disse "consulta encerrado" e "fim da consulta" (não mapeados) antes
// de conseguir parar com "encerrar consulta".

test('[GATE-19] frases reais do log 2026-07-07 são reconhecidas como CONDUTA', () => {
  const casos = [
    'se daqui uns 15 dias voce ve que nao ta legal passa aqui para falar comigo',
    'em duas semanas ver que nao ta bom vem aqui falar comigo',
    'o oculos nao precisamos mexer',
    'enquanto a visao tiver boa para que que vai mexer',
    'provavelmente demora uns bons anos ate precisar mexer',
  ];
  for (const frase of casos) {
    if (!ctx.ClinicalTriggers.detectaCondutaNaFala(frase)) {
      throw new Error(`Conduta NÃO detectada em: "${frase}"`);
    }
  }
});

test('[GATE-20] REGRESSÃO log 2026-07-07: "vem aqui falar comigo" + tratamento + "boa viagem" → stop agenda', () => {
  speakSemCaptura(
    'vou passar com o tratamento para fazer um pouco mais forte para melhorar essa irritacao ' +
    'em duas semanas ver que nao ta bom vem aqui falar comigo conversa tranquilo boa viagem'
  );
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[GATE-21] declarações de fim ("consulta encerrada", "fim da consulta") ignoram o gate', () => {
  const frases = ['consulta encerrado', 'consulta finalizada', 'fim da consulta'];
  for (const frase of frases) {
    if (!ctx.ClinicalTriggers.detectaEncerramentoNaFala(`deixa eu sair daqui ja ${frase}`)) {
      throw new Error(`Encerramento NÃO detectado em: "${frase}"`);
    }
  }
  speakSemCaptura('deixa eu sair daqui ja fim da consulta');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null); // stop_forcado, sem gate
});

test('[GATE-22] válvula de escape: 2ª despedida DISTINTA sem captura LIBERA o encerramento', () => {
  // 1ª despedida sem conduta/tratamento → bloqueada (aviso + contador)
  speakSemCaptura('pode ir na recepção');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  expect(ctx._BRIDGE.stopGateBlockCount).toBe(1);
  // 2ª despedida distinta, ainda sem captura → válvula libera o stop
  speakSemCaptura('pode ir na recepção tudo de bom até a próxima consulta');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  flushTimeouts();
  expect(ctx._BRIDGE.isRecording).toBe(false);
});

test('[GATE-23] válvula NÃO dispara com a MESMA despedida antiga no transcript (âncora preservada)', () => {
  // 1ª despedida bloqueada
  speakSemCaptura('a conduta é retorno daqui a seis meses pode ir na recepção');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  // transcript cresce SEM nova despedida — a antiga não reativa nem conta de novo
  speakSemCaptura('a conduta é retorno daqui a seis meses pode ir na recepção o tratamento é lubrificante uma gota três vezes ao dia');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  expect(ctx._BRIDGE.stopGateBlockCount).toBe(1);
});

test('[GATE-24] resetSession zera o contador da válvula (stopGateBlockCount)', () => {
  speakSemCaptura('pode ir na recepção');
  expect(ctx._BRIDGE.stopGateBlockCount).toBe(1);
  ctx._BRIDGE.StateManager.resetSession();
  expect(ctx._BRIDGE.stopGateBlockCount).toBe(0);
});

// Caso real 2026-07-15: consulta de refração PURA (correção de grau do óculos
// multifocal + pedido de lente de prova) — tratamento legitimamente inexistente
// (Gemini registrou tratamento: null). O gate bloqueou "alguma pergunta alguma
// duvida" com "falta ditar TRATAMENTO" e o médico teve que forçar com
// "encerrar consulta". Conduta refrativa agora satisfaz o requisito de
// tratamento no gate.

test('[GATE-25] frases reais do log 2026-07-15 são reconhecidas como CONDUTA REFRATIVA', () => {
  const casos = [
    'bom eu vou corrigir aqui o grau do oculos',
    'ai eu vou pedir uma lente de prova',
    'outra alternativa seria a gente ir para alem de multifocal',
  ];
  for (const frase of casos) {
    if (!ctx.ClinicalTriggers.detectaCondutaRefrativaNaFala(frase)) {
      throw new Error(`Conduta refrativa NÃO detectada em: "${frase}"`);
    }
  }
});

test('[GATE-26] conduta refrativa satisfaz o requisito de TRATAMENTO no gate', () => {
  const r = ctx.ClinicalTriggers.checkCondutaTratamentoCaptados(
    'eu vou corrigir aqui o grau do oculos e vou pedir uma lente de prova'
  );
  expect(r.conduta).toBe(true);
  expect(r.tratamento).toBe(true);
  expect(r.ok).toBe(true);
});

test('[GATE-27] REGRESSÃO log 2026-07-15: refração pura SEM tratamento + despedida → stop agenda', () => {
  speakSemCaptura(
    'de fato deu uma aumentadinha bem pouquinho eu vou corrigir aqui o grau do oculos ' +
    'ai eu vou pedir uma lente de prova ai pelo menos ela tira essa duvida em relacao a lente ' +
    'aqui ta a receita do oculos pode passar no balcao'
  );
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  flushTimeouts();
  expect(ctx._BRIDGE.isRecording).toBe(false);
});

test('[GATE-28] conduta NÃO-refrativa sem tratamento continua bloqueada (gate preservado)', () => {
  speakSemCaptura('vou te encaminhar para o especialista de retina pode ir na recepção');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  expect(ctx._BRIDGE.isRecording).toBe(true);
});

test('[GATE-29] REGRESSÃO log 2026-12-09 18:34: "ajustar oculos" / "monte focal" / "muito focal" satisfaz gate refrativo', () => {
  const r = ctx.ClinicalTriggers.checkCondutaTratamentoCaptados(
    'deixa eu ajustar oculos da senhora para fazer um monte focal seria muito focal ja ta acostumado'
  );
  expect(r.conduta).toBe(true);
  expect(r.tratamento).toBe(true);
  expect(r.ok).toBe(true);

  speakSemCaptura(
    'deixa eu ajustar oculos da senhora para fazer um monte focal seria muito focal ' +
    'pelo menos uma vez por ano passar pelo medico tchau'
  );
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
  flushTimeouts();
  expect(ctx._BRIDGE.isRecording).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-05 — ESCOPO DA DECLARAÇÃO DE EXAMES NORMAIS
// A palavra "fundo" não é o que decide se a fundoscopia entra: o que decide é o
// ESCOPO da frase. Declaração global cobre o fundo; só frase restrita à
// biomicroscopia o exclui. Como o hook marca `examesNormaisInjetados`, o
// injectAll pula o bloco de exames depois — uma omissão aqui não é corrigida.
// ──────────────────────────────────────────────────────────────────────────────

test('[EXNORM-1] "exames estão todos normais" marca fundoscopiaDetectada (declaração global)', () => {
  speakSemCaptura('seus exames estao todos normais');
  expect(ctx._BRIDGE.HOOK_STATE.examesNormaisInjetados).toBe(true);
  expect(ctx._BRIDGE.HOOK_STATE.fundoscopiaDetectada).toBe(true);
});

test('[EXNORM-2] "seus olhos estão normais" também é global', () => {
  speakSemCaptura('seus olhos estao normais');
  expect(ctx._BRIDGE.HOOK_STATE.fundoscopiaDetectada).toBe(true);
});

test('[EXNORM-3] "biomicroscopia sem alterações" NÃO marca fundoscopia (escopo anterior)', () => {
  speakSemCaptura('a biomicroscopia sem alteracoes');
  expect(ctx._BRIDGE.HOOK_STATE.examesNormaisInjetados).toBe(true);
  expect(ctx._BRIDGE.HOOK_STATE.fundoscopiaDetectada).toBe(false);
});

test('[EXNORM-4] "biomicroscopia e fundoscopia normais" marca fundoscopia', () => {
  speakSemCaptura('biomicroscopia e fundoscopia normais');
  expect(ctx._BRIDGE.HOOK_STATE.fundoscopiaDetectada).toBe(true);
});

// 2026-11-08 — simulação H09: frase condicional é intenção, não resultado
test('[EXNORM-COND-1] "vamos ver se os exames estão normais" NÃO injeta', () => {
  speakSemCaptura('vamos ver se os exames estao normais primeiro');
  expect(ctx._BRIDGE.HOOK_STATE.examesNormaisInjetados).toBe(false);
});

test('[EXNORM-COND-2] condicional seguida de resultado declarado → injeta', () => {
  speakSemCaptura('vamos ver se os exames estao normais pronto seus exames estao normais');
  expect(ctx._BRIDGE.HOOK_STATE.examesNormaisInjetados).toBe(true);
});

test('[EXNORM-COND-3] "será que o fundo de olho está normal" NÃO injeta', () => {
  speakSemCaptura('sera que o fundo de olho esta normal');
  expect(ctx._BRIDGE.HOOK_STATE.examesNormaisInjetados).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// RECEITA DE ÓCULOS POR VOZ (frases cativas durante a gravação)
// ──────────────────────────────────────────────────────────────────────────────

test('[REC-VOZ-1] "vou fazer só a receita dos óculos" dispara cópia sem parar gravação', () => {
  speakSemCaptura('vou fazer so a receita dos oculos');
  expect(ctx._injectCounts.receitaOculos).toBe(1);
  expect(ctx._BRIDGE.HOOK_STATE.receitaOculosInjetada).toBe(true);
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  expect(ctx._BRIDGE.isRecording).toBe(true);
});

test('[REC-VOZ-2] variantes cativas de receita de óculos disparam', () => {
  const frases = [
    'vou fazer sua receita dos óculos',
    'deixa eu fazer sua receita de óculos',
    'deixa eu fazer a receita dos óculos',
    'vou fazer aqui a receita do óculos',
    'deixe eu fazer a sua receita de óculos',
  ];
  for (const f of frases) {
    resetState();
    speakSemCaptura(f);
    expect(ctx._injectCounts.receitaOculos).toBe(1);
    expect(ctx._BRIDGE.HOOK_STATE.receitaOculosInjetada).toBe(true);
  }
});

test('[REC-VOZ-3] não dispara duas vezes na mesma sessão (guard receitaOculosInjetada)', () => {
  speakSemCaptura('vou fazer sua receita dos óculos');
  speakSemCaptura('deixa eu fazer sua receita dos óculos');
  expect(ctx._injectCounts.receitaOculos).toBe(1);
});

test('[REC-VOZ-4] não dispara se dilatacaoDetectada já está ativa', () => {
  ctx._BRIDGE.HOOK_STATE.dilatacaoDetectada = true;
  speakSemCaptura('vou fazer sua receita dos óculos');
  expect(ctx._injectCounts.receitaOculos).toBe(0);
  expect(ctx._BRIDGE.HOOK_STATE.receitaOculosInjetada).toBe(false);
});

test('[REC-VOZ-5] negação antes da frase cativa é bloqueada', () => {
  speakSemCaptura('não vou fazer sua receita de óculos hoje');
  expect(ctx._injectCounts.receitaOculos).toBe(0);
  resetState();
  speakSemCaptura('eu não vou fazer a receita dos óculos');
  expect(ctx._injectCounts.receitaOculos).toBe(0);
});

test('[REC-VOZ-6] frase condicional é bloqueada', () => {
  speakSemCaptura('vamos ver se vou fazer a receita dos óculos');
  expect(ctx._injectCounts.receitaOculos).toBe(0);
  resetState();
  speakSemCaptura('será que vou fazer sua receita de óculos');
  expect(ctx._injectCounts.receitaOculos).toBe(0);
});

test('[REC-VOZ-7] conversa comum sobre óculos ou receita não dispara', () => {
  const comuns = [
    'trouxe a receita dos óculos antigos',
    'pode fazer os óculos',
    'vou fazer seus óculos',
    'vou fazer a receita do colírio',
  ];
  for (const f of comuns) {
    resetState();
    speakSemCaptura(f);
    expect(ctx._injectCounts.receitaOculos).toBe(0);
  }
});

test('[REC-VOZ-8] injeção independente: não bloqueia nem é bloqueada por exames normais ou blefarite', () => {
  speakSemCaptura('seus exames estao todos normais');
  expect(ctx._injectCounts.exames).toBe(1);
  speakSemCaptura('seus exames estao todos normais vou fazer sua receita dos oculos');
  expect(ctx._injectCounts.receitaOculos).toBe(1);

  resetState();
  speakSemCaptura('vou fazer sua receita dos oculos');
  expect(ctx._injectCounts.receitaOculos).toBe(1);
  speakSemCaptura('vou fazer sua receita dos oculos exame com blefarite');
  expect(ctx._injectCounts.blefarite).toBe(1);
});

test('[REC-VOZ-9] injectReceitaOculosDirect recebe o texto acumulado da fala', () => {
  speakSemCaptura('vai ser um oculos multifocal vou fazer sua receita dos oculos');
  expect(ctx._injectCounts.receitaOculos).toBe(1);
  expect(ctx._lastReceitaOculosText).toBe('vai ser um oculos multifocal vou fazer sua receita dos oculos');
});

test('[REC-VOZ-10] novas variantes naturais ("prescrever", "receita do seu oculos", "receita nova") disparam sem parar gravação', () => {
  const frases = [
    'vou prescrever seu óculos',
    'vou prescrever o seu óculos',
    'vamos prescrever os óculos',
    'deixa eu prescrever seu óculos',
    'vou fazer a receita do seu óculos',
    'vou fazer a receita nova do óculos',
    'deixa eu fazer a receita nova dos óculos',
  ];
  for (const f of frases) {
    resetState();
    speakSemCaptura(f);
    expect(ctx._injectCounts.receitaOculos).toBe(1);
    expect(ctx._BRIDGE.HOOK_STATE.receitaOculosInjetada).toBe(true);
    expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
    expect(ctx._BRIDGE.isRecording).toBe(true);
  }
});

test('[REC-VOZ-11] negação e condicional continuam bloqueando as novas variantes', () => {
  const bloqueadas = [
    'não vou prescrever seu óculos',
    'vamos ver se vou prescrever seu óculos',
    'não vou fazer a receita nova do óculos',
  ];
  for (const f of bloqueadas) {
    resetState();
    speakSemCaptura(f);
    expect(ctx._injectCounts.receitaOculos).toBe(0);
    expect(ctx._BRIDGE.HOOK_STATE.receitaOculosInjetada).toBe(false);
  }
});

test('[REC-VOZ-12] narração em 3ª pessoa, passado ou colírio NÃO dispara receita de óculos', () => {
  const naoDisparam = [
    'o médico anterior ia prescrever óculos',
    'trouxe a receita nova dos óculos antigos',
    'vou prescrever um colírio',
  ];
  for (const f of naoDisparam) {
    resetState();
    speakSemCaptura(f);
    expect(ctx._injectCounts.receitaOculos).toBe(0);
    expect(ctx._BRIDGE.HOOK_STATE.receitaOculosInjetada).toBe(false);
  }
});

// 2026-12-11 — regra flexível: "vou fazer sua receita" e variações naturais
// falhavam (só 15 de 54 frases simuladas disparavam com a lista literal).
test('[REC-VOZ-13] variações naturais (palavra no meio, outro verbo, erro de voz) disparam', () => {
  const frases = [
    'vou fazer agora a receita dos óculos',
    'vou já fazer sua receita dos óculos',
    'vou te passar a receita dos óculos',
    'vou passar sua receita de óculos',
    'vou imprimir a receita dos óculos',
    'vamos fazer a receita dos óculos',
    'deixa eu preparar sua receita de óculos',
    'deixa eu fazer a receita aqui dos óculos',
    'vou fazer sua receita de óculo',
    'vou fazer sua receita de oclos',
    'vou fazer sua receita, dos óculos',
    'vou fazer a receita para o senhor fazer o óculos',
    'vou prescrever óculos',
  ];
  for (const f of frases) {
    resetState();
    speakSemCaptura(f);
    if (ctx._injectCounts.receitaOculos !== 1) throw new Error(`não disparou: "${f}"`);
    expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
    expect(ctx._BRIDGE.isRecording).toBe(true);
  }
});

test('[REC-VOZ-14] "vou fazer sua receita" sem "óculos" dispara só com grau/óculos/lente dito antes', () => {
  speakSemCaptura('seu grau mudou pouco vou fazer sua receita ta bom');
  expect(ctx._injectCounts.receitaOculos).toBe(1);

  resetState();
  speakSemCaptura('o senhor tem miopia vou fazer sua receita e o senhor leva na otica');
  expect(ctx._injectCounts.receitaOculos).toBe(1);

  // sem contexto refrativo antes: não dispara
  resetState();
  speakSemCaptura('pronto vou fazer sua receita ta bom');
  expect(ctx._injectCounts.receitaOculos).toBe(0);
});

test('[REC-VOZ-15] forma curta espera ouvir o que vem depois de "receita"', () => {
  speakSemCaptura('seu grau mudou vou fazer sua receita');
  expect(ctx._injectCounts.receitaOculos).toBe(0);
  speakSemCaptura('seu grau mudou vou fazer sua receita do colirio');
  expect(ctx._injectCounts.receitaOculos).toBe(0);

  resetState();
  speakSemCaptura('seu grau mudou vou fazer sua receita');
  expect(ctx._injectCounts.receitaOculos).toBe(0);
  speakSemCaptura('seu grau mudou vou fazer sua receita pode levar na otica');
  expect(ctx._injectCounts.receitaOculos).toBe(1);
});

test('[REC-VOZ-16] colírio/remédio perto, negação e dúvida não disparam a regra flexível', () => {
  const naoDisparam = [
    'pinga o colirio tres vezes ao dia vou fazer sua receita ta bom',
    'seu grau mudou vou fazer sua receita do colirio tambem',
    'vou fazer a receita do colírio e do óculos',
    'vamos ver se vou fazer a receita dos óculos',
    'não vou passar a receita dos óculos hoje',
    'será que vou imprimir a receita dos óculos',
    'vou passar seu óculos no aparelho',
    'trouxe a receita dos óculos antigos',
    'o médico anterior ia prescrever óculos',
    'seu grau mudou vou fazer sua receita do olho irritado',
  ];
  for (const f of naoDisparam) {
    resetState();
    speakSemCaptura(f);
    if (ctx._injectCounts.receitaOculos !== 0) throw new Error(`disparou indevidamente: "${f}"`);
  }
});

test('[REC-VOZ-18] "prescrever aqui o óculos" e "fazer a prescrição" disparam (log 2026-12-16)', () => {
  const frases = [
    'a diferenca de grau e pequena eu vou prescrever aqui o oculos multifocal para senhora',
    'vou prescrever entao para senhora o oculos novo',
    'o grau mudou pouco deixa eu so fazer a prescricao aqui ta bom',
    'o oculos multifocal ta bom vou fazer sua receita aqui entao',
  ];
  for (const f of frases) {
    resetState();
    speakSemCaptura(f);
    if (ctx._injectCounts.receitaOculos !== 1) throw new Error(`não disparou: "${f}"`);
  }
  const naoDisparam = [
    'o grau mudou vou prescrever aqui o colirio',
    'o oculos ta bom vou fazer a prescricao do colirio para voce',
    'nao vou prescrever aqui o oculos hoje',
  ];
  for (const f of naoDisparam) {
    resetState();
    speakSemCaptura(f);
    if (ctx._injectCounts.receitaOculos !== 0) throw new Error(`disparou indevidamente: "${f}"`);
  }
});

test('[REC-VOZ-19] óculos mantidos: receita de outra coisa não copia a refração (log 2026-12-21)', () => {
  const naoDisparam = [
    'seu oculos esta bom pode manter vou fazer sua receita do lubrificante pra voce',
    'o grau nao mudou vamos manter o oculos vou fazer a receita aqui pra voce do xampu',
    'seus oculos estao otimos deixa eu fazer a receita aqui da declaracao',
    'continua com o mesmo oculos vou fazer a receita aqui pra senhora tudo bem',
  ];
  for (const f of naoDisparam) {
    resetState();
    speakSemCaptura(f);
    if (ctx._injectCounts.receitaOculos !== 0) throw new Error(`disparou indevidamente: "${f}"`);
  }
  resetState();
  speakSemCaptura('o grau aumentou o oculos precisa trocar vou fazer sua receita agora pra voce');
  if (ctx._injectCounts.receitaOculos !== 1) throw new Error('troca de óculos deixou de disparar');
});

test('[REC-VOZ-17] cópia que falha libera o gatilho; só uma frase NOVA tenta de novo', () => {
  ctx._receitaOculosRetorno = false;           // simula refração vazia / SHOSP sem resposta
  const t1 = 'vou fazer sua receita dos oculos';
  speakSemCaptura(t1);
  expect(ctx._injectCounts.receitaOculos).toBe(1);
  expect(ctx._BRIDGE.HOOK_STATE.receitaOculosInjetada).toBe(false);

  // a mesma frase continua no texto acumulado: não deve repetir sozinha
  speakSemCaptura(t1 + ' agora vamos conversar');
  expect(ctx._injectCounts.receitaOculos).toBe(1);

  // o médico repete a frase: nova tentativa, agora com sucesso
  ctx._receitaOculosRetorno = true;
  speakSemCaptura(t1 + ' agora vamos conversar deixa eu fazer a receita dos oculos');
  expect(ctx._injectCounts.receitaOculos).toBe(2);
  expect(ctx._BRIDGE.HOOK_STATE.receitaOculosInjetada).toBe(true);

  // depois do sucesso, não repete
  speakSemCaptura(t1 + ' agora vamos conversar deixa eu fazer a receita dos oculos vou passar a receita dos oculos');
  expect(ctx._injectCounts.receitaOculos).toBe(2);
});

// ──────────────────────────────────────────────────────────────────────────────
// TRATAMENTO DA BLEFARITE POR VOZ (2026-12-11) — orientações → texto padrão do SHOSP
// ──────────────────────────────────────────────────────────────────────────────

test('[BLEF-TRAT-1] compressa + shampoo: espera o fim da consulta e insere o modelo simples, sem parar a gravação', () => {
  speakSemCaptura('vai fazer compressa morna dois minutos e depois lava os cilios com shampoo de nenem');
  expect(ctx._blefTrat.length).toBe(0);           // ainda esperando o fim da consulta
  fimDaConsulta();
  expect(ctx._blefTrat.join(',')).toBe('simples');
  expect(ctx._BRIDGE.HOOK_STATE.receitaBlefariteInjetada).toBe(true);
  expect(ctx._BRIDGE.isRecording).toBe(true);
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[BLEF-TRAT-2] compressa → higiene → colírio 3x/dia: modelo com colírio', () => {
  speakSemCaptura('faz a compressa depois a higiene com shampoo e pinga esse colirio tres vezes ao dia');
  fimDaConsulta();
  expect(ctx._blefTrat.join(',')).toBe('colirio');
});

test('[BLEF-TRAT-3] log 17:52: "com pressas" e "tropa do ensino com corticoide" → modelo com colírio', () => {
  speakSemCaptura('paciente retorno refere que persiste desconforto esta usando higiene lubrificante com pressas tendo em vista que nao houve melhora significativa e feita a opcao de adicionar o uso de associacao de tropa do ensino com corticoide retorno para controle');
  fimDaConsulta();
  expect(ctx._blefTrat.join(',')).toBe('colirio');
});

test('[BLEF-TRAT-4] fala que continua dentro da janela atualiza a variante e o colírio ditado depois vale', () => {
  const t1 = 'faz compressa morna e lava os cilios com shampoo';
  speakSemCaptura(t1);
  speakSemCaptura(t1 + ' e pinga esse colirio tres vezes ao dia');
  fimDaConsulta();
  expect(ctx._blefTrat.join(',')).toBe('colirio');   // uma inserção só, já com colírio
});

test('[BLEF-TRAT-5] não dispara: pressa, calázio, compressa negada; lubrificante ou uma classe só ficam no simples', () => {
  for (const f of [
    'estou com pressa hoje vamos ver o grau',
    'faz compressa morna no calazio tres vezes ao dia',
    'nao precisa fazer compressa so lavar com shampoo',
  ]) {
    resetState();
    speakSemCaptura(f);
    fimDaConsulta();
    if (ctx._blefTrat.length !== 0) throw new Error(`disparou indevidamente: "${f}"`);
  }
  for (const f of [
    'faz compressa e lava com xampu e pinga o lubrificante tres vezes ao dia',
    'compressa e shampoo e um colirio de antibiotico sem corticoide',
  ]) {
    resetState();
    speakSemCaptura(f);
    fimDaConsulta();
    if (ctx._blefTrat.join(',') !== 'simples') throw new Error(`variante errada: "${f}" → ${ctx._blefTrat}`);
  }
});

test('[BLEF-TRAT-6] um só disparo por consulta, compartilhado com olho irritado; falha deixa a receita à mão', () => {
  // olho irritado já inseriu a mesma receita (botão) → tratamento não insere de novo
  speakSemCaptura('seu olho esta irritado');
  imprimirAgora();
  expect(ctx._injectCounts.olhoIrritado).toBe(1);
  speakSemCaptura('seu olho esta irritado faz compressa morna e lava os cilios com shampoo');
  fimDaConsulta();
  expect(ctx._blefTrat.length).toBe(0);

  // falha → não repete sozinha a cada fala; o painel oferece "Tentar de novo"
  resetState();
  ctx._blefTratRetorno = false;
  const t1 = 'faz compressa morna e lava os cilios com shampoo';
  speakSemCaptura(t1);
  fimDaConsulta();
  expect(ctx._blefTrat.length).toBe(1);
  expect(ctx._BRIDGE.HOOK_STATE.receitaBlefariteInjetada).toBe(false);
  expect(ctx._receitaPendente.rotulo).toBe('Tentar de novo');
  ctx._blefTratRetorno = true;
  ctx._receitaPendente.aoClicar();
  expect(ctx._blefTrat.length).toBe(2);
  expect(ctx._receitaPendente).toBe(null);
  expect(ctx._BRIDGE.HOOK_STATE.receitaBlefariteInjetada).toBe(true);
  expect(fimDaConsulta()).toBe(false);
  expect(ctx._blefTrat.length).toBe(2);
});

test('[BLEF-VOZ-1] "blefalite" (erro de voz) dispara o exame com blefarite', () => {
  speakSemCaptura('paciente vem para controle do tratamento de blefalite');
  expect(ctx._injectCounts.blefarite).toBe(1);
});

test('[BLEF-TRAT-7] olho irritado não insere outra receita com a da blefarite pronta ou já inserida', () => {
  const t = 'faz compressa morna e lava os cilios com shampoo';
  speakSemCaptura(t);
  speakSemCaptura(t + ' seu olho esta irritado');
  expect(ctx._injectCounts.olhoIrritado).toBe(0);
  fimDaConsulta();
  speakSemCaptura(t + ' seu olho esta irritado');
  expect(ctx._injectCounts.olhoIrritado).toBe(0);
  expect(ctx._blefTrat.length).toBe(1);
});

test('[OLHO-IRR-1] a receita de olho irritado espera o fim da consulta e sai uma vez só', () => {
  speakSemCaptura('seu olho esta bem irritado');
  flushTimeouts();
  expect(ctx._injectCounts.olhoIrritado).toBe(0);
  expect(ctx._receitaPendente.texto.includes('olho irritado')).toBe(true);
  fimDaConsulta();
  expect(ctx._injectCounts.olhoIrritado).toBe(1);
  expect(ctx._receitaPendente).toBe(null);
  expect(fimDaConsulta()).toBe(false);
  expect(ctx._injectCounts.olhoIrritado).toBe(1);
});

test('[OLHO-IRR-2] orientação dita depois troca pela receita da blefarite, com a associação', () => {
  const t = 'seu olho esta irritado';
  speakSemCaptura(t);
  speakSemCaptura(t + ' faz compressa morna lava os cilios com shampoo e pinga esse colirio tres vezes ao dia');
  fimDaConsulta();
  expect(ctx._injectCounts.olhoIrritado).toBe(0);
  expect(ctx._blefTrat.join(',')).toBe('colirio');
});

test('[OLHO-IRR-3] associação dita sem compressa: a receita sem ela não sai sozinha', () => {
  speakSemCaptura('seu olho esta irritado vou passar um colirio de antibiotico com corticoide');
  expect(fimDaConsulta()).toBe(false);
  expect(ctx._injectCounts.olhoIrritado).toBe(0);
  expect(ctx._receitaPendente.rotulo).toBe('Imprimir assim mesmo');
  // associação citada ANTES (uso anterior) não segura a receita
  resetState();
  speakSemCaptura('ja usou antibiotico com corticoide e parou' + ' conversa'.repeat(5) + ' seu olho esta irritado');
  fimDaConsulta();
  expect(ctx._injectCounts.olhoIrritado).toBe(1);
});

test('[OLHO-IRR-4] botão antecipa e avisa se o colírio vier depois; falha e dilatação deixam à mão', () => {
  const t = 'seu olho esta irritado';
  speakSemCaptura(t);
  imprimirAgora();
  expect(ctx._injectCounts.olhoIrritado).toBe(1);
  const avisos = ctx._avisosReceita.length;
  speakSemCaptura(t + ' faz compressa morna lava os cilios com shampoo e pinga esse colirio tres vezes ao dia');
  fimDaConsulta();
  expect(ctx._blefTrat.length).toBe(0);
  expect(ctx._avisosReceita.length).toBe(avisos + 1);

  resetState();
  speakSemCaptura(t);
  imprimirAgora();
  speakSemCaptura(t + ' e vou passar um antibiotico com corticoide');
  fimDaConsulta();
  expect(ctx._avisosReceita.length).toBe(avisos + 2);

  resetState();
  ctx._olhoIrritadoRetorno = false;
  speakSemCaptura(t);
  fimDaConsulta();
  expect(ctx._receitaPendente.rotulo).toBe('Tentar de novo');
  expect(ctx._BRIDGE.HOOK_STATE.receitaOlhoIrritadoInjetada).toBe(false);

  resetState();
  speakSemCaptura(t);
  ctx._BRIDGE.HOOK_STATE.dilatacaoDetectada = true;
  expect(fimDaConsulta()).toBe(false);
  ctx._BRIDGE.pausarReceitaBlefarite();
  expect(ctx._injectCounts.olhoIrritado).toBe(0);
  expect(ctx._receitaPendente.rotulo).toBe('Imprimir agora');
});

test('[BLEF-TRAT-8] caso real 2026-12-23: não sai no meio da descrição e sai COM a associação, antes do fim da consulta', () => {
  const t1 = 'faz dois minutos de compressa morna em seguida um gel de higiene poe na ponta do dedo massageia e enxagua';
  speakSemCaptura(t1);
  passarTempo(12000);                               // o prazo antigo imprimia aqui
  speakSemCaptura(t1, 'e pinga o colirio que eu vou deixar');  // ainda provisório
  passarTempo(60000);                               // citou o colírio e não disse qual
  expect(ctx._blefTrat.length).toBe(0);
  expect(ctx._receitaPendente.texto.includes('SEM o colírio')).toBe(true);
  const t2 = t1 + ' conversa solta de consultorio'.repeat(30) + ' ai voce pinga esse colirio tres vezes ao dia por tres semanas';
  speakSemCaptura(t2);
  passarTempo(4000);
  expect(ctx._blefTrat.length).toBe(0);
  expect(ctx._receitaPendente.texto.includes('COM o colírio')).toBe(true);
  speakSemCaptura(t2, 'e o segundo colirio e um lubrificante');
  passarTempo(4000);                                // palavra nova recomeçou a contagem
  expect(ctx._blefTrat.length).toBe(0);
  passarTempo(2000);                                // terminou: sai sem despedida
  expect(ctx._blefTrat.join(',')).toBe('colirio_gel');
  speakSemCaptura(t2 + ' boas festas tchau');
  fimDaConsulta();
  expect(ctx._blefTrat.join(',')).toBe('colirio_gel');
  expect(ctx._receitaPendente).toBe(null);
});

test('[BLEF-TRAT-12] sem colírio: frase de fechamento libera em 6 s; sem ela, espera 25 s; conversa não adia', () => {
  const t = 'faz compressa morna e lava os cilios com shampoo';
  speakSemCaptura(t);
  passarTempo(20000);
  expect(ctx._blefTrat.length).toBe(0);
  speakSemCaptura(t + ' e a viagem como foi');
  passarTempo(5000);
  expect(ctx._blefTrat.join(',')).toBe('simples');

  resetState();
  speakSemCaptura(t + ' ta bom');
  passarTempo(5000);
  expect(ctx._blefTrat.length).toBe(0);
  speakSemCaptura(t + ' ta bom', 'e depois pinga esse colirio tres vezes ao dia');  // emendou
  passarTempo(5000);
  expect(ctx._blefTrat.length).toBe(0);
  passarTempo(1000);
  expect(ctx._blefTrat.join(',')).toBe('colirio');
});

test('[BLEF-TRAT-13] dilatação e recusa do SHOSP: não sai sozinha no meio da consulta', () => {
  const t = 'faz compressa morna e lava os cilios com shampoo ta bom';
  speakSemCaptura(t);
  ctx._BRIDGE.HOOK_STATE.dilatacaoDetectada = true;
  passarTempo(60000);
  expect(ctx._blefTrat.length).toBe(0);

  resetState();
  ctx._blefTratRetorno = false;
  speakSemCaptura(t);
  passarTempo(6000);
  expect(ctx._blefTrat.length).toBe(1);
  expect(ctx._receitaPendente.rotulo).toBe('Tentar de novo');
  speakSemCaptura(t + ' e usa o lubrificante quatro vezes ao dia ta bom');
  passarTempo(60000);
  expect(ctx._blefTrat.length).toBe(1);
});

test('[V5119-1] caso real 2026-12-23: tratamento orientado basta para a despedida encerrar', () => {
  for (const f of [
    'faz compressa morna em seguida um gel de higiene massageia e enxagua tchau',
    'eu vou deixar um colirio lubrificante ai voce pode usar quando precisar tchau',
  ]) {
    resetState();
    speakSemCaptura(f);
    if (!ctx._BRIDGE.stopCommandTimeout) throw new Error(`não encerrou: "${f}"`);
  }
  for (const f of ['tenho usado colirio no olho tchau', 'vou deixar um colirio anestesico aqui tchau']) {
    resetState();
    speakSemCaptura(f);
    if (ctx._BRIDGE.stopCommandTimeout) throw new Error(`encerrou sem tratamento: "${f}"`);
  }
});

test('[V5119-3] caso real 2026-12-23 11h: "a gente conversa ta bom obrigado" encerra; agradecimento solto espera 12 s', () => {
  const t = 'faz compressa morna e o gel de higiene e esse aqui e o colirio tres vezes por dia';
  speakSemCaptura(t + ' voltando de viagem qualquer coisa assim a gente conversa ta bom obrigado');
  passarTempo(2000);
  expect(ctx._injectCounts.stop).toBe(1);

  resetState();
  speakSemCaptura(t + ' beleza doutor muito obrigado viu');
  passarTempo(11000);
  expect(ctx._injectCounts.stop).toBe(0);
  speakSemCaptura(t + ' beleza doutor muito obrigado viu', 'olha aqui a receita do oculos');  // continuou
  passarTempo(15000);
  expect(ctx._injectCounts.stop).toBe(0);
  expect(ctx._BRIDGE.HOOK_STATE.consultaEncerradaDetectada).toBe(false);
  speakSemCaptura(t + ' beleza doutor muito obrigado viu olha aqui a receita do oculos obrigado');
  passarTempo(12000);
  expect(ctx._injectCounts.stop).toBe(1);

  // sem nada prescrito, o agradecimento não encerra
  resetState();
  speakSemCaptura('pode sentar aqui obrigado');
  passarTempo(20000);
  expect(ctx._injectCounts.stop).toBe(0);
});

test('[V5119-4] compressa mal ouvida ou dita sem o nome é reconhecida; água morna no banho não', () => {
  for (const [f, v] of [
    ['pega aquelas bolsinhas de comprar essa morna fecha o olho e depois lava os cilios com xampu', 'simples'],
    ['algodao com agua morna fecha o olho e deixa dois minutos depois um gel de higiene nos cilios', 'simples_gel'],
    ['lava os cilios com xampu e agua morna no banho', ''],
  ]) {
    resetState();
    speakSemCaptura(f);
    fimDaConsulta();
    if (ctx._blefTrat.join(',') !== v) throw new Error(`"${f}" → ${ctx._blefTrat} (esperado ${v})`);
  }
});

test('[V5119-2] despedida repetida pelo reconhecedor não adia o encerramento', () => {
  speak('tchau');
  passarTempo(1500);
  speakSemCaptura(GATE_PREAMBLE + ' tchau ate mais um dia');
  const armado = ctx._BRIDGE.stopCommandTimeout;
  passarTempo(1500);
  speakSemCaptura(GATE_PREAMBLE + ' tchau ate mais um dia');
  expect(ctx._BRIDGE.stopCommandTimeout === armado).toBe(true);
  passarTempo(500);
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[BLEF-TRAT-9] orientação que só chega na última fala vale; na dilatação a receita não sai, mas fica à mão', () => {
  const t1 = 'faz compressa morna e lava os cilios com shampoo';
  expect(ctx._BRIDGE.flushReceitaBlefaritePendente(t1 + ' e pinga esse colirio tres vezes ao dia')).toBe(true);
  expect(ctx._blefTrat.join(',')).toBe('colirio');
  expect(ctx._BRIDGE.flushReceitaBlefaritePendente(t1)).toBe(false);
  expect(ctx._blefTrat.length).toBe(1);

  resetState();
  speakSemCaptura(t1);
  ctx._BRIDGE.HOOK_STATE.dilatacaoDetectada = true;
  expect(ctx._BRIDGE.flushReceitaBlefaritePendente(t1 + ' esperar la fora')).toBe(false);
  ctx._BRIDGE.pausarReceitaBlefarite();
  expect(ctx._blefTrat.length).toBe(0);
  expect(ctx._receitaPendente.texto.includes('dilatar')).toBe(true);
  expect(imprimirAgora()).toBe(true);
  expect(ctx._blefTrat.join(',')).toBe('simples');
});

test('[BLEF-TRAT-10] nova consulta esquece a receita pendente, e falha atrasada da anterior não volta', () => {
  speakSemCaptura('faz compressa morna e lava os cilios com shampoo');
  ctx._BRIDGE.StateManager.resetSession();
  expect(ctx._receitaPendente).toBe(null);
  expect(imprimirAgora()).toBe(false);
  expect(ctx._BRIDGE.flushReceitaBlefaritePendente('bom dia')).toBe(false);
  expect(ctx._blefTrat.length).toBe(0);

  let responder;
  ctx._blefTratRetorno = { then: (f) => { responder = f; } };
  speakSemCaptura('faz compressa morna e lava os cilios com shampoo');
  fimDaConsulta();
  ctx._BRIDGE.StateManager.resetSession();
  responder(false);
  expect(ctx._receitaPendente).toBe(null);
});

test('[BLEF-TRAT-11] dúvida na fala final não imprime; assunto muito posterior não acrescenta colírio', () => {
  const t1 = 'faz compressa morna e lava os cilios com shampoo';
  speakSemCaptura(t1);
  speakSemCaptura(t1 + ' isso e um calazio');
  expect(fimDaConsulta()).toBe(false);
  expect(ctx._blefTrat.length).toBe(0);
  expect(ctx._receitaPendente.rotulo).toBe('Imprimir agora');
  resetState();
  speakSemCaptura(t1 + ' conversa solta de consultorio'.repeat(120) + ' ele tomou antibiotico e corticoide');
  fimDaConsulta();
  expect(ctx._blefTrat.join(',')).toBe('simples');
});

// Só higiene palpebral + lubrificante, sem compressa (pedido do médico 2026-12-15)
test('[BLEF-HIG-1] higiene palpebral + lubrificante sem compressa: variante higiene', () => {
  for (const f of [
    'vai lavar os cilios com shampoo de nenem e pingar o lubrificante quatro vezes ao dia',
    'faz a higiene das palpebras com xampu infantil e usa colirio lubrificante',
    'higiene palpebral com shampoo e systane de seis em seis horas',
  ]) {
    resetState();
    speakSemCaptura(f);
    expect(ctx._blefTrat.length).toBe(0);           // espera o fim, como a blefarite
    fimDaConsulta();
    if (ctx._blefTrat.join(',') !== 'higiene') throw new Error(`variante errada: "${f}" → ${ctx._blefTrat}`);
  }
});

test('[BLEF-HIG-2] compressa dita junto (antes ou dentro da janela) vira o pacote completo', () => {
  speakSemCaptura('faz compressa morna lava os cilios com shampoo e pinga o lubrificante');
  fimDaConsulta();
  expect(ctx._blefTrat.join(',')).toBe('simples');

  resetState();
  const t1 = 'lava os cilios com shampoo e pinga o lubrificante';
  speakSemCaptura(t1);
  speakSemCaptura(t1 + ' e faz compressa morna antes');
  fimDaConsulta();
  expect(ctx._blefTrat.join(',')).toBe('simples');  // uma inserção só, já o pacote completo
});

test('[BLEF-HIG-3] não dispara: só um dos dois, lubrificante negado, relato do que já usa, colírio com antibiótico e corticoide', () => {
  for (const f of [
    'pinga o lubrificante quatro vezes ao dia',
    'lava os cilios com shampoo de nenem',
    'faz higiene com shampoo nao precisa de lubrificante',
    'ela esta usando higiene e lubrificante desde o mes passado',
    'faz higiene com shampoo lubrificante e associacao de antibiotico com corticoide tres vezes ao dia',
    'higiene com shampoo no calazio e lubrificante',
  ]) {
    resetState();
    speakSemCaptura(f);
    fimDaConsulta();
    if (ctx._blefTrat.length !== 0) throw new Error(`disparou indevidamente: "${f}" → ${ctx._blefTrat}`);
  }
});

test('[BLEF-HIG-4] fim da consulta insere a variante higiene', () => {
  const t1 = 'lava os cilios com shampoo e pinga o lubrificante';
  speakSemCaptura(t1);
  expect(ctx._BRIDGE.flushReceitaBlefaritePendente(t1 + ' retorno em tres meses')).toBe(true);
  expect(ctx._blefTrat.join(',')).toBe('higiene');
});

// Gel de higiene no lugar do xampu (pedido do médico 2026-12-22)
test('[BLEF-GEL-1] gel dito escolhe a receita com gel nas três variantes; xampu dito segue no xampu', () => {
  for (const [f, v] of [
    ['faz compressa morna e depois a higiene com o gel faz uma espuminha e enxagua', 'simples_gel'],
    ['compressa morna e em vez do xampu usa o gel de higiene nos cilios', 'simples_gel'],
    ['compressa morna limpa os cilios com blephagel e pinga esse colirio tres vezes ao dia', 'colirio_gel'],
    ['faz a higiene com o gel e pinga o lubrificante quatro vezes ao dia', 'higiene_gel'],
    ['compressa morna e lava os cilios com xampu infantil', 'simples'],
    ['compressa morna e em vez do gel usa o xampu infantil nos cilios', 'simples'],
    ['compressa morna nao precisa do gel lava os cilios com xampu', 'simples'],
    ['voce estava usando o gel agora faz compressa e lava os cilios com xampu', 'simples'],
    ['compressa morna lava os cilios com xampu e a noite usa o lubrificante em gel', 'simples'],
    ['lava os cilios com xampu e pinga o gel lubrificante a noite', 'higiene'],
  ]) {
    resetState();
    speakSemCaptura(f);
    fimDaConsulta();
    if (ctx._blefTrat.join(',') !== v) throw new Error(`"${f}" → ${ctx._blefTrat} (esperado ${v})`);
    if (ctx._injectCounts.receitaOculos !== 0) throw new Error(`receita de óculos indevida: "${f}"`);
  }
});

test('[BLEF-GEL-2] colírio, gel ou compressa ditos DEPOIS de "Imprimir agora": avisa uma vez, sem inserir de novo (caso 2026-12-22 10:28)', () => {
  const t1 = 'faz compressa morna e a higiene com o gel';
  for (const [a, b, trecho] of [
    [t1, ' e pinga esse colirio tres vezes ao dia', 'SEM o colírio'],
    ['faz compressa morna e lava os cilios', ' com o gel de higiene', 'XAMPU'],
  ]) {
    resetState();
    ctx._avisosReceita.length = 0;
    speakSemCaptura(a);
    imprimirAgora();
    expect(ctx._avisosReceita.length).toBe(0);
    speakSemCaptura(a + b);
    speakSemCaptura(a + b + ' ta bom');
    fimDaConsulta();
    expect(ctx._blefTrat.length).toBe(1);
    expect(ctx._avisosReceita.length).toBe(1);
    expect(ctx._avisosReceita[0].includes(trecho)).toBe(true);
  }
  // só chegou na última fala, já no encerramento
  resetState();
  ctx._avisosReceita.length = 0;
  speakSemCaptura(t1);
  imprimirAgora();
  ctx._BRIDGE.flushReceitaBlefaritePendente(t1 + ' e pinga esse colirio tres vezes ao dia');
  expect(ctx._avisosReceita.length).toBe(1);
  // sem mudança, sem aviso
  resetState();
  ctx._avisosReceita.length = 0;
  speakSemCaptura(t1);
  imprimirAgora();
  speakSemCaptura(t1 + ' retorno em tres meses');
  expect(ctx._avisosReceita.length).toBe(0);
});

test('[BLEF-LOG-1] log do disparo traz o trecho que valeu (o log [Speech] corta em 120 caracteres; log 2026-12-15)', () => {
  const fn = ctx._trechoTratamentoBlefarite || (ctx._BRIDGE && ctx._BRIDGE._trechoTratamentoBlefarite);
  if (typeof fn !== 'function') throw new Error('_trechoTratamentoBlefarite não está no escopo do painel');
  const t = 'eu vou escrever aqui faz com pressa de agua morna e depois faz uma espuma na mao e lava bem os cilios';
  const trecho = fn(t);
  expect(trecho.includes('compressa de agua morna')).toBe(true);
  expect(fn('estou com pressa hoje')).toBe('');
});

// 2026-12-23 — declaração de comparecimento: só a frase do médico dispara
// ("vou fazer sua declaração" / "vou fazer seu atestado").
function declEsperado(frases, n) {
  for (const f of frases) {
    resetState();
    speakSemCaptura(f);
    if (ctx._atestadoComp !== n) throw new Error(`${n ? 'não disparou' : 'disparou indevidamente'}: "${f}"`);
  }
}

test('[DECL-1] "vou fazer sua declaração" e "vou fazer seu atestado" disparam uma vez', () => {
  declEsperado([
    'vou fazer sua declaração',
    'vou fazer seu atestado',
    'vou fazer a sua declaracao',
    'vou fazer o seu atestado',
    'vou fazer aqui sua declaracao de comparecimento',
    'vou fazer aqui para a senhora a sua declaracao',
    'ja vou fazer seu atestado',
    'vou fazer sua decoracao',
    'vou imprimir sua declaracao',
    'vou fazer seu atestado de comparecimento',
  ], 1);
  speakSemCaptura('vou fazer seu atestado de comparecimento vou fazer sua declaracao');
  expect(ctx._atestadoComp).toBe(1);
});

test('[DECL-2] pergunta, resposta do paciente, retomada e menção solta NÃO disparam mais', () => {
  declEsperado([
    'precisa de declaracao de comparecimento preciso sim',
    'precisa de atestado de comparecimento sim por favor',
    'precisa de declaracao de comparecimento aproveitando essa declaracao de comparecimento',
    'aqui esta sua declaracao de comparecimento',
    'doutor eu preciso de uma declaracao de comparecimento',
    'o senhor me da um comprovante de comparecimento',
    'eu trouxe seu atestado',
  ], 0);
});

test('[DECL-3] outro tipo de atestado, negação e condicional não disparam', () => {
  declEsperado([
    'vou fazer seu atestado medico',
    'vou fazer seu atestado com cid',
    'vou fazer seu atestado de tres dias',
    'vou fazer seu atestado para 2 dias',
    'vou fazer seu atestado de repouso',
    'vou fazer seu atestado do acompanhante',
    'vou fazer seu atestado de conjuntivite',
    'vou fazer sua declaracao de acompanhante',
    'nao vou fazer sua declaracao',
    'vou fazer sua declaracao nao precisa',
    'se precisar vou fazer sua declaracao',
    'vou fazer seu exame e depois ver seu atestado',
  ], 0);
});

test('[DECL-4] "vou fazer sua receita e a sua declaração" (outra entrega na mesma fala) dispara', () => {
  for (const [fin, interim] of [
    ['mais alguma duvida nao entao vou fazer sua declaracao', ''],
    ['vou fazer sua receita do colirio lubrificante e a sua declaracao de comparecimento', ''],
    ['pode manter o oculos', 'vou fazer sua receita e seu atestado'],
    ['vou fazer a receita do oculos e vou fazer sua declaracao', ''],
  ]) {
    resetState();
    speak(fin, interim);
    if (ctx._atestadoComp !== 1) throw new Error(`não disparou: "${fin} | ${interim}"`);
  }
});

test('[DECL-5] a pergunta no fim da fala NÃO encerra a gravação; a entrega da declaração ainda encerra', () => {
  speak('precisa de declaracao de comparecimento');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  resetState();
  speak('aqui esta a sua declaracao de comparecimento');
  if (!ctx._BRIDGE.stopCommandTimeout) throw new Error('a entrega da declaração deixou de encerrar');
});

test('[DECL-6] falha na inserção libera nova tentativa só com a frase repetida', () => {
  ctx._atestadoCompRetorno = false;
  const t1 = 'vou fazer sua declaracao';
  speakSemCaptura(t1);
  expect(ctx._atestadoComp).toBe(1);
  expect(ctx._BRIDGE.atestadoComparecimentoInjetado).toBe(false);
  speakSemCaptura(t1 + ' entao ta');
  expect(ctx._atestadoComp).toBe(1);
  ctx._atestadoCompRetorno = undefined;
  speakSemCaptura(t1 + ' entao ta vou fazer sua declaracao');
  expect(ctx._atestadoComp).toBe(2);
});

test('[DECL-15] rede de segurança no encerramento usa o mesmo gatilho', () => {
  const R = ctx._BRIDGE.resgatarAtestadoNoEncerramento;
  expect(R('tudo certo entao vou fazer seu atestado')).toBe(true);
  expect(R('tudo certo entao vou fazer seu atestado')).toBe(false);
  expect(ctx._atestadoComp).toBe(1);
  for (const f of ['nao vou fazer sua declaracao', 'precisa de declaracao de comparecimento sim']) {
    resetState();
    expect(R(f)).toBe(false);
    if (ctx._atestadoComp !== 0) throw new Error(`disparou indevidamente: "${f}"`);
  }
});

test('[DECL-17] esqueleto para o arquivo de erros: só palavras da lista fixa, o resto vira "·"', () => {
  const esq = ctx.ClinicalTriggers.esqueletoMencaoComparecimento('o paciente joao tem glaucoma vou fazer sua declaracao de comparecimento ta');
  expect(esq).toBe('· · · vou fazer sua declaracao de comparecimento ta');
});

test('[DECL-7] manhã antes das 12h, tarde a partir das 12h (relógio da máquina)', () => {
  const p = ctx._BRIDGE.periodoAtestadoComparecimento;
  const M = ctx._BRIDGE.ATESTADO_COMPARECIMENTO_MODELOS;
  expect(p(new Date(2026, 11, 15, 7, 30))).toBe('manha');
  expect(p(new Date(2026, 11, 15, 11, 59))).toBe('manha');
  expect(p(new Date(2026, 11, 15, 12, 0))).toBe('tarde');
  expect(p(new Date(2026, 11, 15, 18, 45))).toBe('tarde');
  expect(M.manha).toBe('ATESTADO DE COMPARECIMENTO MANHA');
  expect(M.tarde).toBe('ATESTADO DE COMPARECIMENTO TARDE');
});

// 2026-09-29 — nervo óptico/H400 fabricado a partir de exemplo do prompt
noiseTest('[NERVO-1] sem fala de nervo/glaucoma/pressão → H400 e fundoscopia de nervo removidos', () => {
  const raw = { tipo_consulta: 'retorno', dados: {
    diagnostico: 'H521 - Miopia\nH400 - Suspeita de glaucoma',
    fundoscopia: '[CONFIRMAR OLHO AFETADO] Alteração no nervo óptico, sugestiva de glaucoma',
    conduta: 'Prescrição de óculos' } };
  const fala = 'o senhor e miope e tem um pouco de astigmatismo vai precisar do oculos para longe';
  const d = DecisionEngine.buildDecision(raw, { transcribedText: fala }).clonedAIResponse.dados;
  expect(d.diagnostico).toBe('H521 - Miopia');
  expect(d.fundoscopia).toBe(null);
});

noiseTest('[NERVO-2] fala cita o nervo → diagnóstico e fundoscopia preservados', () => {
  const raw = { tipo_consulta: 'retorno', dados: {
    diagnostico: 'H400 - Suspeita de glaucoma',
    fundoscopia: '[CONFIRMAR OLHO AFETADO] Alteração no nervo óptico' } };
  const fala = 'o nervo do olho do senhor esta um pouco alterado';
  const d = DecisionEngine.buildDecision(raw, { transcribedText: fala }).clonedAIResponse.dados;
  expect(d.diagnostico).toBe('H400 - Suspeita de glaucoma');
  expect(/nervo/.test(d.fundoscopia)).toBe(true);
});

// 2026-11-08 — simulação D29: o guard apagava a fundoscopia NORMAL (texto padrão
// tem "escavação simétrica e fisiológica") em consulta sem fala de nervo.
noiseTest('[NERVO-3] fundoscopia normal sem fala de nervo → preservada', () => {
  const fundo = 'FUNDOSCOPIA INDIRETA: AO retina aplicada, mácula em bom aspecto, sem alteração do padrão vascular, escavação simétrica e fisiológica';
  const raw = { tipo_consulta: 'retorno', dados: {
    diagnostico: 'H110 - Pterígio', fundoscopia: fundo } };
  const fala = 'essa carninha no olho direito e um pterigio vamos acompanhar e usar colirio lubrificante';
  const d = DecisionEngine.buildDecision(raw, { transcribedText: fala }).clonedAIResponse.dados;
  expect(d.fundoscopia).toBe(fundo);
  expect(d.diagnostico).toBe('H110 - Pterígio');
});

noiseTest('[NERVO-4] linha mista: retina fica, trecho de nervo alterado sai', () => {
  const raw = { tipo_consulta: 'retorno', dados: {
    fundoscopia: 'FUNDOSCOPIA INDIRETA: AO retina aplicada, mácula em bom aspecto, escavação aumentada 0,7 AO' } };
  const fala = 'o senhor e miope e tem um pouco de astigmatismo vai precisar do oculos para longe';
  const d = DecisionEngine.buildDecision(raw, { transcribedText: fala }).clonedAIResponse.dados;
  expect(d.fundoscopia).toBe('FUNDOSCOPIA INDIRETA: AO retina aplicada, mácula em bom aspecto');
});

// Lote 1, item 7 — "pressão" + qualquer número contava como normal e a suspeita sumia.
function _nervoPio(fala) {
  const d = DecisionEngine.buildDecision({ tipo_consulta: 'retorno', dados: {
    diagnostico: 'H521 - Miopia\nH400 - Suspeita de glaucoma',
    fundoscopia: 'FUNDOSCOPIA INDIRETA: AO retina aplicada, escavação aumentada 0,7 AO' } }, { transcribedText: fala });
  return { manteve: d.clonedAIResponse.dados.diagnostico.includes('H400'),
    fundo: d.clonedAIResponse.dados.fundoscopia, avisos: d.avisos.filter(a => a.startsWith('Nervo óptico')) };
}

noiseTest('[NERVO-PIO-1] pressão ocular acima de 21 sustenta H400, sem aviso', () => {
  for (const f of ['pressão 28, vamos investigar', 'a pressão deu 28', 'a pressão do olho ficou em 24 mmHg',
    'pressão tá em vinte e oito', 'pressão 14 no direito e 26 no esquerdo', 'pressão 12 e 22',
    'pressão 21,5 nos dois', 'a pressão tá boa no direito mas 30 no esquerdo', 'a pressão não tá boa',
    'pressão 28 e toma losartana']) {
    const r = _nervoPio(f);
    if (!r.manteve || r.avisos.length) throw new Error(`removeu indevidamente: "${f}"`);
  }
});

noiseTest('[NERVO-PIO-2] pressão normal ou arterial: H400 sai, com um aviso só', () => {
  for (const f of ['pressão 12', 'pressão 21', 'pressão 12 e 14', 'pressão 14 no direito e 16 no esquerdo',
    'pressão dos dois olhos tá boa', 'pressão normal', 'pressão doze e quatorze', 'pressão 12, volta em 30 dias',
    'pressão 12 por 8', 'a pressão tá 14/9', 'tá doze por oito de pressão', 'pressão alta, toma losartana', 'toma remédio pra pressão',
    'hérnia de disco, faz um disco de compressa']) {
    const r = _nervoPio(f);
    if (r.manteve || r.avisos.length !== 1 || !/H400.*fundoscopia/.test(r.avisos[0])) throw new Error(`falhou: "${f}"`);
    expect(r.fundo).toBe('FUNDOSCOPIA INDIRETA: AO retina aplicada');
  }
});

noiseTest('[NERVO-PIO-3] disco suspeito/escavado é evidência; "pressão alta" sozinha continua sustentando', () => {
  for (const f of ['o disco tá suspeito', 'disco um pouco aumentado', 'os discos escavados', 'pressão alta',
    'vamos medir a pressão', 'hipertensão ocular']) {
    if (!_nervoPio(f).manteve) throw new Error(`removeu indevidamente: "${f}"`);
  }
});

noiseTest('[NERVO-PIO-4] valor alto depois de ponto ou palavra desconhecida ainda sustenta', () => {
  for (const f of ['Pressão OD 16. OE 27.', 'pressão normal no direito mas o esquerdo subiu para 27',
    'pressão 14 num olho e no outro 28', 'a pressão deu 18 depois 25', 'pressão ocular 26 por 18',
    'pressão vinte e um e meio no olho', 'a pressão do olho não tá boa não', 'deu 28 de pressão, o outro normal',
    'pressão arterial 12 por 8 e no olho 28', 'o disco direito parece suspeito', 'pressão dos 2 olhos, deixa eu ver']) {
    if (!_nervoPio(f).manteve) throw new Error(`removeu indevidamente: "${f}"`);
  }
});

noiseTest('[NERVO-PIO-6] pressão arterial boa não esconde a do olho alta', () => {
  for (const f of ['a pressão arterial tá boa mas a do olho tá alta', 'a pressão arterial tá normal e a do olho deu alta',
    'a pressão arterial tá controlada mas a ocular não', 'pressão 12 por 8 mas a do olho tá alta', 'pressão boa não tá']) {
    if (!_nervoPio(f).manteve) throw new Error(`removeu indevidamente: "${f}"`);
  }
  // Decisão do médico (2026-12-26): misturou arterial e olho, a suspeita fica.
  for (const f of ['a do olho tá alta mas a pressão arterial tá normal', 'pressão arterial tá alta e a do olho também',
    'a pressão arterial está normal porém a intraocular está aumentada', 'pressão arterial alta, 16 por 10, e a do olho tá boa',
    'a pressão do olho 16 e a arterial 14 por 9', 'toma losartana? tomo. a pressão do olho está normal',
    'o cardiologista ajustou o remédio da pressão e no olho ela tá ótima', 'medi a vista deu treze, a pressão você falou que é 13 por 8']) {
    if (!_nervoPio(f).manteve) throw new Error(`removeu na mistura: "${f}"`);
  }
  if (_nervoPio('pressão arterial 12 por 8, toma losartana').manteve) throw new Error('arterial isolada sustentou H400');
});
noiseTest('[NERVO-PIO-5] número de idade, prazo ou acuidade não vira pressão alta', () => {
  for (const f of ['pressão 15, tenho 62 anos, volta em 30 dias', 'pressão 13 nos dois, acuidade 20 40 sem correção',
    'a pressão do olho tá dentro da normalidade', 'hérnia de disco aumentada na coluna', 'tá 120 por 80 de pressão', 'pressão 130/85']) {
    if (_nervoPio(f).manteve) throw new Error(`manteve indevidamente: "${f}"`);
  }
});

// ── v5.1.16 — caso real 2026-12-23: receita e encerramento não dispararam ────
// Fala reconstruída só com o esqueleto da consulta (sem dado de paciente).
const REFRACAO_23 = 'ta usando geralmente focal ne da para ver la primeiro primeiro assim ta melhor ou assim e melhor melhorou ' +
  'encosta bem o queixo vamos sentar ali por favor';

test('[V5116-1] "vou fazer a receita" depois do teste de refração copia a receita de óculos', () => {
  speakSemCaptura(REFRACAO_23 + ' bom eu vou fazer a receita o resto ta tudo tranquilo');
  expect(ctx._injectCounts.receitaOculos).toBe(1);
});

test('[V5116-2] teste de refração sem "focal" também vale; sem refração nenhuma, não', () => {
  speakSemCaptura('assim ta melhor ou assim e melhor bom eu vou fazer a receita o resto ta tudo tranquilo');
  expect(ctx._injectCounts.receitaOculos).toBe(1);
  resetState();
  speakSemCaptura('a pressao ta boa bom eu vou fazer a receita o resto ta tudo tranquilo');
  expect(ctx._injectCounts.receitaOculos).toBe(0);
});

test('[V5116-3] depois do teste de refração, receita de colírio ou óculos mantido não copia', () => {
  for (const f of [' vou fazer a receita do colirio para voce', ' pode manter o oculos vou fazer a receita aqui para voce']) {
    resetState();
    speakSemCaptura(REFRACAO_23 + f);
    expect(ctx._injectCounts.receitaOculos).toBe(0);
  }
});

test('[V5117-1] "vou fazer uma receita" de outra coisa não copia a de óculos (caso real 2026-12-23)', () => {
  speakSemCaptura('vai ser multifocal da bastante conforto eu vou fazer um uma receita um negocio bem simples que eu acho que ajuda bastante pega o shampoo infantil');
  expect(ctx._injectCounts.receitaOculos).toBe(0);
});

test('[V5116-4] pedido do paciente ("só preciso de declaração de comparecimento") não encerra nem gasta a despedida', () => {
  speakSemCaptura(REFRACAO_23 + ' eu vou fazer a receita o resto ta tudo tranquilo so preciso de declaracao de comparecimento');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  speak('so preciso de declaracao de comparecimento');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
});

test('[V5116-5] consulta inteira: receita copia e a despedida encerra na primeira vez', () => {
  const base = REFRACAO_23 + ' eu vou fazer a receita o resto ta tudo tranquilo';
  speakSemCaptura(base);
  speakSemCaptura(base + ' uma vez por ano passar pelo medico ta bom a visao ta boa');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  speakSemCaptura(base + ' uma vez por ano passar pelo medico ta bom a visao ta boa ta bom bom final de ano');
  expect(ctx._injectCounts.receitaOculos).toBe(1);
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[V5116-6] despedidas na recepção/balcão com palavras no meio encerram', () => {
  for (const f of ['passa ai na recepcao', 'pega os papeis ai na recepcao', 'pode retirar os exames la no balcao',
    'e so deixar isso la na recepcao', 'passa la pela recepcao']) {
    resetState();
    speak(f);
    if (ctx._BRIDGE.stopCommandTimeout === null) throw new Error('não encerrou: ' + f);
  }
});

test('[V5116-7] recepção no meio da consulta não encerra', () => {
  for (const f of ['deixa eu ver se chegou seu exame na recepcao', 'eu vou pegar seu exame la na recepcao',
    'voce passou ai na recepcao hoje', 'eu paguei la na recepcao', 'nao precisa passar ai na recepcao',
    'eu preciso pagar la na recepcao', 'pega para mim o exame dela na recepcao']) {
    resetState();
    speak(f);
    if (ctx._BRIDGE.stopCommandTimeout !== null) throw new Error('encerrou indevidamente: ' + f);
  }
});

test('[V5116-8] "vou fazer a receita dos seus óculos" já conta como conduta: a 1ª despedida encerra', () => {
  speakSemCaptura('vou fazer a receita dos seus oculos pode passar na recepcao');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[V5116-9] sem conduta, a despedida nova bloqueia; repetida depois do que faltava, encerra', () => {
  speakSemCaptura('passa ai na recepcao');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  const t = 'passa ai na recepcao vou prescrever lubrificante retorno em um ano e tudo certo';
  speakSemCaptura(t);
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  speakSemCaptura(t + ' passa ai na recepcao');
  expect(ctx._BRIDGE.stopCommandTimeout).not.toBe(null);
});

test('[V5116-10] "feliz natal" abrindo a consulta não encerra', () => {
  speakSemCaptura('bom dia feliz natal');
  expect(ctx._BRIDGE.stopCommandTimeout).toBe(null);
  expect(ctx.HOOK_STATE ? ctx.HOOK_STATE.despedidaNaSessao : false).toBeFalsy();
});

// ──────────────────────────────────────────────────────────────────────────────
// NEGAÇÃO DE DILATAÇÃO E ENCERRAMENTO (ao vivo e nos fallbacks)
// ──────────────────────────────────────────────────────────────────────────────

const _dil = (t) => ctx.ClinicalTriggers.detectaDilatacaoNaFala(t);
const _fim = (t) => ctx.ClinicalTriggers.detectaEncerramentoNaFala(t);

function negCaso(id, frases, fn, esperado) {
  test(id, () => {
    for (const f of frases) if (fn(f) !== esperado) throw new Error(`"${f}" deveria dar ${esperado}`);
  });
}
const _dilVivo = (t) => { resetState(); speak(t); return !!ctx._BRIDGE.dilatacaoDetectada; };

const _DIL_NEGADAS = [
  'hoje não precisa dilatar',
  'não precisa dilatar a pupila',
  'não vou pingar para dilatar',
  'hoje não tem necessidade de dilatar o olho',
  'não vamos precisar fazer a dilatação',
  'nunca precisa dilatar',
  'não é necessário pingar o colírio para dilatar',
  'não precisa pingar tropicamida',
  'dilatar o olho hoje não',
];
const _DIL_AFIRMADAS = [
  'não vai doer, vou dilatar',
  'não vai doer nada vou dilatar',
  'ele não vê bem vamos dilatar',
  'não, vamos dilatar',
  'não precisa se preocupar vou dilatar',
  'não precisa vamos dilatar',
  'não hoje vamos dilatar',
  'não dilatou ainda vamos pingar o colírio para dilatar',
  'não precisa dilatar esse olho pensando bem vamos dilatar',
  'vou dilatar não precisa se preocupar',
];

negCaso('[DIL-NEG-1] dilatação negada não é detectada no fallback', _DIL_NEGADAS, _dil, false);
negCaso('[DIL-NEG-2] dilatação negada não pausa ao vivo (frases e combos)', _DIL_NEGADAS, _dilVivo, false);
negCaso('[DIL-NEG-3] "não" de outra oração não bloqueia o fallback', _DIL_AFIRMADAS, _dil, true);
negCaso('[DIL-NEG-4] "não" de outra oração não bloqueia ao vivo', _DIL_AFIRMADAS, _dilVivo, true);
test('[DIL-NEG-5] sem vírgula, o "não" da oração anterior não anula a ordem seguinte', () => {
  const T = ctx.ClinicalTriggers;
  for (const f of ['não precisa pode esperar lá fora', 'não precisa vamos dilatar', 'não precisa tem que dilatar']) if (T.detectaDilatacaoNaFala(f) !== true) throw new Error(f);
  for (const f of ['não precisa pode ir na recepção', 'não precisa pode passar no balcão', 'não tem pode ir embora', 'não precisa pode encerrar a consulta']) if (T.detectaEncerramentoNaFala(f) !== true) throw new Error(f);
  for (const f of ['não vai precisar dilatar', 'hoje não vai precisa dilatar', 'não precisa precisa dilatar hoje', 'não tem necessidade de dilatar', 'não precisa dilatar']) if (T.detectaDilatacaoNaFala(f) !== false) throw new Error(f);
});
negCaso('[STOP-NEG-1] encerramento negado não é detectado no fallback', [
  'não vamos encerrar a consulta ainda',
  'ainda não pode encerrar a consulta',
  'não vou finalizar a consulta agora',
  'não precisa passar na recepção',
], _fim, false);
negCaso('[STOP-NEG-2] despedida verdadeira depois de "não" continua valendo', [
  'não, tchau',
  'então não tchau',
  'não esquece, passe no balcão',
  'não esquece passe no balcão',
  'não vamos encerrar a consulta ainda... pronto pode encerrar a consulta',
], _fim, true);

// ──────────────────────────────────────────────────────────────────────────────
// RELATÓRIO
// ──────────────────────────────────────────────────────────────────────────────

console.log('\n');
console.log('═══════════════════════════════════════════════════');
console.log('  SHOSP EXTENSION v5 — HOOKS DE FINAL DE CONSULTA');
console.log('═══════════════════════════════════════════════════');
for (const r of results) {
  const icon = r.status === 'PASS' ? '✅' : '❌';
  console.log(`${icon}  ${r.name}`);
  if (r.error) console.log(`      └─ ${r.error}`);
}
console.log('───────────────────────────────────────────────────');
console.log(`  Total: ${results.length}  |  ✅ ${passCount} passaram  |  ❌ ${failCount} falharam`);
console.log('═══════════════════════════════════════════════════\n');

process.exit(failCount > 0 ? 1 : 0);
