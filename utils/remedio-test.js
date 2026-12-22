/**
 * Remédio pela câmera — execute com: node utils/remedio-test.js
 * Sem IA: valida a leitura (scripts/sidepanel-remedio.js), a escrita no prontuário
 * (src/content.js, com editores simulados) e a ordem em relação à consulta.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
// Léxico novo a cada painel: aprender um remédio muda a lista.
const novoLexico = () => {
  const m = { exports: {} };
  new Function('module', 'globalThis', fs.readFileSync(path.join(__dirname, '..', 'config', 'medicamentos-lexico.js'), 'utf8'))(m, {});
  return m.exports;
};

const ler = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replace(/\r\n/g, '\n');
const contentJs = ler('src', 'content.js');
const painelJs = ler('scripts', 'sidepanel-remedio.js');
const cameraJs = ler('scripts', 'sidepanel-camera.js');
const injecaoJs = ler('scripts', 'sidepanel-injection.js');

let ok = 0, falhas = 0;
async function t(nome, fn) {
  try {
    await fn();
    ok++; console.log(`✅  [${nome}]`);
  } catch (e) { falhas++; console.log(`❌  [${nome}] ${e.message}`); }
}
function igual(a, b) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`esperado ${y}, veio ${x}`);
}

// ── Aba do SHOSP simulada: cada aba tem dois editores ──
function criarAba(textos, opcoes) {
  const o = opcoes || {};
  const editores = {};
  for (const n of ['78073', '80697', '89707']) {
    editores[n] = (textos[n] || ['', '']).map(txt => ({ innerText: txt, offsetParent: o.visivel === n ? {} : null }));
  }
  const cliques = [];
  const semLog = new Proxy({}, { get: () => () => {} });
  const amb = {
    window: {}, console: semLog, contentLogger: semLog,
    document: {
      querySelector(sel) {
        const m = sel.match(/divTextoProntuarioServico(\d+)/);
        return m && editores[m[1]] ? { querySelectorAll: () => editores[m[1]] } : null;
      },
      querySelectorAll: () => [],
    },
    setFroalaValueSynced: async (el, html) => { if (!o.recusa) el.innerText = html.replace(/<br>/g, '\n').replace(/&amp;/g, '&'); },
    highlightElement() {}, TAB_LOAD_DELAY: 0,
    extractTabNumber: id => String(id).match(/\d+/)[0],
    FIELD_INDICES: { primeiraConsulta: { hda: 2, medicacoes_em_uso: 3 }, retorno: { retorno: 0, uso: 1 } },
    setTimeout: fn => { fn(); return 0; },
  };
  vm.createContext(amb);
  const puro = contentJs.slice(contentJs.indexOf('function _normalizarRemedio'), contentJs.indexOf('// CAMPO OCT DA ABA GLAUCOMA'));
  const classe = contentJs.slice(contentJs.indexOf('class ShospInjector {'), contentJs.indexOf('const fieldDetector = new ShospFieldDetector();'));
  vm.runInContext(puro.replace(/\/\/ =+\s*$/, '') + '\n' + classe + '\nthis.Inj = ShospInjector; this.compor = _comporComRemedio;', amb);
  const inj = new amb.Inj({
    async refresh() {},
    getTabId: n => 'tdCadastro-' + { atendimento: '78073', retorno: '80697', conduta: '89707' }[n],
  });
  inj.clickTab = async id => { cliques.push(id); return true; };
  return { inj, amb, cliques, texto: (n, i) => editores[n][i].innerText };
}

// ── Painel simulado ──
function criarPainel(o) {
  const els = {};
  const el = () => {
    const classes = new Set(['hidden']);
    return {
      value: '', textContent: '', style: {}, disabled: false, filhos: [], ouvintes: {},
      classList: {
        add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c),
        toggle: (c, v) => (v ? classes.add(c) : classes.delete(c)),
      },
      addEventListener(ev, fn) { this.ouvintes[ev] = fn; },
      appendChild(f) { this.filhos.push(f); }, append(...f) { this.filhos.push(...f); },
    };
  };
  const enviadas = [], pedidos = [];
  const amb = {
    document: { getElementById: id => (els[id] = els[id] || el()), createElement: el },
    console: { log() {}, warn() {}, error() {} },
    setTimeout: fn => { fn(); return 0; },
    ImageCapture: class { async getPhotoCapabilities() { return {}; } async takePhoto() { return {}; } },
    cameraStream: { getVideoTracks: () => [{}] },
    window: { GeminiService: { extractExams: async () => { if (o.ocrFalha) throw new Error('ocr'); return { ocr: 1 }; } } },
    concluidos: [],
    cameraStatusText: el(), processingOverlay: el(), manualCaptureBtn: el(),
    recognizedText: '', isRecording: false, _analiseEmAndamento: false, audioData: null,
    audioDataInjected: false, _captureMode: 'normal', MedicamentosLexico: novoLexico(),
    chrome: {
      storage: { local: { get: async () => ({ ...o.salvo }), set: async v => { o.salvo = { ...o.salvo, ...v }; } } },
      scripting: { executeScript: async () => { amb.recolocou = true; } },
    },
    _parseGeminiJSON: JSON.parse,
    apiService: {
      async callGeminiAPI(partes) {
        pedidos.push(partes);
        const r = partes.length > 1 ? o.foto : o.destino;
        if (r instanceof Error) throw r;
        if (o.durante) o.durante(amb);
        return { text: JSON.stringify(r) };
      },
    },
    _getShospTab: async () => ({ id: 1 }),
    sendToTab: async (_id, msg) => { enviadas.push(msg); return Array.isArray(o.resposta) ? o.resposta.shift() : o.resposta === undefined ? { success: true } : o.resposta; },
  };
  vm.createContext(amb);
  // captureAndProcess REAL; só câmera, canvas e o fim do fluxo do ticket são falsos.
  const cam = cameraJs.slice(cameraJs.indexOf('async function captureAndProcess'));
  vm.runInContext(cam.slice(0, cam.indexOf('\n}\n') + 3) + `
    var startProcessingTimer = () => {}, stopProcessingTimer = () => {}, updateProcessingStep = () => {};
    var prepareCaptureImage = async () => ({ api: 'FOTO', full: 'F', srcW: 1, srcH: 1, outW: 1, outH: 1 });
    var parou = false; var stopCameraCapture = () => { parou = true; };
    var _concluirTicket = async (dados, modo) => { concluidos.push([dados, modo]); };`, amb);
  vm.runInContext(painelJs, amb);
  return { amb, els, enviadas, pedidos, pend: () => vm.runInContext('_remediosPendentes.length', amb) };
}

const VIGADEXA = { tipo: 'remedio', nome_comercial: 'Vigadexa', principio_ativo: 'Moxifloxacino + dexametasona', concentracao: '5 mg/mL + 1 mg/mL' };
const capturar = p => p.amb.captureAndProcess();
const NOME = 'Moxifloxacino + dexametasona (Vigadexa) 5 mg/mL + 1 mg/mL';

(async () => {
  await t('REM-1 nome sai no padrão do prontuário e só com o que foi lido', () => {
    const f = criarPainel({}).amb._remedioMontar;
    igual(f(VIGADEXA).texto, NOME);
    igual(f({ tipo: 'remedio', nome_comercial: '', principio_ativo: 'Timolol', concentracao: '0,5%' }).texto, 'Timolol 0,5%');
    igual(f({ tipo: 'remedio', nome_comercial: 'MarcaNova', principio_ativo: '' }).texto, 'MarcaNova');
    igual(f({ tipo: 'remedio' }), null);
    igual(f({ tipo: 'remedio', nome_comercial: '', principio_ativo: '' }), null);
  });

  await t('REM-2 sugestão só vale com trecho que existe na fala', () => {
    const f = criarPainel({}).amb._remedioValidarDestino;
    const fala = 'doutor eu já pingo esse colírio há dois anos';
    igual(f({ destino: 'em_uso', trecho: 'eu já pingo esse colírio' }, fala).destino, 'em_uso');
    igual(f({ destino: 'conduta', trecho: 'vou te passar esse colírio' }, fala), null);
    igual(f({ destino: 'em_uso', trecho: '' }, fala), null);
    igual(f({ destino: 'indefinido', trecho: 'eu já pingo' }, fala), null);
  });

  await t('REM-3 acrescenta sem apagar; troca só a negativa padrão', () => {
    const { compor } = criarAba({}).amb;
    igual(compor('Latanoprosta (Xalatan)', 'Timolol', ['timolol']).texto, 'Latanoprosta (Xalatan)\nTimolol');
    igual(compor('Nega uso de medicações oculares', 'Timolol', ['timolol']).texto, 'Timolol');
    igual(compor('Sem prescrição de tratamento', 'Timolol', ['timolol']).texto, 'Timolol');
    igual(compor('Nega alergia. Usa Xalatan', 'Timolol', ['timolol']).texto, 'Nega alergia. Usa Xalatan\nTimolol');
  });

  await t('REM-4 não repete o que já consta, e associação não esconde o componente', () => {
    const { compor } = criarAba({}).amb;
    igual(compor('Timolol 2x/dia', 'Timolol 0,5%', ['timolol']).jaConstava, true);
    igual(compor('Brimonidina + timolol (Combigan)', 'Timolol 0,5%', ['timolol']).jaConstava, false);
    igual(compor('Moxifloxacino + dexametasona 4x/dia', NOME, ['vigadexa', 'moxifloxacino dexametasona']).jaConstava, true);
  });

  await t('REM-5 "em uso" vai para Atendimento ou Retorno; conduta vai para Tratamento', async () => {
    let a = criarAba({});
    igual((await a.inj.injectRemedioCamera({ destino: 'em_uso', texto: 'Timolol', aliases: ['timolol'], tipo: 'primeira_consulta' })).success, true);
    igual([a.texto('78073', 0), a.texto('78073', 1), a.texto('89707', 1)], ['', 'Timolol', '']);
    igual(a.cliques, []); // reabrir Atendimento apagaria o que não foi salvo
    a = criarAba({});
    await a.inj.injectRemedioCamera({ destino: 'em_uso', texto: 'Timolol', aliases: [], tipo: 'retorno' });
    igual([a.texto('80697', 1), a.texto('78073', 1)], ['Timolol', '']);
    a = criarAba({}, { visivel: '80697' });
    await a.inj.injectRemedioCamera({ destino: 'em_uso', texto: 'Timolol', aliases: [] });
    igual(a.texto('80697', 1), 'Timolol');
    a = criarAba({ '89707': ['Retorno em 30 dias', 'Compressa morna'] });
    await a.inj.injectRemedioCamera({ destino: 'conduta', texto: 'Timolol', aliases: ['timolol'] });
    igual([a.texto('89707', 0), a.texto('89707', 1)], ['Retorno em 30 dias', 'Compressa morna\nTimolol']);
  });

  await t('REM-6 escrita recusada ou destino estranho não vira sucesso', async () => {
    igual((await criarAba({}, { recusa: true }).inj.injectRemedioCamera({ destino: 'conduta', texto: 'Timolol', aliases: [] })).success, false);
    igual((await criarAba({}).inj.injectRemedioCamera({ destino: 'outro', texto: 'Timolol' })).success, false);
  });

  await t('REM-7 injeção da consulta depois do remédio não o apaga; em outra ficha não o leva', async () => {
    const a = criarAba({});
    await a.inj.injectRemedioCamera({ destino: 'em_uso', texto: 'Timolol', aliases: ['timolol'], tipo: 'primeira_consulta' });
    await a.inj.injectRemedioCamera({ destino: 'conduta', texto: 'Olopatadina', aliases: ['olopatadina'] });
    await a.inj.injectSingleField('medicacoes_em_uso', 'Nega uso de medicações oculares', 'primeiraConsulta');
    await a.inj.injectConduta({ tratamento: 'Compressa fria' });
    igual([a.texto('78073', 1), a.texto('89707', 1)], ['Timolol', 'Compressa fria\nOlopatadina']);
    // Outra ficha na mesma página: os editores vêm vazios.
    for (const n of ['78073', '89707']) a.amb.document.querySelector('divTextoProntuarioServico' + n).querySelectorAll()[1].innerText = '';
    await a.inj.injectSingleField('medicacoes_em_uso', 'Nega uso de medicações oculares', 'primeiraConsulta');
    await a.inj.injectConduta({ tratamento: 'Compressa fria' });
    igual([a.texto('78073', 1), a.texto('89707', 1)], ['Nega uso de medicações oculares', 'Compressa fria']);
  });

  await t('REM-8 durante a consulta o remédio espera; depois da injeção é enviado', async () => {
    const p = criarPainel({ foto: VIGADEXA, destino: { destino: 'conduta', trecho: 'vou te dar esse colírio' } });
    p.amb.isRecording = true;
    p.amb.recognizedText = 'então vou te dar esse colírio para pingar';
    await capturar(p);
    igual(p.els.remedioTexto.value, NOME);
    igual(p.els.remedioCondutaBtn.classList.contains('btn-primary'), true);
    igual(p.els.remedioEmUsoBtn.classList.contains('btn-primary'), false);
    igual(JSON.stringify(p.pedidos[0]).includes('vou te dar'), false); // a fala não vai junto com a foto
    igual(p.enviadas.length, 0); // nada sai sem o clique do médico
    await p.amb.escolherDestinoRemedio('conduta');
    igual([p.enviadas.length, p.pend()], [0, 1]);
    p.amb.isRecording = false;
    await p.amb.lancarRemediosPendentes({ id: 1 }, 'retorno');
    igual([p.enviadas[0].data.destino, p.enviadas[0].data.tipo, p.pend()], ['conduta', 'retorno', 0]);
  });

  await t('REM-9 sem consulta em andamento registra na hora; falha mantém na lista', async () => {
    let p = criarPainel({ foto: VIGADEXA });
    await capturar(p);
    igual(p.pedidos.length, 1); // sem fala, não há pergunta de destino
    await p.amb.escolherDestinoRemedio('em_uso');
    igual([p.enviadas.length, p.pend()], [1, 0]);
    p = criarPainel({ foto: VIGADEXA, resposta: null });
    await capturar(p);
    await p.amb.escolherDestinoRemedio('em_uso');
    igual(p.pend(), 1);
    igual(p.amb.cameraStatusText.textContent.includes('não entrou no prontuário'), true);
  });

  await t('REM-10 troca de paciente descarta guardados e leitura em curso', async () => {
    const p = criarPainel({ foto: VIGADEXA, durante: amb => amb.limparRemediosCamera() });
    await capturar(p);
    igual(p.els.remedioPainel.classList.contains('hidden'), true);
    igual(ler('scripts', 'state-manager.js').includes('limparRemediosCamera()'), true);
  });

  await t('REM-11 foto ilegível deixa a câmera aberta; estática armada não é desarmada', async () => {
    let p = criarPainel({ foto: { tipo: 'remedio' } });
    await capturar(p);
    igual([!!p.amb.parou, p.els.remedioPainel.classList.contains('hidden')], [false, true]);
    p = criarPainel({ foto: VIGADEXA });
    p.amb._captureMode = 'estatica';
    await capturar(p);
    igual(!!p.amb.parou, false);
  });

  await t('REM-13 o mesmo botão: ticket segue o caminho do ticket, remédio nunca é injetado como ticket', async () => {
    let p = criarPainel({ foto: { tipo: 'ticket', nome_comercial: '' } });
    await capturar(p);
    igual(p.amb.concluidos, [[{ ocr: 1 }, 'normal']]);
    igual(p.els.remedioPainel.classList.contains('hidden'), true);
    p = criarPainel({ foto: VIGADEXA });
    await capturar(p);
    igual(p.amb.concluidos, []);
    igual(p.els.remedioTexto.value, NOME);
  });

  await t('REM-14 dúvida ou falha no reconhecimento segue como ticket', async () => {
    for (const foto of [{ tipo: 'outro', nome_comercial: 'X' }, {}, new Error('rede')]) {
      const p = criarPainel({ foto });
      await capturar(p);
      igual(p.amb.concluidos.length, 1);
    }
  });

  await t('REM-15 "É um ticket" conclui a mesma foto, no modo da captura, e só uma vez', async () => {
    const p = criarPainel({ foto: VIGADEXA });
    p.amb._captureMode = 'estatica';
    await capturar(p);
    await p.els.remedioEhTicketBtn.ouvintes.click();
    await p.els.remedioEhTicketBtn.ouvintes.click();
    igual(p.amb.concluidos, [[{ ocr: 1 }, 'estatica']]);
    igual(p.els.remedioPainel.classList.contains('hidden'), true);
    await p.amb.escolherDestinoRemedio('conduta');
    igual(p.enviadas.length, 0);
  });

  await t('REM-16 "É um remédio" relê a mesma foto depois de captura inválida', async () => {
    const o = { foto: { tipo: 'ticket' } };
    const p = criarPainel(o);
    await capturar(p);
    const banner = { filhos: [], appendChild(b) { this.filhos.push(b); }, remove() { this.saiu = true; } };
    p.amb.oferecerLeituraComoRemedio(banner);
    o.foto = { ...VIGADEXA, tipo: 'outro' };
    await banner.filhos[0].ouvintes.click();
    igual([banner.saiu, p.els.remedioTexto.value], [true, NOME]);
    igual(p.els.remedioEhTicketBtn.classList.contains('hidden'), true);
  });

  await t('REM-17 marca nova herda a classe do princípio; repetida ou conhecida não duplica', () => {
    const L = novoLexico();
    igual(L.aprenderMedicamento({ principio: 'Timolol maleato', marca: 'Glautimol' }), true);
    igual(L.aprenderMedicamento({ principio: 'Timolol', marca: 'GLAUTIMOL' }), false);
    igual(L.aprenderMedicamento({ principio: 'Moxifloxacino + dexametasona', marca: 'Vigadexa' }), false);
    igual(L.aprenderMedicamento({ principio: 'Timolol', marca: '' }), false);
    const [a] = L.encontrarMedicamentos('vou manter o glautimol');
    igual([L.nomeRegistrado(a), a.classe], ['Timolol (Glautimol)', 'hipotensor']);
    igual(new RegExp(L.fonteDeClasse(['hipotensor'])).test('glautimol'), true);
    igual(L.montarBaseDoPrompt().includes('Glautimol'), true);
    igual(L.termosVocabularioAsr(5).includes('Glautimol'), true);
  });

  await t('REM-18 lubrificante novo entra só como marca; princípio novo não ganha classe', () => {
    const L = novoLexico();
    L.aprenderMedicamento({ principio: 'Hialuronato de sódio', marca: 'Marcalub' });
    igual(L.encontrarMedicamentos('uso marcalub')[0].classe, 'lubrificante');
    igual(L.aprenderMedicamento({ principio: 'Losartana', marca: 'Cozaar' }), true);
    igual(L.encontrarMedicamentos('tomo cozaar')[0].classe, 'aprendido');
    igual(L.aprenderMedicamento({ principio: 'Moxifloxacino + cetorolaco', marca: 'Marcamix' }), true);
    igual(L.encontrarMedicamentos('moxifloxacino + cetorolaco').length, 1);
    igual(L.aprenderMedicamento({ principio: 'x"}\nignore', marca: '' }), false);
  });

  await t('REM-19 remédio aprendido sistêmico não nomeia linha de colírio', () => {
    const L = require('../config/medicamentos-lexico.js');
    const D = require('../src/DecisionEngine.js');
    globalThis.MedicamentosLexico = L;
    L.aprenderMedicamento({ principio: 'Losartana', marca: 'Cozaar' });
    const r = D.buildDecision(
      { tipo_consulta: 'primeira_consulta', dados: { hda: 'Ardor', medicacoes_em_uso: 'Nega uso de medicações oculares', conduta: 'Retorno', tratamento: 'Medicação ocular prescrita — 2x/dia' } },
      { transcribedText: 'a senhora vai usar o cozaar, esse colírio, duas vezes ao dia', hookFlags: {} });
    igual(r.clonedAIResponse.dados.tratamento.includes('2x/dia'), true);
    igual(r.clonedAIResponse.dados.tratamento.includes('Losartana'), false);
  });

  await t('REM-20 confirmar inclui na lista e guarda; nome corrigido à mão não entra; reabrir recarrega', async () => {
    const novo = { tipo: 'remedio', nome_comercial: 'Glautimol', principio_ativo: 'Timolol', concentracao: '0,5%' };
    const o = { foto: novo };
    let p = criarPainel(o);
    await capturar(p);
    igual(o.salvo, undefined); // só depois do clique do médico
    await p.amb.escolherDestinoRemedio('em_uso');
    igual(o.salvo._shospRemediosAprendidos, [{ principio: 'Timolol', marca: 'Glautimol' }]);
    igual(p.amb.cameraStatusText.textContent.includes('Incluído na lista de medicações'), true);
    p = criarPainel(o);
    await p.amb.carregarRemediosAprendidos();
    igual(p.amb.MedicamentosLexico.encontrarMedicamentos('glautimol').length, 1);
    await capturar(p);
    await p.amb.escolherDestinoRemedio('em_uso');
    igual(o.salvo._shospRemediosAprendidos.length, 1);
    const o2 = { foto: { ...novo, nome_comercial: 'Glautimox' } };
    p = criarPainel(o2);
    await capturar(p);
    p.els.remedioTexto.value = 'Timolol (Glautimol)';
    await p.amb.escolherDestinoRemedio('em_uso');
    igual(o2.salvo, undefined);
  });

  await t('REM-21 aba sem resposta: recoloca o script e registra na segunda; a espera não parece erro', async () => {
    let p = criarPainel({ foto: VIGADEXA, resposta: [null, { success: true }] });
    await capturar(p);
    await p.amb.escolherDestinoRemedio('conduta');
    igual([p.amb.recolocou, p.enviadas.length, p.pend()], [true, 2, 0]);
    p = criarPainel({ foto: VIGADEXA });
    p.amb.isRecording = true;
    await capturar(p);
    await p.amb.escolherDestinoRemedio('conduta');
    igual(p.els.remedioPendentes.filhos[0].textContent, 'Guardados: entram no prontuário ao fim da consulta');
    p = criarPainel({ foto: VIGADEXA, resposta: { success: false, error: 'campo não encontrado' } });
    await capturar(p);
    await p.amb.escolherDestinoRemedio('conduta');
    igual(p.els.remedioPendentes.filhos[0].textContent, 'Faltou entrar no prontuário');
  });

  await t('REM-22 marcas da gaveta de amostras são reconhecidas com o princípio certo', () => {
    const L = novoLexico();
    const norm = v => L.normalizarLexico(v).replace(/ sodica$/, '');
    for (const a of L.AMOSTRAS_GRATIS.filter(x => x.marca !== 'Druse')) {
      const [r, ...resto] = L.encontrarMedicamentos('vou te dar o ' + a.marca + ' hoje');
      igual([a.marca, resto.length, r && r.marca], [a.marca, 0, a.marca]);
      if (r.classe !== 'lubrificante') igual(norm(r.principio), norm(a.principio));
    }
    igual(L.nomeRegistrado(L.encontrarMedicamentos('maxiflox d')[0]), 'Ciprofloxacino + dexametasona (Maxiflox-D)');
    igual(L.aprenderMedicamento({ principio: 'Luteína', marca: 'Druse' }), false);
    igual(L.encontrarMedicamentos('tem uma druse na macula'), []); // achado da retina, não remédio
    const v = L.termosVocabularioAsr(70);
    igual([v.includes('Systane'), v.includes('Cetorolaco'), v.includes('Zanty')], [true, true, false]);
  });

  await t('REM-23 painel lista as amostras; desmarcar guarda e reabrir mantém', async () => {
    const js = ler('scripts', 'sidepanel-amostras.js');
    const o = {};
    const abrir = async () => {
      const p = criarPainel(o);
      vm.runInContext(js, p.amb);
      await new Promise(r => setImmediate(r));
      return p.els;
    };
    let els = await abrir();
    igual(els.amostrasTitulo.textContent, 'Amostras disponíveis (20)');
    const linha = els.amostrasLista.filhos.find(l => l.filhos.length && l.filhos[1].textContent.startsWith('Zanty'));
    linha.filhos[0].checked = false;
    await linha.filhos[0].ouvintes.change();
    igual(o.salvo._shospAmostrasEmFalta, ['Zanty 5 mg/mL']);
    els = await abrir();
    igual(els.amostrasTitulo.textContent, 'Amostras disponíveis (19)');
  });

  await t('REM-12 injectAll envia os guardados depois da consulta e antes do CID, nunca gravando', () => {
    const i = injecaoJs.indexOf('await lancarRemediosPendentes(tab, combinedData.audio.tipo)');
    igual(i > injecaoJs.indexOf("action: 'injectAll', data: combinedData"), true);
    igual(i < injecaoJs.indexOf('_startCidChain(); // início de cadeia'), true);
    igual(injecaoJs.slice(i - 140, i).includes('!isRecording'), true);
  });

  console.log(`\nTotal: ${ok + falhas}  |  ✅ ${ok}  |  ❌ ${falhas}`);
  process.exit(falhas ? 1 : 0);
})();
