/**
 * TESTE DE FRONTEIRA ENTRE CONSULTAS (v5.1.15)
 * Execute com: node utils/consultas-test.js
 *
 * Carrega TODOS os scripts do painel, na ordem do sidepanel.html, num navegador
 * simulado; o SHOSP e o Gemini são fictícios. Exercita o fluxo real (gravar → parar →
 * analisar → injetar), não cópias das funções. Só casos inventados.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const RAIZ = process.env.SHOSP_RAIZ || path.join(__dirname, '..');
const espera = (ms) => new Promise(r => setTimeout(r, ms));

function montarPainel(store = {}) {
  const html = fs.readFileSync(path.join(RAIZ, 'sidepanel.html'), 'utf8');
  const els = {}, enviadas = [], logs = [], vivos = new Set();
  const mk = (tag) => {
    const classes = new Set(), ouvintes = {};
    const e = {
      tag, id: '', value: '', style: {}, dataset: {}, filhos: [], parentNode: null, disabled: false, _t: '',
      classList: { add: (...x) => x.forEach(c => classes.add(c)), remove: (...x) => x.forEach(c => classes.delete(c)),
        toggle: (x, f) => ((f === undefined ? !classes.has(x) : f) ? classes.add(x) : classes.delete(x)), contains: x => classes.has(x) },
      get textContent() { return e._t + e.filhos.map(f => f.textContent).join(' '); },
      set textContent(v) { e._t = String(v); e.filhos.forEach(soltar); e.filhos = []; },
      innerHTML: '',
      addEventListener: (t, f) => { (ouvintes[t] = ouvintes[t] || []).push(f); },
      clicar: () => Promise.all((ouvintes.click || []).map(f => f({}))),
      disparar: (t) => (ouvintes[t] || []).forEach(f => f({})),
      appendChild(f) { e.filhos.push(f); f.parentNode = e; vivos.add(f); return f; },
      append(...f) { f.forEach(e.appendChild); },
      insertBefore(f) { return e.appendChild(f); },
      remove() { soltar(e); if (e.parentNode) e.parentNode.filhos = e.parentNode.filhos.filter(x => x !== e); },
      setAttribute() {}, removeAttribute() {}, removeEventListener() {}, focus() {},
      querySelector: () => mk('q'), querySelectorAll: () => [], getContext: () => ({}),
    };
    return e;
  };
  const soltar = (e) => vivos.delete(e);
  const corpo = mk('body');
  const document = {
    getElementById(id) {
      if (els[id]) return els[id];
      if (html.includes(`id="${id}"`)) { els[id] = mk('html'); els[id].id = id; els[id].parentNode = corpo; return els[id]; }
      return [...vivos].find(e => e.id === id) || null;
    },
    createElement: mk, querySelector: () => corpo, querySelectorAll: () => [], addEventListener() {},
    body: corpo, head: mk('head'), documentElement: mk('html'), readyState: 'complete',
  };
  const ev = { addListener() {} };
  const mudou = [];
  const local = {
    get(k, cb) { const o = {}; [].concat(k).forEach(x => { if (store[x] !== undefined) o[x] = structuredClone(store[x]); }); if (cb) cb(o); return Promise.resolve(o); },
    set(o, cb) { Object.assign(store, structuredClone(o)); mudou.forEach(f => f(Object.fromEntries(Object.keys(o).map(k => [k, {}])), 'local')); if (cb) cb(); return Promise.resolve(); },
    remove(k, cb) { [].concat(k).forEach(x => delete store[x]); if (cb) cb(); return Promise.resolve(); },
  };
  const p = { els, enviadas, logs, store, confirmar: true, demora: 1, confirmacoes: [],
    responder: () => ({ success: true, isShospPage: true, prontuarioOpen: true, prontuarioVisible: true }) };
  const con = {};
  for (const k of ['log', 'warn', 'error', 'info', 'group', 'groupCollapsed', 'groupEnd', 'debug', 'table']) {
    con[k] = (...a) => logs.push(k + ': ' + a.map(x => (typeof x === 'string' ? x : (x && x.stack) || JSON.stringify(x))).join(' '));
  }
  class Gravador { start() { this.state = 'recording'; } stop() { this.state = 'inactive'; if (this.onstop) this.onstop(); } }
  class Voz { start() { if (this.onstart) this.onstart(); } stop() {} abort() {} }
  const trilha = { readyState: 'live', muted: false, stop() {} };
  const g = {
    document, console: con, Blob, crypto: globalThis.crypto, structuredClone, performance, AbortController, TextEncoder, URL, btoa, atob,
    MediaRecorder: Gravador, webkitSpeechRecognition: Voz, SpeechRecognition: Voz,
    navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [trilha], getAudioTracks: () => [trilha], active: true }), addEventListener() {}, enumerateDevices: async () => [] }, permissions: { query: async () => ({ state: 'granted', addEventListener() {} }) } },
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: f => setTimeout(f, 1),
    alert() {}, confirm: (m) => { p.confirmacoes.push(m); return p.confirmar; }, fetch: async () => { throw new Error('sem rede'); },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {}, removeEventListener() {}, location: { href: 'x', search: '' },
    chrome: {
      runtime: { id: 'x', lastError: null, onMessage: ev, sendMessage: () => Promise.resolve({}), getURL: x => x, getManifest: () => ({ version: '0' }) },
      storage: { local, onChanged: { addListener: f => mudou.push(f) } },
      tabs: { query: async () => [{ id: 1, url: 'https://sistema.shosp.com.br/', active: true }], onUpdated: ev, onActivated: ev,
        sendMessage(_id, m, cb) { enviadas.push(m); const r = p.responder(m); setTimeout(() => cb(r), m.action === 'injectAll' ? p.demora : 1); } },
      scripting: { executeScript: async () => [] }, windows: { getCurrent: async () => ({}), getAll: async () => [] },
    },
  };
  g.window = g; g.self = g; g.globalThis = g;
  vm.createContext(g);
  for (const m of html.matchAll(/<script src="([^"]+)"/g)) {
    vm.runInContext(fs.readFileSync(path.join(RAIZ, m[1]), 'utf8'), g, { filename: m[1] });
  }
  p.run = (s) => vm.runInContext(s, g);
  p.injecoes = () => enviadas.filter(m => m.action === 'injectAll');
  p.guardadas = () => store._shospConsultasGuardadas || [];
  p.gravar = async () => { p.run('_lastToggleTime = 0; toggleRecording()'); await espera(20); };
  p.parar = async (fala, flags = {}) => {
    const antes = p.analises.length;
    p.run(`recognizedText = ${JSON.stringify(fala)}; sessionStartTime = Date.now() - 600000;
      Object.assign(SessionFlags, ${JSON.stringify({ consultaEncerradaDetectada: true, ...flags })}); stopRecording();`);
    for (let i = 0; i < 300 && p.analises.length === antes; i++) await espera(20);
    await espera(100);
  };
  /** Análise controlada: cada chamada fica pendente até o teste resolver. */
  p.analises = [];
  g.window.GeminiService.analyzeConsultation = (texto) => new Promise((ok, falha) => p.analises.push({ texto, ok, falha }));
  p.botao = (rotulo) => {
    const achar = (e) => (e.tag === 'button' && e.textContent === rotulo ? e : e.filhos.map(achar).find(Boolean));
    return achar(document.getElementById('consultasGuardadasContainer') || corpo) || achar(corpo) || null;
  };
  return p;
}

const resposta = (hda, diagnostico, extra = {}) => ({
  tipo_consulta: 'primeira_consulta',
  dados: { hda, diagnostico, conduta: 'Retorno em um ano', tratamento: null, biomicroscopia: null, fundoscopia: null, ...extra },
});
const FALA_A = 'estou com a visao embacada no olho direito ha tres dias. o senhor tem catarata. retorno em um ano. muito obrigado tchau';
const FALA_B = 'vim fazer exame de rotina e trocar os oculos. a senhora tem miopia. muito obrigado tchau';

const casos = [];
const teste = (nome, fn) => casos.push({ nome, fn });
const ok = (cond, msg) => { if (!cond) throw new Error(msg); };

// ── RECEITA DA BLEFARITE NO FIM DA DESCRIÇÃO (v5.1.19) ────────────────────────

const ORIENTACAO = 'faz compressa morna em seguida um gel de higiene poe na ponta do dedo massageia e enxagua';
const ouvir = (p, fala) => p.run(`(() => { const r = [{ transcript: ${JSON.stringify(fala)} }]; r.isFinal = true;
  speechRecognition.onresult({ resultIndex: 0, results: [r] }); })()`);
const receitas = (p) => p.enviadas.filter(m => m.action === 'injectReceitaTextoPadrao').map(m => m.data.modelo);

teste('[RECEITA-1] a gravação para logo depois da descrição: a receita sai no fim, já com o colírio dito depois', async () => {
  const p = montarPainel();
  await p.gravar();
  ouvir(p, ORIENTACAO);
  await espera(50);
  ok(receitas(p).length === 0, 'saiu no meio da fala');
  ok(p.botao('Imprimir agora'), 'sem botão para antecipar');
  const resto = 'e pinga esse colirio tres vezes ao dia por tres semanas';
  ouvir(p, resto);
  await p.parar(ORIENTACAO + ' ' + resto + ' boas festas tchau');
  ok(receitas(p).join() === 'BLF BLG MXT CRM OMG', 'receita errada: ' + receitas(p));
  ok(!p.botao('Imprimir agora'), 'o botão ficou na tela');
});

teste('[RECEITA-5] terminou de descrever: a receita sai durante a gravação e o fim não repete', async () => {
  const p = montarPainel();
  await p.gravar();
  const fala = ORIENTACAO + ' e pinga esse colirio tres vezes ao dia por tres semanas';
  ouvir(p, fala);
  await espera(3000);
  ok(receitas(p).length === 0, 'não esperou a descrição terminar');
  await espera(3500);
  ok(p.run('isRecording'), 'deveria seguir gravando');
  ok(receitas(p).join() === 'BLF BLG MXT CRM OMG', 'receita errada: ' + receitas(p));
  await p.parar(fala + ' ate mais tchau');
  ok(receitas(p).length === 1, 'saiu duas vezes');
});

teste('[RECEITA-2] "Imprimir agora" antecipa e o fim da consulta não repete', async () => {
  const p = montarPainel();
  await p.gravar();
  ouvir(p, ORIENTACAO);
  await p.botao('Imprimir agora').clicar();
  await espera(50);
  ok(receitas(p).join() === 'BLG HLN CMP OMG', 'receita errada: ' + receitas(p));
  await p.parar(ORIENTACAO + ' ate mais tchau');
  ok(receitas(p).length === 1, 'saiu duas vezes');
});

teste('[RECEITA-3] SHOSP que não aceita: a receita fica à mão e some na consulta seguinte', async () => {
  const p = montarPainel();
  const normal = p.responder;
  p.responder = (m) => (m.action === 'injectReceitaTextoPadrao' ? { success: false, reason: 'modelo_nao_encontrado' } : normal(m));
  await p.gravar();
  ouvir(p, ORIENTACAO);
  await p.parar(ORIENTACAO + ' ate mais tchau');
  ok(p.botao('Tentar de novo'), 'a falha não deixou a receita à mão');
  p.analises[0].ok(resposta('hda ficticia', null));
  await espera(1500);
  await p.gravar();
  ok(!p.botao('Tentar de novo') && !p.botao('Imprimir agora'), 'receita anterior apareceu na consulta nova');
});

teste('[RECEITA-4] olho irritado: só vai ao SHOSP quando a gravação para; falha deixa à mão', async () => {
  const p = montarPainel();
  const saidas = () => p.enviadas.filter(m => m.action === 'injectReceitaOlhoIrritado').length;
  const normal = p.responder;
  p.responder = (m) => (m.action === 'injectReceitaOlhoIrritado' ? { success: false } : normal(m));
  await p.gravar();
  ouvir(p, 'seu olho esta irritado');
  await espera(50);
  ok(saidas() === 0, 'saiu no meio da fala');
  ok(p.botao('Imprimir agora'), 'sem botão para antecipar');
  await p.parar('seu olho esta irritado ate mais tchau');
  ok(saidas() === 1, 'não saiu no fim');
  ok(p.botao('Tentar de novo'), 'a falha não deixou a receita à mão');
  p.responder = normal;
  await p.botao('Tentar de novo').clicar();
  await espera(50);
  ok(saidas() === 2 && !p.botao('Tentar de novo'), 'a nova tentativa não funcionou');
});

// ── QUAL É O OLHO: TELA DE UM CLIQUE (itens 5 e 41) ──────────────────────────

const FALA_CAL = 'o senhor tem um calazio. vamos drenar o calazio. muito obrigado tchau';
const calazio = (extra = {}) => ({ tipo_consulta: 'retorno', dados: {
  retorno: 'Calázio em pálpebra', diagnostico: 'H001 - Calázio', conduta: 'Drenagem de calázio', tratamento: null, ...extra } });
const tela = (p) => p.els.ladoContainer;
const aberta = (p) => !!tela(p) && tela(p).filhos.length > 0 && !tela(p).classList.contains('hidden');
const clicar = async (p, i, lado) => {
  const linha = tela(p).filhos[i + 1].filhos[2];
  await linha.filhos.find(b => b.textContent.startsWith(lado)).clicar();
  await espera(150);
};
const perguntando = async (p, resp = calazio(), fala = FALA_CAL, flags = {}) => {
  await p.gravar(); await p.parar(fala, flags);
  p.analises[p.analises.length - 1].ok(resp);
  await espera(150);
};
const audios = (p) => p.injecoes().filter(m => m.data.audio);

teste('[LADO-TELA-1] com pergunta a injeção espera; um clique preenche e injeta sozinho', async () => {
  const p = montarPainel();
  await perguntando(p);
  await espera(800);
  ok(aberta(p) && p.injecoes().length === 0, 'não esperou o olho');
  ok(/Calázio/i.test(tela(p).textContent) && /O olho não foi dito|calazio/.test(tela(p).textContent), tela(p).textContent);
  ok(!/provável/.test(tela(p).textContent), 'sugeriu sem base');
  ok(p.guardadas().length === 1 && p.guardadas()[0].situacao === 'pendente' && !p.botao('Analisar de novo'), 'guardada: ' + JSON.stringify(p.guardadas()));
  await clicar(p, 0, 'OE');
  await espera(1500);
  ok(!aberta(p), 'a tela ficou');
  const a = audios(p);
  ok(a.length === 1 && /Calázio OE/.test(a[0].data.audio.diagnostico) && /OE/.test(a[0].data.audio.conduta), JSON.stringify(a));
  ok(p.guardadas().length === 0, 'continuou guardada');
});

teste('[LADO-TELA-2] sem pergunta o fluxo é o de sempre, sem tela', async () => {
  const p = montarPainel();
  await perguntando(p, resposta('Rotina', 'H521 - Miopia'), FALA_B);
  ok(!aberta(p) && p.injecoes().length === 1, 'não injetou direto');
});

teste('[LADO-TELA-3] duas perguntas: dá para trocar a resposta enquanto falta a outra', async () => {
  const p = montarPainel();
  await perguntando(p, calazio({ diagnostico: 'H001 - Calázio\nH110 - Pterígio', conduta: 'Retorno em um ano' }),
    'o senhor tem um calazio e um pterigio. retorno em um ano. muito obrigado tchau');
  ok(tela(p).filhos.length === 3, 'perguntas: ' + tela(p).textContent);
  await clicar(p, 0, 'OD');
  await clicar(p, 0, 'AO');
  ok(aberta(p) && p.injecoes().length === 0, 'aplicou antes da última');
  await clicar(p, 1, 'OE');
  await espera(1500);
  const dx = audios(p)[0].data.audio.diagnostico.split('\n');
  ok(dx.length === 2 && dx.some(l => / AO$/.test(l)) && dx.some(l => / OE$/.test(l)) && !dx.some(l => / OD$/.test(l)), dx.join('|'));
});

teste('[LADO-TELA-4] outra gravação antes de responder: a tela some, os campos saem e nada é injetado', async () => {
  const p = montarPainel();
  await perguntando(p);
  await p.gravar();
  ok(!aberta(p) && p.run('audioData') === null && p.els.diagnosticoRetornoField.value === '' && p.els.condutaRetornoField.value === '', 'sobrou dado');
  ok(p.injecoes().length === 0 && p.guardadas().length === 1 && p.botao('Analisar de novo'), 'não ficou guardada');
});

teste('[LADO-TELA-5] Limpar fecha a pergunta e a consulta continua guardada', async () => {
  const p = montarPainel();
  await perguntando(p);
  await p.els.clearBtn.clicar(); await espera(150);
  ok(!aberta(p) && p.injecoes().length === 0 && p.botao('Analisar de novo'), 'Limpar');
});

teste('[LADO-TELA-6] ficha aberta mudou antes do clique: nada é injetado', async () => {
  const p = montarPainel();
  await perguntando(p);
  p.run("chrome.tabs.query = async () => [{ id: 2, url: 'https://sistema.shosp.com.br/', title: 'outra ficha', active: true }]");
  await clicar(p, 0, 'OD');
  await espera(900);
  ok(!aberta(p) && p.injecoes().length === 0 && p.run('audioData') === null, 'injetou na outra ficha');
  ok(/ficha aberta mudou/.test(p.run("document.getElementById('ladoFechado')").textContent), 'sem aviso');
});

teste('[LADO-TELA-7] Injetar manual com pergunta pendente vai como está e avisa', async () => {
  const p = montarPainel();
  await perguntando(p);
  await p.els.injectAllBtn.clicar(); await espera(150);
  ok(audios(p).length === 1 && !/O[DE]/.test(audios(p)[0].data.audio.diagnostico), JSON.stringify(audios(p)));
  ok(!aberta(p) && /sem confirmar o olho/.test(p.run("document.getElementById('ladoNaoConfirmado')").textContent), 'sem aviso');
});

teste('[LADO-TELA-8] câmera com pergunta pendente leva só o exame; o áudio entra depois do clique', async () => {
  const p = montarPainel();
  await perguntando(p, calazio({ biomicroscopia: 'calázio em pálpebra superior' }));
  p.run("cameraData = { tonometria: { od: '14', oe: '15' } }; injectAll()");
  await espera(1200);
  const c = p.injecoes();
  ok(c.length === 1 && c[0].data.exames.tonometria.od === 14 && !c[0].data.audio && !c[0].data.examesNormais, 'levou áudio: ' + JSON.stringify(c));
  ok(!p.enviadas.some(m => m.action === 'searchCid'), 'buscou CID do áudio');
  ok(aberta(p) && /Calázio/.test(p.els.diagnosticoRetornoField.value), 'perdeu a pergunta');
  await clicar(p, 0, 'OD');
  await espera(1200);
  ok(audios(p).length === 1 && /OD/.test(audios(p)[0].data.audio.diagnostico) && /OD: calázio/.test(audios(p)[0].data.examesNormais.biomicroscopia), JSON.stringify(audios(p)));
});

teste('[LADO-TELA-9] linha reescrita: nada entra sozinho; o médico ajusta e clica em Injetar', async () => {
  const p = montarPainel();
  await perguntando(p);
  p.els.condutaRetornoField.value = 'Drenagem de calázio\nCompressa morna digitada';
  p.els.diagnosticoRetornoField.value = 'H001 - Calázio reescrito';
  await clicar(p, 0, 'OE');
  await espera(1500);
  ok(p.injecoes().length === 0, 'injetou com ajuste pendente');
  ok(aberta(p) && /Ajuste o olho/.test(tela(p).textContent) && /diagnóstico/.test(tela(p).textContent), tela(p).textContent);
  ok(p.run('audioData.lado_pendente') === true, 'câmera levaria o áudio');
  p.els.diagnosticoRetornoField.value = 'H001 - Calázio reescrito OE';
  await p.els.injectAllBtn.clicar(); await espera(150);
  ok(audios(p).length === 1, 'manual');
  const a = audios(p)[0].data.audio;
  ok(/OE/.test(a.conduta) && /Compressa morna digitada/.test(a.conduta), a.conduta);
  ok(a.diagnostico === 'H001 - Calázio reescrito OE', a.diagnostico);
  ok(!p.run('audioData.lado_pendente'), 'marca ficou depois de injetar');
});

teste('[LADO-TELA-10] suspensa por outro motivo: pergunta junto, preenche e não injeta', async () => {
  const p = montarPainel();
  p.run('paradaPorSilencioSemDespedida = false');
  await p.gravar();
  p.run('paradaPorSilencioSemDespedida = true');
  await p.parar(FALA_CAL);
  p.analises[0].ok(calazio()); await espera(150);
  ok(aberta(p), 'sem pergunta');
  await clicar(p, 0, 'OD');
  await espera(900);
  ok(!aberta(p) && p.injecoes().length === 0 && /OD/.test(p.els.diagnosticoRetornoField.value), 'injetou ou não preencheu');
  ok(/Injetar/.test(p.els.statusText.textContent), p.els.statusText.textContent);
  await p.els.injectAllBtn.clicar(); await espera(150);
  ok(audios(p).length === 1 && /OD/.test(audios(p)[0].data.audio.diagnostico), 'manual');
});

async function suspensaComCamera(p, resposta, fala) {
  await p.gravar();
  p.run('paradaPorSilencioSemDespedida = true');
  await p.parar(fala);
  p.analises[0].ok(resposta); await espera(150);
  p.run("cameraData = { tonometria: { od: '14', oe: '15' }, cid_refracao: ['H520 - Hipermetropia'] }; injectAll()");
  await espera(1200);
}
const FALA_SUSP = 'o senhor tem um terigio no olho direito a cornea a pupila e o cristalino estao normais a pressao tambem colirio lubrificante e retorno em seis meses';

teste('[SUSPENSA-CAMERA-1] retorno suspenso: a câmera leva só a medida; o resto entra com Injetar', async () => {
  const p = montarPainel();
  await suspensaComCamera(p, { tipo_consulta: 'retorno', dados: { retorno: 'x', diagnostico: 'H110 - Pterígio OD', conduta: 'Retorno em seis meses', biomicroscopia: 'OD: pterígio nasal' } }, FALA_SUSP);
  const c = p.injecoes();
  ok(c.length === 1 && c[0].data.exames.tonometria.od === 14 && !c[0].data.audio && !c[0].data.examesNormais, JSON.stringify(c));
  ok(!p.enviadas.some(m => m.action === 'searchCid'), 'lançou CID sem conferência');
  await p.els.injectAllBtn.clicar(); await espera(1200);
  const a = audios(p);
  ok(a.length === 1 && /OD: pterígio nasal/.test(a[0].data.examesNormais.biomicroscopia), JSON.stringify(a));
});

teste('[SUSPENSA-CAMERA-2] primeira consulta suspensa: o CID do ticket não puxa o diagnóstico do áudio', async () => {
  const p = montarPainel();
  await suspensaComCamera(p, { tipo_consulta: 'primeira_consulta', dados: { hda: 'x', diagnostico: 'H110 - Pterígio OD', conduta: 'Retorno em seis meses', biomicroscopia: 'OD: pterígio nasal' } }, FALA_SUSP);
  ok(p.injecoes().length === 1 && !p.injecoes()[0].data.examesNormais, JSON.stringify(p.injecoes()));
  ok(!p.enviadas.some(m => m.action === 'searchCid'), 'lançou CID sem conferência');
  ok(/Pterígio/.test(p.els.diagnosticoField.value), 'perdeu o diagnóstico do painel');
});

teste('[LADO-TELA-11] pausa de dilatação: a fase 1 só entra depois do olho e a pausa fica na fila', async () => {
  const p = montarPainel();
  await perguntando(p, { ...calazio(), dilatacaoDetectada: true }, FALA_CAL, { dilatacaoDetectada: true });
  await espera(500);
  ok(aberta(p) && p.injecoes().length === 0, 'injetou antes');
  await clicar(p, 0, 'AO');
  await espera(1500);
  ok(audios(p).length === 1 && /AO/.test(audios(p)[0].data.audio.diagnostico), JSON.stringify(audios(p)));
  const fila = p.store._shospDilatacaoPausas;
  ok(fila.length === 1 && /AO/.test(fila[0].audio.diagnostico), 'pausa: ' + JSON.stringify(fila));
});

teste('[LADO-TELA-12] reprocessamento da dilatação: espera o clique e só então tira a pausa da fila', async () => {
  const p = montarPainel({ _shospDilatacaoPausas: [{ id: 's', ts: Date.now(), motivo: 'dilatacao', transcript: FALA_CAL, retomar: false }] });
  p.run('cancelarDilatacao()'); await espera(50);
  p.analises[0].ok(calazio()); await espera(150);
  ok(aberta(p) && p.injecoes().length === 0 && p.store._shospDilatacaoPausas.length === 1, 'não esperou');
  await clicar(p, 0, 'OD');
  await espera(1200);
  ok(audios(p).length === 1 && /OD/.test(audios(p)[0].data.audio.diagnostico) && p.store._shospDilatacaoPausas.length === 0, 'não concluiu');
});

teste('[LADO-TELA-13] consulta guardada reaberta também pergunta e injeta depois do clique', async () => {
  const p = montarPainel();
  await p.gravar(); await p.parar(FALA_CAL);
  await p.gravar();
  p.analises[0].ok(calazio()); await espera(100);
  ok(!aberta(p), 'perguntou da consulta retida durante a gravação');
  await p.parar(FALA_B);
  p.analises[1].ok(resposta('DADO DE B', 'H521 - Miopia')); await espera(1500);
  await p.botao('Inserir na ficha aberta').clicar(); await espera(150);
  ok(aberta(p) && audios(p).length === 1, 'não perguntou');
  await clicar(p, 0, 'OE');
  await espera(1200);
  ok(audios(p).length === 2 && /Calázio OE/.test(audios(p)[1].data.audio.diagnostico) && p.guardadas().length === 0, JSON.stringify(audios(p)));
});

const bioJunta = () => calazio({ diagnostico: 'H001 - Calázio\nH110 - Pterígio', conduta: 'Retorno em um ano',
  biomicroscopia: 'calázio em pálpebra e pterígio nasal' });
const FALA_DUAS = 'o senhor tem um calazio e um pterigio. retorno em um ano. muito obrigado tchau';
const achar = (e, cond) => (cond(e) ? e : e.filhos.map(f => achar(f, cond)).find(Boolean));
const caixaExame = (p) => achar(tela(p), e => e.tag === 'textarea');
const pronto = (p) => achar(tela(p), e => e.tag === 'button' && e.textContent === 'Pronto, preencher');
const ajustando = async (p) => {
  await perguntando(p, bioJunta(), FALA_DUAS);
  await clicar(p, 0, 'OE'); await clicar(p, 1, 'OD'); await espera(150);
};
const digitar = (p, texto) => { const c = caixaExame(p); c.value = texto; c.disparar('input'); };

teste('[LADO-TELA-14] linhas de exame sem olho, AO e OD: recompõe OD e OE e injeta sozinho', async () => {
  const p = montarPainel();
  await perguntando(p, calazio({ diagnostico: 'H001 - Calázio\nH110 - Pterígio', conduta: 'Retorno em um ano',
    biomicroscopia: 'calázio em pálpebra superior\npterígio nasal' }), FALA_DUAS);
  await clicar(p, 0, 'AO'); await clicar(p, 1, 'OD'); await espera(1500);
  const bio = audios(p)[0].data.examesNormais.biomicroscopia;
  ok(bio === 'OD: calázio em pálpebra superior; pterígio nasal\nOE: calázio em pálpebra superior', bio);
});

teste('[LADO-TELA-15] exame inseparável: modo ajuste com caixa; "Pronto" preenche uma vez só', async () => {
  const p = montarPainel();
  await ajustando(p);
  ok(aberta(p) && p.injecoes().length === 0 && /Ajuste o olho/.test(tela(p).textContent) && /biomicroscopia/.test(tela(p).textContent), tela(p).textContent);
  ok(caixaExame(p).value === 'calázio em pálpebra e pterígio nasal', 'texto pela metade: ' + caixaExame(p).value);
  digitar(p, 'OD: pterígio nasal\nOE: calázio em pálpebra');
  ok(p.run('audioData.lado_pendente') === true, 'liberou antes da hora');
  const b = pronto(p);
  await Promise.all([b.clicar(), b.clicar()]); await espera(1500);
  ok(!aberta(p) && audios(p).length === 1 && audios(p)[0].data.examesNormais.biomicroscopia === 'OD: pterígio nasal\nOE: calázio em pálpebra', JSON.stringify(audios(p)));
});

teste('[LADO-TELA-16] modo ajuste: Injetar comum leva o exame editado; troca de ficha descarta', async () => {
  const p = montarPainel();
  await ajustando(p);
  digitar(p, 'OE: calázio em pálpebra');
  await p.els.injectAllBtn.clicar(); await espera(200);
  ok(!aberta(p) && audios(p)[0].data.examesNormais.biomicroscopia === 'OE: calázio em pálpebra', JSON.stringify(audios(p)));
  const q = montarPainel();
  await ajustando(q);
  const b = pronto(q);
  q.run("chrome.tabs.query = async () => [{ id: 2, url: 'https://sistema.shosp.com.br/', title: 'outra ficha', active: true }]");
  await b.clicar(); await espera(900);
  ok(!aberta(q) && q.injecoes().length === 0 && q.run('audioData') === null, 'injetou na outra ficha');
});

teste('[LADO-TELA-17] modo ajuste no reprocessamento: a pausa só sai da fila depois do "Pronto"', async () => {
  const p = montarPainel({ _shospDilatacaoPausas: [{ id: 's', ts: Date.now(), motivo: 'dilatacao', transcript: FALA_DUAS, retomar: false }] });
  p.run('cancelarDilatacao()'); await espera(50);
  p.analises[0].ok(bioJunta()); await espera(150);
  await clicar(p, 0, 'OE'); await clicar(p, 1, 'OD'); await espera(300);
  ok(p.injecoes().length === 0 && p.store._shospDilatacaoPausas.length === 1, 'não esperou o ajuste');
  await pronto(p).clicar(); await espera(1200);
  ok(audios(p).length === 1 && p.store._shospDilatacaoPausas.length === 0, 'não concluiu');
});

// ── TROCA DE PACIENTE ───────────────────────────────────────────────────────

teste('[CONS-1] gravação nova durante a análise: nada da anterior vai ao SHOSP nem às flags da nova', async () => {
  const p = montarPainel();
  await p.gravar(); await p.parar(FALA_A);
  ok(p.analises.length === 1, 'A deveria estar em análise');
  await p.gravar();
  ok(p.run('isRecording'), 'B deveria estar gravando');
  p.run(`recognizedText = ${JSON.stringify(FALA_B)}`);
  p.analises[0].ok(resposta('DADO DO PACIENTE A', 'H259 - Catarata senil'));
  await espera(1500);
  ok(p.injecoes().length === 0, 'dados de A foram enviados ao SHOSP');
  ok(!p.enviadas.some(m => m.action === 'searchCid'), 'CID de A foi buscado');
  ok(p.run('SessionFlags.catarataDetectada') === false, 'catarata de A marcou B');
  ok(p.run('recognizedText') === FALA_B && p.run('isRecording'), 'a gravação de B foi afetada');
  ok(p.guardadas().length === 1 && p.guardadas()[0].situacao === 'retida', 'A não ficou guardada');
  ok(p.botao('Inserir na ficha aberta'), 'sem botão para inserir A');
});

teste('[CONS-2] a consulta retida entra depois, por clique e confirmação, sem nova análise e sem dados de B', async () => {
  const p = montarPainel();
  await p.gravar(); await p.parar(FALA_A);
  await p.gravar();
  p.analises[0].ok(resposta('DADO DO PACIENTE A', 'H259 - Catarata senil'));
  await espera(50);
  await p.parar(FALA_B);
  p.analises[1].ok(resposta('DADO DO PACIENTE B', 'H521 - Miopia'));
  await espera(3500);
  ok(p.injecoes().length === 1 && p.injecoes()[0].data.audio.hda === 'DADO DO PACIENTE B', 'B não entrou sozinho');
  p.confirmar = false;
  await p.botao('Inserir na ficha aberta').clicar(); await espera(100);
  ok(p.injecoes().length === 1, 'entrou sem confirmação');
  p.confirmar = true;
  await p.botao('Inserir na ficha aberta').clicar(); await espera(2500);
  ok(p.analises.length === 2, 'gastou outra análise');
  const a = p.injecoes()[1];
  ok(a && a.data.audio.hda === 'DADO DO PACIENTE A', 'A não entrou');
  ok(!JSON.stringify(a.data).includes('PACIENTE B') && !/Miopia/.test(a.data.audio.diagnostico), 'dados de B em A');
  ok(p.guardadas().length === 0, 'A continuou guardada depois de entrar');
});

teste('[CONS-3] não começa a gravar enquanto a consulta anterior está sendo escrita no prontuário', async () => {
  const p = montarPainel(); p.demora = 800;
  await p.gravar(); await p.parar(FALA_A);
  p.analises[0].ok(resposta('Visão embaçada OD', 'H259 - Catarata senil'));
  await espera(200);
  await p.gravar();
  ok(p.run('isRecording') === false, 'gravou no meio da escrita');
  ok(/Aguarde/.test(p.els.statusText.textContent), 'sem aviso ao médico');
  await espera(1500);
  await p.gravar();
  ok(p.run('isRecording'), 'continuou bloqueado depois de terminar');
});

teste('[CONS-4] dilatação retida vai para a sala de espera e a pausa não contamina o próximo', async () => {
  const p = montarPainel();
  await p.gravar(); await p.parar(FALA_A, { dilatacaoDetectada: true });
  await p.gravar();
  p.analises[0].ok({ ...resposta('DADO DO PACIENTE A', null), dilatacaoDetectada: true });
  await espera(50);
  const fila = p.store._shospDilatacaoPausas || [];
  ok(fila.length === 1 && fila[0].retomar === false && fila[0].transcript === FALA_A, 'pausa de A errada: ' + JSON.stringify(fila));
  await p.parar(FALA_B);
  ok(p.analises[1].texto === FALA_B, 'texto de A foi anexado a B');
});

teste('[CONS-5] pausa armada por A é solta quando B começa a gravar', async () => {
  const p = montarPainel({ _shospDilatacaoPausas: [{ id: 'sA', ts: Date.now(), motivo: 'dilatacao', transcript: 'FASE 1 DE A', retomar: true, audio: { hda: 'HDA FASE 1 DE A' } }] });
  await p.gravar(); await p.parar(FALA_A);
  ok(p.analises[0].texto.includes('FASE 1 DE A'), 'A perdeu a fase 1');
  await p.gravar(); await p.parar(FALA_B);
  ok(p.analises[1].texto === FALA_B, 'fase 1 de A foi para B');
  p.analises[0].ok(resposta('DADO DO PACIENTE A', 'H259 - Catarata senil'));
  p.analises[1].ok(resposta('DADO DO PACIENTE B', 'H521 - Miopia', { conduta: 'Óculos' }));
  await espera(3500);
  ok(p.injecoes().length === 1 && !JSON.stringify(p.injecoes()[0]).includes('FASE 1 DE A'), 'B recebeu a fase 1 de A');
  await p.botao('Inserir na ficha aberta').clicar(); await espera(1500);
  ok(p.injecoes()[1].data.audio.hda === 'DADO DO PACIENTE A', 'A não entrou');
  ok((p.store._shospDilatacaoPausas || []).length === 0, 'pausa de A não foi concluída');
});

// ── PAUSA DE EXAME: SÓ CONTINUA COM O CLIQUE EM "RETOMAR" ────────────────────

const EXAME_A = 'estou com a visao embacada no olho direito. olha para baixo encosta o queixo';
const semDespedida = { consultaEncerradaDetectada: false };
const pausar = async (p, fala) => { await p.gravar(); await p.parar(fala, semDespedida); };
const retomarPausa = async (p) => {
  const achar = (e) => (e.tag === 'button' && e.textContent === 'Retomar' ? e : e.filhos.map(achar).find(Boolean));
  const b = achar(p.els.dilatacaoPausasContainer);
  ok(b, 'sem botão Retomar na sala de espera');
  await b.clicar(); await espera(50);
};

teste('[EXAM-PAUSA-1] pausa de exame nasce desarmada, aparece na sala de espera e a próxima gravação começa limpa', async () => {
  const p = montarPainel();
  await pausar(p, EXAME_A);
  const fila = p.store._shospDilatacaoPausas || [];
  ok(p.analises.length === 0, 'analisou exame em andamento');
  ok(fila.length === 1 && fila[0].motivo === 'exame' && fila[0].retomar === false && fila[0].transcript === EXAME_A, 'pausa errada: ' + JSON.stringify(fila));
  ok(/clique em Retomar antes de gravar/.test(p.els.statusText.textContent), 'sem instrução: ' + p.els.statusText.textContent);
  ok(/Pausa de exame/.test(p.els.dilatacaoPausasContainer.textContent), 'linha não apareceu');
  await p.gravar(); await p.parar(FALA_B);
  ok(p.analises[0].texto === FALA_B, 'texto anterior foi anexado: ' + p.analises[0].texto);
  ok(p.store._shospDilatacaoPausas.length === 1, 'o texto guardado se perdeu');
});

teste('[EXAM-PAUSA-2] depois do clique em Retomar a gravação anexa o texto guardado', async () => {
  const p = montarPainel();
  await pausar(p, EXAME_A);
  await retomarPausa(p);
  await p.gravar(); await p.parar(FALA_A);
  ok(p.analises[0].texto.startsWith(EXAME_A) && p.analises[0].texto.endsWith(FALA_A), 'não anexou: ' + p.analises[0].texto);
});

teste('[EXAM-PAUSA-3] exame ainda em andamento na retomada: a pausa volta a ficar desarmada', async () => {
  const p = montarPainel();
  await pausar(p, EXAME_A);
  await retomarPausa(p);
  await pausar(p, 'agora olha para cima e nao pisca');
  const fila = p.store._shospDilatacaoPausas;
  ok(fila.length === 1 && fila[0].retomar === false, 'continuou armada: ' + JSON.stringify(fila));
  ok(fila[0].transcript.includes(EXAME_A) && fila[0].transcript.includes('nao pisca'), 'perdeu texto');
  await p.gravar(); await p.parar(FALA_B);
  ok(p.analises[0].texto === FALA_B, 'texto de A foi para B');
});

teste('[EXAM-PAUSA-4] "retorno daqui um ou dois anos" não cria pausa', async () => {
  const p = montarPainel();
  await p.gravar(); await p.parar('a senhora tem miopia. retorno daqui um ou dois anos', semDespedida);
  ok(p.analises.length === 1 && !(p.store._shospDilatacaoPausas || []).length, 'criou pausa');
});

const armarDurante = async (dilatacao) => {
  const p = montarPainel();
  await p.gravar(); await p.parar(EXAME_A, { consultaEncerradaDetectada: false, dilatacaoDetectada: dilatacao });
  if (dilatacao) { p.analises[0].ok({ ...resposta('HDA DE A', null), dilatacaoDetectada: true }); await espera(3500); }
  const n = p.analises.length, inj = p.injecoes().length;
  await p.gravar(); await p.parar(FALA_B);
  await retomarPausa(p);
  p.analises[n].ok(resposta('HDA DE B', 'H521 - Miopia')); await espera(3500);
  ok(p.injecoes().length === inj + 1, 'B não entrou');
  ok(!JSON.stringify(p.injecoes()[inj]).includes('HDA DE A'), 'áudio de A na ficha de B');
  const fila = p.store._shospDilatacaoPausas || [];
  ok(fila.length === 1 && fila[0].transcript === EXAME_A && fila[0].retomar, 'pausa de A perdida: ' + JSON.stringify(fila));
};
teste('[EXAM-PAUSA-5] Retomar exame durante a análise de outro: a pausa sobrevive', () => armarDurante(false));
teste('[EXAM-PAUSA-6] Retomar dilatação durante a análise de outro: a pausa sobrevive', () => armarDurante(true));

for (const [n, lanca] of [[7, false], [8, true]]) {
  teste(`[EXAM-PAUSA-${n}] fila que não grava (${lanca ? 'erro' : 'muda'}): avisa e o texto fica em consultas guardadas`, async () => {
    const p = montarPainel();
    const local = p.run('chrome.storage.local'), set = local.set;
    local.set = (o, cb) => { if (!o._shospDilatacaoPausas) return set(o, cb); if (lanca) throw new Error('quota'); if (cb) cb(); };
    await pausar(p, EXAME_A);
    const st = p.els.statusText.textContent;
    ok(/NÃO foi possível guardar/.test(st) && !/texto guardado\./.test(st), 'status: ' + st);
    ok(p.guardadas().length === 1 && p.guardadas()[0].texto === EXAME_A && p.guardadas()[0].situacao === 'pendente', 'texto perdido: ' + JSON.stringify(p.guardadas()));
  });
}

teste('[EXAM-PAUSA-9] retomada que termina sem processar é desarmada, sem perder o texto', async () => {
  for (const motivo of ['exame', 'dilatacao']) {
    const slot = (id, texto, retomar) => ({ id, ts: Date.now(), motivo, transcript: texto, retomar });
    for (const fim of ['curta', 'vazia', 'sem fala', 'microfone']) {
      const p = montarPainel({ _shospDilatacaoPausas: [slot('a', EXAME_A, true), slot('c', 'texto de C', false)] });
      if (fim === 'microfone') {
        p.run("navigator.mediaDevices.getUserMedia = async () => { throw Object.assign(new Error('x'), { name: 'NotFoundError' }); }");
        await p.gravar();
      } else {
        await p.gravar();
        if (fim === 'vazia') p.run('stopRecording()'); // menos de 3 s
        else p.run(`recognizedText = ${JSON.stringify(fim === 'curta' ? 'oi oi' : '')}; sessionStartTime = Date.now() - 600000; stopRecording()`);
        // Retomar de outro paciente logo depois de parar: não é desta gravação.
        if (fim === 'curta') await p.run("DilatacaoPausas.marcarRetomada('c')");
      }
      await espera(200);
      const fila = p.store._shospDilatacaoPausas;
      const a = fila.find(s => s.id === 'a'), c = fila.find(s => s.id === 'c');
      ok(a && a.retomar === false && a.transcript === EXAME_A, `${motivo}/${fim}: ${JSON.stringify(fila)}`);
      ok(c.retomar === (fim === 'curta'), `${motivo}/${fim}: mexeu no outro`);
      if (fim !== 'curta') ok(/Retomar de novo/.test(p.els.statusText.textContent), `${motivo}/${fim}: ${p.els.statusText.textContent}`);
    }
  }
});

for (const [n, comDados] of [[1, false], [2, true]]) {
  teste(`[DIL-STORAGE-${n}] fila que não grava na dilatação (${comDados ? 'com dados' : 'só comando'}): aviso e texto mantido`, async () => {
    const p = montarPainel();
    const local = p.run('chrome.storage.local'), set = local.set;
    local.set = (o, cb) => { if (!o._shospDilatacaoPausas) return set(o, cb); if (cb) cb(); };
    await p.gravar(); await p.parar(EXAME_A, { dilatacaoDetectada: true });
    p.analises[0].ok({ ...resposta(comDados ? 'HDA DE A' : null, null, comDados ? {} : { conduta: null }), dilatacaoDetectada: true });
    await espera(3500);
    ok(p.injecoes().length === (comDados ? 1 : 0), 'injeção: ' + p.injecoes().length);
    ok(p.guardadas().length === 1 && p.guardadas()[0].texto === EXAME_A && p.guardadas()[0].situacao === 'pendente', 'texto perdido: ' + JSON.stringify(p.guardadas()));
    const aviso = p.run("document.getElementById('pausaNaoGuardada')");
    ok(aviso && /NÃO foi possível guardar a pausa de dilatação/.test(aviso.textContent) && aviso.style.color === '#dc2626', 'sem aviso');
  });
}

teste('[EXAM-PAUSA-10] erro de microfone continua visível junto do pedido de Retomar', async () => {
  const p = montarPainel({ _shospDilatacaoPausas: [{ id: 'a', ts: Date.now(), motivo: 'exame', transcript: EXAME_A, retomar: true }] });
  await p.gravar(); p.run('micMudoDetectado = true'); await p.parar(''); await espera(100);
  const st = p.els.statusText.textContent;
  ok(/Microfone mudo/.test(st) && /Retomar de novo/.test(st) && p.els.statusText.style.color === '#dc2626', st);
});

const filaMuda = (p) => {
  const local = p.run('chrome.storage.local'), set = local.set;
  local.set = (o, cb) => { if (!o._shospDilatacaoPausas) return set(o, cb); if (cb) cb(); };
  return () => { local.set = set; };
};
const dilatacao = (hda, dx = null) => ({ ...resposta(hda, dx), dilatacaoDetectada: true });

teste('[DIL-STORAGE-3] "Analisar de novo" não relança o C.I.D. já lançado, nem depois de outra gravação', async () => {
  const p = montarPainel();
  const soltar = filaMuda(p);
  const buscas = () => p.enviadas.filter(m => m.action === 'searchCid').length;
  await p.gravar(); await p.parar(EXAME_A, { dilatacaoDetectada: true });
  p.analises[0].ok(dilatacao('HDA DE A', 'H259 - Catarata senil')); await espera(6000);
  const antes = buscas();
  ok(antes > 0, 'C.I.D. não foi lançado');
  p.run('clearAll({ clearAudio: true, discardDilatacao: true })');
  await p.gravar(); await p.parar('oi oi', semDespedida);
  soltar();
  p.botao('Analisar de novo').clicar(); await espera(300);
  p.analises[1].ok(dilatacao('HDA DE A', 'H259 - Catarata senil')); await espera(6000);
  // Quem não clica de novo é o content script, pelo que o painel declara antes da busca.
  const i = p.enviadas.map(m => m.action).lastIndexOf('searchCid');
  ok(buscas() > antes, 'a nova análise não chegou à busca de C.I.D.');
  const declarado = p.enviadas.slice(0, i).filter(m => m.action === 'setInjectedCids').pop();
  ok(declarado.codes.includes('H259'), 'C.I.D. já lançado não foi declarado: ' + JSON.stringify(declarado.codes));
});

teste('[DIL-STORAGE-4] fila que não grava na retomada: a gravação seguinte não leva a fase 1, até Retomar de novo', async () => {
  const p = montarPainel({ _shospDilatacaoPausas: [{ id: 'a', ts: Date.now(), motivo: 'dilatacao', transcript: EXAME_A, retomar: true }] });
  const soltar = filaMuda(p);
  await p.gravar(); await p.parar(FALA_A, { dilatacaoDetectada: true });
  p.analises[0].ok(dilatacao('HDA DE A')); await espera(3500);
  await p.gravar(); await p.parar(FALA_B);
  ok(p.analises[1].texto === FALA_B, 'B recebeu a fase 1: ' + p.analises[1].texto);
  p.analises[1].ok(resposta('HDA DE B', null)); await espera(3500);
  soltar();
  await retomarPausa(p);
  await p.gravar(); await p.parar(FALA_A);
  ok(p.analises[2].texto.startsWith(EXAME_A), 'Retomar não liberou');
});

teste('[DIL-STORAGE-5] B começa durante a análise de A e a fila falha: faixa de A, sem mexer em B', async () => {
  const p = montarPainel();
  filaMuda(p);
  await p.gravar(); await p.parar(EXAME_A, { dilatacaoDetectada: true });
  await p.gravar();
  p.analises[0].ok(dilatacao('HDA DE A')); await espera(400);
  const faixa = () => p.run(`document.getElementById('pausaRetida-${p.guardadas()[0].id}')`);
  ok(faixa() && /NÃO foi possível guardar/.test(faixa().textContent) && faixa().style.color === '#dc2626', 'sem faixa');
  ok(p.run('isRecording') && p.els.statusText.textContent === 'Gravando...', 'mexeu na gravação de B');
  await p.parar(FALA_B);
  ok(faixa(), 'faixa sumiu');
});

teste('[CONS-6] C.I.D. da consulta anterior não segue na ficha nova e o médico é avisado', async () => {
  const p = montarPainel();
  await p.gravar(); await p.parar(FALA_A);
  p.analises[0].ok(resposta('Visão embaçada OD', 'H259 - Catarata senil\nH521 - Miopia\nH524 - Presbiopia'));
  for (let i = 0; i < 80 && !p.enviadas.some(m => m.action === 'searchCid'); i++) await espera(50);
  ok(p.enviadas.some(m => m.action === 'searchCid'), 'cadeia de CID não começou');
  await espera(30);
  await p.gravar();
  const antes = p.enviadas.filter(m => m.action === 'searchCid').length;
  await espera(2500);
  ok(p.enviadas.filter(m => m.action === 'searchCid').length === antes, 'CID de A buscado depois da troca');
  ok(p.run('_cidsLancadosNaSessao.size') === 0, 'CID de A marcado em B');
  const aviso = p.run(`document.getElementById('cidsNaoLancados')`);
  ok(aviso && /H521/.test(aviso.textContent), 'sem aviso dos CIDs que faltaram');
});

// ── CONSULTA PERDIDA ────────────────────────────────────────────────────────

teste('[CONS-7] análise que falha: consulta guardada, "Analisar de novo" funciona', async () => {
  const p = montarPainel();
  await p.gravar(); await p.parar(FALA_A);
  p.analises[0].falha(new Error('sem rede')); await espera(100);
  ok(/guardada/.test(p.els.statusText.textContent), 'status: ' + p.els.statusText.textContent);
  ok(p.guardadas()[0].texto === FALA_A && p.guardadas()[0].situacao === 'pendente', 'não ficou guardada');
  p.botao('Analisar de novo').clicar(); await espera(100);
  ok(p.analises.length === 2 && p.analises[1].texto === FALA_A, 'não reanalisou');
  p.analises[1].ok(resposta('Visão embaçada OD', 'H259 - Catarata senil')); await espera(1500);
  ok(p.injecoes().length === 1, 'não entrou'); ok(p.guardadas().length === 0, 'não saiu da lista');
});

teste('[CONS-8] falha + gravação seguinte: a consulta que falhou continua recuperável', async () => {
  const p = montarPainel();
  await p.gravar(); await p.parar(FALA_A);
  p.analises[0].falha(new Error('sem rede')); await espera(100);
  await p.gravar(); await p.parar(FALA_B);
  p.analises[1].ok(resposta('Rotina, quer trocar os óculos', 'H521 - Miopia')); await espera(3500);
  ok(p.injecoes().length === 1, 'B deveria entrar');
  ok(p.guardadas().length === 1 && p.guardadas()[0].texto === FALA_A, 'A foi perdida');
});

teste('[CONS-9] painel fechado no meio da análise: a consulta aparece ao reabrir', async () => {
  const p = montarPainel();
  await p.gravar(); await p.parar(FALA_A);
  const p2 = montarPainel(structuredClone(p.store)); await espera(50);
  ok(p2.botao('Analisar de novo'), 'não apareceu ao reabrir');
});

teste('[CONS-10] consulta que entra normalmente não deixa nada guardado; vencida some; descartar apaga', async () => {
  const p = montarPainel();
  await p.gravar(); await p.parar(FALA_A);
  ok(p.guardadas().length === 1, 'deveria guardar antes da análise');
  p.analises[0].ok(resposta('Visão embaçada OD', 'H259 - Catarata senil')); await espera(1500);
  ok(p.injecoes().length === 1 && p.guardadas().length === 0, 'sobrou texto de paciente no navegador');
  const velha = { id: 'v', texto: 'x', ts: Date.now() - 13 * 3600e3 }, nova = { id: 'n', texto: 'y', ts: Date.now() };
  const p2 = montarPainel({ _shospConsultasGuardadas: [velha, nova] }); await espera(50);
  ok((await p2.run('ConsultasGuardadas.listar()')).length === 1, 'vencida continuou na lista');
  await p2.botao('Descartar').clicar(); await espera(20);
  ok(p2.guardadas().length === 0, 'não apagou');
});

teste('[CONS-11] consulta segurada para conferência sai da lista quando o médico clica em Injetar', async () => {
  const p = montarPainel();
  await p.gravar(); await p.parar(FALA_A);
  p.analises[0].ok({ ...resposta('Visão embaçada OD', 'H259 - Catarata senil'), revisao_manual: true }); await espera(200);
  ok(p.injecoes().length === 0 && p.guardadas().length === 1, 'deveria segurar e guardar');
});

// ── EXAME NORMAL ────────────────────────────────────────────────────────────

const comGatilhoNormal = async (diag, extra, fala = FALA_A) => {
  const p = montarPainel();
  await p.gravar();
  p.run('SessionFlags.examesNormaisInjetados = true; SessionFlags.fundoscopiaDetectada = true;');
  await p.run('injectExamesNormaisDirect()');
  await p.parar('exames estao normais. ' + fala);
  p.analises[0].ok(resposta('Visão embaçada OD', diag, extra)); await espera(1500);
  // Achado de exame sem olho dito: a injeção espera o clique (LADO-TELA).
  if (aberta(p)) { await clicar(p, 0, 'OD'); await espera(1500); }
  return { p, aviso: p.run(`document.getElementById('exameContraditorio')`) };
};

teste('[CONS-12] pterígio com "olho calmo" já escrito: avisa e o botão pede para apagar aquele texto', async () => {
  const { p, aviso } = await comGatilhoNormal('H110 - Pterígio');
  ok(aviso && /biomicroscopia/.test(aviso.textContent) && !/fundoscopia/.test(aviso.textContent), 'aviso ausente ou errado');
  await p.botao('Apagar a biomicroscopia normal').clicar();
  const m = p.enviadas.find(x => x.action === 'removerExameNormal');
  ok(m && m.data.campo === 'biomicroscopia' && /olho calmo/i.test(m.data.texto), 'pedido errado: ' + JSON.stringify(m));
});

teste('[CONS-13] suspeita de glaucoma com fundo normal já escrito: avisa a fundoscopia', async () => {
  const { aviso } = await comGatilhoNormal('H400 - Suspeita de glaucoma', {},
    'visao embacada ha tres dias. a escavacao do nervo esta aumentada, o senhor tem suspeita de glaucoma. muito obrigado tchau');
  ok(aviso && /fundoscopia/.test(aviso.textContent), 'sem aviso');
});

teste('[CONS-14] sem contradição, ou já corrigido pela análise: nenhum aviso', async () => {
  ok(!(await comGatilhoNormal('H521 - Miopia')).aviso, 'aviso falso em miopia');
  const r = await comGatilhoNormal('H110 - Pterígio', { biomicroscopia: 'OD: pterígio nasal. OE: olho calmo' });
  ok(!r.aviso, 'avisou com o campo corrigido');
});

teste('[CONS-15] blefarite por voz não escreve fundo normal; escreve no fim se a fala sustenta', async () => {
  const rodar = async (fala) => {
    const p = montarPainel();
    await p.gravar();
    p.run('SessionFlags.blefariteInjetada = true; SessionFlags.examesNormaisInjetados = true;');
    await p.run('injectBlefariteDirect()');
    const ao_vivo = p.enviadas.find(m => m.action === 'injectExamesNormais').data;
    await p.parar(fala);
    p.analises[0].ok(resposta('Coceira nos olhos', 'H010 - Blefarite')); await espera(1500);
    return { ao_vivo, fim: p.injecoes()[0].data.examesNormais };
  };
  const sem = await rodar('coceira nos olhos. a senhora tem blefarite. muito obrigado tchau');
  ok(sem.ao_vivo.biomicroscopia && !sem.ao_vivo.fundoscopia, 'fundo normal escrito sem ter sido dito');
  ok(!sem.fim || !sem.fim.fundoscopia, 'fundo normal entrou no fim sem ter sido dito');
  const com = await rodar('coceira nos olhos. a senhora tem blefarite. o fundo de olho esta normal. muito obrigado tchau');
  ok(com.fim && com.fim.fundoscopia, 'fundo dito como normal ficou em branco');
});

teste('[CONS-16] na ficha, só apaga se o campo tiver exatamente o texto do gatilho', async () => {
  const src = fs.readFileSync(path.join(RAIZ, 'src', 'content.js'), 'utf8').replace(/\r\n/g, '\n');
  const ini = src.indexOf('  async removerExameNormal(data) {');
  const corpo = src.slice(ini, src.indexOf('\n  }\n', ini) + 4);
  const rodar = async (html) => {
    const editor = { innerHTML: html };
    const obj = new Function('extractTabNumber', 'setFroalaValueSynced', 'highlightElement', `return { ${corpo} };`)(
      () => 1, async (e, v) => { e.innerHTML = v; }, () => {});
    Object.assign(obj, { detector: { getTabId: () => 't' }, clickTab: async () => true, findFrElementsInTab: () => [editor], _toFroalaHtml: t => t.replace(/\n/g, '<br>') });
    return { r: await obj.removerExameNormal({ campo: 'biomicroscopia', texto: 'AO: olho calmo\ncórnea transparente' }), editor };
  };
  const igual = await rodar('<p>AO: olho calmo<br>córnea&nbsp;transparente</p>');
  ok(igual.r.success && igual.editor.innerHTML === '', 'não apagou o texto do gatilho');
  const editado = await rodar('<p>OD: pterígio. OE: olho calmo, córnea transparente</p>');
  ok(!editado.r.success && /pterígio/.test(editado.editor.innerHTML), 'apagou texto do médico');
});

// ── ANÁLISE INCOMPLETA ──────────────────────────────────────────────────────

teste('[CONS-17] história vazia segura a injeção; dilatação e história curta não', async () => {
  const rodar = async (resp, flags) => {
    const p = montarPainel();
    await p.gravar(); await p.parar(FALA_A, flags);
    p.analises[0].ok(resp); await espera(1500);
    return p;
  };
  const vazia = await rodar(resposta('', 'H259 - Catarata senil'));
  ok(vazia.injecoes().length === 0, 'injetou com HDA vazia');
  ok(/Não injetado/.test(vazia.els.processingStatus.textContent), 'sem aviso: ' + vazia.els.processingStatus.textContent);
  ok(vazia.guardadas().length === 1, 'não guardou');
  await vazia.run('injectAll(true)'); await espera(50);
  ok(vazia.injecoes().length === 1 && vazia.guardadas().length === 0, 'Injetar manual deveria funcionar e tirar da lista');
  ok((await rodar(resposta('Rotina', 'H521 - Miopia'))).injecoes().length === 1, 'segurou história curta');
  ok((await rodar({ ...resposta('', 'H521 - Miopia'), dilatacaoDetectada: true }, { dilatacaoDetectada: true })).injecoes().length === 1, 'segurou dilatação');
});

teste('[CONS-18] passado o prazo total, a API não começa outra tentativa', async () => {
  const p = montarPainel();
  p.run(`apiService.apiKey = 'x'; apiService._executeRequest = async () => { n++; throw new Error('timeout'); };
    apiService._sleep = async () => {}; apiService.getAPIKey = async () => 'x'; var n = 0;`);
  const chamar = (prazo) => p.run(`(async () => { n = 0; try { await apiService.callGeminiAPI([{ text: 'a' }], {}, { prazoTotalMs: ${prazo} }); } catch (e) {} return n; })()`);
  ok(await chamar(-1) === 1, 'tentou de novo fora do prazo');
  ok(await chamar(60000) === 4, 'deixou de tentar dentro do prazo');
});

(async () => {
  const rs = await Promise.all(casos.map(async c => {
    try { await c.fn(); return `✅  ${c.nome}`; } catch (e) { return `❌  ${c.nome}\n      └─ ${e.message}`; }
  }));
  rs.forEach(r => console.log(r));
  const falhas = rs.filter(r => r.startsWith('❌')).length;
  console.log(`\n  Total: ${rs.length}  |  ✅ ${rs.length - falhas}  |  ❌ ${falhas}`);
  process.exit(falhas ? 1 : 0);
})();
