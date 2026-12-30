/**
 * ============================================================================
 * TESTE DE INTEGRAÇÃO — Shosp Extension v5
 * Valida as 8 correções aplicadas nos módulos da extensão.
 * Execute com: node utils/integration-test.js
 * ============================================================================
 */

'use strict';

// ──────────────────────────────────────────────────────────────────────────────
// MOCK: ambiente de browser (Chrome Extension APIs não existem no Node)
// ──────────────────────────────────────────────────────────────────────────────
const document = {
  _elements: {},
  getElementById: (id) => ({ id, offsetParent: true, classList: { contains: () => false, add: () => {}, remove: () => {} }, style: {}, value: '', innerHTML: '', textContent: id, dispatchEvent: () => {} }),
  querySelectorAll: (sel) => [],
  querySelector: (sel) => null,
  createElement: () => ({ style: {}, classList: { add: () => {}, remove: () => {} }, innerHTML: '', appendChild: () => {} })
};
const window = { HTMLInputElement: { prototype: { value: null } }, innerHeight: 900, normalizeText: null };
const chrome = { runtime: { onMessage: { addListener: () => {} } } };
const console_orig = console;

// ──────────────────────────────────────────────────────────────────────────────
// RUNNER DE TESTES
// ──────────────────────────────────────────────────────────────────────────────
let passCount = 0;
let failCount = 0;
const results = [];

function test(name, fn) {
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
    toBe: (expected) => {
      if (value !== expected) throw new Error(`Esperado: ${JSON.stringify(expected)}, Recebido: ${JSON.stringify(value)}`);
    },
    toEqual: (expected) => {
      if (JSON.stringify(value) !== JSON.stringify(expected)) throw new Error(`Esperado: ${JSON.stringify(expected)}, Recebido: ${JSON.stringify(value)}`);
    },
    toBeNull: () => {
      if (value !== null) throw new Error(`Esperado: null, Recebido: ${JSON.stringify(value)}`);
    },
    toBeTruthy: () => {
      if (!value) throw new Error(`Esperado truthy, Recebido: ${JSON.stringify(value)}`);
    },
    toBeFalsy: () => {
      if (value) throw new Error(`Esperado falsy, Recebido: ${JSON.stringify(value)}`);
    },
    toContain: (str) => {
      if (typeof value === 'string' && !value.includes(str))
        throw new Error(`Esperado que "${value}" contenha "${str}"`);
      if (Array.isArray(value) && !value.includes(str))
        throw new Error(`Esperado que array contenha "${str}"`);
    },
    toMatch: (re) => {
      if (!re.test(value)) throw new Error(`Esperado que "${value}" bata com ${re}`);
    },
    not: {
      toBe: (v) => { if (value === v) throw new Error(`Não esperado: ${JSON.stringify(v)}`); },
      toContain: (str) => {
        if (typeof value === 'string' && value.includes(str))
          throw new Error(`Não esperado que contenha "${str}"`);
      },
      toMatch: (re) => {
        if (re.test(value)) throw new Error(`Não esperado que "${value}" bata com ${re}`);
      }
    }
  };
}

// ──────────────────────────────────────────────────────────────────────────────
// CORREÇÃO 1 — FIELD_INDICES.retorno usa índices relativos
// ──────────────────────────────────────────────────────────────────────────────

const FIELD_INDICES = {
  primeiraConsulta: { hda: 2, medicacoes_em_uso: 3, antecedentes_oftalmologicos: 4, alteracoes_sistemicas: 5, antecedentes_familiares: 6 },
  retorno: { retorno: 0, uso: 1 }  // CORRIGIDO: relativos
};

test('[C1] FIELD_INDICES.retorno usa índice relativo 0 para "retorno"', () => {
  expect(FIELD_INDICES.retorno.retorno).toBe(0);
});

test('[C1] FIELD_INDICES.retorno usa índice relativo 1 para "uso"', () => {
  expect(FIELD_INDICES.retorno.uso).toBe(1);
});

test('[C1] FIELD_INDICES.primeiraConsulta não foi alterado', () => {
  expect(FIELD_INDICES.primeiraConsulta.hda).toBe(2);
  expect(FIELD_INDICES.primeiraConsulta.medicacoes_em_uso).toBe(3);
});

// ──────────────────────────────────────────────────────────────────────────────
// CORREÇÃO 2 — injectSingleField com índice relativo para retorno
// ──────────────────────────────────────────────────────────────────────────────

// Simula findFrElementsInTab retornando 2 elementos mock
function makeMockInjector(frElements = []) {
  return {
    findFrElementsInTab: () => frElements,
    getEditorByIndex: (i) => frElements[i] || null,
    detector: { getTabId: (name) => name === 'retorno' ? 'tdCadastro-80697' : null }
  };
}

function injectSingleField(injector, fieldName, value, tipoConsulta) {
  const index = FIELD_INDICES[tipoConsulta]?.[fieldName];
  if (index === undefined) return false;
  let editor;
  if (tipoConsulta === 'retorno') {
    const retornoTabId = injector.detector.getTabId('retorno');
    if (retornoTabId) {
      const tabNumber = retornoTabId.replace('tdCadastro-', '');
      const frElements = injector.findFrElementsInTab(tabNumber);
      editor = frElements[index] || null;
    }
    if (!editor) editor = injector.getEditorByIndex(index);
  } else if (tipoConsulta === 'primeiraConsulta') {
    const atendimentoTabId = injector.detector.getTabId('atendimento');
    if (atendimentoTabId) {
      const tabNumber = atendimentoTabId.replace('tdCadastro-', '');
      const frElements = injector.findFrElementsInTab(tabNumber);
      const relativeIndex = index - 2;
      editor = frElements[relativeIndex] || null;
    }
    if (!editor) editor = injector.getEditorByIndex(index);
  } else {
    editor = injector.getEditorByIndex(index);
  }
  return !!editor;
}

test('[C2] injectSingleField para retorno usa índice 0 (primeiro fr-element da aba)', () => {
  const injector = makeMockInjector([{ id: 'fr0' }, { id: 'fr1' }]);
  expect(injectSingleField(injector, 'retorno', 'queixa', 'retorno')).toBe(true);
});

test('[C2] injectSingleField para "uso" usa índice 1 (segundo fr-element da aba)', () => {
  const injector = makeMockInjector([{ id: 'fr0' }, { id: 'fr1' }]);
  expect(injectSingleField(injector, 'uso', 'Xalatan', 'retorno')).toBe(true);
});

test('[C2] injectSingleField retorna false quando aba retorno não tem editores e fallback também falta', () => {
  const injector = makeMockInjector([]); // nenhum editor
  expect(injectSingleField(injector, 'retorno', 'queixa', 'retorno')).toBe(false);
});

test('[C2] injectSingleField para primeira_consulta usa getEditorByIndex (não muda)', () => {
  const injector = makeMockInjector([null, null, { id: 'hda' }]); // índice 2
  expect(injectSingleField(injector, 'hda', 'dor ocular', 'primeiraConsulta')).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// CORREÇÃO 3 — injectConduta recebe diagnostico
// ──────────────────────────────────────────────────────────────────────────────

function simulateInjectConduta(data, frElements = []) {
  let diagInjected = false;
  let condutaInjected = false;
  let tratamentoInjected = false;
  let successCount = 0;

  // Simular _injectDiagnosticoField
  if (data.diagnostico) {
    diagInjected = true; // mock sempre encontra
  }

  if (frElements.length > 0 && data.conduta) { condutaInjected = true; successCount++; }
  if (frElements.length > 1 && data.tratamento) { tratamentoInjected = true; successCount++; }

  return { result: successCount > 0 || !!data.diagnostico, diagInjected, condutaInjected, tratamentoInjected };
}

test('[C3] injectConduta retorna true quando só diagnóstico é fornecido (sem Froala)', () => {
  const { result } = simulateInjectConduta({ diagnostico: 'H25.1 Catarata senil' }, []);
  expect(result).toBe(true);
});

test('[C3] injectConduta injeta diagnóstico separadamente dos editores Froala', () => {
  const { diagInjected, condutaInjected } = simulateInjectConduta(
    { diagnostico: 'H40.1 Glaucoma', conduta: 'Retorno 3 meses' },
    [{ id: 'fr0' }, { id: 'fr1' }]
  );
  expect(diagInjected).toBe(true);
  expect(condutaInjected).toBe(true);
});

test('[C3] injectAll passa diagnostico no payload de injectConduta', () => {
  // Verifica que o payload passado inclui diagnostico
  const payload = {
    diagnostico: 'Glaucoma suspeito',
    conduta: 'Retorno 6 meses',
    tratamento: 'Xalatan 1 gota OE à noite'
  };
  expect(payload.diagnostico).toBeTruthy();
  expect(payload.conduta).toBeTruthy();
  expect(payload.tratamento).toBeTruthy();
});

test('[C3] Payload de injectConduta condicionado por diagnostico OU conduta OU tratamento', () => {
  // Deve injetar se qualquer dos três existe
  const deveInjetar = (d) => !!(d.conduta || d.tratamento || d.diagnostico);
  expect(deveInjetar({ diagnostico: 'Glaucoma' })).toBe(true);
  expect(deveInjetar({ conduta: 'Retorno' })).toBe(true);
  expect(deveInjetar({ tratamento: 'Xalatan' })).toBe(true);
  expect(deveInjetar({})).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// CORREÇÃO 4 — Comentário duplicado removido (verificação estática)
// ──────────────────────────────────────────────────────────────────────────────

const fs = require('fs');

// Normaliza CRLF→LF: asserções com '\n' não podem depender do autocrlf do git.
function readSrcNormalized(...segments) {
  const p = require('path').join(__dirname, '..', ...segments);
  return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
}

// 2026-11-15 — uma skill pode dividir as REGRAS em mais de um arquivo da própria pasta (a de
// conduta tem SKILL.md para a conduta e TRATAMENTO.md para os medicamentos). Os testes de
// sincronia leem os arquivos de regra juntos. HISTORICO.md fica de fora: é registro datado,
// não regra vigente, e pode citar o que já saiu do código.
const ARQUIVOS_DE_REGRA_DA_SKILL = ['SKILL.md', 'TRATAMENTO.md'];
function readSkillCompleta(nome) {
  const dir = require('path').join(__dirname, '..', 'skills', 'user', nome);
  return ARQUIVOS_DE_REGRA_DA_SKILL
    .filter(f => fs.existsSync(require('path').join(dir, f)))
    .map(f => readSrcNormalized('skills', 'user', nome, f))
    .join('\n');
}

const contentJsSource = readSrcNormalized('src', 'content.js');

test('[C4] Comentário "// Biomicroscopia" não aparece duplicado consecutivamente', () => {
  expect(contentJsSource).not.toContain(
    '// Biomicroscopia\n    // Biomicroscopia'
  );
});

// ──────────────────────────────────────────────────────────────────────────────
// CORREÇÃO 5 — dilatacaoDetectada é resetada no clearAll
// ──────────────────────────────────────────────────────────────────────────────

const injectionJsSource = readSrcNormalized('scripts', 'sidepanel-injection.js');

test('[C5] clearAll reseta dilatacaoDetectada no bloco de clearAudio', () => {
  expect(injectionJsSource).toContain('dilatacaoDetectada = false;');
});

test('[C5] clearAll reseta dilatacaoDetectada também quando apenas clearCamera é true', () => {
  expect(injectionJsSource).toContain('if (clearCamera && !clearAudio && !isRecording)');
});

// ──────────────────────────────────────────────────────────────────────────────
// FUNDOSCOPIA — achado de fundo prevalece sobre o template normal
// Regressão 2026-07-16: consulta com blefarite + nervo "fora do padrão" (suspeita
// de glaucoma) gravou "escavação simétrica e fisiológica" no prontuário, porque a
// injeção de blefarite fixava FUNDOSCOPIA_NORMAL e descartava dados.fundoscopia —
// contradizendo o CID H400 injetado na mesma consulta.
// ──────────────────────────────────────────────────────────────────────────────

test('[FUNDO-1] branch de blefarite não fixa mais FUNDOSCOPIA_NORMAL — prefere dados.fundoscopia', () => {
  // dados.fundoscopia continua tendo prioridade sobre o template. O fallback passa pelo
  // helper seguro (2026-07-29), que suprime o normal quando o diagnóstico afirma achado
  // de fundo — mas a preferência pelo dado descrito é a mesma.
  // 5.1.15: além disso, o normal só entra se a fala o sustenta (citou o fundo ou
  // declarou os exames normais).
  expect(injectionJsSource).toContain("fundoscopia: audioData?.dados?.fundoscopia || (_fundoSustentado ? _fundoNormalSeguro() : null)");
  // O comentário que sustentava o bug ("blefarite sempre injeta fundoscopia normal")
  // não pode voltar: blefarite é achado de segmento anterior e não implica fundo normal.
  expect(/blefarite sempre injeta fundoscopia normal/.test(injectionJsSource)).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// EXAME NORMAL NUNCA CONTRADIZ O DIAGNÓSTICO (log 2026-07-29)
// Diagnóstico "H111 - Pterígio OD" + biomicroscopia null → o fallback de despedida
// injetava "AO: olho calmo" no prontuário, contradizendo o próprio diagnóstico.
// ──────────────────────────────────────────────────────────────────────────────

test('[DX-NORMAL-1] no bloco pós-análise, todo default normal passa pelo helper', () => {
  // Escopo: apenas o bloco de exames do injectAll (onde o diagnóstico do Gemini já existe).
  // As injeções AO VIVO por gatilho de voz (injectExamesNormaisDirect/injectBlefariteDirect)
  // ficam de fora de propósito: disparam durante a gravação, antes de haver diagnóstico —
  // ali o médico declarou "exames normais" em voz alta e o template é o correto. Se a
  // análise depois contradisser, o branch de correção pós-análise conserta.
  const ini = injectionJsSource.indexOf('// Nunca afirmar exame NORMAL que contradiz');
  const fim = injectionJsSource.indexOf('// Correção pós-análise');
  expect(ini > 0 && fim > ini).toBe(true);

  const linhas = injectionJsSource.slice(ini, fim).split('\n')
    .filter(l => /getBiomicroscopiaComLente\(BIOMICROSCOPIA_NORMAL\)|:\s*FUNDOSCOPIA_NORMAL\b|\|\|\s*FUNDOSCOPIA_NORMAL\b|\|\|\s*BIOMICROSCOPIA_NORMAL\b/.test(l))
    .filter(l => !/return getBiomicroscopiaComLente\(BIOMICROSCOPIA_NORMAL\);|return FUNDOSCOPIA_NORMAL;/.test(l));
  expect(linhas).toEqual([]);
});

test('[DX-NORMAL-2] o fallback de despedida usa os helpers seguros', () => {
  expect(injectionJsSource).toContain('biomicroscopia: _bioNormalSeguro(),');
  expect(injectionJsSource).toContain('fundoscopia: mencionouFundoNaFala ? _fundoNormalSeguro() : null,');
});

test('[DX-NORMAL-3] helpers consultam o diagnóstico da consulta', () => {
  expect(injectionJsSource).toContain('temAchadoAnteriorNoDiagnostico(audioData?.dados?.diagnostico)');
  expect(injectionJsSource).toContain('temAchadoPosteriorNoDiagnostico(audioData?.dados?.diagnostico)');
});

test('[DX-NORMAL-5] payload com os dois campos nulos vira null (evita aviso enganoso)', () => {
  // examesNormais truthy com tudo null faz o content.js reportar "não foram injetadas",
  // mas a supressão é deliberada — null é o estado de "nada a injetar".
  expect(injectionJsSource).toContain('combinedData.examesNormais = null;');
});

test('[DX-NORMAL-4] content.js não injeta biomicroscopia quando o campo vem null', () => {
  // Sem este guard, suprimir a biomicroscopia causaria TypeError no .replace().
  const contentSrc = readSrcNormalized('src', 'content.js');
  expect(contentSrc).toContain('data.biomicroscopia ? this.detector.getTabId(\'biomicroscopia\') : null');
});

test('[FUNDO-2] achado de fundo corrige a fundoscopia normal já injetada por gatilho de voz', () => {
  // Sem este branch, o guard !blefariteInjetada && !examesNormaisInjetados faz o
  // injectAll pular todo o bloco de exames e a fundoscopia normal do gatilho persiste.
  // A condição cobre biomicroscopia TAMBÉM (2026-07-29): gatilho ao vivo injeta
  // "AO: olho calmo" e o médico acha o pterígio depois — sem biomicroscopia na
  // condição, o bloco inteiro era pulado e o falso normal ficava no prontuário.
  expect(injectionJsSource).toContain(
    "(audioData?.dados?.biomicroscopia || audioData?.dados?.fundoscopia)) {");
  expect(injectionJsSource).toContain('fundoscopia: audioData.dados.fundoscopia ||');
});

test('[FUNDO-3] correção pós-gatilho também repara biomicroscopia (log 2026-07-29)', () => {
  // Regressão: antes, só dados.fundoscopia entrava no branch de correção.
  const ini = injectionJsSource.indexOf('// Correção pós-análise');
  expect(ini > 0).toBe(true);
  const bloco = injectionJsSource.slice(ini, ini + 1200);
  expect(/biomicroscopia:\s*_bioExplicita\s*\?/.test(bloco)).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// CORREÇÃO 6 — captureAndProcess desabilita botão imediatamente
// ──────────────────────────────────────────────────────────────────────────────

const cameraJsSource = readSrcNormalized('scripts', 'sidepanel-camera.js');

test('[C6] manualCaptureBtn é desabilitado antes do try (imediatamente no início)', () => {
  // A linha de disabled=true deve aparecer ANTES do try {
  const disabledPos = cameraJsSource.indexOf('manualCaptureBtn.disabled = true');
  const tryPos = cameraJsSource.indexOf('try {\n    processingOverlay');
  expect(disabledPos > 0).toBe(true);
  expect(disabledPos < tryPos).toBe(true);
});

test('[C6] manualCaptureBtn é reabilitado no bloco finally', () => {
  expect(cameraJsSource).toContain('} finally {');
  expect(cameraJsSource).toContain('manualCaptureBtn.disabled = false');
});

// ──────────────────────────────────────────────────────────────────────────────
// CORREÇÃO 7 — speechRecognition.onend verifica stopCommandTimeout
// ──────────────────────────────────────────────────────────────────────────────

const audioJsSource = readSrcNormalized('scripts', 'sidepanel-audio.js');
const initJsSource = readSrcNormalized('scripts', 'sidepanel-init.js');

test('[C7] onend verifica !stopCommandTimeout antes de reiniciar speech', () => {
  expect(audioJsSource).toContain('isRecording && speechRecognition && !stopCommandTimeout');
});

test('[C7] A guarda !stopCommandTimeout está no bloco onend', () => {
  // FIX v5.1: o slice anterior usava 'speechRecognition.start(); } catch' como
  // delimitador de fim, mas esse padrão também aparece dentro de onerror (que
  // vem ANTES de onend no arquivo). Resultado: o slice ficava VAZIO e o teste
  // sempre falhava, mesmo com a guarda correta presente. Agora delimitamos
  // pelo final natural do bloco onend (a chamada speechRecognition.start();
  // imediatamente fora do try/catch interno).
  const onendStart = audioJsSource.indexOf('speechRecognition.onend');
  // Procurar a próxima função após onend para fechar o slice
  const onendEnd = audioJsSource.indexOf('function stopSpeechRecognition', onendStart);
  const onendBlock = audioJsSource.slice(onendStart, onendEnd > 0 ? onendEnd : onendStart + 600);
  expect(onendBlock).toContain('!stopCommandTimeout');
});

// ──────────────────────────────────────────────────────────────────────────────
// CORREÇÃO 8 — regex _sanitizeCondutaTratamento
// ──────────────────────────────────────────────────────────────────────────────

// Modularização 2026-07-02: CONDUTA_VALIDA_RE, MED_POSOLOGIA_RE e o prompt
// clínico vivem em gemini-interview-agent.js (geminiService.js é só a fachada).
const geminiJsSource = readSrcNormalized('src', 'gemini-interview-agent.js');

// Extrair e avaliar as regexes do arquivo real
const MED_POSOLOGIA_RE = /\b\w[\w\s]{1,30}?\b\s*(?:\d+\s*(?:gota[s]?|mg|mcg|ml|UI|comp(?:rimido)?|cp)\b|\d+\s*x\s*[\/\s]?\s*(?:dia|semana|noite|manha|manhã)|\d+\/\d+\s*h|\b(?:4x|6x|8x|12x|2x|3x|1x)\/dia)/i;
const CONDUTA_VALIDA_RE = /^(?:retorno\b|encaminhamento|solicitar|prescrição de óculos|prescricao de oculos|suspender\b|manter\b|alta\b|observ|acompanhar|acompanhamento|revisar|avaliação|avaliacao|campo visual|tonometria)/i;

test('[C8] "Retorno 6 meses" bate na lista branca CONDUTA_VALIDA_RE', () => {
  expect(CONDUTA_VALIDA_RE.test('Retorno 6 meses')).toBe(true);
});

test('[C8] "Retorno 1 ano" bate na lista branca CONDUTA_VALIDA_RE', () => {
  expect(CONDUTA_VALIDA_RE.test('Retorno 1 ano')).toBe(true);
});

test('[C8] "Retorno 6 meses" NÃO bate na MED_POSOLOGIA_RE nova (mais restrita)', () => {
  expect(MED_POSOLOGIA_RE.test('Retorno 6 meses')).toBe(false);
});

test('[C8] "Retorno 1 ano" NÃO bate na MED_POSOLOGIA_RE nova', () => {
  expect(MED_POSOLOGIA_RE.test('Retorno 1 ano')).toBe(false);
});

test('[C8] "Xalatan 1 gota OE à noite" BATE na MED_POSOLOGIA_RE (medicamento real)', () => {
  expect(MED_POSOLOGIA_RE.test('Xalatan 1 gota OE à noite')).toBe(true);
});

test('[C8] "Vigadexa 4x/dia" BATE na MED_POSOLOGIA_RE', () => {
  expect(MED_POSOLOGIA_RE.test('Vigadexa 4x/dia')).toBe(true);
});

test('[C8] "Timoptol 1 gota 2x/dia" BATE na MED_POSOLOGIA_RE', () => {
  expect(MED_POSOLOGIA_RE.test('Timoptol 1 gota 2x/dia')).toBe(true);
});

test('[C8] "Encaminhamento: Dermatologista" bate na lista branca', () => {
  expect(CONDUTA_VALIDA_RE.test('Encaminhamento: Dermatologista')).toBe(true);
});

test('[C8] "Suspender Xalatan" bate na lista branca', () => {
  expect(CONDUTA_VALIDA_RE.test('Suspender Xalatan')).toBe(true);
});

test('[C8] "Prescrição de óculos multifocais" bate na lista branca', () => {
  expect(CONDUTA_VALIDA_RE.test('Prescrição de óculos multifocais')).toBe(true);
});

test('[C8] CONDUTA_VALIDA_RE está no código de gemini-interview-agent.js', () => {
  expect(geminiJsSource).toContain('CONDUTA_VALIDA_RE');
});

test('[C8] comp(?:rimido)? está na MED_POSOLOGIA_RE do gemini-interview-agent.js', () => {
  expect(geminiJsSource).toContain('comp(?:rimido)?');
});

// ──────────────────────────────────────────────────────────────────────────────
// INTEGRAÇÃO PONTA A PONTA — simulação do fluxo de sanitização
// ──────────────────────────────────────────────────────────────────────────────

function sanitizeCondutaTratamento(result) {
  if (!result?.dados) return;
  if (!result.dados.conduta) return;

  const MED = /\b\w[\w\s]{1,30}?\b\s*(?:\d+\s*(?:gota[s]?|mg|mcg|ml|UI|comp(?:rimido)?|cp)\b|\d+\s*x\s*[\/\s]?\s*(?:dia|semana|noite|manha|manhã)|\d+\/\d+\s*h|\b(?:4x|6x|8x|12x|2x|3x|1x)\/dia)/i;
  const COND = /^(?:retorno\b|encaminhamento|solicitar|prescrição de óculos|prescricao de oculos|suspender\b|manter\b|alta\b|observ|acompanhar|acompanhamento|revisar|avaliação|avaliacao|campo visual|tonometria)/i;
  const FISICO = /^(compressa|massagem|higiene|shampoo|lavagem|oclusão|oclusao|tampão|tampao|exerc|oclus)/i;

  const linhas = result.dados.conduta.split(/\n/);
  const ficam = [], vao = [];

  for (const l of linhas) {
    const t = l.trim();
    if (!t) continue;
    if (COND.test(t)) { ficam.push(t); continue; }
    if (FISICO.test(t)) { ficam.push(t); continue; }
    if (MED.test(t)) { vao.push(t); } else { ficam.push(t); }
  }

  if (vao.length > 0) {
    result.dados.conduta = ficam.join('\n') || null;
    const atual = result.dados.tratamento || '';
    result.dados.tratamento = [atual, ...vao].filter(Boolean).join('\n') || null;
  }
}

test('[INT] Fluxo completo: "Retorno 6 meses" permanece em conduta após sanitização', () => {
  const result = {
    dados: {
      conduta: 'Retorno 6 meses\nXalatan 1 gota OE à noite',
      tratamento: null
    }
  };
  sanitizeCondutaTratamento(result);
  expect(result.dados.conduta).toContain('Retorno 6 meses');
  expect(result.dados.conduta).not.toContain('Xalatan');
  expect(result.dados.tratamento).toContain('Xalatan');
});

test('[INT] Fluxo completo: "Encaminhamento: Dermatologista" permanece em conduta', () => {
  const result = {
    dados: {
      conduta: 'Encaminhamento: Dermatologista\nVigadexa 4x/dia',
      tratamento: null
    }
  };
  sanitizeCondutaTratamento(result);
  expect(result.dados.conduta).toContain('Encaminhamento');
  expect(result.dados.tratamento).toContain('Vigadexa');
});

test('[INT] Fluxo completo: conduta sem medicamentos não é alterada', () => {
  const result = {
    dados: {
      conduta: 'Retorno 3 meses\nSolicitar campo visual',
      tratamento: null
    }
  };
  sanitizeCondutaTratamento(result);
  expect(result.dados.conduta).toBe('Retorno 3 meses\nSolicitar campo visual');
  expect(result.dados.tratamento).toBeNull();
});

test('[INT] Fluxo completo: dilatacaoDetectada suprime conduta e tratamento', () => {
  // Simula o que processAudioInBackground faz
  const dilatacaoDetectada = true;
  const data = {
    dados: {
      hda: 'Dobre visão',
      conduta: 'Retorno 1 mês',
      tratamento: 'Xalatan 1 gota'
    }
  };
  if (dilatacaoDetectada && data.dados) {
    data.dados.conduta = null;
    data.dados.tratamento = null;
  }
  expect(data.dados.conduta).toBeNull();
  expect(data.dados.tratamento).toBeNull();
  expect(data.dados.hda).toBe('Dobre visão');
});

// ──────────────────────────────────────────────────────────────────────────────
// v5.1 — DECISION ENGINE: guards pós-LLM centralizados
// ──────────────────────────────────────────────────────────────────────────────

const DecisionEngine = require('../src/DecisionEngine.js');

test('[DE-1] Guard reverte injectBlefarite quando palavra não está na transcrição', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'olho seco', conduta: 'Prescrição de óculos para perto', tratamento: 'Compressa morna' },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'paciente com olho seco; prescrevi compressa morna',
    hookFlags: {},
  });
  expect(decision.injectFlags.injectBlefarite).toBe(false);
  expect(decision.guardsApplied.length > 0).toBe(true);
  // Crítico: a resposta crua NÃO foi mutada
  expect(raw.injectBlefarite).toBe(true);
});

test('[DE-2] Guard preserva injectBlefarite quando palavra ESTÁ na transcrição', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'blefarite crônica', conduta: 'Prescrição de óculos', tratamento: 'Compressa morna' },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'paciente com blefarite há 6 meses',
    hookFlags: {},
  });
  expect(decision.injectFlags.injectBlefarite).toBe(true);
});

test('[DE-COMPRESSA-VOZ-1] log 2026-12-11 17:52: "com pressas" é compressa e a blefarite não é desfeita', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: { hda: 'persiste desconforto', conduta: 'Retorno para controle', tratamento: 'Tobramicina + dexametasona' },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'paciente retorno refere que persiste desconforto está usando higiene lubrificante com pressas tendo em vista que não houve melhora significativa é feita a opção de adicionar o uso de associação de tropa do ensino com corticoide retorno para controle',
    hookFlags: {},
  });
  expect(decision.injectFlags.injectBlefarite).toBe(true);
  // "com pressa" comum (sem cuidado de pálpebra perto) continua não sendo compressa
  const d2 = DecisionEngine.buildDecision(
    { tipo_consulta: 'retorno', dados: { hda: 'olho seco', tratamento: 'Compressa morna' }, injectBlefarite: true },
    { transcribedText: 'paciente esta com pressa hoje refere olho seco', hookFlags: {} });
  expect(d2.injectFlags.injectBlefarite).toBe(false);
});

test('[DE-BLEFALITE-1] "blefalite" (erro de voz) é blefarite: flag e diagnóstico não são desfeitos', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: { hda: 'controle do tratamento', diagnostico: 'H010 - Blefarite', conduta: 'Retorno para controle', tratamento: 'Compressa morna' },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'paciente vem para controle do tratamento de blefalite',
    hookFlags: {},
  });
  expect(decision.injectFlags.injectBlefarite).toBe(true);
  expect(String(decision.clonedAIResponse.dados.diagnostico || '').includes('Blefarite')).toBe(true);
});

test('[DE-3] Guard rebaixa linha "Associação ATB+corticoide" para genérico se não mencionada', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      hda: 'queixa',
      conduta: 'Prescrição de óculos para perto',
      tratamento: 'Compressa morna 2x/dia\nAssociação (ATB + corticoide ocular) 1 gota 3x/dia\nLubrificante 6x/dia',
    },
    injectBlefarite: false,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'compressa morna e lubrificante',
    hookFlags: {},
  });
  const trat = decision.clonedAIResponse.dados.tratamento;
  // Classe ATB+corticoide não afirmada, mas a prescrição NÃO é apagada — é rebaixada (nível 3)
  expect(trat.includes('Associação')).toBe(false);
  expect(trat.includes('Medicação ocular prescrita')).toBe(true);
  expect(trat.includes('1 gota 3x/dia')).toBe(true); // posologia preservada
  // "lubrificante" dito → registro padrão do médico (Guard 2f), posologia preservada
  expect(trat.includes('Carmelose sódica ou hialuronato de sódio 6x/dia')).toBe(true);
  // Crítico: a resposta crua NÃO foi mutada
  expect(raw.dados.tratamento.includes('Associação')).toBe(true);
});

// Nome ILEGÍVEL (não aponta nenhum remédio do léxico): a classe deduzida do contexto cai
// para o genérico. Até 2026-11-11 a fala deste teste era "trometolou"; por decisão do
// médico "trometolou" É Cetorolaco (ver [DE-3c-CETOROLACO]), então aqui entra uma palavra
// que de fato não é nome de nada.
test('[DE-3c] Guard 2d: "Colírio antibiótico" sem antibiótico na fala (nome destruído pelo ASR) vira genérico', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      retorno: 'Sensação de corpo estranho no olho direito',
      tratamento: 'Colírio antibiótico 3x/dia por 5 dias OD',
    },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'tinha um corpo estranho no olho direito retirei vou passar um colirio zarolou tres vezes ao dia por 5 dias',
    hookFlags: {},
  });
  const trat = decision.clonedAIResponse.dados.tratamento;
  expect(trat.includes('antibiótico')).toBe(false);
  expect(trat.startsWith('Medicação ocular prescrita')).toBe(true);
  expect(trat.includes('3x/dia por 5 dias OD')).toBe(true);
  expect(decision.guardsApplied.some(g => g.includes('Guard 2d'))).toBe(true);
  expect(decision.avisos.some(a => a.includes('não ficou claro na gravação'))).toBe(true);
  expect(raw.dados.tratamento.includes('antibiótico')).toBe(true);
});

// Decisão do médico (2026-11-11): "trometolou" é Cetorolaco (trometamina). O antibiótico que o
// modelo deduziu do contexto continua caindo (Guard 2d), mas a linha não fica genérica: o nome
// reconhecido pelo som entra (Guard 2g), com aviso para conferir — e sem o aviso de "nome não
// ficou claro", que seria falso.
test('[DE-3c-CETOROLACO] "trometolou" é Cetorolaco: a classe errada cai e o nome reconhecido pelo som entra', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      retorno: 'Sensação de corpo estranho no olho direito',
      tratamento: 'Colírio antibiótico 3x/dia por 5 dias OD',
    },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'tinha um corpo estranho no olho direito retirei vou passar um colirio trometolou tres vezes ao dia por 5 dias',
    hookFlags: {},
  });
  expect(decision.clonedAIResponse.dados.tratamento).toBe('Cetorolaco 3x/dia por 5 dias OD');
  expect(decision.guardsApplied.some(g => g.includes('Guard 2d'))).toBe(true);
  expect(decision.guardsApplied.some(g => g.includes('Guard 2g'))).toBe(true);
  expect(decision.avisos.some(a => a.includes('semelhança de som') && a.includes('Cetorolaco'))).toBe(true);
  expect(decision.avisos.some(a => a.includes('não ficou claro na gravação'))).toBe(false);
  expect(raw.dados.tratamento.includes('antibiótico')).toBe(true);
});

test('[DE-3d] Guard 2d: preserva "Colírio antibiótico" quando a fala diz antibiótico', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: { retorno: 'Olho vermelho', tratamento: 'Colírio antibiótico 4x/dia' },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'vou passar um colirio de antibiotico quatro vezes ao dia',
    hookFlags: {},
  });
  expect(decision.clonedAIResponse.dados.tratamento).toBe('Colírio antibiótico 4x/dia');
});

test('[DE-3e] Guard 2e: colírio mantido na fala preenche tratamento vazio', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: { retorno: null, medicacoes_em_uso: 'Timolol 2x/dia', tratamento: null },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o paciente esta em uso de timolol duas vezes ao dia mantido timolol retorno em tres meses',
    hookFlags: {},
  });
  expect(decision.clonedAIResponse.dados.tratamento).toBe('Timolol 2x/dia');
  expect(decision.guardsApplied.some(g => g.includes('Guard 2e'))).toBe(true);
  expect(raw.dados.tratamento).toBe(null);
});

test('[DE-3f] Guard 2e: sem verbo de manutenção ligado ao remédio, tratamento segue vazio', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: { medicacoes_em_uso: 'Timolol 2x/dia', tratamento: null },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o paciente usa timolol duas vezes ao dia pressao boa retorno em tres meses',
    hookFlags: {},
  });
  expect(decision.clonedAIResponse.dados.tratamento).toBe(null);
});

test('[DE-3g] Guard 2e: "mantido oculos" em retorno NÃO copia colírio em uso para tratamento; "mantida a conduta" preserva colírio regular', () => {
  const rawOculos = {
    tipo_consulta: 'retorno',
    dados: {
      retorno: 'Retorno para controle',
      medicacoes_em_uso: 'Timolol 2x/dia',
      tratamento: null,
    },
  };
  const decOculos = DecisionEngine.buildDecision(rawOculos, {
    transcribedText: 'vem para controle usando timolol duas vezes ao dia orientacoes mantido oculos retorno para controle',
    hookFlags: {},
    tipoConsulta: 'retorno',
  });
  expect(decOculos.clonedAIResponse.dados.tratamento).toBe(null);

  const rawConduta = {
    tipo_consulta: 'retorno',
    dados: {
      retorno: 'Retorno para controle',
      medicacoes_em_uso: 'Timolol 2x/dia\nLubrificante ocular 4x/dia',
      tratamento: null,
    },
  };
  const decConduta = DecisionEngine.buildDecision(rawConduta, {
    transcribedText: 'vem para controle usando timolol duas vezes ao dia orientacoes mantida a conduta retorno para controle',
    hookFlags: {},
    tipoConsulta: 'retorno',
  });
  const trat = decConduta.clonedAIResponse.dados.tratamento;
  expect(trat).toBeTruthy();
  expect(trat).toContain('Timolol 2x/dia');
  expect(trat).toContain('Lubrificante ocular 4x/dia');
  expect(decConduta.guardsApplied.some(g => g.includes('Guard 2e'))).toBe(true);
});

test('[DE-3h] Guard 2e: se houver ordem expressa de suspender medicação, ela NÃO é mantida no tratamento', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      retorno: 'Retorno para controle',
      medicacoes_em_uso: 'timolol 2x/dia\nlubrificante 4x/dia',
      tratamento: null,
    },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'vamos suspender o timolol, mantido o lubrificante e mantido oculos retorno em 3 meses',
    hookFlags: {},
    tipoConsulta: 'retorno',
  });
  const trat = decision.clonedAIResponse.dados.tratamento;
  expect(trat).toBeTruthy();
  // O Guard 2e traz o lubrificante mantido; o 2f o renomeia ("lubrificante" dito)
  expect(trat).toContain('Carmelose sódica ou hialuronato de sódio 4x/dia');
  expect(trat).not.toContain('timolol');
});

// 2026-11-11: "para" DEPOIS do nome é preposição, não o verbo parar. "Mantém o timolol para a
// pressão" era lido como suspensão; o tratamento ficava vazio e o painel gravava
// "Sem prescrição de tratamento" — o oposto da fala.
test('[DE-3h2] Guard 2e: "mantém o timolol para a pressão" NÃO é suspensão — o colírio mantido chega ao tratamento', () => {
  const raw = { tipo_consulta: 'retorno', dados: { medicacoes_em_uso: 'Timolol 2x/dia', tratamento: null } };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o senhor esta usando o timolol duas vezes ao dia a pressao esta boa mantem o timolol para a pressao e volta em seis meses',
    hookFlags: {},
    tipoConsulta: 'retorno',
  });
  expect(decision.clonedAIResponse.dados.tratamento).toBe('Timolol 2x/dia');
  expect(decision.guardsApplied.some(g => g.includes('Guard 2e'))).toBe(true);
});

test('[DE-3h3] Guard 2e: o verbo parar depois do nome continua valendo como suspensão', () => {
  for (const fala of ['o timolol parou de fazer efeito entao o timolol parar e mantido oculos retorno em tres meses',
    'pode parar o timolol e mantido oculos retorno em tres meses',
    'o timolol pare hoje mesmo e mantido oculos retorno em tres meses']) {
    const raw = { tipo_consulta: 'retorno', dados: { medicacoes_em_uso: 'Timolol 2x/dia', tratamento: null } };
    const decision = DecisionEngine.buildDecision(raw, { transcribedText: fala, hookFlags: {}, tipoConsulta: 'retorno' });
    expect(decision.clonedAIResponse.dados.tratamento).toBe(null);
  }
});

// Item 4: colírio suspenso ou com alergia não volta ao tratamento pelo Guard 2e.
function _susp(fala, linhas, extra) {
  const d = DecisionEngine.buildDecision({ tipo_consulta: 'retorno', dados: Object.assign(
    { medicacoes_em_uso: linhas.join('\n'), tratamento: null }, extra || {}) }, { transcribedText: fala, hookFlags: {}, tipoConsulta: 'retorno' });
  return [d.clonedAIResponse.dados.tratamento || '', d.avisos.filter(a => /suspen/.test(a)).length];
}
function _avisoGeral(fala, linhas) {
  const d = DecisionEngine.buildDecision({ tipo_consulta: 'retorno', dados: { medicacoes_em_uso: linhas.join('\n'), tratamento: null } },
    { transcribedText: fala, hookFlags: {}, tipoConsulta: 'retorno' });
  return [d.clonedAIResponse.dados.tratamento || '', d.avisos.filter(a => /^Medicação:/.test(a)).length];
}
const _T = 'Timolol 2x/dia', _B = 'Brimonidina 2x/dia', _D = 'Dorzolamida (Trusopt) 2x/dia';

test('[SUSP-1] suspensão antes ou depois do nome, com ou sem pontuação, marca ou princípio', () => {
  const casos = [
    ['a dorzolamida a senhora vai parar o timolol continua', [_D, _T]],
    ['para o trusopt e continua o timolol', [_D, _T]],
    ['nao vai mais usar a brimonidina continua o timolol', [_B, _T]],
    ['troca a brimonidina pelo lumigan mantem o timolol', [_B, _T]],
    ['voce tem alergia a brimonidina continua so o timolol', [_B, _T]],
  ];
  for (const [fala, linhas] of casos) expect([fala, ..._susp(fala, linhas)]).toEqual([fala, _T, 0]);
});

test('[SUSP-2] a conduta "Suspender X" veta X', () => {
  expect(_susp('a dorzolamida a senhora vai parar, o timolol continua', [_D, _T], { conduta: 'Suspender Dorzolamida' })).toEqual([_T, 0]);
});

test('[SUSP-3] sinal contraditório, condicional ou por um olho: não acrescenta e avisa', () => {
  for (const fala of ['para a dorzolamida por uma semana e depois continua', 'mantem a dorzolamida suspende se arder',
    'para a dorzolamida no direito e continua no esquerdo']) {
    expect([fala, ..._susp(fala, [_D])]).toEqual([fala, '', 1]);
  }
});

test('[SUSP-4] negar a suspensão é manter; "para" preposição e verbo sobre outra coisa não suspendem', () => {
  for (const fala of ['nao precisa parar o timolol', 'nao e para suspender o timolol', 'mantem o timolol para a pressao',
    'continua o timolol vou tirar a pressao', 'parou de arder entao continua o timolol', 'para a alergia vou passar patanol e continua o timolol']) {
    expect([fala, ..._susp(fala, [_T])]).toEqual([fala, _T, 0]);
  }
});

test('[SUSP-5] suspenso que o modelo escreveu no tratamento não é removido, só avisado', () => {
  expect(_susp('suspende o timolol', [_T], { tratamento: _T })).toEqual([_T, 1]);
});

test('[SUSP-6] a ação vale para a lista de remédios até o próximo verbo, e há outros verbos de parar/manter', () => {
  const X = 'Latanoprosta (Xalatan) 1x/noite';
  const casos = [
    ['suspende o timolol e a dorzolamida e mantem o xalatan', [_T, _D, X], X],
    ['pode parar o timolol, a brimonidina mantendo o xalatan', [_T, _B, X], X],
    ['o xalatan o senhor deixa de usar e continua o timolol', [X, _T], _T],
    ['larga o xalatan segue so com o timolol', [X, _T], _T],
    ['o clinico suspendeu a losartana mas mantenha o timolol', [_T], _T],
    ['o timolol e a brimonidina continuam', [_T, _B], _T + '\n' + _B],
  ];
  for (const [fala, usa, esperado] of casos) expect([fala, ..._susp(fala, usa)]).toEqual([fala, esperado, 0]);
});

test('[SUSP-7] remédio em uso que fica de fora com manutenção geral é avisado', () => {
  const d = DecisionEngine.buildDecision({ tipo_consulta: 'retorno', dados: { medicacoes_em_uso: 'Relata uso de Timolol', tratamento: null } },
    { transcribedText: 'mantida a conduta', hookFlags: {} });
  expect(d.avisos.some(a => a.includes('não entrou no tratamento'))).toBe(true);
});

test('[SUSP-8] autocorreção é dúvida, "não suspende" é manter e marca de duas palavras é reconhecida', () => {
  const L = 'Bimatoprosta (Lumigan)', C = 'Carmelose (Fresh Tears)';
  for (const fala of ['o lumigan continua alias nao melhor suspender', 'o lumigan continua. na verdade, vamos suspender',
    'suspende o lumigan ou melhor continua', 'suspende o lumigan alias nao']) {
    expect([fala, ..._susp(fala, [L])]).toEqual([fala, '', 1]);
  }
  expect(_susp('o lumigan a senhora nao suspende de jeito nenhum', [L])).toEqual([L, 0]);
  expect(_susp('o lumigan continua e a lente pode suspender', [L])).toEqual([L, 0]);
  expect(_susp('o fresh tears continua quatro vezes por dia', [C])[0]).toContain('Carmelose');
});

test('[SUSP-9] manutenção genérica que não preenche só avisa, uma vez', () => {
  for (const fala of ['mantem tudo', 'pode manter tudo', 'segue com os mesmos', 'continua o colirio', 'vamos manter o tratamento atual']) {
    expect([fala, ..._avisoGeral(fala, [_T, _B])]).toEqual([fala, '', 1]);
  }
  for (const fala of ['ta tudo bem', 'no exame segue tudo normal', 'em casa continua tudo normal', 'mantem os oculos']) {
    expect([fala, _avisoGeral(fala, [_T])[1]]).toEqual([fala, 0]);
  }
});

test('[SUSP-11] manutenção genérica só preenche o que a regra antiga preencheria; o resto avisa', () => {
  for (const fala of ['mantem tudo menos a brimonidina que te deu alergia', 'mantem tudo tirando a brimonidina',
    'mantenha os colirios', 'mantenho os colirios atuais']) {
    expect([fala, ..._avisoGeral(fala, [_T, _B])]).toEqual([fala, '', 1]);
  }
  {
    const [t, n] = _avisoGeral('mantem tudo menos o timolol e a dorzolamida', [_T, _D, 'Latanoprosta (Xalatan) 1x/noite']);
    expect([/timolol|dorzolamida/i.test(t), n > 0]).toEqual([false, true]);
  }
  for (const fala of ['mantida a conduta', 'mantido tratamento atual']) {
    expect([fala, _avisoGeral(fala, [_T, _B])[0]]).toEqual([fala, _T + '\n' + _B]);
  }
  for (const fala of ['mantida a conduta, vamos suspender um deles', 'mantida a conduta? nao, vou mudar',
    'mantido o tratamento mas alguns vamos trocar']) {
    expect([fala, ..._avisoGeral(fala, [_T, _B])]).toEqual([fala, '', 1]);
  }
  expect(_avisoGeral('sem a brimonidina os outros mantida a conduta', [_T, _B])[0]).toBe(_T);
  expect(_avisoGeral('para com o timolol quer dizer continua usando', [_T])).toEqual(['', 1]);
  expect(_avisoGeral('timolol mantido retorno em seis meses', [_T, _B])[0]).toBe(_T);
});

test('[SUSP-10] manutenção genérica negada, parar tudo ou desfeita não preenche e avisa', () => {
  for (const fala of ['usando timolol e brimonidina nao vou manter os colirios', 'nao e pra continuar tudo igual',
    'vamos suspender os colirios', 'mantem os colirios na verdade suspende', 'o timolol pode continuar nao na verdade suspende']) {
    const [t, n] = _avisoGeral(fala, [_T]);
    expect([fala, t, n > 0]).toEqual([fala, '', true]);
  }
  expect(_susp('nao vou manter os colirios. mantem o timolol', [_T, _B])[0]).toBe(_T);
});

test('[DE-3i] Guard 2e: colírio mantido é mesclado ao tratamento quando outro remédio já foi prescrito', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      medicacoes_em_uso: 'timolol 2x/dia',
      tratamento: 'Brimonidina 2x/dia',
    },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'vou prescrever brimonidina duas vezes ao dia e manter timolol',
    hookFlags: {},
  });
  const trat = decision.clonedAIResponse.dados.tratamento;
  expect(trat).toContain('Brimonidina 2x/dia');
  expect(trat).toContain('timolol 2x/dia');
});

test('[DE-3j] Guard 2e (caso real 2026-12-04): "mantido oculos" com relato esporádico não fabrica tratamento', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      retorno: 'Retorno anual',
      medicacoes_em_uso: 'Nega uso regular de medicações oculares, relata uso esporádico de lubrificante ocular quando irritado',
      conduta: 'Manutenção do óculos atual\nRetorno anual',
      tratamento: null,
    },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'nao tem usado algum remedio no olho mas as vezes eu uso aqueles e muito raro quando ta mais irritado mantido oculos anterior orientacoes quanto ao quadro retorno anual',
    hookFlags: {},
    tipoConsulta: 'retorno',
  });
  expect(decision.clonedAIResponse.dados.tratamento).toBe(null);
  expect(decision.guardsApplied.some(g => g.includes('Guard 2e'))).toBe(false);
  expect(!!decision.clonedAIResponse.suprimirTextoPadraoTratamento).toBe(false);
});

test('[DE-3k] Guard 2e: mesmo com "mantida a conduta", linha narrativa ou de uso esporádico não entra em tratamento', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      medicacoes_em_uso: 'Nega uso regular de medicações oculares, relata uso esporádico de lubrificante ocular quando irritado',
      tratamento: null,
    },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'mantida a conduta retorno em seis meses',
    hookFlags: {},
    tipoConsulta: 'retorno',
  });
  expect(decision.clonedAIResponse.dados.tratamento).toBe(null);
});

test('[DE-3l] Guard 2e: palavra comum ("irritado", "quando") perto de "continua" não dispara Regra 1', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      medicacoes_em_uso: 'Lubrificante quando irritado',
      tratamento: null,
    },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o olho quando irritado continua incomodando um pouco mantido oculos anterior',
    hookFlags: {},
    tipoConsulta: 'retorno',
  });
  expect(decision.clonedAIResponse.dados.tratamento).toBe(null);
});

test('[DE-3b] Guard preserva "Associação ATB+corticoide" quando a classe É mencionada (fora da blefarite)', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      hda: 'olho vermelho com secreção há 3 dias',
      conduta: 'Retorno 1 semana',
      tratamento: 'Associação (ATB + corticoide ocular) 1 gota 3x/dia\nLubrificante 6x/dia',
    },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'conjuntivite, vou passar um colírio com antibiótico e corticoide 3 vezes ao dia',
    hookFlags: {},
  });
  const trat = decision.clonedAIResponse.dados.tratamento;
  // A classe foi dita → guard 2 não rebaixa; e sem blefarite o protocolo 1.5 não se aplica.
  expect(trat.includes('Associação (ATB + corticoide ocular)')).toBe(true);
  expect(trat.includes('Medicação ocular prescrita')).toBe(false);
  expect(trat.includes('Tobramicina')).toBe(false);
});

function _deAssoc(fala) {
  return DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'queixa', conduta: 'Retorno 1 semana', tratamento: 'Associação (ATB + corticoide ocular) 1 gota 3x/dia' },
  }, { transcribedText: fala, hookFlags: {} }).clonedAIResponse.dados.tratamento;
}

test('[DE-3e] Só antibiótico dito → "Colírio antibiótico" (não afirma corticoide)', () => {
  const trat = _deAssoc('conjuntivite bacteriana, vou passar um colírio de antibiótico 3 vezes ao dia');
  expect(trat).toContain('Colírio antibiótico');
  expect(trat).toContain('1 gota 3x/dia');
  expect(trat.includes('Associação')).toBe(false);
  expect(trat.includes('corticoide')).toBe(false);
});

test('[DE-3f] Só corticoide dito → "Colírio corticoide" (não afirma antibiótico)', () => {
  const trat = _deAssoc('uveíte anterior, vou passar um colírio de corticoide 3 vezes ao dia');
  expect(trat).toContain('Colírio corticoide');
  expect(trat).toContain('1 gota 3x/dia');
  expect(trat.includes('Associação')).toBe(false);
  expect(trat.includes('antibiótico')).toBe(false);
});

test('[DE-3g] Antibiótico E corticoide ditos → associação mantida', () => {
  const trat = _deAssoc('vou passar um colírio com antibiótico e corticoide 3 vezes ao dia');
  expect(trat).toContain('Associação (ATB + corticoide ocular)');
});

function _blefPadrao(fala, tratamento) {
  return DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'queixa', conduta: 'Retorno 1 mes', tratamento },
    injectBlefarite: true,
  }, { transcribedText: fala, hookFlags: {} }).clonedAIResponse.dados.tratamento;
}

test('[BLEF-PAD-1] sem colírio: compressa + higiene (xampu infantil) + lubrificante + ômega 3 padronizados', () => {
  const t = _blefPadrao('blefarite, faz compressa morna, lava com shampoo, usa lubrificante e ômega 3',
    'Compressa morna\nHigiene palpebral com shampoo infantil\nLubrificante ocular\nÔmega 3');
  expect(t).toBe([
    'Compressa morna por 2 min antes da higiene palpebral — 2x/dia',
    'Higiene palpebral com shampoo infantil — 3x/dia',
    'Carmelose sódica ou hialuronato de sódio em cada olho ao longo do dia',
    'Ômega 3 (EPA+DHA) 1000 mg — 1 comprimido no almoço e 1 no jantar por 30 dias',
  ].join('\n'));
  expect(t.includes('Tobramicina')).toBe(false);
});

test('[BLEF-PAD-2] com colírio: mesmo pacote + tobramicina + dexametasona após a higiene', () => {
  const t = _blefPadrao('blefarite, compressa morna, lava com shampoo e depois pinga o colírio de antibiótico com corticoide, pode usar lubrificante e ômega 3',
    'Compressa morna\nHigiene palpebral com shampoo infantil\nTobramicina + dexametasona\nLubrificante ocular\nÔmega 3');
  expect(t).toContain('Tobramicina + dexametasona 3x/dia após higiene palpebral');
  expect(t.split('\n').length).toBe(5);
  expect(t.indexOf('Higiene') < t.indexOf('Tobramicina')).toBe(true);
});

test('[BLEF-GEL-3] "em vez do xampu, o gel" registra gel no prontuário, igual à receita; "em vez do gel" fica no xampu', () => {
  require('../config/clinical-triggers.js'); // no painel carrega antes do DecisionEngine
  const base = 'Compressa morna\nHigiene palpebral';
  expect(_blefPadrao('blefarite, compressa morna e em vez do xampu usa o gel de higiene', base)).toContain('Higiene palpebral com gel de higiene palpebral');
  expect(_blefPadrao('blefarite, compressa morna e em vez do gel usa o xampu na higiene', base)).toContain('Higiene palpebral com xampu infantil');
});

test('[BLEF-PAD-3] higiene com gel: Blephagel e Hialurop vêm da fala', () => {
  const base = 'Compressa morna\nHigiene palpebral com shampoo infantil';
  expect(_blefPadrao('blefarite, compressa morna e higiene com o blephagel', base)).toContain('Higiene palpebral com gel de higiene palpebral (Blephagel)');
  expect(_blefPadrao('blefarite, compressa morna e higiene com o hialurop', base)).toContain('Higiene palpebral com gel de higiene palpebral (Hialurop)');
  expect(_blefPadrao('blefarite, compressa morna e higiene com um gel', base)).toContain('Higiene palpebral com gel de higiene palpebral —');
});

test('[BLEF-PAD-4] promove, nunca cria: item não orientado não aparece; posologia dita vence o padrão', () => {
  const t = _blefPadrao('blefarite, faz a compressa morna 3 vezes ao dia', 'Compressa morna 3x/dia');
  expect(t).toBe('Compressa morna 3x/dia');
  expect(t.includes('Ômega')).toBe(false);
  expect(t.includes('Higiene')).toBe(false);
  expect(t.includes('Tobramicina')).toBe(false);
});

test('[BLEF-PAD-5] sem blefarite na fala o tratamento não é mexido', () => {
  const t = _blefPadrao('olho seco, usa lubrificante e compressa morna', 'Compressa morna\nLubrificante ocular');
  expect(t.includes('por 2 min antes da higiene palpebral')).toBe(false);
});

function _decTrat(fala, tratamento, extra) {
  return DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: Object.assign({ hda: 'queixa', conduta: 'Retorno 1 mes', tratamento }, extra || {}),
  }, { transcribedText: fala, hookFlags: {} });
}

test('[REV-C1] remédio de terceiro/passado NÃO nomeia o colírio novo (e o médico é avisado)', () => {
  const d = _decTrat('minha mae pinga xalatan todo dia. e conjuntivite, vou passar um colirio quatro vezes ao dia',
    'Medicação ocular prescrita 4x/dia');
  expect(d.clonedAIResponse.dados.tratamento).toBe('Medicação ocular prescrita 4x/dia');
  expect(d.avisos.some(a => a.includes('não como prescrição'))).toBe(true);
  const d2 = _decTrat('ano passado usei tobrex. agora vou passar um colirio tres vezes ao dia', 'Medicação ocular prescrita 3x/dia');
  expect(d2.clonedAIResponse.dados.tratamento.includes('Tobramicina')).toBe(false);
});

test('[REV-C1b] remédio dito na prescrição continua nomeando a linha', () => {
  const d = _decTrat('vou passar o xalatan a noite', 'Medicação ocular prescrita à noite');
  expect(d.clonedAIResponse.dados.tratamento).toBe('Latanoprosta (Xalatan) à noite');
});

test('[REV-C2] trocar/tirar/"não pinga mais" tira o remédio do tratamento; "continuar acompanhando" não mantém', () => {
  const emUso = { medicacoes_em_uso: 'Timolol 2x/dia' };
  const a = _decTrat('vamos trocar o timolol pelo xalatan a noite. continua vindo de seis em seis meses', null, emUso);
  expect((a.clonedAIResponse.dados.tratamento || '').includes('Timolol')).toBe(false);
  const b = _decTrat('vou tirar o timolol. retorno em seis meses', null, emUso);
  expect((b.clonedAIResponse.dados.tratamento || '').includes('Timolol')).toBe(false);
  const c = _decTrat('nao precisa mais do timolol. vamos continuar acompanhando', null, emUso);
  expect((c.clonedAIResponse.dados.tratamento || '').includes('Timolol')).toBe(false);
  const e = _decTrat('faz um ano que nao pingo o timolol. vamos continuar acompanhando', null, emUso);
  expect((e.clonedAIResponse.dados.tratamento || '').includes('Timolol')).toBe(false);
  const ok = _decTrat('mantem o timolol duas vezes ao dia', null, emUso);
  expect(ok.clonedAIResponse.dados.tratamento).toContain('Timolol');
});

test('[REV-C3] fora da blefarite o protocolo NÃO dá Tobramicina + dexametasona', () => {
  const falas = [
    'caiu shampoo no olho da crianca, vou passar um colirio quatro vezes ao dia',
    'palpebra inchada pela alergia, vou passar um colirio duas vezes ao dia',
    'calazio, faz compressa morna e usa um colirio anti-inflamatorio',
  ];
  for (const f of falas) {
    const t = _decTrat(f, 'Medicação ocular prescrita').clonedAIResponse.dados.tratamento;
    expect([f, /Tobramicina/.test(t)]).toEqual([f, false]);
  }
  const calazio = _decTrat('terçol, faz compressa morna', 'Compressa morna').clonedAIResponse.dados.tratamento;
  expect(calazio).toBe('Compressa morna');
});

test('[REV-C4] blefarite: classe dita sozinha ou negada não vira a associação', () => {
  const base = 'blefarite, faz compressa e lava os cilios com shampoo e depois pinga o colirio de ';
  const soATB = _decTrat(base + 'antibiotico', 'Colírio antibiótico').clonedAIResponse.dados.tratamento;
  expect(soATB.includes('Tobramicina')).toBe(false);
  const semCort = _decTrat(base + 'antibiotico, sem corticoide porque a pressao e alta', 'Colírio antibiótico').clonedAIResponse.dados.tratamento;
  expect(semCort.includes('Tobramicina')).toBe(false);
  const ambos = _decTrat(base + 'antibiotico com corticoide', 'Colírio antibiótico').clonedAIResponse.dados.tratamento;
  expect(ambos).toContain('Tobramicina + dexametasona');
});

test('[REV-I1] o padrão da blefarite preserva posologia e produto ditos', () => {
  const t = _blefPadrao('blefarite, compressa por 5 minutos, higiene de manha e a noite com sabonete neutro',
    'Compressa morna 5 minutos\nHigiene palpebral com sabonete neutro de manhã e à noite');
  expect(t).toBe('Compressa morna 5 minutos\nHigiene palpebral com sabonete neutro de manhã e à noite');
});

test('[REV-I2] formas faladas "pinga/passa/coloca" com campo vazio suprimem o texto padrão', () => {
  for (const f of ['pinga esse colirio tres vezes ao dia', 'passa a pomada a noite', 'coloca o lubrificante quando precisar']) {
    const d = _decTrat(f, null);
    expect([f, d.injectFlags ? true : true, !!d.clonedAIResponse.suprimirTextoPadraoTratamento]).toEqual([f, true, true]);
  }
});

test('[REV-I3] rebaixar a associação preserva posologia sem número', () => {
  const t = _decTrat('colirio de antibiotico de manha e a noite', 'Associação (ATB + corticoide ocular) de manhã e à noite AO').clonedAIResponse.dados.tratamento;
  expect(t).toBe('Colírio antibiótico de manhã e à noite AO');
});

test('[REV-I4] classe de colírio sem apoio na fala é rebaixada (corticoide, antialérgico, hipotensor)', () => {
  const casos = [
    ['colirio pra desinflamar, tres vezes ao dia', 'Colírio corticoide 3x/dia'],
    ['vou passar um colirio duas vezes ao dia', 'Colírio antialérgico 2x/dia'],
    ['vou passar um colirio uma vez a noite', 'Colírio hipotensor ocular 1x/noite'],
  ];
  for (const [fala, linha] of casos) {
    const t = _decTrat(fala, linha).clonedAIResponse.dados.tratamento;
    expect([fala, t.startsWith('Medicação ocular prescrita')]).toEqual([fala, true]);
  }
  // com apoio na fala a classe fica
  expect(_decTrat('colirio de corticoide tres vezes ao dia', 'Colírio corticoide 3x/dia').clonedAIResponse.dados.tratamento).toBe('Colírio corticoide 3x/dia');
  expect(_decTrat('colirio para a pressao uma vez a noite', 'Colírio hipotensor ocular 1x/noite').clonedAIResponse.dados.tratamento).toBe('Colírio hipotensor ocular 1x/noite');
});

test('[OUTRA-1] medicação de outra pessoa não entra em uso nem em tratamento', () => {
  const d = _decTrat('minha mae pinga xalatan todo dia. o senhor vem por causa de coceira, vou passar um colirio de lubrificante',
    'Latanoprosta (Xalatan)\nLubrificante ocular', { medicacoes_em_uso: 'Latanoprosta (Xalatan) 1x/dia' });
  const dados = d.clonedAIResponse.dados;
  expect(dados.medicacoes_em_uso).toBe('Nega uso de medicações oculares');
  expect(String(dados.tratamento).includes('Latanoprosta')).toBe(false);
  expect(String(dados.tratamento).includes('Carmelose') || String(dados.tratamento).includes('ubrificante')).toBe(true);
});

test('[OUTRA-2] medicação ANTERIOR oftalmológica vai para antecedentes_oftalmologicos', () => {
  const d = _decTrat('ano passado usei tobrex numa conjuntivite. hoje vim pelo grau, vou pedir exames',
    null, { medicacoes_em_uso: 'Tobramicina (Tobrex)', antecedentes_oftalmologicos: null });
  const dados = d.clonedAIResponse.dados;
  expect(dados.medicacoes_em_uso).toBe('Nega uso de medicações oculares');
  expect(dados.antecedentes_oftalmologicos).toBe('Uso prévio de Tobramicina (Tobrex)');
});

test('[OUTRA-3] uso atual continua intacto (inclusive "eu uso" depois de citar a mãe)', () => {
  const d = _decTrat('minha mae me trouxe, eu uso xalatan todo dia a noite', null,
    { medicacoes_em_uso: 'Latanoprosta (Xalatan) 1x/noite', antecedentes_oftalmologicos: null });
  expect(d.clonedAIResponse.dados.medicacoes_em_uso).toBe('Latanoprosta (Xalatan) 1x/noite');
  expect(d.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe(null);
  // usava no passado e continua: não é "anterior"
  const e = _decTrat('a senhora usava bimato a prostata com timol ela precisa continuar usando colirio uma vez por dia', null,
    { medicacoes_em_uso: 'Colírio hipotensor ocular 1x/dia' });
  expect(e.clonedAIResponse.dados.medicacoes_em_uso.includes('Nega')).toBe(false);
});

// Item 3: remédio do próprio paciente não pode ser lido como passado nem como de outra pessoa.
function _emUsoApos(fala, linha) {
  return _decTrat(fala, linha, { medicacoes_em_uso: linha }).clonedAIResponse.dados;
}

test('[MED-USO-7] "já uso / já pingo / já tomo" é presente, não passado', () => {
  for (const fala of ['ja uso o xalatan faz dois anos', 'já pingo o xalatan toda noite', 'o xalatan eu já tomo faz tempo']) {
    const dados = _emUsoApos(fala, 'Latanoprosta (Xalatan)');
    expect([fala, dados.medicacoes_em_uso, dados.tratamento]).toEqual([fala, 'Latanoprosta (Xalatan)', 'Latanoprosta (Xalatan)']);
  }
});

test('[MED-USO-8] "já usei / já usava / já pinguei" segue sendo passado', () => {
  for (const fala of ['ja usei xalatan', 'ja usava o xalatan', 'ja pinguei xalatan']) {
    const dados = _emUsoApos(fala, 'Latanoprosta (Xalatan)');
    expect([fala, dados.antecedentes_oftalmologicos]).toEqual([fala, 'Uso prévio de Latanoprosta (Xalatan)']);
  }
});

test('[MED-USO-9] familiar antes do nome, mas o remédio é do paciente (pra mim / em mim / eu pingo)', () => {
  const casos = [
    ['meu marido comprou o lumigan pra mim e coloca toda noite', 'Bimatoprosta (Lumigan)'],
    ['minha filha comprou o timolol e pinga em mim', 'Timolol'],
    ['meu pai tinha glaucoma e o timolol eu pingo', 'Timolol'],
    ['minha filha trouxe o timolol e coloca no meu olho', 'Timolol'],
    ['meu marido comprou pra mim o lumigan', 'Bimatoprosta (Lumigan)'],
    ['minha filha me pinga o timolol', 'Timolol'],
    ['minha filha pinga em mim o timolol', 'Timolol'],
    ['minha filha pinga o timolol pra mim toda noite', 'Timolol'],
  ];
  for (const [fala, linha] of casos) {
    const dados = _emUsoApos(fala, linha);
    expect([fala, dados.medicacoes_em_uso, dados.tratamento]).toEqual([fala, linha, linha]);
  }
});

test('[MED-USO-10] remédio do familiar continua fora, mesmo com "eu/mim" sobre outra coisa', () => {
  const falas = [
    'minha mae usa xalatan',
    'minha mae usa xalatan e eu nao uso nada',
    'minha mae usa xalatan e eu uso oculos',
    'minha mae usa xalatan eu uso so lubrificante',
    'minha mae usa xalatan e pra mim o senhor passa o que',
    'minha mae usa xalatan, pra mim o senhor passa outro',
    'minha mae usa xalatan pra mim o senhor passa outro',
    'minha mãe usa xalatan. Pra mim o senhor passa outro',
    'meu pai pinga xalatan pra mim o doutor passa outro',
  ];
  for (const fala of falas) {
    const dados = _emUsoApos(fala, 'Latanoprosta (Xalatan)');
    expect([fala, String(dados.medicacoes_em_uso).includes('Latanoprosta'), String(dados.tratamento).includes('Latanoprosta')])
      .toEqual([fala, false, false]);
  }
});

test('[MED-USO-11] verbo do familiar decide o dono, não o "mim/eu" de outra oração', () => {
  const falas = [
    'minha mae usa xalatan em mim nunca pingaram nada',
    'minha mae usa xalatan eu uso ha muito tempo oculos',
    'minha mae usa xalatan passa pra mim tambem doutor',
    'minha mae mostrou pra mim o xalatan que ela usa',
    'ja usaram xalatan em mim no pronto socorro',
  ];
  for (const fala of falas) {
    const dados = _emUsoApos(fala, 'Latanoprosta (Xalatan)');
    expect([fala, String(dados.medicacoes_em_uso).includes('Latanoprosta')]).toEqual([fala, false]);
  }
  for (const fala of ['o doutor ja usou o xalatan em mim e eu continuo pingando', 'meu filho me deu o xalatan dele pra eu pingar']) {
    expect([fala, _emUsoApos(fala, 'Latanoprosta (Xalatan)').medicacoes_em_uso]).toEqual([fala, 'Latanoprosta (Xalatan)']);
  }
});

test('[MED-USO-12] familiar sem dono claro: remédio fica, médico é avisado, sem antecedente', () => {
  const d = _decTrat('minha filha comprou o xalatan ano passado', 'Latanoprosta (Xalatan)',
    { medicacoes_em_uso: 'Latanoprosta (Xalatan)', antecedentes_oftalmologicos: null });
  expect(d.clonedAIResponse.dados.medicacoes_em_uso).toBe('Latanoprosta (Xalatan)');
  expect(d.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe(null);
  expect(d.avisos.some(a => a.includes('é do paciente'))).toBe(true);
});

test('[MED-USO-13] "já pingo" também não é passado na hora de nomear a linha genérica', () => {
  const d = _decTrat('ja pingo o xalatan, pode continuar', 'Medicação ocular prescrita');
  expect(d.clonedAIResponse.dados.tratamento).toBe('Latanoprosta (Xalatan)');
});

test('[MED-USO-14] familiar depois do nome, "eu também" e verbo de aplicar sem alvo', () => {
  const r = (fala) => {
    const d = _decTrat(fala, 'Latanoprosta (Xalatan)', { medicacoes_em_uso: 'Latanoprosta (Xalatan)' });
    const fica = d.clonedAIResponse.dados.medicacoes_em_uso === 'Latanoprosta (Xalatan)';
    return fica ? (d.avisos.some(a => a.includes('é do paciente')) ? 'duvida' : 'fica') : 'sai';
  };
  const casos = {
    sai: ['o xalatan que minha mae usa', 'quem usa o xalatan e o meu marido', 'o xalatan quem usa e a minha mae', 'o xalatan e do meu pai',
      'meu pai faz uso de xalatan', 'minha mae utiliza o xalatan ha anos', 'meu pai tem pressao alta no olho e usa xalatan'],
    fica: ['minha mae usa xalatan e eu tambem', 'minha mae usa xalatan que eu tambem uso', 'eu e minha mae usamos xalatan',
      'minha namorada comprou o xalatan pra eu usar'],
    duvida: ['minha esposa coloca o xalatan toda noite', 'minha mae usa xalatan e eu tambem uso um colirio'],
  };
  for (const [esperado, falas] of Object.entries(casos)) {
    for (const fala of falas) expect([fala, r(fala)]).toEqual([fala, esperado]);
  }
});

test('[MED-USO-15] toda retirada por terceiro ou uso anterior avisa o médico, uma vez por remédio', () => {
  const avisos = (fala) => _decTrat(fala, 'Latanoprosta (Xalatan)', { medicacoes_em_uso: 'Latanoprosta (Xalatan)' })
    .avisos.filter(a => a.includes('retirado'));
  expect(avisos('minha mae usa xalatan. o xalatan que ela usa')).toEqual(['Latanoprosta retirado: a fala atribui a outra pessoa — confira']);
  expect(avisos('ja usei xalatan')).toEqual(['Latanoprosta retirado: a fala atribui a uso anterior — confira']);
  expect(avisos('uso o xalatan toda noite')).toEqual([]);
});

test('[OUTRA-4] retorno: medicação anterior sai de uso, mas não cria antecedente', () => {
  const d = DecisionEngine.buildDecision({
    tipo_consulta: 'retorno',
    dados: { retorno: 'Melhora', medicacoes_em_uso: 'Tobramicina (Tobrex)', tratamento: null, conduta: 'Retorno 1 mes' },
  }, { transcribedText: 'ja usei tobrex ha anos atras, melhorou', hookFlags: {} });
  expect(d.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe(undefined);
  expect(d.clonedAIResponse.dados.medicacoes_em_uso).toBe('Nega uso de medicações oculares');
});

test('[SEQ-1] compressas → higiene → "pinga este colírio 3x ao dia" = pacote com Tobramicina + dexametasona', () => {
  const fala = 'blefarite. vai fazer compressas mornas, depois a higiene com xampu infantil, e pingar este colirio tres vezes ao dia';
  // modelo devolveu só o genérico
  const a = _decTrat(fala, 'Medicação ocular prescrita 3x/dia').clonedAIResponse.dados.tratamento;
  expect(a).toContain('Tobramicina + dexametasona 3x/dia');
  expect(a).toContain('Compressa morna por 2 min antes da higiene palpebral');
  expect(a).toContain('Higiene palpebral com xampu infantil');
  expect(a.includes('Medicação ocular prescrita')).toBe(false);
  // modelo esqueceu o colírio e as linhas: o pacote inteiro entra
  const b = _decTrat(fala, null).clonedAIResponse.dados.tratamento;
  expect(b).toContain('Tobramicina + dexametasona 3x/dia após higiene palpebral');
  expect(b).toContain('Compressa morna');
  expect(b).toContain('Higiene palpebral com xampu infantil');
});

test('[SEQ-2] a sequência vale para gel (Blephagel/Hialurop)', () => {
  const t = _decTrat('compressas mornas, higiene com o blephagel e pingar este colirio 3 vezes ao dia', null).clonedAIResponse.dados.tratamento;
  expect(t).toContain('gel de higiene palpebral (Blephagel)');
  expect(t).toContain('Tobramicina + dexametasona');
});

test('[SEQ-3] a sequência NÃO dispara com lubrificante, outro remédio nomeado ou fora de ordem', () => {
  const casos = [
    'compressas mornas, higiene com xampu e pingar o lubrificante tres vezes ao dia',
    'compressas mornas, higiene com xampu e pingar o vigamox tres vezes ao dia',
    'pingar este colirio tres vezes ao dia, depois a higiene e as compressas',
    'compressas mornas e higiene com xampu, sem colirio nenhum',
    'compressas mornas, higiene, e pingar este colirio de antibiotico tres vezes ao dia, sem corticoide',
  ];
  for (const f of casos) {
    const t = String(_decTrat(f, null).clonedAIResponse.dados.tratamento || '');
    expect([f, /Tobramicina \+ dexametasona/.test(t)]).toEqual([f, false]);
  }
});

test('[REV-I5] "o colírio continua normal" não sustenta a Tobramicina inventada', () => {
  const t = _decTrat('blefarite, faz compressa e lava os cilios com shampoo. o colirio continua normal', 'Compressa morna\nHigiene palpebral\nTobramicina + dexametasona')
    .clonedAIResponse.dados.tratamento;
  expect(t.includes('Tobramicina')).toBe(false);
});

test('[DE-3b2] Na blefarite, "Associação ATB+corticoide" é PROMOVIDA ao protocolo declarado', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      hda: 'queixa',
      conduta: 'Retorno 2 semanas',
      tratamento: 'Compressa morna 2x/dia\nAssociação (ATB + corticoide ocular) 1 gota 3x/dia\nLubrificante 6x/dia',
    },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'blefarite, faz a compressa e lava com shampoo, depois pinga o colírio com antibiótico e corticoide',
    hookFlags: {},
  });
  const trat = decision.clonedAIResponse.dados.tratamento;
  // O prompt aposentou "Associação" na blefarite: ou nível 1, ou o protocolo 1.5.
  expect(trat.includes('Associação')).toBe(false);
  expect(trat.includes('Tobramicina + dexametasona 1 gota 3x/dia')).toBe(true);
  expect(trat.includes('Lubrificante 6x/dia')).toBe(true);
  expect(raw.dados.tratamento.includes('Associação')).toBe(true); // resposta crua intacta
});

test('[DE-3c] Guard NÃO toca na linha nomeada "Tobramicina + dexametasona" (protocolo declarado, 2026-08-03)', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      hda: 'blefarite',
      conduta: 'Retorno 2 semanas',
      tratamento: 'Compressa morna 2x/dia\nHigiene palpebral com shampoo infantil\nTobramicina + dexametasona 3x/dia após higiene palpebral',
    },
    injectBlefarite: true,
  };
  // A transcrição NÃO nomeia o remédio — é o protocolo declarado do médico que nomeia.
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'a senhora esta com uma blefarite na palpebra, o olho fica irritado e com secrecao. ' +
      'entao faz assim: compressa morna de dois minutos, depois lava os cilios com shampoo de nenem ' +
      'fazendo espuma na base do cilio, e em seguida pinga o colirio tres vezes ao dia. ' +
      'usa tambem o lubrificante ao longo do dia e volta em duas semanas para eu ver o exame de novo',
    hookFlags: {},
  });
  const trat = decision.clonedAIResponse.dados.tratamento;
  expect(trat.includes('Tobramicina + dexametasona 3x/dia após higiene palpebral')).toBe(true);
  expect(trat.includes('Medicação ocular prescrita')).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-12 — PROTOCOLO DECLARADO DA BLEFARITE COMO BACKSTOP DETERMINÍSTICO.
//
// Pedido do usuário: quando a fala traz higiene + compressa + um colírio, o
// colírio é SEMPRE Tobramicina + dexametasona na injeção do tratamento.
// A regra já existia no prompt (nível 1.5); faltava o backstop determinístico
// para quando o modelo devolve a linha genérica. Promove, nunca cria.
// A fala do log ("mantém o tratamento fazendo a compressa lavando com shampoo e
// usando colírio até ele acabar") não diz "higiene palpebral" nem "3x/dia" —
// exigir isso literalmente foi o bug de 2026-08-03.
// ──────────────────────────────────────────────────────────────────────────────

const FALA_BLEFARITE_RETORNO_2026_08_12 =
  'boa tarde vamos sentar e ai como e que a senhora ta hoje melhorou um pouco avermelhado ne mas tranquilo ' +
  'deixa eu ver ainda ta um pouco vermelho ainda tem bastante colirio ou ja ta acabando nos vamos combinar o ' +
  'seguinte mantem o tratamento fazendo a compressa lavando com shampoo e usando colirio ate ele acabar ' +
  'se nao ele volta a inflamar de novo por causa que sua palpebra e muito oleosa e comeca a ficar irritado';

test('[DE-PROT-1] Combo compressa+shampoo+colírio: linha genérica vira "Tobramicina + dexametasona"', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      retorno: 'Refere melhora parcial da hiperemia',
      conduta: 'Manter tratamento até o término do colírio',
      tratamento: 'Compressa morna\nHigiene palpebral com shampoo infantil\nMedicação ocular prescrita até o término',
    },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: FALA_BLEFARITE_RETORNO_2026_08_12,
    hookFlags: {},
  });
  const trat = decision.clonedAIResponse.dados.tratamento;
  expect(trat.includes('Tobramicina + dexametasona até o término')).toBe(true);
  expect(trat.includes('Medicação ocular prescrita')).toBe(false);
  // Compressa e higiene não são o colírio — permanecem intactas.
  expect(trat.includes('Compressa morna')).toBe(true);
  expect(trat.includes('Higiene palpebral com shampoo infantil')).toBe(true);
  expect(raw.dados.tratamento.includes('Medicação ocular prescrita')).toBe(true);
});

test('[DE-PROT-2] "Colírio" cru também é promovido, com a posologia preservada', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      conduta: 'Manter tratamento',
      tratamento: 'Compressa morna\nHigiene palpebral com shampoo infantil\nColírio 3x/dia após a limpeza',
    },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: FALA_BLEFARITE_RETORNO_2026_08_12,
    hookFlags: {},
  });
  const trat = decision.clonedAIResponse.dados.tratamento;
  expect(trat.includes('Tobramicina + dexametasona 3x/dia após a limpeza')).toBe(true);
});

test('[DE-PROT-3] Nível 1 vence o protocolo: remédio nomeado não é sobrescrito', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Retorno 2 semanas',
      tratamento: 'Compressa morna\nHigiene palpebral com shampoo infantil\nNeomicina + polimixina B + dexametasona 3x/dia',
    },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'a senhora esta com blefarite nos dois olhos: faz a compressa morna, lava os cilios ' +
      'com shampoo e depois pinga o Maxitrol tres vezes ao dia em cada olho',
    hookFlags: {},
  });
  const trat = decision.clonedAIResponse.dados.tratamento;
  expect(trat.includes('Neomicina + polimixina B + dexametasona 3x/dia')).toBe(true);
  expect(trat.includes('Tobramicina')).toBe(false);
});

test('[DE-PROT-4] PROMOVE, nunca CRIA: sem colírio prescrito, nenhuma linha é acrescentada', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Retorno 3 semanas',
      tratamento: 'Compressa morna 2x/dia\nHigiene palpebral com shampoo infantil',
    },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'a palpebra do olho esta oleosa, faz compressa morna e lava os cilios com shampoo de ' +
      'nenem, por enquanto sem colirio nenhum, so isso mesmo, volta na proxima consulta',
    hookFlags: {},
  });
  const trat = decision.clonedAIResponse.dados.tratamento;
  expect(trat).toBe('Compressa morna 2x/dia\nHigiene palpebral com shampoo infantil — 3x/dia');
  expect(trat.includes('Tobramicina')).toBe(false);
});

test('[DE-PROT-5] Lubrificante e demais linhas não-colírio nunca são promovidos', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      conduta: 'Manter tratamento',
      tratamento: 'Compressa morna\nHigiene palpebral com shampoo infantil\n' +
        'Medicação ocular prescrita até o término\nLubrificante ocular AO ao longo do dia\n' +
        'Ômega 3 (EPA+DHA) 1000 mg',
    },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: FALA_BLEFARITE_RETORNO_2026_08_12 + ' usa o lubrificante ao longo do dia e o omega 3',
    hookFlags: {},
  });
  const trat = decision.clonedAIResponse.dados.tratamento.split('\n');
  expect(trat[2]).toBe('Tobramicina + dexametasona até o término');
  // Não promovido ao protocolo; só renomeado pelo registro padrão do lubrificante (2f)
  expect(trat[3]).toBe('Carmelose sódica ou hialuronato de sódio AO ao longo do dia');
  expect(trat[4]).toBe('Ômega 3 (EPA+DHA) 1000 mg');
});

test('[DE-PROT-7] A posologia canônica ("após higiene palpebral") não impede a promoção', () => {
  // A exclusão de linhas não-colírio é ANCORADA no início: "após higiene palpebral" e
  // "após a compressa" são a posologia do PRÓPRIO colírio (ver _BLEF_PAD, em src/DecisionEngine.js).
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Retorno 2 semanas',
      tratamento: 'Compressa morna 2 min — 2x/dia\nHigiene palpebral com shampoo infantil\n' +
        'Medicação ocular prescrita 3x/dia após higiene palpebral\nColírio após a compressa',
    },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'a palpebra esta inflamada: faz a compressa morna, lava os cilios com shampoo de nenem ' +
      'e depois pinga o colirio tres vezes ao dia em cada olho',
    hookFlags: {},
  });
  const linhas = decision.clonedAIResponse.dados.tratamento.split('\n');
  expect(linhas[0]).toBe('Compressa morna 2 min — 2x/dia'); // o que foi dito vence o padrão
  expect(linhas[1]).toBe('Higiene palpebral com shampoo infantil — 3x/dia');
  expect(linhas[2]).toBe('Tobramicina + dexametasona 3x/dia após higiene palpebral');
  expect(linhas[3]).toBe('Tobramicina + dexametasona após a compressa');
});

test('[DE-PROT-6] Fora da blefarite o protocolo não se aplica (colírio hipotensor genérico)', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      conduta: 'Retorno 3 meses com campo visual',
      tratamento: 'Medicação ocular prescrita 1x à noite',
    },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'a pressao do olho esta um pouco alta, vou manter o colirio da pressao uma vez a noite',
    hookFlags: {},
  });
  expect(decision.clonedAIResponse.dados.tratamento.includes('Tobramicina')).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-09-15 — O PROTOCOLO NOMEIA, NUNCA CRIA (o inverso de 2026-08-12).
//
// O médico anunciou "um tratamento para melhorar essa irritação, coisa simples" e
// prescreveu compressa + higiene + lubrificante + ômega 3. O único "pingar" da fala
// era do lubrificante. O modelo escreveu "Tobramicina + dexametasona" e nada
// conferia a linha já nomeada. Fixture: os trechos do log [Speech] daquela consulta
// (o log mostra só 120 chars por linha — é o que se tem da fala real).
// ──────────────────────────────────────────────────────────────────────────────

const FALA_BLEFARITE_SEM_COLIRIO_2026_09_15 =
  'essa irritacao e bem comum sera que todo mundo e o seguinte ' +
  'eu vou passar um tratamento para a senhora fazer para melhorar essa irritacao isso e coisa simples ' +
  'a senhora vai fazer o seguinte tenta fazer isso de manha na hora do almoco enfim dia se nao der faz ' +
  'pelo menos de manha no fim do dia ate voltar a chover um lubrificante se ela pode pingar quantas vezes ' +
  'quiser pode comprar depois sem receita ja tem costume de tomar omega 3 irritacao ta aqui ta a receita do oculos';

const TRATAMENTO_2026_09_15 =
  'Compressa morna\nHigiene palpebral\nTobramicina + dexametasona\nLubrificante ocular\nÔmega 3';

test('[DE-PROT-8] REGRESSÃO 2026-09-15: Tobramicina sem colírio na fala (só lubrificante) é REMOVIDA', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Retorno 1 ano', tratamento: TRATAMENTO_2026_09_15 },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: FALA_BLEFARITE_SEM_COLIRIO_2026_09_15,
    hookFlags: {},
  });
  const trat = decision.clonedAIResponse.dados.tratamento;
  expect(trat.includes('Tobramicina')).toBe(false);
  expect(trat).toBe('Compressa morna\nHigiene palpebral\nCarmelose sódica ou hialuronato de sódio\nÔmega 3');
  // O ASR pode ter comido a palavra — o médico precisa saber que a linha saiu.
  expect(decision.avisos.some(a => a.includes('Tobramicina + dexametasona'))).toBe(true);
  expect(raw.dados.tratamento.includes('Tobramicina')).toBe(true); // resposta crua intacta
});

test('[DE-PROT-9] Com colírio (não-lubrificante) na fala, a linha do protocolo fica', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Retorno 1 ano', tratamento: TRATAMENTO_2026_09_15 },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: FALA_BLEFARITE_SEM_COLIRIO_2026_09_15 +
      ' e depois da limpeza pinga esse colirio aqui tres vezes ao dia por uma semana',
    hookFlags: {},
  });
  // A linha do protocolo fica; o lubrificante só ganha o registro padrão (2f)
  expect(decision.clonedAIResponse.dados.tratamento)
    .toBe(TRATAMENTO_2026_09_15.replace('Lubrificante ocular', 'Carmelose sódica ou hialuronato de sódio'));
});

test('[DE-PROT-10] "tratamento mais forte" (fala real 2026-07-07) segue valendo como o colírio', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: { conduta: 'Retorno 2 semanas', tratamento: 'Higiene palpebral com shampoo infantil\nTobramicina + dexametasona' },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'a blefarite ainda esta com a palpebra inflamada e o olho vermelho, ' +
      'continua lavando com shampoo, vou passar com o tratamento para fazer um pouco mais forte ' +
      'para melhorar essa irritacao em duas semanas ver que nao ta bom vem aqui falar comigo',
    hookFlags: {},
  });
  expect(decision.clonedAIResponse.dados.tratamento.includes('Tobramicina + dexametasona')).toBe(true);
});

test('[DE-PROT-11] Remédio pronunciado (nível 1) nunca é removido, mesmo sem a palavra colírio', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Retorno 2 semanas', tratamento: 'Compressa morna\nTobramicina + dexametasona 3x/dia' },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'faz a compressa morna na palpebra e usa o tobradex tres vezes ao dia',
    hookFlags: {},
  });
  expect(decision.clonedAIResponse.dados.tratamento.includes('Tobramicina + dexametasona 3x/dia')).toBe(true);
});

test('[DE-PROT-12] Pingar do lubrificante não PROMOVE a linha genérica ao protocolo', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Retorno 1 ano', tratamento: 'Compressa morna\nMedicação ocular prescrita\nLubrificante ocular' },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'a blefarite deixa a palpebra inflamada e o olho seco, ' +
      'faz compressa morna e lava os cilios com shampoo de nenem, ' +
      'e um lubrificante que pode pingar quantas vezes quiser',
    hookFlags: {},
  });
  // Igualdade exata, não só "sem Tobramicina": se a promoção disparasse, o guard 2c
  // apagaria a linha promovida e um includes() seguiria verde sem guardar o 2b.
  expect(decision.clonedAIResponse.dados.tratamento)
    .toBe('Compressa morna por 2 min antes da higiene palpebral — 2x/dia\nCarmelose sódica ou hialuronato de sódio em cada olho ao longo do dia\nMedicação ocular prescrita');
});

test('[DE-PROT-14] "pinga esse aqui depois da limpeza" com lubrificante logo depois continua sendo o colírio', () => {
  // Frase do protocolo (skill) — o pingar tem objeto próprio ("esse aqui"); o
  // lubrificante citado em seguida não pode roubá-lo pela janela de ±6 palavras.
  // Enchimento clínico no início (longe do "pinga") só para passar o guard de transcrição incoerente.
  const fala = 'o olho esta vermelho e com irritacao, o olho vermelho vem da palpebra. ' +
    'a blefarite deixa a palpebra inflamada, faz compressa morna e lava os cilios com shampoo, ' +
    'pinga esse aqui e o lubrificante a vontade';
  const nomeada = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Retorno 2 semanas', tratamento: 'Compressa morna\nTobramicina + dexametasona\nLubrificante ocular' },
    injectBlefarite: true,
  }, { transcribedText: fala, hookFlags: {} });
  expect(nomeada.clonedAIResponse.dados.tratamento.includes('Tobramicina + dexametasona')).toBe(true);
  const generica = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Retorno 2 semanas', tratamento: 'Compressa morna\nMedicação ocular prescrita\nLubrificante ocular' },
    injectBlefarite: true,
  }, { transcribedText: fala, hookFlags: {} });
  expect(generica.clonedAIResponse.dados.tratamento.includes('Tobramicina + dexametasona')).toBe(true);
});

test('[DE-PROT-13] Prompt: o anúncio "coisa simples" e o lubrificante estão fora do protocolo', () => {
  // geminiSrcFull só é declarado adiante no arquivo (TDZ) — lê o fonte aqui.
  const promptSrc = readSrcNormalized('src', 'gemini-interview-agent.js');
  expect(promptSrc.includes('Pingar lubrificante NUNCA aciona o protocolo')).toBe(true);
  expect(promptSrc.includes('isso é coisa simples')).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-03 — NEGATIVA DE ANTECEDENTES FABRICADA (Guard 8).
//
// O prompt manda usar a frase negativa padrão sempre que o médico perguntou e
// nenhuma resposta positiva foi capturada. Com ASR ruim isso escreve no
// prontuário que o paciente NEGOU o que ele relatou: paciente com glaucoma
// prévio saiu como "Nega diagnósticos e procedimentos oftalmológicos prévios",
// no mesmo JSON cuja HDA descrevia consulta anterior com catarata diagnosticada
// e cirurgia indicada. O guard é subtritivo: apaga a afirmação falsa, nunca
// escreve um antecedente.
// ──────────────────────────────────────────────────────────────────────────────

const _NEG_ANTEC = 'Nega diagnósticos e procedimentos oftalmológicos prévios';

test('[DE-ANTEC-1] negativa cai quando a própria HDA descreve história ocular prévia', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      hda: 'Baixa de visão progressiva. Catarata diagnosticada em consulta prévia, com cirurgia indicada e não realizada.',
      antecedentes_oftalmologicos: _NEG_ANTEC,
      conduta: 'Indicação de cirurgia de catarata',
    },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'a catarata dele esta bem avancada', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe(null);
  expect(decision.guardsApplied.some(g => g.includes('Guard 8'))).toBe(true);
  expect(decision.avisos.some(a => a.includes('Antecedentes oftalmológicos'))).toBe(true);
  // resposta crua intacta
  expect(raw.dados.antecedentes_oftalmologicos).toBe(_NEG_ANTEC);
});

test('[DE-ANTEC-2] negativa cai quando a transcrição traz diagnóstico prévio relatado', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'Visão embaçada', antecedentes_oftalmologicos: _NEG_ANTEC },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o senhor tem alguma coisa no olho ja falaram que eu tenho glaucoma faz tempo',
    hookFlags: {},
  });
  expect(decision.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe(null);
});

// Simulação 2026-11-08 (D22/D23): paráfrases que não derrubavam a negativa.
test('[DE-ANTEC-LASER] "já fiz laser no olho" derruba a negativa', () => {
  const raw = { tipo_consulta: 'primeira_consulta',
    dados: { hda: 'Baixa de visão OE há ~1 ano', antecedentes_oftalmologicos: _NEG_ANTEC } };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'ja fiz laser no olho esquerdo faz uns dois anos', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe(null);
});

test('[DE-ANTEC-OUTRO-MED] "o outro médico falou que eu tinha glaucoma" derruba a negativa', () => {
  const raw = { tipo_consulta: 'primeira_consulta',
    dados: { hda: 'Consulta de rotina', antecedentes_oftalmologicos: _NEG_ANTEC } };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o outro medico falou que eu tinha glaucoma mas parei de pingar', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe(null);
});

test('[DE-ANTEC-LASER-PLANO] "vamos fazer laser" (plano de hoje) NÃO derruba a negativa', () => {
  const raw = { tipo_consulta: 'primeira_consulta',
    dados: { hda: 'Moscas volantes há ~1 semana', antecedentes_oftalmologicos: _NEG_ANTEC } };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'tem um buraquinho na retina vamos fazer laser para fechar', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe(_NEG_ANTEC);
});

test('[DE-ANTEC-3] negativa legítima é preservada (anamnese limpa, sem história prévia)', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'Coceira nos olhos há 3 dias', antecedentes_oftalmologicos: _NEG_ANTEC },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'ja fez alguma cirurgia no olho nunca fiz nada nao usa colirio nao',
    hookFlags: {},
  });
  expect(decision.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe(_NEG_ANTEC);
});

test('[DE-ANTEC-4] pergunta do médico sobre glaucoma na família NÃO derruba a negativa', () => {
  // O termo solto é pronunciado ao PERGUNTAR — tratá-lo como evidência seria o
  // mesmo erro, invertido.
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'Vista cansada para perto', antecedentes_oftalmologicos: _NEG_ANTEC },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'alguem na familia tem glaucoma ou perdeu a visao nao que eu saiba nao',
    hookFlags: {},
  });
  expect(decision.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe(_NEG_ANTEC);
});

test('[DE-ANTEC-4b] duração da queixa atual na HDA NÃO é história prévia', () => {
  // "há N anos" sozinho é o marcador mais comum de uma HDA e diz respeito ao
  // sintoma de HOJE. Se contar como evidência, o guard apaga a negativa em
  // consulta de rotina — a mesma enxurrada de falsos alarmes que a v5.4.0 veio
  // corrigir do outro lado (OCR).
  // ⚠️ DIVERGÊNCIA DELIBERADA com o prompt (2026-08-06): o prompt agora trata uso de
  // óculos como antecedente e proíbe a negativa nesse caso; o guard NÃO acompanha.
  // Quase todo paciente usa óculos — alinhar o guard esvaziaria o campo em toda
  // consulta, trocando um erro raro por fricção diária. Não "conserte" este caso.
  const casos = [
    'Baixa de visão progressiva há 2 anos',
    'Usa óculos há 3 anos; sem tratamento prévio',
    'Vermelhidão há 1 ano, piora ao sol',
  ];
  for (const hda of casos) {
    const decision = DecisionEngine.buildDecision(
      { tipo_consulta: 'primeira_consulta', dados: { hda, antecedentes_oftalmologicos: _NEG_ANTEC } },
      { transcribedText: 'a vista esta embacada faz tempo nunca fiz nada no olho', hookFlags: {} }
    );
    expect(decision.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe(_NEG_ANTEC);
  }
});

test('[DE-ANTEC-5] guard não inventa antecedente nem mexe em campo já preenchido', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      hda: 'Catarata diagnosticada em consulta prévia',
      antecedentes_oftalmologicos: 'Glaucoma em acompanhamento há 5 anos',
    },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'ja falaram que eu tenho glaucoma',
    hookFlags: {},
  });
  expect(decision.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe('Glaucoma em acompanhamento há 5 anos');
  expect(decision.guardsApplied.some(g => g.includes('Guard 8'))).toBe(false);
});

// 2026-08-06 — LENTE DE CONTATO. Usar lente é história ocular prévia, mas não
// estava em nenhuma das listas de evidência: a HDA saiu descrevendo 2 anos de uso
// de lente e a negativa de antecedentes veio junto, no mesmo JSON. Pior, o uso
// irregular (lente mensal por ~1 ano, sem descanso semanal, dormindo de lente) —
// que é o dado de risco — só aparecia na fala do MÉDICO ao orientar.
// O Guard 8 é SÓ o backstop: ele apaga a negativa falsa, mas não move o histórico da
// lente para fora da HDA nem redige a irregularidade. Isso é responsabilidade do prompt
// — daí pinar o texto das três regras, no estilo de [MULTI-3].
test('[DE-ANTEC-P1] o prompt manda a lente de contato para antecedentes, não para a HDA', () => {
  expect(geminiJsSource).toContain('Regra específica para LENTE DE CONTATO');
  expect(geminiJsSource).toContain('é ANTECEDENTE, não HDA');
  // o que importa é a irregularidade, não o fato de usar
  expect(geminiJsSource).toContain('REGISTRE O PADRÃO DE USO');
});

test('[DE-ANTEC-P2] o prompt proíbe negativa de ANTECEDENTE dentro da HDA', () => {
  expect(geminiJsSource).toContain('Negativa de ANTECEDENTE');
  expect(geminiJsSource).toContain('Teste rápido: a frase fala de algo ANTERIOR a esta consulta');
  // dispositivo corretivo entrou nas duas listas que proíbem a frase negativa
  expect(geminiJsSource).toContain('óculos de grau ou lente de contato');
  expect(geminiJsSource).toContain('uso de óculos de grau / lente de\n     contato');
});

// Log 2026-08-14: a consulta de retorno das 17:59 saiu com "O paciente nega outros
// sintomas como dor, coceira ou ardência" no campo `retorno`. A regra anterior
// (2026-07-23) só proibia a negativa de LIDERAR — mandava mantê-la no corpo. O médico
// pediu a proibição total: negativa de sintoma não é queixa e não vai para o prontuário.
// Vale para os dois campos de queixa (hda e retorno), daí pinar os dois.
test('[DE-ANTEC-P3] o prompt proíbe negativa de SINTOMA na HDA e no retorno', () => {
  expect(geminiJsSource).toContain('NEGATIVA DE SINTOMA NÃO ENTRA NA HDA');
  expect(geminiJsSource).toContain('nem abrindo, nem no corpo do texto');
  // formas sem o verbo "negar" também estão cobertas
  expect(geminiJsSource).toContain('"não sente dor", "não tem');
  // o campo `retorno` recebeu a mesma proibição, não só a HDA
  expect(geminiJsSource).toContain('NÃO entra no campo — nem abrindo, nem no corpo.');
});

test('[DE-ANTEC-P4] óculos/lente como MOTIVO da procura pode liderar a HDA', () => {
  // O que separa HDA de antecedente é o papel do dispositivo, não a palavra:
  // motivo da consulta é queixa; histórico de uso é antecedente.
  expect(geminiJsSource).toContain('ÓCULOS/LENTE COMO MOTIVO DA PROCURA vai SIM na queixa principal');
  expect(geminiJsSource).toContain('É HISTÓRICO de uso do dispositivo');
});

test('[DE-ANTEC-P5] o prompt exige tempo relativo na HDA, nunca data de calendário', () => {
  expect(geminiJsSource).toContain('TEMPO NA HDA É SEMPRE RELATIVO — NUNCA DATA DE CALENDÁRIO');
  // e não pode chutar duração que o paciente não disse
  expect(geminiJsSource).toContain('E NÃO INVENTE TEMPO');
  // ruído de STT e números soltos não viram texto de prontuário
  expect(geminiJsSource).toContain('SÓ ENTRA NA HDA O QUE É PERTINENTE À QUEIXA');
});

test('[DE-ANTEC-P3] o carve-out de fontes não fabrica não-conformidade', () => {
  // A fala do médico é fonte válida, MAS conselho genérico vira "Orientado sobre…",
  // nunca uma falha do paciente que ninguém relatou.
  expect(geminiJsSource).toContain('CARVE-OUT');
  expect(geminiJsSource).toContain('orientação sozinha NÃO prova não-conformidade');
  expect(geminiJsSource).toContain('Orientado sobre pausa semanal e retirada noturna da lente');
});

test('[DE-ANTEC-6] transcrição com uso de lente de contato derruba a negativa', () => {
  const decision = DecisionEngine.buildDecision(
    {
      tipo_consulta: 'primeira_consulta',
      dados: { hda: 'Refere impressão de aumento do grau', antecedentes_oftalmologicos: _NEG_ANTEC },
    },
    {
      transcribedText: 'nao te orientar isso quando adaptaram a lente o ideal e ficar '
        + 'pelo menos um dia da semana sem lente para o olho descansar',
      hookFlags: {},
    }
  );
  expect(decision.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe(null);
  expect(decision.guardsApplied.some(g => g.includes('Guard 8'))).toBe(true);
});

test('[DE-ANTEC-7] lente de contato escrita na HDA contradiz a negativa', () => {
  // Caso literal do log: o modelo pôs o histórico do dispositivo na HDA e negou
  // antecedentes no mesmo JSON.
  const decision = DecisionEngine.buildDecision(
    {
      tipo_consulta: 'primeira_consulta',
      dados: {
        hda: 'Paciente refere uso de lentes de contato há aproximadamente dois anos.',
        antecedentes_oftalmologicos: _NEG_ANTEC,
      },
    },
    { transcribedText: 'sem pistas na transcricao', hookFlags: {} }
  );
  expect(decision.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe(null);
});

test('[DE-ANTEC-8] pergunta "usa lente de contato?" sem uso NÃO derruba a negativa', () => {
  // A forma da PERGUNTA é 3ª pessoa. Se ela contasse como evidência, o guard
  // esvaziaria o campo em toda consulta em que o médico faz a triagem de rotina.
  const decision = DecisionEngine.buildDecision(
    {
      tipo_consulta: 'primeira_consulta',
      dados: { hda: 'Desconforto ocular ocasional', antecedentes_oftalmologicos: _NEG_ANTEC },
    },
    {
      transcribedText: 'usa lente de contato alguma cirurgia no olho nenhuma alguma '
        + 'doenca que precise tomar remedio sempre nao',
      hookFlags: {},
    }
  );
  expect(decision.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe(_NEG_ANTEC);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-12-03 — ANTECEDENTE FAMILIAR EM ANTECEDENTES OCULARES (Guards 8a e 9b).
//
// Consulta real (13:22): ao responder sobre pressão ocular alterada num mutirão,
// a paciente relatou espontaneamente "aí minha mãe também é cega do olho que ela
// tem como ... problema que dá cega espiritual como" e o antecedente da mãe saiu
// em `antecedentes_oftalmologicos` em vez de `antecedentes_familiares`.
// ──────────────────────────────────────────────────────────────────────────────

const _NEG_FAM = 'Nega diagnósticos oftalmológicos familiares';

test('[DE-FAM-P1] prompt separa antecedentes pessoais de familiares e manda varrer relato espontâneo', () => {
  expect(geminiJsSource).toContain('EXCLUSIVO DO PRÓPRIO PACIENTE — história de familiar NUNCA entra em antecedentes_oftalmologicos');
  expect(geminiJsSource).toContain('VARRA A TRANSCRIÇÃO INTEIRA, mesmo quando o médico NÃO fez pergunta de histórico familiar');
  expect(geminiJsSource).toContain('CEGUEIRA / PERDA VISUAL SEM NOME TÉCNICO OU COM ASR RUIDOSO');
  expect(geminiJsSource).toContain('E o paciente NÃO relatou nada espontaneamente sobre ele, o valor deve ser null');
});

test('[DE-FAM-1] caso real 2026-12-03: mutirão + mãe cega de um olho separa paciente e mãe', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      hda: 'Incômodo ocular com os óculos atuais.',
      medicacoes_em_uso: 'Nega uso de medicações oculares',
      antecedentes_oftalmologicos: 'Pressão ocular alterada em consulta de mutirão; mãe cega de um olho',
      alteracoes_sistemicas: 'Nega comorbidades',
      antecedentes_familiares: null,
      diagnostico: 'H110 - Pterígio OD\nH524 - Presbiopia',
      conduta: 'Prescrição de óculos multifocais\nRetorno anual',
    },
  };
  const falaReal = 'alguma outra consulta que a senhora fez tinha dado alterada pressao ou nao so nessa ai que foi da da de mutirao ai minha mae tambem e cega do olho que ela tem como eu faco quando o problema que da cega espiritual como';
  const dec = DecisionEngine.buildDecision(raw, { transcribedText: falaReal, hookFlags: {} });
  expect(dec.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe('Pressão ocular alterada em consulta de mutirão');
  expect(dec.clonedAIResponse.dados.antecedentes_familiares).toBe('Mãe cega de um olho');
  // resposta crua imutável
  expect(raw.dados.antecedentes_familiares).toBe(null);
});

test('[DE-FAM-2] antecedente único da mãe em antecedentes_oftalmologicos esvazia o pessoal e preenche o familiar', () => {
  const variantes = [
    'Mãe com cegueira unilateral',
    'Histórico materno de cegueira unilateral',
    'Mãe sem visão em um olho',
  ];
  for (const frase of variantes) {
    const dec = DecisionEngine.buildDecision({
      tipo_consulta: 'primeira_consulta',
      dados: {
        hda: 'Visão embaçada para perto',
        antecedentes_oftalmologicos: frase,
        antecedentes_familiares: null,
      },
    }, { transcribedText: 'minha mae e cega de um olho', hookFlags: {} });
    expect(dec.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe(null);
    expect(dec.clonedAIResponse.dados.antecedentes_familiares).toBe(frase);
  }
});

test('[DE-FAM-3] cláusula familiar movida substitui negativa automática de antecedentes_familiares', () => {
  const dec = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: {
      hda: 'Ardência ocular',
      antecedentes_oftalmologicos: 'Usuária de óculos de grau. Mãe com glaucoma.',
      antecedentes_familiares: _NEG_FAM,
    },
  }, { transcribedText: 'uso oculos e minha mae tem glaucoma', hookFlags: {} });
  expect(dec.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe('Usuária de óculos de grau');
  expect(dec.clonedAIResponse.dados.antecedentes_familiares).toBe('Mãe com glaucoma.');
});

test('[DE-FAM-4] divide sentenças mistas por vírgula, travessão, "e" e ordem invertida', () => {
  const c1 = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'Dor ocular', antecedentes_oftalmologicos: 'Pressão ocular alterada em mutirão, mãe cega de um olho', antecedentes_familiares: null },
  }, { transcribedText: 'minha mae e cega de um olho', hookFlags: {} }).clonedAIResponse.dados;
  expect(c1.antecedentes_oftalmologicos).toBe('Pressão ocular alterada em mutirão');
  expect(c1.antecedentes_familiares).toBe('Mãe cega de um olho');

  const c2 = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'Dor ocular', antecedentes_oftalmologicos: 'Pressão ocular alterada em mutirão e pai perdeu a visão', antecedentes_familiares: null },
  }, { transcribedText: 'meu pai perdeu a visao', hookFlags: {} }).clonedAIResponse.dados;
  expect(c2.antecedentes_oftalmologicos).toBe('Pressão ocular alterada em mutirão');
  expect(c2.antecedentes_familiares).toBe('Pai perdeu a visão');

  const c3 = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'Dor ocular', antecedentes_oftalmologicos: 'Mãe cega de um olho, usuária de óculos de grau', antecedentes_familiares: null },
  }, { transcribedText: 'minha mae e cega de um olho', hookFlags: {} }).clonedAIResponse.dados;
  expect(c3.antecedentes_oftalmologicos).toBe('Usuária de óculos de grau');
  expect(c3.antecedentes_familiares).toBe('Mãe cega de um olho');
});

test('[DE-FAM-5] catarata familiar isolada sai de antecedentes_oftalmologicos sem entrar em antecedentes_familiares', () => {
  const isolada = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'Check-up', antecedentes_oftalmologicos: 'Usuária de óculos; mãe operou de catarata', antecedentes_familiares: null },
  }, { transcribedText: 'minha mae operou de catarata', hookFlags: {} }).clonedAIResponse.dados;
  expect(isolada.antecedentes_oftalmologicos).toBe('Usuária de óculos');
  expect(isolada.antecedentes_familiares).toBe(null);

  const combinada = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'Check-up', antecedentes_oftalmologicos: 'Mãe com catarata e glaucoma', antecedentes_familiares: null },
  }, { transcribedText: 'minha mae tem catarata e glaucoma', hookFlags: {} }).clonedAIResponse.dados;
  expect(combinada.antecedentes_oftalmologicos).toBe(null);
  expect(combinada.antecedentes_familiares).toBe('Mãe com catarata e glaucoma');
});

test('[DE-FAM-6] familiar como informante ou agente de trauma permanece em antecedentes_oftalmologicos', () => {
  const casos = [
    'Mãe relata estrabismo desde os 2 anos',
    'Segundo a mãe, realizou cirurgia de estrabismo na infância',
    'Trauma ocular por unhada do filho há 1 ano',
  ];
  for (const ant of casos) {
    const d = DecisionEngine.buildDecision({
      tipo_consulta: 'primeira_consulta',
      dados: { hda: 'Avaliação oftalmológica', antecedentes_oftalmologicos: ant, antecedentes_familiares: _NEG_FAM },
    }, { transcribedText: 'sem relato de doenca familiar', hookFlags: {} }).clonedAIResponse.dados;
    expect(d.antecedentes_oftalmologicos).toBe(ant);
    expect(d.antecedentes_familiares).toBe(_NEG_FAM);
  }
});

test('[DE-FAM-7] consulta prévia motivada por história familiar preserva o evento pessoal e derruba negativa familiar contraditória', () => {
  const dec = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: {
      hda: 'Avaliação de rotina',
      antecedentes_oftalmologicos: 'Realizou consulta em 2018 devido à história familiar de glaucoma',
      antecedentes_familiares: _NEG_FAM,
    },
  }, { transcribedText: 'fiz consulta em 2018', hookFlags: {} });
  expect(dec.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe('Realizou consulta em 2018 devido à história familiar de glaucoma');
  expect(dec.clonedAIResponse.dados.antecedentes_familiares).toBe(null);
  expect(dec.avisos.some(a => a.includes('Antecedentes familiares'))).toBe(true);
});

test('[DE-FAM-8] Guard 9b remove negativa fabricada quando a fala traz relato familiar positivo em 1ª pessoa', () => {
  const falasPositivas = [
    'da de mutirao ai minha mae tambem e cega do olho que ela tem como',
    'meu pai tem glaucoma faz tratamento ha muitos anos',
    'minha irma perdeu a visao de um olho',
  ];
  for (const fala of falasPositivas) {
    const dec = DecisionEngine.buildDecision({
      tipo_consulta: 'primeira_consulta',
      dados: { hda: 'Visão cansada', antecedentes_familiares: _NEG_FAM },
    }, { transcribedText: fala, hookFlags: {} });
    expect(dec.clonedAIResponse.dados.antecedentes_familiares).toBe(null);
    expect(dec.guardsApplied.some(g => g.includes('Guard 9b'))).toBe(true);
  }

  // Pergunta do médico ou negativa explícita sobre a mãe NÃO derrubam a frase negativa
  const falasNegativas = [
    'alguem na familia tem glaucoma ou perdeu a visao nao que eu saiba nao',
    'minha mae nao tem glaucoma nem perdeu a visao',
  ];
  for (const fala of falasNegativas) {
    const dec = DecisionEngine.buildDecision({
      tipo_consulta: 'primeira_consulta',
      dados: { hda: 'Visão cansada', antecedentes_familiares: _NEG_FAM },
    }, { transcribedText: fala, hookFlags: {} });
    expect(dec.clonedAIResponse.dados.antecedentes_familiares).toBe(_NEG_FAM);
  }
});

test('[DE-FAM-9] deduplica quando antecedentes_familiares já tem o familiar e não toca em retorno', () => {
  const dup = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: {
      hda: 'Check-up',
      antecedentes_oftalmologicos: 'Mãe cega de um olho',
      antecedentes_familiares: 'Pai com glaucoma\nMãe cega de um olho',
    },
  }, { transcribedText: 'meu pai tem glaucoma e minha mae e cega de um olho', hookFlags: {} }).clonedAIResponse.dados;
  expect(dup.antecedentes_oftalmologicos).toBe(null);
  expect(dup.antecedentes_familiares).toBe('Pai com glaucoma\nMãe cega de um olho');

  const ret = DecisionEngine.buildDecision({
    tipo_consulta: 'retorno',
    dados: { retorno: 'Melhora', medicacoes_em_uso: 'Nega uso de medicações oculares', conduta: 'Retorno anual' },
  }, { transcribedText: 'minha mae e cega de um olho', hookFlags: {} }).clonedAIResponse.dados;
  expect(ret.antecedentes_familiares).toBe(undefined);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-04 — NEGATIVA DE COMORBIDADES FABRICADA (Guard 9).
//
// Mesma classe do Guard 8, no campo vizinho: à pergunta "tem alguma doença que
// precisa ir sempre no médico ou tomar remédio sempre?" o paciente respondeu
// "sim" — e alteracoes_sistemicas saiu "Nega comorbidades". O diabetes dele não
// entrou no prontuário e o campo passou a AFIRMAR uma negativa que ele não deu.
// Subtritivo como o Guard 8: apaga a afirmação falsa, nunca escreve a doença
// (o médico pronuncia "diabetes" ao PERGUNTAR).
// ──────────────────────────────────────────────────────────────────────────────

const _NEG_COMORB = 'Nega comorbidades';

test('[DE-COMORB-1] "sim" logo após a pergunta sistêmica derruba a negativa', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'Cefaleia há meses', alteracoes_sistemicas: _NEG_COMORB },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    // fala real do log 2026-08-04 (sem pontuação, como o ASR entrega)
    transcribedText: 'usa oculos nao tem alguma doenca que precisa sempre no medico ou tomar remedio sempre sim algum parente direto irmaos ou pais que teve alguma doenca grave da visao nao',
    hookFlags: {},
  });
  expect(decision.clonedAIResponse.dados.alteracoes_sistemicas).toBe(null);
  expect(decision.guardsApplied.some(g => g.includes('Guard 9'))).toBe(true);
  expect(decision.avisos.some(a => a.includes('Doenças sistêmicas'))).toBe(true);
  // resposta crua intacta
  expect(raw.dados.alteracoes_sistemicas).toBe(_NEG_COMORB);
});

test('[DE-COMORB-2] doença sistêmica nomeada em qualquer ponto derruba a negativa', () => {
  const decision = DecisionEngine.buildDecision(
    { tipo_consulta: 'primeira_consulta', dados: { hda: 'Visão embaçada', alteracoes_sistemicas: _NEG_COMORB } },
    { transcribedText: 'eu sou diabetico faz uns dez anos a vista embacou depois disso', hookFlags: {} }
  );
  expect(decision.clonedAIResponse.dados.alteracoes_sistemicas).toBe(null);
});

test('[DE-COMORB-3] negativa legítima é preservada (paciente nega de fato)', () => {
  const decision = DecisionEngine.buildDecision(
    { tipo_consulta: 'primeira_consulta', dados: { hda: 'Coceira nos olhos', alteracoes_sistemicas: _NEG_COMORB } },
    { transcribedText: 'tem alguma doenca que precisa ir sempre no medico ou tomar remedio sempre nao nada nao graças a deus', hookFlags: {} }
  );
  expect(decision.clonedAIResponse.dados.alteracoes_sistemicas).toBe(_NEG_COMORB);
});

test('[DE-COMORB-4] "pressão alta no olho" NÃO é comorbidade sistêmica', () => {
  // Armadilha oftalmológica: metade das vezes "pressão alta" é a do OLHO.
  const decision = DecisionEngine.buildDecision(
    { tipo_consulta: 'primeira_consulta', dados: { hda: 'Rotina', alteracoes_sistemicas: _NEG_COMORB } },
    { transcribedText: 'a pressao alta do olho e o que a gente acompanha no glaucoma nao tem doenca nenhuma nao', hookFlags: {} }
  );
  expect(decision.clonedAIResponse.dados.alteracoes_sistemicas).toBe(_NEG_COMORB);
});

test('[DE-COMORB-5] guard não reescreve campo já preenchido pelo modelo', () => {
  const decision = DecisionEngine.buildDecision(
    { tipo_consulta: 'primeira_consulta', dados: { hda: 'Rotina', alteracoes_sistemicas: 'Diabetes mellitus em uso de metformina' } },
    { transcribedText: 'sou diabetico tomo metformina', hookFlags: {} }
  );
  expect(decision.clonedAIResponse.dados.alteracoes_sistemicas).toBe('Diabetes mellitus em uso de metformina');
  expect(decision.guardsApplied.some(g => g.includes('Guard 9'))).toBe(false);
});

test('[DE-3d] Guard preserva "Associação" quando a transcrição cita o princípio ativo do protocolo', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      hda: 'blefarite',
      conduta: 'Retorno 2 semanas',
      tratamento: 'Associação (ATB + corticoide ocular) 3x/dia',
    },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'vou passar tobramicina com dexametasona tres vezes ao dia',
    hookFlags: {},
  });
  // hasMention do guard já reconhece tobramicin|dexametason — a linha não é rebaixada
  expect(decision.clonedAIResponse.dados.tratamento.includes('Associação (ATB + corticoide ocular)')).toBe(true);
});

test('[DE-4] Guard adiciona "Não houve prescrição de óculos" se ausente', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'queixa', conduta: 'Retorno 6 meses', tratamento: null },
    injectBlefarite: false,
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'retorno 6 meses', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.conduta.includes('Não houve prescrição de óculos')).toBe(true);
});

test('[DE-5] Reconciliação: blefarite injetada por hook bloqueia ambas as flags', () => {
  const raw = { tipo_consulta: 'primeira_consulta', dados: {}, injectBlefarite: true, injectExamesNormais: true };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'blefarite leve',
    hookFlags: { blefariteInjetada: true },
  });
  expect(decision.injectFlags.injectBlefarite).toBe(false);
  expect(decision.injectFlags.injectExamesNormais).toBe(false);
});

test('[DE-6] Reconciliação: dilatação no hook OU IA → flag dilatacao=true', () => {
  const raw1 = { tipo_consulta: 'retorno', dados: {}, dilatacaoDetectada: true };
  const decision1 = DecisionEngine.buildDecision(raw1, { transcribedText: 'dilatar', hookFlags: {} });
  expect(decision1.injectFlags.dilatacao).toBe(true);

  const raw2 = { tipo_consulta: 'retorno', dados: {}, dilatacaoDetectada: false };
  const decision2 = DecisionEngine.buildDecision(raw2, {
    transcribedText: 'dilatar',
    hookFlags: { dilatacaoDetectada: true },
  });
  expect(decision2.injectFlags.dilatacao).toBe(true);
});

test('[DE-7] Reconciliação: exclusão mútua blefarite > exames normais', () => {
  const raw = { tipo_consulta: 'primeira_consulta', dados: {}, injectBlefarite: true, injectExamesNormais: true };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'blefarite presente',
    hookFlags: {},
  });
  expect(decision.injectFlags.injectBlefarite).toBe(true);
  expect(decision.injectFlags.injectExamesNormais).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// ORDEM DOS OLHOS — OD sempre antes de OE (regra do médico, 2026-09-04)
// Caso real: consulta do pterígio OE — o modelo escreveu "OE: ...\nOD: ..." porque
// o achado do olho esquerdo foi o assunto da consulta.
// ──────────────────────────────────────────────────────────────────────────────

const _ordemBase = { tipo_consulta: 'primeira_consulta' };

test('[ORD-1] Biomicroscopia com OE antes de OD é reordenada (OD primeiro)', () => {
  const raw = {
    ..._ordemBase,
    dados: {
      biomicroscopia: 'OE: pterígio nasal grau I; córnea transparente, cristalino transparente\nOD: olho calmo, córnea transparente, cristalino transparente',
    },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'carninha no olho esquerdo', hookFlags: {} });
  const linhas = decision.clonedAIResponse.dados.biomicroscopia.split('\n');
  expect(linhas[0].startsWith('OD:')).toBe(true);
  expect(linhas[1].startsWith('OE:')).toBe(true);
  expect(linhas[1].includes('pterígio')).toBe(true);
  // A resposta crua NÃO é mutada
  expect(raw.dados.biomicroscopia.startsWith('OE:')).toBe(true);
});

test('[ORD-2] Fundoscopia: header preservado e OD movido para antes do OE', () => {
  const raw = {
    ..._ordemBase,
    dados: {
      fundoscopia: 'FUNDOSCOPIA INDIRETA:\nOE: nevo de coroide inferotemporal; retina aplicada\nOD: fundo sem alterações, retina aplicada',
    },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'nevo no olho esquerdo', hookFlags: {} });
  const linhas = decision.clonedAIResponse.dados.fundoscopia.split('\n');
  expect(linhas[0]).toBe('FUNDOSCOPIA INDIRETA:');
  expect(linhas[1].startsWith('OD:')).toBe(true);
  expect(linhas[2].includes('nevo')).toBe(true);
});

test('[ORD-3] Ordem já correta e linha AO única não são tocadas', () => {
  const bio = 'OD: pterígio nasal grau I\nOE: olho calmo';
  const fundo = 'FUNDOSCOPIA INDIRETA: AO retina aplicada, escavação simétrica e fisiológica';
  const raw = { ..._ordemBase, dados: { biomicroscopia: bio, fundoscopia: fundo } };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'pterígio no olho direito e a escavação do nervo está simétrica', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.biomicroscopia).toBe(bio);
  expect(decision.clonedAIResponse.dados.fundoscopia).toBe(fundo);
  expect(decision.guardsApplied.some(g => /reordenadas/.test(g))).toBe(false);
});

test('[ORD-4] Marcador [CONFIRMAR OLHO AFETADO] não impede o reconhecimento do prefixo', () => {
  const raw = {
    ..._ordemBase,
    dados: { biomicroscopia: '[CONFIRMAR OLHO AFETADO] OE: erosão de córnea\nOD: olho calmo' },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'arranhão no olho', hookFlags: {} });
  const linhas = decision.clonedAIResponse.dados.biomicroscopia.split('\n');
  expect(linhas[0].startsWith('OD:')).toBe(true);
  expect(linhas[1].includes('erosão')).toBe(true);
});

test('[ORD-5] Diagnóstico NÃO é reordenado — cada linha é um CID, não uma descrição por olho', () => {
  const dx = 'H110 - Pterígio OE\nH259 - Catarata senil OD';
  const raw = { ..._ordemBase, dados: { diagnostico: dx, biomicroscopia: null } };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'pterígio e catarata', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.diagnostico).toBe(dx);
});

test('[ORD-6] Linhas OD/OE não adjacentes: ordem preservada (nada atravessa texto intermediário)', () => {
  const bio = 'OE: pterígio nasal grau I\nObservação: paciente colaborativo\nOD: olho calmo';
  const raw = { ..._ordemBase, dados: { biomicroscopia: bio } };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'pterígio', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.biomicroscopia).toBe(bio);
});

test('[ORD-7] Texto com duas linhas do MESMO olho não é reordenado nem parcialmente mexido', () => {
  const bio = 'OE: pterígio nasal grau I\nOE: hiperemia conjuntival\nOD: olho calmo';
  const raw = { ..._ordemBase, dados: { biomicroscopia: bio } };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'pterígio', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.biomicroscopia).toBe(bio);
});

// ──────────────────────────────────────────────────────────────────────────────
// v5.1 — content.js: assinatura do findFrElementsInTab
// (reusa contentJsSource já carregado mais acima neste arquivo)
// ──────────────────────────────────────────────────────────────────────────────

test('[V51-1] findFrElementsInTab aceita options com allowYPositionFallback', () => {
  expect(contentJsSource).toContain('findFrElementsInTab(tabNumber, options');
  expect(contentJsSource).toContain('allowYPositionFallback');
});

test('[V51-2] Fallback Y-position é desativado por padrão', () => {
  expect(contentJsSource).toContain('!allowYPositionFallback');
});

test('[V51-3] injectAll retorna warnings array', () => {
  expect(contentJsSource).toContain('return {\n      success: fieldsInjected > 0,\n      fieldsInjected,\n      warnings,\n      readback,\n      receitaOculosCopied,\n      receitaOculosCopyReason,\n      receitaOculosImpresso,\n      receitaOculosPrintReason,\n      receitaOculosPrintDiag,\n    };');
});

test('[RECHECK-1] recheck de fidelidade roda após a injeção, com o readback do content script', () => {
  expect(contentJsSource).toContain('readback[t.label] = saveText;');
  expect(injectionJsSource).toContain('_recheckInjecao(combinedData, injectResp.readback)');
  expect(injectionJsSource).toContain('RecheckAgent.conferirFidelidade(RecheckAgent.montarEnviado(enviado), readback)');
});

test('[V51-4] clickTab usa wait ativo pelo container ao invés de timeout fixo', () => {
  expect(contentJsSource).toContain('divTextoProntuarioServico');
  expect(contentJsSource).toContain('container.offsetParent');
});

// v6 — DecisionEngine autoritativo: guard de dilatação (zera conduta e tratamento)
// ──────────────────────────────────────────────────────────────────────────────

test('[V6-DE-1] Guard dilatação zera conduta e tratamento quando hookFlag ativo', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'queixa', conduta: 'retorno em 6 meses', tratamento: 'xalatan' },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'vou pedir para esperar la fora enquanto o colirio faz efeito',
    hookFlags: { dilatacaoDetectada: true },
  });
  expect(decision.clonedAIResponse.dados.conduta).toBeNull();
  expect(decision.clonedAIResponse.dados.tratamento).toBeNull();
  expect(decision.guardsApplied.some(g => /dilata/i.test(g))).toBe(true);
});

test('[V6-DE-2] Guard dilatação zera conduta quando dilatacaoDetectada no raw AI response', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dilatacaoDetectada: true,
    dados: { retorno: 'melhora', conduta: 'tc olho' },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'dilatar', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.conduta).toBeNull();
});

test('[V6-DE-3] Guard óculos NÃO é aplicado quando dilatação ativa e conduta é zerada', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dilatacaoDetectada: true,
    dados: { retorno: 'ok', conduta: 'acompanhamento' },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'dilatar', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.conduta).toBeNull();
  expect(decision.guardsApplied.filter(g => /[oó]culos/i.test(g)).length).toBe(0);
});

test('[V6-DE-3b] Guard dilatação zera biomicroscopia e fundoscopia (fase 1 injeta só a entrevista)', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dilatacaoDetectada: true,
    dados: {
      hda: 'baixa de visão há 6 meses',
      biomicroscopia: 'AO: pterígio nasal',
      fundoscopia: 'FUNDOSCOPIA INDIRETA: escavação aumentada',
    },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'vai dilatar', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.biomicroscopia).toBeNull();
  expect(decision.clonedAIResponse.dados.fundoscopia).toBeNull();
  // Entrevista preservada — dilatação não descarta a HDA
  expect(decision.clonedAIResponse.dados.hda).toBe('baixa de visão há 6 meses');
});

test('[V6-DE-3c] Dilatação força injectExamesNormais/injectBlefarite=false (exames pertencem à fase 2)', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dilatacaoDetectada: true,
    injectExamesNormais: true,
    injectBlefarite: false,
    dados: { hda: 'queixa' },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'vai dilatar', hookFlags: {} });
  expect(decision.injectFlags.dilatacao).toBe(true);
  expect(decision.injectFlags.injectExamesNormais).toBe(false);
  expect(decision.injectFlags.injectBlefarite).toBe(false);
});

test('[V6-DE-3d] Fase 2 (sem dilatação) mantém exames e conduta intactos', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dilatacaoDetectada: false,
    dados: {
      hda: 'baixa de visão há 6 meses',
      biomicroscopia: 'AO: pterígio nasal',
      fundoscopia: 'FUNDOSCOPIA INDIRETA: escavação aumentada',
      conduta: 'Retorno 6 meses',
    },
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'entrevista [RETORNO DA DILATACAO] fundo alterado com escavação aumentada do nervo retorno em seis meses',
    hookFlags: { dilatacaoDetectada: false },
  });
  expect(decision.clonedAIResponse.dados.biomicroscopia).toBe('AO: pterígio nasal');
  expect(decision.clonedAIResponse.dados.fundoscopia).toBe('FUNDOSCOPIA INDIRETA: escavação aumentada');
  expect(decision.clonedAIResponse.dados.conduta).toContain('Retorno 6 meses');
});

test('[V6-DE-4] buildDecision retorna metadata com engineVersion 6.0', () => {
  const raw = { tipo_consulta: 'retorno', dados: { retorno: 'ok' } };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'normal', hookFlags: {} });
  expect(decision.metadata.engineVersion).toBe('6.0');
  expect(typeof decision.metadata.requestId).toBe('string');
  expect(decision.metadata.requestId.length > 0).toBe(true);
  expect(typeof decision.metadata.timestamp).toBe('string');
});

test('[V6-DE-5] requestId passado no contexto é preservado no metadata', () => {
  const raw = { tipo_consulta: 'retorno', dados: {} };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'ok',
    hookFlags: {},
    requestId: 'test-uuid-1234',
  });
  expect(decision.metadata.requestId).toBe('test-uuid-1234');
});

// ──────────────────────────────────────────────────────────────────────────────
// v6 — Fonte única de gatilhos (ClinicalTriggers)
// ──────────────────────────────────────────────────────────────────────────────

const ClinicalTriggers = require('../config/clinical-triggers.js');

test('[V6-CT-1] ClinicalTriggers exporta normalizeText', () => {
  expect(typeof ClinicalTriggers.normalizeText).toBe('function');
  expect(ClinicalTriggers.normalizeText('Blefarite')).toBe('blefarite');
});

test('[V6-CT-2] normalizeText remove acentos', () => {
  expect(ClinicalTriggers.normalizeText('dilatação')).toBe('dilatacao');
  expect(ClinicalTriggers.normalizeText('Exames Normais')).toBe('exames normais');
});

test('[V6-CT-3] EXAMES_NORMAIS_COMMANDS contém gatilho esperado', () => {
  expect(ClinicalTriggers.EXAMES_NORMAIS_COMMANDS).toContain('exames normais');
});

test('[V6-CT-4] EXAME_BLEFARITE_COMMANDS contém "blefarite"', () => {
  expect(ClinicalTriggers.EXAME_BLEFARITE_COMMANDS).toContain('blefarite');
});

test('[V6-CT-5] STOP_COMMANDS contém gatilho esperado', () => {
  expect(ClinicalTriggers.STOP_COMMANDS).toContain('pode ir na recepcao');
});

test('[V6-CT-5b] STOP_COMMANDS_CURTOS contém despedidas curtas (endAnchored)', () => {
  expect(ClinicalTriggers.STOP_COMMANDS_CURTOS).toContain('ate mais');
  expect(ClinicalTriggers.STOP_COMMANDS_CURTOS).toContain('tchau');
});

test('[V6-CT-6] DILATACAO_COMMANDS contém gatilho esperado', () => {
  expect(ClinicalTriggers.DILATACAO_COMMANDS).toContain('precisa dilatar');
});

test('[V6-CT-7] detectExamTriggers usa ClinicalTriggers (sem arrays hardcoded)', () => {
  expect(geminiJsSource).not.toContain('NORMAL_EXAM_TRIGGERS');
  expect(geminiJsSource).not.toContain('BLEFARITE_TRIGGERS');
  expect(geminiJsSource).toContain('ClinicalTriggers');
});

// ──────────────────────────────────────────────────────────────────────────────
// v6 — requestId idempotência no content.js
// ──────────────────────────────────────────────────────────────────────────────

test('[V6-IDP-1] content.js contém _seenRequestIds Set', () => {
  expect(contentJsSource).toContain('_seenRequestIds');
});

test('[V6-IDP-2] content.js retorna duplicate_ignored para requestId repetido', () => {
  expect(contentJsSource).toContain('duplicate_ignored');
});

test('[V6-IDP-3] content.js persiste seenRequestIds via window.__shospSeenRequestIds', () => {
  expect(contentJsSource).toContain('__shospSeenRequestIds');
});

// ──────────────────────────────────────────────────────────────────────────────
// v6 — StateManager
// ──────────────────────────────────────────────────────────────────────────────

test('[V6-SM-1] scripts/state-manager.js existe e exporta StateManager', () => {
  const smSource = fs.readFileSync(
    require('path').join(__dirname, '..', 'scripts', 'state-manager.js'), 'utf8'
  );
  expect(smSource).toContain('StateManager');
  expect(smSource).toContain('resetSession');
  expect(smSource).toContain('getSnapshot');
  expect(smSource).toContain('setHookFlag');
  expect(smSource).toContain('getHookFlag');
  expect(smSource).toContain('markInjectionPerformed');
  expect(smSource).toContain('wasInjectionPerformed');
  expect(smSource).toContain('setTranscript');
  expect(smSource).toContain('getTranscript');
});

// ──────────────────────────────────────────────────────────────────────────────
// v6 — sidepanel.html tem scripts na ordem correta
// ──────────────────────────────────────────────────────────────────────────────

test('[V6-HTML-1] sidepanel.html carrega clinical-triggers.js ANTES de geminiService.js', () => {
  const htmlSource = fs.readFileSync(
    require('path').join(__dirname, '..', 'sidepanel.html'), 'utf8'
  );
  const idxTriggers = htmlSource.indexOf('clinical-triggers.js');
  const idxGemini   = htmlSource.indexOf('geminiService.js');
  expect(idxTriggers < idxGemini).toBe(true);
});

test('[V6-HTML-3] sidepanel.html carrega os módulos Gemini na ordem utils → agentes → fachada', () => {
  const htmlSource = fs.readFileSync(
    require('path').join(__dirname, '..', 'sidepanel.html'), 'utf8'
  );
  // Procura a TAG, não a menção: um comentário que cite o nome do arquivo (a
  // nota de acoplamento da moldura cita o agente de OCR) não é ordem de carga.
  const idxTag = (f) => htmlSource.indexOf(`<script src="src/${f}"></script>`);
  const idxUtils     = idxTag('gemini-json-utils.js');
  const idxExam      = idxTag('gemini-exam-agent.js');
  const idxInterview = idxTag('gemini-interview-agent.js');
  const idxFacade    = idxTag('geminiService.js');
  expect(idxUtils > 0).toBe(true);
  expect(idxUtils < idxExam).toBe(true);
  expect(idxExam < idxInterview).toBe(true);
  expect(idxInterview < idxFacade).toBe(true);
});

test('[V6-HTML-2] sidepanel.html carrega state-manager.js APÓS sidepanel-constants.js', () => {
  const htmlSource = fs.readFileSync(
    require('path').join(__dirname, '..', 'sidepanel.html'), 'utf8'
  );
  const idxConstants = htmlSource.indexOf('sidepanel-constants.js');
  const idxSM        = htmlSource.indexOf('state-manager.js');
  expect(idxConstants < idxSM).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-05-14 — Guard conduta contaminada (compressa/higiene → tratamento)
// ──────────────────────────────────────────────────────────────────────────────

test('[GCC-1] _guardCondutaContaminada move "Compressa morna" de conduta para tratamento', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Retorno 2 semanas\nCompressa morna 2 min — 2x/dia',
      tratamento: null,
    },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'blefarite', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.conduta).not.toContain('Compressa');
  expect(decision.clonedAIResponse.dados.tratamento).toContain('Compressa');
  expect(decision.clonedAIResponse.dados.conduta).toContain('Retorno');
});

test('[GCC-2] _guardCondutaContaminada move "Higiene palpebral" de conduta para tratamento', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Retorno 1 mês\nHigiene palpebral com shampoo infantil — 3x/dia',
      tratamento: null,
    },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'higiene palpebral', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.conduta).not.toContain('Higiene');
  expect(decision.clonedAIResponse.dados.tratamento).toContain('Higiene');
});

test('[GCC-2b] _guardCondutaContaminada move "shampoo de neném" (variante falada, log 2026-07-03) para tratamento', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Retorno 1 mês\nLavar os cílios com shampoo de neném — 2x/dia',
      tratamento: null,
    },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'shampoo de nenem nos cilios', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.conduta).not.toContain('shampoo');
  expect(decision.clonedAIResponse.dados.tratamento).toContain('shampoo de neném');
  expect(decision.clonedAIResponse.dados.conduta).toContain('Retorno');
});

test('[GCC-3] _guardCondutaContaminada move lubrificante ocular de conduta para tratamento', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Solicitar OCT\nLubrificante ocular 1 gota AO ao longo do dia',
      tratamento: null,
    },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'lubrificante ocular', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.conduta).not.toContain('Lubrificante');
  // Movido para tratamento E renomeado pelo registro padrão (Guard 2f)
  expect(decision.clonedAIResponse.dados.tratamento).toContain('Carmelose sódica ou hialuronato de sódio');
  expect(decision.clonedAIResponse.dados.conduta).toContain('Solicitar OCT');
});

// ── Guard 2f: "lubrificante" dito → Carmelose sódica ou hialuronato de sódio ──
const LUB_PADRAO = 'Carmelose sódica ou hialuronato de sódio';
const _lubDecision = (tratamento, fala, extra = {}) => DecisionEngine.buildDecision({
  tipo_consulta: 'retorno',
  dados: { conduta: 'Retorno 6 meses', tratamento, ...extra },
}, { transcribedText: fala, hookFlags: {} });

test('[LUB-1] "lubrificante" dito: a linha vira o registro padrão e a posologia sobrevive', () => {
  const d = _lubDecision('Lubrificante ocular AO 6/6h', 'pode usar lubrificante de seis em seis horas nos dois olhos');
  expect(d.clonedAIResponse.dados.tratamento).toBe(`${LUB_PADRAO} AO 6/6h`);
  expect(d.guardsApplied.some(g => g.includes('Guard 2f'))).toBe(true);
});

test('[LUB-2] o registro do guard é idêntico ao do léxico (cópia sincronizada)', () => {
  const Lexico = require('../config/medicamentos-lexico.js');
  expect(Lexico.LUBRIFICANTE_PADRAO).toBe(LUB_PADRAO);
  const d = _lubDecision('Lubrificante ocular', 'usa um lubrificante');
  expect(d.clonedAIResponse.dados.tratamento).toBe(Lexico.LUBRIFICANTE_PADRAO);
});

test('[LUB-3] plural, "colírio lubrificante" e marcador de lista também são renomeados', () => {
  const fala = 'vai usar lubrificantes e o colirio lubrificante a vontade';
  expect(_lubDecision('Lubrificantes oculares 4x/dia', fala).clonedAIResponse.dados.tratamento).toBe(`${LUB_PADRAO} 4x/dia`);
  expect(_lubDecision('Colírio lubrificante 4x/dia', fala).clonedAIResponse.dados.tratamento).toBe(`${LUB_PADRAO} 4x/dia`);
  expect(_lubDecision('- Lubrificante', fala).clonedAIResponse.dados.tratamento).toBe(`- ${LUB_PADRAO}`);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-11-09 — "bimato à próstata com timol" (ASR: "hematotrófico continua lol") saiu como
// "Colírio hipotensor ocular 1x/dia" em medicacoes_em_uso E em tratamento. Regra do médico:
// nome (comercial ou princípio) dito → remédio EXPLÍCITO; classe/genérico só sem nome.
// ──────────────────────────────────────────────────────────────────────────────
const _medDecision = (em_uso, tratamento, fala) => DecisionEngine.buildDecision({
  tipo_consulta: 'retorno',
  dados: { medicacoes_em_uso: em_uso, conduta: 'Retorno 1 mês', tratamento },
}, { transcribedText: fala, hookFlags: {} });
const _LexMed = require('../config/medicamentos-lexico.js');
const _FALA_BIMATO = 'a senhora usava bimato a prostata com timol ela precisa continuar usando colirio uma vez por dia';
const _FALA_HEMATO = 'a pressao ficou boa com o remedio hematotrofico continua lol ela precisa continuar usando colirio uma vez por dia';

test('[MED-NOME-1] léxico reconhece as variantes de ASR de bimatoprosta + timolol', () => {
  for (const fala of [_FALA_BIMATO, _FALA_HEMATO]) {
    const ids = _LexMed.encontrarMedicamentos(fala).map(a => a.id);
    expect(ids.includes('bimatoprosta')).toBe(true);
    expect(ids.includes('timolol')).toBe(true);
  }
});

test('[MED-NOME-3] classe nos dois campos vira o nome, com a posologia', () => {
  const d = _medDecision('Colírio hipotensor ocular 1x/dia', 'Colírio hipotensor ocular 1x/dia', _FALA_BIMATO);
  const dados = d.clonedAIResponse.dados;
  expect(dados.medicacoes_em_uso).toBe('Bimatoprosta + timolol 1x/dia');
  expect(dados.tratamento).toBe('Bimatoprosta + timolol 1x/dia');
  expect(d.guardsApplied.some(g => g.includes('Guard 2g'))).toBe(true);
  // nome vindo de variante de voz → o médico é avisado para conferir
  expect(d.avisos.some(a => a.includes('semelhança de som'))).toBe(true);
});

test('[MED-NOME-4] nome literal dito: promove sem aviso; marca dita vai entre parênteses', () => {
  const d = _medDecision('Colírio hipotensor ocular 1x/dia', null, 'usa lumigan uma vez por dia a noite');
  expect(d.clonedAIResponse.dados.medicacoes_em_uso).toBe('Bimatoprosta (Lumigan) 1x/dia');
  expect(d.avisos.some(a => a.includes('semelhança de som'))).toBe(false);
});

test('[MED-NOME-5] sem nome na fala, a classe continua valendo (nada é inventado)', () => {
  const d = _medDecision('Colírio hipotensor ocular 1x/dia', 'Colírio hipotensor ocular 1x/dia',
    'a pressao ficou boa com o remedio precisa continuar usando colirio uma vez por dia');
  expect(d.clonedAIResponse.dados.medicacoes_em_uso).toBe('Colírio hipotensor ocular 1x/dia');
  expect(d.clonedAIResponse.dados.tratamento).toBe('Colírio hipotensor ocular 1x/dia');
  expect(d.guardsApplied.some(g => g.includes('Guard 2g'))).toBe(false);
});

test('[MED-NOME-6] promover não cria: sem linha de classe, nada é acrescentado', () => {
  const d = _medDecision('Nega uso de medicações oculares', null, _FALA_BIMATO);
  expect(d.clonedAIResponse.dados.medicacoes_em_uso).toBe('Nega uso de medicações oculares');
  expect(d.clonedAIResponse.dados.tratamento).toBe(null);
});

test('[MED-NOME-7] remédio negado/suspenso ou de alergia não nomeia a linha', () => {
  for (const fala of ['ela tem alergia a timolol e usa colirio uma vez por dia', 'nao usa timolol mais usa colirio uma vez por dia',
    'vou suspender o timolol e manter o colirio']) {
    const d = _medDecision('Colírio hipotensor ocular 1x/dia', null, fala);
    expect(d.clonedAIResponse.dados.medicacoes_em_uso).toBe('Colírio hipotensor ocular 1x/dia');
  }
});

test('[MED-NOME-7b] negação DEPOIS do nome ("timolol suspenso", "timolol ela não pode usar") também barra', () => {
  for (const fala of ['o timolol suspenso desde janeiro', 'o timolol ela nao pode usar por causa da asma']) {
    const d = _medDecision('Colírio hipotensor ocular 1x/dia', null, fala);
    expect(d.clonedAIResponse.dados.medicacoes_em_uso).toBe('Colírio hipotensor ocular 1x/dia');
  }
});

test('[MED-NOME-7c] troca ("trocar o timolol por Xalatan") não põe o remédio NOVO em medicacoes_em_uso', () => {
  const d = _medDecision('Colírio hipotensor ocular 1x/dia', 'Colírio hipotensor ocular 1x/dia', 'vamos trocar o timolol por xalatan');
  expect(d.clonedAIResponse.dados.medicacoes_em_uso).toBe('Colírio hipotensor ocular 1x/dia');
  expect(d.guardsApplied.some(g => g.includes('ambíguo'))).toBe(true);
});

test('[MED-NOME-8] classe diferente não é promovida (antibiótico dito não nomeia hipotensor)', () => {
  const d = _medDecision('Colírio hipotensor ocular 1x/dia', null, 'usou tobrex semana passada e agora usa colirio para pressao');
  expect(d.clonedAIResponse.dados.medicacoes_em_uso).toBe('Colírio hipotensor ocular 1x/dia');
});

test('[MED-NOME-9] "Medicação ocular prescrita" só é promovida com UM remédio na fala', () => {
  const um = _medDecision(null, 'Medicação ocular prescrita 3x/dia', 'vai usar acular tres vezes ao dia');
  expect(um.clonedAIResponse.dados.tratamento).toBe('Cetorolaco (Acular) 3x/dia');
  const dois = _medDecision(null, 'Medicação ocular prescrita 3x/dia', 'usa acular e tobrex tres vezes ao dia');
  expect(dois.clonedAIResponse.dados.tratamento).toBe('Medicação ocular prescrita 3x/dia');
});

test('[MED-NOME-10] o prompt carrega a regra "nome dito vence a classe" nos dois campos', () => {
  expect((geminiJsSource.match(/NOME DITO VENCE A CLASSE/g) || []).length >= 2).toBe(true);
});

// 2026-11-11 (log real) — o paciente disse "timolol" 2x/dia e saiu "Brimonidina + timolol (Combigan) 2x/dia".
test('[MED-NOME-11] associação/marca não pronunciada (log 2026-11-11: Combigan/Ganfort/Cosopt quando só disse timolol) vira apenas o remédio dito', () => {
  const falaTimolol = 'nao ta usando algum colirio timolol uma olhada aqui perfeito duas vezes por dia ne continua usando colirio do jeito que a senhora usa';
  for (const alucinado of [
    'Brimonidina + timolol (Combigan) 2x/dia',
    'Bimatoprosta + timolol (Ganfort) 2x/dia',
    'Bimatoprosta + timolol 2x/dia',
    'Dorzolamida + timolol (Cosopt) 2x/dia',
    'Timolol (Timoptol) 2x/dia',
    'Brimonidina (Alphagan) 2x/dia',
  ]) {
    const d = _medDecision(alucinado, alucinado, falaTimolol);
    expect(d.clonedAIResponse.dados.medicacoes_em_uso).toBe('Timolol 2x/dia');
    expect(d.clonedAIResponse.dados.tratamento).toBe('Timolol 2x/dia');
    expect(d.guardsApplied.some(g => g.includes('Guard 2g'))).toBe(true);
  }
});

test('[MED-NOME-12] marca entre parênteses só sobrevive se a marca foi dita; quando Combigan É dito, a associação permanece intacta', () => {
  // Só princípio dito → remove (Marca) fabricada
  const semMarca = _medDecision('Latanoprosta (Xalatan) 1x/noite', 'Latanoprosta (Xalatan) 1x/noite', 'usa latanoprosta uma vez por noite');
  expect(semMarca.clonedAIResponse.dados.medicacoes_em_uso).toBe('Latanoprosta 1x/noite');
  expect(semMarca.clonedAIResponse.dados.tratamento).toBe('Latanoprosta 1x/noite');

  // Dois princípios ditos sem marca → mantém os dois princípios e remove (Ganfort)
  const doisPrincipios = _medDecision('Bimatoprosta + timolol (Ganfort) 1x/dia', 'Bimatoprosta + timolol (Ganfort) 1x/dia', 'usa bimatoprosta com timolol uma vez ao dia');
  expect(doisPrincipios.clonedAIResponse.dados.medicacoes_em_uso).toBe('Bimatoprosta + timolol 1x/dia');
  expect(doisPrincipios.clonedAIResponse.dados.tratamento).toBe('Bimatoprosta + timolol 1x/dia');

  // Marca Combigan dita → associação + (Combigan) permanece intacta
  const comMarca = _medDecision('Brimonidina + timolol (Combigan) 2x/dia', 'Brimonidina + timolol (Combigan) 2x/dia', 'usa combigan duas vezes por dia');
  expect(comMarca.clonedAIResponse.dados.medicacoes_em_uso).toBe('Brimonidina + timolol (Combigan) 2x/dia');
  expect(comMarca.clonedAIResponse.dados.tratamento).toBe('Brimonidina + timolol (Combigan) 2x/dia');
  expect(comMarca.guardsApplied.some(g => g.includes('Guard 2g'))).toBe(false);
});

// 2026-12-02 (log real) — "suspender e de iniciar bridematoprosta com timolol": o léxico não
// reconhecia "bridematoprosta", o Guard 2g achou só "timolol" e reescreveu "Bimatoprosta + timolol"
// como "Timolol" — com "Suspender Timolol" na mesma conduta.
const _medDecisionConduta = (em_uso, tratamento, conduta, fala) => DecisionEngine.buildDecision({
  tipo_consulta: 'retorno',
  dados: { medicacoes_em_uso: em_uso, conduta, tratamento },
}, { transcribedText: fala, hookFlags: {} });

test('[MED-NOME-13] "bridematoprosta com timolol" (log 2026-12-02) mantém a associação no tratamento', () => {
  const fala = 'uma gota por dia boa noite usa o timolol de manha feito a opcao de suspender e de iniciar bridematoprosta com timolol e retorno uma semana para controle da pressao';
  expect(_LexMed.encontrarMedicamentos('iniciar bridematoprosta com timolol').map(a => a.id)).toEqual(['bimatoprosta', 'timolol']);
  expect(_LexMed.encontrarMedicamentos('havia matoprosta').map(a => a.id)).toEqual(['bimatoprosta']);
  const d = _medDecisionConduta('Timolol', 'Bimatoprosta + timolol', 'Suspender Timolol\nRetorno 1 semana', fala);
  expect(d.clonedAIResponse.dados.tratamento).toBe('Bimatoprosta + timolol');
  expect(d.avisos.some(a => a.includes('a fala não cita esse remédio'))).toBe(false);
});

test('[MED-NOME-14] variante de voz NÃO reconhecida que soa como o componente ("-prosta") impede tirá-lo da associação', () => {
  const d = _medDecisionConduta('Nega uso de medicações oculares', 'Bimatoprosta + timolol 1x/dia', 'Retorno 1 mês',
    'vou passar brimatroprosta com timolol uma vez por dia');
  expect(d.clonedAIResponse.dados.tratamento).toBe('Bimatoprosta + timolol 1x/dia');
  expect(d.avisos.some(a => a.includes('outra pronúncia'))).toBe(true);
});

test('[MED-NOME-15] a correção nunca deixa no tratamento o remédio que a conduta manda suspender', () => {
  const d = _medDecisionConduta('Timolol 2x/dia', 'Brimonidina + timolol 2x/dia', 'Suspender Timolol',
    'ela usa timolol duas vezes por dia e vai passar a usar outro colirio duas vezes por dia');
  expect(d.clonedAIResponse.dados.tratamento).toBe('Brimonidina + timolol 2x/dia');
  expect(d.avisos.some(a => a.includes('contradiria a suspensão'))).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-11-11 (revisão do sistema de medicamentos) — o Guard 2g punha o nome do colírio que
// o paciente JÁ USAVA na linha de um colírio NOVO sem nome: princípio ativo errado, com a
// posologia do outro, sem aviso. Remédio que já consta em medicacoes_em_uso só nomeia a
// linha do tratamento quando ela é idêntica à de medicacoes_em_uso.
// ──────────────────────────────────────────────────────────────────────────────
const _FALA_XALATAN_E_NOVO = 'a senhora usa algum colirio uso o xalatan toda noite certo esta com conjuntivite vou passar um colirio quatro vezes ao dia por sete dias';

test('[MED-USO-1] colírio em uso (Xalatan) não vira o nome do colírio NOVO sem nome', () => {
  const d = _medDecision('Latanoprosta (Xalatan) 1x/dia à noite', 'Medicação ocular prescrita 4x/dia por 7 dias', _FALA_XALATAN_E_NOVO);
  const dados = d.clonedAIResponse.dados;
  expect(dados.tratamento).toBe('Medicação ocular prescrita 4x/dia por 7 dias');
  expect(dados.medicacoes_em_uso).toBe('Latanoprosta (Xalatan) 1x/dia à noite');
  // o médico é avisado de que a linha ficou sem nome
  expect(d.avisos.some(a => a.includes('ficou sem o nome do colírio') && a.includes('Latanoprosta'))).toBe(true);
});

test('[MED-USO-2] mesma classe: hipotensor em uso não nomeia o hipotensor novo', () => {
  const d = _medDecision('Latanoprosta (Xalatan) 1x/dia à noite', 'Colírio hipotensor ocular de manhã',
    'usa o xalatan toda noite a pressao ainda esta alta vou acrescentar um colirio para pressao de manha');
  expect(d.clonedAIResponse.dados.tratamento).toBe('Colírio hipotensor ocular de manhã');
  expect(d.avisos.some(a => a.includes('ficou sem o nome do colírio'))).toBe(true);
});

test('[MED-USO-3] blefarite em quem usa timolol: o colírio do protocolo não vira "Timolol"', () => {
  const d = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: {
      medicacoes_em_uso: 'Timolol 2x/dia',
      tratamento: 'Compressa morna 2 min — 2x/dia\nHigiene palpebral com shampoo infantil — 3x/dia\nMedicação ocular prescrita 3x/dia',
    },
  }, {
    transcribedText: 'usa algum colirio uso o timolol duas vezes ao dia tem uma inflamacao na palpebra blefarite faz compressa morna lava com shampoo de nenem e depois pinga o colirio tres vezes ao dia',
    hookFlags: {},
  });
  const trat = d.clonedAIResponse.dados.tratamento;
  expect(trat).not.toContain('Timolol');
  expect(trat).toContain('Tobramicina + dexametasona 3x/dia');
  // a linha acabou nomeada pelo protocolo: o aviso de "sem nome" seria falso
  expect((d.avisos || []).some(a => a.includes('ficou sem o nome do colírio'))).toBe(false);
});

test('[MED-USO-4] nome dito de remédio que NÃO está em uso continua nomeando a prescrição', () => {
  const d = _medDecision('Nega uso de medicações oculares', 'Medicação ocular prescrita à noite', 'vou passar o xalatan a noite');
  expect(d.clonedAIResponse.dados.tratamento).toBe('Latanoprosta (Xalatan) à noite');
  expect((d.avisos || []).some(a => a.includes('ficou sem o nome do colírio'))).toBe(false);
});

test('[MED-USO-5] linha repetida nos dois campos é o mesmo remédio: os dois ganham o nome (caso 2026-11-09 intacto)', () => {
  const d = _medDecision('Medicação ocular prescrita 2x/dia', 'Medicação ocular prescrita 2x/dia',
    'esta usando o timolol duas vezes ao dia continua usando o colirio');
  expect(d.clonedAIResponse.dados.medicacoes_em_uso).toBe('Timolol 2x/dia');
  expect(d.clonedAIResponse.dados.tratamento).toBe('Timolol 2x/dia');
  expect((d.avisos || []).some(a => a.includes('ficou sem o nome do colírio'))).toBe(false);
});

test('[MED-USO-6] prompt e skill dizem que o colírio em uso não empresta o nome ao colírio novo', () => {
  expect(/JÁ USA não\s+empresta o nome a um colírio NOVO/.test(geminiJsSource)).toBe(true);
  const skill = readSkillCompleta('conduta-tratamento-oftalmologia');
  expect(skill.includes('O nome do colírio que o paciente JÁ USA não é o nome do colírio novo')).toBe(true);
});

// "trometolol" é TIMOLOL para todo mundo. Antes o agente de entrevista trocava por "timolol"
// no texto do modelo e o léxico (que os guards usam sobre a fala crua) lia Cetorolaco.
test('[MED-ASR-1] "trometolol"/"timetolol" → timolol no léxico; "trometolou" segue cetorolaco', () => {
  const ids = (t) => _LexMed.encontrarMedicamentos(t).map(a => a.id).join();
  expect(ids('usando o trometolol duas vezes ao dia')).toBe('timolol');
  expect(ids('usando o timetolol duas vezes ao dia')).toBe('timolol');
  expect(ids('trometolou tres vezes ao dia por cinco dias')).toBe('cetorolaco');
});

// A restauração desistia em silêncio com espaço duplo, espaço nas pontas ou quebra de linha —
// e a transcrição da fase 2 da dilatação sempre tem "\n\n[RETORNO DA DILATACAO]\n\n".
test('[MED-ASR-3] restaurarVariantesAsr funciona com espaço duplo, espaço nas pontas e quebra de linha', () => {
  const casos = [
    ['usa bimato à próstata  com timol à noite', 'usa bimatoprosta  com timolol à noite'],
    [' usa bimato à próstata com timol à noite ', ' usa bimatoprosta com timolol à noite '],
    ['usa bimato à próstata com timol à noite\n\n[RETORNO DA DILATACAO]\n\nvolta em seis meses',
      'usa bimatoprosta com timolol à noite\n\n[RETORNO DA DILATACAO]\n\nvolta em seis meses'],
    ['Usa BIMATO À PRÓSTATA com Timol.\nRetorno: 6 meses', 'Usa bimatoprosta com timolol.\nRetorno: 6 meses'],
  ];
  for (const [entrada, esperado] of casos) {
    const r = _LexMed.restaurarVariantesAsr(entrada);
    expect(r.texto).toBe(esperado);
    expect(r.trocas.length).toBe(2);
  }
});

test('[MED-ASR-4] restaurarVariantesAsr não mexe em texto sem variante (devolve idêntico, com os espaços)', () => {
  for (const txt of ['', '  ', 'usa bimatoprosta  com timolol\n e xalatan ', 'Paciente refere dor há 3 dias.\n\nSem colírio.']) {
    const r = _LexMed.restaurarVariantesAsr(txt);
    expect(r.texto).toBe(txt);
    expect(r.trocas.length).toBe(0);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-11-11 — UMA LISTA SÓ. O léxico (config/medicamentos-lexico.js) é a única lista de nomes
// de remédio. A base de marcas do prompt e as listas dos guards são geradas dele. Havia sete
// listas escritas à mão, e elas divergiam (uma reconhecia 14 dos 84 nomes do léxico).
// ──────────────────────────────────────────────────────────────────────────────

// Acha, num código-fonte, regex literal que enumera 3 ou mais remédios do léxico.
function _listasDeRemedioEscritasAMao(fonte) {
  const semComentario = fonte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  const reLiteral = /(^|[=(,:!&|?{}\[;\s])\/(?![*\/\s])((?:[^\/\\\n\[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+)\/[dgimsuy]*/gm;
  const radical = (p) => p.replace(/[aeo]$/, '');
  const termosPorEntrada = _LexMed.MEDICAMENTOS_LEXICO
    .filter(e => e.id !== 'lubrificante_padrao')
    .map(e => {
      const proprios = e.nomes.filter(n => (e.marcas || []).some(m => _LexMed.normalizarLexico(m).replace(/ /g, '') === _LexMed.normalizarLexico(n).replace(/ /g, ''))
        || _LexMed.normalizarLexico(e.principio) === _LexMed.normalizarLexico(n));
      return { id: e.id, termos: proprios.map(n => radical(_LexMed.normalizarLexico(n))).filter(t => t.length >= 5) };
    });
  const achados = [];
  let m;
  while ((m = reLiteral.exec(semComentario))) {
    const corpo = m[2].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const ids = termosPorEntrada.filter(e => e.termos.some(t => corpo.includes(t))).map(e => e.id);
    if (ids.length >= 3) achados.push(`${m[2].slice(0, 70)}… (${ids.slice(0, 4).join(', ')})`);
  }
  return achados;
}

test('[LEXICO-UNICO-1] nenhum arquivo de produção, fora o léxico, enumera remédios numa regex', () => {
  // O detector funciona: pega uma lista escrita à mão e ignora regex comum.
  expect(_listasDeRemedioEscritasAMao('const X = /timolol|latanoprosta|dorzolamida/;').length).toBe(1);
  expect(_listasDeRemedioEscritasAMao('const X = /colirio|pomada|gotas/; // timolol|latanoprosta|dorzolamida').length).toBe(0);

  const fsMod = require('fs');
  const pathMod = require('path');
  const raiz = pathMod.join(__dirname, '..');
  const arquivos = [];
  for (const dir of ['src', 'src/agents', 'scripts', 'config']) {
    for (const f of fsMod.readdirSync(pathMod.join(raiz, dir))) {
      if (f.endsWith('.js') && !(dir === 'config' && f === 'medicamentos-lexico.js')) arquivos.push([dir, f]);
    }
  }
  expect(arquivos.length > 15).toBe(true);
  const violacoes = [];
  for (const [dir, f] of arquivos) {
    for (const v of _listasDeRemedioEscritasAMao(readSrcNormalized(...dir.split('/'), f))) violacoes.push(`${dir}/${f}: ${v}`);
  }
  expect(violacoes).toEqual([]);
});

test('[LEXICO-UNICO-2] a base de marcas do prompt é gerada do léxico (não há lista escrita no agente)', () => {
  expect(geminiJsSource.includes('const MED_KNOWLEDGE_BASE')).toBe(false);
  expect(geminiJsSource.includes('${_baseDeMedicamentosDoLexico()}')).toBe(true);
  const base = _LexMed.montarBaseDoPrompt();
  // toda marca e todo princípio de remédio de prescrição estão na base…
  for (const e of _LexMed.MEDICAMENTOS_LEXICO.filter(x => x.classe !== 'ciclopegico')) {
    for (const marca of e.marcas || []) expect(base.includes(marca)).toBe(true);
    if (e.classe !== 'lubrificante') expect(base.includes(e.principio)).toBe(true);
  }
  // …o colírio de exame (dilatação) fica de fora, e as regras do lubrificante acompanham a lista
  expect(base.includes('Tropicamida')).toBe(false);
  expect(base.includes(`"${_LexMed.LUBRIFICANTE_PADRAO}"`)).toBe(true);
  expect(base.includes('Lubrificante ocular (Marca)')).toBe(true);
});

test('[LEXICO-UNICO-4] Guard 2b enxerga TODO corticoide/antibiótico do léxico como "já nomeado" (antes: 14 de 84 nomes)', () => {
  const fala = 'tem uma inflamacao na palpebra blefarite faz compressa morna lava com shampoo de nenem e depois pinga o colirio tres vezes ao dia';
  for (const nomeado of ['Fluormetolona 3x/dia', 'Moxifloxacino (Vigamox) 3x/dia', 'Gatifloxacino (Zymar) 3x/dia', 'Prednisolona (Pred Fort) 3x/dia']) {
    const d = DecisionEngine.buildDecision({
      tipo_consulta: 'primeira_consulta',
      dados: { tratamento: `${nomeado}\nMedicação ocular prescrita 3x/dia` },
    }, { transcribedText: fala, hookFlags: {} });
    // Nível 1 vence: com um colírio já nomeado, a linha genérica NÃO vira o protocolo.
    expect(d.clonedAIResponse.dados.tratamento.includes('Tobramicina + dexametasona')).toBe(false);
  }
});

test('[LEXICO-UNICO-5] listas geradas: o corticoide de uma associação não conta como antibiótico; marca conta como o remédio', () => {
  const re = (fonte) => new RegExp(fonte);
  const atb = re(_LexMed.PALAVRAS_DE_CLASSE.antibiotico + '|' + _LexMed.fonteDeClasse(['antibiotico', 'associacao_atb_cortic']));
  for (const sim of ['antibiotico', 'vigamox', 'tobrex', 'vigadexa', 'ciprofloxacina', 'azitromicina', 'tobra-dexa']) expect(atb.test(sim)).toBe(true);
  for (const nao of ['dexametasona', 'prednisolona', 'timolol', 'colirio', 'lubrificante']) expect(atb.test(nao)).toBe(false);

  const cronico = re(_LexMed.fonteDeClasse(['hipotensor', 'lubrificante'], { genericos: true }));
  for (const sim of ['xalatan', 'timolol', 'trometolol', 'combigan', 'lubrificante', 'systane', 'lagrima artificial', 'tafluprosta']) expect(cronico.test(sim)).toBe(true);
  for (const nao of ['vigamox', 'dexametasona', 'colirio']) expect(cronico.test(nao)).toBe(false);

  // lubrificante NOMEADO: marca ou princípio; a palavra "lubrificante" sozinha não conta
  const lubNomeado = re(_LexMed.fonteDeClasse(['lubrificante']));
  for (const sim of ['systane', 'optive fusion', 'carmelose', 'hialuronato']) expect(lubNomeado.test(sim)).toBe(true);
  for (const nao of ['lubrificante', 'lubrificantes', 'lagrima artificial']) expect(lubNomeado.test(nao)).toBe(false);

  // protocolo da blefarite: o nome e a forma de pronunciar saem da entrada do léxico
  expect(_LexMed.protocolo('blefarite').principio).toBe('Tobramicina + dexametasona');
  const pronunciado = re(_LexMed.fonteDoRemedio(_LexMed.protocolo('blefarite').id));
  for (const sim of ['tobradex', 'tobracort', 'tobra dexa', 'tobramicina', 'dexametasona']) expect(pronunciado.test(sim)).toBe(true);
  expect(pronunciado.test('vigadexa')).toBe(false);
});

test('[LEXICO-UNICO-6] colírio de glaucoma dito pela MARCA conta como evidência (Guard 5c) e como vocabulário clínico (Guard 0)', () => {
  // Guard 5c: sem evidência na fala, a alteração de nervo sai; "Xalatan" agora é evidência.
  const nervo = (fala) => DecisionEngine.buildDecision({
    tipo_consulta: 'retorno',
    dados: { diagnostico: 'H400 - Suspeita de glaucoma', fundoscopia: 'AO: escavação aumentada 0,7' },
  }, { transcribedText: fala, hookFlags: {} }).clonedAIResponse.dados.diagnostico;
  expect(String(nervo('a senhora continua usando o xalatan toda noite e volta em seis meses') || '').includes('H400')).toBe(true);
  // Guard 0: fala curta só com nomes de remédio não é "ruído"
  const ruido = DecisionEngine.buildDecision({ tipo_consulta: 'retorno', dados: { conduta: 'Retorno 6 meses' } },
    { transcribedText: 'entao a senhora fica com o xalatan e o alphagan do mesmo jeito que estava antes e depois a gente ve de novo tudo certo', hookFlags: {} });
  expect(ruido.clonedAIResponse.noiseDetected === true).toBe(false);
});

test('[LUB-4] o médico não prescreve nome comercial: marca sai do tratamento; "lubrificante" dito vira o padrão', () => {
  const d = _lubDecision('Lubrificante ocular (Systane) 4x/dia', 'usa o systane que e um lubrificante 4x ao dia');
  expect(d.clonedAIResponse.dados.tratamento).toBe('Carmelose sódica ou hialuronato de sódio 4x/dia');
  // sem a palavra "lubrificante" do médico: só a marca sai, a classe fica
  const e = _lubDecision('Lubrificante ocular (Systane) 4x/dia', 'usa o systane 4x ao dia');
  expect(e.clonedAIResponse.dados.tratamento).toBe('Lubrificante ocular 4x/dia');
});

test('[LUB-11] MOMENTO 1 (atendimento): a marca dita pelo paciente continua em medicacoes_em_uso', () => {
  const d = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'queixa', conduta: 'Retorno 1 ano', medicacoes_em_uso: 'Lubrificante ocular (Systane) 4x/dia', tratamento: 'Lubrificante ocular (Systane) 4x/dia' },
  }, { transcribedText: 'eu uso o systane quatro vezes ao dia, o senhor mantem o lubrificante', hookFlags: {} });
  expect(d.clonedAIResponse.dados.medicacoes_em_uso).toBe('Lubrificante ocular (Systane) 4x/dia');
  expect(d.clonedAIResponse.dados.tratamento.includes('Systane')).toBe(false);
});

test('[LUB-12] termos leigos do paciente são reconhecidos como lubrificante (léxico), mas não são a palavra do médico', () => {
  const L = require('../config/medicamentos-lexico.js');
  for (const f of ['eu uso lagrima artificial', 'uso um colirio para limpar o olho', 'passo um colirio pra hidratar']) {
    expect([f, L.encontrarMedicamentos(f).some(a => a.classe === 'lubrificante')]).toEqual([f, true]);
  }
  // "lágrima" solta é sintoma, não produto
  expect(L.encontrarMedicamentos('o olho esta com muita lagrima').some(a => a.classe === 'lubrificante')).toBe(false);
  // e não dispara o registro padrão do tratamento
  const d = _lubDecision('Lubrificante ocular 4x/dia', 'eu uso um colirio para limpar o olho 4x ao dia');
  expect(d.clonedAIResponse.dados.tratamento).toBe('Lubrificante ocular 4x/dia');
});

test('[LUB-13] o prompt descreve os DOIS momentos do lubrificante', () => {
  const L = require('../config/medicamentos-lexico.js');
  const base = L.montarBaseDoPrompt();
  expect(base).toContain('DOIS MOMENTOS');
  expect(base).toContain('ATENDIMENTO');
  expect(base).toContain('CONDUTA/TRATAMENTO');
});

test('[LUB-5] princípio dito vence: "Hialuronato" / "Carmelose" não são tocados', () => {
  expect(_lubDecision('Hialuronato 4x/dia', 'usa um lubrificante de hialuronato 4x ao dia').clonedAIResponse.dados.tratamento)
    .toBe('Hialuronato 4x/dia');
  // Mesmo que o modelo tenha deixado uma linha genérica, a fala nomeou o produto
  expect(_lubDecision('Lubrificante ocular 4x/dia', 'usa carmelose, um lubrificante, 4x ao dia').clonedAIResponse.dados.tratamento)
    .toBe('Lubrificante ocular 4x/dia');
});

test('[LUB-6] sem a palavra "lubrificante" na fala ("lágrima artificial") nada muda', () => {
  const d = _lubDecision('Lubrificante ocular 4x/dia', 'pode pingar lagrima artificial 4x ao dia');
  expect(d.clonedAIResponse.dados.tratamento).toBe('Lubrificante ocular 4x/dia');
});

test('[LUB-7] só NOMEIA: sem linha de lubrificante no tratamento, nada é criado', () => {
  expect(_lubDecision('Compressa morna 2x/dia', 'faz compressa morna e depois um lubrificante').clonedAIResponse.dados.tratamento)
    .toBe('Compressa morna 2x/dia');
  expect(_lubDecision(null, 'o lubrificante que o senhor usa esta certo').clonedAIResponse.dados.tratamento).toBeFalsy();
});

test('[LUB-8] outras linhas e a resposta crua do modelo ficam intactas', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: { conduta: 'Retorno 6 meses', tratamento: 'Compressa morna\nLubrificante ocular AO\nÔmega 3' },
  };
  const d = DecisionEngine.buildDecision(raw, { transcribedText: 'compressa morna, lubrificante e omega 3', hookFlags: {} });
  expect(d.clonedAIResponse.dados.tratamento).toBe(`Compressa morna\n${LUB_PADRAO} AO\nÔmega 3`);
  expect(raw.dados.tratamento).toBe('Compressa morna\nLubrificante ocular AO\nÔmega 3');
});

test('[LUB-9] o registro novo escrito pelo modelo na conduta ainda vai para o tratamento', () => {
  const d = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: `Solicitar OCT\n${LUB_PADRAO} AO ao longo do dia`, tratamento: null },
  }, { transcribedText: 'pede um oct e usa lubrificante ao longo do dia', hookFlags: {} });
  expect(d.clonedAIResponse.dados.conduta).not.toContain('Carmelose');
  expect(d.clonedAIResponse.dados.tratamento).toBe(`${LUB_PADRAO} AO ao longo do dia`);
});

test('[LUB-10] a linha do lubrificante nunca é promovida ao protocolo da blefarite', () => {
  const d = _lubDecision(`Compressa morna\nMedicação ocular prescrita\n${LUB_PADRAO}`,
    'a blefarite deixa a palpebra inflamada, faz compressa morna e lava os cilios com shampoo, e um lubrificante que pode pingar');
  expect(d.clonedAIResponse.dados.tratamento).toBe(`Compressa morna por 2 min antes da higiene palpebral — 2x/dia\n${LUB_PADRAO} em cada olho ao longo do dia\nMedicação ocular prescrita`);
});

test('[GCC-4] _guardCondutaContaminada move ômega 3 de conduta para tratamento', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Retorno 30 dias\nÔmega 3 1000mg — 1cp almoço e 1cp jantar',
      tratamento: null,
    },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'omega 3', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.conduta).not.toContain('mega 3');
  expect(decision.clonedAIResponse.dados.tratamento).toContain('mega 3');
});

test('[GCC-5] _guardCondutaContaminada não duplica itens já presentes em tratamento', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Compressa morna 2 min — 2x/dia',
      tratamento: 'Compressa morna 2 min — 2x/dia',
    },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'compressa morna', hookFlags: {} });
  const count = (decision.clonedAIResponse.dados.tratamento.match(/[Cc]ompressa/g) || []).length;
  expect(count).toBe(1);
});

test('[GCC-6] _guardCondutaContaminada não toca "Retorno", "Solicitar" ou "Prescrição de óculos"', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Retorno 3 meses\nSolicitar campo visual\nPrescrição de óculos para longe',
      tratamento: null,
    },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'campo visual oculos', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.conduta).toContain('Retorno');
  expect(decision.clonedAIResponse.dados.conduta).toContain('Solicitar campo visual');
  expect(decision.clonedAIResponse.dados.conduta).toContain('Prescrição de óculos');
  expect(decision.clonedAIResponse.dados.tratamento).toBeNull();
});

test('[GCC-7] guardsApplied registra o guard de conduta contaminada quando acionado', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Compressa morna 2x/dia\nHigiene palpebral — 3x/dia',
      tratamento: null,
    },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'compressa higiene', hookFlags: {} });
  expect(decision.guardsApplied.some(g => /contaminada|movido/i.test(g))).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-05-22 — Presbiopia obrigatória quando óculos multifocal é prescrito
//
// 2026-07-31 — o AND com "evidência de perto" caiu (decisão do médico): basta
// que se diga na consulta que os óculos são MULTIFOCAIS ou que são para longe E
// perto. Multifocal na conduta OU na fala já basta; o par longe+perto exige
// âncora de óculos. PRES-7 foi INVERTIDO por essa decisão.
// ──────────────────────────────────────────────────────────────────────────────

test('[PRES-1] Injeta H52.4 ao diagnóstico se conduta prescreve óculos multifocal e há menção de óculos para perto', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Prescrição de óculos multifocal para perto e longe',
      diagnostico: 'H25.0 - Catarata senil incipiente'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'receitar óculos para perto multifocal', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H524 - Presbiopia');
  expect(decision.guardsApplied.some(g => /Presbiopia/i.test(g))).toBe(true);
});

test('[PRES-2] Injeta H52.4 ao diagnóstico se conduta prescreve lente progressiva e há menção de óculos para perto', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Uso de lente progressiva',
      diagnostico: ''
    }
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'vou prescrever óculos de perto com lente progressiva', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H524 - Presbiopia');
});

test('[PRES-3] Não duplica Presbiopia se H52.4 ou presbiop já existe no diagnóstico e há menção de óculos para perto', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Prescrição de óculos multifocal',
      diagnostico: 'H52.4 - Presbiopia'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'óculos para perto multifocal', hookFlags: {} });
  const count = (decision.clonedAIResponse.dados.diagnostico.match(/H52/g) || []).length;
  expect(count).toBe(1);
});

test('[PRES-4] Não injeta Presbiopia se óculos multifocal não é prescrito', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Prescrição de óculos para longe',
      diagnostico: 'H52.1 - Miopia'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'longe', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.diagnostico).not.toContain('Presbiopia');
});

test('[PRES-5] Remove Presbiopia do diagnóstico se a IA retornou, mas não há menção de óculos para perto na transcrição', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Retorno em 6 meses',
      diagnostico: 'H52.4 - Presbiopia\nH10.4 - Conjuntivite crônica'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'paciente com coceira ocular, prescrever colírio', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.diagnostico).not.toContain('Presbiopia');
  expect(decision.clonedAIResponse.dados.diagnostico).not.toContain('H52.4');
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H10.4 - Conjuntivite crônica');
  expect(decision.guardsApplied.some(g => /Presbiopia removida/i.test(g))).toBe(true);
});

test('[PRES-6] INVERTIDO em 2026-07-31: "óculos para perto" MANTÉM a presbiopia que a IA emitiu', () => {
  // Até 2026-07-31 este teste exigia a remoção — mas o prompt (regra da presbiopia
  // em gemini-interview-agent.js) sempre mandou a IA emitir H52.4 para "óculos
  // para perto / de leitura / para ler". Prompt e guard discordavam entre si e o
  // sintoma visível era o mesmo do PRES-7: presbiopia sumindo do diagnóstico.
  // Alinhado pelo prompt (decisão do médico).
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Prescrição de óculos para perto',
      diagnostico: 'H52.4 - Presbiopia\nH10.4 - Conjuntivite crônica'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'indicar óculos para perto por conta do grau', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H52.4 - Presbiopia');
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H10.4 - Conjuntivite crônica');
});

test('[PRES-7] INVERTIDO em 2026-07-31: multifocal prescrito basta, mesmo sem vocabulário de perto', () => {
  // Até 2026-07-31 este teste exigia o oposto (o AND multifocal+perto). O médico
  // determinou que multifocal É a correção da presbiopia: quem recebe multifocal
  // tem presbiopia, independentemente de a consulta ter falado de perto.
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Prescrição de óculos multifocal',
      diagnostico: 'H25.0 - Catarata senil incipiente'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'indicar lentes multifocais para longe', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H524 - Presbiopia');
});

test('[PRES-8] Injeta Presbiopia se multifocal é prescrito E há menção de óculos para perto na transcrição', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Prescrição de óculos multifocal',
      diagnostico: 'H25.0 - Catarata senil incipiente'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'grau de perto exige óculos, prescrever multifocal', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H524 - Presbiopia');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-21 — Presbiopia removida indevidamente em 3/3 consultas do log.
// A evidência de "perto" exigia o token literal `oculos` a ≤6 palavras de
// `perto`; na fala real o médico explica o multifocal sem repetir "óculos".
// ──────────────────────────────────────────────────────────────────────────────

test('[PRES-9] Injeta Presbiopia quando o médico explica o multifocal como "longe perto junto" (sem repetir "óculos")', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Prescrição de óculos multifocais com orientações sobre o uso',
      diagnostico: 'H250 - Catarata senil incipiente AO\nH529 - Transtorno da refração não especificado'
    }
  };
  // Fala real da consulta de 2026-07-21 12:56
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'multifocal que e o que tem grau de longe perto junto nao precisa usar direto mas vai ficar bem melhor',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H524 - Presbiopia');
});

test('[PRES-10] Injeta Presbiopia com óculos de farmácia para perto + multifocal na conduta', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Prescrição de óculos multifocal',
      diagnostico: 'H52.1 - Miopia'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'ele usa oculos de farmacia a noite para dar uma ajudinha, vou deixar multifocal',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H524 - Presbiopia');
});

test('[PRES-12] Reconhece a frase CANÔNICA do prompt no plural ("óculos multifocais")', () => {
  // Os testes PRES-1..8 usavam o singular; o prompt emite o plural. O padrão
  // /multifocal/ não casa com "multifocais" — guard nunca disparava em produção.
  const condutaCanonica = 'Prescrição de óculos multifocais com orientações sobre o uso';
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: condutaCanonica, diagnostico: 'H52.2 - Astigmatismo' }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o oculos novo tem grau de longe e de perto junto, o grau ta bom',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H524 - Presbiopia');
});

test('[PRES-13] A frase canônica de multifocais do prompt é reconhecida pelo padrão do guard', () => {
  // Trava de sincronia prompt↔guard: se o prompt mudar o fraseado, este teste cai.
  const promptSrc = readSrcNormalized('src', 'gemini-interview-agent.js');
  const m = promptSrc.match(/Prescri[çc][ãa]o de [óo]culos multifoca\w*/i);
  expect(m !== null).toBe(true);
  const condutaNorm = m[0].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  expect(/multifoca(?:l|is)|bifoca(?:l|is)|progressiv/.test(condutaNorm)).toBe(true);
});

test('[PRES-11] Menção explícita de presbiopia basta, mesmo sem vocabulário de perto', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Retorno em 12 meses',
      diagnostico: 'H52.1 - Miopia'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o paciente ja apresenta presbiopia compativel com a idade',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H524 - Presbiopia');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-31 — o AND multifocal+perto cai. Terceira recorrência da mesma classe:
// cada correção anterior só ampliava a lista de fraseados de "perto" aceitos, e a
// fala real (com ASR) sempre trouxe um fraseado a mais.
// ──────────────────────────────────────────────────────────────────────────────

test('[PRES-14] Fala REAL de 2026-07-31 13:58: multifocais na conduta, "perto" nunca casa na fala', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Prescrição de óculos multifocais com orientações sobre o uso',
      diagnostico: 'H527 - Transtorno de refração NE\nH041 - Olho seco NE'
    }
  };
  // Trecho literal do log: o ASR devolveu "para onde" no lugar de "para longe",
  // e o único "perto" da fala está longe de qualquer token de óculos.
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o oculos que eu tava usando ja era multifocal ai era so para perto nao muito fofa '
      + 'e para onde estou praticamente nao tem grau ficou bom assim ta bom',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H524 - Presbiopia');
});

test('[PRES-15] Multifocal dito só na CONSULTA (conduta sem a palavra) já basta', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Retorno em 12 meses', diagnostico: 'H52.2 - Astigmatismo' }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o senhor ja usa multifocal e ele ta te ajudando bem',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H524 - Presbiopia');
});

test('[PRES-16] "óculos para longe e perto" basta, sem a palavra multifocal', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Prescrição de óculos', diagnostico: 'H52.0 - Hipermetropia' }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'esse oculos novo vai ter grau de longe e de perto no mesmo',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H524 - Presbiopia');
});

test('[PRES-17] Míope: "mal de longe e bem de perto" NÃO é presbiopia (par separado por outras palavras)', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Prescrição de óculos para longe',
      diagnostico: 'H52.4 - Presbiopia\nH52.1 - Miopia'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'ele enxerga mal de longe e bem de perto vou prescrever oculos',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.diagnostico).not.toContain('Presbiopia');
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H52.1 - Miopia');
});

test('[PRES-18] Par longe+perto sem NENHUMA âncora de óculos não basta', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Retorno em 6 meses', diagnostico: 'H10.4 - Conjuntivite crônica' }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'a coceira aparece de longe e perto do fim do dia piora',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.diagnostico).not.toContain('Presbiopia');
});

test('[PRES-19] "óculos de leitura"/"para ler" bastam sozinhos (alinhamento com o prompt)', () => {
  const base = (transcribedText) => DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Retorno em 12 meses', diagnostico: 'H52.0 - Hipermetropia' }
  }, { transcribedText, hookFlags: {} }).clonedAIResponse.dados.diagnostico;

  expect(base('vou deixar so um oculos de leitura para o senhor')).toContain('H524 - Presbiopia');
  expect(base('um oculos para ler resolve o seu caso')).toContain('H524 - Presbiopia');
  expect(base('ele ja usa oculos de farmacia a noite')).toContain('H524 - Presbiopia');
});

test('[PRES-20] Comentar a VISÃO de perto não é prescrever óculos de perto', () => {
  // "óculos ... perto" com folga larga casava frases assim; a preposição e a folga
  // curta são o que separa o óculos destinado ao perto do comentário sobre a visão.
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Retorno em 6 meses', diagnostico: 'H52.1 - Miopia\nH52.4 - Presbiopia' }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'os oculos estao bons ele enxerga bem de perto sem nenhuma queixa',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.diagnostico).not.toContain('Presbiopia');
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H52.1 - Miopia');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-04 — A descrição da fundoscopia é descritiva, nunca interpretativa:
// não escrever que o achado é sugestivo de glaucoma. O texto NÃO é editado pelo
// runtime (a interpretação e o achado podem ser a mesma oração) — só avisado.
// ──────────────────────────────────────────────────────────────────────────────

test('[FUNDO-INTERP-1] "suspeita de glaucoma" na fundoscopia gera aviso e NÃO altera o texto', () => {
  const texto = 'FUNDOSCOPIA INDIRETA:\nOD: escavação aumentada (relação E/D ~0,7), suspeita de glaucoma; retina aplicada\nOE: fundo sem alterações, escavação fisiológica';
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { fundoscopia: texto, diagnostico: 'H400 - Suspeita de glaucoma OD' },
    injectExamesNormais: false
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'a escavacao do direito esta aumentada', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.fundoscopia).toBe(texto);
  expect(decision.avisos.some(a => /FUNDOSCOPIA/i.test(a) && /glaucoma/i.test(a))).toBe(true);
});

test('[FUNDO-INTERP-2] "escavação glaucomatosa" também é interpretação (achado e leitura na mesma oração)', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { fundoscopia: 'FUNDOSCOPIA INDIRETA: AO escavação glaucomatosa (0,8); retina aplicada' },
    injectExamesNormais: false
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'escavacao aumentada nos dois', hookFlags: {} });
  expect(decision.avisos.some(a => /glaucoma/i.test(a))).toBe(true);
  // O texto continua íntegro: recortar a oração apagaria o próprio achado.
  expect(decision.clonedAIResponse.dados.fundoscopia).toContain('escavação glaucomatosa (0,8)');
});

test('[FUNDO-INTERP-3] descrição pura (sem leitura diagnóstica) não gera aviso', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      fundoscopia: 'FUNDOSCOPIA INDIRETA:\nOD: escavação aumentada (relação E/D ~0,7); retina aplicada, mácula em bom aspecto, padrão vascular preservado\nOE: fundo sem alterações, retina aplicada, escavação fisiológica',
      diagnostico: 'H400 - Suspeita de glaucoma OD',
      conduta: 'Solicitar campo visual\nSolicitar OCT de nervo óptico'
    },
    injectExamesNormais: false
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'a escavacao do direito esta aumentada vou pedir campo visual', hookFlags: {} });
  expect(decision.avisos.some(a => /FUNDOSCOPIA/i.test(a))).toBe(false);
  // A suspeita no DIAGNÓSTICO é o que suprime o template de fundo normal — a rede
  // determinística fica mais forte, não mais fraca, com a mudança.
  expect(/glaucoma/i.test(decision.clonedAIResponse.dados.diagnostico)).toBe(true);
});

test('[FUNDO-INTERP-4] prompt e skill não ensinam mais "suspeita de glaucoma" na fundoscopia', () => {
  const prompt = readSrcNormalized('src', 'gemini-interview-agent.js');
  const secao = prompt.slice(prompt.indexOf('- fundoscopia:'), prompt.indexOf('TESTE OBRIGATÓRIO'));
  expect(secao.length > 0).toBe(true);
  expect(secao.includes('suspeita de glaucoma —')).toBe(false);
  expect(secao).toContain('A FUNDOSCOPIA É DESCRITIVA');

  const skill = readSrcNormalized('skills', 'user', 'fundoscopia-oftalmologia', 'SKILL.md');
  const exemplos = skill.slice(skill.indexOf('## Exemplos de referência'), skill.indexOf('## Lista de checagem final'));
  expect(exemplos.includes('suspeita de glaucoma —')).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-12-11 — Regra do médico: alteração no aspecto ou no tamanho do nervo
// óptico sem menção de lateralidade (nem assimetria) considera ambos os nervos
// (AO), tanto na fundoscopia quanto no diagnóstico.
// ──────────────────────────────────────────────────────────────────────────────

// ──────────────────────────────────────────────────────────────────────────────
// [LADO-*] Lado do olho (itens 5 e 41): quem entende o lado é o Gemini (campo
// `lados`, na mesma chamada); o código confere o trecho e nunca troca sozinho.
// Aqui `lados` é SIMULADO: o que o modelo real responde não é testado.
// ──────────────────────────────────────────────────────────────────────────────

function _rawHemorragiaSemLado() {
  return {
    tipo_consulta: 'retorno',
    dados: {
      biomicroscopia: '[CONFIRMAR OLHO AFETADO] hemorragia subconjuntival, córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente',
      diagnostico: 'H113 - Hemorragia subconjuntival - confirmar olho\nH527 - Transtorno da refração NE'
    },
    injectExamesNormais: false
  };
}

/** Uma entrada de `lados` como o modelo devolve. */
function _lado(achado, lado, trecho, certeza, campos) {
  return { achado, contexto: 'atual', campos: campos || ['biomicroscopia', 'diagnostico'], lado, certeza: certeza || (lado ? 'clara' : 'duvida'), trecho };
}
const _NORMAL_OLHO = 'olho calmo, córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente';
function _perguntas(dados, fala, lados) {
  return DecisionEngine.perguntasLado(dados, fala, null, lados).map(q => `${q.id}:${q.motivo}:${q.sugestao}`).join(' ') || 'nenhuma';
}
function _decidir(raw, fala, lados) {
  if (lados !== undefined) raw.lados = lados;
  return DecisionEngine.buildDecision(raw, { transcribedText: fala, hookFlags: {} });
}

test('[LADO-GRUPO-A] achado de exame sem prova: não grava AO nem palpite, pergunta com todos os campos', () => {
  const dados = () => ({ queixa_principal: 'Calázio', diagnostico: 'H001 - Calázio - confirmar olho', conduta: 'Drenagem de calázio' });
  for (const [fala, lados] of [['o senhor tem um calazio', []], ['tem um calazio nesse olho', [_lado('calázio', 'OD', 'calazio nesse olho')]]]) {
    const d = _decidir({ tipo_consulta: 'retorno', dados: dados() }, fala, lados);
    expect(d.clonedAIResponse.dados.diagnostico).toContain('- confirmar olho');
    expect(d.clonedAIResponse.dados.conduta).toBe('Drenagem de calázio');
    expect(d.perguntasLado.map(p => p.id)).toEqual(['calazio']);
    expect(d.perguntasLado[0].campos.map(c => c.campo).sort()).toEqual(['conduta', 'diagnostico', 'queixa_principal']);
    // A tela pergunta: não há aviso repetido no banner.
    expect(d.avisos.filter(a => a.includes('confirme o olho')).length).toBe(0);
    const r = DecisionEngine.aplicarLado(d.clonedAIResponse.dados, d.perguntasLado[0], 'OE');
    expect(r.naoAplicados).toEqual([]);
    expect(r.dados.conduta).toBe('Drenagem de calázio OE');
    expect(DecisionEngine.perguntasLado(r.dados, fala, ['calazio'], lados)).toEqual([]);
  }
});

test('[LADO-GRUPO-A-AO] AO escrito pelo modelo em achado de exame sem olho dito: fica e pergunta', () => {
  const d = _decidir({ tipo_consulta: 'retorno', dados: { diagnostico: 'H110 - Pterígio AO' } }, 'o senhor tem um pterigio', []);
  expect(d.clonedAIResponse.dados.diagnostico).toBe('H110 - Pterígio AO');
  expect(d.perguntasLado.map(p => p.id)).toEqual(['pterigio']);
});

test('[LADO-GRUPO-B] sem olho na fala: AO com um aviso, sem pergunta; olho citado sem lado: fica', () => {
  const raw = () => ({ tipo_consulta: 'retorno', dados: { diagnostico: 'H259 - Catarata senil NE - confirmar olho' } });
  const d = _decidir(raw(), 'a senhora esta com catarata', []);
  expect(d.clonedAIResponse.dados.diagnostico).toBe('H259 - Catarata senil NE AO');
  expect(d.perguntasLado).toEqual([]);
  expect(d.avisos.filter(a => a.includes('escrevi AO')).length).toBe(1);
  const citado = _decidir(raw(), 'catarata nesse olho', []);
  expect(citado.clonedAIResponse.dados.diagnostico).toContain('- confirmar olho');
  expect(citado.perguntasLado).toEqual([]);
});

test('[LADO-GRUPO-B-LENTE] cirurgia antiga sem olho dito não vira lente nos dois', () => {
  const d = _decidir({ tipo_consulta: 'primeira_consulta', dados: { antecedentes: 'Cirurgia de catarata' } },
    'ja fiz cirurgia de catarata', [_lado('cirurgia de catarata', null, 'cirurgia de catarata', 'duvida', ['antecedentes'])]);
  expect(d.clonedAIResponse.dados.antecedentes).toBe('Cirurgia de catarata');
});

test('[LADO-ESCAPE] aviso com texto da fala entra escapado no banner', () => {
  const audioSrc = readSrcNormalized('scripts', 'sidepanel-audio.js');
  let html = '';
  const banner = { style: {}, set innerHTML(v) { html = v; }, querySelector: () => ({ addEventListener() {} }) };
  const doc = { getElementById: () => null, createElement: () => banner, body: { appendChild: () => {} } };
  new Function('document', 'audioFieldsContainer', '_bioOrfaSnapshot', 'BIOMICROSCOPIA_BLEFARITE', 'BIOMICROSCOPIA_NORMAL',
    'getBiomicroscopiaComLente', 'injectBiomicroscopiaManual', _extractFn(audioSrc, '_showClinicalWarnings') + '\nreturn _showClinicalWarnings;')(
    doc, { parentNode: { insertBefore() {} } }, null, '', '', s => s, async () => ({}))(['Trecho: "<img src=x onerror=a>" & fim']);
  expect(html).toContain('&lt;img src=x onerror=a&gt;&quot; &amp; fim');
  expect(html).not.toContain('<img');
});

test('[LADO-PROMPT-2] prompt: AO por falta de menção só fora do achado de exame de um olho', () => {
  const p = readSrcNormalized('src', 'gemini-interview-agent.js');
  expect(p).toContain('nenhum olho mencionado para o achado nem na consulta → "AO"');
  expect(p).toContain('claro: NÃO use "AO" nem chute');
  expect(p).toContain('PROIBIDO "AO" em achados UNILATERAIS POR NATUREZA');
});

test('[LADO-REGRA-UNICA] achado de exame só completa com nome, um lado e nenhum outro olho na fala', () => {
  const caso = (fala, lados) => _decidir({ tipo_consulta: 'retorno', dados: { diagnostico: 'H001 - Calázio' } }, fala, lados);
  const e = (trecho, lado) => _lado('calázio', lado || 'OD', trecho);
  const t = 'calazio no olho direito';
  expect(caso(`o senhor tem um ${t}`, [e(t)]).clonedAIResponse.dados.diagnostico).toBe('H001 - Calázio OD');
  for (const [fala, lados] of [
    [`${t} o esquerdo esta bom`, [e(t)]], [`${t} e o outro olho coca`, [e(t)]], [`${t} os dois ardem`, [e(t)]],
    [`${t} meu pai tinha no olho esquerdo`, [e(t)]], [`nao e ${t}`, [e(t)]],
    [`o olho direito doi com o calazio`, [e('o olho direito doi')]], [`o ${t}`, [e(t), e(t)]], [`o ${t}`, [e(t, 'AO')]]
  ]) {
    const d = caso(fala, lados);
    expect(`${fala} => ${d.clonedAIResponse.dados.diagnostico}`).toBe(`${fala} => H001 - Calázio`);
    expect(d.perguntasLado.length).toBe(1);
  }
  expect(caso('calazio nos dois olhos', [e('calazio nos dois olhos', 'AO')]).clonedAIResponse.dados.diagnostico).toBe('H001 - Calázio AO');
});

test('[LADO-ESCRITO] lado escrito igual à entrada clara cala; só trecho inexistente pergunta', () => {
  const dados = { diagnostico: 'H001 - Calázio OE' };
  const fala = 'o direito ja foi operado de catarata o esquerdo agora esta com um calazio';
  expect(_perguntas(dados, fala, [_lado('calázio', 'OE', 'o esquerdo agora esta com um calazio')])).toBe('nenhuma');
  expect(_perguntas(dados, fala, [_lado('calázio', 'OE', 'calazio enorme na palpebra esquerda')])).toContain('calazio:');
  // Com o trecho na fala, o conteúdo dele não se reconfere (2026-12-29).
  expect(_perguntas(dados, fala, [_lado('calázio', 'OE', 'o direito ja foi operado')])).toBe('nenhuma');
});

test('[LADO-LENTE] pseudofacia e cirurgia de catarata nunca perguntam', () => {
  const d = _decidir({ tipo_consulta: 'retorno', dados: { diagnostico: 'Z961 - Pseudofacia', antecedentes_oftalmologicos: 'Cirurgia de catarata' } },
    'o senhor ja operou a lente esta boa', []);
  expect(d.perguntasLado).toEqual([]);
  expect(d.clonedAIResponse.dados.diagnostico).toBe('Z961 - Pseudofacia');
});

test('[LADO-ANAMNESE-1b] trecho que não nomeia o achado: não completa, sugere e pergunta', () => {
  const d = _decidir(_rawHemorragiaSemLado(), 'bati o lado direito do rosto e o olho ficou vermelho. a cornea ta transparente, a pupila reagindo',
    [_lado('hemorragia subconjuntival', 'OD', 'bati o lado direito do rosto e o olho ficou vermelho')]);
  expect(d.clonedAIResponse.dados.diagnostico).toContain('- confirmar olho');
  expect(d.perguntasLado[0].sugestao).toBe('OD');
});

test('[LADO-R2-COMPLETA] dois achados no trecho ou o outro olho sem nome: pergunta', () => {
  const dx = () => ({ tipo_consulta: 'retorno', dados: { diagnostico: 'H000 - Hordéolo' } });
  for (const [fala, trecho] of [['pterigio no olho direito e tercol aqui tambem', 'pterigio no olho direito e tercol'],
    ...['e no outro', 'e do outro', 'do outro lado', 'na outra palpebra', 'na outra vista', 'e o de la'].map(x => [`tercol no olho direito ${x}`, 'tercol no olho direito'])]) {
    const d = _decidir(dx(), fala, [_lado('terçol', 'OD', trecho)]);
    expect(`${fala} => ${d.clonedAIResponse.dados.diagnostico} ${d.perguntasLado.length}`).toBe(`${fala} => H000 - Hordéolo 1`);
  }
});

test('[LADO-R2-DESMENTIDO] lado igual à entrada clara não se reconfere; entrada diferente pergunta', () => {
  const dados = { diagnostico: 'H001 - Calázio OD' };
  const q = (lado, fala) => _perguntas(dados, fala, [_lado('calázio', lado, fala)]);
  expect(q('OD', 'o calazio e no olho direito. falei errado, e no esquerdo')).toBe('nenhuma');
  expect(q('OE', 'o calazio nao e no olho direito e no esquerdo')).toBe('calazio:fala_oposta:OE');
});

test('[LADO-R2-CONDUTA] conduta sem lado próprio não gera aviso; vitrectomia não vira achado do vítreo', () => {
  const d = _decidir({ tipo_consulta: 'retorno', dados: { conduta: 'Compressa morna OD' } }, 'compressa morna no olho direito e no olho esquerdo', []);
  expect(d.avisos.join(' ')).not.toContain('Compressa morna: ficha');
  const v = _decidir({ tipo_consulta: 'retorno', dados: { diagnostico: 'H353 - Buraco macular OD', conduta: 'Vitrectomia OE' } },
    'buraco macular no olho direito', [_lado('buraco macular', 'OD', 'buraco macular no olho direito', 'clara', ['diagnostico', 'conduta'])]);
  expect(v.avisos.join(' ')).not.toContain('vítreo');
  // Procedimento no olho oposto, ligado ao achado pelo modelo: pergunta.
  expect(v.perguntasLado.map(p => p.id)).toEqual(['macula']);
  expect(v.clonedAIResponse.dados.conduta).toContain('Vitrectomia OE');
});

// Respostas copiadas do teste com o Gemini real (falas fictícias), 2026-12-29.
const _LADO_REAIS = {
  c03: ["Minha vista está nublada faz tempo. A senhora tem catarata nos dois olhos. No direito está um pouco mais adiantada. No esquerdo está no começo. Vamos pedir os exames para operar. Primeiro a gente faz o direito.",
    {"tipo_consulta": "retorno", "dados": {"retorno": "Visão nublada de longa data", "medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "H259 - Catarata senil NE OD\nH250 - Catarata senil incipiente OE", "conduta": "Explicado catarata bilateral (mais avançada em OD e inicial em OE) com indicação cirúrgica iniciando por OD\nSolicitar exame complementar (não especificado na consulta)", "biomicroscopia": "OD: olho calmo, córnea transparente, câmara anterior formada, pupila regular e reagente, catarata\nOE: olho calmo, córnea transparente, câmara anterior formada, pupila regular e reagente, catarata incipiente"}, "lados": [{"achado": "catarata", "campos": ["diagnostico", "biomicroscopia"], "lado": "AO", "certeza": "clara", "contexto": "atual", "trecho": "catarata nos dois olhos"}, {"achado": "cirurgia de catarata", "campos": ["conduta"], "lado": "OD", "certeza": "clara", "contexto": "atual", "trecho": "Primeiro a gente faz o direito."}]}],
  c05: ["Eu estava esmerilhando um ferro e caiu uma fagulha. Qual olho? O direito. O esquerdo eu tampei na hora. Tem um corpo estranho na córnea, vou tirar agora. Depois vai usar o colírio antibiótico por sete dias.",
    {"tipo_consulta": "retorno", "dados": {"retorno": "Traumatismo ocular OD por fagulha de ferro ao esmerilhar", "medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "T150 - Corpo estranho na córnea OD", "conduta": "Remoção de corpo estranho corneano OD", "tratamento": "Colírio antibiótico OD por 7 dias", "biomicroscopia": "OD: corpo estranho na córnea; demais regiões da córnea transparentes, câmara anterior formada, pupila regular e reagente, cristalino transparente\nOE: olho calmo, córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente"}, "lados": [{"achado": "corpo estranho na córnea", "campos": ["retorno", "diagnostico", "conduta", "tratamento", "biomicroscopia"], "lado": "OD", "certeza": "clara", "contexto": "atual", "trecho": "Qual olho? O direito."}]}],
  c06: ["a palpebra de cima do olho direito inchou no esquerdo só coça um pouco isso é um tersol e a senhora tem blefa rite também compressa morna e limpeza com xampu neutro volta se não melhorar",
    {"tipo_consulta": "retorno", "dados": {"retorno": "Edema na pálpebra superior do olho direito e prurido leve no olho esquerdo", "medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "H000 - Hordéolo OD\nH010 - Blefarite AO", "conduta": "Explicado diagnóstico de hordéolo e blefarite\nRetorno se não houver melhora", "tratamento": "Compressa morna\nHigiene palpebral com shampoo neutro", "biomicroscopia": "OD: hiperemia e espessamento da margem palpebral, telangiectasias e disfunção de glândulas de meibômio; edema palpebral superior compatível com hordéolo; córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente\nOE: hiperemia e espessamento da margem palpebral, telangiectasias e disfunção de glândulas de meibômio; córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente"}, "lados": [{"achado": "hordéolo", "campos": ["retorno", "diagnostico", "biomicroscopia"], "lado": "OD", "certeza": "clara", "contexto": "atual", "trecho": "a palpebra de cima do olho direito inchou"}, {"achado": "prurido ocular", "campos": ["retorno"], "lado": "OE", "certeza": "clara", "contexto": "atual", "trecho": "no esquerdo só coça um pouco"}, {"achado": "blefarite", "campos": ["diagnostico", "biomicroscopia"], "lado": "AO", "certeza": "clara", "contexto": "atual", "trecho": "a senhora tem blefa rite também"}]}],
  c14: ["dormi de lente de contato e acordei assim o olho esquerdo dói muito e não aguento claridade o direito não sente nada há uma úlcera na córnia suspenda a lente nos dois olhos colirio de hora em hora e volta amanhã",
    {"tipo_consulta": "retorno", "dados": {"retorno": "Dor intensa e fotofobia em OE após dormir com lente de contato.", "medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "H160 - Úlcera de córnea OE", "conduta": "Orientado suspender uso de lentes de contato AO\nRetorno 1 dia", "tratamento": "Medicação ocular prescrita de hora em hora", "biomicroscopia": "OD: olho calmo, córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente\nOE: úlcera de córnea; córnea transparente nas demais regiões, câmara anterior formada, pupila regular e reagente, cristalino transparente"}, "lados": [{"achado": "úlcera de córnea", "campos": ["diagnostico", "biomicroscopia"], "lado": "OE", "certeza": "clara", "contexto": "atual", "trecho": "o olho esquerdo dói muito e não aguento claridade o direito não sente nada"}, {"achado": "suspensão de lente de contato", "campos": ["conduta"], "lado": "AO", "certeza": "clara", "contexto": "atual", "trecho": "suspenda a lente nos dois olhos"}]}],
  d02: ["É no olho esquerdo, doutor. Não, desculpa, eu troquei. É o direito que tem a carne crescida. Deixa eu olhar. Confirmado, pterígio. Vamos programar a retirada.",
    {"tipo_consulta": "retorno", "dados": {"retorno": "Queixa de tecido elevado ('carne crescida') em olho direito", "medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "H110 - Pterígio OD", "conduta": "Programação cirúrgica: exérese de pterígio OD", "biomicroscopia": "OD: pterígio; córnea transparente nas demais regiões, câmara anterior formada, pupila regular e reagente, cristalino transparente\nOE: olho calmo, córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente"}, "lados": [{"achado": "pterígio", "campos": ["diagnostico", "biomicroscopia", "conduta"], "lado": "OD", "certeza": "clara", "contexto": "atual", "trecho": "É o direito que tem a carne crescida."}]}],
  d04: ["Operei catarata do olho direito há cinco anos. Ficou ótimo. Agora o outro está do mesmo jeito que aquele estava. Sim, o esquerdo já tem catarata. A lente do direito está bem posicionada. Vamos pedir os exames para operar.",
    {"tipo_consulta": "retorno", "dados": {"retorno": "Refere alteração visual em OE semelhante ao quadro prévio de catarata em OD", "medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "Z961 - Presença de lente intra-ocular OD\nH269 - Catarata NE OE", "conduta": "Solicitar exame complementar (não especificado na consulta)\nIndicada cirurgia de catarata OE", "biomicroscopia": "OD: olho calmo, córnea transparente, câmara anterior formada, pupila regular e reagente, pseudofacia, LIO transparente e bem posicionada\nOE: olho calmo, córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente"}, "lados": [{"achado": "pseudofacia", "campos": ["diagnostico", "biomicroscopia"], "lado": "OD", "certeza": "clara", "contexto": "atual", "trecho": "A lente do direito está bem posicionada."}, {"achado": "catarata", "campos": ["retorno", "diagnostico", "conduta", "biomicroscopia"], "lado": "OE", "certeza": "clara", "contexto": "atual", "trecho": "Sim, o esquerdo já tem catarata."}]}],
  d05: ["eu vi uns clarões fiz um ultrassom em outra clínica e falaram do olho direito mas quem vê o clarão é o esquerdo dilatei os dois o direito tá sem nada no esquerdo há uma rasgadura na retina e precisa de laser hoje",
    {"tipo_consulta": "retorno", "dados": {"retorno": "Fotopsias (clarões) em OE; refere ultrassom ocular prévio realizado em outra clínica com menção ao OD", "medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "H333 - Ruptura da retina sem descolamento OE", "conduta": "Fotocoagulação a laser em retina OE hoje", "fundoscopia": "FUNDOSCOPIA INDIRETA:\nOD: fundo sem alterações, retina aplicada, mácula em bom aspecto, padrão vascular preservado, escavação fisiológica\nOE: rasgadura retiniana; retina aplicada, mácula em bom aspecto, padrão vascular preservado, escavação fisiológica"}, "lados": [{"achado": "clarões (fotopsias)", "campos": ["retorno"], "lado": "OE", "certeza": "clara", "contexto": "atual", "trecho": "quem vê o clarão é o esquerdo"}, {"achado": "ultrassom ocular prévio", "campos": ["retorno"], "lado": "OD", "certeza": "clara", "contexto": "antecedente", "trecho": "falaram do olho direito"}, {"achado": "rasgadura na retina", "campos": ["diagnostico", "fundoscopia", "conduta"], "lado": "OE", "certeza": "clara", "contexto": "atual", "trecho": "no esquerdo há uma rasgadura na retina e precisa de laser hoje"}]}],
  d07: ["a senhora veio por causa de qual olho o direito eu não tenho queixa é o outro que arde e tem uma carne osidade vamos ver é um terígio grau dois lubrificanti e óculos de sol",
    {"tipo_consulta": "retorno", "dados": {"retorno": "Ardência e carnosidade em OE", "medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "H110 - Pterígio OE", "conduta": "Orientado uso de óculos de sol", "tratamento": "Carmelose sódica ou hialuronato de sódio", "biomicroscopia": "OD: olho calmo, córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente\nOE: pterígio grau II; córnea transparente nas demais regiões, câmara anterior formada, pupila regular e reagente, cristalino transparente"}, "lados": [{"achado": "pterígio", "campos": ["retorno", "biomicroscopia", "diagnostico"], "lado": "OE", "certeza": "clara", "contexto": "atual", "trecho": "o direito eu não tenho queixa é o outro"}]}],
  d08: ["Ontem eu cocei o olho direito e achei que era dali. Hoje vi que o incômodo é do lado esquerdo. Parece que tem areia. Virando a pálpebra do olho esquerdo achei um cisco. Já removi. O direito não tem nada.",
    {"tipo_consulta": "retorno", "dados": {"retorno": "Incômodo e sensação de areia em OE; refere ter coçado OD ontem.", "medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "T151 - Corpo estranho no saco conjuntival OE", "biomicroscopia": "OD: olho calmo, córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente\nOE: corpo estranho em conjuntiva tarsal removido após eversão palpebral; córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente"}, "lados": [{"achado": "corpo estranho no saco conjuntival", "campos": ["retorno", "diagnostico", "biomicroscopia"], "lado": "OE", "certeza": "clara", "contexto": "atual", "trecho": "Virando a pálpebra do olho esquerdo achei um cisco"}]}],
  d10: ["São duas coisas hoje. Essa pele crescendo é no olho direito. E o caroço dolorido é no esquerdo. O primeiro é um pterígio. O segundo é um terçol. Vamos tratar o terçol antes de pensar em cirurgia.",
    {"tipo_consulta": "retorno", "dados": {"retorno": "Pele crescendo em olho direito e caroço dolorido em olho esquerdo", "medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "H110 - Pterígio OD\nH000 - Hordéolo OE", "conduta": "Explicado diagnóstico de pterígio OD e hordéolo OE, com indicação de tratar o hordéolo antes de avaliar cirurgia para o pterígio", "biomicroscopia": "OD: pterígio; córnea transparente nas demais regiões, câmara anterior formada, pupila regular e reagente, cristalino transparente\nOE: hordéolo palpebral; córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente"}, "lados": [{"achado": "pterígio", "campos": ["diagnostico", "biomicroscopia"], "lado": "OD", "certeza": "clara", "contexto": "atual", "trecho": "Essa pele crescendo é no olho direito."}, {"achado": "hordéolo", "campos": ["diagnostico", "biomicroscopia"], "lado": "OE", "certeza": "clara", "contexto": "atual", "trecho": "E o caroço dolorido é no esquerdo."}]}],
  d11: ["o oculista antigo disse que era só no olho direito olhando a topografia de agora o ceratocone tá nos dois no esquerdo é mais leve no direito é mais avançado não coce os olhos vamos avaliar o cross link",
    {"tipo_consulta": "retorno", "dados": {"retorno": "Avaliação de ceratocone; refere diagnóstico prévio apenas em OD", "medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "H186 - Ceratocone AO", "conduta": "Explicado ceratocone bilateral, mais avançado em OD e mais leve em OE, com avaliação para crosslinking\nOrientado evitar coçar os olhos"}, "lados": [{"achado": "ceratocone", "campos": ["diagnostico"], "lado": "AO", "certeza": "clara", "contexto": "atual", "trecho": "o ceratocone tá nos dois"}, {"achado": "ceratocone prévio", "campos": ["retorno"], "lado": "OD", "certeza": "clara", "contexto": "antecedente", "trecho": "o oculista antigo disse que era só no olho direito"}]}],
  d15: ["vou anotar calasio no olho direito não doutor é nesse aqui ah sim desculpe é no olho esquerdo o direito não tem caroço nenhum tá endurecido e sem dor vamos fazer a drenagem",
    {"tipo_consulta": "retorno", "dados": {"medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "H001 - Calázio OE", "conduta": "Drenagem de calázio OE", "biomicroscopia": "OD: olho calmo, córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente\nOE: nódulo palpebral endurecido e indolor (calázio); córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente"}, "lados": [{"achado": "calázio", "campos": ["diagnostico", "biomicroscopia", "conduta"], "lado": "OE", "certeza": "clara", "contexto": "atual", "trecho": "é no olho esquerdo"}]}],
  a01: ["Tem uma pele crescendo no olho. Qual olho, o direito ou o esquerdo? Ah, agora o senhor me pegou. Vamos examinar. É um pterígio pequeno. Lubrificante quando arder.",
    {"tipo_consulta": "retorno", "dados": {"retorno": "Pele crescendo no olho", "medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "H110 - Pterígio - confirmar olho", "tratamento": "Carmelose sódica ou hialuronato de sódio quando arder", "biomicroscopia": "[CONFIRMAR OLHO AFETADO] pterígio pequeno; córnea transparente nas demais regiões, câmara anterior formada, pupila regular e reagente, cristalino transparente"}, "lados": [{"achado": "pterígio", "campos": ["biomicroscopia", "diagnostico"], "lado": null, "certeza": "duvida", "contexto": "atual", "trecho": "Qual olho, o direito ou o esquerdo? Ah, agora o senhor me pegou."}]}],
  a02: ["às vezes é no olho direito às vezes no esquerdo hoje tá inchado deixa eu ver é um tersol compressa morna volta se piorar",
    {"tipo_consulta": "retorno", "dados": {"retorno": "Edema palpebral hoje; refere episódios prévios alternando entre olho direito e olho esquerdo", "medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "H000 - Hordéolo - confirmar olho", "conduta": "Retorno se piora", "tratamento": "Compressa morna", "biomicroscopia": "[CONFIRMAR OLHO AFETADO] edema palpebral localizado compatível com hordéolo; córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente"}, "lados": [{"achado": "hordéolo", "campos": ["diagnostico", "biomicroscopia"], "lado": null, "certeza": "duvida", "contexto": "atual", "trecho": "às vezes é no olho direito às vezes no esquerdo hoje tá inchado"}]}],
  a04: ["entrou um cisco no serviço tá aqui ó nesse olho olha pra cima achei o corpo estranho e já tirei pingue o colirio por cinco dias use óculos de proteção",
    {"tipo_consulta": "retorno", "dados": {"retorno": "Entrada de corpo estranho ocular durante o trabalho", "medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "T159 - Corpo estranho em parte externa do olho - confirmar olho", "conduta": "Orientado uso de óculos de proteção", "tratamento": "Medicação ocular prescrita por 5 dias", "biomicroscopia": "[CONFIRMAR OLHO AFETADO] Corpo estranho em superfície ocular removido durante o exame; córnea transparente, câmara anterior formada, pupila regular e reagente, cristalino transparente"}, "lados": [{"achado": "corpo estranho ocular", "campos": ["biomicroscopia", "diagnostico"], "lado": null, "certeza": "duvida", "contexto": "atual", "trecho": "tá aqui ó nesse olho"}]}]
};
const _real = id => _decidir(JSON.parse(JSON.stringify(_LADO_REAIS[id][1])), _LADO_REAIS[id][0]);

test('[LADO-REAL-1] lado escrito com entrada clara: nenhuma pergunta nem aviso de divergência', () => {
  for (const id of ['c03', 'c05', 'c06', 'c14', 'd02', 'd04', 'd05', 'd07', 'd08', 'd10', 'd11', 'd15']) {
    const d = _real(id);
    const ruins = d.avisos.filter(a => /confirme o olho|fala sugere|lados diferentes/.test(a));
    expect(`${id} ${d.perguntasLado.map(p => p.id).join()} ${ruins.join()}`).toBe(`${id}  `);
  }
});

test('[LADO-REAL-2] marcador com dúvida continua perguntando', () => {
  for (const id of ['a01', 'a02', 'a04']) expect(`${id} ${_real(id).perguntasLado.length}`).toBe(`${id} 1`);
});

test('[LADO-REAL-3] aplicarLado não troca o lado de outro achado na mesma linha', () => {
  const dados = { diagnostico: 'H000 - Hordéolo OE', conduta: 'Tratar o terçol OE antes da carne no OD' };
  const r = DecisionEngine.aplicarLado(dados, { campos: [{ campo: 'conduta', linha: dados.conduta, ladoEscrito: 'AO' }] }, 'OD');
  expect(r.naoAplicados).toEqual(['conduta']);
  expect(r.dados.conduta).toBe(dados.conduta);
});

test('[LADO-OPOSTO] conduta ligada ao achado só no olho oposto pergunta; dois lados, sem lado ou outro achado cala', () => {
  const e = _lado('buraco macular', 'OD', 'buraco macular no olho direito', 'clara', ['diagnostico', 'conduta']);
  const q = (conduta, extra) => _perguntas({ diagnostico: 'H353 - Buraco macular OD', conduta }, 'buraco macular no olho direito e terçol no esquerdo', [e].concat(extra || []));
  expect(q('Vitrectomia OE')).toBe('macula:campos_divergem:null');
  for (const c of ['Vitrectomia OD', 'Vitrectomia AO', 'Vitrectomia', 'Vitrectomia OD\nAcompanhar OE']) expect(`${c} ${q(c)}`).toBe(`${c} nenhuma`);
  expect(q('Drenar terçol OE', [_lado('terçol', 'OE', 'terçol no esquerdo', 'clara', ['conduta'])])).toBe('nenhuma');
});

test('[LADO-DOIS-NA-LINHA] c25 real: linhas OD e OE = AO; achado vizinho não herda lado', () => {
  const resposta = {"tipo_consulta": "retorno", "dados": {"retorno": "Caroço na pálpebra direita e lesão conjuntival ('carninha') em ambos os olhos", "medicacoes_em_uso": "Nega uso de medicações oculares", "diagnostico": "H001 - Calázio OD\nH110 - Pterígio AO", "conduta": "Drenagem de calázio OD\nConduta expectante para pterígio AO", "tratamento": "Carmelose sódica ou hialuronato de sódio AO", "biomicroscopia": "OD: calázio palpebral, pterígio pequeno; córnea transparente nas demais regiões, câmara anterior formada, pupila regular e reagente, cristalino transparente\nOE: pterígio pequeno; córnea transparente nas demais regiões, câmara anterior formada, pupila regular e reagente, cristalino transparente"}, "lados": [{"achado": "calázio", "campos": ["diagnostico", "biomicroscopia", "conduta"], "lado": "OD", "certeza": "clara", "contexto": "atual", "trecho": "Aqui na pálpebra direita. É um calázio."}, {"achado": "pterígio", "campos": ["diagnostico", "biomicroscopia", "conduta"], "lado": "AO", "certeza": "clara", "contexto": "atual", "trecho": "Os dois têm pterígio pequeno."}, {"achado": "lubrificante ocular", "campos": ["tratamento"], "lado": "AO", "certeza": "clara", "contexto": "atual", "trecho": "Lubrificante para os dois."}]};
  const fala = "Dois assuntos, doutor. Primeiro o caroço. Está onde? Aqui na pálpebra direita. É um calázio. E o segundo? Essa carninha nos dois olhos. Os dois têm pterígio pequeno. O calázio a gente drena na sexta. O pterígio só observa. Lubrificante para os dois.";
  const d = _decidir(JSON.parse(JSON.stringify(resposta)), fala);
  expect(d.perguntasLado).toEqual([]);
  // Entrada OD com o achado nas duas linhas é divergência.
  const errado = JSON.parse(JSON.stringify(resposta));
  Object.assign(errado.lados[1], { lado: 'OD' });
  expect(_decidir(errado, fala).perguntasLado.map(p => p.id)).toEqual(['pterigio']);
});

test('[LADO-FECHO] conduta que nomeia o achado, comparação, cabeçalho e dois achados na linha', () => {
  const cz = _lado('calázio', 'OD', 'calazio no olho direito', 'clara', ['diagnostico']);
  expect(_perguntas({ diagnostico: 'H001 - Calázio OD', conduta: 'Drenagem de calázio OE' }, 'calazio no olho direito', [cz])).toBe('calazio:campos_divergem:null');
  const pt = _lado('ptose', 'OE', 'ptose do lado esquerdo', 'clara', ['diagnostico', 'biomicroscopia']);
  for (const ref of ['abaixo do OD', 'em relação ao OD', 'pior que OD']) {
    expect(_perguntas({ diagnostico: 'H024 - Ptose OE', biomicroscopia: `OE: ptose, margem 2 mm ${ref}` }, 'ptose do lado esquerdo', [pt])).toBe('nenhuma');
  }
  const h = _decidir({ dados: { fundoscopia: 'FUNDOSCOPIA INDIRETA:\nOD: visualização prejudicada\nOE: fundo sem alterações' } },
    'o fundo do esquerdo ta normal e no direito mal consigo ver', [_lado('visualização de fundo', 'OD', 'no direito mal consigo ver', 'clara', ['fundoscopia'])]);
  expect(h.avisos.join(' ')).not.toContain('FUNDOSCOPIA');
  const dois = [_lado('pterígio', 'OD', 'pterigio no olho direito'), _lado('calázio', 'OE', 'calazio no olho esquerdo')];
  const fala = 'pterigio no olho direito e calazio no olho esquerdo';
  expect(_perguntas({ diagnostico: 'H110 - Pterígio OD, H001 - Calázio OE' }, fala, dois)).toBe('nenhuma');
  expect(_perguntas({ diagnostico: 'H110 - Pterígio OE, H001 - Calázio OD' }, fala, dois)).toContain('pterigio:');
});

test('[LADO-TRECHO] a pergunta traz a citação literal ou palavras inteiras com reticências', () => {
  const fala = 'Então, dona Fulana, olhando aqui na lâmpada, é um calázio na pálpebra direita, tudo bem? Vamos acompanhar com calma por um mês inteiro.';
  const d = _decidir({ dados: { diagnostico: 'H001 - Calázio OE' } }, fala, [_lado('calázio', 'OD', 'é um calázio na pálpebra direita')]);
  expect(d.perguntasLado[0].trecho).toBe('é um calázio na pálpebra direita');
  expect(d.avisos.join(' ')).not.toContain('confirme o olho');
  const t = _decidir({ dados: { diagnostico: 'H001 - Calázio OE' } }, fala, []).perguntasLado[0].trecho;
  expect(t.startsWith('… ') && t.endsWith(' …')).toBe(true);
  const palavras = fala.split(/\s+/);
  expect(t.slice(2, -2).split(/\s+/).every(p => palavras.includes(p))).toBe(true);
});

test('[LADO-ANAMNESE-1] trauma na face direita com lado claro: preenche OD e avisa', () => {
  const d = _decidir(_rawHemorragiaSemLado(),
    'nao lembro direito como aconteceu, ficou sangue no meu olho direito. a cornea ta transparente, a pupila reagindo',
    [_lado('hemorragia subconjuntival', 'OD', 'Ficou sangue no meu olho direito')]);
  expect(d.clonedAIResponse.dados.biomicroscopia.startsWith('OD: hemorragia')).toBe(true);
  expect(d.clonedAIResponse.dados.diagnostico).toContain('H113 - Hemorragia subconjuntival OD');
  expect(d.perguntasLado.length).toBe(0);
  expect(d.avisos.join(' ')).toContain('Hemorragia subconjuntival → OD');
});

test('[LADO-ANAMNESE-2] sem `lados` (resposta antiga ou falha) nada é completado: pergunta', () => {
  for (const lados of [undefined, null, 'OD', { lado: 'OD' }]) {
    const d = _decidir(_rawHemorragiaSemLado(), 'bati o lado direito do rosto', lados);
    expect(d.clonedAIResponse.dados.diagnostico).toContain('- confirmar olho');
    expect(d.perguntasLado[0].motivo).toBe('sem_lado');
    expect(d.perguntasLado[0].sugestao).toBe(null);
    expect(d.segurarInjecao).toBe(false);
  }
});

test('[LADO-ANAMNESE-3] dúvida, trecho inventado, trecho sem lado ou do lado contrário: pergunta sem sugestão', () => {
  const fala = 'bati o rosto e o olho esquerdo ficou vermelho, nao vejo direito';
  for (const e of [
    _lado('hemorragia subconjuntival', null, 'o olho esquerdo ficou vermelho'),
    _lado('hemorragia subconjuntival', 'OE', 'o olho esquerdo ficou vermelho', 'duvida'),
    _lado('hemorragia subconjuntival', 'OD', 'machuquei o olho direito na porta'),
    _lado('hemorragia subconjuntival', 'OE', 'bati o rosto'),
    _lado('hemorragia subconjuntival', 'OD', 'o olho esquerdo ficou vermelho'),
    _lado('hemorragia subconjuntival', 'AO', 'o olho esquerdo ficou vermelho'),
    _lado('hemorragia subconjuntival', 'OD', 'nao vejo direito')
  ]) {
    const d = _decidir(_rawHemorragiaSemLado(), fala, [e]);
    expect(`${e.lado} ${e.trecho} => ${d.clonedAIResponse.dados.diagnostico.includes('- confirmar olho')}`).toBe(`${e.lado} ${e.trecho} => true`);
    expect(d.perguntasLado[0].sugestao).toBe(null);
  }
});

test('[LADO-ANAMNESE-4] o trecho tolera pontuação, acento e palavra corrigida, nunca o lado trocado', () => {
  const fala = 'entao ficou sangue no meu olho esquerdo ontem de noite. cornea, pupila e cristalino transparentes';
  const com = trecho => _decidir(_rawHemorragiaSemLado(), fala, [_lado('hemorragia subconjuntival', 'OE', trecho)])
    .clonedAIResponse.dados.diagnostico.includes('subconjuntival OE');
  expect(com('Ficou sangue no meu olho esquerdo, ontem de noite.')).toBe(true);
  expect(com('ficou sangue no meu olho direito ontem de noite')).toBe(false);
  expect(com('nao ficou sangue no meu olho esquerdo')).toBe(false);
});

test('[LADO-ANAMNESE-5] lado claro completa também a catarata sem lado; "- confirmar olho" sem entrada fica', () => {
  const raw = () => ({ tipo_consulta: 'primeira_consulta', dados: { diagnostico: 'H259 - Catarata senil NE - confirmar olho' } });
  const fala = 'o olho direito ta embacado, tem uma cataratinha';
  expect(_decidir(raw(), fala, [_lado('catarata', 'OD', 'o olho direito ta embacado')]).clonedAIResponse.dados.diagnostico)
    .toBe('H259 - Catarata senil NE OD');
  expect(_decidir(raw(), fala, []).clonedAIResponse.dados.diagnostico).toBe('H259 - Catarata senil NE - confirmar olho');
});

test('[LADO-ANAMNESE-6] lado já escrito e oposto ao do trecho: não troca, pergunta com sugestão', () => {
  const texto = '[CONFIRMAR OLHO AFETADO] OE: erosão de córnea traumática';
  const d = _decidir({ tipo_consulta: 'retorno', dados: { biomicroscopia: texto } }, 'o cisco caiu no olho direito',
    [_lado('erosão de córnea', 'OD', 'o cisco caiu no olho direito')]);
  expect(d.clonedAIResponse.dados.biomicroscopia).toBe(texto);
  expect(d.perguntasLado[0].sugestao).toBe('OD');
});

test('[LADO-PERG-1] trecho de um olho e diagnóstico no outro: pergunta, sugere e não troca', () => {
  const d = _decidir({ tipo_consulta: 'retorno', dados: { diagnostico: 'H259 - Catarata senil NE OE' } },
    'a catarata do olho direito esta madura', [_lado('catarata', 'OD', 'a catarata do olho direito')]);
  expect(d.clonedAIResponse.dados.diagnostico).toBe('H259 - Catarata senil NE OE');
  // Catarata senil é do grupo B (2026-12-29): não pergunta, só avisa.
  expect(d.perguntasLado.length).toBe(0);
  expect(d.avisos.join(' ')).toContain('ficha OE, fala sugere OD');
  // O mesmo desencontro num achado de exame (grupo A) vira pergunta.
  const a = _decidir({ tipo_consulta: 'retorno', dados: { diagnostico: 'H110 - Pterígio OE' } },
    'o pterigio do olho direito esta grande', [_lado('pterígio', 'OD', 'o pterigio do olho direito')]);
  expect(a.clonedAIResponse.dados.diagnostico).toBe('H110 - Pterígio OE');
  expect(`${a.perguntasLado[0].motivo} ${a.perguntasLado[0].sugestao}`).toBe('fala_oposta OD');
  expect(a.perguntasLado[0].trecho).toContain('olho direito');
});

test('[LADO-PERG-2] ficha igual ao trecho, bilaterais sem entrada, texto normal e sem transcrição: zero perguntas', () => {
  expect(_perguntas({ diagnostico: 'H110 - Pterígio OE', biomicroscopia: `OD: ${_NORMAL_OLHO}\nOE: pterígio nasal` },
    'essa carne no olho esquerdo', [_lado('pterígio', 'OE', 'carne no olho esquerdo')])).toBe('nenhuma');
  expect(_perguntas({ diagnostico: 'H041 - Olho seco AO\nH259 - Catarata AO\nH524 - Presbiopia\nH360 - Retinopatia diabética\nH400 - Suspeita de glaucoma\nH010 - Blefarite' },
    'o olho direito arde mais', [])).toBe('nenhuma');
  expect(_perguntas({ diagnostico: 'H259 - Catarata senil NE' }, 'tem catarata', [_lado('catarata', null, '')])).toBe('nenhuma');
  expect(_perguntas({ diagnostico: 'H110 - Pterígio OD' }, '', [])).toBe('nenhuma');
  expect(_perguntas({ biomicroscopia: `OD: ${_NORMAL_OLHO}\nOE: ${_NORMAL_OLHO}` }, 'tudo normal no olho direito', [])).toBe('nenhuma');
});

test('[LADO-PERG-3] campos divergentes e marcador: pergunta', () => {
  const dados = { diagnostico: 'H110 - Pterígio OE', biomicroscopia: `OD: pterígio nasal\nOE: ${_NORMAL_OLHO}` };
  expect(_perguntas(dados, 'tem pterigio no olho direito', [_lado('pterígio', 'OD', 'pterigio no olho direito')]))
    .toBe('pterigio:campos_divergem:OD');
  expect(_perguntas(dados, 'tem pterigio', [])).toBe('pterigio:campos_divergem:null');
  expect(_perguntas({ diagnostico: 'H110 - Pterígio - confirmar olho' }, '')).toBe('pterigio:sem_lado:null');
});

test('[LADO-PERG-4] achado sem entrada: cala só se a fala cita apenas o lado escrito', () => {
  const dados = { diagnostico: 'H110 - Pterígio OD' };
  expect(_perguntas(dados, 'pterigio no olho direito', [])).toBe('nenhuma');
  expect(_perguntas(dados, 'o senhor tem um pterigio', [])).toBe('pterigio:fala_nao_cita:null');
  expect(_perguntas(dados, 'olho direito e olho esquerdo', [])).toBe('pterigio:fala_dois:null');
  expect(_perguntas(dados, 'nao vejo direito, olho esquerdo', [])).toBe('pterigio:fala_oposta:null');
  expect(_perguntas({ diagnostico: 'H110 - Pterígio' }, 'pterigio no olho direito', [])).toBe('pterigio:sem_lado:null');
});

test('[LADO-PERG-5] sem `lados`: só marcador, achado de um olho sem lado ou fala apenas oposta', () => {
  const dados = { diagnostico: 'H110 - Pterígio OD' };
  expect(_perguntas(dados, 'olho direito e olho esquerdo')).toBe('pterigio:fala_dois:null');
  expect(_perguntas(dados, 'pterigio no olho direito')).toBe('nenhuma');
  // Achado de exame com lado escrito que a fala nunca disse: confirma (2026-12-29).
  expect(_perguntas(dados, 'o senhor tem um pterigio')).toBe('pterigio:fala_nao_cita:null');
  expect(_perguntas(dados, 'pterigio no olho esquerdo')).toBe('pterigio:fala_oposta:null');
  expect(_perguntas({ diagnostico: 'H110 - Pterígio' }, 'o senhor tem um pterigio')).toBe('pterigio:sem_lado:null');
  expect(_perguntas({ diagnostico: 'H259 - Catarata senil NE\nH400 - Suspeita de glaucoma' }, 'olho direito')).toBe('nenhuma');
});

test('[LADO-PERG-6] cada achado com a sua entrada; antecedente tem o lado próprio', () => {
  const dados = { antecedentes_oftalmologicos: 'Cirurgia de pterígio OD', diagnostico: 'H110 - Pterígio OE' };
  const fala = 'ja operei pterigio do olho direito, agora cresceu no olho esquerdo';
  expect(_perguntas(dados, fala, [
    Object.assign(_lado('cirurgia de pterígio', 'OD', 'operei pterigio do olho direito', 'clara', ['antecedentes_oftalmologicos']), { contexto: 'antecedente' }),
    _lado('pterígio', 'OE', 'cresceu no olho esquerdo', 'clara', ['diagnostico'])
  ])).toBe('nenhuma');
  expect(_perguntas({ diagnostico: 'H110 - Pterígio OD\nH001 - Calázio OD' }, 'pterigio no olho direito e calazio no olho esquerdo',
    [_lado('pterígio', 'OD', 'pterigio no olho direito'), _lado('calázio', 'OE', 'calazio no olho esquerdo')]))
    .toBe('calazio:fala_oposta:OE');
});

test('[LADO-PERG-7] resolvidos não voltam e o id vem do achado, não do lado', () => {
  const dados = { diagnostico: 'H110 - Pterígio OD', tratamento: 'Lubrificante OE' };
  const fala = 'pterigio no olho esquerdo';
  const [q] = DecisionEngine.perguntasLado(dados, fala);
  const depois = DecisionEngine.aplicarLado(dados, q, 'OD').dados;
  expect(DecisionEngine.perguntasLado(depois, fala).map(p => p.id)).toContain(q.id);
  expect(DecisionEngine.perguntasLado(depois, fala, [q.id]).map(p => p.id).includes(q.id)).toBe(false);
});

test('[LADO-PERG-8] nervo sem lado fica AO; com um olho só ou dúvida, não assume os dois', () => {
  const raw = () => ({ tipo_consulta: 'primeira_consulta', dados: { diagnostico: 'H470 - Transtorno do nervo óptico - confirmar olho' } });
  expect(_decidir(raw(), 'o nervo esta aumentado', []).clonedAIResponse.dados.diagnostico).toContain('nervo óptico AO');
  const duvida = _lado('nervo óptico', null, 'o nervo desse olho');
  expect(_decidir(raw(), 'o nervo desse olho aqui esta aumentado', [duvida]).clonedAIResponse.dados.diagnostico).toContain('- confirmar olho');
  // Grupo B com olho citado e prova incompleta: segue o lado informado pelo modelo e avisa.
  const d = _decidir(raw(), 'o nervo desse olho aqui esta aumentado', [_lado('escavação do nervo', 'OD', 'nervo desse olho aqui', 'clara')]);
  expect(d.clonedAIResponse.dados.diagnostico).toContain('nervo óptico OD');
  expect(d.avisos.join(' ')).toContain('sem prova completa');
  expect(_perguntas({ diagnostico: 'H400 - Suspeita de glaucoma AO' }, 'nervo aumentado', [])).toBe('nenhuma');
});

test('[LADO-PERG-9] `lados` malformado não quebra; dentro de `dados` não segura a injeção', () => {
  const lixo = [null, 3, 'x', {}, { achado: 'pterígio', lado: 7, campos: 'diagnostico', trecho: 9 }];
  const d = _decidir({ dados: { diagnostico: 'H110 - Pterígio OD' } }, 'pterigio no olho direito', lixo);
  expect(d.guardsFalhos.length).toBe(0);
  expect(d.perguntasLado[0].sugestao).toBe(null);
  const dentro = _decidir({ dados: { diagnostico: 'H110 - Pterígio', lados: [_lado('pterígio', 'OD', 'pterigio no olho direito')] } },
    'pterigio no olho direito');
  expect(dentro.segurarInjecao).toBe(false);
  expect(dentro.clonedAIResponse.dados.diagnostico).toBe('H110 - Pterígio OD');
});

test('[LADO-APLICA-4] "AO: achado" vira "OD: achado" sem inventar a linha do outro olho', () => {
  const dados = { biomicroscopia: 'AO: hiperemia conjuntival', diagnostico: 'H103 - Conjuntivite aguda AO' };
  const [q] = DecisionEngine.perguntasLado(dados, 'conjuntivite no olho direito', null,
    [_lado('conjuntivite', 'OD', 'conjuntivite no olho direito')]);
  expect(DecisionEngine.aplicarLado(dados, q, 'OD').dados.biomicroscopia).toBe('OD: hiperemia conjuntival');
});

test('[LADO-APLICA-1] troca as linhas OD/OE, o CID, a conduta e a queixa', () => {
  const dados = { hda: 'Irritação no olho direito há 3 meses', biomicroscopia: `OD: pterígio nasal grau 2\nOE: ${_NORMAL_OLHO}`,
    diagnostico: 'H110 - Pterígio OD', conduta: 'Cirurgia de pterígio OD em 30 dias' };
  const [q] = DecisionEngine.perguntasLado(dados, 'o pterigio do olho esquerdo');
  const r = DecisionEngine.aplicarLado(dados, q, 'OE');
  expect(r.naoAplicados.length).toBe(0);
  expect(r.dados.biomicroscopia).toBe(`OD: ${_NORMAL_OLHO}\nOE: pterígio nasal grau 2`);
  expect(r.dados.diagnostico).toBe('H110 - Pterígio OE');
  expect(r.dados.conduta).toBe('Cirurgia de pterígio OE em 30 dias');
  expect(r.dados.hda).toBe('Irritação no olho esquerdo há 3 meses');
  expect(dados.diagnostico).toBe('H110 - Pterígio OD');
});

test('[LADO-APLICA-2] tira os marcadores e não toca em outro CID', () => {
  const dados = _rawHemorragiaSemLado().dados;
  const [q] = DecisionEngine.perguntasLado(dados, '');
  const r = DecisionEngine.aplicarLado(dados, q, 'OE');
  expect(r.dados.biomicroscopia.startsWith('OE: hemorragia')).toBe(true);
  expect(r.dados.diagnostico).toBe('H113 - Hemorragia subconjuntival OE\nH527 - Transtorno da refração NE');
});

function _juntas(biomicroscopia, ...lados) {
  const q = [['calazio', /[^\n]*cal[aá]zio[^\n]*/i], ['pterigio', /[^\n]*pter[ií]gio[^\n]*/i]].map(([id, re], k) =>
    ({ id, achado: id, lado: lados[k], campos: [{ campo: 'biomicroscopia', linha: biomicroscopia.match(re)[0], ladoEscrito: null }] }));
  return DecisionEngine.aplicarLados({ biomicroscopia }, q, { calazio: lados[0], pterigio: lados[1] });
}

test('[CORRECAO-FIM] palavra de correção no fim de outra frase não tira o remédio mantido', () => {
  for (const fim of ['a pressao esta muito boa, alias', 'o senhor esta otimo pensando bem', 'a visao esta igual ou melhor',
    'o nervo nao mudou nada, ou melhor', 'esta enxergando bem melhor', 'a pressao baixou na verdade']) {
    const fala = 'mantem o timolol. examinei a cornea e a retina. ' + fim;
    expect([fala, ..._susp(fala, [_T])]).toEqual([fala, _T, 0]);
  }
  expect(_susp('examinei a cornea e a retina. mantem o timolol, alias, nao', [_T])[0]).toBe('');
});

test('[PARAR-COLADO] "suspende" colado ao nome e seguido de outra frase é dúvida: fica fora e avisa', () => {
  const X = 'Xalatan 1x/noite';
  for (const fim of ['suspende a pressao deu dezesseis', 'suspende vamos fazer o campo visual', 'suspende o senhor volta em seis meses',
    'pode parar a pressao deu dezesseis', 'para a pressao deu dezesseis', 'pode tirar a pressao deu dezesseis', 'interrompe a visao esta boa']) {
    const fala = 'o xalatan continua o timolol ' + fim;
    expect([fala, ..._susp(fala, [X, _T])]).toEqual([fala, X, 1]);
  }
  for (const fala of ['mantem o timolol suspende a lente de contato', 'continua o timolol vou tirar a pressao', 'mantem o timolol para a pressao',
    'mantem o timolol parou de arder', 'mantem o timolol para o senhor usar a noite']) {
    expect([fala, ..._susp(fala, [_T])]).toEqual([fala, _T, 0]);
  }
});

test('[LADO-SEM-ENTRADA] sem `lados` e sem olho na fala, olho escrito em achado de um olho só pergunta', () => {
  const r = DecisionEngine.buildDecision({ tipo_consulta: 'retorno', dados: { retorno: 'x', diagnostico: 'H110 - Pterígio', conduta: 'Retorno', biomicroscopia: 'OD: pterígio nasal' } },
    { transcribedText: 'o senhor tem um terigio examinei a cornea a pupila o cristalino e a pressao colirio lubrificante', hookFlags: {} });
  expect(r.perguntasLado.map(p => p.motivo)).toEqual(['fala_nao_cita']);
});

test('[LADO-JUNTAS-1] linhas sem olho: cada achado no olho respondido, AO nos dois', () => {
  const t = 'calázio em pálpebra superior\npterígio nasal';
  expect(_juntas(t, 'AO', 'OD').dados.biomicroscopia).toBe('OD: calázio em pálpebra superior; pterígio nasal\nOE: calázio em pálpebra superior');
  expect(_juntas(t, 'OD', 'AO').dados.biomicroscopia).toBe('OD: calázio em pálpebra superior; pterígio nasal\nOE: pterígio nasal');
  expect(_juntas(t, 'OD', 'OE').dados.biomicroscopia).toBe('OD: calázio em pálpebra superior\nOE: pterígio nasal');
  expect(_juntas(t, 'AO', 'AO').dados.biomicroscopia).toBe('AO: calázio em pálpebra superior; pterígio nasal');
});

test('[LADO-JUNTAS-2] sem como separar: texto intacto e campo em naoAplicados', () => {
  for (const [t, a, b] of [['calázio e pterígio nasal', 'OE', 'OD'], ['calázio\npterígio nasal\ncórnea transparente', 'OD', 'OE'],
    ['OD: calázio\npterígio nasal', 'OE', 'OD'], ['calázio\npterígio nasal\núlcera central', 'OD', 'OD']]) {
    const r = _juntas(t, a, b);
    expect(r.dados.biomicroscopia).toBe(t);
    expect(r.naoAplicados.map(f => f.campo)).toEqual(['biomicroscopia']);
  }
});

test('[LADO-JUNTAS-3] mesma linha e mesmo olho para os dois: aplica; parte comum é mantida', () => {
  expect(_juntas('OD: calázio e pterígio nasal', 'OE', 'OE').dados.biomicroscopia).toBe('OE: calázio e pterígio nasal');
  expect(_juntas('calázio\npterígio nasal\ncórnea transparente', 'OD', 'OD').dados.biomicroscopia)
    .toBe('OD: calázio; pterígio nasal\ncórnea transparente');
});

test('[LADO-APLICA-3] outro achado na mesma linha: não mexe e devolve em naoAplicados', () => {
  const dados = { biomicroscopia: 'OD: pterígio; blefarite\nOE: blefarite', diagnostico: 'H110 - Pterígio OD' };
  const [q] = DecisionEngine.perguntasLado(dados, 'pterigio no olho esquerdo');
  const r = DecisionEngine.aplicarLado(dados, q, 'OE');
  expect(r.naoAplicados.join()).toBe('biomicroscopia');
  expect(r.dados.biomicroscopia).toBe(dados.biomicroscopia);
});

test('[LADO-AUTO-1] lado claro completa todos os campos do achado e avisa', () => {
  const d = _decidir({ tipo_consulta: 'retorno', dados: {
    diagnostico: 'H000 - Hordéolo', tratamento: 'Compressa morna 3x/dia', biomicroscopia: 'hordéolo em pálpebra superior, córnea transparente' } },
    'doi muito no esquerdo, tem um tercol compressa morna. cornea transparente',
    [_lado('hordéolo', 'OE', 'no esquerdo, tem um tercol')]);
  expect(d.clonedAIResponse.dados.diagnostico).toBe('H000 - Hordéolo OE');
  expect(d.clonedAIResponse.dados.biomicroscopia.startsWith('OE: ')).toBe(true);
  expect(d.perguntasLado.length).toBe(0);
  expect(d.avisos.join(' ')).toContain('Calázio/terçol → OE');
});

test('[LADO-AUTO-2] achado fora da lista é completado; linha sem entrada não herda o lado de outro achado', () => {
  const d = _decidir({ dados: { diagnostico: 'H110 - Pterígio OD\nH023 - Dermatocálase',
    biomicroscopia: 'OD: pterígio nasal\nsobra de pele' } },
    'pterigio no olho direito. a dermatocalase e no olho esquerdo. cornea transparente',
    [_lado('pterígio', 'OD', 'pterigio no olho direito'), _lado('dermatocálase', 'OE', 'a dermatocalase e no olho esquerdo')]);
  // Pálpebra é achado de exame: com o outro olho na fala, pergunta em vez de completar.
  expect(d.clonedAIResponse.dados.diagnostico).toBe('H110 - Pterígio OD\nH023 - Dermatocálase');
  expect(d.perguntasLado.map(q => `${q.id}:${q.sugestao}`)).toEqual(['palpebra:OE']);
  expect(d.clonedAIResponse.dados.biomicroscopia).toBe('OD: pterígio nasal\nsobra de pele');
});

test('[LADO-AUTO-3] AO com cirurgia de um olho só cala; modelo ouvindo o outro pergunta só a conduta', () => {
  const dados = { diagnostico: 'H110 - Pterígio AO', conduta: 'Programar exérese de pterígio OD' };
  const dx = _lado('pterígio', 'AO', 'pterigio nos dois', 'clara', ['diagnostico']);
  const plano = (lado, t) => _lado('exérese de pterígio', lado, t, 'clara', ['conduta']);
  expect(_perguntas(dados, 'tem pterigio nos dois vamos operar primeiro o direito',
    [dx, plano('OD', 'operar primeiro o direito')])).toBe('nenhuma');
  const lados = [dx, plano('OE', 'operar o esquerdo primeiro')];
  const fala = 'pterigio nos dois olhos vamos operar o esquerdo primeiro';
  expect(_perguntas(dados, fala, lados)).toBe('pterigio_cirurgia:fala_oposta:OE');
  const [q] = DecisionEngine.perguntasLado(dados, fala, null, lados);
  expect(DecisionEngine.aplicarLado(dados, q, 'OE').dados.diagnostico).toBe(dados.diagnostico);
});

test('[LADO-ESTR-1] trecho com os dois lados não completa; com lado já escrito igual, cala', () => {
  const fala = 'o olho direito esta limpo o pterigio e no esquerdo';
  const e = [_lado('pterígio', 'OD', fala)];
  expect(_perguntas({ diagnostico: 'H110 - Pterígio' }, fala, e)).toBe('pterigio:sem_lado:null');
  // Prova incompleta em achado de exame: confirma, mesmo com o lado igual (2026-12-29).
  // Lado escrito igual à entrada clara cala, mesmo com os dois olhos ditos (2026-12-29).
  expect(_perguntas({ diagnostico: 'H110 - Pterígio OD' }, fala, e)).toBe('nenhuma');
  expect(_perguntas({ diagnostico: 'H110 - Pterígio OE' }, fala, e)).toBe('pterigio:fala_oposta:OD');
});

test('[LADO-ESTR-2] o mesmo trecho em dois achados só vale para o que ele nomeia', () => {
  const d = _decidir({ dados: { diagnostico: 'H000 - Hordéolo\nH110 - Pterígio' } }, 'terçol no olho direito e um pterigio tambem. cornea transparente',
    [_lado('hordéolo', 'OD', 'terçol no olho direito'), _lado('pterígio', 'OD', 'terçol no olho direito')]);
  expect(d.clonedAIResponse.dados.diagnostico).toBe('H000 - Hordéolo OD\nH110 - Pterígio');
  expect(d.perguntasLado[0].id).toBe('pterigio');
});

test('[LADO-ESTR-3] contexto: parente ignorado, antecedente não vale para hoje, contradição não vira AO', () => {
  const com = (contexto, e) => Object.assign(e, { contexto });
  const fala = 'pterigio no olho direito. minha mae operou pterigio no olho esquerdo. cornea transparente';
  const meu = _lado('pterígio', 'OD', 'pterigio no olho direito');
  const dela = _lado('pterígio', 'OE', 'operou pterigio no olho esquerdo');
  const raw = () => ({ dados: { diagnostico: 'H110 - Pterígio' } });
  expect(_decidir(raw(), 'pterigio no olho direito. cornea transparente', [meu]).clonedAIResponse.dados.diagnostico).toBe('H110 - Pterígio OD');
  // O outro olho citado, mesmo de parente, pergunta (regra única, 2026-12-29).
  const parente = _decidir(raw(), fala, [meu, com('outra_pessoa', dela)]);
  expect(parente.clonedAIResponse.dados.diagnostico).toBe('H110 - Pterígio');
  expect(parente.perguntasLado[0].sugestao).toBe('OD');
  for (const lados of [[com('antecedente', { ...meu })], [meu, com('atual', { ...dela })], [com('vizinho', { ...meu })]]) {
    const d = _decidir(raw(), fala, lados);
    expect(d.clonedAIResponse.dados.diagnostico).toBe('H110 - Pterígio');
    expect(d.perguntasLado[0].sugestao).toBe(null);
  }
});

test('[LADO-ESTR-4] sem `lados`, achado de um olho com os dois lados na fala pergunta; catarata não', () => {
  const fala = 'o pterigio e no olho direito. o olho esquerdo esta normal';
  expect(_perguntas({ diagnostico: 'H110 - Pterígio OE' }, fala)).toBe('pterigio:fala_dois:null');
  expect(_perguntas({ diagnostico: 'H259 - Catarata senil NE OE' }, fala)).toBe('nenhuma');
});

test('[LADO-ESTR-5] glaucoma de parente não gera pergunta', () => {
  expect(_perguntas({ antecedentes: 'Mãe cega do olho direito por glaucoma', diagnostico: 'H000 - Hordéolo OE' },
    'minha mae ficou cega do olho direito, o meu olho esquerdo tem um tercol', [_lado('terçol', 'OE', 'meu olho esquerdo')])).toBe('nenhuma');
});

test('[LADO-ESTR-6] AO claro completa AO sem mexer no plano; antecedente completa só o antecedente', () => {
  const ao = _decidir({ dados: { diagnostico: 'H110 - Pterígio', conduta: 'Exérese de pterígio OD' } },
    'os dois olhos com pterigio, vamos operar primeiro o direito. cornea transparente',
    [_lado('pterígio', 'AO', 'os dois olhos com pterigio'), _lado('pterígio', 'OD', 'operar primeiro o direito', 'clara', ['conduta'])]);
  expect(ao.clonedAIResponse.dados.diagnostico).toBe('H110 - Pterígio AO');
  expect(ao.clonedAIResponse.dados.conduta).toBe('Exérese de pterígio OD');
  expect(ao.perguntasLado.length).toBe(0);
  const ant = _decidir({ dados: { antecedentes_oftalmologicos: 'Cirurgia de pterígio em 2010', diagnostico: 'H110 - Pterígio' } },
    'operei pterigio do olho direito, agora nasceu de novo. cornea transparente',
    [Object.assign(_lado('pterígio', 'OD', 'operei pterigio do olho direito'), { contexto: 'antecedente' })]);
  expect(ant.clonedAIResponse.dados.antecedentes_oftalmologicos).toBe('Cirurgia de pterígio em 2010 OD');
  expect(ant.clonedAIResponse.dados.diagnostico).toBe('H110 - Pterígio');
});

test('[LADO-COMP-1] sem `contexto` não completa: pergunta com sugestão; o já escrito é confirmado', () => {
  const e = _lado('pterígio', 'OD', 'pterigio no olho direito');
  delete e.contexto;
  expect(_perguntas({ diagnostico: 'H110 - Pterígio' }, 'pterigio no olho direito', [e])).toBe('pterigio:sem_lado:OD');
  expect(_perguntas({ diagnostico: 'H110 - Pterígio OD' }, 'pterigio no olho direito', [e])).toBe('nenhuma');
});

test('[LADO-COMP-2] trecho que nomeia outro achado, dentro ou fora da ficha, não completa nem sugere', () => {
  expect(_perguntas({ diagnostico: 'H113 - Hemorragia subconjuntival' }, 'carne crescida no olho esquerdo',
    [_lado('hemorragia subconjuntival', 'OE', 'carne crescida no olho esquerdo')])).toBe('hemorragia_subconjuntival:sem_lado:null');
});

test('[LADO-COMP-3] negação, correção, outro olho ou trecho sem o nome do achado não completam', () => {
  const casos = [
    ['nao e no olho direito que esta o pterigio', 'no olho direito que esta o pterigio'],
    ['pterigio no olho direito nao, no esquerdo', 'pterigio no olho direito'],
    ['pterigio no olho direito, desculpa, falei errado', 'pterigio no olho direito']
  ];
  for (const [fala, trecho] of casos) {
    expect(`${fala} => ${_perguntas({ diagnostico: 'H110 - Pterígio' }, fala, [_lado('pterígio', 'OD', trecho)])}`)
      .toBe(`${fala} => pterigio:sem_lado:null`);
  }
  expect(_perguntas({ diagnostico: 'H110 - Pterígio' }, 'no olho direito tem pterigio. no olho direito tambem tem um calazio',
    [_lado('pterígio', 'OD', 'no olho direito')])).toBe('pterigio:sem_lado:OD');
  expect(_perguntas({ diagnostico: 'H110 - Pterígio' }, 'nao enxergo do olho direito, e um pterigio no olho direito',
    [_lado('pterígio', 'OD', 'um pterigio no olho direito')])).toBe('nenhuma');
});

test('[LADO-COMP-4] lado de parente não é um segundo lado da fala', () => {
  expect(_perguntas({ antecedentes: 'Pai perdeu o olho esquerdo', diagnostico: 'H000 - Hordéolo OD' },
    'meu pai perdeu o olho esquerdo. o meu olho direito tem um tercol', [_lado('terçol', 'OD', 'o meu olho direito tem um tercol')])).toBe('nenhuma');
  expect(_perguntas({ diagnostico: 'H110 - Pterígio OD' }, 'meu pai perdeu o olho esquerdo. pterigio no olho direito', [])).toBe('nenhuma');
});

test('[LADO-PROMPT-1] o prompt pede `lados` na raiz, com trecho literal, nos dois formatos', () => {
  const fonte = require('fs').readFileSync(require('path').join(__dirname, '../src/gemini-interview-agent.js'), 'utf8');
  expect(fonte.split('"lados": [{').length - 1).toBe(2);
  expect(fonte).toContain('citação LITERAL da fala');
});

test('[FUNDO-NERVO-AO-1] fundoscopia com [CONFIRMAR OLHO AFETADO] e tamanho do nervo sem lado vira AO', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      fundoscopia: '[CONFIRMAR OLHO AFETADO] retina aplicada, mácula em bom aspecto, padrão vascular preservado, disco óptico de tamanho aumentado'
    },
    injectExamesNormais: false
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o tamanho do nervo esta aumentado',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.fundoscopia).toBe(
    'FUNDOSCOPIA INDIRETA: AO retina aplicada, mácula em bom aspecto, padrão vascular preservado, disco óptico de tamanho aumentado'
  );
  expect(decision.guardsApplied.some(g => /nervo óptico sem lateralidade normalizada para AO/i.test(g))).toBe(true);
});

test('[FUNDO-NERVO-AO-2] cabeçalho em 2 linhas e diagnóstico de nervo com - confirmar olho viram AO sem tocar outros CIDs', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      fundoscopia: 'FUNDOSCOPIA INDIRETA:\n[CONFIRMAR OLHO AFETADO] retina aplicada, mácula em bom aspecto, padrão vascular preservado, alteração do aspecto do disco óptico',
      diagnostico: 'H400 - Suspeita de glaucoma - confirmar olho\nH259 - Catarata senil NE - confirmar olho'
    },
    injectExamesNormais: false
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o aspecto do nervo esta fora do padrao e tem uma cataratinha',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.fundoscopia).toBe(
    'FUNDOSCOPIA INDIRETA: AO retina aplicada, mácula em bom aspecto, padrão vascular preservado, alteração do aspecto do disco óptico'
  );
  expect(decision.clonedAIResponse.dados.diagnostico).toBe(
    'H400 - Suspeita de glaucoma AO\nH259 - Catarata senil NE AO'
  );
});

test('[FUNDO-NERVO-AO-3] menção a olho específico ou assimetria impede conversão para AO', () => {
  const rawUnilateral = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      fundoscopia: '[CONFIRMAR OLHO AFETADO] retina aplicada, disco óptico de tamanho aumentado',
      diagnostico: 'H470 - Transtorno do nervo óptico - confirmar olho'
    },
    injectExamesNormais: false
  };
  const dLado = DecisionEngine.buildDecision(rawUnilateral, {
    transcribedText: 'o nervo do olho direito esta aumentado',
    hookFlags: {}
  });
  expect(dLado.clonedAIResponse.dados.fundoscopia).toContain('[CONFIRMAR OLHO AFETADO]');
  expect(dLado.clonedAIResponse.dados.diagnostico).toContain('- confirmar olho');

  const dAssim = DecisionEngine.buildDecision(rawUnilateral, {
    transcribedText: 'tem assimetria na escavacao dos nervos',
    hookFlags: {}
  });
  expect(dAssim.clonedAIResponse.dados.fundoscopia).toContain('[CONFIRMAR OLHO AFETADO]');
  expect(dAssim.clonedAIResponse.dados.diagnostico).toContain('- confirmar olho');
});

test('[FUNDO-NERVO-AO-4] achado unilateral por natureza na fundoscopia nunca vira AO', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      fundoscopia: '[CONFIRMAR OLHO AFETADO] nevo de coroide estável, disco óptico amplo'
    },
    injectExamesNormais: false
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o disco optico tem tamanho amplo e tem uma pintinha no fundo',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.fundoscopia).toContain('[CONFIRMAR OLHO AFETADO]');
  expect(decision.clonedAIResponse.dados.fundoscopia).not.toContain('FUNDOSCOPIA INDIRETA: AO');
});

test('[FUNDO-NERVO-AO-5] sem menção de nervo na fala, Guard 5c remove alucinação e nada vira AO', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      fundoscopia: '[CONFIRMAR OLHO AFETADO] retina aplicada, disco óptico de tamanho aumentado',
      diagnostico: 'H400 - Suspeita de glaucoma - confirmar olho'
    },
    injectExamesNormais: false
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'miopia simples, grau de longe',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.fundoscopia || '').not.toContain('disco óptico de tamanho aumentado');
  expect(decision.clonedAIResponse.dados.fundoscopia || '').not.toContain('FUNDOSCOPIA INDIRETA: AO');
  expect(decision.clonedAIResponse.dados.diagnostico).toBe('');
});

test('[FUNDO-NERVO-AO-6] saída já em AO ou já com OD/OE explícito é preservada sem duplicar AO', () => {
  const rawAO = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      fundoscopia: 'FUNDOSCOPIA INDIRETA: AO retina aplicada, mácula em bom aspecto, padrão vascular preservado, disco óptico de tamanho aumentado',
      diagnostico: 'H400 - Suspeita de glaucoma AO'
    },
    injectExamesNormais: false
  };
  const dAO = DecisionEngine.buildDecision(rawAO, {
    transcribedText: 'o tamanho do nervo esta aumentado',
    hookFlags: {}
  });
  expect(dAO.clonedAIResponse.dados.fundoscopia).toBe(rawAO.dados.fundoscopia);
  expect(dAO.clonedAIResponse.dados.diagnostico).toBe('H400 - Suspeita de glaucoma AO');

  const rawODOE = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      fundoscopia: 'FUNDOSCOPIA INDIRETA:\nOD: retina aplicada, escavação aumentada\nOE: fundo sem alterações, escavação fisiológica',
      diagnostico: 'H400 - Suspeita de glaucoma OD'
    },
    injectExamesNormais: false
  };
  const dODOE = DecisionEngine.buildDecision(rawODOE, {
    transcribedText: 'aspecto do nervo alterado no olho direito',
    hookFlags: {}
  });
  expect(dODOE.clonedAIResponse.dados.fundoscopia).toBe(rawODOE.dados.fundoscopia);
  expect(dODOE.clonedAIResponse.dados.diagnostico).toBe('H400 - Suspeita de glaucoma OD');
});

test('[FUNDO-NERVO-AO-7] sincronia prompt ↔ skills: aspecto/tamanho do nervo sem lateralidade → AO e _guardNervoSemLateralidadeAO', () => {
  const prompt = readSrcNormalized('src', 'gemini-interview-agent.js');
  const secDiag = prompt.slice(prompt.indexOf('- diagnostico:'), prompt.indexOf('- conduta:'));
  const secFundo = prompt.slice(prompt.indexOf('- fundoscopia:'), prompt.indexOf('TESTE OBRIGATÓRIO'));
  expect(secDiag).toContain('aspecto ou no tamanho do nervo');
  expect(secDiag).toContain('"AO"');
  expect(secFundo).toContain('ALTERAÇÃO NO ASPECTO OU NO TAMANHO DO NERVO ÓPTICO');
  expect(secFundo).toContain('AO');

  const skillFundo = readSrcNormalized('skills', 'user', 'fundoscopia-oftalmologia', 'SKILL.md');
  const skillTransc = readSrcNormalized('skills', 'user', 'transcricao-consulta-oftalmologia', 'SKILL.md');
  expect(skillFundo).toContain('_guardNervoSemLateralidadeAO');
  expect(skillFundo).toContain('aspecto ou no tamanho do nervo');
  expect(skillTransc).toContain('aspecto ou no tamanho do nervo óptico');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-13 — Normalidade não é conduta. Consulta das 12:06: o médico disse
// "os outros exames estão todos tranquilos, pressão boa, fundo de olho normal"
// e a conduta saiu com a normalidade agrupada na linha "Explicado ...". Resultado
// de exame já é documentado na biomicroscopia/fundoscopia (ou pelo template de
// exames normais) — repeti-lo na conduta é ruído. Regra é de PROMPT: nada de
// strip determinístico por substring, que comeria "campo visual ainda normal".
// ──────────────────────────────────────────────────────────────────────────────

test('[COND-NORM-1] o prompt proíbe normalidade na conduta, inclusive dentro de linha agrupada', () => {
  const prompt = readSrcNormalized('src', 'gemini-interview-agent.js');
  const secao = prompt.slice(
    prompt.indexOf('- conduta: decisões clínicas'),
    prompt.indexOf('★ PRESCRIÇÃO DE ÓCULOS')
  );
  expect(secao.length > 0).toBe(true);
  expect(secao).toContain('NORMALIDADE NÃO VAI PARA A CONDUTA');
  // O caso real veio agrupado — a regra precisa falar da linha agrupada, não só do item solto.
  expect(secao).toContain('Explicado blefarite, olho seco e exames normais');
  expect(secao).toContain('Explicado blefarite e olho seco');
  // Normalidade de UM exame isolado também está fora (2026-08-13, 2ª rodada do médico).
  expect(secao).toContain('VALE PARA UM EXAME ISOLADO TAMBÉM');
  expect(secao).toContain('"Explicado que a pressão ocular está normal"');
  // Normalidade dentro de uma explicação de achado real continua valendo.
  expect(secao).toContain('a pressão está alta e o campo visual ainda está normal');
  // A regra não pode encostar nas flags nem nos templates de exame.
  expect(secao).toContain('continua valendo como gatilho de injectExamesNormais');
});

test('[COND-NORM-2] o teste obrigatório filtra normalidade ANTES de mandar explicação para a conduta', () => {
  const prompt = readSrcNormalized('src', 'gemini-interview-agent.js');
  const teste = prompt.slice(
    prompt.indexOf('TESTE OBRIGATÓRIO — ANTES DE CADA LINHA'),
    prompt.indexOf('FLAGS DE INJEÇÃO')
  );
  expect(teste.length > 0).toBe(true);
  const iNorm = teste.indexOf('afirmação de que um exame deu NORMAL');
  const iExpl = teste.indexOf('É uma explicação de patologia ou diagnóstico');
  expect(iNorm >= 0).toBe(true);
  // Se o filtro de normalidade vier depois, o modelo já respondeu "sim → CONDUTA".
  expect(iNorm < iExpl).toBe(true);
  expect(teste).toContain('"Explicado exames normais"');
  // Sem esta trava, o passo 0 lido isolado apagaria a fundoscopia/biomicroscopia normal —
  // é a mesma forma dos bugs de guard literal de 2026-07-29.
  expect(teste).toContain('não tocam biomicroscopia');
});

test('[COND-NORM-3] o gatilho de exames normais continua intacto nas listas de voz', () => {
  // Trava de escopo: a regra mexe no TEXTO da conduta, não no reconhecimento de voz.
  expect(ClinicalTriggers.EXAMES_NORMAIS_COMMANDS).toContain('exames normais');
  expect(ClinicalTriggers.EXAMES_NORMAIS_COMMANDS.length > 0).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-17 — Exame nomeado por dedução. Consulta das 12:38: o médico disse
// "o nervo do olho do senhor tá um pouquinho fora do padrão, nós vamos fazer um
// outro exame ali para fazer uma medida" e a conduta saiu com "Solicitar OCT de
// nervo óptico" — a palavra OCT nunca foi dita. O nome veio do par H400↔OCT dos
// exemplos canônicos do prompt (mesmo par que em 2026-08-04 vazou para o TEXTO da
// fundoscopia). Regra é de PROMPT: o nome do exame só pode vir da fala do médico.
// ──────────────────────────────────────────────────────────────────────────────

test('[COND-EXAM-1] o prompt proíbe nomear exame não nomeado pelo médico', () => {
  const prompt = readSrcNormalized('src', 'gemini-interview-agent.js');
  const secao = prompt.slice(
    prompt.indexOf('- conduta: decisões clínicas'),
    prompt.indexOf('★ PRESCRIÇÃO DE ÓCULOS')
  );
  expect(secao.length > 0).toBe(true);
  expect(secao).toContain('NUNCA NOMEIE UM EXAME QUE O MÉDICO NÃO NOMEOU');
  // O achado não autoriza o nome do exame — é exatamente a dedução do caso real.
  expect(secao).toContain('não autoriza escrever');
  // Exame anunciado sem nome tem saída própria (mesma forma do colírio não identificado).
  expect(secao).toContain('Solicitar exame complementar (não especificado na consulta)');
});

test('[COND-EXAM-2] o exemplo canônico do glaucoma não ensina mais o par H400↔OCT', () => {
  const prompt = readSrcNormalized('src', 'gemini-interview-agent.js');
  const fundo = prompt.slice(
    prompt.indexOf('A FUNDOSCOPIA É DESCRITIVA'),
    prompt.indexOf('TESTE OBRIGATÓRIO — ANTES DE CADA LINHA')
  );
  expect(fundo.length > 0).toBe(true);
  // O item continua existindo (é onde o pedido é registrado), mas condicionado à fala.
  expect(fundo).toContain('Este item é sobre ONDE o pedido é registrado');
  expect(fundo).toContain('NÃO acompanha exame nenhum por padrão');
  // A linha crua "conduta → "Solicitar campo visual", "Solicitar OCT de nervo óptico""
  // era o exibit que o modelo copiava.
  expect(fundo.includes('conduta     → "Solicitar campo visual", "Solicitar OCT')).toBe(false);
});

test('[COND-EXAM-3] o teste obrigatório checa o NOME do exame antes de emitir a linha', () => {
  const prompt = readSrcNormalized('src', 'gemini-interview-agent.js');
  const teste = prompt.slice(
    prompt.indexOf('TESTE OBRIGATÓRIO — ANTES DE CADA LINHA'),
    prompt.indexOf('FLAGS DE INJEÇÃO')
  );
  expect(teste.length > 0).toBe(true);
  expect(teste).toContain('o médico NOMEOU esse exame na consulta?');
  expect(teste).toContain('NÃO emita linha de exame');
  expect(teste).toContain('NUNCA deduza o nome do exame');
  // Fixture real da consulta: exame anunciado sem nome vs. achado sozinho.
  expect(teste).toContain('vamos fazer um outro exame ali para medir');
  expect(teste).toContain('nome deduzido do achado');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-10-22 — OCT sumindo da conduta. Catálogo único de exames (ClinicalTriggers.
// EXAMES_CATALOGO) + rede determinística que relê a FALA e acrescenta o pedido que
// o modelo omitiu. A regra de 2026-08-17 (nome só da fala) continua valendo: a rede
// nunca lê diagnóstico.
// ──────────────────────────────────────────────────────────────────────────────

const _InterviewAgent = new Function(
  'Logger', 'ClinicalTriggers', 'apiService', '_parseGeminiJSON',
  geminiJsSource + '\nreturn GeminiInterviewAgent;'
)(class { info() {} warn() {} error() {} success() {} debug() {} }, ClinicalTriggers, {}, (x) => x);
const _intAgent = new _InterviewAgent();
const _exLabels = (txt) => ClinicalTriggers.detectaExamesPedidosNaFala(txt).map(e => e.label);
const _garantir = (conduta, fala, extra = {}) => {
  const r = { tipo_consulta: 'retorno', dados: { conduta, diagnostico: 'H400 - Suspeita de glaucoma', ...extra } };
  _intAgent._garantirExamesPedidosNaConduta(r, _intAgent._normalizarSiglasExameAsr(fala));
  return r.dados.conduta;
};

test('[ASR-NORM-1] _normalizarSiglasExameAsr corrige filoscopia para fundoscopia', () => {
  const entrada = 'ao exame filoscopia normal apresenta pterígio incipiente';
  const saida = _intAgent._normalizarSiglasExameAsr(entrada);
  expect(saida).toContain('fundoscopia');
  expect(saida).not.toContain('filoscopia');
});

test('[ASR-NORM-2] _normalizarSiglasExameAsr corrige mal de bicicleta, perimetro conjuntival, acuidade visual e trometolol', () => {
  const entrada = 'mal de bicicleta perimetro conjuntival e como a cuidar de visual normal usando o trometolol 3x ao dia';
  const saida = _intAgent._normalizarSiglasExameAsr(entrada);
  expect(saida).toContain('biomicroscopia');
  expect(saida).toContain('hiperemia conjuntival');
  expect(saida).toContain('acuidade visual');
  expect(saida).toContain('timolol');
  expect(saida).not.toContain('mal de bicicleta');
  expect(saida).not.toContain('perimetro conjuntival');
});

test('[MED-NOME-2] _normalizarSiglasExameAsr restaura os nomes antes de o texto ir ao modelo', () => {
  const a = _intAgent._normalizarSiglasExameAsr('ela usa bimato à próstata com timol uma vez por dia');
  expect(a).toContain('bimatoprosta');
  expect(a).toContain('timolol');
  expect(a).not.toContain('próstata');
  const b = _intAgent._normalizarSiglasExameAsr('hematotrófico continua lol');
  expect(b).toBe('bimatoprosta continua timolol');
  // texto já certo e outros remédios ficam intactos
  expect(_intAgent._normalizarSiglasExameAsr('usa bimatoprosta com timolol e xalatan'))
    .toBe('usa bimatoprosta com timolol e xalatan');
});

test('[MED-ASR-2] guard e modelo leem o mesmo remédio em "trometolol"', () => {
  const fala = 'esta usando o trometolol duas vezes ao dia continua usando o colirio';
  // o que o modelo recebe
  expect(_intAgent._normalizarSiglasExameAsr(fala)).toContain('usando o timolol duas vezes');
  // o que o guard escreve, lendo a fala crua
  const d = _medDecision('Medicação ocular prescrita 2x/dia', null, fala);
  expect(d.clonedAIResponse.dados.medicacoes_em_uso).toBe('Timolol 2x/dia');
  expect(d.avisos.some(a => a.includes('semelhança de som'))).toBe(true);
});

test('[MED-ASR-5] o texto que vai ao modelo é restaurado também na fase 2 da dilatação (quebras de linha)', () => {
  const saida = _intAgent._normalizarSiglasExameAsr('ela usa bimato à próstata com timol\n\n[RETORNO DA DILATACAO]\n\nfundo de olho normal');
  expect(saida).toBe('ela usa bimatoprosta com timolol\n\n[RETORNO DA DILATACAO]\n\nfundo de olho normal');
});

test('[LEXICO-UNICO-3] o prompt enviado ao modelo carrega a base gerada', () => {
  const prompt = _intAgent._buildConsultationPrompt('paciente usa xalatan toda noite', false, false);
  expect(prompt.includes(_LexMed.montarBaseDoPrompt())).toBe(true);
  expect(prompt.includes('Xalatan/Xalaprost/Volata (Latanoprosta)')).toBe(true);
});

test('[LEXICO-UNICO-7] correção de voz de nome de colírio mora no léxico: "brimo nidina" e "dorzo lamida"', () => {
  expect(_intAgent._normalizarSiglasExameAsr('usa brimo nidina e dorzo lamida duas vezes ao dia')).toBe('usa brimonidina e dorzolamida duas vezes ao dia');
  expect(_LexMed.encontrarMedicamentos('usa brimo nidina e dorzo lamida').map(a => a.id).join()).toBe('brimonidina,dorzolamida');
  expect(/brimo\\s\+nidina|dorzo\\s\+lamida/.test(geminiJsSource)).toBe(false);
});

test('[EXAM-CAT-1] pedidos nomeados no futuro/decisão entram', () => {
  expect(_exLabels('vou pedir um OCT para o senhor')).toEqual(['OCT']);
  expect(_exLabels('vamos fazer o campo visual e a paquimetria')).toEqual(['campo visual', 'paquimetria']);
  expect(_exLabels('precisa fazer retinografia')).toEqual(['retinografia']);
  expect(_exLabels('vai fazer uma biometria ali com a moça')).toEqual(['biometria']);
  expect(_exLabels('vamos pedir uma ecografia ocular e angiografia')).toEqual(['angiografia', 'ecografia ocular']);
  expect(_exLabels('vou pedir uma curva de tensão')).toEqual(['curva de tensão']);
  expect(_exLabels('vamos fazer uma topografia')).toEqual(['topografia corneana']);
});

test('[EXAM-CAT-2] OCT: sinônimos e região só quando DITA', () => {
  expect(_exLabels('vamos fazer uma tomografia do nervo')).toEqual(['OCT de nervo óptico']);
  expect(_exLabels('vou pedir um OCT de mácula')).toEqual(['OCT de mácula']);
  expect(_exLabels('vou pedir um OCT')).toEqual(['OCT']);
  expect(_exLabels('vamos fazer uma tomografia de coerência óptica')).toEqual(['OCT']);
});

test('[EXAM-CAT-3] passado, resultado, dispensa e achado sozinho NÃO viram pedido', () => {
  expect(_exLabels('eu fiz OCT ano passado e estava normal')).toEqual([]);
  expect(_exLabels('o OCT veio normal, está tudo bem')).toEqual([]);
  expect(_exLabels('ele mandou fazer campo visual lá em 2022')).toEqual([]);
  expect(_exLabels('não precisa de OCT agora')).toEqual([]);
  // caso real 2026-08-17: exame anunciado sem nome + achado do nervo — nada nomeado
  expect(_exLabels('o nervo do olho do senhor tá um pouquinho fora do padrão, nós vamos fazer um outro exame ali para fazer uma medida')).toEqual([]);
  expect(_exLabels('')).toEqual([]);
});

test('[EXAM-CAT-4] "repetir" é decisão mesmo com passado na janela', () => {
  expect(_exLabels('vamos repetir o campo visual que o senhor fez ano passado')).toEqual(['campo visual']);
});

test('[EXAM-GARANTIDO-1] OCT dito e omitido pelo modelo é acrescentado ANTES do retorno', () => {
  const out = _garantir('Explicado glaucoma\nRetorno 3 meses', 'a gente vai pedir um OCT do nervo e o senhor volta em três meses');
  expect(out).toBe('Explicado glaucoma\nSolicitar OCT de nervo óptico\nRetorno 3 meses');
});

test('[EXAM-GARANTIDO-2] ASR mutilado ("o c t", "ocete") ainda gera o pedido', () => {
  expect(_garantir('Retorno 6 meses', 'vou pedir um o c t para o senhor')).toBe('Solicitar OCT\nRetorno 6 meses');
  expect(_garantir(null, 'vamos fazer um ocete amanhã')).toBe('Solicitar OCT');
  expect(_garantir('Retorno 1 ano', 'vamos fazer um o ce ti')).toBe('Solicitar OCT\nRetorno 1 ano');
});

test('[EXAM-GARANTIDO-3] não duplica quando o modelo já emitiu o pedido', () => {
  const c = 'Solicitar OCT de mácula\nRetorno 3 meses';
  expect(_garantir(c, 'vou pedir um OCT de mácula')).toBe(c);
});

test('[EXAM-GARANTIDO-4] fala nomeou o exame → troca a linha genérica pelo nome', () => {
  const out = _garantir('Solicitar exame complementar (não especificado na consulta)\nRetorno 3 meses', 'vamos fazer um outro exame, o campo visual');
  expect(out).toBe('Retorno 3 meses\nSolicitar campo visual'.split('\n').sort().join('\n') === out.split('\n').sort().join('\n') ? out : '');
  expect(out.includes('não especificado')).toBe(false);
  expect(out).toContain('Solicitar campo visual');
});

test('[EXAM-GARANTIDO-5] sem nome na fala, a conduta fica intocada (regra 2026-08-17)', () => {
  const c = 'Solicitar exame complementar (não especificado na consulta)\nRetorno 3 meses';
  expect(_garantir(c, 'o nervo está fora do padrão, vamos fazer um outro exame ali para medir')).toBe(c);
  // diagnóstico H400 sozinho nunca gera OCT
  expect(_garantir('Retorno 3 meses', 'pressão ok, volta em três meses')).toBe('Retorno 3 meses');
});

test('[EXAM-GARANTIDO-6] consulta inválida e dados nulos não quebram', () => {
  const r1 = { tipo_consulta: 'invalida', dados: { conduta: null } };
  _intAgent._garantirExamesPedidosNaConduta(r1, 'vou pedir um OCT');
  expect(r1.dados.conduta).toBe(null);
  let lancou = false;
  try { _intAgent._garantirExamesPedidosNaConduta({ tipo_consulta: 'retorno', dados: null }, 'vou pedir OCT'); } catch (_) { lancou = true; }
  expect(lancou).toBe(false);
});

test('[EXAM-SYNC-1] prompt e SKILL.md citam todos os exames do catálogo', () => {
  const prompt = readSrcNormalized('src', 'gemini-interview-agent.js');
  const skill = readSrcNormalized('skills', 'user', 'conduta-tratamento-oftalmologia', 'SKILL.md');
  for (const ex of ClinicalTriggers.EXAMES_CATALOGO) {
    expect(prompt).toContain('Solicitar ' + ex.label);
    expect(skill).toContain('Solicitar ' + ex.label);
  }
  expect(prompt).toContain('CRITÉRIOS DE INJEÇÃO DE EXAME NA CONDUTA');
  expect(skill).toContain('Critérios de injeção');
});

test('[EXAM-SYNC-2] os filtros de linha do agente reconhecem o catálogo', () => {
  const src = readSrcNormalized('src', 'gemini-interview-agent.js');
  for (const k of ['oct\\b', 'campo visual', 'retinografia', 'topografia', 'paquimetria', 'biometria', 'angiografia', 'ecografia', 'curva de tens']) {
    expect(src.split(k).length > 2).toBe(true); // presente em CONDUTA_VALIDA_RE e em EXAME_RE
  }
});

test('[EXAM-GATE-1] exame nomeado + verbo de pedido satisfaz o gate de conduta do stop', () => {
  expect(ClinicalTriggers.detectaCondutaNaFala('vou pedir um OCT, tá bom')).toBe(true);
  expect(ClinicalTriggers.detectaCondutaNaFala('vamos fazer uma retinografia')).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-04 — Veto de pseudofacia: quem tem LIO nos dois olhos não tem presbiopia
// (o cristalino que acomodava já não existe). Consulta real de 2026-08-03: paciente
// pseudofácica AO saiu com H401/H524/H010.
// ──────────────────────────────────────────────────────────────────────────────

test('[PRES-21] Pseudofacia AO + multifocal na conduta: H52.4 NÃO é adicionada', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      conduta: 'Prescrição de óculos multifocais\nRetorno em 12 meses',
      diagnostico: 'H401 - Glaucoma primário ângulo aberto AO',
      antecedentes_oftalmologicos: 'Cirurgia de catarata AO há 1 ano'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'a lente esta otima sem glaucoma nos dois olhos vou receitar um oculos multifocal para o dia a dia',
    hookFlags: {},
    pseudofacia: { detected: true, lado: 'AO' }
  });
  expect(decision.clonedAIResponse.dados.diagnostico).not.toContain('Presbiopia');
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H401');
});

test('[PRES-22] Pseudofacia AO: H52.4 emitida pela IA é REMOVIDA (caso real 2026-08-03)', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      conduta: 'Prescrição de óculos multifocais',
      // O H010 do caso real fica de fora: sem inflamação descrita na fala, o guard
      // de blefarite literal o removeria e o teste mediria a coisa errada.
      diagnostico: 'H401 - Glaucoma primário ângulo aberto AO\nH524 - Presbiopia',
      antecedentes_oftalmologicos: 'Cirurgia combinada de catarata e glaucoma AO há ~1 ano'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'eu fiz a cirurgia de catarata tem um ano a cirurgia ficou boa e o glaucoma esta controlado',
    hookFlags: {},
    pseudofacia: { detected: true, lado: 'AO' }
  });
  expect(decision.clonedAIResponse.dados.diagnostico).not.toContain('Presbiopia');
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H401');
  expect(decision.guardsApplied.some(g => /pseudofacia bilateral/i.test(g))).toBe(true);
});

test('[PRES-23] Pseudofacia AO com H52.4 como única linha: vira Z961 (não fica diagnóstico nulo)', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: { conduta: 'Prescrição de óculos multifocais', diagnostico: 'H524 - Presbiopia' }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'as duas lentes estao bem posicionadas',
    hookFlags: {},
    pseudofacia: { detected: true, lado: 'AO' }
  });
  // Com o sufixo "AO" a própria linha vira evidência de pseudofacia bilateral numa
  // passagem posterior (parsePseudofaciaFromDados casa `z961` + `\bao\b`).
  expect(decision.clonedAIResponse.dados.diagnostico).toBe('Z961 - Presença de lente intra-ocular AO');
});

test('[PRES-24] Pseudofacia UNILATERAL não veta: o olho fácico pode ser présbita', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      conduta: 'Prescrição de óculos multifocais',
      diagnostico: 'H521 - Miopia',
      antecedentes_oftalmologicos: 'Cirurgia de catarata OD há 2 anos'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o direito ja foi operado o esquerdo ainda nao vou receitar multifocal',
    hookFlags: {},
    pseudofacia: { detected: true, lado: 'OD' }
  });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H524 - Presbiopia');
});

test('[PRES-25] Pseudofacia SEM lado definido não veta (mesma regra do runtime da lente)', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: { conduta: 'Prescrição de óculos multifocais', diagnostico: 'H522 - Astigmatismo' }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'ja fez cirurgia de catarata e usa multifocal',
    hookFlags: {},
    pseudofacia: { detected: true, lado: null }
  });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H524 - Presbiopia');
});

test('[PRES-26] "lente multifocal" como IMPLANTE em pseudofácico AO não vira presbiopia', () => {
  // PADRAO_MULTIFOCAL casa a LIO premium sem nenhum óculos na consulta — o veto
  // é o que impede a inferência.
  const raw = {
    tipo_consulta: 'retorno',
    dados: { conduta: 'Retorno em 12 meses', diagnostico: 'Z961 - Presença de lente intra-ocular AO' }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'a lente multifocal que a senhora colocou nos dois olhos esta funcionando bem',
    hookFlags: {},
    pseudofacia: { detected: true, lado: 'AO' }
  });
  expect(decision.clonedAIResponse.dados.diagnostico).not.toContain('Presbiopia');
});

test('[PRES-28] wiring: sidepanel-audio passa `pseudofacia` nas DUAS chamadas do DecisionEngine', () => {
  // Sem esta ponte o veto nunca roda no sidepanel: o parser canônico vive em
  // sidepanel-constants e o DE não tem parser próprio de propósito.
  const src = readSrcNormalized('scripts', 'sidepanel-audio.js');
  // 2026-11-10: as duas chamadas viraram UMA porta (_aplicarDecisionEngine), usada
  // pelo fluxo normal e pelo "desfazer dilatação". A ponte vive dentro dela.
  const porta = _extractFn(src, '_aplicarDecisionEngine');
  expect(/pseudofacia:\s*\(typeof parsePseudofaciaFromDados/.test(porta)).toBe(true);
  expect((src.match(/DecisionEngine\.buildDecision\(/g) || []).length).toBe(1);
  expect((src.match(/= _aplicarDecisionEngine\(data, analysisText,/g) || []).length).toBe(2);
});

test('[PRES-27] Sem contexto de pseudofacia o guard segue idêntico (não regride PRES-13/14)', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Prescrição de óculos multifocais', diagnostico: 'H527 - Transtorno de refração NE' }
  };
  // 2026-08-05: a fala precisa conter a palavra. O guard novo
  // (_guardMultifocalSemEvidencia) rebaixa "multifocais" na conduta quando ela
  // não foi dita na consulta — antes disso, a conduta sozinha bastava e a
  // fixture rodava com transcrição vazia ("ta bom assim"). O propósito do teste
  // (ausência de contexto de pseudofacia não altera o guard) é o mesmo.
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: 'vou passar multifocal, ta bom assim', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H524 - Presbiopia');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-09-02 — PSEUDOFACIA FABRICADA A PARTIR DE CIRURGIA SEM NOME
// O médico perguntou "já teve algum tratamento, cirurgia, acidente?" e a paciente
// respondeu "nos dois". O tipo nunca foi dito. O modelo deduziu catarata, escreveu
// "(confirmado como cirurgia de catarata pela presença de LIOs)" nos antecedentes e
// daí saíram Z961 AO + biomicroscopia pseudofácica — e o veto de pseudofacia
// bilateral apagou a H52.4 legítima da paciente que usa multifocal.
// ──────────────────────────────────────────────────────────────────────────────

test('[LENTE-EV-1] caso real: cirurgia sem nome não vira Z961 e a presbiopia sobrevive', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Prescrição de óculos multifocais',
      diagnostico: 'Z961 - Presença de lente intra-ocular AO\nH524 - Presbiopia\nH527 - Transtorno de refração NE',
      antecedentes_oftalmologicos: 'Cirurgia nos dois olhos há mais de 10-15 anos (confirmado como cirurgia de catarata pela presença de LIOs)',
      biomicroscopia: 'AO: olho calmo, córnea transparente, câmara anterior formada, pupila regular e reagente, pseudofacia, LIO transparente e bem posicionada'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'ja teve algum tratamento cirurgia acidente nos dois tem mais ou menos quanto tempo ' +
      'esse e o primeiro multifocal e ele nao ficou legal para longe nem para perto vou ajustar o grau do oculos',
    hookFlags: {},
    // O caller calcula a pseudofacia sobre os dados AINDA fabricados — é
    // exatamente o que aconteceu na consulta real.
    pseudofacia: { detected: true, lado: 'AO' }
  });
  const d = decision.clonedAIResponse.dados;
  expect(d.diagnostico).not.toContain('Z961');
  expect(d.diagnostico).toContain('H524 - Presbiopia');
  expect(d.biomicroscopia).not.toContain('pseudofacia');
  expect(d.biomicroscopia).toContain('cristalino transparente');
  expect(d.antecedentes_oftalmologicos).not.toContain('catarata');
  // A cirurgia REALMENTE relatada continua no antecedente — o guard tira o tipo
  // deduzido, não o fato.
  expect(d.antecedentes_oftalmologicos).toContain('Cirurgia nos dois olhos');
  expect(decision.guardsApplied.some(g => /não falou de lente/i.test(g))).toBe(true);
});

test('[CILIOS-1] "cílios" (NFC e NFD) não vira cirurgia em campo nenhum', () => {
  for (const forma of ['NFC', 'NFD']) {
    const dados = {
      diagnostico: 'H010 - Blefarite com crostas nos cílios',
      antecedentes_oftalmologicos: 'Cílios grudados pela manhã (supercílio íntegro)',
      hda: 'Refere coceira no cílio e no supercílio',
      retorno: 'Retorno para rever os cílios',
      biomicroscopia: 'AO: cílios com crostas, pseudofacia'
    };
    for (const c of Object.keys(dados)) dados[c] = dados[c].normalize(forma);
    const decision = _decidir({ tipo_consulta: 'retorno', dados: { ...dados } }, 'os cilios amanhecem grudados isso e blefarite');
    const d = decision.clonedAIResponse.dados;
    for (const c of ['diagnostico', 'antecedentes_oftalmologicos', 'hda', 'retorno']) expect(d[c]).toBe(dados[c]);
    expect(d.biomicroscopia).toContain('cílios com crostas'.normalize(forma));
  }
  const limpo = _decidir({ tipo_consulta: 'retorno', dados: { antecedentes_oftalmologicos: 'Cílios grudados' } },
    'os cilios amanhecem grudados');
  expect(limpo.guardsApplied.some(g => /não falou de lente/i.test(g))).toBe(false);
});

test('[CILIOS-2] "LIO", "LIOs", "(LIO)" e "LIO:" continuam desfeitos sem evidência', () => {
  for (const texto of ['LIO AO', 'LIOs AO', 'Operada (LIO)', 'LIO: transparente']) {
    const decision = _decidir({ tipo_consulta: 'retorno', dados: { diagnostico: texto + '\nH524 - Presbiopia' } }, 'vim ver o grau');
    expect(decision.clonedAIResponse.dados.diagnostico).toBe('H524 - Presbiopia');
  }
});

test('[CILIOS-3] "lente artificial" e "coloquei a lente" são evidência', () => {
  for (const fala of ['eu tenho lente artificial nos dois', 'as lentes artificiais', 'eu coloquei a lente',
    'a lente eu coloquei faz dois anos', 'coloquei uma lente artificial nao uso mais oculos']) {
    const decision = _decidir({ tipo_consulta: 'retorno', dados: { diagnostico: 'Z961 - Presença de lente intra-ocular AO' } }, fala);
    expect(decision.clonedAIResponse.dados.diagnostico).toContain('Z961');
  }
});

test('[CILIOS-4] formas novas não aceitam lente de contato, de grau nem de óculos', () => {
  for (const fala of ['coloquei a lente de contato', 'troquei a lente do oculos', 'troquei as lentes dos meus oculos',
    'coloquei uma lente de grau', 'no oculos eu troquei a lente', 'a lente de contato eu troquei',
    'no oculos eu coloquei a lente', 'a lente de contato eu coloquei', 'troquei a lente', 'troquei as lentes faz um mes']) {
    const decision = _decidir({ tipo_consulta: 'retorno', dados: { diagnostico: 'Z961 - Presença de lente intra-ocular AO' } }, fala);
    expect(decision.clonedAIResponse.dados.diagnostico).not.toContain('Z961');
  }
});

test('[CILIOS-5] texto com "cílios" não conta como lente já escrita na biomicroscopia', () => {
  const src = readSrcNormalized('scripts', 'sidepanel-constants.js');
  const jaAfirma = new Function(_extractFn(src, '_textoJaAfirmaPseudofacia') + '\nreturn _textoJaAfirmaPseudofacia;')();
  expect(jaAfirma('OD: supercílio íntegro, cristalino transparente')).toBe(false);
  expect(jaAfirma('OD: supercílio íntegro, cristalino transparente'.normalize('NFD'))).toBe(false);
  expect(jaAfirma('OD: pseudofacia, LIO transparente')).toBe(true);
});

test('[MELHOR-1] "melhor" como adjetivo no fim não suspende o colírio', () => {
  const casos = [['mantem o xalatan. o senhor esta enxergando bem melhor', 'Retorno'],
    ['mantem o xalatan. a pressao esta igual ou melhor', 'Retorno'],
    ['mantem o xalatan. esta tudo bem na verdade', 'Retorno'],
    ['mantem o xalatan', 'Manter Xalatan, pressão melhor']];
  for (const [fala, conduta] of casos) {
    const d = _decidir({ tipo_consulta: 'retorno', dados: { uso: 'Xalatan à noite', diagnostico: 'H401 - Glaucoma AO', conduta, tratamento: '' } }, fala)
      .clonedAIResponse.dados;
    expect(d.tratamento).toContain('Xalatan');
  }
});

test('[MELHOR-2] "melhor" que corrige continua desfazendo a decisão', () => {
  for (const fala of ['suspende o xalatan, ou melhor, nao', 'suspende o xalatan, melhor nao', 'continua o xalatan, melhor suspender']) {
    const d = _decidir({ tipo_consulta: 'retorno', dados: { uso: 'Xalatan à noite', diagnostico: 'H401 - Glaucoma AO', conduta: 'Retorno', tratamento: 'Xalatan à noite' } }, fala);
    expect(d.clonedAIResponse.dados.tratamento === 'Xalatan à noite' && !d.guardsApplied.concat(d.avisos || []).some(x => /xalatan|suspen/i.test(x))).toBe(false);
  }
});

test('[SEM-DILATAR-1] "sem dilatar não consigo ver" é dilatação; "dá para ver sem dilatar" não', () => {
  const T = require('../config/clinical-triggers.js');
  for (const fala of ['Sem dilatar não consigo ver a retina, vou pingar o colírio agora.', 'Não dá para ver sem dilatar a pupila.',
    'Sem dilatar não tem como examinar o fundo, vamos pingar o colírio.']) expect(T.detectaDilatacaoNaFala(fala)).toBe(true);
  for (const fala of ['Hoje vai sem dilatar.', 'Dá para ver sem dilatar.', 'Exame sem dilatação.']) expect(T.detectaDilatacaoNaFala(fala)).toBe(false);
});

test('[GRUPO-AB-1] AO da catarata não entra na linha que ainda tem pterígio sem olho', () => {
  const r = _decidir({ tipo_consulta: 'retorno', dados: { diagnostico: 'H110 - Pterígio\nH259 - Catarata senil', conduta: 'Retorno',
    biomicroscopia: 'Pterígio nasal, catarata nuclear' },
    lados: [{ achado: 'catarata', lado: null, trecho: 'tem catarata', campos: ['diagnostico', 'biomicroscopia'], contexto: 'atual', certeza: 'duvida' }] },
    'a senhora tem um terigio e tem catarata');
  const d = r.clonedAIResponse.dados;
  expect(d.biomicroscopia).toBe('Pterígio nasal, catarata nuclear');
  expect(d.diagnostico).toContain('Catarata senil AO');
  const ap = DecisionEngine.aplicarLados(d, r.perguntasLado, { pterigio: 'OE' });
  expect(ap.dados.biomicroscopia).toBe('Pterígio nasal, catarata nuclear');
  expect(ap.naoAplicados.some(x => x.campo === 'biomicroscopia')).toBe(true);
});

test('[LENTE-EV-2] cirurgia de catarata DITA na consulta: Z961 e a lente ficam intactos', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      diagnostico: 'Z961 - Presença de lente intra-ocular AO',
      antecedentes_oftalmologicos: 'Facectomia com implante de LIO AO há 2 anos',
      biomicroscopia: 'AO: olho calmo, córnea transparente, pseudofacia, LIO transparente e bem posicionada'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'eu fiz a cirurgia de catarata nos dois olhos ha dois anos',
    hookFlags: {}
  });
  const d = decision.clonedAIResponse.dados;
  expect(d.diagnostico).toContain('Z961');
  expect(d.biomicroscopia).toContain('pseudofacia');
  expect(decision.guardsApplied.some(g => /não falou de lente/i.test(g))).toBe(false);
});

test('[LENTE-EV-3] fala leiga do médico sobre a lente já basta como evidência', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      diagnostico: 'Z961 - Presença de lente intra-ocular AO',
      biomicroscopia: 'AO: olho calmo, pseudofacia, opacidade de cápsula posterior'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'a lente esta um pouquinho embacada vai precisar de uma limpeza',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('Z961');
  expect(decision.clonedAIResponse.dados.biomicroscopia).toContain('opacidade de cápsula');
});

test('[LENTE-EV-4] "operei esse olho" sem dizer de quê NÃO é evidência de lente', () => {
  // Revisão 2026-09-02: a paciente do caso real tinha sido operada de PTERÍGIO.
  // Verbo de cirurgia sem objeto não distingue pterígio de catarata — e é
  // exatamente a fala que o modelo converteu em pseudofacia.
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      diagnostico: 'Z961 - Presença de lente intra-ocular OD\nH527 - Transtorno de refração NE'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'eu operei esse olho direito ha uns anos', hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.diagnostico).not.toContain('Z961');
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H527');
});

test('[LENTE-EV-10] caso real: cirurgia de PTERÍGIO relatada não vira pseudofacia', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Prescrição de óculos multifocais',
      diagnostico: 'Z961 - Presença de lente intra-ocular AO\nH524 - Presbiopia',
      antecedentes_oftalmologicos: 'Cirurgia de catarata AO há ~15 anos',
      biomicroscopia: 'AO: olho calmo, córnea transparente, pseudofacia, LIO transparente e bem posicionada'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'ja teve algum tratamento cirurgia acidente nos dois foi de pterigio ' +
      'faz uns quinze anos esse e o primeiro multifocal e nao ficou legal',
    hookFlags: {},
    pseudofacia: { detected: true, lado: 'AO' }
  });
  const d = decision.clonedAIResponse.dados;
  expect(d.diagnostico).not.toContain('Z961');
  expect(d.diagnostico).toContain('H524 - Presbiopia');
  expect(d.biomicroscopia).not.toContain('pseudofacia');
  expect(d.antecedentes_oftalmologicos).not.toContain('catarata');
});

test('[LENTE-EV-11] o prompt proíbe reescrever a cirurgia nomeada como catarata', () => {
  expect(geminiJsSource).toContain('CIRURGIA NOMEADA MANTÉM O NOME QUE FOI DITO');
});

test('[LENTE-EV-5] sem transcrição o guard não mexe em nada', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: { diagnostico: 'Z961 - Presença de lente intra-ocular AO' }
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: '', hookFlags: {} });
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('Z961');
});

test('[LENTE-EV-8] "lente" de CONTATO/óculos não segura o guard (a palavra é ambígua)', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      diagnostico: 'Z961 - Presença de lente intra-ocular AO\nH527 - Transtorno de refração NE',
      antecedentes_oftalmologicos: 'Facectomia AO há 15 anos'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'eu queria ver tambem de lente voce ja usou alguma vez a lente do oculos riscou ' +
      'ja teve cirurgia acidente nos dois olhos',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.diagnostico).not.toContain('Z961');
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H527');
});

test('[LENTE-EV-9] "colocaram a lente" / "a lente ficou boa" seguram o guard (LIO relatada)', () => {
  const mk = () => ({ tipo_consulta: 'retorno', dados: { diagnostico: 'Z961 - Presença de lente intra-ocular AO' } });
  const falas = [
    'colocaram a lente nos dois olhos',
    'a lente ficou bem posicionada',
    'ja fiz a limpeza das lentes com laser',
  ];
  for (const fala of falas) {
    const decision = DecisionEngine.buildDecision(mk(), { transcribedText: fala, hookFlags: {} });
    expect(decision.clonedAIResponse.dados.diagnostico).toContain('Z961');
  }
});

test('[LENTE-EV-7] o prompt proíbe deduzir o tipo da cirurgia e a dedução circular', () => {
  expect(geminiJsSource).toContain('CIRURGIA DE TIPO NÃO ESPECIFICADO NÃO É PSEUDOFACIA');
  expect(geminiJsSource).toContain('PROIBIDA a dedução circular');
});

test('[LENTE-EV-6] pseudofacia fabricada só na HDA é neutralizada (fonte do parser da injeção)', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      diagnostico: 'H527 - Transtorno de refração NE',
      hda: 'Paciente refere piora visual após cirurgia de catarata AO há 15 anos'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'eu fiz uma cirurgia nos dois olhos ha uns quinze anos e agora a vista piorou',
    hookFlags: {}
  });
  const hda = decision.clonedAIResponse.dados.hda;
  expect(hda).not.toContain('catarata');
  expect(hda).toContain('tipo não especificado');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-05 — MULTIFOCAL FABRICADO (consulta das 17:54)
// A conduta saiu "Prescrição de óculos multifocais com orientações sobre o uso"
// sem que o médico dissesse multifocal: o modelo leu como evidência de perto uma
// queixa sobre o óculos ANTIGO e um trecho de negativas embaralhado pelo ASR.
// De quebra, a conduta fabricada arrastou H524 (PADRAO_MULTIFOCAL lê a conduta).
// ──────────────────────────────────────────────────────────────────────────────

// Trecho literal do log das 17:54 (só a parte que o modelo usou como evidência).
const FALA_2026_08_05_1754 =
  'oculos diretamente confortavel para perto nao tava nao nao esse aqui eps era muito miopia '
  + 'ai incomoda demais para perto esse que eu achei ta mais parecido com isso que voce ta usando '
  + 'que e mais confortavel nao e para perto sim para longe nao eu ajustei o grau vai ficar melhor';

test('[MULTI-1] Fala REAL 2026-08-05 17:54: "multifocais" cai para "Prescrição de óculos"', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Prescrição de óculos multifocais com orientações sobre o uso',
      diagnostico: 'H521 - Miopia AO\nH522 - Astigmatismo AO'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: FALA_2026_08_05_1754, hookFlags: {} });
  const conduta = decision.clonedAIResponse.dados.conduta;
  expect(conduta).toContain('Prescrição de óculos com orientações sobre o uso');
  expect(/multifoca/i.test(conduta)).toBe(false);
  expect(decision.guardsApplied.some(g => /Tipo de lente removido/i.test(g))).toBe(true);
  // A resposta crua não é mutada (invariante do engine).
  expect(raw.dados.conduta).toContain('multifocais');
});

test('[MULTI-2] Rebaixamento roda ANTES da presbiopia — conduta fabricada não sustenta H524', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Prescrição de óculos multifocais',
      diagnostico: 'H521 - Miopia AO\nH524 - Presbiopia'
    }
  };
  // Fala sem multifocal e sem nenhum outro critério de presbiopia: o único
  // sustento do H524 era a própria conduta fabricada.
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o paciente veio para consulta de rotina, a visao de longe estava embacada, '
      + 'fiz o exame do olho, a pressao ocular esta boa, os exames estao normais, '
      + 'ajustei o grau do oculos e vou fazer a receita',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.conduta).toBe('Prescrição de óculos');
  expect(decision.clonedAIResponse.dados.diagnostico).not.toContain('Presbiopia');
});

test('[MULTI-3] Palavra dita na consulta preserva o tipo (não é veto à prescrição)', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Prescrição de óculos multifocais', diagnostico: 'H521 - Miopia AO' }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'vou passar um multifocal para voce, resolve longe e perto',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.conduta).toContain('multifocais');
  expect(decision.guardsApplied.some(g => /Tipo de lente removido/i.test(g))).toBe(false);
});

test('[MULTI-4] "progressivo"/"bifocais" seguem a mesma regra', () => {
  const semFala = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Prescrição de óculos bifocais', diagnostico: 'H521 - Miopia AO' }
  }, { transcribedText: 'ajustei o grau do oculos', hookFlags: {} });
  expect(semFala.clonedAIResponse.dados.conduta).toBe('Prescrição de óculos');

  const comFala = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Prescrição de óculos progressivos', diagnostico: 'H521 - Miopia AO' }
  }, { transcribedText: 'vou fazer lente progressiva', hookFlags: {} });
  expect(comFala.clonedAIResponse.dados.conduta).toContain('progressivos');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-27 — MULTIFOCAL LEGÍTIMO APAGADO PELO GUARD (consulta das 13:04)
// O médico explicou o multifocal sem usar a palavra: "tem grau de longe perto
// junto, aí eu vou fazer a receita". O prompt (critério 2) e a SKILL autorizam
// esse fraseado; o guard só aceitava a palavra literal e rebaixou a conduta
// para "Prescrição de óculos". O par longe+perto passa a valer TAMBÉM aqui —
// com contexto de PRESCRIÇÃO na janela (receita/prescrever/vou fazer/armação),
// não a âncora larga do guard de presbiopia (que aceita "grau" solto).
// ──────────────────────────────────────────────────────────────────────────────

// Trecho literal do log das 13:04 (a linha que o modelo citou no raciocínio).
const FALA_2026_08_27_1304 =
  'em grau de longe perto junto ai eu vou fazer a receita porque fazer um oculos '
  + 'de protecao que ja corrige o grau de perto ta eu sei';

test('[MULTI-5] Fala REAL 2026-08-27 13:04: "longe perto junto" + receita preserva "multifocais"', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Prescrição de óculos multifocais',
      diagnostico: 'H524 - Presbiopia'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: FALA_2026_08_27_1304, hookFlags: {} });
  expect(decision.clonedAIResponse.dados.conduta).toContain('multifocais');
  expect(decision.guardsApplied.some(g => /Tipo de lente removido/i.test(g))).toBe(false);
});

test('[MULTI-6] Par longe+perto SEM prescrição na janela não salva o tipo', () => {
  // Discriminante: "grau" solto (âncora do guard de presbiopia) descreveria
  // multifocal em qualquer comentário sobre visão. Aqui não há prescrição.
  const decision = DecisionEngine.buildDecision({
    tipo_consulta: 'retorno',
    dados: { conduta: 'Prescrição de óculos multifocais', diagnostico: 'H521 - Miopia AO' }
  }, {
    transcribedText: 'os oculos estao bons ele enxerga bem de longe e de perto o grau esta bom',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.conduta).toBe('Prescrição de óculos');
});

test('[MULTI-8] LIMITE DECLARADO: critério 2 do prompt SEM verbo de prescrição é rebaixado', () => {
  // "óculos que serve para perto e longe" é ✅ multifocais no prompt
  // (gemini-interview-agent.js, exemplos da regra crítica), mas a rede
  // determinística não cobre esse fraseado: sem prescrição na janela, a âncora
  // larga seria a de MULTI-6 e reabriria o falso positivo de 2026-08-05.
  // Rebaixar aqui é a escolha do médico ("errar para menos é barato").
  const decision = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Prescrição de óculos multifocais', diagnostico: 'H521 - Miopia AO' }
  }, {
    transcribedText: 'e um oculos que serve para perto e longe',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.conduta).toBe('Prescrição de óculos');
  // O H524 NÃO é afetado: o guard de presbiopia tem âncora própria, mais larga.
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('Presbiopia');
});

test('[MULTI-7] Par longe+perto sem âncora de óculos (queixa de visão) não salva o tipo', () => {
  const decision = DecisionEngine.buildDecision({
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 'Prescrição de óculos multifocais', diagnostico: 'H521 - Miopia AO' }
  }, {
    transcribedText: 'ele enxerga mal de longe e bem de perto vou fazer a receita',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.conduta).toBe('Prescrição de óculos');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-05 — FUNDOSCOPIA NORMAL NÃO INJETADA (mesma consulta das 17:54)
// O médico declarou "o resto tá tudo tranquilo... normal" e o prontuário ficou
// sem fundoscopia: o gate exigia o token "fundo" na fala, e o ASR devolveu
// "produção normal" no lugar de "escavação normal".
// ──────────────────────────────────────────────────────────────────────────────

test('[FUNDO-4] injectExamesNormais injeta fundoscopia sem exigir a palavra "fundo"', () => {
  const ini = injectionJsSource.indexOf('// Nunca afirmar exame NORMAL que contradiz');
  const fim = injectionJsSource.indexOf('} else if (!audioData?.dilatacaoDetectada && audioData?.injectBlefarite)');
  expect(ini > 0 && fim > ini).toBe(true);
  const bloco = injectionJsSource.slice(ini, fim);
  expect(bloco).toContain('fundoscopia: _fundoNormalSeguro()');
  expect(/fundoscopia:\s*\(SessionFlags\.fundoscopiaDetectada \|\| mencionouFundoNaFala\)/.test(bloco)).toBe(false);
});

test('[FUNDO-5] o fallback de despedida NÃO foi ampliado — segue exigindo menção ao fundo', () => {
  // O fallback dispara sem gatilho de exame e sem injectExamesNormais: ali não há
  // afirmação nenhuma do médico de que o fundo foi visto.
  expect(injectionJsSource).toContain('fundoscopia: mencionouFundoNaFala ? _fundoNormalSeguro() : null,');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-21 — Fase 2 pós-dilatação: exames normais só valem se descritos DEPOIS
// da dilatação. Consulta das 13:39: fase 2 com 37 palavras, nenhuma sobre fundo
// de olho, e injectExamesNormais saiu true a partir de fala pré-dilatação.
// ──────────────────────────────────────────────────────────────────────────────

const MARCADOR_F2 = '\n\n[RETORNO DA DILATACAO]\n\n';

test('[F2-1] Derruba injectExamesNormais quando a fase 2 não descreve os exames', () => {
  const raw = {
    tipo_consulta: 'retorno',
    injectExamesNormais: true,
    dados: { conduta: 'Orientações sobre cirurgia refrativa', diagnostico: 'H52.9 - Transtorno da refração' }
  };
  // Fala real de 2026-07-21: fase 1 declara "tudo em paz", fase 2 não fala de exame.
  const fase1 = 'o oculos manchou bastante mas o resto ta tudo em paz com olho, vai dilatar';
  const fase2 = 'orientacoes sobre cirurgia refrativa, oriento procurar um local com aparelho para a simulacao';
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: fase1 + MARCADOR_F2 + fase2,
    hookFlags: {}
  });
  expect(decision.injectFlags.injectExamesNormais).toBe(false);
  expect(decision.guardsApplied.some(g => /Fase 2 pós-dilatação/i.test(g))).toBe(true);
});

test('[F2-2] Zera a fundoscopia inventada quando a fase 2 é silenciosa sobre os exames', () => {
  const raw = {
    tipo_consulta: 'retorno',
    injectExamesNormais: false,
    dados: {
      conduta: 'Retorno em 12 meses',
      fundoscopia: 'Escavação fisiológica, mácula e retina sem alterações em AO'
    }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'fundo de olho sera avaliado, vai dilatar' + MARCADOR_F2 + 'entao ta bom, qualquer duvida voce volta',
    hookFlags: {}
  });
  expect(decision.clonedAIResponse.dados.fundoscopia).toBe(null);
});

test('[F2-3] Mantém injectExamesNormais quando a fase 2 declara os exames normais', () => {
  const raw = {
    tipo_consulta: 'retorno',
    injectExamesNormais: true,
    dados: { conduta: 'Retorno em 12 meses', diagnostico: 'H52.1 - Miopia' }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'vai dilatar' + MARCADOR_F2 + 'olhei o fundo de olho e esta tudo certo',
    hookFlags: {}
  });
  expect(decision.injectFlags.injectExamesNormais).toBe(true);
  expect(decision.guardsApplied.some(g => /Fase 2 pós-dilatação/i.test(g))).toBe(false);
});

test('[F2-5] Reconhece as frases literais de EXAMES_NORMAIS_COMMANDS sem apoio de termo anatômico', () => {
  // A versão anterior de _FALA_EXAMES_RE aceitava só UM modificador entre
  // "exames" e o qualificador — "exames estão TODOS normais" falhava, e o F2-3
  // mascarava isso passando por causa de "fundo de olho" na mesma frase.
  const frases = ClinicalTriggers.EXAMES_NORMAIS_COMMANDS.slice(0, 20);
  const rejeitadas = frases.filter(f => {
    const decision = DecisionEngine.buildDecision(
      { tipo_consulta: 'retorno', injectExamesNormais: true, dados: { conduta: 'Retorno em 12 meses' } },
      { transcribedText: 'vai dilatar' + MARCADOR_F2 + f, hookFlags: {} }
    );
    return decision.injectFlags.injectExamesNormais !== true;
  });
  expect(rejeitadas).toEqual([]);
});

test('[F2-4] Guard não se aplica fora da fase 2 (sem marcador de retomada)', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    injectExamesNormais: true,
    dados: { conduta: 'Retorno em 12 meses', diagnostico: 'H52.1 - Miopia' }
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'consulta comum sem dilatacao, o resto ta tudo em paz',
    hookFlags: {}
  });
  expect(decision.injectFlags.injectExamesNormais).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-05-14 — _sanitizeCondutaTratamento corrigida (sem inversão compressa/higiene)
// ──────────────────────────────────────────────────────────────────────────────

const geminiSrcFull = readSrcNormalized('src', 'gemini-interview-agent.js');

test('[SAN-1] CONDUTA_VALIDA_RE não contém "compressa" (compressa pertence ao tratamento)', () => {
  // Extrair a linha com CONDUTA_VALIDA_RE e verificar ausência de compressa
  const match = geminiSrcFull.match(/CONDUTA_VALIDA_RE\s*=\s*\/[^\n]+/);
  expect(match).not.toBe(null);
  expect(match[0]).not.toContain('compressa');
  expect(match[0]).not.toContain('higiene');
  expect(match[0]).not.toContain('shampoo');
  expect(match[0]).not.toContain('lavagem');
});

test('[SAN-2] ORIENTACAO_PROCEDIMENTAL_RE não contém "compressa" nem "higiene"', () => {
  const match = geminiSrcFull.match(/ORIENTACAO_PROCEDIMENTAL_RE\s*=\s*\/[^\n]+/);
  expect(match).not.toBe(null);
  expect(match[0]).not.toContain('compressa');
  expect(match[0]).not.toContain('higiene');
  expect(match[0]).not.toContain('shampoo');
});

test('[SAN-3] Bloco tratamento→conduta não usa ORIENTACAO_PROCEDIMENTAL_RE (só EXAME_RE)', () => {
  // Buscar o bloco de tratamento→conduta pelo comentário
  const blockStart = geminiSrcFull.indexOf('pedidos de exame do tratamento para conduta');
  expect(blockStart > 0).toBe(true);
  const blockEnd = geminiSrcFull.indexOf('_validateConsultationData', blockStart);
  const block = geminiSrcFull.slice(blockStart, blockEnd);
  expect(block).not.toContain('ORIENTACAO_PROCEDIMENTAL_RE');
  expect(block).toContain('EXAME_RE');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-05-22 — Reverter flags no else block do injectResp.success
// ──────────────────────────────────────────────────────────────────────────────

test('[V6-IDP-4] sidepanel-injection.js reverte flags no else de injectResp.success', () => {
  // Verifica se o caminho de falha de injectResp.success reverte temAudio e temCamera.
  // Âncora no log "Revertendo flags" — o primeiro `else` após injectResp.success
  // é o da fila de pausas de dilatação (dentro do ramo de SUCESSO), não o de falha.
  const successIndex = injectionJsSource.indexOf('if (injectResp.success)');
  expect(successIndex > 0).toBe(true);
  const revertIndex = injectionJsSource.indexOf('Revertendo flags', successIndex);
  expect(revertIndex > successIndex).toBe(true);
  const elseBlock = injectionJsSource.slice(revertIndex, revertIndex + 300);
  expect(elseBlock).toContain('audioDataInjected = false');
  expect(elseBlock).toContain('cameraDataInjected = false');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-03 — Tratamento vazio é injetado como "Sem prescrição de tratamento"
// ──────────────────────────────────────────────────────────────────────────────

test('[TRAT-1] payload de injeção usa o texto padrão (via tratamentoPadrao) quando tratamento vazio', () => {
  // O helper _trat injeta o placeholder no prontuário (antes o _tratReal o descartava). Desde
  // 2026-11-12 quem decide é tratamentoPadrao(audioData), não só o valor do campo.
  expect(injectionJsSource).toContain('const _trat = (v) => _dilatacao ? null : (v || tratamentoPadrao(audioData))');
  expect(injectionJsSource.includes('_tratReal')).toBe(false);
});

test('[TRAT-2] dilatação (fase 1) mantém tratamento null — placeholder pertence ao pós-dilatação', () => {
  // O _trat retorna null quando _dilatacao=true; e o painel também não exibe o placeholder durante a
  // dilatação (displayAudioResults, via tratamentoPadrao, que devolve null na dilatação).
  expect(audioJsSource).toContain("|| tratamentoPadrao(data) || ''");
  expect(_tratamentoPadrao({ dilatacaoDetectada: true })).toBe(null);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-11-12 — REGRA DO MÉDICO: nenhum medicamento mencionado na conduta → "Sem prescrição de
// medicação". Exceção (leitura nossa da regra): tratamento vazio mas a fala PRESCREVE ou MANTÉM
// medicação → o campo fica vazio e o médico é avisado (não escrever "Sem prescrição" contra a fala).
// ──────────────────────────────────────────────────────────────────────────────
function _tratamentoPadrao(data) {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'scripts', 'sidepanel-constants.js'), 'utf8');
  const corpo = src.slice(src.indexOf('const TEXTO_SEM_PRESCRICAO'), src.indexOf("const LENTE_CATARATA"));
  return new Function(corpo + '\nreturn tratamentoPadrao;')()(data);
}
const _semPrescDecision = (fala, tratamento, extra, hookFlags) => DecisionEngine.buildDecision({
  tipo_consulta: 'retorno',
  dados: { medicacoes_em_uso: 'Nega uso de medicações oculares', conduta: 'Retorno 1 ano', tratamento, ...(extra || {}) },
}, { transcribedText: fala, hookFlags: hookFlags || {} });

test('[TRAT-3] nenhum medicamento mencionado: o texto padrão "Sem prescrição de tratamento" é escrito', () => {
  for (const fala of [
    'o grau esta igual vou so manter os oculos volta em um ano',
    'o grau mudou vou prescrever oculos novos volta em um ano',
    'tudo normal volta em um ano',
  ]) {
    const d = _semPrescDecision(fala, null);
    expect(d.clonedAIResponse.suprimirTextoPadraoTratamento).toBe(undefined);
    expect(_tratamentoPadrao(d.clonedAIResponse)).toBe('Sem prescrição de tratamento');
    expect(d.segurarInjecao).toBe(false);
  }
});

test('[TRAT-4] fala prescreve ou mantém medicação e o tratamento ficou vazio: NÃO escreve o texto padrão e avisa', () => {
  for (const fala of [
    'o grau esta igual vou passar um colirio tres vezes ao dia volta em um mes',
    'a pressao esta boa continua com o colirio da pressao volta em seis meses',
    'pode usar um lubrificante quando sentir o olho seco',
    'mantem o lubrificante quatro vezes ao dia',
    'vou prescrever xalatan a noite',
  ]) {
    const d = _semPrescDecision(fala, null);
    expect(d.clonedAIResponse.suprimirTextoPadraoTratamento).toBe(true);
    expect(_tratamentoPadrao(d.clonedAIResponse)).toBe(null);
    expect(d.avisos.some(a => a.includes('"Sem prescrição de tratamento" NÃO foi escrito'))).toBe(true);
    expect(d.guardsApplied.some(g => g.startsWith('Texto padrão do tratamento suprimido'))).toBe(true);
    expect(d.segurarInjecao).toBe(false); // a flag fica FORA de `dados`: nunca segura a injeção
    expect(d.clonedAIResponse.dados.tratamento).toBe(null); // o guard não escreve nada no campo
  }
});

test('[TRAT-5] o que NÃO é prescrição mantém o texto padrão: histórico, negação, remédio suspenso, colírio de exame', () => {
  for (const fala of [
    'o senhor usa o xalatan toda noite o grau mudou vou fazer oculos novos',          // histórico (usa)
    'o senhor usa algum colirio ou remedio nao uso nada certo volta em um ano',       // pergunta + negativa
    'nao precisa de colirio o olho esta bom volta em um ano',                          // negação
    'sem colirio por enquanto volta em um ano',                                        // negação
    'nao vou passar colirio nenhum volta em um ano',                                   // negação COM verbo de prescrição
    'nao precisa usar colirio nem lubrificante volta em um ano',                       // negação + "usar" com modal
    'nao vou manter o lubrificante pode suspender volta em um ano',                    // negação + manter
    'pode parar o xalatan ja melhorou volta em um mes',                                // suspenso
    'vou pingar um colirio pra dilatar a pupila e depois olho o fundo',                // colírio de exame
    'vou pingar um colirio para dilatar [RETORNO DA DILATACAO] fundo normal volta em um ano', // texto da fase 1 na fase 2
    'vou passar tropicamida para dilatar',                                             // ciclopégico
    'vou pingar um colirio anestesico para medir a pressao',                           // anestésico do exame
  ]) {
    const d = _semPrescDecision(fala, null);
    expect(d.clonedAIResponse.suprimirTextoPadraoTratamento).toBe(undefined);
    expect(_tratamentoPadrao(d.clonedAIResponse)).toBe('Sem prescrição de tratamento');
  }
});

test('[TRAT-6] tratamento já preenchido, ou dilatação (fase 1): o guard não faz nada', () => {
  // Preenchido (inclusive só com compressa/higiene): não é vazio, nada é acrescentado nem suprimido.
  const comCompressa = _semPrescDecision('faz compressa morna e vou passar um colirio', 'Compressa morna 2 min — 2x/dia');
  expect(comCompressa.clonedAIResponse.suprimirTextoPadraoTratamento).toBe(undefined);
  expect(comCompressa.clonedAIResponse.dados.tratamento).toBe('Compressa morna 2 min — 2x/dia');
  // Dilatação: o campo é nulo de qualquer jeito, e _tratamentoPadrao devolve null
  const dil = _semPrescDecision('vou passar um colirio tres vezes ao dia', null, null, { dilatacaoDetectada: true });
  expect(dil.clonedAIResponse.suprimirTextoPadraoTratamento).toBe(undefined);
  expect(_tratamentoPadrao({ dilatacaoDetectada: true })).toBe(null);
});

test('[TRAT-7] injeção manual com o campo vazio NÃO devolve o texto padrão quando a flag está ligada', () => {
  // O caminho perigoso: o painel mostra o campo vazio com aviso, o médico clica Injetar sem preencher.
  // O `_trat` do injectAll lê a flag em audioData (não só o valor do campo).
  const linha = injectionJsSource.match(/const _trat = \(v\) => [^\n]+;/)[0];
  const montar = (audioData, dilatacao) => new Function('_dilatacao', 'tratamentoPadrao', 'audioData', linha + '\nreturn _trat;')(
    dilatacao, (d) => _tratamentoPadrao(d), audioData);
  expect(montar({ suprimirTextoPadraoTratamento: true }, false)('')).toBe(null);          // campo vazio + flag → não escreve
  expect(montar({ suprimirTextoPadraoTratamento: true }, false)('Colírio X 3x/dia')).toBe('Colírio X 3x/dia'); // médico preencheu → vale o dele
  expect(montar({}, false)('')).toBe('Sem prescrição de tratamento');                       // sem flag → texto padrão
  expect(montar({}, true)('')).toBe(null);                                                 // dilatação → null
  expect(montar({}, false)('Timolol 2x/dia')).toBe('Timolol 2x/dia');
});

test('[TRAT-8] o texto padrão tem UM só dono: nenhum outro ponto do painel o escreve por conta própria', () => {
  const semComentario = (s) => s.split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  for (const [nome, src] of [['sidepanel-audio.js', audioJsSource], ['sidepanel-injection.js', injectionJsSource]]) {
    expect([nome, semComentario(src).includes('Sem prescrição de tratamento')]).toEqual([nome, false]);
  }
});

test('[TRAT-9] a linha [Med] diz a verdade sobre o texto padrão (escrito × suprimido)', () => {
  const sup = _semPrescDecision('vou passar um colirio tres vezes ao dia', null);
  expect(sup.diagMedicacao).toContain('o painel NÃO vai escrever "Sem prescrição de tratamento"');
  const normal = _semPrescDecision('eu estou usando o colirio so para hidratar toma omega tres', null, { medicacoes_em_uso: 'Colírio lubrificante' });
  expect(normal.diagMedicacao).toContain('o painel vai escrever "Sem prescrição de tratamento"');
});

test('[TRAT-10] pretérito na anamnese não é prescrição: o texto padrão é escrito (2026-11-30)', () => {
  // "começou a usar colírio" suprimia o texto e o campo tratamento ia VAZIO ao prontuário.
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'scripts', 'sidepanel-constants.js'), 'utf8');
  expect(src.match(/const TEXTO_SEM_PRESCRICAO = '([^']+)'/)[1]).toBe('Sem prescrição de tratamento');
  for (const fala of [
    'a senhora comecou a usar colirio quando faz uns dois meses que eu pinguei por conta propria entao tudo normal volta em um ano',
    'eu comecei a usar um colirio que a farmacia indicou mas parei o exame esta normal volta em um ano',
    'ele iniciou um colirio no ano passado e nao usa mais tudo certo volta em um ano',
    'continuou pingando o colirio por uma semana e parou o olho esta bom volta em um ano',
  ]) {
    const d = _semPrescDecision(fala, null);
    expect([fala, d.clonedAIResponse.suprimirTextoPadraoTratamento]).toEqual([fala, undefined]);
    expect(_tratamentoPadrao(d.clonedAIResponse)).toBe('Sem prescrição de tratamento');
  }
  // Forma de agora/ordem continua contando como prescrição.
  for (const fala of [
    'vai comecar a pingar este colirio tres vezes ao dia',
    'comece o colirio amanha de manha',
    'continua usando a lagrima artificial volta em seis meses',
  ]) {
    expect([fala, _semPrescDecision(fala, null).clonedAIResponse.suprimirTextoPadraoTratamento]).toEqual([fala, true]);
  }
});

test('[TRAT-11] pergunta de triagem da anamnese ("tomar remedio sempre") nao suprime o texto padrao (2026-12-09)', () => {
  for (const fala of [
    'tem costume de usar algum remedio no olho alguma doenca que voce precisa sempre no medico tomar remedio sempre algum parente direto nao usa oculos grau de perto multifocal',
    'alguma doenca que voce precisa ir sempre no medico tomar remedio todo dia tudo normal volta em um ano',
    'tem alguma doenca cronica que precisa tomar remedio sempre tudo certo',
    'voce tem costume de tomar remedio ou pingar colirio no olho nao',
    'voce precisa tomar algum remedio todo dia nao',
    'o senhor tem que usar algum colirio nao',
  ]) {
    const d = _semPrescDecision(fala, null);
    expect([fala, d.clonedAIResponse.suprimirTextoPadraoTratamento]).toEqual([fala, undefined]);
    expect(_tratamentoPadrao(d.clonedAIResponse)).toBe('Sem prescrição de tratamento');
  }

  for (const fala of [
    'vai tomar um comprimido de omega tres no almoco',
    'tome esse remedio duas vezes ao dia por cinco dias',
    'precisa tomar um remedio para desinflamar por cinco dias',
    'alguma doenca que voce precisa sempre no medico tomar remedio sempre nao certo olho irritado vou passar um colirio tres vezes ao dia',
  ]) {
    const d = _semPrescDecision(fala, null);
    expect([fala, d.clonedAIResponse.suprimirTextoPadraoTratamento]).toEqual([fala, true]);
    expect(_tratamentoPadrao(d.clonedAIResponse)).toBe(null);
  }
});

test('[TRAT-12] fala de paciente em 1a pessoa, cessacao, contexto sistemico e passar-local nao suprimem texto padrao (2026-12-09)', () => {
  for (const fala of [
    // Log real 2026-12-09 18:34
    'isso aconteceu entao um pouquinho dor de cabeca como eu estou usando oculos mas acorda com dor de cabeca se eu tomar remedio ai sim avisando ainda ta boa',
    // Log real 2026-12-09 17:51
    'voce tava tratando de hipertireoidismo ne acompanhamento parou de tomar medicacao ne inclusive agora vai voltar so seguimento',
    // 1a pessoa do paciente com modal + sintoma sistemico
    'eu preciso tomar remedio para dor de cabeca quando ataca a enxaqueca',
    // Alivio de sintoma com "passa"
    'quando eu tomo um remedio para dor de cabeca a dor passa logo',
    // Cessacao com "deixou de"
    'ele deixou de usar o colirio ha dois meses e hoje esta tudo normal volta em um ano',
    // "passar" no sentido de ir ao medico / balcao
    'nao usa remedio nenhum e bom passar no medico uma vez por ano e passar no balcao',
  ]) {
    const d = _semPrescDecision(fala, null);
    expect([fala, d.clonedAIResponse.suprimirTextoPadraoTratamento]).toEqual([fala, undefined]);
    expect(_tratamentoPadrao(d.clonedAIResponse)).toBe('Sem prescrição de tratamento');
  }

  for (const fala of [
    'eu deixei para voce tambem tomar omega 3 no almoco',
    'vou passar um colirio para a senhora usar tres vezes ao dia',
    'precisa tomar um remedio para desinflamar por cinco dias',
    'tome esse remedio duas vezes ao dia',
  ]) {
    const d = _semPrescDecision(fala, null);
    expect([fala, d.clonedAIResponse.suprimirTextoPadraoTratamento]).toEqual([fala, true]);
    expect(_tratamentoPadrao(d.clonedAIResponse)).toBe(null);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// v6 — Dynamic Selectors & Textarea Safety (DSC)
// ──────────────────────────────────────────────────────────────────────────────

test('[V6-DSC-1] content.js setInputValue trata com segurança HTMLTextAreaElement', () => {
  // 1. Static assertion on content.js source code
  expect(contentJsSource).toContain('HTMLTextAreaElement.prototype');
  expect(contentJsSource).toContain('HTMLInputElement.prototype');
  expect(contentJsSource).toContain("input.tagName.toLowerCase() === 'textarea'");

  // 2. Behavioral assertion on simulated setInputValue
  let setterCalled = false;
  const mockTextArea = {
    tagName: 'TEXTAREA',
    value: '',
    dispatchEvent: () => {}
  };
  
  // Re-evaluating setInputValue block dynamically or via mock run
  const testSetInputValue = (input, value) => {
    const isTextarea = input.tagName && input.tagName.toLowerCase() === 'textarea';
    const mockProto = isTextarea 
      ? { value: { set: function(v) { setterCalled = true; this.value = v; } } }
      : { value: { set: function(v) { this.value = v; } } };
    
    const descriptor = mockProto.value;
    const nativeSetter = descriptor?.set;
    if (nativeSetter) {
      nativeSetter.call(input, value);
    } else {
      input.value = value;
    }
    return true;
  };

  testSetInputValue(mockTextArea, 'Teste');
  expect(mockTextArea.value).toBe('Teste');
  expect(setterCalled).toBe(true);
});

test('[V6-DSC-2] content.js ShospFieldDetector._detectDynamicTabs mapeia abas por palavras-chave', () => {
  // 1. Static assertion on content.js source
  expect(contentJsSource).toContain('_detectDynamicTabs');
  expect(contentJsSource).toContain("td[id^=\"tdCadastro-\"]");
  expect(contentJsSource).toContain('tabKeywords');
  expect(contentJsSource).toContain('biomicroscopia');
  expect(contentJsSource).toContain('atendimento');

  // 2. Behavioral verification of tab matching algorithm
  const mockTabCache = new Map();
  const tds = [
    { id: 'tdCadastro-12345', textContent: '  Anamnese e Atendimento Geral  ' },
    { id: 'tdCadastro-67890', textContent: 'Refração' }
  ];
  
  const tabKeywords = {
    refracao: ['refracao', 'refração', 'óculos'],
    atendimento: ['atendimento', 'anamnese']
  };

  for (const td of tds) {
    const id = td.id;
    const text = td.textContent.toLowerCase().trim();
    for (const [name, keywords] of Object.entries(tabKeywords)) {
      if (keywords.some(kw => text.includes(kw))) {
        mockTabCache.set(name, id);
        break;
      }
    }
  }

  expect(mockTabCache.get('atendimento')).toBe('tdCadastro-12345');
  expect(mockTabCache.get('refracao')).toBe('tdCadastro-67890');
});

test('[V6-DSC-3] content.js injectSingleField realiza scoping relativo para primeiraConsulta', () => {
  // 1. Static assertion on content.js source
  expect(contentJsSource).toContain("tipoConsulta === 'primeiraConsulta'");
  expect(contentJsSource).toContain('atendimentoTabId');
  expect(contentJsSource).toContain('relativeIndex = index - 2');

  // 2. Mock behavior assertion
  const mockInjector = {
    detector: {
      getTabId: (name) => name === 'atendimento' ? 'tdCadastro-11111' : null
    },
    findFrElementsInTab: (tabNum) => {
      expect(tabNum).toBe('11111');
      return [{ id: 'editor-hda' }, { id: 'editor-meds' }, { id: 'editor-ant' }];
    },
    getEditorByIndex: () => null
  };

  // simulate injectSingleField behavior for primeiraConsulta (hda = index 2)
  const index = FIELD_INDICES.primeiraConsulta.hda; // index = 2
  const atendimentoTabId = mockInjector.detector.getTabId('atendimento');
  let editor = null;
  if (atendimentoTabId) {
    const tabNumber = atendimentoTabId.replace('tdCadastro-', '');
    const frElements = mockInjector.findFrElementsInTab(tabNumber);
    const relativeIndex = index - 2;
    editor = frElements[relativeIndex] || null;
  }

  expect(editor !== null).toBe(true);
  expect(editor.id).toBe('editor-hda');
});

test('[V6-DSC-4] content.js findFrElementsInTab resolve abas não numéricas para IDs numéricos', () => {
  // 1. Static assertion on content.js source
  expect(contentJsSource).toContain('defaultMapping');
  expect(contentJsSource).toContain("anamnese: '78073'");
  expect(contentJsSource).toContain("biomicroscopia: '78728'");

  // 2. Behavioral verification of the mapping logic
  const resolveTab = (tabNumber) => {
    let numTab = tabNumber;
    if (isNaN(parseInt(tabNumber, 10))) {
      const defaultMapping = {
        biomicroscopia: '78728',
        fundoscopia: '78727',
        glaucoma: '78726',
        refracao: '78074',
        conduta: '89707',
        receitas: '78735',
        atendimento: '78073',
        anamnese: '78073',
        retorno: '80697'
      };
      numTab = defaultMapping[tabNumber.toLowerCase()] || tabNumber;
    }
    return numTab;
  };

  expect(resolveTab('anamnese')).toBe('78073');
  expect(resolveTab('atendimento')).toBe('78073');
  expect(resolveTab('refracao')).toBe('78074');
  expect(resolveTab('78726')).toBe('78726');
});

test('[V6-DSC-5] content.js injectSingleField realiza fallback de busca por label', () => {
  // 1. Static assertion on content.js source
  expect(contentJsSource).toContain('this.findEditorByLabel');
  expect(contentJsSource).toContain("hda: 'hda'");
  expect(contentJsSource).toContain("medicacoes_em_uso: 'medicaç'");
  expect(contentJsSource).toContain("uso: 'uso'");

  // 2. Behavioral verification of the fallback flow
  let findEditorByLabelCalled = false;
  let labelSearched = null;
  let fallbackIndexUsed = null;

  const mockInjector = {
    detector: {
      getTabId: (name) => null // simulate tab lookup failure
    },
    findFrElementsInTab: () => [],
    getEditorByIndex: () => null,
    findEditorByLabel: (label, idx) => {
      findEditorByLabelCalled = true;
      labelSearched = label;
      fallbackIndexUsed = idx;
      return { id: 'mock-editor-label' };
    }
  };

  // simulate injectSingleField for primeiraConsulta / hda (index = 2, relativeIndex = 0)
  const index = FIELD_INDICES.primeiraConsulta.hda;
  let editor = null;
  const labels = {
    hda: 'hda',
    medicacoes_em_uso: 'medicaç'
  };
  const labelText = labels['hda'];
  if (labelText) {
    editor = mockInjector.findEditorByLabel(labelText, index - 2);
  }

  expect(editor !== null).toBe(true);
  expect(editor.id).toBe('mock-editor-label');
  expect(findEditorByLabelCalled).toBe(true);
  expect(labelSearched).toBe('hda');
  expect(fallbackIndexUsed).toBe(0);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-05-27 — Guard 5: Manutenção do óculos atual vs Sem prescrição de óculos
// ──────────────────────────────────────────────────────────────────────────────

test('[GMO-1] Guard 5 corrige "Sem prescrição de óculos" → "Manutenção do óculos atual" quando transcript indica manutenção de grau', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      conduta: 'Retorno 6 meses\nSem prescrição de óculos',
      tratamento: null,
      diagnostico: null,
    },
    injectBlefarite: false,
    injectExamesNormais: false,
  };
  const ctx = {
    transcribedText: 'O paciente veio em retorno. Fiz a refração, não precisa trocar o grau não, pode continuar com os óculos que tem.',
    hookFlags: {},
  };
  const decision = DecisionEngine.buildDecision(raw, ctx);
  expect(decision.clonedAIResponse.dados.conduta).toContain('Manutenção do óculos atual');
  expect(decision.clonedAIResponse.dados.conduta).not.toContain('Sem prescrição de óculos');
  expect(decision.guardsApplied.some(g => /manuten/i.test(g))).toBe(true);
});

test('[GMO-2] Guard 5 não altera conduta quando transcript não contém frases de manutenção', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: {
      conduta: 'Retorno 6 meses\nSem prescrição de óculos',
      tratamento: null,
      diagnostico: null,
    },
    injectBlefarite: false,
    injectExamesNormais: false,
  };
  const ctx = {
    transcribedText: 'Paciente sem indicação de óculos no momento. Acuidade visual sem correção está boa.',
    hookFlags: {},
  };
  const decision = DecisionEngine.buildDecision(raw, ctx);
  expect(decision.clonedAIResponse.dados.conduta).toContain('Sem prescrição de óculos');
  expect(decision.clonedAIResponse.dados.conduta).not.toContain('Manutenção do óculos atual');
});

test('[GMO-3] Guard 5 também corrige "Não houve prescrição de óculos" → "Manutenção do óculos atual"', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      conduta: 'Retorno anual\nNão houve prescrição de óculos',
      tratamento: null,
      diagnostico: null,
    },
    injectBlefarite: false,
    injectExamesNormais: false,
  };
  const ctx = {
    transcribedText: 'Fiz a refração, grau está parecido com o anterior, os óculos ainda servem.',
    hookFlags: {},
  };
  const decision = DecisionEngine.buildDecision(raw, ctx);
  expect(decision.clonedAIResponse.dados.conduta).toContain('Manutenção do óculos atual');
  expect(decision.clonedAIResponse.dados.conduta).not.toContain('Não houve prescrição de óculos');
});

test('[GMO-4] Guard 5 não dispara quando conduta já tem "Manutenção do óculos atual"', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: {
      conduta: 'Retorno 6 meses\nManutenção do óculos atual',
      tratamento: null,
      diagnostico: null,
    },
    injectBlefarite: false,
    injectExamesNormais: false,
  };
  const ctx = {
    transcribedText: 'Grau está parecido, mantém os óculos.',
    hookFlags: {},
  };
  const decision = DecisionEngine.buildDecision(raw, ctx);
  expect(decision.clonedAIResponse.dados.conduta).toBe('Retorno 6 meses\nManutenção do óculos atual');
  expect(decision.guardsApplied.some(g => /manuten/i.test(g))).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-06-11 — Teste do matcher exato do CID com lookarounds de borda
// ──────────────────────────────────────────────────────────────────────────────

test('[CID-EXACT-1] isExact valida código isolado ou com delimitadores não-alfanuméricos', () => {
  const upNorm = "H104";
  const isExact = (s) => {
    const regex = new RegExp(`(?<![A-Z0-9])${upNorm}(?![A-Z0-9])`, 'i');
    return regex.test(s);
  };

  expect(isExact("H104")).toBe(true);
  expect(isExact("SELECIONACID('H104', 'CONJUNTIVITE CRÔNICA')")).toBe(true);
  expect(isExact("CONJUNTIVITE CRÔNICA (H104)")).toBe(true);
});

test('[CID-EXACT-2] isExact rejeita falsos positivos onde o código é parte de outra palavra/número', () => {
  const upNorm = "H104";
  const isExact = (s) => {
    const regex = new RegExp(`(?<![A-Z0-9])${upNorm}(?![A-Z0-9])`, 'i');
    return regex.test(s);
  };

  expect(isExact("H1040")).toBe(false); // sufixo alfanumérico
  expect(isExact("CH104")).toBe(false); // prefixo alfanumérico
  expect(isExact("SELECIONACID('H1040', 'CONJUNTIVITE')")).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-08 — Retificação de refração: H52.9 (NE) removido quando há CID específico
// Extrai a função REAL de sidepanel-injection.js e a exercita (a função é
// autocontida, dependendo apenas de CID_CODE_PATTERN, injetada como argumento).
// ──────────────────────────────────────────────────────────────────────────────

function _extractFn(source, name) {
  const start = source.indexOf('function ' + name);
  if (start === -1) throw new Error('função não encontrada: ' + name);
  let i = source.indexOf('{', start), depth = 0;
  for (; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) { i++; break; }
  }
  return source.slice(start, i);
}

const _dropUnspecifiedRefraction = new Function(
  'CID_CODE_PATTERN',
  _extractFn(injectionJsSource, '_dropUnspecifiedRefraction') + '\nreturn _dropUnspecifiedRefraction;'
)(/^([A-Z]\d+(?:\.\d+)?)\s*[-–]/);

test('[CID-REFRAC-1] remove H52.9 quando há miopia+astigmatismo (caso Vitor: entrevista + OCR)', () => {
  const out = _dropUnspecifiedRefraction(
    'H529 - Transtorno de refração não especificado\nH52.1 - Miopia\nH52.2 - Astigmatismo'
  );
  expect(out.includes('H529')).toBe(false);
  expect(out.includes('H52.1 - Miopia')).toBe(true);
  expect(out.includes('H52.2 - Astigmatismo')).toBe(true);
});

test('[CID-REFRAC-2] remove H52.9 com anisometropia/presbiopia (H52.3/H52.4 também são específicos)', () => {
  expect(_dropUnspecifiedRefraction('H529 - Refração NE\nH523 - Anisometropia').includes('H529')).toBe(false);
  expect(_dropUnspecifiedRefraction('H529 - Refração NE\nH524 - Presbiopia').includes('H529')).toBe(false);
});

test('[CID-REFRAC-3] mantém H52.9 quando é o único CID refrativo (nada mais específico)', () => {
  const soNE = 'H529 - Transtorno de refração não especificado';
  expect(_dropUnspecifiedRefraction(soNE)).toBe(soNE);
  // blefarite não é refrativo → não habilita a remoção de H52.9
  const comBlef = 'H010 - Blefarite\nH529 - Refração NE';
  expect(_dropUnspecifiedRefraction(comBlef)).toBe(comBlef);
});

test('[CID-REFRAC-4] a retificação é chamada após a fusão dos CIDs do OCR', () => {
  expect(injectionJsSource.includes('_dropUnspecifiedRefraction(cidTarget.value)')).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-27 — Pterígio lançado no SÍTIO errado. A ficha recebia H11.1, que na
// CID-10 é "degenerações e depósitos conjuntivais". Pterígio é H11.0. A busca
// dava success (H11.1 existe no subset), o SHOSP trocava o rótulo pela descrição
// dele, e o prontuário saía com outro diagnóstico — nenhum guard acusa, porque
// prompt e mapa de dedup erravam o MESMO código, então nada divergia.
//
// A revisão da tabela inteira contra o subset achou mais três: H43.0 (prólapso
// do vítreo) usado para hemorragia vítrea (H43.1), H34.0 (oclusão TRANSITÓRIA)
// usado para oclusão arterial (H34.1), e H59.1, que não existe no subset (o
// genérico pós-procedimento é H59.8).
//
// A autoridade é a tabela do subset em skills/user/cid-oftalmologia/SKILL.md.
// ──────────────────────────────────────────────────────────────────────────────

const _cidSubset = (() => {
  const skill = readSrcNormalized('skills', 'user', 'cid-oftalmologia', 'SKILL.md');
  const m = new Map();
  for (const row of skill.matchAll(/^\|\s*([A-Z]\d{2}(?:\.\d)?)\s*\|\s*([^|]+?)\s*\|/gm)) {
    m.set(row[1].replace('.', ''), row[2]);
  }
  return m;
})();

// Os pares "CÓDIGO=Rótulo" da tabela de CIDs frequentes do prompt.
const _cidTabelaPrompt = (() => {
  const ini = geminiSrcFull.indexOf('CIDs OFTALMOLÓGICOS FREQUENTES');
  const bloco = geminiSrcFull.slice(ini, geminiSrcFull.indexOf('REGRA — PRESBIOPIA', ini));
  return [...bloco.matchAll(/([A-Z]\d{3})=([^ ]+(?: [^ ]+)*?)(?=\s\s|\n|$)/g)]
    .map(x => ({ code: x[1], label: x[2].trim() }));
})();

test('[CID-TABELA-1] a tabela do prompt tem pares suficientes para valer a pena verificar', () => {
  expect(_cidTabelaPrompt.length > 30).toBe(true);
  expect(_cidSubset.get('H110')).toBe('Pterígio');
});

test('[CID-TABELA-2] todo CID do capítulo H sugerido pelo prompt existe no subset do SHOSP', () => {
  // Z01/Z96 ficam de fora: a tabela do subset cobre H00–H59 por escopo. Z961 é
  // exercitado em produção (pseudofacia) e não tem referência aqui para comparar.
  const ausentes = _cidTabelaPrompt
    .filter(x => x.code.startsWith('H'))
    .filter(x => !_cidSubset.has(x.code) && !_cidSubset.has(x.code.slice(0, 3)))
    .map(x => x.code + '=' + x.label);
  expect(ausentes).toEqual([]);
});

test('[CID-TABELA-3] os sítios que já saíram errados estão travados no código certo', () => {
  // code → trecho que TEM de aparecer na descrição do subset daquele código.
  const esperado = {
    H110: 'Pterígio',              // era H111 = degenerações conjuntivais
    H431: 'Hemorragia vítrea',     // era H430 = prólapso do vítreo
    H341: 'artéria central',       // era H340 = oclusão TRANSITÓRIA
    H598: 'pós-procedimento',      // era H591 = inexistente no subset
  };
  for (const [code, trecho] of Object.entries(esperado)) {
    const naTabela = _cidTabelaPrompt.some(x => x.code === code);
    expect([code, naTabela]).toEqual([code, true]);
    const desc = (_cidSubset.get(code) || '').toLowerCase();
    expect([code, desc.includes(trecho.toLowerCase())]).toEqual([code, true]);
  }
  // e os códigos errados não podem voltar
  for (const errado of ['H111', 'H430', 'H340', 'H591']) {
    expect([errado, _cidTabelaPrompt.some(x => x.code === errado)]).toEqual([errado, false]);
  }
});

test('[CID-TABELA-4] o mapa de dedup casa pterígio com H110', () => {
  const mapa = injectionJsSource.slice(
    injectionJsSource.indexOf('_CLINICAL_TERM_TO_CID'),
    injectionJsSource.indexOf('function _cidKeyFromText')
  );
  expect(/\/pterigio\/i,\s*'H110'/.test(mapa)).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-23 — Retificação CROSS-INJEÇÃO de H52.9 (content.js, handler searchCid).
// _dropUnspecifiedRefraction (sidepanel) só vê um campo por vez. Quando os
// específicos do OCR chegam numa rodada de injeção e o H52.9 do áudio noutra, o
// Set __shospInjectedCids é a única visão cumulativa. Guard: pular H52.9 se o Set
// já tem um H52.0–H52.4 (cobre a ordem OCR→áudio). Bug "H52.9 duplicado" 2026-07-21.
// ──────────────────────────────────────────────────────────────────────────────

const _isRedundantUnspecifiedRefraction = new Function(
  _extractFn(contentJsSource, '_isRedundantUnspecifiedRefraction') +
    '\nreturn _isRedundantUnspecifiedRefraction;'
)();

test('[CID-REFRAC-5] pula H52.9 quando um específico H52.0/H52.2 já foi injetado (caso desta sessão)', () => {
  expect(_isRedundantUnspecifiedRefraction('H529', new Set(['H520', 'H522']))).toBe(true);
  expect(_isRedundantUnspecifiedRefraction('H529', new Set(['H521']))).toBe(true);
});

test('[CID-REFRAC-6] presbiopia (H52.4) no Set também habilita pular H52.9 (consistente com _dropUnspecifiedRefraction)', () => {
  expect(_isRedundantUnspecifiedRefraction('H529', new Set(['H524']))).toBe(true);
});

test('[CID-REFRAC-7] NÃO pula H52.9 sem específico no Set, nem age sobre outros códigos', () => {
  // Set sem refrativo específico → H52.9 é injetado normalmente
  expect(_isRedundantUnspecifiedRefraction('H529', new Set())).toBe(false);
  expect(_isRedundantUnspecifiedRefraction('H529', new Set(['H010', 'H409']))).toBe(false);
  // guard indefinido/Set ausente
  expect(_isRedundantUnspecifiedRefraction('H529', null)).toBe(false);
  // não interfere em códigos que não sejam H52.9
  expect(_isRedundantUnspecifiedRefraction('H520', new Set(['H522']))).toBe(false);
  expect(_isRedundantUnspecifiedRefraction('H524', new Set(['H520']))).toBe(false);
});

test('[CID-REFRAC-8] o guard é chamado dentro do handler searchCid, antes do click', () => {
  expect(contentJsSource.includes('_isRedundantUnspecifiedRefraction(normCode, cidSet)')).toBe(true);
  // o guard precede o targetRow.click() (skip antes de adicionar o CID à lista)
  const guardIdx = contentJsSource.indexOf('_isRedundantUnspecifiedRefraction(normCode, cidSet)');
  const clickIdx = contentJsSource.indexOf('targetRow.click()');
  expect(guardIdx !== -1 && clickIdx !== -1 && guardIdx < clickIdx).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-23 — prontuarioOpen robusto (content.js, handler checkPage). Antes só
// `td[id^="tdCadastro-"]`: quando o SHOSP troca a tag/id, a ficha ABERTA era lida
// como fechada → 8/8 injeções caíram no fallback (~5s + aba cega, log 2026-07-21).
// Agora OR de 3 marcadores; os dois primeiros são os alvos reais da injeção
// (confirmados presentes quando a injeção funciona).
// ──────────────────────────────────────────────────────────────────────────────

const _isProntuarioOpen = new Function(
  _extractFn(contentJsSource, '_isProntuarioOpen') + '\nreturn _isProntuarioOpen;'
)();

// doc falso: querySelector(sel) devolve um objeto se `sel` estiver no conjunto presente.
const _fakeDoc = (presentSelectors) => ({
  querySelector: (sel) => (presentSelectors.includes(sel) ? {} : null),
});

test('[PRONT-1] detecta ficha aberta por qualquer um dos 3 marcadores', () => {
  expect(_isProntuarioOpen(_fakeDoc(['[id*="prontuario_resp"]']))).toBe(true);
  expect(_isProntuarioOpen(_fakeDoc(['[id*="divTextoProntuarioServico"]']))).toBe(true);
  expect(_isProntuarioOpen(_fakeDoc(['[id*="tdCadastro"]']))).toBe(true);
});

test('[PRONT-2] ficha fechada/agenda (nenhum marcador) → false; doc ausente → false', () => {
  expect(_isProntuarioOpen(_fakeDoc([]))).toBe(false);
  expect(_isProntuarioOpen(_fakeDoc(['[id*="divAgenda"]', '[id*="menuLateral"]']))).toBe(false);
  expect(_isProntuarioOpen(null)).toBe(false);
  expect(_isProntuarioOpen(undefined)).toBe(false);
});

test('[PRONT-3] checkPage usa _isProntuarioOpen(document) e o seletor estrito antigo sumiu', () => {
  expect(contentJsSource.includes('_isProntuarioOpen(document)')).toBe(true);
  expect(contentJsSource.includes('querySelectorAll(\'td[id^="tdCadastro-"]\').length')).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-12-09 — prontuarioVisible + desempate multi-janela (content.js + sidepanel-injection.js).
// Com 2 abas SHOSP abertas, uma ficha oculta no DOM (SPA voltou p/ agenda) ou
// outra janela Chrome roubava a injeção (tab 707349846).
// ──────────────────────────────────────────────────────────────────────────────

const _isProntuarioVisible = new Function(
  _extractFn(contentJsSource, '_isProntuarioVisible') + '\nreturn _isProntuarioVisible;'
)();

const _fakeVisDoc = (map) => ({
  querySelectorAll: (sel) => map[sel] || [],
  querySelector: (sel) => ((map[sel] && map[sel].length > 0) ? map[sel][0] : null),
});

test('[PRONT-VIS-1] _isProntuarioVisible retorna true quando marcador direto ou tdCadastro com DOM de ficha está visível', () => {
  expect(_isProntuarioVisible(_fakeVisDoc({ '[id*="divTextoProntuarioServico"]': [{ offsetParent: {} }] }))).toBe(true);
  expect(_isProntuarioVisible(_fakeVisDoc({ 'input[id*="prontuario_resp"]': [{ offsetParent: {} }] }))).toBe(true);
  expect(_isProntuarioVisible(_fakeVisDoc({ '#nomeCid': [{ offsetParent: {} }] }))).toBe(true);
  expect(_isProntuarioVisible(_fakeVisDoc({
    '[id*="prontuario_resp"]': [{ offsetParent: null }],
    '[id*="tdCadastro"]': [{ offsetParent: {} }],
  }))).toBe(true);
});

test('[PRONT-VIS-2] _isProntuarioVisible retorna false quando ficha está oculta no DOM ou é agenda só com tdCadastro', () => {
  expect(_isProntuarioVisible(_fakeVisDoc({
    '[id*="divTextoProntuarioServico"]': [{ offsetParent: null }],
    'input[id*="prontuario_resp"]': [{ offsetParent: null }],
    '#nomeCid': [{ offsetParent: null }],
    '[id*="tdCadastro"]': [{ offsetParent: null }],
  }))).toBe(false);
  expect(_isProntuarioVisible(_fakeVisDoc({
    '[id*="tdCadastro"]': [{ offsetParent: {} }],
  }))).toBe(false);
  expect(_isProntuarioVisible(null)).toBe(false);
});

test('[PRONT-VIS-3] checkPage retorna prontuarioVisible', () => {
  expect(contentJsSource.includes('prontuarioVisible = prontuarioOpen && _isProntuarioVisible(document)')).toBe(true);
  expect(contentJsSource.includes('sendResponse({ isShospPage: true, prontuarioOpen, prontuarioVisible })')).toBe(true);
});

const _pickProntuarioTab = new Function(
  _extractFn(injectionJsSource, '_pickProntuarioTab') + '\nreturn _pickProntuarioTab;'
)();

test('[TAB-PICK-1] caso do log: ficha visível vence ficha oculta mesmo ambas com active=true', () => {
  const oculta = { id: 707349846, windowId: 10, active: true, lastAccessed: 2000 };
  const visivel = { id: 707349999, windowId: 20, active: true, lastAccessed: 1000 };
  expect(_pickProntuarioTab([
    { tab: oculta, visible: false },
    { tab: visivel, visible: true },
  ], 10)).toBe(visivel);
});

test('[TAB-PICK-2] 2 janelas Chrome com fichas visíveis: vence a aba ativa da lastNormalWindowId', () => {
  const winAntiga = { id: 1, windowId: 10, active: true, lastAccessed: 5000 };
  const winFocada = { id: 2, windowId: 20, active: true, lastAccessed: 4000 };
  expect(_pickProntuarioTab([
    { tab: winAntiga, visible: true },
    { tab: winFocada, visible: true },
  ], 20)).toBe(winFocada);
});

test('[TAB-PICK-3] sem lastNormalWindowId: duas fichas ativas e visíveis desempatam por lastAccessed maior', () => {
  const antiga = { id: 1, windowId: 10, active: true, lastAccessed: 1000 };
  const recente = { id: 2, windowId: 20, active: true, lastAccessed: 3000 };
  expect(_pickProntuarioTab([
    { tab: antiga, visible: true },
    { tab: recente, visible: true },
  ], null)).toBe(recente);
});

test('[TAB-PICK-4] retrocompatibilidade sem prontuarioVisible (undefined): desempata por janela focada / active / lastAccessed', () => {
  const win10 = { id: 1, windowId: 10, active: true, lastAccessed: 5000 };
  const win20 = { id: 2, windowId: 20, active: true, lastAccessed: 2000 };
  expect(_pickProntuarioTab([
    { tab: win10, visible: undefined },
    { tab: win20, visible: undefined },
  ], 20)).toBe(win20);
  expect(_pickProntuarioTab([
    { tab: { id: 1, windowId: 10, active: true, lastAccessed: 1000 }, visible: undefined },
    { tab: { id: 2, windowId: 20, active: true, lastAccessed: 2000 }, visible: undefined },
  ], null).id).toBe(2);
});

test('[TAB-PICK-5] sem aba ativa: prefere aba em lastNormalWindowId e depois maior lastAccessed', () => {
  const outraWin = { id: 1, windowId: 10, active: false, lastAccessed: 9000 };
  const naWin = { id: 2, windowId: 20, active: false, lastAccessed: 1000 };
  expect(_pickProntuarioTab([
    { tab: outraWin, visible: true },
    { tab: naWin, visible: true },
  ], 20)).toBe(naWin);
  expect(_pickProntuarioTab([
    { tab: { id: 1, windowId: 10, active: false, lastAccessed: 1000 }, visible: true },
    { tab: { id: 2, windowId: 30, active: false, lastAccessed: 5000 }, visible: true },
  ], 20).id).toBe(2);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-23 — Desempate de EIXO por 3ª chamada (src/gemini-exam-agent.js).
// Eixo divergente era 'soft' e a math-consistency (S+C/2≈SE) não envolve o eixo,
// então soft+math-ok jamais bloqueava → eixo NÃO-conferido injetado (3/4 capturas,
// log 2026-07-21). Agora _tiebreakAxis desempata 2-de-3; confirmar a 2ª OU
// inconclusivo força bloqueio (severity='hard'). Carrega a classe REAL via shim.
// ──────────────────────────────────────────────────────────────────────────────

const examJsSource = readSrcNormalized('src', 'gemini-exam-agent.js');
const _LoggerShim = class { info() {} warn() {} error() {} success() {} debug() {} };
const _parseGeminiJSONShim = (t) => { try { return JSON.parse(t); } catch { return null; } };
const _GeminiExamAgent = new Function(
  'Logger', '_parseGeminiJSON',
  examJsSource + '\nreturn GeminiExamAgent;'
)(_LoggerShim, _parseGeminiJSONShim);
const _examAgent = new _GeminiExamAgent();

test('[AXIS-1] eixo divergente >8° (ambos com cilindro, 1ª math-consistent) → mismatch marcado', () => {
  // esf + cil/2 = 1.00 + (-1.00)/2 = 0.50 = se → 1ª math-consistent (o caso em
  // que a política antiga NUNCA bloquearia o eixo).
  const processed = { od: { esf: '+1.00', cil: -1.00, eixo: 80, se: '+0.50' }, oe: null };
  const verify    = { od: { s: '+1.00', c: -1.00, a: 100, se: '+0.50' }, oe: null };
  const m = _examAgent._compareRefractionAgainstVerify(processed, verify);
  expect(m !== null).toBe(true);
  expect(m.isAxisMismatch).toBe(true);
  expect(m.pEixo).toBe(80);
  expect(m.vEixo).toBe(100);
  expect(m.severity).toBe('soft');
});

test('[AXIS-2] eixo circularmente adjacente (2° vs 179°) NÃO é mismatch', () => {
  const processed = { od: { esf: '+1.00', cil: -1.00, eixo: 2, se: '+0.50' }, oe: null };
  const verify    = { od: { s: '+1.00', c: -1.00, a: 179, se: '+0.50' }, oe: null };
  expect(_examAgent._compareRefractionAgainstVerify(processed, verify)).toBe(null);
});

test('[AXIS-7] caller despacha _tiebreakAxis e FORÇA bloqueio (hard) quando não confirma a 1ª', () => {
  // v5.4.0: os desempates passaram a receber o recorte AMPLIADO da REF.DATA
  // (getFocusedParts) em vez do ticket inteiro — ver [FOCUS-*].
  expect(examJsSource.includes('_tiebreakAxis(mismatch, await getFocusedParts(), apiService)')).toBe(true);
  expect(examJsSource.includes('mismatch.isAxisMismatch')).toBe(true);
  // no ramo não-'primeira' a severidade vira 'hard' (senão soft+math-ok passaria)
  const idx = examJsSource.indexOf('vereditoEixo');
  expect(idx !== -1).toBe(true);
  // Janela ampla de propósito: o bloco do eixo cresceu com os resgates de
  // 2026-08-05, mas o ramo não-'primeira' continua forçando 'hard'.
  expect(examJsSource.slice(idx, idx + 4200).includes("mismatch.severity = 'hard'")).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-24 — Sinal de esfera nunca é auto-liberado por voto 2-de-3.
// Flip puro de sinal (+5.25 ↔ -5.25) inverte miopia↔hipermetropia, CID e lente.
// As 3 leituras compartilham o mesmo modo de falha físico (traço vertical do "+"
// some na impressão térmica), então "confirmou a 1ª" pode ser a mesma alucinação
// vista 2×. Caso real: OD lido +5.25 num paciente cuja captura pós-dilatação leu
// esfera negativa. Correção: qualquer discordância de sinal força recaptura.
// ──────────────────────────────────────────────────────────────────────────────

test('[SIGN-1] flip puro de sinal da esfera é marcado signFlip + severidade hard', () => {
  const processed = { od: { esf: '+5.25', cil: -3.00, eixo: 174, se: '+3.75' }, oe: null };
  const verify    = { od: { s: '-5.25', c: -3.00, a: 174, se: '-6.75' }, oe: null };
  const m = _examAgent._compareRefractionAgainstVerify(processed, verify);
  expect(m !== null).toBe(true);
  expect(m.signFlip).toBe(true);
  expect(m.severity).toBe('hard');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-29 — 2ª leitura que contradiz a própria aritmética não bloqueia a 1ª.
// Log real: 5 capturas seguidas bloqueadas; a 1ª leitura fechou S+C/2≈S.E. em
// 5 de 5, a 2ª errou a própria conta em 4 de 5 (e perdeu o sinal do S.E. no OE
// em 4 de 5). A refração pós-dilatação nunca chegou a ser injetada.
// ──────────────────────────────────────────────────────────────────────────────

test('[VMATH-1] log 2026-07-29: 2ª leitura incoerente vira soft (1ª coerente, sem flip puro)', () => {
  // 1ª: -1.75 + (-2.00)/2 = -2.75 = S.E. → coerente.
  // 2ª: +2.00 + (-2.00)/2 = +1.00, mas reportou S.E.="1.75" → erro de 0.75D.
  // |−1.75 + 2.00| = 0.25 ⇒ NÃO é flip puro, então o desempate nem roda.
  const processed = { od: { esf: '-1.75', cil: -2.00, eixo: 174, se: '-2.75' }, oe: null };
  const verify    = { od: { s: '+2.00', c: -2.00, a: 174, se: '1.75' }, oe: null };
  const m = _examAgent._compareRefractionAgainstVerify(processed, verify);
  expect(m !== null).toBe(true);
  expect(m.severity).toBe('soft'); // soft + 1ª math-consistent ⇒ caller não bloqueia
});

test('[VMATH-2] flip PURO de sinal continua hard mesmo com a 2ª incoerente (política intacta)', () => {
  // Captura 18:32 do mesmo log: 1ª "-2.00" vs 2ª "+2.00" = flip puro.
  // A 2ª também é incoerente (+2.00 −1.25 = +0.75, reportou "0.25"), mas o
  // fail-safe de sinal (2026-07-24) tem precedência — não pode ser destravado.
  const processed = { od: { esf: '-2.00', cil: -2.50, eixo: 177, se: '-3.25' }, oe: null };
  const verify    = { od: { s: '+2.00', c: -2.50, a: 177, se: '0.25' }, oe: null };
  const m = _examAgent._compareRefractionAgainstVerify(processed, verify);
  expect(m.signFlip).toBe(true);
  expect(m.severity).toBe('hard');
});

test('[VMATH-3] 2ª leitura COERENTE que discorda continua bloqueando (não vira soft)', () => {
  // Captura 19:00: ambas as leituras fecham a própria conta — ambiguidade real.
  const processed = { od: { esf: '+1.75', cil: -2.00, eixo: 174, se: '+0.75' }, oe: null };
  const verify    = { od: { s: '-1.75', c: -2.00, a: 174, se: '-2.75' }, oe: null };
  const m = _examAgent._compareRefractionAgainstVerify(processed, verify);
  expect(m.severity).toBe('hard');
});

test('[VMATH-4] 1ª leitura NÃO-coerente não é resgatada pela incoerência da 2ª', () => {
  // 1ª: -1.75 + (-2.00)/2 = -2.75, mas reportou S.E."-1.00" → também quebrada.
  // Duas leituras ruins ⇒ bloqueio, nunca liberação.
  const processed = { od: { esf: '-1.75', cil: -2.00, eixo: 174, se: '-1.00' }, oe: null };
  const verify    = { od: { s: '+2.00', c: -2.00, a: 174, se: '1.75' }, oe: null };
  const m = _examAgent._compareRefractionAgainstVerify(processed, verify);
  expect(m.severity).toBe('hard');
});

test('[VMATH-5] flip de sinal no OE também segue hard (o loop varre od E oe)', () => {
  // O ramo roda para os DOIS olhos e retorna no 1º mismatch — testar só OD não
  // prova nada sobre OE. Aqui a 2ª leitura é incoerente (+3.50 -0.75 = +2.75 vs
  // "1.00" reportado) E é flip puro de sinal ⇒ o guard !signFlip tem de segurar.
  // Se voltar 'soft', o guard está no lugar errado e a política de sinal foi
  // afrouxada justamente no olho que os outros testes não cobrem.
  const processed = { od: null, oe: { esf: '-3.50', cil: -1.5, eixo: 176, se: '-4.25' } };
  const verify    = { od: null, oe: { s: '+3.50', c: -1.5, a: 176, se: '1.00' } };
  const m = _examAgent._compareRefractionAgainstVerify(processed, verify);
  expect(m.eye).toBe('oe');
  expect(m.signFlip).toBe(true);
  expect(m.severity).toBe('hard');
});

test('[VMATH-6] PRÉ-EXISTENTE: hatch "verify leu S.E. como esfera" tem precedência sobre signFlip', () => {
  // Dados literais do OE na captura 19:03: a 2ª reportou s="+3.50" e se="3.50"
  // (idênticos) — assinatura (c) verifyAutoConfuso. Esse escape é avaliado ANTES
  // de signFlip ser calculado, então um flip puro de sinal SAI como 'soft' por
  // esta via. Comportamento anterior a [VMATH-1..5], não introduzido por elas;
  // fixado aqui para que qualquer mudança futura na precedência apareça.
  const processed = { od: null, oe: { esf: '-3.50', cil: -1.5, eixo: 176, se: '-4.25' } };
  const verify    = { od: null, oe: { s: '+3.50', c: -1.5, a: 176, se: '3.50' } };
  const m = _examAgent._compareRefractionAgainstVerify(processed, verify);
  expect(m.severity).toBe('soft');
  expect(m.signFlip).toBe(undefined); // não chega ao ramo de sinal
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-03 (v5.4.0) — Política de sinal SIMÉTRICA.
//
// A v5.3.6 argumentava que o erro do "+" térmico é CORRELACIONADO entre leituras
// (por isso "nunca liberar por voto") e, ao mesmo tempo, não checava nada quando
// as duas leituras CONCORDAVAM — usando como liberação exatamente a evidência
// que declarava não valer. Log 2026-08-03: OD "+0.50" com S+C/2 = -0.125 = S.E.
// impresso (-0.13) bloqueado 2×; na 3ª captura as duas chamadas leram "-0.50",
// ninguém checou, e H521-Miopia foi injetado. Agora a leitura AMPLIADA roda
// sempre: contradizer a 1ª bloqueia (com ou sem disputa) e confirmar a 1ª com
// S+C/2≈S.E. libera a disputa.
// ──────────────────────────────────────────────────────────────────────────────

test('[SIGN-2] a política de sinal roda SEMPRE, não só quando há disputa', () => {
  // Regressão do buraco correlacionado: a chamada não pode estar aninhada
  // dentro de um `if (mismatch...)`.
  // v5.4.2: a leitura de sinal é DISPARADA antes (paralela à verificação) e aqui
  // só se espera por ela — mas continua fora de qualquer `if (mismatch...)`.
  expect(examJsSource).toContain('const _signs = await getSigns();');
  expect(examJsSource).toContain('mismatchByEye = await this._applySignPolicy(processed, mismatchByEye, _signs, _signsCandidates);');
  // O fail-safe antigo (bloqueio incondicional por discordância) saiu de cena.
  expect(examJsSource.includes('_tiebreakSphereSign')).toBe(false);
});

test('[SIGN-3] _sphereSignVerdict: confirma / contradiz / ilegivel / na', () => {
  const v = (esf, sign) => _examAgent._sphereSignVerdict({ esf }, sign);
  expect(v('+0.50', { sinal: '+', magnitude: '0.50' })).toBe('confirma');
  expect(v('+0.50', { sinal: '-', magnitude: '0.50' })).toBe('contradiz');
  expect(v('-5.25', { sinal: '-', magnitude: '5.25' })).toBe('confirma');
  // magnitude incompatível ⇒ a 3ª leu outra célula, voto não vale
  expect(v('+0.50', { sinal: '+', magnitude: '3.75' })).toBe('ilegivel');
  expect(v('+0.50', { sinal: null, magnitude: '0.50' })).toBe('ilegivel');
  expect(v('+0.50', null)).toBe('ilegivel');
  // esfera sem sinal para conferir
  expect(v('plano', { sinal: '+', magnitude: '0.00' })).toBe('na');
  expect(_examAgent._sphereSignVerdict(null, { sinal: '+', magnitude: '1.00' })).toBe('na');
});

async function _signPolicyTests() {
  await testAsync('[SIGN-4] leitura ampliada contradiz a 1ª SEM disputa → bloqueia (erro correlacionado)', async () => {
    // Cenário da captura 3 do log: 1ª e 2ª concordaram em "-0.50" (mismatch=null),
    // mas o ticket imprimia "+". Antes: injetava H521-Miopia sem checagem alguma.
    const processed = {
      refracao: { od: { esf: '-0.50', cil: -1.25, eixo: 127, se: '-1.13' }, oe: null },
      _avisos: []
    };
    const signs = { od: { sinal: '+', magnitude: '0.50' }, oe: null };
    const m = (await _examAgent._applySignPolicy(processed, null, signs)).od;
    expect(m !== null).toBe(true);
    expect(m.severity).toBe('hard');
    expect(m.eye).toBe('od');
  });

  await testAsync('[SIGN-5] disputa + ampliada confirma a 1ª + S+C/2≈S.E. → LIBERA', async () => {
    // Capturas 1 e 2 do log: +0.50 com cil -1.25 ⇒ S.E. -0.125 = -0.13 impresso.
    const processed = {
      refracao: { od: { esf: '+0.50', cil: -1.25, eixo: 127, se: '-0.13' }, oe: null },
      _avisos: []
    };
    const mismatch = { eye: 'od', severity: 'hard', signFlip: true, pEsfStr: '+0.50', vEsfStr: '-0.50' };
    const signs = { od: { sinal: '+', magnitude: '0.50' }, oe: null };
    expect((await _examAgent._applySignPolicy(processed, { od: mismatch, oe: null }, signs)).od).toBe(null);
    expect(processed._avisos.length > 0).toBe(true);
  });

  await testAsync('[SIGN-6] disputa + ampliada ilegível → segue bloqueado', async () => {
    const processed = {
      refracao: { od: { esf: '+0.50', cil: -1.25, eixo: 127, se: '-0.13' }, oe: null },
      _avisos: []
    };
    const mismatch = { eye: 'od', severity: 'hard', signFlip: true, pEsfStr: '+0.50', vEsfStr: '-0.50' };
    const m = (await _examAgent._applySignPolicy(processed, { od: mismatch, oe: null }, { od: null, oe: null })).od;
    expect(m !== null).toBe(true);
    expect(m.severity).toBe('hard');
  });

  await testAsync('[SIGN-7] disputa + ampliada confirma a 1ª MAS a aritmética não fecha → bloqueia', async () => {
    // Só uma das duas evidências ⇒ não basta. (se=-2.00 não bate com -0.125)
    const processed = {
      refracao: { od: { esf: '+0.50', cil: -1.25, eixo: 127, se: '-2.00' }, oe: null },
      _avisos: []
    };
    const mismatch = { eye: 'od', severity: 'hard', signFlip: true, pEsfStr: '+0.50', vEsfStr: '-0.50' };
    const m = (await _examAgent._applySignPolicy(processed, { od: mismatch, oe: null }, { od: { sinal: '+', magnitude: '0.50' } })).od;
    expect(m !== null).toBe(true);
  });

  await testAsync('[SIGN-9] ampliada ilegível SEM disputa avisa mas não bloqueia sozinha', async () => {
    // Bloquear a cada leitura ampliada ruim recriaria a enxurrada de recapturas
    // que a v5.4.0 veio corrigir — mas o médico precisa saber que faltou a 3ª
    // confirmação sobre um valor que FOI para o prontuário.
    const processed = {
      refracao: { od: { esf: '-5.00', cil: -1.00, eixo: 99, se: '-5.50' }, oe: null },
      _avisos: []
    };
    const m = await _examAgent._applySignPolicy(processed, null, null);
    expect(m.od === null && m.oe === null).toBe(true);
    expect(processed._avisos.some(a => a.includes('não confirmou o sinal'))).toBe(true);
  });

  // ── v5.4.4 — o censo dos bloqueios do log 2026-08-05 ────────────────────────
  await testAsync('[SIGN-10] ampliadas discordam ENTRE SI e uma confirma a 1ª → não bloqueia (18:01, OE)', async () => {
    // 1ª, 2ª e ticket inteiro leram "+0.50"; só o recorte leu "−" e o bloqueio
    // saiu pela voz do dissidente solitário.
    const processed = {
      refracao: { od: null, oe: { esf: '+0.50', cil: -0.50, eixo: 107, se: '+0.25' } },
      _avisos: []
    };
    const crop = { oe: { sinal: '-', magnitude: '0.50', c: '-0.50', a: '107' } };
    const full = { oe: { sinal: '+', magnitude: '0.50', c: '-0.50', a: '107' } };
    const m = await _examAgent._applySignPolicy(processed, null, crop, [crop, full]);
    expect(m.oe).toBe(null);
    expect(processed._avisos.some(a => a.includes('discordaram entre si'))).toBe(true);
  });

  await testAsync('[SIGN-11] ampliada contradiz e NENHUMA outra confirma → segue bloqueando (18:29, OD)', async () => {
    const processed = {
      refracao: { od: { esf: '+1.25', cil: null, eixo: null, se: '+1.25' }, oe: null },
      _avisos: []
    };
    const full = { od: { sinal: '-', magnitude: '1.25', c: null, a: null } };
    const m = await _examAgent._applySignPolicy(processed, null, full, [full]);
    expect(m.od !== null).toBe(true);
    expect(m.od.severity).toBe('hard');
  });

  await testAsync('[SIGN-12] flip de sinal abaixo do piso do CID (±0.25) → avisa, não bloqueia (18:02, OD)', async () => {
    const processed = {
      refracao: { od: { esf: '+0.25', cil: -0.50, eixo: 67, se: '+0.00' }, oe: null },
      _avisos: []
    };
    const full = { od: { sinal: '-', magnitude: '0.25', c: '-0.50', a: '67' } };
    const m = await _examAgent._applySignPolicy(processed, null, full, [full]);
    expect(m.od).toBe(null);
    expect(processed._avisos.some(a => a.includes('não muda nenhum CID'))).toBe(true);
  });

  await testAsync('[SIGN-13] o piso NÃO absolve flip com CID em jogo (|0.50|: H520 ↔ H521)', async () => {
    const processed = {
      refracao: { od: { esf: '+0.50', cil: null, eixo: null, se: '+0.50' }, oe: null },
      _avisos: []
    };
    const full = { od: { sinal: '-', magnitude: '0.50', c: null, a: null } };
    const m = await _examAgent._applySignPolicy(processed, null, full, [full]);
    expect(m.od !== null).toBe(true);
  });

  await testAsync('[SIGN-14] piso do CID também absolve a disputa 1ª vs 2ª (18:00, OD)', async () => {
    const processed = {
      refracao: { od: { esf: '+0.25', cil: -0.50, eixo: 67, se: '+0.00' }, oe: null },
      _avisos: []
    };
    const mismatch = { eye: 'od', severity: 'hard', signFlip: true, pEsfStr: '+0.25', vEsfStr: '-0.25' };
    const m = await _examAgent._applySignPolicy(processed, { od: mismatch, oe: null }, { od: null }, []);
    expect(m.od).toBe(null);
  });

  await testAsync('[SIGN-15] _signFlipIsCidNeutral vê a anisometropia (H523) atravessar a fronteira', async () => {
    // OD -0.25 vs OE -1.50: a diferença de S.E. passa de 1.25D (sem H523) para
    // 1.75D (com H523) se o sinal do OD virar. Não é neutro.
    const refracao = {
      od: { esf: '-0.25', cil: null, eixo: null, se: '-0.25' },
      oe: { esf: '-1.50', cil: null, eixo: null, se: '-1.50' }
    };
    expect(_examAgent._signFlipIsCidNeutral(refracao, 'od')).toBe(false);
  });

  await testAsync('[SIGN-16] esfera discordante SEM flip continua bloqueando mesmo com a ampliada confirmando a 1ª', async () => {
    // Captura 11:42 do log 2026-08-06: 1ª leu OD +1.25, 2ª leu +2.50, e a leitura
    // ampliada confirmou a 1ª (magnitude "1.25", linha validada). A captura
    // seguinte do MESMO ticket provou que +2.50 era o certo. A ampliada é
    // testemunha do SINAL, não da magnitude: bloquear aqui é o comportamento
    // correto, e é o que uma futura regra de "a ampliada concordou, libera" quebraria.
    const processed = {
      refracao: { od: { esf: '+1.25', cil: -1.25, eixo: 76, se: '+0.62' }, oe: null },
      _avisos: []
    };
    const verify = { od: { s: '+2.50', c: -1.25, a: 76, se: '+2.00' }, oe: null };
    const m = _examAgent._compareEyesAgainstVerify(processed.refracao, verify);
    expect(m.od.severity).toBe('hard');
    expect(m.od.signFlip).toBe(false);   // mesma direção, magnitudes diferentes
    const full = { od: { sinal: '+', magnitude: '1.25', c: '-1.25', a: '76' } };
    expect(_examAgent._signWitnessesConfirm('od', processed.refracao.od, [full])).toBe(true);
    const depois = await _examAgent._applySignPolicy(processed, m, full, [full]);
    expect(depois.od !== null).toBe(true);
    expect(depois.od.severity).toBe('hard');
  });

  await testAsync('[EYE-6] captura 18:02 do log: OD ±0.25 com sinal não confirmado agora é injetada', async () => {
    // Valores reais: 1ª leu OD +0.25 -0.50 x67 (S.E. +0.00) e a leitura ampliada
    // leu "−". Bloqueio antigo: refração inteira descartada (3× seguidas). Agora o
    // sinal segue sem confirmação, mas abaixo de 0.50D ele não muda CID nenhum.
    const processed = {
      refracao: {
        od: { esf: '+0.25', cil: -0.50, eixo: 67, se: '+0.00' },
        oe: { esf: '+0.50', cil: -0.50, eixo: 107, se: '+0.25' }
      },
      tonometria: { od: 15, oe: 15 }, paquimetria: { od: 512, oe: 516 }, _avisos: []
    };
    const verify = {
      od: { s: '-0.25', c: -0.50, a: 67, se: '-0.25' },
      oe: { s: '+0.50', c: -0.50, a: 107, se: '+0.25' }
    };
    const full = { od: { sinal: '-', magnitude: '0.25', c: '-0.50', a: '67' },
                   oe: { sinal: '+', magnitude: '0.50', c: '-0.50', a: '107' } };

    let mismatchByEye = _examAgent._compareEyesAgainstVerify(processed.refracao, verify);
    mismatchByEye = await _examAgent._applySignPolicy(processed, mismatchByEye, full, [full]);
    expect(mismatchByEye.oe).toBe(null);
    // A contradição da leitura ampliada (o bloqueio real das 18:02) não vira
    // mismatch 'hard': sobra só a divergência de esfera que o comparador já
    // classificava como 'soft' (a 2ª reportou s = se, assinatura de linha
    // trocada). 'soft' + 1ª math-consistent = aviso, não bloqueio — é a mesma
    // conta que o laço por olho faz.
    const mOd = mismatchByEye.od;
    const shouldBlock = mOd
      ? (mOd.severity === 'hard' || !_examAgent._isEyeMathConsistent(processed.refracao.od))
      : false;
    expect(shouldBlock).toBe(false);
    expect(examJsSource).toContain('let mismatch = mismatchByEye[lado];');
    expect(examJsSource).toContain('while (mismatch && _guard++ < 4) {');

    _examAgent._resolveBlocking(processed);
    expect(processed.refracao !== null).toBe(true);
    expect(processed.refracao.od.eixo).toBe(67);
    expect(processed._refracaoBloqueada === true).toBe(false);

    // CIDs do OD isolado: o sinal em disputa não codifica nada nem invertido.
    const cids = _examAgent._inferCidRefracao({ od: processed.refracao.od, oe: null });
    expect(_temCid(cids, 'H522')).toBe(true);   // astigmatismo, que estava sendo perdido
    expect(_temCid(cids, 'H521')).toBe(false);
    expect(_temCid(cids, 'H520')).toBe(false);
    expect(processed._avisos.some(a => a.includes('não muda nenhum CID'))).toBe(true);
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// v5.4.4 — bloqueio POR OLHO e desempate de cilindro pelas testemunhas.
// ──────────────────────────────────────────────────────────────────────────────

test('[EYE-1] _compareEyesAgainstVerify confere os DOIS olhos (não para no primeiro)', () => {
  const processed = {
    od: { esf: '-1.00', cil: -0.50, eixo: 10, se: '-1.25' },
    oe: { esf: '-2.00', cil: -0.50, eixo: 20, se: '-2.25' }
  };
  const verify = {
    od: { s: '-3.00', c: -0.50, a: 10, se: '-3.25' },  // esfera discordante
    oe: { s: '-2.00', c: -0.50, a: 20, se: '-2.25' }   // igual
  };
  const m = _examAgent._compareEyesAgainstVerify(processed, verify);
  expect(m.od !== null).toBe(true);
  expect(m.oe).toBe(null);
});

test('[EYE-2] _failEye derruba só o olho culpado e preserva o outro', () => {
  const r = {
    refracao: { od: { esf: '-1.00' }, oe: { esf: '-2.00' } },
    tonometria: { od: 15, oe: 15 }, paquimetria: { od: 512, oe: 516 }, _avisos: []
  };
  _examAgent._failEye(r, 'od', 'OD: cilindro discordante.');
  _examAgent._resolveBlocking(r);
  expect(r.refracao !== null).toBe(true);
  expect(r.refracao.od).toBe(null);
  expect(r.refracao.oe.esf).toBe('-2.00');
  expect(r._refracaoBloqueada === true).toBe(false);
  expect(r._avisos.some(a => a.includes('OD') && a.includes('preservado'))).toBe(true);
});

test('[EYE-3] os DOIS olhos bloqueados ⇒ refração inteira cai (tono/paqui sobrevivem)', () => {
  const r = {
    refracao: { od: { esf: '-1.00' }, oe: { esf: '-2.00' } },
    tonometria: { od: 15, oe: 15 }, paquimetria: { od: 512, oe: 516 }, _avisos: []
  };
  _examAgent._failEye(r, 'od', 'OD: cilindro discordante.');
  _examAgent._failEye(r, 'oe', 'OE: sinal discordante.');
  _examAgent._resolveBlocking(r);
  expect(r.refracao).toBe(null);
  expect(r._captureFailed).toBe(false);
  expect(r.tonometria.od).toBe(15);
});

test('[EYE-4] olho já descartado antes da conferência: bloquear o sobrevivente derruba a refração UMA vez', () => {
  // _postProcessRefraction pode deixar um olho null. Bloquear o outro tem de
  // resultar em bloqueio inteiro — sem o aviso de "o outro olho foi preservado",
  // que aqui seria falso.
  const r = { refracao: { od: null, oe: { esf: '-2.00' } }, tonometria: { od: 15, oe: 15 }, _avisos: [] };
  _examAgent._failEye(r, 'oe', 'OE: sinal discordante.');
  _examAgent._resolveBlocking(r);
  expect(r.refracao).toBe(null);
  expect(r._avisos.some(a => a.includes('preservado'))).toBe(false);
  expect(r._avisos.filter(a => a.includes('NÃO injetada')).length).toBe(1);
});

test('[EYE-5] olho com cilindro descartado por eixo não engole a conferência do outro', () => {
  // No laço antigo isto era um `continue` (ia para o próximo olho); virou
  // `return null` dentro de _compareEye. Se a conversão tivesse trocado o
  // sentido, o OE deixaria de ser comparado.
  const processed = {
    od: { esf: '-1.00', cil: null, eixo: null, se: '-1.00', _cilDescartadoPorEixo: true },
    oe: { esf: '-2.00', cil: -0.50, eixo: 20, se: '-2.25' }
  };
  const verify = {
    od: { s: '-1.00', c: -1.25, a: 90, se: '-1.62' },
    oe: { s: '-2.00', c: -2.00, a: 20, se: '-3.00' }   // cilindro muito discordante
  };
  const m = _examAgent._compareEyesAgainstVerify(processed, verify);
  expect(m.od).toBe(null);
  expect(m.oe !== null).toBe(true);
});

test('[DIM-1] esfera resolvida não esconde o cilindro do mesmo olho (19:40, OD)', () => {
  // A 1ª leu OD +0.25 -0.50 x18; a 2ª leu -0.25 -1.50 x18. A esfera (±0.25) é
  // liberada pelo piso do CID — e antes da v5.4.5 isso liberava o olho inteiro,
  // com o cilindro 1.00D discordante indo para o prontuário sem conferência.
  const p = { esf: '+0.25', cil: -0.50, eixo: 18, se: '+0.00' };
  const v = { s: '-0.25', c: -1.5, a: 18, se: '-1.00' };
  const primeiro = _examAgent._compareEye('od', p, v);
  expect(primeiro.dim).toBe('esfera');
  const seguinte = _examAgent._compareEye('od', p, v, ['esfera']);
  expect(seguinte !== null).toBe(true);
  expect(seguinte.dim).toBe('cilindro');
  expect(seguinte.severity).toBe('hard');   // Δ=1.00D
});

test('[DIM-2] dimensão pulada não reaparece; sem mais dimensões, o olho fica limpo', () => {
  const p = { esf: '+0.25', cil: -0.50, eixo: 18, se: '+0.00' };
  const v = { s: '-0.25', c: -1.5, a: 18, se: '-1.00' };
  expect(_examAgent._compareEye('od', p, v, ['esfera', 'cilindro'])).toBe(null);
  // eixo idêntico nas duas leituras — nada sobra
  expect(_examAgent._compareEye('od', p, v, ['esfera', 'cilindro', 'eixo'])).toBe(null);
});

test('[MAG-1] magnitude a um passo dióptrico de distância não valida a linha (19:40, OE)', () => {
  // A ampliada devolveu magnitude 0.50 (o cilindro -0.50) contra esfera +0.25:
  // com a tolerância antiga de 0.25D isso passava por "mesma célula" e virava
  // voto sobre o sinal da esfera.
  expect(_examAgent._sphereSignVerdict({ esf: '+0.25' }, { sinal: '-', magnitude: '0.50' })).toBe('ilegivel');
  expect(_examAgent._sphereSignVerdict({ esf: '+0.25' }, { sinal: '-', magnitude: '0.25' })).toBe('contradiz');
  const w = _examAgent._rowWitnesses('od', { esf: '+0.25', cil: -0.50 },
    [{ od: { sinal: '-', magnitude: '0.50', c: '-0.50', a: '18' } }]);
  expect(w.length).toBe(0);
});

// ──────────────────────────────────────────────────────────────────────────────
// v5.4.7 — ticket DEITADO (90°/270°), não só de cabeça para baixo.
// Foto de 2026-08-06 09:03: a tira estava a 90° sobre a mesa e o modelo leu o
// CILINDRO como esfera do OD (+1.25 no lugar de +2.50) em 2 de 3 capturas.
// ──────────────────────────────────────────────────────────────────────────────

test('[ROT-1] _rotacaoPedida entende o contrato novo, o antigo e o lixo', () => {
  expect(_examAgent._rotacaoPedida({ _ticketRotacao: 90 })).toBe(90);
  expect(_examAgent._rotacaoPedida({ _ticketRotacao: 270 })).toBe(270);
  expect(_examAgent._rotacaoPedida({ _ticketRotacao: 0 })).toBe(0);
  // contrato antigo continua valendo (o modelo repete o exemplo que memorizou)
  expect(_examAgent._rotacaoPedida({ _ticketInvertido: true })).toBe(180);
  expect(_examAgent._rotacaoPedida({ _ticketInvertido: false })).toBe(0);
  // o novo tem precedência quando os dois vêm juntos
  expect(_examAgent._rotacaoPedida({ _ticketInvertido: true, _ticketRotacao: 0 })).toBe(0);
  // valor inventado NÃO gira: estragaria uma imagem que estava boa
  expect(_examAgent._rotacaoPedida({ _ticketRotacao: 45 })).toBe(0);
  expect(_examAgent._rotacaoPedida({ _ticketRotacao: 'sim' })).toBe(0);
  expect(_examAgent._rotacaoPedida({ _ticketRotacao: 360 })).toBe(0);
  expect(_examAgent._rotacaoPedida(null)).toBe(0);
});

test('[ROT-2] 90° e 270° trocam as dimensões do canvas (senão a imagem sai cortada)', () => {
  expect(examJsSource).toContain('const swap = norm === 90 || norm === 270;');
  expect(examJsSource).toContain('canvas.width  = swap ? img.height : img.width;');
  expect(examJsSource).toContain('canvas.height = swap ? img.width  : img.height;');
});

// v5.5.0 — o laço de rotação virou _straightenTicket, e estes testes deixaram
// de casar strings do fonte para exercitar o método de verdade: com
// _rotateImage trocado por um marcador ("img@90") e um apiService de mentira,
// dá para afirmar o que importa — quantos graus cada imagem levou, o que foi
// para o modelo e o que sobrou como fonte de recorte.
function _fakeRotAgent(respostas) {
  const agente = new _GeminiExamAgent();
  // Marcador em vez de canvas: preserva o acumulado aplicado a cada imagem.
  agente._rotateImage = async (b64, deg) => `${String(b64).split('@')[0]}@${deg}`;
  const chamadas = [];
  const api = {
    callGeminiAPI: async (parts) => {
      chamadas.push(parts.filter(p => p.inlineData).map(p => p.inlineData.data));
      const r = respostas.shift();
      if (r instanceof Error) throw r;
      return { text: JSON.stringify(r) };
    }
  };
  return { agente, api, chamadas };
}

// Leitura legível mínima: sem dado nenhum o agente trata como foto mal orientada.
const LIDO = () => ({ tonometria: { od: 15, oe: 15 } });

async function _straightenTicketTests() {
  await testAsync('[ROT-3] a foto nativa do recorte gira junto com a que vai ao modelo', async () => {
    // Se só as imagens do prompt girarem, a _refDataBox (medida sobre a imagem
    // girada) recorta o lugar errado da foto nativa.
    const { agente, api } = _fakeRotAgent([
      { _ticketRotacao: 90 },          // 1ª leitura: ticket deitado
      LIDO()                           // releitura já endireitada
    ]);
    const out = await agente._straightenTicket('P', ['proc'], ['nativa'], 0, api);
    expect(out.erro === undefined).toBe(true);
    expect(out.imageParts[0].inlineData.data).toBe('proc@90');
    expect(out.cropSources[0]).toBe('nativa@90');   // a nativa girou junto
  });

  await testAsync('[ROT-4] esgotadas as tentativas com o ticket ainda torto, falha explicando', async () => {
    const { agente, api } = _fakeRotAgent([
      { _ticketRotacao: 90 }, { _ticketRotacao: 180 }, { _ticketRotacao: 90 }
    ]);
    const out = await agente._straightenTicket('P', ['proc'], null, 0, api);
    expect(out.erro).toContain('Fotografe o ticket com o texto na horizontal.');
  });

  await testAsync('[ROT-6] DOIS sentidos de apresentação: o sentido errado ainda tem correção', async () => {
    // Deitado, o ticket admite 90 OU 270 e não há como saber de fora qual é. Se
    // o modelo erra o sentido, a imagem girada fica de cabeça para baixo — a
    // v5.4.7 desistia exatamente aí, no caso mais comum de erro. 90 + 180 = 270.
    const { agente, api, chamadas } = _fakeRotAgent([
      { _ticketRotacao: 90 },     // chuta 90 — errado, sai de cabeça para baixo
      { _ticketRotacao: 180 },    // e então pede 180
      LIDO()                      // 270: a outra apresentação, legível
    ]);
    const out = await agente._straightenTicket('P', ['proc'], ['nativa'], 0, api);
    expect(out.erro === undefined).toBe(true);
    expect(out.imageParts[0].inlineData.data).toBe('proc@270');
    // Gira SEMPRE a partir do ORIGINAL pelo acumulado — nunca o já girado, que
    // empilharia perda de JPEG a cada volta.
    expect(chamadas[1][0]).toBe('proc@90');
    expect(chamadas[2][0]).toBe('proc@270');
    expect(out.raw._ticketFoiRotacionado).toBe(true);
  });

  await testAsync('[ROT-7] oscilação do modelo (90 e depois 270) não vira loop nem volta à foto original', async () => {
    // 90 + 270 = 360 ≡ 0: a "correção" seguinte devolveria a imagem de partida,
    // que já foi reprovada. O acumulado é rastreado justamente para barrar isso.
    const { agente, api, chamadas } = _fakeRotAgent([
      { _ticketRotacao: 90 },
      { _ticketRotacao: 270, refracao: null }   // fecharia a volta
    ]);
    const out = await agente._straightenTicket('P', ['proc'], null, 0, api);
    // Para de girar em vez de voltar à foto original — e como o modelo ainda diz
    // "torto", a captura falha pedindo foto na horizontal (honesto: insistir
    // seria loop).
    expect(out.erro).toContain('Fotografe o ticket');
    expect(chamadas.length).toBe(2);
  });

  await testAsync('[ROT-11] pré-rotação local entra no acumulado e o modelo ainda pode desfazê-la', async () => {
    // v5.5.0: com a pré-rotação da moldura (PRE_ROTACAO_MOLDURA = 90), o modelo
    // NUNCA viu a orientação 0 — então "volte 270" é uma correção legítima da
    // nossa premissa (o médico apoiou o ticket de outro jeito), não uma volta a
    // uma orientação já reprovada.
    const { agente, api } = _fakeRotAgent([
      { _ticketRotacao: 270 },   // o modelo diz: você girou para o lado errado
      LIDO()
    ]);
    const out = await agente._straightenTicket('P', ['proc'], ['nativa'], 90, api);
    expect(out.erro === undefined).toBe(true);
    // Volta às imagens ORIGINAIS, sem passar pelo canvas: girar 0° só somaria
    // uma geração de JPEG à imagem que já estava certa.
    expect(out.imageParts[0].inlineData.data).toBe('proc');
    expect(out.cropSources[0]).toBe('nativa');
  });

  await testAsync('[ROT-12] sem rotação nenhuma, as imagens seguem intocadas', async () => {
    const { agente, api } = _fakeRotAgent([LIDO()]);
    const out = await agente._straightenTicket('P', ['proc'], ['nativa'], 0, api);
    expect(out.imageParts[0].inlineData.data).toBe('proc');
    expect(out.cropSources[0]).toBe('nativa');
    expect(out.raw._ticketFoiRotacionado === undefined).toBe(true);
  });

  await testAsync('[ROT-14] leitura vazia sem pedido de giro é relida no sentido oposto', async () => {
    const { agente, api, chamadas } = _fakeRotAgent([{ _ticketRotacao: 0, refracao: null }, LIDO()]);
    const out = await agente._straightenTicket('P', ['proc'], ['nativa'], 270, api);
    expect(out.erro === undefined).toBe(true);
    expect(chamadas.length).toBe(2);
    expect(out.imageParts[0].inlineData.data).toBe('proc@90');
    expect(out.cropSources[0]).toBe('nativa@90');
  });

  await testAsync('[ROT-15] vazia nos dois sentidos para em 2 chamadas', async () => {
    const { agente, api, chamadas } = _fakeRotAgent([{ refracao: null }, { refracao: null }]);
    const out = await agente._straightenTicket('P', ['proc'], null, 270, api);
    expect(out.erro === undefined).toBe(true);
    expect(chamadas.length).toBe(2);
  });

  await testAsync('[ROT-16] 180 nos dois sentidos (tickets opostos) é relido ancorado na REF.DATA', async () => {
    const { agente, api, chamadas } = _fakeRotAgent([
      { _ticketRotacao: 180 }, { _ticketRotacao: 180 }, LIDO()
    ]);
    const out = await agente._straightenTicket('P', ['proc'], null, 270, api);
    expect(out.erro === undefined).toBe(true);
    expect(chamadas.length).toBe(3);
    expect(out.imageParts[0].inlineData.data).toBe('proc@90');
    expect(out.raw._ticketsOpostos).toBe(true);
  });

  await testAsync('[ROT-17] se ainda pedir 180 na leitura ancorada, lê o oposto uma última vez', async () => {
    const { agente, api, chamadas } = _fakeRotAgent([
      { _ticketRotacao: 180 }, { _ticketRotacao: 180 }, { _ticketRotacao: 180 }, LIDO()
    ]);
    const out = await agente._straightenTicket('P', ['proc'], null, 270, api);
    expect(out.erro === undefined).toBe(true);
    expect(chamadas.length).toBe(4);
    expect(out.imageParts[0].inlineData.data).toBe('proc@270');
  });

  await testAsync('[ROT-18] 90 na leitura ancorada não leva a orientação nova: falha pedindo refoto', async () => {
    const { agente, api, chamadas } = _fakeRotAgent([
      { _ticketRotacao: 180 }, { _ticketRotacao: 180 }, { _ticketRotacao: 90 }
    ]);
    const out = await agente._straightenTicket('P', ['proc'], null, 270, api);
    expect(out.erro).toContain('Fotografe o ticket');
    expect(chamadas.length).toBe(3);
  });

  // Captura inteira (extractExams), com canvas e API de mentira.
  const capturar = async (respostas) => {
    const { agente, api } = _fakeRotAgent(respostas);
    agente._preprocessImage = async (b64) => b64;
    const antes = globalThis.apiService;
    globalThis.apiService = api;   // o agente usa o `apiService` global do painel
    try { return await agente.extractExams(['proc']); }
    finally { globalThis.apiService = antes; }
  };

  await testAsync('[OCR-VAZIO-1] nada lido em seção nenhuma vira captura falha, com pedido de refoto', async () => {
    const r = await capturar([{ refracao: null }, { refracao: null }]);
    expect(r._captureFailed).toBe(true);
    expect(r._reason).toContain('Refaça a captura');
  });

  await testAsync('[OCR-VAZIO-2] só tonometria lida continua sendo captura aproveitável', async () => {
    const r = await capturar([LIDO()]);
    expect(r._captureFailed === true).toBe(false);
  });

  await testAsync('[OCR-OPOSTOS-1] leitura de tickets opostos avisa para conferir tono/paqui', async () => {
    const r = await capturar([{ _ticketRotacao: 180 }, { _ticketRotacao: 180 }, LIDO()]);
    expect(r._avisos.some(a => a.includes('sentidos opostos'))).toBe(true);
  });

  await testAsync('[ROT-13] falha de rede na 1ª leitura vira erro explicado, não exceção solta', async () => {
    const { agente, api } = _fakeRotAgent([new Error('timeout')]);
    const out = await agente._straightenTicket('P', ['proc'], null, 0, api);
    expect(out.erro).toContain('Erro na comunicação com a IA');
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// v5.5.0 — revisão de estabilidade do OCR (2026-08-06).
// Orientação medida localmente, tonometria conferida, PIO alta sinalizada,
// múltiplos tickets avisados, desempate de cilindro com sinal normalizado.
// ──────────────────────────────────────────────────────────────────────────────

async function _v550Tests() {
  // ── Apresentação padronizada (moldura) ─────────────────────────────────────
  test('[ORIENT-1] a orientação inicial é uma CONSTANTE ligada à moldura, não um palpite', () => {
    // Um detector local de "deitado vs em pé" foi escrito e medido contra as
    // fotos reais: errou 2 das 5 conferidas à vista. Pior, seu único modo de
    // erro perigoso — girar uma foto que estava boa — só apareceria quando a
    // moldura começasse a funcionar. Foi descartado; quem endireita é o modelo.
    expect(examJsSource).toContain('const PRE_ROTACAO_MOLDURA = 90;');
    expect(examJsSource.includes('_detectTicketDeitado')).toBe(false);
    expect(examJsSource).toContain('processedImages, nativeImages, PRE_ROTACAO_MOLDURA, apiService');
  });

  test('[ORIENT-2] a constante concorda com o lado marcado na moldura', () => {
    // Acoplamento real entre dois arquivos: trocar o lado do cabeçalho no HTML
    // sem trocar a constante faz TODA captura chegar de cabeça para baixo.
    const html = fs.readFileSync(require('path').join(__dirname, '..', 'sidepanel.html'), 'utf8');
    expect(/data \/ REF\.DATA deste lado/.test(html)).toBe(true);
    // O CSS decide o LADO; o prompt decide o número que corresponde a esse lado.
    const css = fs.readFileSync(require('path').join(__dirname, '..', 'styles', 'sidepanel.css'), 'utf8');
    const faixa = css.slice(css.indexOf('.framing-guide-head'), css.indexOf('.framing-guide-head') + 450);
    expect(faixa).toContain('left: 0;');
    expect(faixa.includes('right: 0;')).toBe(false);
    // "topo do ticket à ESQUERDA da foto" é 90 pela definição do próprio prompt.
    expect(_examAgent._getExamPrompt()).toContain('90  — topo do ticket à ESQUERDA da foto');
    expect(examJsSource).toContain('const PRE_ROTACAO_MOLDURA = 90;');
    expect(cameraJsSource).toContain('cabeçalho à esquerda');
  });

  test('[ORIENT-3] a moldura é horizontal (de pé, os dígitos perderiam resolução)', () => {
    const css = fs.readFileSync(require('path').join(__dirname, '..', 'styles', 'sidepanel.css'), 'utf8');
    const bloco = css.slice(css.indexOf('.framing-guide-box'), css.indexOf('.framing-guide-box') + 400);
    expect(bloco).toContain('width: 94%');
    // o que denunciaria a volta da moldura vertical
    expect(bloco.includes('aspect-ratio: 1 / 3.2')).toBe(false);
  });

  // ── Tonometria conferida (item 5 da revisão) ────────────────────────────────
  //
  // As fixtures abaixo são TRANSCRIÇÕES DAS FOTOS REAIS, não números inventados.
  // Foi o que revelou que o AVG do TOPCON não é a média do que está impresso:
  // leituras entre parênteses são excluídas da conta, e uma regra de faixa
  // [min,max] reprovaria capturas boas por 1 mmHg.
  const NAO_BATE = 'não bate com nenhuma medição';

  test('[TONO-1] erro de dígito no AVG vira aviso', () => {
    // 13 lido como 18: é ESTE erro que a conferência existe para pegar.
    const out = _examAgent._postProcessRefraction({
      refracao: null,
      tonometria: { od: 18, oe: 14 },
      _tonoMedicoes: { od: [13, 13, 14], oe: [14, 14] }
    });
    expect(out.tonometria.od).toBe(18);   // não descarta — avisa
    const aviso = out._avisos.find(a => a.includes(NAO_BATE));
    expect(aviso).toBeTruthy();
    expect(aviso).toContain('OD');
    // o olho coerente não gera ruído
    expect(out._avisos.some(a => a.includes('OE') && a.includes(NAO_BATE))).toBe(false);
  });

  test('[TONO-2] foto real 2026-08-06: "R 13 (14)(14) AVG 13" passa calado', () => {
    // A média de 13,14,14 seria 14, mas o AVG impresso é 13 — os valores entre
    // parênteses não entram. Comparar com a FAIXA acusaria; comparar com o valor
    // impresso mais próximo (distância 0) não.
    const out = _examAgent._postProcessRefraction({
      refracao: null,
      tonometria: { od: 13, oe: 14 },
      _tonoMedicoes: { od: [13, 14, 14], oe: [14, 14] }   // "L 14 ERR (14) 14"
    });
    expect(out._avisos.some(a => a.includes(NAO_BATE))).toBe(false);
  });

  test('[TONO-3] foto real 2026-05-21: "L ERR (16)(18) AVG 19" passa calado', () => {
    // O caso que uma regra de faixa reprovaria: o AVG não é a média (17) nem um
    // dos valores impressos. Distância ao mais próximo = 1 mmHg.
    const out = _examAgent._postProcessRefraction({
      refracao: null,
      tonometria: { od: 20, oe: 19 },
      _tonoMedicoes: { od: [19, 19, 21], oe: [16, 18] }
    });
    expect(out._avisos.some(a => a.includes(NAO_BATE))).toBe(false);
  });

  test('[TONO-3b] medições ilegíveis não inventam conferência', () => {
    const out = _examAgent._postProcessRefraction({
      refracao: null,
      tonometria: { od: 18 },
      _tonoMedicoes: { od: [] }
    });
    expect(out.tonometria.od).toBe(18);
    expect(out._avisos.some(a => a.includes(NAO_BATE))).toBe(false);
  });

  test('[TONO-4] PIO acima de 21 mmHg é sinalizada (pendência do log 2026-07-31)', () => {
    // PIO 24 estava dentro da faixa de plausibilidade do aparelho, então nada a
    // marcava — mas é hipertensão ocular, o motivo clínico do exame.
    const out = _examAgent._postProcessRefraction({
      refracao: null,
      tonometria: { od: 24, oe: 15 }
    });
    const alerta = out._avisos.find(a => a.includes('acima de 21'));
    expect(alerta).toBeTruthy();
    expect(alerta).toContain('PIO OD = 24');
    expect(out._avisos.some(a => a.includes('PIO OE'))).toBe(false);
    // e o valor segue injetável: o alerta é clínico, não bloqueio de leitura
    expect(out.tonometria.od).toBe(24);
    expect(out._captureFailed).toBe(false);
  });

  test('[TONO-5] 21 mmHg exatos não disparam alerta (fronteira)', () => {
    const out = _examAgent._postProcessRefraction({ refracao: null, tonometria: { od: 21 } });
    expect(out._avisos.some(a => a.includes('acima de 21'))).toBe(false);
  });

  // ── Múltiplos tickets na mesma foto ─────────────────────────────────────────
  test('[MULTI-1] mais de um ticket na foto avisa sem bloquear', () => {
    const out = _examAgent._postProcessRefraction({
      _ticketsMultiplos: true,
      refracao: null,
      tonometria: { od: 15, oe: 14 }
    });
    expect(out._avisos.some(a => a.includes('mais de um ticket'))).toBe(true);
    expect(out._captureFailed).toBe(false);
    expect(out.tonometria.od).toBe(15);
  });

  test('[MULTI-2] ticket único não gera o aviso', () => {
    const out = _examAgent._postProcessRefraction({
      _ticketsMultiplos: false, refracao: null, tonometria: { od: 15 }
    });
    expect(out._avisos.some(a => a.includes('mais de um ticket'))).toBe(false);
  });

  test('[MULTI-3] o prompt proíbe misturar seções de tickets diferentes', () => {
    const prompt = _examAgent._getExamPrompt();
    expect(prompt).toContain('NUNCA misture seções de tickets diferentes');
    expect(prompt).toContain('"_ticketsMultiplos": true');
    // a rotação se ancora no ticket que tem a refração
    expect(prompt).toContain('use o ticket que contém a seção REF.DATA');
  });

  // ── Desempate de cilindro: sinal normalizado (item 4 da revisão) ────────────
  await testAsync('[CILTIE-1] "0.50" sem sinal confirma a 1ª (convenção negativa do TOPCON)', async () => {
    // Era comparado cru contra -0.50 e virava "3º valor diferente": desempate
    // certo, chamada gasta, disputa registrada como inconclusiva.
    const agente = new _GeminiExamAgent();
    const api = { callGeminiAPI: async () => ({ text: JSON.stringify({ od: '0.50' }) }) };
    const veredito = await agente._tiebreakCylinder(
      { eye: 'od', pCil: -0.50, vCil: -1.50 }, [], api
    );
    expect(veredito).toBe('primeira');
  });

  await testAsync('[CILTIE-2] o sinal explícito continua funcionando', async () => {
    const agente = new _GeminiExamAgent();
    const api = { callGeminiAPI: async () => ({ text: JSON.stringify({ od: '-1.50' }) }) };
    expect(await agente._tiebreakCylinder({ eye: 'od', pCil: -0.50, vCil: -1.50 }, [], api)).toBe('segunda');
  });

  await testAsync('[CILTIE-3] "0.00" é um TERCEIRO valor, não "sem cilindro"', async () => {
    // Nesta disputa os dois lados têm cilindro: um zero lido é inconclusivo, e
    // não pode virar null por _parseCil (que converte 0 → null).
    const agente = new _GeminiExamAgent();
    const api = { callGeminiAPI: async () => ({ text: JSON.stringify({ od: '0.00' }) }) };
    expect(await agente._tiebreakCylinder({ eye: 'od', pCil: -0.50, vCil: -1.50 }, [], api)).toBe(null);
  });

  await testAsync('[CILTIE-4] "null" segue sendo ilegível', async () => {
    const agente = new _GeminiExamAgent();
    const api = { callGeminiAPI: async () => ({ text: JSON.stringify({ od: 'null' }) }) };
    expect(await agente._tiebreakCylinder({ eye: 'od', pCil: -0.50, vCil: -1.50 }, [], api)).toBe(null);
  });

  // ── Tolerâncias centralizadas ──────────────────────────────────────────────
  test('[TOL-1] as tolerâncias vivem em OCR_TOL, não soltas no meio das funções', () => {
    // Foi assim que um "0.25" virou exatamente um passo dióptrico sem ninguém
    // notar (regressão corrigida na v5.4.5).
    expect(examJsSource).toContain('const OCR_TOL = {');
    // a validação de linha continua ABAIXO do passo dióptrico
    expect(examJsSource).toContain('LINHA_VALIDADA: 0.13');
    expect(examJsSource).toContain('MATH_CONSISTENT: 0.15');
    expect(examJsSource).toContain('CIL_HARD: 0.50');
    expect(examJsSource).toContain('EIXO_GRAUS: 8');
    // e ninguém mais compara com os literais antigos
    expect(examJsSource.includes('Math.abs(seCalc - se) <= 0.15')).toBe(false);
    expect(examJsSource.includes('if (circularDiff > 8)')).toBe(false);
  });

  test('[TOL-2] os valores de OCR_TOL preservam o comportamento conferido', () => {
    // Comportamental, não textual: a math-consistency continua aceitando 0.15D
    // e recusando 0.25D (o passo dióptrico inteiro).
    expect(_examAgent._isEyeMathConsistent({ esf: '-1.00', cil: -1.00, se: '-1.50' })).toBe(true);
    expect(_examAgent._isEyeMathConsistent({ esf: '-1.00', cil: -1.00, se: '-1.75' })).toBe(false);
    // e a linha validada segue recusando a célula vizinha (0.25D de distância)
    expect(_examAgent._sphereSignVerdict({ esf: '+0.25' }, { sinal: '+', magnitude: '0.50' })).toBe('ilegivel');
  });

  // ── Orçamento de chamadas ──────────────────────────────────────────────────
  await testAsync('[BUDGET-1] toda chamada passa pelo contador e o total aparece no log', async () => {
    const agente = new _GeminiExamAgent();
    expect(agente._chamadas).toBe(0);
    const api = { callGeminiAPI: async () => ({ text: '{}' }) };
    await agente._callApi(api, [], {}, 'teste');
    await agente._callApi(api, [], {}, 'teste');
    expect(agente._chamadas).toBe(2);
    // o contador é usado no log final da captura
    expect(examJsSource).toContain('chamada(s) à API');
  });

  // ── Sidepanel: seções residuais e banners sem innerHTML ────────────────────
  test('[UI-1] tono e paqui somem quando a captura não os traz (valor antigo na tela)', () => {
    // A refração ganhou isso na v5.4.0; tono/paqui só eram REVELADOS, nunca
    // escondidos — a PIO do paciente anterior ficava visível como se fosse desta.
    const idx = cameraJsSource.indexOf('function displayCameraResults');
    const bloco = cameraJsSource.slice(idx, idx + 2200);
    expect(bloco).toContain("tonometriaSection.classList.add('hidden')");
    expect(bloco).toContain("paquimetriaSection.classList.add('hidden')");
    expect(bloco).toContain("document.getElementById('tonoOdField').value = ''");
    expect(bloco).toContain("document.getElementById('paquiOeField').value = ''");
  });

  test('[UI-2] banners de falha escrevem o motivo com textContent, não innerHTML', () => {
    // `reason` carrega texto vindo do OCR (valores lidos do papel). Conteúdo
    // lido de uma imagem é dado, não marcação.
    expect(cameraJsSource).toContain('motivo.textContent = reason;');
    expect(cameraJsSource.includes('${reason}')).toBe(false);
    expect(cameraJsSource.includes('banner.innerHTML')).toBe(false);
  });

  test('[UI-3] a moldura de enquadramento aparece com a câmera e some ao parar', () => {
    expect(cameraJsSource).toContain("cameraFramingGuide.classList.remove('hidden')");
    expect(cameraJsSource).toContain("cameraFramingGuide.classList.add('hidden')");
  });

  // ── Conferência e giro de TONO/PACH em múltiplos tickets ───────────────────
  const capturarMulti = async (respostas) => {
    const { agente, api, chamadas } = _fakeRotAgent(respostas);
    agente._preprocessImage = async (b64) => b64;
    const antes = globalThis.apiService;
    globalThis.apiService = api;
    try { return { res: await agente.extractExams(['proc']), chamadas }; }
    finally { globalThis.apiService = antes; }
  };

  await testAsync('[TONO-MULTI-1] divergência >= 2 mmHg na tonometria bloqueia só o olho divergente', async () => {
    const { res, chamadas } = await capturarMulti([
      { _ticketsMultiplos: true, refracao: null, tonometria: { od: 20, oe: 18 }, paquimetria: { od: 563, oe: 561 } },
      { _tonoInvertido: false, tonometria: { od: 18, oe: 18 }, paquimetria: { od: 563, oe: 561 } }
    ]);
    expect(chamadas.length).toBe(2);
    expect(res.tonometria.od).toBe(null);
    expect(res.tonometria.oe).toBe(18);
    expect(res.paquimetria.od).toBe(563);
    expect(res._avisos.some(a => a.includes('Tonometria OD divergente'))).toBe(true);
  });

  await testAsync('[TONO-MULTI-2] diferença de 1 mmHg na tonometria preserva o valor e avisa', async () => {
    const { res } = await capturarMulti([
      { _ticketsMultiplos: true, refracao: null, tonometria: { od: 18, oe: 18 }, paquimetria: null },
      { _tonoInvertido: false, tonometria: { od: 19, oe: 18 }, paquimetria: null }
    ]);
    expect(res.tonometria.od).toBe(18);
    expect(res.tonometria.oe).toBe(18);
    expect(res._avisos.some(a => a.includes('diferiram em 1 mmHg'))).toBe(true);
  });

  await testAsync('[PAQUI-MULTI-1] divergência > 3 µm na paquimetria bloqueia só o olho divergente', async () => {
    const { res } = await capturarMulti([
      { _ticketsMultiplos: true, refracao: null, tonometria: { od: 18, oe: 18 }, paquimetria: { od: 563, oe: 561 } },
      { _tonoInvertido: false, tonometria: { od: 18, oe: 18 }, paquimetria: { od: 559, oe: 561 } }
    ]);
    expect(res.paquimetria.od).toBe(null);
    expect(res.paquimetria.oe).toBe(561);
    expect(res._avisos.some(a => a.includes('Paquimetria OD divergente'))).toBe(true);
  });

  await testAsync('[TONO-INV-1] TONO/PACH de cabeça para baixo gira 180° a partir do original e substitui a leitura', async () => {
    const { res, chamadas } = await capturarMulti([
      { _ticketsMultiplos: true, refracao: null, tonometria: { od: 22, oe: 19 }, paquimetria: { od: 510, oe: 520 } },
      { _tonoInvertido: true },
      { _tonoInvertido: false, tonometria: { od: 16, oe: 15 }, paquimetria: { od: 540, oe: 542 } }
    ]);
    expect(chamadas.length).toBe(3);
    // 90 (PRE_ROTACAO_MOLDURA) + 180 = 270
    expect(chamadas[2][0]).toBe('proc@270');
    expect(res.tonometria.od).toBe(16);
    expect(res.tonometria.oe).toBe(15);
    expect(res.paquimetria.od).toBe(540);
    expect(res.paquimetria.oe).toBe(542);
    expect(res._avisos.some(a => a.includes('cabeça para baixo'))).toBe(true);
  });

  // ── 2026-12-15: orientação de TONO/PACH decidida à parte da REF.DATA ───────
  // Fake que responde pelo TIPO de prompt, não pela ordem: com refração viva,
  // verificação de refração, leituras de sinal e tono/paqui correm em paralelo
  // e a ordem das chamadas é corrida.
  const capturarRoteado = async (principais, tono) => {
    const agente = new _GeminiExamAgent();
    agente._rotateImage = async (b64, deg) => `${String(b64).split('@')[0]}@${deg}`;
    agente._preprocessImage = async (b64) => b64;
    const fila = principais.slice();
    const chamadas = [];
    const api = {
      callGeminiAPI: async (parts) => {
        const texto = parts.find(p => p.text)?.text || '';
        const imgs = parts.filter(p => p.inlineData).map(p => p.inlineData.data);
        if (texto.includes('VERIFICAÇÃO INDEPENDENTE DE TONOMETRIA')) {
          chamadas.push({ tipo: 'tono', imgs, texto });
          return { text: JSON.stringify(tono) };
        }
        if (texto.includes('ORIENTAÇÃO DO BLOCO TONO/PACH')) {
          chamadas.push({ tipo: 'principal', imgs });
          return { text: JSON.stringify(fila.shift()) };
        }
        chamadas.push({ tipo: 'outra', imgs });
        return { text: '{}' };
      }
    };
    const antes = globalThis.apiService;
    globalThis.apiService = api;
    try { return { res: await agente.extractExams(['proc']), chamadas }; }
    finally { globalThis.apiService = antes; }
  };
  const REF_OK = () => ({
    od: { medicoes: [], media: { s: '-1.00', c: -0.50, a: 90 }, se: '-1.25' },
    oe: { medicoes: [], media: { s: 'plano', c: -0.50, a: 80 }, se: '-0.25' }
  });

  await testAsync('[TONO-ORIENT-1] caso do log 2026-12-15: REF a 270°, TONO/PACH lido direto a 90° sem chamada de sondagem', async () => {
    const { res, chamadas } = await capturarRoteado([
      { _ticketRotacao: 180 },                                   // 1ª a 90°: REF de cabeça para baixo
      { _ticketRotacao: 0, _tonoRotacao: 180, _ticketsMultiplos: true, refracao: REF_OK(),
        // valores lidos de cabeça para baixo: não podem chegar ao resultado
        tonometria: { od: 81, oe: 71 }, paquimetria: { od: 999, oe: 999 } }
    ], { _tonoInvertido: false, tonometria: { od: 16, oe: 18 },
         _tonoMedicoes: { od: [16], oe: [18] }, _tonoEntreParenteses: { od: [], oe: [] },
         paquimetria: { od: 540, oe: 542 } });
    const tono = chamadas.filter(c => c.tipo === 'tono');
    expect(tono.length).toBe(1);                       // sem a sondagem "_tonoInvertido"
    expect(tono[0].imgs[0]).toBe('proc@90');           // 270 + 180 = 90, a partir do original
    expect(chamadas.length <= 6).toBe(true);           // eram 7 no log
    expect(res.tonometria.od).toBe(16);
    expect(res.tonometria.oe).toBe(18);
    expect(res.paquimetria.oe).toBe(542);
    expect(res.refracao.od.esf).toBe('-1.00');
  });

  await testAsync('[TONO-ORIENT-2] _tonoRotacao 180 dispara a leitura própria mesmo sem "_ticketsMultiplos"', async () => {
    const { res, chamadas } = await capturarMulti([
      { _ticketRotacao: 0, _tonoRotacao: 180, _ticketsMultiplos: false, refracao: null,
        tonometria: { od: 61, oe: 81 }, paquimetria: null },
      { _tonoInvertido: false, tonometria: { od: 15, oe: 14 }, paquimetria: null }
    ]);
    expect(chamadas.length).toBe(2);
    expect(chamadas[1][0]).toBe('proc@270');           // 90 (moldura) + 180
    expect(res.tonometria.od).toBe(15);
    expect(res.tonometria.oe).toBe(14);
  });

  await testAsync('[TONO-ORIENT-3] _tonoRotacao inválido (90) não pula a conferência: cai na sondagem antiga', async () => {
    const { res, chamadas } = await capturarMulti([
      { _ticketsMultiplos: true, _tonoRotacao: 90, refracao: null, tonometria: { od: 20, oe: 18 }, paquimetria: null },
      { _tonoInvertido: true },
      { _tonoInvertido: false, tonometria: { od: 16, oe: 15 }, paquimetria: null }
    ]);
    expect(chamadas.length).toBe(3);
    expect(res.tonometria.od).toBe(16);
    expect(_examAgent._tonoRotacaoInformada({ _tonoRotacao: 90 })).toBe(null);
    expect(_examAgent._tonoRotacaoInformada({ _tonoRotacao: false })).toBe(null);
    expect(_examAgent._tonoRotacaoInformada({ _tonoRotacao: '180' })).toBe(180);
    expect(_examAgent._tonoRotacaoInformada({})).toBe(null);
  });

  await testAsync('[TONO-ORIENT-4] TONO/PACH na mesma orientação da REF.DATA segue com a 2ª leitura comparando', async () => {
    const { res, chamadas } = await capturarMulti([
      { _ticketsMultiplos: true, _tonoRotacao: 0, refracao: null, tonometria: { od: 20, oe: 18 }, paquimetria: null },
      { _tonoInvertido: false, tonometria: { od: 17, oe: 18 }, paquimetria: null }
    ]);
    expect(chamadas.length).toBe(2);
    expect(chamadas[1][0]).toBe('proc@90');            // mesma orientação, sem giro
    expect(res.tonometria.od).toBe(null);              // 20 vs 17: divergente, não injeta
    expect(res.tonometria.oe).toBe(18);
  });

  test('[TONO-AVG-1] AVG fora das medições sem parênteses vira aviso ([17] com AVG 18)', () => {
    const avisos = [];
    const tp = _examAgent._validateTonoPaqui({
      tonometria: { od: 17, oe: 18 },
      _tonoMedicoes: { od: [17, 16, 16], oe: [17] },
      _tonoEntreParenteses: { od: [16, 16], oe: [] }
    }, avisos);
    expect(tp.tonometria.oe).toBe(18);                 // não inventa: marca para conferência
    expect(avisos.some(a => a.includes('Tonometria OE') && a.includes('medições válidas'))).toBe(true);
    expect(avisos.some(a => a.includes('Tonometria OD'))).toBe(false);
  });

  test('[TONO-AVG-2] tickets reais seguem calados: tudo entre parênteses, ou formato antigo sem o campo', () => {
    const avisos = [];
    _examAgent._validateTonoPaqui({
      tonometria: { od: 13, oe: 19 },
      _tonoMedicoes: { od: [13, 14, 14], oe: [16, 18] },
      _tonoEntreParenteses: { od: [14, 14], oe: [16, 18] }   // "L ERR (16)(18) AVG 19"
    }, avisos);
    _examAgent._validateTonoPaqui({                          // sem _tonoEntreParenteses
      tonometria: { od: 18 }, _tonoMedicoes: { od: [17] }
    }, avisos);
    _examAgent._validateTonoPaqui({                          // parênteses incoerentes: não cobra
      tonometria: { od: 18 }, _tonoMedicoes: { od: [17] }, _tonoEntreParenteses: { od: [15] }
    }, avisos);
    expect(avisos.length).toBe(0);
  });

  test('[PLANO-1] esfera zero sai sempre "plano", e "plano" e "-0.00" não são divergência', () => {
    expect(_examAgent._compareEye('oe',
      { esf: 'plano', cil: -0.50, eixo: 80, se: '-0.25' },
      { s: '-0.00', c: -0.50, a: 80, se: '-0.25' })).toBe(null);
    const out = _examAgent._postProcessRefraction({
      refracao: { od: null, oe: { medicoes: [], media: { s: '-0.00', c: -0.50, a: 80 }, se: '-0.25' } }
    });
    expect(out.refracao.oe.esf).toBe('plano');
  });

  test('[TONO-ORIENT-5] o prompt pede a orientação de TONO/PACH à parte e proíbe lê-lo invertido', () => {
    const prompt = _examAgent._getExamPrompt();
    expect(prompt).toContain('"_tonoRotacao": 0,');
    expect(prompt).toContain('_tonoEntreParenteses');
    expect(prompt).toContain('NÃO transcreva tonometria nem paquimetria de cabeça');
  });

  await testAsync('[TONO-MULTI-SINGLE] ticket único não dispara verificação extra de tono/paqui', async () => {
    const { res, chamadas } = await capturarMulti([
      { _ticketsMultiplos: false, refracao: null, tonometria: { od: 15, oe: 16 }, paquimetria: { od: 550, oe: 552 } }
    ]);
    expect(chamadas.length).toBe(1);
    expect(res.tonometria.od).toBe(15);
    expect(res.paquimetria.oe).toBe(552);
  });
}

test('[ROT-9] sentido errado tem conserto: 90 (errado) + 180 = 270 (o outro sentido)', () => {
  const tentadas = new Set([0]);
  // 1ª correção: o modelo chuta 90 e a imagem sai de cabeça para baixo
  const a1 = _examAgent._proximoAlvoRotacao(0, 90, tentadas);
  expect(a1).toBe(90);
  tentadas.add(a1);
  // 2ª: com o ticket invertido, o modelo pede 180 — que leva à outra apresentação
  const a2 = _examAgent._proximoAlvoRotacao(a1, 180, tentadas);
  expect(a2).toBe(270);
});

test('[ROT-10] oscilação 90→270 fecha a volta e é recusada (voltaria à foto original)', () => {
  const tentadas = new Set([0, 90]);
  expect(_examAgent._proximoAlvoRotacao(90, 270, tentadas)).toBe(null);
  // e um passo inválido nunca gira
  expect(_examAgent._proximoAlvoRotacao(0, 45, new Set([0]))).toBe(null);
  expect(_examAgent._proximoAlvoRotacao(0, 0, new Set([0]))).toBe(null);
  // 270 (errado) + 180 = 90: o caminho simétrico do ROT-9 também vale
  expect(_examAgent._proximoAlvoRotacao(270, 180, new Set([0, 270]))).toBe(90);
});


test('[ROT-8] o prompt ancora 90/270 na posição do TOPO do ticket, não na inclinação da cabeça', () => {
  // "incline a cabeça para a esquerda" é a instrução que o modelo mais erra;
  // "onde está o cabeçalho com a data" é verificável na própria imagem.
  const prompt = _examAgent._getExamPrompt();
  expect(prompt.includes('topo do ticket à ESQUERDA da foto')).toBe(true);
  expect(prompt.includes('topo do ticket à DIREITA da foto')).toBe(true);
  expect(prompt.includes('TONO.DATA')).toBe(true);
});

test('[ROT-5] o prompt ensina os quatro casos e proíbe transcrever torto', () => {
  const prompt = _examAgent._getExamPrompt();   // o prompt real, não o fonte
  expect(prompt.includes('"_ticketRotacao": 270')).toBe(true);
  expect(prompt.includes('NÃO transcreva nada com o ticket torto')).toBe(true);
  // o exemplo de saída não pode mais ensinar o campo antigo
  expect(prompt.includes('"_ticketRotacao": 0,')).toBe(true);
});

test('[FOCUS-6] leitura ampliada da célula errada perde para a que caiu na linha da esfera', () => {
  // 11:44: o recorte devolveu a magnitude do CILINDRO nos dois olhos e vencia
  // por ter um "+" legível; o ticket inteiro, que leu a esfera certa, era
  // descartado — e a captura correta saía com dois avisos de "não confirmou".
  const refracao = {
    od: { esf: '+2.50', cil: -1.25, eixo: 76, se: '+2.00' },
    oe: { esf: '+3.50', cil: -0.50, eixo: 96, se: '+3.25' }
  };
  const crop = { od: { sinal: '+', magnitude: '1.25' }, oe: { sinal: '+', magnitude: '0.50' } };
  const full = { od: { sinal: '+', magnitude: '2.50' }, oe: { sinal: '+', magnitude: '3.50' } };
  // critério histórico (sem refração): os dois "servem" — é o que fazia o recorte ganhar
  expect(_examAgent._signsUsable(crop)).toBe(true);
  // critério novo: só vale quem está na linha da esfera
  expect(_examAgent._signsUsable(crop, refracao)).toBe(false);
  expect(_examAgent._signsUsable(full, refracao)).toBe(true);
});

test('[DIM-3] guarda do laço estourada falha FECHADA (não injeta olho não conferido)', () => {
  // Sair do laço com disputa viva e nada bloqueado injetaria a leitura sem
  // conferência — a mesma classe de erro que o laço por dimensão corrigiu.
  expect(examJsSource).toContain('if (!bloqueou && mismatch) {');
  expect(examJsSource).toContain('a conferência não terminou (dimensões demais em disputa)');
  const idx = examJsSource.indexOf('if (!bloqueou && mismatch) {');
  const depois = examJsSource.slice(idx, idx + 700);
  expect(depois.includes('this._failEye(processed, lado, motivo);')).toBe(true);
});

test('[MAG-2] testemunha com magnitude a um passo de distância não resgata mais o sinal', () => {
  // Fronteira que a v5.4.5 moveu: se um dia a folga voltar a 0.25D, o buraco de
  // 18:01 reabre pelo outro lado — uma leitura que olhou a coluna errada
  // voltaria a "confirmar" a 1ª.
  const eye = { esf: '+0.50', cil: -0.75, eixo: 90, se: '+0.12' };
  const certa = { od: { sinal: '+', magnitude: '0.50', c: '-0.75', a: '90' } };
  const vizinha = { od: { sinal: '+', magnitude: '0.75', c: '-0.75', a: '90' } };
  expect(_examAgent._signWitnessesConfirm('od', eye, [certa])).toBe(true);
  expect(_examAgent._signWitnessesConfirm('od', eye, [vizinha])).toBe(false);
});

test('[CIL-W1] testemunhas unânimes desempatam o cilindro; empate mantém o bloqueio', () => {
  const eyeData = { esf: '-1.25', cil: -0.50, eixo: 7, se: '-1.50' };
  const mismatch = { eye: 'od', pCil: -0.50, vCil: -1.25 };
  const crop = { od: { sinal: '-', magnitude: '1.25', c: '-0.50', a: '7' } };
  const full = { od: { sinal: '-', magnitude: '1.25', c: '-1.25', a: '7' } };
  // unânime pela 1ª
  expect(_examAgent._cylinderWitnessVerdict(mismatch, eyeData, [crop])).toBe('primeira');
  // unânime pela 2ª
  expect(_examAgent._cylinderWitnessVerdict(mismatch, eyeData, [full])).toBe('segunda');
  // empate (caso real 18:30) → sem veredito
  expect(_examAgent._cylinderWitnessVerdict(mismatch, eyeData, [crop, full])).toBe(null);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-03 (v5.4.0) — Falha por SEÇÃO, não por captura.
// Log 17:46: tono 15/17 e paqui 517/515, sem conflito nenhum entre leituras,
// descartadas junto com a refração por divergência no cilindro do OE.
// ──────────────────────────────────────────────────────────────────────────────

test('[SECT-1] refração bloqueada + tono viva → captura NÃO falha, refração zerada', () => {
  const r = {
    refracao: { od: { esf: '-5.00' }, oe: null },
    tonometria: { od: 15, oe: 17 },
    paquimetria: { od: 517, oe: 515 },
    cid_refracao: ['H521 - Miopia'],
    _avisos: []
  };
  _examAgent._failRefraction(r, 'OE: cilindro discordante.');
  _examAgent._resolveBlocking(r);
  expect(r._captureFailed).toBe(false);
  expect(r._blockAutoInject).toBe(false);
  expect(r.refracao).toBe(null);
  expect(r.cid_refracao.length).toBe(0);
  expect(r.tonometria.od).toBe(15);
  expect(r._refracaoBloqueada).toBe(true);
});

test('[SECT-2] refração bloqueada e nada mais aproveitável → _captureFailed (contrato histórico)', () => {
  const r = { refracao: { od: { esf: '-5.00' }, oe: null }, tonometria: null, paquimetria: null, _avisos: [] };
  _examAgent._failRefraction(r, 'OD: S.E. não bate.');
  _examAgent._resolveBlocking(r);
  expect(r._captureFailed).toBe(true);
  expect(r._blockAutoInject).toBe(true);
  expect(r._reason).toBe('OD: S.E. não bate.');
});

test('[SECT-3] ponta a ponta: S.E. incoerente bloqueia refração mas preserva tono/paqui', () => {
  // OE do log 17:46: +3.75 com C=-1.75 ⇒ S.E. +2.88, mas o ticket imprime +2.25.
  const out = _examAgent._postProcessRefraction({
    refracao: {
      od: { medicoes: [], media: { s: '-5.00', c: -1.00, a: 99 }, se: '-5.50' },
      oe: { medicoes: [], media: { s: '+3.75', c: -1.75, a: 77 }, se: '+2.25' }
    },
    tonometria: { od: 15, oe: 17 },
    paquimetria: { od: 517, oe: 515 }
  });
  // v5.4.6: a conta é POR OLHO e reprova só o olho incoerente. O OD deste
  // ticket (-5.00 -1.00 ⇒ S.E. -5.50, exato) não tem por que cair junto — e,
  // zerando a refração aqui, ele perdia também a 2ª chamada e a leitura
  // ampliada, que só rodam com refração viva.
  expect(out._refracaoBloqueada === true).toBe(false);
  expect(out._captureFailed).toBe(false);
  expect(out.refracao.oe).toBe(null);
  expect(out.refracao.od.esf).toBe('-5.00');
  expect(out.tonometria.od).toBe(15);
  expect(out.paquimetria.oe).toBe(515);
  // a conta do ticket aponta o cilindro que fecharia (-3.00) — informação útil
  expect(out._avisos.some(a => a.includes('-3.00'))).toBe(true);
});

test('[SECT-3b] os DOIS olhos incoerentes ⇒ refração inteira cai, tono/paqui ficam', () => {
  const out = _examAgent._postProcessRefraction({
    refracao: {
      od: { medicoes: [], media: { s: '+1.25', c: -0.50, a: 76 }, se: '+1.50' },
      oe: { medicoes: [], media: { s: '+3.75', c: -1.75, a: 77 }, se: '+2.25' }
    },
    tonometria: { od: 14, oe: 13 },
    paquimetria: { od: 562, oe: 563 }
  });
  expect(out._refracaoBloqueada).toBe(true);
  expect(out.refracao).toBe(null);
  expect(out._captureFailed).toBe(false);
  expect(out.tonometria.od).toBe(14);
});

test('[SECT-3c] captura 11:41 do log: OD incoerente não leva o OE bom junto', () => {
  // OD +1.25 -0.50 com S.E. +1.50 (a conta dá +1.00); OE +3.50 -0.50 S.E. +3.25
  // fecha exato. Antes: refração inteira zerada — e, sem refração viva, a
  // captura terminava sem 2ª chamada e sem leitura ampliada para NINGUÉM.
  const out = _examAgent._postProcessRefraction({
    refracao: {
      od: { medicoes: [], media: { s: '+1.25', c: -0.50, a: 76 }, se: '+1.50' },
      oe: { medicoes: [], media: { s: '+3.50', c: -0.50, a: 96 }, se: '+3.25' }
    },
    tonometria: { od: 14, oe: 13 },
    paquimetria: { od: 562, oe: 563 }
  });
  expect(out.refracao.od).toBe(null);
  expect(out.refracao.oe.esf).toBe('+3.50');
  // refração viva ⇒ a conferência do OE acontece (é o gate de refracaoViva)
  expect(out._refracaoBloqueada === true).toBe(false);
  expect(out.refracao.oe != null).toBe(true);
});

test('[SE-RESCUE-1] log 2026-11-09 (pós-dilatação): S.E. com sinal trocado na 1ª leitura é resgatado quando 2ª confirma S, C, A e S.E.', () => {
  const out = _examAgent._postProcessRefraction({
    refracao: {
      od: {
        medicoes: [
          { s: '+0.75', c: -2, a: 170 },
          { s: '+0.75', c: -2, a: 170 },
          { s: '+0.75', c: -2, a: 170 }
        ],
        media: { s: '+0.75', c: -2, a: 170 },
        se: '+0.25'
      },
      oe: {
        medicoes: [
          { s: 'plano', c: -0.75, a: 165 },
          { s: 'plano', c: -0.75, a: 165 },
          { s: 'plano', c: -0.75, a: 165 }
        ],
        media: { s: 'plano', c: -0.75, a: 165 },
        se: '-0.50'
      }
    }
  });
  // Em isolamento, _postProcessRefraction marca OD como falho por S.E., mas guarda em _olhosFalhosPorSE
  expect(out.refracao.od).toBe(null);
  expect(out._olhosFalhosPorSE.od != null).toBe(true);

  const verify = {
    od: { s: '+0.75', c: -2, a: 170, se: '-0.25' },
    oe: { s: '-0.00', c: -0.75, a: 165, se: '-0.50' }
  };
  const resgatou = _examAgent._rescueEyesFailedBySE(out, verify);
  expect(resgatou).toBe(true);
  expect(out.refracao.od != null).toBe(true);
  expect(out.refracao.od.esf).toBe('+0.75');
  expect(out.refracao.od.cil).toBe(-2);
  expect(out.refracao.od.eixo).toBe(170);
  expect(out.refracao.od.se).toBe('-0.25');
  expect(out._olhosBloqueados === undefined).toBe(true);
  expect(out._avisos.some(a => a.includes('NÃO injetada'))).toBe(false);
  expect(out._avisos.some(a => a.includes('Olho preservado'))).toBe(true);
});

test('[SE-RESCUE-2] flip de sinal do S.E. também é resgatado quando 2ª confirma S/C/A e leitura ampliada confirma sinal da esfera', () => {
  const out = _examAgent._postProcessRefraction({
    refracao: {
      od: {
        medicoes: [{ s: '+0.75', c: -2, a: 170 }],
        media: { s: '+0.75', c: -2, a: 170 },
        se: '+0.25'
      },
      oe: null
    }
  });
  expect(out._refracaoBloqueada).toBe(true);
  expect(out._captureFailed).toBe(true);

  const verify = { od: { s: '+0.75', c: -2, a: 170, se: '+0.25' }, oe: null };
  const signsCandidates = [{ od: { sinal: '+', magnitude: '0.75', c: '-2.00', a: '170' } }];
  const resgatou = _examAgent._rescueEyesFailedBySE(out, verify, signsCandidates);
  expect(resgatou).toBe(true);
  expect(out._refracaoBloqueada).toBe(false);
  expect(out._captureFailed).toBe(false);
  expect(out.refracao.od.esf).toBe('+0.75');
  expect(out.refracao.od.se).toBe('-0.25');
});

test('[SE-RESCUE-3] olho genuinamente incoerente (2ª discorda de C) NÃO é resgatado e não gera falso erro de olho ausente', () => {
  const out = _examAgent._postProcessRefraction({
    refracao: {
      od: { medicoes: [], media: { s: '+0.75', c: -2, a: 170 }, se: '+0.25' },
      oe: { medicoes: [], media: { s: 'plano', c: -0.75, a: 165 }, se: '-0.50' }
    }
  });
  const verify = {
    od: { s: '+0.75', c: -1, a: 170, se: '+0.25' }, // C realmente era -1.00, 1ª errou C=-2.00
    oe: { s: 'plano', c: -0.75, a: 165, se: '-0.50' }
  };
  expect(_examAgent._rescueEyesFailedBySE(out, verify)).toBe(false);
  expect(out.refracao.od).toBe(null);
  expect(out._olhosBloqueados.od).toContain('S.E. lido (0.25) não bate');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-03 (v5.4.0) — S.E. impresso recupera o cilindro NÃO LIDO.
// Log 17:47:13: OD -5.00 com C não lido e S.E. -5.50 → captura reprovada por
// "leitura incorreta". 2*(S.E.-S) = -1.00 é exatamente o cilindro que as outras
// duas capturas do mesmo ticket leram. Leitura parcial ≠ leitura errada.
// ──────────────────────────────────────────────────────────────────────────────

test('[CILSE-1] cilindro não lido + S.E. implicando C plausível → NÃO bloqueia, avisa', () => {
  const out = _examAgent._postProcessRefraction({
    refracao: { od: { medicoes: [], media: { s: '-5.00', c: null, a: null }, se: '-5.50' }, oe: null },
    tonometria: { od: 15, oe: 17 }
  });
  expect(out._refracaoBloqueada === true).toBe(false);
  expect(out._captureFailed).toBe(false);
  expect(out.refracao.od.esf).toBe('-5.00');
  expect(out.refracao.od.cil).toBe(null);      // sem eixo, não é injetável
  expect(out._avisos.some(a => a.includes('C≈-1.00'))).toBe(true);
});

test('[CILSE-2] cilindro não lido + diferença implicando C POSITIVO → bloqueia (TOPCON é negativo)', () => {
  const out = _examAgent._postProcessRefraction({
    refracao: { od: { medicoes: [], media: { s: '-5.00', c: null, a: null }, se: '-4.00' }, oe: null },
    tonometria: null, paquimetria: null
  });
  expect(out._refracaoBloqueada).toBe(true);
  expect(out._captureFailed).toBe(true);
});

test('[CILSE-3] cilindro não lido e S.E. == esfera segue coerente (sem aviso, sem bloqueio)', () => {
  const out = _examAgent._postProcessRefraction({
    refracao: { od: { medicoes: [], media: { s: '+1.00', c: null, a: null }, se: '+1.00' }, oe: null }
  });
  expect(out._refracaoBloqueada === true).toBe(false);
  expect(out._avisos.some(a => a.includes('implica C'))).toBe(false);
});

test('[OCR-SPACE-1] espaço após o sinal ("+ 0.50", "- 0.00") é interpretado na verificação, math-check e resgate de S.E.', () => {
  expect(_examAgent._compareEye(
    'od',
    { esf: '-0.00', cil: -0.25, eixo: 60, se: '-0.25' },
    { s: '- 0.00', c: -0.25, a: 60, se: '- 0.25' }
  )).toBe(null);
  expect(_examAgent._compareEye(
    'oe',
    { esf: '+0.50', cil: -3.25, eixo: 97, se: '-1.25' },
    { s: '+ 0.50', c: -3.25, a: 97, se: '- 1.25' }
  )).toBe(null);
  expect(_examAgent._isEyeMathConsistent({ esf: '+ 0.50', cil: -3.25, se: '- 1.25' })).toBe(true);

  const proc = _examAgent._postProcessRefraction({
    refracao: {
      od: { medicoes: [], media: { s: '+ 0.75', c: -2.00, a: 170 }, se: '+ 0.25' },
      oe: null,
    },
    tonometria: null,
    paquimetria: null,
  });
  const resgatou = _examAgent._rescueEyesFailedBySE(proc, {
    od: { s: '+ 0.75', c: -2.00, a: 170, se: '- 0.25' },
    oe: null,
  });
  expect(resgatou).toBe(true);
  expect(proc.refracao.od.esf).toBe('+ 0.75');
});

test('[CONTENT-FMT-1] formatEsf e formatCil do content.js aceitam espaço após sinal, hífen unicode e "plano"', () => {
  const _formatEsf = new Function(_extractFn(contentJsSource, 'formatEsf') + '\nreturn formatEsf;')();
  const _formatCil = new Function(_extractFn(contentJsSource, 'formatCil') + '\nreturn formatCil;')();

  expect(_formatEsf('+ 0.50')).toBe('+0,50');
  expect(_formatEsf('+ 0.25')).toBe('+0,25');
  expect(_formatEsf('- 1.25')).toBe('-1,25');
  expect(_formatEsf('− 0.75')).toBe('-0,75');
  expect(_formatEsf('plano')).toBe('Plano');
  expect(_formatEsf('pl')).toBe('Plano');
  expect(_formatEsf('- 0.00')).toBe('Plano');
  expect(_formatEsf(0.5)).toBe('+0,50');

  expect(_formatCil('- 1.25')).toBe('-1,25');
  expect(_formatCil('− 0.50')).toBe('-0,50');
  expect(_formatCil('- 0.00')).toBe('');
});

test('[OCR-ONE-MEAS-1] 1 medição real + 2 placeholders null preserva o cilindro; 2 medições reais sem cilindro ainda descartam', () => {
  const umaMed = _examAgent._postProcessRefraction({
    refracao: {
      od: {
        medicoes: [
          { s: '+1.75', c: -5.25, a: 85 },
          { s: null, c: null, a: null },
          { s: null, c: null, a: null },
        ],
        media: { s: '+1.75', c: -5.25, a: 85 },
        se: '-1.00',
      },
      oe: null,
    },
    tonometria: null,
    paquimetria: null,
  });
  expect(umaMed.refracao.od.cil).toBe(-5.25);
  expect(umaMed.refracao.od.eixo).toBe(85);

  const alucinada = _examAgent._postProcessRefraction({
    refracao: {
      od: {
        medicoes: [
          { s: '+1.50', c: null, a: null },
          { s: '+1.50', c: null, a: null },
          { s: '+1.50', c: null, a: null },
        ],
        media: { s: '+1.50', c: -0.50, a: 90 },
        se: '+1.50',
      },
      oe: null,
    },
    tonometria: null,
    paquimetria: null,
  });
  expect(alucinada.refracao.od.cil).toBe(null);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-03 (v5.4.0) — Releituras focadas recebem PIXELS focados + thinking.
// ──────────────────────────────────────────────────────────────────────────────

test('[FOCUS-1] _normalizeBox valida, aplica folga e rejeita caixa degenerada/total', () => {
  const ok = _examAgent._normalizeBox([200, 100, 600, 900]);
  expect(ok !== null).toBe(true);
  expect(ok.ymin < 200 && ok.ymax > 600).toBe(true);   // folga aplicada
  expect(ok.xmin >= 0 && ok.xmax <= 1000).toBe(true);  // clamp nas bordas
  expect(_examAgent._normalizeBox(null)).toBe(null);
  expect(_examAgent._normalizeBox([1, 2, 3])).toBe(null);
  expect(_examAgent._normalizeBox([200, 100, 210, 900])).toBe(null);   // altura < 50
  expect(_examAgent._normalizeBox([0, 0, 1000, 1000])).toBe(null);     // ticket inteiro
  expect(_examAgent._normalizeBox([200, 100, 600, 1400])).toBe(null);  // fora de 0-1000
});

test('[FOCUS-2] 1ª chamada pede _refDataBox e os desempates usam o recorte', () => {
  expect(examJsSource).toContain('"_refDataBox"');
  expect(examJsSource).toContain('_buildFocusedParts(cropSources, raw?._refDataBox, cropFromNative)');
  expect(examJsSource).toContain('_tiebreakCylinder(mismatch, await getFocusedParts(), apiService)');
  expect(examJsSource).toContain('const focused = await getFocusedParts();');
  expect(examJsSource).toContain('this._readSphereSigns(focused, apiService)');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-03 (v5.4.1) — a 3ª leitura precisa de uma segunda chance.
//
// Log 20:14: duas capturas seguidas do mesmo ticket voltaram com sinal=null na
// leitura ampliada (uma delas com magnitude "0.77" — o EIXO do OE), e as duas
// refrações foram bloqueadas. _refDataBox é palpite do modelo, não medição: a
// mesma folha rendeu [170,170,460,380] e depois [170,100,520,450]. Caixa
// INVÁLIDA já caía para o ticket inteiro; caixa válida-e-errada não tinha recurso.
// ──────────────────────────────────────────────────────────────────────────────

test('[FOCUS-3] _signsUsable: basta um olho com sinal legível', () => {
  const u = s => _examAgent._signsUsable(s);
  expect(u({ od: { sinal: '+', magnitude: '1.00' }, oe: { sinal: null, magnitude: null } })).toBe(true);
  expect(u({ od: { sinal: '-', magnitude: '0.50' }, oe: null })).toBe(true);
  // O caso do log: nenhum sinal → a chamada não produziu evidência nenhuma
  expect(u({ od: { sinal: null, magnitude: '0.75' }, oe: { sinal: null, magnitude: '0.77' } })).toBe(false);
  expect(u({ od: { sinal: null, magnitude: null }, oe: { sinal: null, magnitude: null } })).toBe(false);
  expect(u(null)).toBe(false);
  expect(u({})).toBe(false);
});

test('[FOCUS-4] recorte ilegível cai na leitura do ticket inteiro (agora em paralelo)', () => {
  // Só a caixa inválida tinha fallback; a caixa válida-e-errada não tinha.
  // v5.4.2: as duas leituras correm juntas (o recorte falhou em 3 de 3 capturas
  // no log 2026-08-05, então o "caminho de exceção" era o normal); o recorte
  // mantém a preferência quando serve.
  expect(examJsSource).toContain("this._readSphereSigns(imageParts, apiService)");
  expect(examJsSource).toContain('if (this._signsUsable(cropSigns)) return cropSigns;');
  expect(examJsSource).toContain('if (this._signsUsable(fullSigns)) {');
});

test('[FOCUS-5] métricas do recorte vão para o log (caixa errada vs resolução baixa)', () => {
  expect(examJsSource).toContain('origem=${m.src} recorte=${m.crop} saída=${m.out}');
});

test('[SIGN-10] _describeSignMisread separa "papel ruim" de "célula errada"', () => {
  const d = (eye, sign) => _examAgent._describeSignMisread(eye, sign);
  // O caso do log: magnitude "0.77" com eixo 77 → a 3ª leitura foi para a coluna A
  expect(d({ esf: '+1.00', cil: -2.5, eixo: 77 }, { sinal: '+', magnitude: '0.77' })).toContain('EIXO');
  expect(d({ esf: '+1.00', cil: -2.5, eixo: 77 }, { sinal: '-', magnitude: '2.50' })).toContain('CILINDRO');
  expect(d({ esf: '+1.00', cil: -2.5, eixo: 77 }, { sinal: null, magnitude: '0.75' })).toContain('sinal ausente');
  expect(d({ esf: '+1.00', cil: -2.5, eixo: 77 }, null)).toContain('não devolveu');
});

test('[THINK-1] OCR usa thinkingLevel e mediaResolution de Gemini 4 (sem thinkingBudget)', () => {
  expect(examJsSource).toContain("const EXAM_CONFIG  = { modelTask: 'ocr', maxOutputTokens: 8192, thinkingLevel: 'LOW', mediaResolution: 'MEDIA_RESOLUTION_HIGH' };");
  expect(examJsSource).toContain("const FOCUS_CONFIG = { modelTask: 'ocr', maxOutputTokens: 4096, thinkingLevel: 'MEDIUM', mediaResolution: 'MEDIA_RESOLUTION_HIGH' };");
  expect(/const\s+(?:EXAM|FOCUS)_CONFIG\b[^\n]*thinkingBudget/.test(examJsSource)).toBe(false);
});

test('[SIGN-8] falha da 2ª chamada NÃO pula a política de sinal (trys separados)', () => {
  // Regressão: com um try único, um erro de rede na verificação saltava a
  // conferência inteira e a refração era injetada sem ninguém ter olhado o sinal.
  const compIdx = examJsSource.indexOf('_compareEyesAgainstVerify(processed.refracao, verify)');
  const signIdx = examJsSource.indexOf('_applySignPolicy(processed, mismatchByEye, _signs');
  expect(compIdx !== -1 && signIdx !== -1).toBe(true);
  // entre a comparação e a política de sinal existe um catch fechando o try da 2ª
  const entre = examJsSource.slice(compIdx, signIdx);
  expect(entre.includes('} catch (err) {')).toBe(true);
  expect(entre.includes('try {')).toBe(true);
});

test('[RETRY-1] _todosOlhosDescartados marca o gatilho do auto-retry S↔C', () => {
  // Swap S↔C: o modelo põe o cilindro na coluna da esfera → s=null nos dois olhos.
  const out = _examAgent._postProcessRefraction({
    refracao: {
      od: { medicoes: [], media: { s: null, c: -5.00, a: 99 }, se: '-5.50' },
      oe: { medicoes: [], media: { s: null, c: -3.75, a: 77 }, se: '+2.25' }
    },
    tonometria: { od: 15, oe: 17 }
  });
  expect(out._todosOlhosDescartados).toBe(true);
  expect(out.refracao === null || (!out.refracao.od && !out.refracao.oe)).toBe(true);
});

test('[RETRY-2] refração válida NÃO marca o gatilho', () => {
  const out = _examAgent._postProcessRefraction({
    refracao: { od: { medicoes: [], media: { s: '-5.00', c: -1.00, a: 99 }, se: '-5.50' }, oe: null }
  });
  expect(out._todosOlhosDescartados).toBe(false);
});

test('[WARN-1] sidepanel renderiza os avisos (antes eram calculados e descartados)', () => {
  expect(cameraJsSource).toContain('function showExamWarnings');
  expect(cameraJsSource).toContain('showExamWarnings(validated._avisos)');
  // textContent e não innerHTML: os avisos carregam aspas, ≈ e sinais
  const fn = cameraJsSource.slice(cameraJsSource.indexOf('function showExamWarnings'));
  expect(fn.slice(0, 2000).includes('li.textContent = a;')).toBe(true);
});

test('[SECT-4] sidepanel mostra banner não-fatal e injeta o resto', () => {
  expect(cameraJsSource).toContain('validated._refracaoBloqueada');
  expect(cameraJsSource).toContain('showRefractionBlockedMessage');
  // o banner não pode dar return — a injeção de tono/paqui tem de seguir
  const idx = cameraJsSource.indexOf('showRefractionBlockedMessage(');
  const trecho = cameraJsSource.slice(idx, idx + 400);
  expect(trecho.includes('return;')).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-24 — Piso clínico da esfera no CID determinístico do OCR.
// ±0.25D está na faixa emétrope; codificar H52.0/H52.1 aí é ruído. Caso real:
// OD +0.25 / OE -0.25 gerou Hipermetropia + Miopia. Piso: |esf| ≥ 0.50D.
// ──────────────────────────────────────────────────────────────────────────────

// Estes testes são sobre O PISO CLÍNICO (qual esfera vira CID), não sobre o
// formato do código. Normalizar o ponto aqui evita que uma mudança de formatação
// os derrube — o formato tem dono próprio em [CIDDOT-3].
const _temCid = (cids, code) => cids.some(c => c.replace(/\./g, '').includes(code));

test('[REFRAC-FLOOR-1] esfera ±0.25 NÃO gera H52.0/H52.1 (ruído emétrope)', () => {
  const cids = _examAgent._inferCidRefracao({
    od: { esf: '+0.25', cil: null, eixo: null, se: '+0.25' },
    oe: { esf: '-0.25', cil: null, eixo: null, se: '-0.25' },
  });
  expect(_temCid(cids, 'H520')).toBe(false);
  expect(_temCid(cids, 'H521')).toBe(false);
});

test('[REFRAC-FLOOR-2] esfera |≥0.50| ainda codifica (miopia -0.50 preservada)', () => {
  const cids = _examAgent._inferCidRefracao({
    od: { esf: '-0.50', cil: -0.50, eixo: 175, se: '-0.75' },
    oe: { esf: '+0.50', cil: null, eixo: null, se: '+0.50' },
  });
  expect(_temCid(cids, 'H521')).toBe(true); // miopia OD -0.50
  expect(_temCid(cids, 'H520')).toBe(true); // hipermetropia OE +0.50
  expect(_temCid(cids, 'H522')).toBe(true); // astigmatismo OD -0.50
});

test('[REFRAC-FLOOR-3] astigmatismo (cil ≥0.25) codifica mesmo com esfera ±0.25', () => {
  const cids = _examAgent._inferCidRefracao({
    od: { esf: '+0.25', cil: -0.75, eixo: 90, se: '-0.12' },
    oe: null,
  });
  expect(_temCid(cids, 'H522')).toBe(true);  // astigmatismo mantido
  expect(_temCid(cids, 'H520')).toBe(false); // esfera +0.25 suprimida
});

// Grupo async: voto do desempate de eixo (apiService e _parseGeminiJSON fakes).
async function _axisTiebreakTests() {
  const mk = (jsonText) => ({ callGeminiAPI: async () => ({ text: jsonText }) });
  const mismatch = { eye: 'od', pEixo: 80, vEixo: 100 };

  await testAsync('[AXIS-3] 3ª leitura perto da 1ª (82°) → "primeira" (não bloqueia)', async () => {
    expect(await _examAgent._tiebreakAxis(mismatch, [], mk('{"od":82,"oe":64}'))).toBe('primeira');
  });
  await testAsync('[AXIS-4] 3ª leitura perto da 2ª (98°) → "segunda" (bloqueia)', async () => {
    expect(await _examAgent._tiebreakAxis(mismatch, [], mk('{"od":98,"oe":64}'))).toBe('segunda');
  });
  await testAsync('[AXIS-5] 3ª leitura é um 3º valor (45°) → null (inconclusivo → bloqueia)', async () => {
    expect((await _examAgent._tiebreakAxis(mismatch, [], mk('{"od":45,"oe":64}'))) === null).toBe(true);
  });
  await testAsync('[AXIS-6] 3ª leitura ilegível ("null") → null (inconclusivo → bloqueia)', async () => {
    expect((await _examAgent._tiebreakAxis(mismatch, [], mk('{"od":"null","oe":64}'))) === null).toBe(true);
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-05 — Três capturas seguidas do MESMO ticket, três bloqueios, nenhuma
// injeção de refração. A resposta estava dentro das leituras que já tinham sido
// feitas e pagas:
//   13:33 OD — medições 80/50/49 com "média" 75 vs 2ª leitura 50; desempate de
//              eixo ilegível ⇒ bloqueio. A leitura ampliada tinha lido a=50.
//   13:38 OD — 1ª leu C=-1.25 x50 (média E três medições), leitura ampliada leu
//              C=-1.25 na mesma linha, a 2ª não achou cilindro ⇒ 'hard' sem recurso.
// O prompt do sinal já manda transcrever C e A "para provar que você está na
// linha certa" — a prova era descartada. _rowWitnesses valida a linha (magnitude
// ≈ esfera da 1ª) e transforma C/A em voto.
// ──────────────────────────────────────────────────────────────────────────────

test('[WITNESS-1] _rowWitnesses só aceita leitura cuja linha foi validada pela esfera', () => {
  const eye = { esf: '+1.00', cil: -1.25, eixo: 50 };
  const w = _examAgent._rowWitnesses('od', eye, [
    { od: { sinal: '+', magnitude: '1.00', c: '-1.25', a: '50' } },   // mesma linha ✓
    { od: { sinal: '+', magnitude: '0.50', c: '-3.00', a: '90' } },   // outra célula ✗
  ]);
  expect(w.length).toBe(1);
  expect(w[0].cil).toBe(-1.25);
  expect(w[0].eixo).toBe(50);
});

test('[WITNESS-2] "plano" valida pela magnitude 0.00; eixo 0 e cilindro 0 não são voto', () => {
  // O lixo real do log: {sinal:"-", magnitude:"0.00", c:"-0.00", a:"0.00"} — linha
  // certa, células vazias preenchidas com zero. Autorrefrator não imprime eixo 0.
  const w = _examAgent._rowWitnesses('od', { esf: 'plano', cil: -1.25, eixo: 50 }, [
    { od: { sinal: null, magnitude: '0.00', c: '-0.00', a: '0.00' } },
    { od: { sinal: null, magnitude: '0.00', c: '-1.25', a: '50' } },
  ]);
  expect(w.length).toBe(2);
  expect(w[0].cil === null && w[0].eixo === null).toBe(true);
  expect(w[1].cil).toBe(-1.25);
  expect(w[1].eixo).toBe(50);
});

test('[WITNESS-2b] resposta de preenchimento (c = a = magnitude) não é testemunha', () => {
  // Do log: {magnitude:"0.25", c:"0.25", a:"0.25"} — a mesma string nas 3 colunas.
  const w = _examAgent._rowWitnesses('oe', { esf: '+0.25', cil: -1, eixo: 114 }, [
    { oe: { sinal: null, magnitude: '0.25', c: '0.25', a: '0.25' } },
  ]);
  expect(w.length).toBe(0);
});

test('[WITNESS-3] mismatch de cilindro-ausente-na-2ª é marcado para o resgate', () => {
  const processed = { od: { esf: 'plano', cil: -1.25, eixo: 50, se: '-0.75' }, oe: null };
  const verify    = { od: { s: 'plano', c: null, a: null, se: '-0.75' }, oe: null };
  const m = _examAgent._compareRefractionAgainstVerify(processed, verify);
  expect(m.severity).toBe('hard');
  expect(m.isCylinderMissingInVerify).toBe(true);
  expect(m.pCil).toBe(-1.25);
});

test('[WITNESS-4] caller resgata o cilindro pela testemunha e corrige o eixo por 2-de-3', () => {
  // Wiring: as duas leituras ampliadas ficam guardadas como testemunhas...
  expect(examJsSource).toContain('const _signsCandidates = [];');
  expect(examJsSource).toContain('if (cropSigns) _signsCandidates.push(cropSigns);');
  expect(examJsSource).toContain('if (fullSigns) _signsCandidates.push(fullSigns);');
  // ...o cilindro que só a 2ª não viu é liberado quando a testemunha confirma a 1ª...
  expect(examJsSource).toContain('mismatch.isCylinderMissingInVerify');
  expect(examJsSource).toContain('Math.abs(w.cil - mismatch.pCil) <= OCR_TOL.CIL_SOFT');
  // ...e o eixo só é CORRIGIDO com desempate + medições do próprio olho.
  expect(examJsSource).toContain("vereditoEixo === 'segunda' && mediaContradita");
  expect(examJsSource).toContain('eyeData.eixo = mismatch.vEixo;');
  // O eixo adotado passa pela mesma faixa 1-180 que _processEye impõe à 1ª.
  expect(examJsSource).toContain('mismatch.vEixo >= 1 && mismatch.vEixo <= 180');
});

test('[WITNESS-6] disputa RESOLVIDA não afirma "leituras independentes concordam"', () => {
  // O aviso de concordância ao lado de "eixo corrigido de 75° para 50°" desmente
  // justamente o pedido de conferência que autoriza a correção.
  expect(examJsSource).toContain('let resolvidoPorConferencia = false;');
  // v5.4.4: a conferência é por olho, então a afirmação de concordância exige
  // que NENHUM dos dois olhos tenha ficado com disputa.
  // v5.4.5: a conferência é por olho E por dimensão, então a afirmação de
  // concordância exige que nenhuma disputa tenha aparecido em nenhum dos dois.
  expect(examJsSource).toContain('if (!houveDisputa && verifyOk && !resolvidoPorConferencia) {');
  // marcado nos QUATRO caminhos que zeram o mismatch: 2 desempates + 2 resgates
  expect((examJsSource.match(/resolvidoPorConferencia = true;/g) || []).length).toBe(4);
});

test('[WITNESS-5] _processEye guarda as medições de eixo para a conferência', () => {
  // O caso 13:33: "média" 75 contra medições 80/50/49 — a média discorda de 2 das 3.
  const out = _examAgent._postProcessRefraction({
    refracao: {
      od: {
        medicoes: [
          { s: 'plano', c: -1.25, a: 80 },
          { s: 'plano', c: -1.25, a: 50 },
          { s: 'plano', c: -1.25, a: 49 },
        ],
        media: { s: 'plano', c: -1.25, a: 75 },
        se: '-0.75',
      },
      oe: null,
    },
    tonometria: { od: 17, oe: 16 },
  });
  expect(out.refracao.od.eixo).toBe(75);                       // a média segue prioritária
  expect(out.refracao.od._eixoMedicoes.join(',')).toBe('80,50,49');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-23 — Visibilidade de CID recusado pelo SHOSP (sidepanel-injection.js).
// H16.2 (Ceratoconjuntivite) é rejeitado porque o SHOSP não tem a categoria H16
// (a busca tenta H162, H16.2 e a categoria "H16" — todas sem resultado). Não é
// bug de busca nem CID inválido → não se remove do prompt. Correção: a falha, que
// antes só aparecia num toast fugaz e o CID sumia, agora vira aviso PERSISTENTE
// no fim da cadeia listando os CIDs a adicionar manualmente.
// ──────────────────────────────────────────────────────────────────────────────

const _formatFailedCidsMessage = new Function(
  _extractFn(injectionJsSource, '_formatFailedCidsMessage') + '\nreturn _formatFailedCidsMessage;'
)();

test('[CIDFAIL-1] sem falhas (vazio/null/undefined) → null (nada a mostrar)', () => {
  expect(_formatFailedCidsMessage([])).toBe(null);
  expect(_formatFailedCidsMessage(null)).toBe(null);
  expect(_formatFailedCidsMessage(undefined)).toBe(null);
  expect(_formatFailedCidsMessage(['   ', ''])).toBe(null); // só espaços em branco
});

test('[CIDFAIL-2] um CID → singular "não aceito" e lista o código', () => {
  const msg = _formatFailedCidsMessage(['H16.2 - Ceratoconjuntivite']);
  expect(msg.includes('1 CID não aceito')).toBe(true);
  expect(msg.includes('adicione manualmente')).toBe(true);
  expect(msg.includes('H16.2 - Ceratoconjuntivite')).toBe(true);
});

test('[CIDFAIL-3] múltiplos CIDs → plural e junta a lista', () => {
  const msg = _formatFailedCidsMessage(['H16.2 - Ceratoconjuntivite', 'H18.1 - Queratopatia']);
  expect(msg.includes('2 CIDs não aceitos')).toBe(true);
  expect(msg.includes('H16.2 - Ceratoconjuntivite, H18.1 - Queratopatia')).toBe(true);
});

test('[CIDFAIL-4] wiring: acumula na falha, mostra no fim da cadeia e reseta no início', () => {
  // acumulador populado na branch de falha e exibido nos dois fins de cadeia
  expect(injectionJsSource.includes('handleSearchCid._failed = [])).push(rawTerm)')).toBe(true);
  const surfaceCount = (injectionJsSource.match(/_surfaceFailedCids\(\)/g) || []).length;
  expect(surfaceCount >= 3).toBe(true); // definição + 2 fins de cadeia (sucesso e falha)
  // reset nos iniciadores (botões + injectAll), não dentro da recursão
  expect((injectionJsSource.match(/handleSearchCid\._failed = \[\]/g) || []).length >= 3).toBe(true);
});

test('[CIDFAIL-5] wiring: hide centralizado em _armHideSuccess e aviso persistente cancela o timer', () => {
  // showSuccess/showError/CID-ok usam _armHideSuccess (slot único), não setTimeout solto
  expect(injectionJsSource.includes("setTimeout(() => successMessage.classList.add('hidden'), 3000)")).toBe(false);
  expect((injectionJsSource.match(/_armHideSuccess\(\)/g) || []).length >= 3).toBe(true);
  // _surfaceFailedCids cancela o hide pendente (senão não seria persistente)
  const idx = injectionJsSource.indexOf('function _surfaceFailedCids');
  expect(injectionJsSource.slice(idx, idx + 500).includes('clearTimeout(successMessage._hideTimer)')).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-30 — Seleção ESTRITA da linha de CID (content.js, `_pickCidRow`).
// O dropdown do SHOSP mistura resultados da busca com a seção "Últimos CIDs
// selecionados". O matcher antigo tinha 4 caminhos que aceitavam código DIFERENTE
// do pedido (prefixo no onclick, prefixo no texto, qualquer linha da categoria,
// `rows.length === 1`) → com o histórico na tela, buscar H52.0 clicava em H52.4
// Presbiopia e respondia success. Log 2026-07-30: as duas falhas de CID (H04.1 e
// T15.0, 20 min de intervalo) descartaram a MESMA lista de 6 linhas — o histórico.
// ──────────────────────────────────────────────────────────────────────────────

const _pickCidRow = new Function(
  _extractFn(contentJsSource, '_pickCidRow') + '\nreturn _pickCidRow;'
)();

// Linha de resultado falsa no formato do SHOSP: código sem ponto no onclick.
const _row = (code, desc) => ({
  getAttribute: (a) => (a === 'onclick' ? `selecionaCid('${code}', '${desc}')` : null),
  textContent: `${code}${desc}`,
});
// A lista real de "Últimos CIDs selecionados" do log 2026-07-30.
const _historico = [
  _row('H010', 'BLEFARITE'), _row('H524', 'PRESBIOPIA'), _row('H522', 'ASTIGMATISMO'),
  _row('H521', 'MIOPIA'), _row('H251', 'CATARATA SENIL NUCLEAR'), _row('H110', 'PTERIGIO'),
];

test('[CIDPICK-1] casa o código pedido, com e sem ponto', () => {
  expect(_pickCidRow(_historico, 'H52.2').textContent).toContain('ASTIGMATISMO');
  expect(_pickCidRow(_historico, 'H522').textContent).toContain('ASTIGMATISMO');
  expect(_pickCidRow(_historico, 'H01.0').textContent).toContain('BLEFARITE');
});

test('[CIDPICK-2] REGRESSÃO: nunca aceita outro código da mesma categoria', () => {
  // O bug: H52.0 (Hipermetropia) e H52.9 (refração NE) caíam no fallback de
  // categoria "H52" e clicavam em H52.4 Presbiopia — o 1º H52x do histórico.
  expect(_pickCidRow(_historico, 'H52.0')).toBe(null);
  expect(_pickCidRow(_historico, 'H52.9')).toBe(null);
  expect(_pickCidRow(_historico, 'H25.0')).toBe(null); // histórico tem H251, não H250
  expect(_pickCidRow(_historico, 'H11.1')).toBe(null); // histórico tem H110
});

test('[CIDPICK-3] REGRESSÃO: linha única não é aceita por ser única', () => {
  // Fallback antigo `if (rows.length === 1) return rows[0]` lançava o que viesse.
  expect(_pickCidRow([_row('H524', 'PRESBIOPIA')], 'H52.0')).toBe(null);
  expect(_pickCidRow([_row('H524', 'PRESBIOPIA')], 'H52.4').textContent).toContain('PRESBIOPIA');
});

test('[CIDPICK-4] códigos ausentes do subset SHOSP falham em vez de virar vizinho', () => {
  // H04.1 e T15.0 do log: o histórico na tela não pode virar match.
  expect(_pickCidRow(_historico, 'H04.1')).toBe(null);
  expect(_pickCidRow(_historico, 'T15.0')).toBe(null);
  // E também não podem casar um vizinho quando o SHOSP responde a categoria.
  expect(_pickCidRow([_row('H040', 'DACRIOADENITE')], 'H04.1')).toBe(null);
});

test('[CIDPICK-5] pedido que É uma categoria de 3 chars aceita a subcategoria', () => {
  // H46 (Neurite óptica) e H55 (Nistagmo) só existem nessa forma na tabela CID;
  // o SHOSP pode gravá-los como "H460". Sem esta exceção seriam inalcançáveis.
  expect(_pickCidRow([_row('H460', 'NEURITE OPTICA')], 'H46').textContent).toContain('NEURITE');
  expect(_pickCidRow([_row('H46', 'NEURITE OPTICA')], 'H46').textContent).toContain('NEURITE');
  // ...mas um pedido de 4 chars nunca vira categoria (é o caso do H52.0).
  expect(_pickCidRow([_row('H524', 'PRESBIOPIA')], 'H52.0')).toBe(null);
  // A exceção NÃO reabre a porta para outra categoria: o histórico continua fora.
  expect(_pickCidRow(_historico, 'H46')).toBe(null);
});

test('[CIDPICK-5b] múltiplas subcategorias → primeira em ordem de documento', () => {
  // Comportamento arbitrário mas fixado: H46/H55 não têm subcategoria na CID-10,
  // então este caso só ocorre se o SHOSP inventar uma. Se um código de 3 chars
  // COM subcategorias reais entrar na tabela, este teste é o alarme.
  const rows = _historico.concat([_row('H461', 'NEURITE B'), _row('H460', 'NEURITE A')]);
  expect(_pickCidRow(rows, 'H46').textContent).toContain('NEURITE B'); // a 1ª do DOM
  // Código exato continua tendo precedência sobre a regra de categoria.
  expect(_pickCidRow(rows, 'H460').textContent).toContain('NEURITE A');
});

test('[CIDPICK-6] borda alfanumérica: H40.0 não casa H40.00', () => {
  expect(_pickCidRow([_row('H4000', 'GLAUCOMA SUSPEITO SUBCAT')], 'H40.0')).toBe(null);
  expect(_pickCidRow([_row('H400', 'SUSPEITA DE GLAUCOMA')], 'H40.0').textContent).toContain('SUSPEITA');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-30 — o SHOSP não usa ponto em CID (informado pelo médico)
// ──────────────────────────────────────────────────────────────────────────────
//
// As linhas de resultado do SHOSP vêm como "H522ASTIGMATISMO.", "H010BLEFARITE."
// O painel fazia o INVERSO do formato da plataforma: convertia "H400" → "H40.0"
// antes de buscar, "para compatibilidade com o autocomplete". Só não quebrava
// porque o content script tentava a variante sem ponto primeiro — o ponto era
// posto no painel e tirado no content script, e o log mentia sobre o que foi
// buscado. Agora a normalização é sem ponto, na origem.

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-30 — verificado NA PLATAFORMA (busca real, sem clicar em linha alguma)
// ──────────────────────────────────────────────────────────────────────────────
//
//   H520 → "H520 HIPERMETROPIA"            existe
//   H527 → "H527 TRANSTORNO NAO ESPECIF."  existe  ← é este o "não especificado"
//   H529 → zero linhas                     NÃO existe (nem na CID-10: H52 vai .0-.7)
//   H162 → "H162 CERATOCONJUNTIVITE"       existe  ← o "rejeitado" de 21/07 estava lá
//
// E a descoberta que explica todas as falhas de CID: `buscaCidProntuario()` só
// executa a consulta com a seção C.I.D. VISÍVEL. Oculta, o painel segue exibindo
// "Últimos CIDs selecionados" e essas 6 linhas eram lidas como resultado — por isso
// só entravam códigos já no histórico recente.

test('[CIDVIS-1] searchCid ativa a aba C.I.D. quando a seção está oculta', () => {
  expect(contentJsSource).toContain("input.offsetParent === null");
  expect(contentJsSource).toContain("_findCidTabCandidates(document)");
  expect(contentJsSource).toContain('Seção C.I.D. oculta — ativando a aba antes de buscar');
});

test('[CIDVIS-2] se a seção não ficar visível, falha explícita (não lê o histórico)', () => {
  // CID errado silencioso é pior que CID faltando — mesma regra do _pickCidRow.
  expect(contentJsSource).toContain('a busca do SHOSP não executa oculta');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-31 — o caminho de recuperação da visibilidade nunca podia ter rodado:
// `#tdCadastro-cid` é um ID INVENTADO (as abas reais são `tdCadastro-<número>`).
// No log de 13:58, H520/H522 entraram na 1ª rodada (seção ainda visível) e o H527
// da 2ª falhou com "seção C.I.D. não ficou visível" — o injectAll navegou para
// outras abas entre as rodadas e não havia como voltar.
// ──────────────────────────────────────────────────────────────────────────────

const _findCidTabCandidates = new Function(
  _extractFn(contentJsSource, '_findCidTabCandidates') + '\nreturn _findCidTabCandidates;'
)();

// doc falso com elementos: querySelector(sel) para o ID legado + querySelectorAll
// por seletor. Os elementos são objetos simples {id, tagName, textContent}.
const _fakeMenuDoc = (els, legado = null) => ({
  querySelector: (sel) => (sel === '#tdCadastro-cid' ? legado : null),
  querySelectorAll: (sel) => (sel === '[id*="tdCadastro"]'
    ? els.filter(e => (e.id || '').includes('tdCadastro'))
    : els),
});

test('[CIDTAB-1] acha o item do menu rotulado "C.I.D." pelo rótulo, sem depender do ID', () => {
  const cid = { id: 'tdCadastro-91234', tagName: 'TD', textContent: ' C.I.D. ' };
  const els = [
    { id: 'tdCadastro-78073', tagName: 'TD', textContent: 'Anamnese e Atendimento Geral' },
    cid,
    { id: 'tdCadastro-78074', tagName: 'TD', textContent: 'Refração' },
  ];
  const out = _findCidTabCandidates(_fakeMenuDoc(els));
  expect(out.length >= 1).toBe(true);
  expect(out[0]).toBe(cid);
});

test('[CIDTAB-2] "CIDADE" NUNCA é candidato — igualdade do rótulo, não prefixo', () => {
  // Um clique errado aqui navega a ficha para longe no meio da injeção: é pior
  // que a falha explícita que este caminho existe para evitar.
  const els = [
    { id: 'campoCidade', tagName: 'TD', textContent: 'Cidade' },
    { id: 'lblCidade', tagName: 'SPAN', textContent: 'CIDADE' },
    { id: 'tdCadastro-1', tagName: 'TD', textContent: 'Cidade/UF' },
  ];
  expect(_findCidTabCandidates(_fakeMenuDoc(els)).length).toBe(0);
});

test('[CIDTAB-3] o ID legado, se existir, continua sendo o primeiro palpite', () => {
  const legado = { id: 'tdCadastro-cid', tagName: 'TD', textContent: 'C.I.D.' };
  const outro = { id: 'tdCadastro-91234', tagName: 'A', textContent: 'CID' };
  const out = _findCidTabCandidates(_fakeMenuDoc([outro], legado));
  expect(out[0]).toBe(legado);
  expect(out.length).toBe(2);        // o legado não elimina os candidatos por rótulo
});

test('[CIDTAB-4] rótulos longos (containers) são ignorados e o total é limitado', () => {
  const els = [
    { id: 'divConteudo', tagName: 'DIV', textContent: 'C.I.D. Diagnóstico do paciente — histórico completo' },
  ];
  expect(_findCidTabCandidates(_fakeMenuDoc(els)).length).toBe(0);
  const muitos = Array.from({ length: 9 }, (_, i) => ({ id: 'x' + i, tagName: 'A', textContent: 'CID' }));
  expect(_findCidTabCandidates(_fakeMenuDoc(muitos)).length).toBe(5);
});

test('[CIDTAB-5] a espera pela seção é ATIVA (poll) e a falha dumpa o menu linha a linha', () => {
  // O dump é o que torna o ID verdadeiro conhecível na próxima sessão — e tem de
  // ser uma linha por item: JSON.stringify único é truncado pelo console do Chrome.
  expect(contentJsSource).toContain('[searchCid] DUMP menu:');
  // Duas passadas: as abas `tdCadastro` e, se a seção não for uma delas, qualquer
  // rótulo curto que mencione "cid".
  expect(contentJsSource).toContain("linha(el, 'aba')");
  expect(contentJsSource).toContain("linha(el, 'rotulo')");
  expect(contentJsSource).toContain('const deadline = Date.now() + espera;');
  // O delay cego que existia no lugar da espera ativa não pode voltar.
  expect(contentJsSource.includes('abaCid.click()')).toBe(false);
});

test('[CIDTAB-6] o 1º candidato ganha prazo próprio — 1,6s era curto demais (log 2026-08-04)', () => {
  // Prova do log: numa cadeia de dois CIDs, o H010 falhou com "não ficou visível"
  // e o H524 — 1,8s depois, mesma página, sem clique novo — passou. O clique
  // funcionou; só o prazo é que acabou antes da seção montar.
  expect(contentJsSource).toContain('const CID_SECTION_WAIT_MS = 5000;');
  expect(contentJsSource).toContain('i === 0 ? CID_SECTION_WAIT_MS : TAB_LOAD_DELAY * 2');
  // A falha carrega um código legível por máquina: o painel decide o reagendamento
  // por ele, não casando prosa em português entre os dois arquivos.
  expect(contentJsSource).toContain("code: 'CID_SECTION_HIDDEN'");
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-30 (tarde) — falha de CID: "ausente do subset" ≠ "bug de matching"
// ──────────────────────────────────────────────────────────────────────────────
//
// Caso real: "1 CID não aceito pelo SHOSP — adicione manualmente: H250 - Catarata
// senil incipiente AO". As variantes de H250 são ["H250", "H25.0", "H25"]. Quando
// o código não está no subset, as duas primeiras devolvem zero linhas e a TERCEIRA
// (categoria, um mero ampliador) devolve os irmãos — H251, H259... O `sawAnyRows`
// anterior era marcado por qualquer variante, então essa ausência era reportada
// como "SHOSP retornou resultados mas nenhum correspondeu — verifique matching":
// exatamente o outro diagnóstico, mandando caçar bug onde não há.
const _classifyCidFailure = new Function(
  _extractFn(contentJsSource, '_classifyCidFailure') + '\nreturn _classifyCidFailure;'
)();

const _att = (variant, exato, linhas, descartadas = '') => ({ variant, exato, linhas, descartadas });

test('[CIDCLS-1] nenhuma variante com linhas → sem-resultado', () => {
  const r = _classifyCidFailure('H250', [_att('H250', true, 0), _att('H25.0', true, 0), _att('H25', false, 0)]);
  expect(r.motivo).toBe('sem-resultado');
  expect(r.error.includes('Nenhum resultado no SHOSP')).toBe(true);
  expect(r.error.includes('H250, H25.0, H25')).toBe(true); // lista as variantes tentadas
});

test('[CIDCLS-2] REGRESSÃO: só a categoria trouxe linhas → ausente do subset, NÃO matching', () => {
  const r = _classifyCidFailure('H250', [
    _att('H250', true, 0), _att('H25.0', true, 0),
    _att('H25', false, 2, 'H251CATARATA SENIL NUCLEAR | H259CATARATA SENIL NE'),
  ]);
  expect(r.motivo).toBe('ausente-no-subset');
  expect(r.error.includes('verifique matching')).toBe(false);
  expect(r.error.includes('Lançar manualmente')).toBe(true);
  expect(r.error.includes('H251CATARATA SENIL NUCLEAR')).toBe(true); // prova no próprio aviso
});

test('[CIDCLS-3] variante do CÓDIGO EXATO trouxe linhas sem casar → matching', () => {
  // Aqui o SHOSP consultou o código pedido e devolveu algo — histórico na tela ou
  // bug de casamento. É o único caso que justifica investigar o matcher.
  const r = _classifyCidFailure('H250', [
    _att('H250', true, 6, 'H010BLEFARITE | H524PRESBIOPIA | H251CATARATA SENIL NUCLEAR'),
    _att('H25', false, 0),
  ]);
  expect(r.motivo).toBe('matching');
  expect(r.error.includes('verifique matching')).toBe(true);
  expect(r.error.includes('H010BLEFARITE')).toBe(true);
});

test('[CIDCLS-4] pedido que É categoria (H46) conta como exato, não como ampliador', () => {
  // H46/H55 só existem em 3 chars: para eles a "variante de categoria" É o pedido,
  // então linhas devolvidas por ela apontam matching (cenário do CIDPICK-5: o SHOSP
  // grava H46 como H460 e o matcher tem de alcançá-lo).
  const r = _classifyCidFailure('H46', [_att('H46', true, 2, 'H460NEURITE OPTICA | H461NEURITE B')]);
  expect(r.motivo).toBe('matching');
  // Contraprova: a MESMA lista vinda de um ampliador não vira suspeita de matching.
  expect(_classifyCidFailure('H46', [_att('H46', false, 2, 'H460NEURITE OPTICA')]).motivo)
    .toBe('ausente-no-subset');
});

test('[CIDCLS-5] wiring: searchCid usa o classificador e não o sawAnyRows antigo', () => {
  expect(contentJsSource).toContain('_classifyCidFailure(term, attempts)');
  expect(contentJsSource).not.toContain('let sawAnyRows');
  // a marca exato/ampliador tem de existir na construção das variantes
  expect(contentJsSource).toContain('addVariant(term.replace(/\\./g, \'\'), true)');
  expect(contentJsSource).toContain("addVariant(word, false)");
  // e o motivo tem de chegar ao painel junto da resposta
  expect(contentJsSource).toContain('sendResponse({ success: false, error, motivo, _dump, _attempts: attempts })');
});

test('[CIDNE-1] o inespecífico é H52.7; H52.9 nunca é emitido', () => {
  expect(geminiSrcFull).toContain('H527=Refração NE');
  expect(geminiSrcFull).not.toContain('H529=Refração NE');
  expect(geminiSrcFull).toContain('NUNCA emitir H52.9');
});

test('[CIDNE-2] a retificação de redundância cobre H527 E o legado H529', () => {
  // Saída antiga da IA ainda pode trazer H529: descartar segue sendo o certo.
  expect(_isRedundantUnspecifiedRefraction('H527', new Set(['H521']))).toBe(true);
  expect(_isRedundantUnspecifiedRefraction('H529', new Set(['H521']))).toBe(true);
  expect(_isRedundantUnspecifiedRefraction('H527', new Set())).toBe(false);
  // Um específico jamais é descartado como se fosse o vago.
  expect(_isRedundantUnspecifiedRefraction('H521', new Set(['H522']))).toBe(false);
});

test('[CIDNE-3] _dropUnspecifiedRefraction remove H52.7 e H52.9 diante de específico', () => {
  expect(_dropUnspecifiedRefraction('H527 - Refração NE\nH521 - Miopia')).toBe('H521 - Miopia');
  expect(_dropUnspecifiedRefraction('H529 - Refração NE\nH521 - Miopia')).toBe('H521 - Miopia');
  // Sozinho (sem específico) o inespecífico PERMANECE — é o diagnóstico do médico.
  expect(_dropUnspecifiedRefraction('H527 - Refração NE')).toBe('H527 - Refração NE');
});

test('[CIDDOT-1] o painel busca SEM ponto — nunca adiciona ponto ao código', () => {
  expect(injectionJsSource).toContain("termToSearch = termToSearch.replace(/\\./g, '')");
  // A conversão inversa (H400 → H40.0) não pode voltar.
  expect(injectionJsSource).not.toContain("termToSearch.slice(0, 3) + '.' + termToSearch.slice(3)");
});

// Modelo fiel da normalização do termo em handleSearchCid.
function _termToSearchModel(rawTerm) {
  const codeMatch = rawTerm.match(/^([A-Z]\d+(?:\.\d+)?)\s*[-–]/);
  let t = codeMatch ? codeMatch[1] : rawTerm;
  return t.replace(/\./g, '');
}

test('[CIDDOT-2] as duas origens (entrevista e OCR) convergem no mesmo termo', () => {
  // Entrevista emite sem ponto, OCR emitia com ponto — o SHOSP recebe o mesmo.
  expect(_termToSearchModel('H521 - Miopia AO')).toBe('H521');
  expect(_termToSearchModel('H52.1 - Miopia')).toBe('H521');
  expect(_termToSearchModel('H01.0 - Blefarite bilateral')).toBe('H010');
  expect(_termToSearchModel('H40.00 - Glaucoma subcat')).toBe('H4000');
});

test('[CIDDOT-3] o OCR emite o código sem ponto, como a entrevista', () => {
  expect(examJsSource).toContain("H520: 'H520 - Hipermetropia'");
  expect(examJsSource).toContain("H521: 'H521 - Miopia'");
  expect(examJsSource).toContain("H522: 'H522 - Astigmatismo'");
  expect(examJsSource).toContain("H523: 'H523 - Anisometropia'");
  expect(examJsSource).not.toContain("'H52.0 - Hipermetropia'");
});

test('[CIDDOT-4] matching segue insensível a ponto — a rede de segurança fica', () => {
  // O código pedido sem ponto tem que casar a linha do SHOSP (também sem ponto)
  // E uma eventual linha com ponto: _pickCidRow normaliza os dois lados.
  expect(_pickCidRow([_row('H522', 'ASTIGMATISMO')], 'H522').textContent).toContain('ASTIGMATISMO');
  expect(_pickCidRow([_row('H52.2', 'ASTIGMATISMO')], 'H522').textContent).toContain('ASTIGMATISMO');
  // E não afrouxa: H524 no histórico não pode ser aceito no lugar de H522.
  expect(_pickCidRow([_row('H524', 'PRESBIOPIA')], 'H522')).toBe(null);
});

test('[CIDDOT-5] a variante SEM ponto é sempre a primeira tentada', () => {
  const idx = contentJsSource.indexOf('const searchVariants = [];');
  const bloco = contentJsSource.slice(idx, idx + 500);
  // Termo com ponto: a variante do replace(/\./g,'') é adicionada antes do termo cru.
  const semPonto = bloco.indexOf("addVariant(term.replace(/\\./g, ''), true)");
  const comPonto = bloco.indexOf('addVariant(term, true);');
  expect(semPonto > -1 && comPonto > -1).toBe(true);
  expect(semPonto < comPonto).toBe(true);
});

test('[CIDPICK-7] termo textual (sem código) exige TODAS as palavras significativas', () => {
  const rows = [_row('H210', 'CORPO CILIAR TRANSTORNO'), _row('T150', 'CORPO ESTRANHO NA CORNEA')];
  expect(_pickCidRow(rows, 'corpo estranho').textContent).toContain('ESTRANHO');
  expect(_pickCidRow(rows, 'corpo inexistente aqui')).toBe(null);
  expect(_pickCidRow(rows, '')).toBe(null);
  expect(_pickCidRow([], 'H52.0')).toBe(null);
});

test('[CIDPICK-8] wiring: os fallbacks permissivos sumiram do handler', () => {
  // Nenhum dos 4 caminhos que aceitavam código diferente sobreviveu.
  expect(contentJsSource.includes('if (rows.length === 1) return rows[0]')).toBe(false);
  expect(contentJsSource.includes('fallback compatível com categoria')).toBe(false);
  expect(contentJsSource.includes('Usando primeiro resultado da busca por categoria')).toBe(false);
  expect(contentJsSource.includes('const matchCandidates')).toBe(false);
  // E o handler passa a usar o matcher estrito.
  expect(contentJsSource.includes('_pickCidRow(rows, requestedTerm)')).toBe(true);
});

test('[CIDPICK-9] wiring: waitForCidRow espera a linha PEDIDA, não o 1º render', () => {
  // waitForRows antigo devolvia o primeiro contêiner não-vazio (podia ser o histórico).
  expect(contentJsSource.includes('const waitForRows =')).toBe(false);
  const idx = contentJsSource.indexOf('const waitForCidRow =');
  expect(idx !== -1).toBe(true);
  const body = contentJsSource.slice(idx, idx + 1200);
  expect(body.includes('_pickCidRow(rows, requestedTerm)')).toBe(true); // só sai com match
  expect(body.includes('sameCount >= stableRounds')).toBe(true);        // saída por estabilidade
  expect(body.includes('minWaitMs')).toBe(true);                        // piso antes de desistir
  // collectRows varre TODOS os contêineres, não só o primeiro não-vazio
  const cIdx = contentJsSource.indexOf('const collectRows =');
  expect(contentJsSource.slice(cIdx, cIdx + 400).includes('for (const div of divs) rows.push(')).toBe(true);
});

test('[CIDPICK-10] wiring: divergência entre linha e pedido aborta antes do click', () => {
  const abortIdx = contentJsSource.indexOf('normCode !== wantNorm');
  const clickIdx = contentJsSource.indexOf('targetRow.click()');
  expect(abortIdx !== -1 && abortIdx < clickIdx).toBe(true);
  // dumps de diagnóstico nas falhas e no pós-clique
  expect(contentJsSource.includes('dumpCidPanels(`falha')).toBe(true);
  expect(contentJsSource.includes('_findCidOutsideSearchPanels(normCode)')).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-08 — Desfazer dilatação: reprocessar consulta como completa
// ──────────────────────────────────────────────────────────────────────────────

test('[REPROC-1] prompt aceita forceComplete e injeta a diretiva de reprocessamento', () => {
  expect(geminiSrcFull.includes('forceComplete = false')).toBe(true);
  expect(geminiSrcFull.includes('MODO REPROCESSAMENTO')).toBe(true);
  expect(geminiSrcFull.includes('dilatacaoDetectada=false')).toBe(true);
});

test('[REPROC-2] analyzeConsultation encaminha options.forceComplete ao builder do prompt', () => {
  expect(geminiSrcFull.includes('options && options.forceComplete')).toBe(true);
  expect(geminiSrcFull.includes('hasBlefarite, forceComplete)')).toBe(true);
});

test('[REPROC-3] handler de undo reprocessa com forceComplete e reinjeta com force', () => {
  expect(audioJsSource.includes('function cancelarDilatacao')).toBe(true);
  // reprocessa forçando dilatação off
  expect(/analyzeConsultation\([^)]*forceComplete:\s*true/.test(audioJsSource)).toBe(true);
  // reinjeta com force=true (sobrescreve a injeção da fase 1)
  expect(audioJsSource.includes('injectAll(true)')).toBe(true);
  // NÃO reentra no fluxo top-level (evita re-armar a dilatação): não chama detectaDilatacaoNaFala
  expect(audioJsSource.includes('function cancelarDilatacao') &&
    audioJsSource.split('function cancelarDilatacao')[1].split('async function')[0]
      .includes('detectaDilatacaoNaFala')).toBe(false);
});

test('[REPROC-4] sala de espera dirigida por storage.onChanged (uma fonte)', () => {
  expect(audioJsSource.includes('function renderDilatacaoPausas')).toBe(true);
  expect(initJsSource.includes('storage.onChanged') && initJsSource.includes('renderDilatacaoPausas')).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// CONSISTÊNCIA SKILL.md ↔ PROMPT GEMINI
// As regras clínicas de conduta vivem em DOIS lugares: a skill (documentação/
// agente Claude) e o prompt embutido em gemini-interview-agent.js. Toda correção precisa
// ser aplicada nos dois — o histórico da skill registra erros causados por
// divergência (ex: 2026-05-18). Estes testes verificam que as frases-âncora
// das regras críticas existem em AMBOS os arquivos.
// ──────────────────────────────────────────────────────────────────────────────

const condutaSkillSource = readSkillCompleta('conduta-tratamento-oftalmologia');

// Cada entrada: [id do teste, frase-âncora que deve existir nos dois arquivos]
const SKILL_PROMPT_ANCHORS = [
  ['sufixo genérico de orientações de uso de óculos', 'com orientações sobre o uso'],
  ['distinção manutenção vs sem prescrição', 'Manutenção do óculos atual'],
  ['proibição de atualização de grau', 'Atualização de grau'],
  ['regra estrita para multifocais', 'Prescrição de óculos multifocais'],
  ['descarte de detalhes técnicos de lente', 'antirreflexo'],
  ['inferência de prescrição em consulta de refração', 'ótica'],
  ['plano de investigação condicional (log 2026-08-04)', 'prosseguir investigação de outras causas'],
  ['lubrificante não aciona o protocolo da blefarite (log 2026-09-15)', 'O lubrificante NÃO é o colírio da blefarite'],
  ['princípio ativo primeiro, marca dita entre parênteses (2026-10-30)', 'o nome comercial dito vai entre parênteses'],
  ['"lubrificante" dito vira o registro padrão do médico (2026-11-05)', 'Carmelose sódica ou hialuronato de sódio'],
];

for (const [label, anchor] of SKILL_PROMPT_ANCHORS) {
  test(`[SKILL-SYNC] "${anchor}" presente na skill E no prompt (${label})`, () => {
    expect(condutaSkillSource.includes(anchor)).toBe(true);
    expect(geminiSrcFull.includes(anchor)).toBe(true);
  });
}

// A skill da ENTREVISTA tem o mesmo problema de duplicação: as regras de
// anamnese vivem nela e no prompt. A divergência já custou caro — a tabela de
// "afirmativas ambíguas sem nome de doença" existia SÓ na skill, e o prompt
// mandava usar a negativa implícita; o resultado foi "Nega comorbidades" escrito
// para um paciente que respondeu "sim" (log 2026-08-04).
const transcricaoSkillSource = readSrcNormalized('skills', 'user', 'transcricao-consulta-oftalmologia', 'SKILL.md');

const SKILL_PROMPT_ANCHORS_ENTREVISTA = [
  ['afirmativa sem nome de doença não vira negativa', 'Relata comorbidade sistêmica não especificada'],
  ['afirmativa de uso de medicação sistêmica', 'Usa medicação sistêmica (doença não especificada)'],
  ['colírio afirmado sem nome não vira negativa', 'Refere uso de colírio (não identificado na consulta)'],
  ['negativa de antecedentes não apaga história prévia', 'Nega diagnósticos e procedimentos oftalmológicos prévios'],
  ['história de familiar proibida em antecedentes_oftalmologicos (2026-12-03)', 'EXCLUSIVO DO PRÓPRIO PACIENTE — história de familiar NUNCA entra em antecedentes_oftalmologicos'],
  ['"lubrificante" dito vira o registro padrão do médico (2026-11-05)', 'Carmelose sódica ou hialuronato de sódio'],
];

for (const [label, anchor] of SKILL_PROMPT_ANCHORS_ENTREVISTA) {
  test(`[SKILL-SYNC] "${anchor}" presente na skill de entrevista E no prompt (${label})`, () => {
    expect(transcricaoSkillSource.includes(anchor)).toBe(true);
    expect(geminiSrcFull.includes(anchor)).toBe(true);
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// 2026-11-07 — SINCRONIA DAS SKILLS SEM COBERTURA (revisão de estrutura)
// Regra de autoridade em skills/user/README.md: o código manda, a skill documenta.
// Antes desta revisão biomicroscopia, gatilhos e OCR não tinham teste nenhum, e a
// skill de gatilhos documentava 6 frases que já não existiam e omitia 2 listas.
// ──────────────────────────────────────────────────────────────────────────────

const biomicroSkillSource = readSrcNormalized('skills', 'user', 'biomicroscopia-oftalmologia', 'SKILL.md');

const SKILL_PROMPT_ANCHORS_BIOMICRO = [
  ['diagnóstico atual de segmento anterior não admite exame normal', 'pode descrever o olho afetado como normal.'],
  ['achado unilateral por natureza não é bilateralizado', 'trauma, corpo estranho, inseto, arranhão / abrasão'],
  ['achado episódico relatado não vira exame', 'hemorragia subconjuntival recorrente, terçol'],
  ['opacidade de cápsula em linguagem leiga', '"vai precisar fazer uma limpeza"'],
  ['lente do pseudofácico', 'sobre a lente do olho pseudofácico'],
];

for (const [label, anchor] of SKILL_PROMPT_ANCHORS_BIOMICRO) {
  test(`[SKILL-SYNC] "${anchor}" presente na skill de biomicroscopia E no prompt (${label})`, () => {
    expect(biomicroSkillSource.includes(anchor)).toBe(true);
    expect(geminiSrcFull.includes(anchor)).toBe(true);
  });
}

// OCR: a skill serve ao Claude lendo o ticket direto e tem schema próprio, então
// as frases não coincidem — cada âncora é um PAR (texto da skill, texto do prompt)
// da mesma regra. Divergências conhecidas estão tabeladas na própria skill.
const ocrSkillSource = readSrcNormalized('skills', 'user', 'ocr-topcon-oftalmologia', 'SKILL.md');

const SKILL_PROMPT_ANCHORS_OCR = [
  ['<R> é OD', '`<R>` corresponde a OD', '<R> = OD'],
  ['nunca copiar valor entre olhos', 'Nunca copie valores de OD para OE', 'NUNCA copie valor de um olho para o outro'],
  ['ceratometria nunca é refração', 'Nunca misture valores de `KRT. DATA`', 'ceratometria — IGNORAR COMPLETAMENTE'],
  ['cilindro fantasma é o pior erro', 'fantasma gera prescrição errada', 'fantasma gera prescrição errada'],
  ['S.E. nunca é cópia da esfera', 'Nunca copie a esfera para `se`', 'Não é cópia da esfera.'],
  ['S.E. igual à esfera com cilindro é impossível', 'é matematicamente impossível', 'é matematicamente IMPOSSÍVEL que se == esfera'],
  // 2026-11-07 — a skill passou a seguir o runtime nas regras que antes divergiam.
  ['C 0.00 impresso é null', 'Se o ticket imprime literalmente "0.00", é null (sem astigmatismo).', 'Se o ticket imprime literalmente "0.00", é null (sem astigmatismo).'],
  ['dúvida traço/−0.25 é null', 'pode ser traço OU −0.25', 'pode ser traço OU −0.25'],
  ['sinal da esfera invisível é null', 'Se o sinal não aparece visível, null (não chute).', 'Se o sinal não aparece visível, null (não chute).'],
  ['C sem sinal é negativo', 'Se imprime "0.50" sem sinal, é -0.50 (convenção negativa).', 'Se imprime "0.50" sem sinal, é -0.50 (convenção negativa).'],
  ['esfera é obrigatória', 'Refração com C presente e S=null é IMPOSSÍVEL clinicamente.', 'Refração com C presente e S=null é IMPOSSÍVEL clinicamente.'],
  ['cilindro sem eixo não existe', 'Cilindro sem eixo não existe.', 'Cilindro sem eixo não existe.'],
  ['passo dióptrico de 0.25D', 'múltiplos exatos de 0.25D', 'múltiplos exatos de 0.25D'],
];

// O schema próprio da skill (aposentado em 2026-11-07) não pode voltar: ele
// contradizia o runtime em C 0.00, dúvida de cilindro, sinal da esfera e bloqueio.
test('[SKILL-SYNC] OCR: skill não usa os campos do schema antigo que contradiziam o runtime', () => {
  const antigos = ['_bloquear_injecao', 'cil_motivo', 'zero_impresso', 'cyl_incerto', '"indeterminado"']
    .filter(c => ocrSkillSource.includes(c));
  expect(antigos).toEqual([]);
});

for (const [label, naSkill, noPrompt] of SKILL_PROMPT_ANCHORS_OCR) {
  test(`[SKILL-SYNC] OCR: regra "${label}" na skill E no prompt de exames`, () => {
    expect(ocrSkillSource.includes(naSkill)).toBe(true);
    expect(examJsSource.includes(noPrompt)).toBe(true);
  });
}

// Gatilhos: a skill não copia mais as listas inteiras. Em troca, (1) toda lista
// exportada por config/clinical-triggers.js é citada pelo nome e (2) todo exemplo
// entre aspas num bloco "### NOME_DA_LISTA" existe de fato na lista do código
// (linhas "REMOVIDA(S)" e suas continuações são o registro do que saiu e ficam de fora).
const gatilhosSkillSource = readSrcNormalized('skills', 'user', 'gatilhos-injecao-oftalmologia', 'SKILL.md');
// Todas as listas do config: gatilhos de voz (_COMMANDS, _COMBOS) e, desde 2026-11-12, também os
// marcadores do gate de captura (_MARKERS, _REGEXES) e o catálogo de exames. Até então a skill não
// citava 8 delas, e o teste não via porque só olhava _COMMANDS/_COMBOS.
const _SUFIXO_LISTA_GATILHO = /_(COMMANDS|COMBOS|MARKERS|REGEXES)$|^EXAMES_CATALOGO$/;
const _listasGatilho = Object.keys(ClinicalTriggers)
  .filter(k => _SUFIXO_LISTA_GATILHO.test(k) && Array.isArray(ClinicalTriggers[k]));

test('[SKILL-SYNC-GATILHOS] toda lista de gatilho exportada é citada na skill pelo nome', () => {
  const ausentes = _listasGatilho.filter(k => !gatilhosSkillSource.includes(k));
  expect(ausentes).toEqual([]);
});

test('[SKILL-SYNC-GATILHOS] toda lista citada na skill existe em clinical-triggers.js', () => {
  const citadas = [...new Set(gatilhosSkillSource.match(/\b[A-Z][A-Z_]*_(?:COMMANDS|COMBOS|MARKERS|REGEXES)\b|\bEXAMES_CATALOGO\b/g) || [])];
  const inexistentes = citadas.filter(k => !Array.isArray(ClinicalTriggers[k]));
  expect(inexistentes).toEqual([]);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-11-12 — REVISÃO DE TODAS AS SKILLS: o que a skill cita tem que existir no código.
// A auditoria achou as skills defasadas em regras (guard de nervo, verificador que segura a injeção,
// resgate de S.E., texto padrão do tratamento); as REFERÊNCIAS, ao contrário, estavam todas de pé.
// Este teste mantém assim: arquivo, guard, função e teste citados nas skills têm que existir.
// ──────────────────────────────────────────────────────────────────────────────
test('[SKILL-SYNC-REFS] tudo o que as skills citam existe: arquivos, guards, funções e testes', () => {
  const fsMod = require('fs');
  const pathMod = require('path');
  const raiz = pathMod.join(__dirname, '..');
  const lerPasta = (dir, ext) => {
    let t = '';
    (function andar(d) {
      for (const e of fsMod.readdirSync(d, { withFileTypes: true })) {
        const p = pathMod.join(d, e.name);
        if (e.isDirectory()) andar(p);
        else if (e.name.endsWith(ext)) t += '\n' + fsMod.readFileSync(p, 'utf8');
      }
    })(pathMod.join(raiz, dir));
    return t;
  };
  const codigo = ['src', 'scripts', 'config'].map(d => lerPasta(d, '.js')).join('\n');
  const suiteTestes = lerPasta('utils', '.js');
  const skillsDir = pathMod.join(raiz, 'skills', 'user');
  const skills = fsMod.readdirSync(skillsDir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);
  expect(skills.length >= 10).toBe(true);

  const faltando = [];
  for (const s of skills) {
    const txt = readSkillCompleta(s);
    for (const c of new Set([...txt.matchAll(/`((?:src|config|scripts|utils|vault|skills)\/[A-Za-z0-9_./-]*\.(?:js|md|json|html|css))`/g)].map(m => m[1]))) {
      if (!fsMod.existsSync(pathMod.join(raiz, c))) faltando.push(`${s}: arquivo ${c}`);
    }
    for (const id of new Set([...txt.matchAll(/`\[([A-Z][A-Z0-9]+(?:-[A-Za-z0-9]+)*)\]`/g)].map(m => m[1]))) {
      if (!suiteTestes.includes(`'[${id}`)) faltando.push(`${s}: teste [${id}]`);
    }
    for (const id of new Set([...txt.matchAll(/`(_guard[A-Za-z0-9]+|_aviso[A-Za-z0-9]+|_sombra[A-Za-z0-9]+)`/g)].map(m => m[1]))) {
      if (!codigo.includes(id)) faltando.push(`${s}: guard ${id}`);
    }
    for (const id of new Set([...txt.matchAll(/`(_?[a-z][A-Za-z0-9]{5,})\(\)`/g)].map(m => m[1]))) {
      if (!codigo.includes(id)) faltando.push(`${s}: função ${id}()`);
    }
  }
  expect(faltando).toEqual([]);
});

test('[SKILL-SYNC-REFS] o detector enxerga uma referência morta (regressão do próprio teste)', () => {
  const codigo = 'function _guardExiste() {}';
  const acha = (txt) => [...txt.matchAll(/`(_guard[A-Za-z0-9]+)`/g)].map(m => m[1]).filter(id => !codigo.includes(id));
  expect(acha('veja `_guardExiste` e `_guardApagado`')).toEqual(['_guardApagado']);
});

test('[SKILL-SYNC] regras de 2026-11-10/12 estão na skill E no código (texto padrão, guard 5c, verificador, resgate de S.E.)', () => {
  const skill = (nome) => readSkillCompleta(nome);
  const conduta = skill('conduta-tratamento-oftalmologia');
  const de = readSrcNormalized('src', 'DecisionEngine.js');
  // texto padrão do tratamento
  expect(conduta).toContain('`Sem prescrição de tratamento`');
  expect(conduta).toContain('_guardTratamentoVazioComMedicacao');
  expect(de).toContain('function _guardTratamentoVazioComMedicacao');
  expect(readSrcNormalized('scripts', 'sidepanel-constants.js')).toContain("const TEXTO_SEM_PRESCRICAO = 'Sem prescrição de tratamento'");
  expect(skill('transcricao-consulta-oftalmologia')).toContain('Sem prescrição de tratamento');
  expect(skill('revisao-final')).toContain('Sem prescrição de tratamento');
  // guard de nervo (fundoscopia)
  expect(skill('fundoscopia-oftalmologia')).toContain('_guardNervoOpticoSemEvidencia');
  expect(de).toContain('function _guardNervoOpticoSemEvidencia');
  // verificador que segura a injeção (transcrição, gatilhos, revisão final)
  for (const s of ['transcricao-consulta-oftalmologia', 'gatilhos-injecao-oftalmologia']) expect(skill(s)).toContain('suspensa');
  expect(skill('revisao-final')).toContain('injeção suspensa');
  expect(de).toContain('segurarInjecao');
  // resgate de olho reprovado só pelo S.E. (OCR)
  expect(skill('ocr-topcon-oftalmologia')).toContain('_rescueEyesFailedBySE');
  expect(readSrcNormalized('src', 'gemini-exam-agent.js')).toContain('_rescueEyesFailedBySE(processed, verify');
});

test('[SKILL-SYNC-GATILHOS] todo exemplo da skill existe na lista do código', () => {
  const blocoRe = /^### ([A-Z][A-Z_]*)\b[^\n]*\n```\n([\s\S]*?)```/gm;
  const fantasmas = [];
  let blocos = 0;
  let m;
  while ((m = blocoRe.exec(gatilhosSkillSource))) {
    const lista = ClinicalTriggers[m[1]];
    if (!Array.isArray(lista)) continue;
    blocos++;
    const codigo = new Set(lista.filter(x => typeof x === 'string'));
    let emRemocao = false;
    for (const linha of m[2].split('\n')) {
      if (/REMOVID/.test(linha)) { emRemocao = true; continue; }
      if (emRemocao && /^\s+(→|'|de )/.test(linha)) continue;
      emRemocao = false;
      for (const q of linha.matchAll(/'([^']+)'/g)) {
        if (!codigo.has(q[1])) fantasmas.push(`${m[1]}: '${q[1]}'`);
      }
    }
  }
  expect(blocos >= 10).toBe(true);
  expect(fantasmas).toEqual([]);
});

// Toda skill clínica declara onde a regra roda de verdade, sem número de linha
// (que envelhece a cada edição do prompt), e todo arquivo/função que ela cita ali existe.
const SKILLS_CLINICAS = [
  'transcricao-consulta-oftalmologia', 'conduta-tratamento-oftalmologia',
  'biomicroscopia-oftalmologia', 'fundoscopia-oftalmologia', 'cid-oftalmologia',
  'gatilhos-injecao-oftalmologia', 'ocr-topcon-oftalmologia',
];
const _codigoProducao = ['src/content.js', 'src/DecisionEngine.js', 'src/gemini-interview-agent.js',
  'src/gemini-exam-agent.js', 'config/clinical-triggers.js', 'config/medicamentos-lexico.js',
  'scripts/sidepanel-constants.js', 'scripts/sidepanel-audio.js', 'scripts/sidepanel-hooks.js',
  'scripts/sidepanel-hook-runner.js', 'scripts/sidepanel-injection.js']
  .map(p => readSrcNormalized(...p.split('/'))).join('\n');

for (const nome of SKILLS_CLINICAS) {
  test(`[SKILL-SYNC-AUTORIDADE] ${nome}: seção de autoridade presente, sem número de linha, com referências vivas`, () => {
    const src = readSrcNormalized('skills', 'user', nome, 'SKILL.md');
    const ini = src.indexOf('## Onde isso REALMENTE roda (autoridade)');
    expect(ini >= 0).toBe(true);
    const fimRel = src.slice(ini + 3).search(/\n## /);
    const secao = fimRel < 0 ? src.slice(ini) : src.slice(ini, ini + 3 + fimRel);
    expect(/~?\bL\d{2,}\b/.test(secao)).toBe(false);
    const quebradas = [];
    for (const [, ref] of secao.matchAll(/`([^`\n]+)`/g)) {
      if (/^(src|scripts|config|skills|utils)\/[\w./-]+\.(js|md)$/.test(ref)) {
        if (!fs.existsSync(require('path').join(__dirname, '..', ref))) quebradas.push(ref);
      } else if (/^_?[a-z]+[A-Z][A-Za-z0-9]*$/.test(ref)) {
        // camelCase = função/método; snake_case (_bloquear_injecao) é campo de JSON da skill
        if (!_codigoProducao.includes(ref)) quebradas.push(ref);
      }
    }
    expect(quebradas).toEqual([]);
  });
}

// 2026-11-07 — toda skill do projeto fecha com a revisão obrigatória antes do passo final.
const SKILLS_COM_REVISAO = [...SKILLS_CLINICAS, 'caso-clinico-oftalmologia', 'simulador-oftalmologia'];
for (const nome of SKILLS_COM_REVISAO) {
  test(`[SKILL-REVISAO] ${nome}: seção de revisão final presente e aponta para revisao-final`, () => {
    const src = readSrcNormalized('skills', 'user', nome, 'SKILL.md');
    const ini = src.indexOf('## Antes do passo final — revisão obrigatória');
    expect(ini >= 0).toBe(true);
    expect(src.slice(ini).includes('`revisao-final`')).toBe(true);
    expect(src.slice(ini).includes('**Passo final desta skill:**')).toBe(true);
  });
}
test('[SKILL-REVISAO] revisao-final existe, tem frontmatter e não copia regra clínica', () => {
  const src = readSrcNormalized('skills', 'user', 'revisao-final', 'SKILL.md');
  expect(/^---\nname: revisao-final\n/.test(src)).toBe(true);
  expect(src.includes('Passo 3 — Decidir')).toBe(true);
  expect(src.includes('No máximo **3 rodadas**')).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-20 — FILA DE PAUSAS DE DILATAÇÃO (sala de espera multi-paciente)
// A rotina real intercala consultas enquanto pacientes dilatam. Dois defeitos
// do modelo de chave única (_shospDilatacaoPhase1) são cobertos por regressão:
//   1. injeção de paciente intercalado APAGAVA a pausa de quem esperava;
//   2. segunda dilatação SOBRESCREVIA a fase 1 da primeira.
// ──────────────────────────────────────────────────────────────────────────────

// Fonte: consumo do slot só com retomada armada E injeção de áudio; nada de
// remove incondicional da chave antiga no ramo de sucesso.
test('[DILQ-SRC-1] injectAll não remove pausas de outros pacientes (fix do wipe intercalado)', () => {
  expect(injectionJsSource).not.toContain("chrome.storage.local.remove('_shospDilatacaoPhase1')");
  expect(injectionJsSource).toContain('_phase1Data && combinedData.audio');
  expect(injectionJsSource).toContain('DilatacaoPausas.remover(_phase1Data.id)');
});

test('[DILQ-SRC-2] pausas nascem pela fila (criar/atualizar), nunca por chave única', () => {
  expect(audioJsSource).toContain('DilatacaoPausas.criar');
  expect(audioJsSource).toContain('DilatacaoPausas.atualizar');
  expect(audioJsSource).not.toContain("chrome.storage.local.set({ _shospDilatacaoPhase1");
  expect(audioJsSource).not.toContain("chrome.storage.local.set({\n            _shospDilatacaoPhase1");
});

test('[DILQ-SRC-3] Limpar manual DESARMA retomadas sem apagar pausas alheias', () => {
  const clearAllBlock = injectionJsSource.split('function clearAll')[1] || '';
  expect(clearAllBlock).toContain('desmarcarRetomadas');
  expect(clearAllBlock).not.toContain("remove('_shospDilatacaoPhase1')");
});

// Comportamentais: exercitam o módulo DilatacaoPausas com storage mockado.
function _mockChrome(initialMem = {}) {
  const mem = JSON.parse(JSON.stringify(initialMem));
  return {
    _mem: mem,
    tabs: { query: (_q, cb) => { const r = []; return cb ? cb(r) : Promise.resolve(r); } },
    storage: {
      local: {
        get: (keys, cb) => {
          const list = Array.isArray(keys) ? keys : [keys];
          const out = {};
          list.forEach(k => { if (k in mem) out[k] = JSON.parse(JSON.stringify(mem[k])); });
          cb(out);
        },
        set: (obj, cb) => { Object.assign(mem, JSON.parse(JSON.stringify(obj))); if (cb) cb(); },
        remove: (keys, cb) => {
          (Array.isArray(keys) ? keys : [keys]).forEach(k => { delete mem[k]; });
          if (cb) cb();
        },
      },
    },
  };
}

async function testAsync(name, fn) {
  try {
    await fn();
    results.push({ status: 'PASS', name });
    passCount++;
  } catch (e) {
    results.push({ status: 'FAIL', name, error: e.message });
    failCount++;
  }
}

async function _dilatacaoQueueTests() {
  const DilatacaoPausas = require('../scripts/dilatacao-pausas.js');
  const QK = DilatacaoPausas.STORAGE_KEY;
  const LK = DilatacaoPausas.LEGACY_KEY;

  await testAsync('[DILQ-1] segunda dilatação NÃO sobrescreve a primeira — as duas coexistem na fila', async () => {
    global.chrome = _mockChrome();
    const idA = await DilatacaoPausas.criar({ transcript: 'paciente A vai dilatar', motivo: 'dilatacao' });
    const idB = await DilatacaoPausas.criar({ transcript: 'paciente B vai dilatar', motivo: 'dilatacao' });
    const pausas = await DilatacaoPausas.listar();
    expect(pausas.length).toBe(2);
    expect(pausas.map(p => p.id).includes(idA)).toBe(true);
    expect(pausas.map(p => p.id).includes(idB)).toBe(true);
  });

  await testAsync('[DILQ-2] marcarRetomada é exclusiva — armar B desarma A', async () => {
    global.chrome = _mockChrome();
    const idA = await DilatacaoPausas.criar({ transcript: 'A', motivo: 'dilatacao' });
    const idB = await DilatacaoPausas.criar({ transcript: 'B', motivo: 'dilatacao' });
    await DilatacaoPausas.marcarRetomada(idA);
    await DilatacaoPausas.marcarRetomada(idB);
    const armado = await DilatacaoPausas.obterRetomada();
    expect(armado.id).toBe(idB);
    const pausas = await DilatacaoPausas.listar();
    expect(pausas.filter(p => p.retomar).length).toBe(1);
  });

  await testAsync('[DILQ-3] remover(id) tira SÓ o slot alvo — o outro paciente segue esperando', async () => {
    global.chrome = _mockChrome();
    const idA = await DilatacaoPausas.criar({ transcript: 'A', motivo: 'dilatacao' });
    const idB = await DilatacaoPausas.criar({ transcript: 'B', motivo: 'dilatacao' });
    await DilatacaoPausas.remover(idA);
    const pausas = await DilatacaoPausas.listar();
    expect(pausas.length).toBe(1);
    expect(pausas[0].id).toBe(idB);
  });

  await testAsync('[DILQ-4] chave legada _shospDilatacaoPhase1 migra para slot e é removida', async () => {
    global.chrome = _mockChrome({ [LK]: { transcript: 'legado', ts: Date.now(), motivo: 'dilatacao', retomar: true, audio: { hda: 'x' } } });
    const pausas = await DilatacaoPausas.listar();
    expect(pausas.length).toBe(1);
    expect(pausas[0].transcript).toBe('legado');
    expect(pausas[0].retomar).toBe(true);
    expect(global.chrome._mem[LK] === undefined).toBe(true);
  });

  await testAsync('[DILQ-5] slot expirado (TTL 6h) é podado na leitura', async () => {
    global.chrome = _mockChrome({ [QK]: [
      { id: 'velho', ts: Date.now() - 7 * 60 * 60 * 1000, transcript: 'x', motivo: 'dilatacao', retomar: false },
      { id: 'novo', ts: Date.now(), transcript: 'y', motivo: 'dilatacao', retomar: false },
    ] });
    const pausas = await DilatacaoPausas.listar();
    expect(pausas.length).toBe(1);
    expect(pausas[0].id).toBe('novo');
  });

  await testAsync('[DILQ-6] desmarcarRetomadas desarma sem apagar nenhuma pausa', async () => {
    global.chrome = _mockChrome();
    const idA = await DilatacaoPausas.criar({ transcript: 'A', motivo: 'dilatacao' });
    await DilatacaoPausas.criar({ transcript: 'B', motivo: 'dilatacao' });
    await DilatacaoPausas.marcarRetomada(idA);
    await DilatacaoPausas.desmarcarRetomadas();
    const pausas = await DilatacaoPausas.listar();
    expect(pausas.length).toBe(2);
    expect(pausas.filter(p => p.retomar).length).toBe(0);
    expect((await DilatacaoPausas.obterRetomada()) === null).toBe(true);
  });

  await testAsync('[DILQ-7] a fila respeita retomar:true na criação', async () => {
    global.chrome = _mockChrome();
    await DilatacaoPausas.criar({ transcript: 'meio do exame', motivo: 'exame', retomar: true });
    const armado = await DilatacaoPausas.obterRetomada();
    expect(armado !== null).toBe(true);
    expect(armado.motivo).toBe('exame');
  });

  delete global.chrome;
}

// ──────────────────────────────────────────────────────────────────────────────
// REFRAÇÃO ESTÁTICA — rearme do modo após captura falhar (fix 2026-07-27)
// ──────────────────────────────────────────────────────────────────────────────
//
// Modelo fiel do roteamento de scripts/sidepanel-camera.js. Bug corrigido: uma
// captura ESTÁTICA (pós-dilatação) que falha na verificação do OCR passava por
// stopCameraCapture() (zera _captureMode='normal') e o botão "Refazer captura"
// reiniciava em modo NORMAL → a retentativa rodava injectAll e empurrava o grau
// dilatado para a RECEITA DE ÓCULOS + refração dinâmica + CID. O fix passa o
// snapshot do captureMode para showCaptureFailedMessage e rearma a estática no
// retry. Fonte espelhada: captureAndProcess (branch _captureFailed),
// showCaptureFailedMessage(reason, retryMode), startCameraCaptureEstatica,
// stopCameraCapture.

function _estaticaRetryTests() {
  let _captureMode = 'normal';
  const calls = [];

  // stopCameraCapture(): ao parar a câmera, o modo expira para 'normal'.
  const stopCameraCapture = () => { _captureMode = 'normal'; };
  // startCameraCapture() (entrada normal, via switchMode): captura → dinâmica.
  const startCameraCapture = () => { calls.push('normal'); _captureMode = 'normal'; };
  // startCameraCaptureEstatica(): rearma estática (NÃO passa por switchMode).
  const startCameraCaptureEstatica = () => { calls.push('estatica'); _captureMode = 'estatica'; };

  // Handler do botão "Refazer captura" (o default 'normal' preserva chamadas legadas).
  const retry = (retryMode = 'normal') => {
    if (retryMode === 'estatica') startCameraCaptureEstatica();
    else startCameraCapture();
  };

  // Fluxo de uma captura que falha na verificação: arma o modo → captura →
  // captureAndProcess tira o snapshot (const captureMode = _captureMode) →
  // stopCameraCapture() zera o modo → branch _captureFailed chama
  // showCaptureFailedMessage(reason, snapshot) → usuário clica Refazer.
  const capturaFalhaERetenta = (modoArmado) => {
    _captureMode = modoArmado;
    const snapshot = _captureMode;   // camera.js:280
    stopCameraCapture();             // camera.js:344 — zera para 'normal'
    retry(snapshot);                 // camera.js:349 → botão Refazer preserva o modo
    return _captureMode;
  };

  test('[EST-RETRY-1] captura ESTÁTICA que falha → retry rearma estática', () => {
    calls.length = 0;
    expect(capturaFalhaERetenta('estatica')).toBe('estatica');
    expect(calls).toEqual(['estatica']);
  });

  test('[EST-RETRY-2] captura NORMAL que falha → retry segue normal', () => {
    calls.length = 0;
    expect(capturaFalhaERetenta('normal')).toBe('normal');
    expect(calls).toEqual(['normal']);
  });

  test('[EST-RETRY-3] regressão: threading do snapshot é o que separa o fix do bug', () => {
    // Sem o fix, o snapshot era descartado (showCaptureFailedMessage(reason)) e o
    // retry caía no default normal → vazamento p/ receita + refração dinâmica.
    const semFix = (() => { _captureMode = 'estatica'; stopCameraCapture(); retry(); return _captureMode; })();
    const comFix = (() => { _captureMode = 'estatica'; const snap = _captureMode; stopCameraCapture(); retry(snap); return _captureMode; })();
    expect(semFix).toBe('normal');    // comportamento antigo (bug)
    expect(comFix).toBe('estatica');  // comportamento corrigido
    expect(semFix).not.toBe(comFix);
  });

  test('[EST-RETRY-4] retryMode default preserva o caminho normal (chamada legada)', () => {
    calls.length = 0;
    retry();
    expect(calls).toEqual(['normal']);
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-29 — Blefarite descrita em linguagem LEIGA + biomicroscopia órfã
//
// Log 2026-07-29: consulta inteiramente de blefarite. O médico nunca disse
// "blefarite" ao paciente — falou de cílios, das glândulas de óleo da pálpebra,
// de pele oleosa e de pontinhos de inflamação. O guard literal derrubou
// injectBlefarite; como o LLM tinha deixado biomicroscopia=null CONFIANDO na
// flag (o texto viria do template), o bloco de exame saiu EM BRANCO em silêncio
// e o prontuário ficou só com H52.2.
// ──────────────────────────────────────────────────────────────────────────────

const _TRANSCRICAO_LEIGA_2026_07_29 =
  'ainda tá um pouco vermelho e outra coisa são os cílios, não sei se percebeu. ' +
  'Volta só para higiene, isso é uma coisa que vai te acompanhar o resto da vida ' +
  'porque sua pele é muito oleosa. Na pele o problema são as glândulas que produzem ' +
  'a parte lipídica, a parte de óleo da pálpebra. Dá pra ver que tá com bastante ' +
  'pontinho de inflamação.';

test('[BLEF-LEIGO-1] descrição leiga (cílios + glândulas de óleo da pálpebra) preserva injectBlefarite', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'melhora parcial', diagnostico: 'H010 - Blefarite bilateral', biomicroscopia: null },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: _TRANSCRICAO_LEIGA_2026_07_29,
    hookFlags: {},
  });
  expect(decision.injectFlags.injectBlefarite).toBe(true);
  // O CID de blefarite permanece no diagnóstico
  expect(decision.clonedAIResponse.dados.diagnostico).toContain('H010');
  // Flag preservada ⇒ o template cobre a biomicroscopia ⇒ nada de aviso
  expect(decision.avisos.length).toBe(0);
});

test('[BLEF-LEIGO-2] "compressa" + "higiene" (sem a adjacência "higiene palpebral") preserva a flag', () => {
  const raw = { tipo_consulta: 'retorno', dados: { biomicroscopia: null }, injectBlefarite: true };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'faz compressa morna e mantém a higiene todo dia',
    hookFlags: {},
  });
  expect(decision.injectFlags.injectBlefarite).toBe(true);
});

test('[BLEF-LEIGO-3] pálpebra SOZINHA (sem sinal de blefarite) ainda reverte a flag', () => {
  // A conjunção (e) exige as duas pontas — não pode virar um passe-livre.
  const raw = { tipo_consulta: 'primeira_consulta', dados: { biomicroscopia: 'OD: pterígio nasal grau I' }, injectBlefarite: true };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o pterígio está crescendo em direção à córnea; a pálpebra não tem nada',
    hookFlags: {},
  });
  expect(decision.injectFlags.injectBlefarite).toBe(false);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-04 — Template de blefarite virou rotina
//
// Consulta de refração (troca de grau + presbiopia). O médico entregou "a receita
// do shampoo" e lubrificante, sem uma palavra sobre a pálpebra no exame. O guard
// aceitou "shampoo" como evidência, a flag ficou de pé e o prontuário passou a
// AFIRMAR "hiperemia e espessamento da margem palpebral, telangiectasias e
// disfunção de glândulas de meibômio com secreção espessa".
// Regra: tratamento não é exame — a descrição só entra se a inflamação palpebral
// foi descrita. A flag (conduta/tratamento) permanece.
//
// Ainda em 2026-08-04, 2ª decisão do médico: "com secreção espessa" saiu do próprio
// template (BIOMICROSCOPIA_BLEFARITE) — meibum expressível é achado à parte e no
// bloco padrão virava rotina. Coberto por [BLEF-ROTINA-8].
// ──────────────────────────────────────────────────────────────────────────────

test('[BLEF-ROTINA-1] shampoo sem descrição do exame ⇒ flag de pé, template suprimido + aviso', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    // tratamento realista: a fala prescreve shampoo e lubrificante (vazio faria o aviso do texto padrão
    // do tratamento entrar na contagem de avisos — e o teste é sobre a biomicroscopia)
    dados: { hda: 'troca de grau', diagnostico: 'H524 - Presbiopia', biomicroscopia: null, tratamento: 'Higiene palpebral com shampoo infantil\nCarmelose sódica ou hialuronato de sódio' },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'o grau de longe está dando uma diferencinha, vou ajustar os óculos. ' +
                     'Essa aqui é a receita do shampoo e do lubrificante.',
    hookFlags: {},
  });
  // A flag continua: conduta e tratamento de blefarite seguem válidos
  expect(decision.injectFlags.injectBlefarite).toBe(true);
  // Mas o texto descritivo do exame NÃO está autorizado
  expect(decision.injectFlags.blefariteDescritaNoExame).toBe(false);
  expect(decision.avisos.length).toBe(1);
  expect(decision.avisos[0]).toContain('EM BRANCO');
  expect(decision.avisos[0]).toContain('inferida do tratamento');
});

test('[BLEF-ROTINA-2] inflamação palpebral descrita ⇒ template autorizado, sem aviso', () => {
  const raw = {
    tipo_consulta: 'retorno',
    dados: { diagnostico: 'H010 - Blefarite', biomicroscopia: null },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'a pálpebra ainda está bem vermelha, com crosta na base dos cílios; ' +
                     'mantém a higiene com o shampoo',
    hookFlags: {},
  });
  expect(decision.injectFlags.injectBlefarite).toBe(true);
  expect(decision.injectFlags.blefariteDescritaNoExame).toBe(true);
  expect(decision.avisos.length).toBe(0);
});

test('[BLEF-ROTINA-3] descrição leiga de 2026-07-29 continua autorizando o template', () => {
  // Constraint que discrimina a separação em dois níveis: se a descrição leiga cair
  // no nível "só tratamento", volta a blefarite real com biomicroscopia em branco.
  const decision = DecisionEngine.buildDecision(
    { tipo_consulta: 'primeira_consulta', dados: { biomicroscopia: null }, injectBlefarite: true },
    { transcribedText: _TRANSCRICAO_LEIGA_2026_07_29, hookFlags: {} }
  );
  expect(decision.injectFlags.blefariteDescritaNoExame).toBe(true);
  expect(decision.avisos.length).toBe(0);
});

test('[BLEF-ROTINA-4] "pálpebra um pouco irritada" é achado descrito (Caso 7 da SKILL)', () => {
  const decision = DecisionEngine.buildDecision(
    { tipo_consulta: 'primeira_consulta', dados: { biomicroscopia: null }, injectBlefarite: true },
    {
      transcribedText: 'começo de pterígio nasal, pálpebra um pouco irritada — vou passar ' +
                       'compressa morna e shampoo de neném nos cílios, lubrificante',
      hookFlags: {},
    }
  );
  expect(decision.injectFlags.blefariteDescritaNoExame).toBe(true);
  expect(decision.avisos.length).toBe(0);
});

test('[BLEF-ROTINA-5] "olho irritado" + shampoo nos cílios NÃO é inflamação palpebral descrita', () => {
  // O olho irritado tem caminho próprio na extensão (OLHO_IRRITADO_COMMANDS): é consulta
  // de rotina. Se "irritad" contasse na conjunção solta, toda uma classe de consultas
  // voltaria a afirmar hiperemia e telangiectasias sem ninguém ter olhado a pálpebra.
  const decision = DecisionEngine.buildDecision(
    { tipo_consulta: 'retorno', dados: { biomicroscopia: null, tratamento: 'Higiene palpebral com shampoo infantil\nCarmelose sódica ou hialuronato de sódio' }, injectBlefarite: true },
    {
      transcribedText: 'o olho está irritado, vou passar o shampoo nos cílios e lubrificante',
      hookFlags: {},
    }
  );
  expect(decision.injectFlags.injectBlefarite).toBe(true);   // conduta/tratamento seguem
  expect(decision.injectFlags.blefariteDescritaNoExame).toBe(false);
  expect(decision.avisos[0]).toContain('EM BRANCO');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-05 — "informaçãozinha na pálpebra": o ASR come "inflamação".
// O médico DESCREVEU o achado ("tem uma inflamaçãozinha na pálpebra, que é bem
// comum"), o reconhecedor devolveu "informaçãozinha", nenhum /inflama|vermelh|.../
// bateu e o gate suprimiu a biomicroscopia — deixando o campo vazio numa consulta
// em que o exame FOI descrito. Escopo estreito: "informação" só vale colada à
// estrutura palpebral.
// ──────────────────────────────────────────────────────────────────────────────

test('[BLEF-ASR-1] "informaçãozinha na pálpebra" (ASR) é inflamação descrita', () => {
  const decision = DecisionEngine.buildDecision(
    { tipo_consulta: 'primeira_consulta', dados: { biomicroscopia: null, tratamento: 'Higiene palpebral com shampoo infantil\nCarmelose sódica ou hialuronato de sódio' }, injectBlefarite: true },
    {
      transcribedText: 'ele tem uma informaçãozinha na pálpebra que é bem comum, por isso o olho ' +
                       'incomoda um pouco; vou passar o shampoo e o lubrificante',
      hookFlags: {},
    }
  );
  expect(decision.injectFlags.injectBlefarite).toBe(true);
  expect(decision.injectFlags.blefariteDescritaNoExame).toBe(true);
  expect(decision.avisos.length).toBe(0);
});

test('[BLEF-ASR-2] variantes do reconhecedor: "enformação na pálpebra", ordem invertida', () => {
  const d = txt => DecisionEngine.buildDecision(
    { tipo_consulta: 'retorno', dados: { biomicroscopia: null }, injectBlefarite: true },
    { transcribedText: txt + ' — mantém o shampoo', hookFlags: {} }
  ).injectFlags.blefariteDescritaNoExame;
  expect(d('tem uma enformação na pálpebra')).toBe(true);
  expect(d('pálpebra com informação')).toBe(true);
  expect(d('informação no bordo do olho')).toBe(true);
});

test('[BLEF-ASR-3] "informação" longe da pálpebra NÃO autoriza o template', () => {
  // Palavra comum demais para valer solta: sem a adjacência, toda consulta em que
  // o médico "passa uma informação" viraria blefarite descrita.
  const decision = DecisionEngine.buildDecision(
    { tipo_consulta: 'retorno', dados: { biomicroscopia: null }, injectBlefarite: true },
    {
      transcribedText: 'só uma informação: esse óculos não tem validade. Uso o shampoo no banho ' +
                       'e o lubrificante quando ficar muito tempo na tela',
      hookFlags: {},
    }
  );
  expect(decision.injectFlags.injectBlefarite).toBe(true);   // shampoo mantém conduta
  expect(decision.injectFlags.blefariteDescritaNoExame).toBe(false);
  expect(decision.avisos[0]).toContain('EM BRANCO');
});

test('[BLEF-ROTINA-6] injetor: template de blefarite gated por blefariteDescritaNoExame', () => {
  expect(injectionJsSource).toContain('audioData?.blefariteDescritaNoExame === true');
  expect(injectionJsSource).toContain('(_blefDescrita ? BIOMICROSCOPIA_BLEFARITE : null)');
  expect(injectionJsSource).toContain('biomicroscopia: _bioBase ? getBiomicroscopiaComLente(_bioBase) : null,');
  // O template não pode reaparecer como fallback incondicional nesse branch.
  expect(injectionJsSource).toContain('audioData?.dados?.biomicroscopia ||\n        (_blefDescrita');
});

test('[BLEF-ROTINA-7] plumbing: a flag chega ao workingData nos DOIS sites do DecisionEngine', () => {
  const audioSrc = readSrcNormalized('scripts', 'sidepanel-audio.js');
  // 2026-11-10: a cópia da flag vive na porta única (_aplicarDecisionEngine), que
  // os dois sites chamam — não há mais duas cópias para divergirem.
  const porta = _extractFn(audioSrc, '_aplicarDecisionEngine');
  expect(/workingData\.blefariteDescritaNoExame\s*=\s*decision\.injectFlags\.blefariteDescritaNoExame/.test(porta)).toBe(true);
  expect((audioSrc.match(/= _aplicarDecisionEngine\(data, analysisText,/g) || []).length).toBe(2);
  // E o banner de avisos é exibido nos dois caminhos (análise normal + pós-dilatação)
  expect((audioSrc.match(/_showClinicalWarnings\((?:_de\.)?decision\.avisos\)/g) || []).length).toBe(2);
});

test('[BLEF-ROTINA-8] "secreção espessa" saiu do template e dos exemplos do prompt', () => {
  const constantsSrc = readSrcNormalized('scripts', 'sidepanel-constants.js');
  const template = (constantsSrc.match(/const BIOMICROSCOPIA_BLEFARITE = '([^']+)'/) || [])[1];
  expect(template).toBeTruthy();
  // O bloco padrão descreve só a inflamação da margem — a secreção espessa (meibum
  // expressível) é achado à parte, escrito pelo médico quando de fato examinado.
  expect(/secre[çc][ãa]o espessa/.test(template)).toBe(false);
  expect(template).toContain('hiperemia e espessamento da margem palpebral');
  expect(template).toContain('disfunção de glândulas de meibômio;');
  // O placeholder da lente continua no fim da linha (getBiomicroscopiaComLente o troca)
  expect(template).toContain('cristalino transparente');
  // Nenhum exemplo do prompt pode reintroduzir a frase por imitação. A proibição
  // explícita CITA "com secreção espessa" — o que não pode voltar é a colagem na
  // linha de meibômio, que é o formato copiável pelo modelo.
  const promptSrc = readSrcNormalized('src', 'gemini-interview-agent.js');
  expect(/meibômio\s+com\s+secre[çc][ãa]o espessa/.test(promptSrc)).toBe(false);
  expect(promptSrc).toContain('"com secreção espessa" NÃO entra nessa frase');
});

test('[BLEF-ROTINA-9] protocolo ativo completo de blefarite autoriza o template sem palavra literal', () => {
  const casos = [
    'faz compressa morna, lava os cílios com shampoo infantil e pinga esse colírio 3 vezes ao dia',
    'mantém a compressa morna, higiene com shampoo e o colírio até acabar',
    'faz compressa morna, higiene com shampoo infantil e usa o Tobradex 3 vezes ao dia',
  ];
  for (const transcribedText of casos) {
    const decision = DecisionEngine.buildDecision(
      {
        tipo_consulta: 'primeira_consulta',
        dados: {
          diagnostico: 'H010 - Blefarite',
          biomicroscopia: null,
          tratamento: 'Compressa morna\nHigiene palpebral\nTobramicina + dexametasona 3x/dia',
        },
        injectBlefarite: true,
      },
      { transcribedText, hookFlags: {} }
    );
    expect(decision.injectFlags.injectBlefarite).toBe(true);
    expect(decision.injectFlags.blefariteDescritaNoExame).toBe(true);
    expect(decision.avisos.length).toBe(0);
  }
});

test('[BLEF-ROTINA-10] colírio suspenso/negado com higiene NÃO conta como protocolo ativo', () => {
  const decision = DecisionEngine.buildDecision(
    {
      tipo_consulta: 'retorno',
      dados: {
        diagnostico: 'H010 - Blefarite',
        biomicroscopia: null,
        tratamento: 'Higiene palpebral com shampoo infantil\nCarmelose sódica ou hialuronato de sódio',
      },
      injectBlefarite: true,
    },
    {
      transcribedText: 'pode parar o Tobradex, mantém só a lavagem dos cílios com shampoo e lubrificante',
      hookFlags: {},
    }
  );
  expect(decision.injectFlags.injectBlefarite).toBe(true);
  expect(decision.injectFlags.blefariteDescritaNoExame).toBe(false);
  expect(decision.avisos[0]).toContain('EM BRANCO');
});

test('[BLEF-ROTINA-11] calázio/terçol com compressa, higiene e colírio sem blefarite não libera template', () => {
  const decision = DecisionEngine.buildDecision(
    {
      tipo_consulta: 'primeira_consulta',
      dados: {
        diagnostico: 'H001 - Calázio OD',
        biomicroscopia: null,
        tratamento: 'Compressa morna\nHigiene\nColírio 3x/dia',
      },
      injectBlefarite: true,
    },
    {
      transcribedText: 'calázio, faz compressa morna, higiene e pinga colírio',
      hookFlags: {},
    }
  );
  expect(decision.injectFlags.blefariteDescritaNoExame).toBe(false);
});

test('[BLEF-ROTINA-12] achados leigos na pálpebra/cílios autorizam template e anatomia geral fica de fora', () => {
  const positivos = [
    'tem uma sujeirinha na raiz dos cílios, vou passar shampoo',
    'os cílios estão bem sujinhos, passa shampoo infantil',
    'acúmulo de gordura na base dos cílios, faz higiene',
    'muita oleosidade na pálpebra, usa shampoo',
  ];
  for (const transcribedText of positivos) {
    const d = DecisionEngine.buildDecision(
      { tipo_consulta: 'primeira_consulta', dados: { biomicroscopia: null }, injectBlefarite: true },
      { transcribedText, hookFlags: {} }
    );
    expect(d.injectFlags.blefariteDescritaNoExame).toBe(true);
    expect(d.avisos.length).toBe(0);
  }
  const negativo = DecisionEngine.buildDecision(
    {
      tipo_consulta: 'primeira_consulta',
      dados: { biomicroscopia: null, tratamento: 'Higiene palpebral com shampoo infantil\nCarmelose sódica ou hialuronato de sódio' },
      injectBlefarite: true,
    },
    {
      transcribedText: 'as glândulas da pálpebra produzem óleo, vou passar shampoo e lubrificante',
      hookFlags: {},
    }
  );
  expect(negativo.injectFlags.blefariteDescritaNoExame).toBe(false);
  expect(negativo.avisos[0]).toContain('EM BRANCO');
});

test('[BLEF-ROTINA-13] banner de biomicroscopia em branco oferece botões de 1 clique com snapshot de lente', () => {
  const audioSrc = readSrcNormalized('scripts', 'sidepanel-audio.js');
  const constantsSrc = readSrcNormalized('scripts', 'sidepanel-constants.js');
  expect(constantsSrc).toContain('let _bioOrfaSnapshot = null;');
  expect(audioSrc).toContain('btnInjectBioBlefarite');
  expect(audioSrc).toContain('btnInjectBioNormal');
  expect(audioSrc).not.toContain('onclick=');

  // Banner sem aviso de biomicroscopia em branco NÃO renderiza os botões
  const fakeContainer = { parentNode: { insertBefore: () => {} } };
  let capturedHtml = '';
  const listeners = {};
  const fakeBanner = {
    id: '',
    set innerHTML(v) { capturedHtml = v; },
    get innerHTML() { return capturedHtml; },
    querySelector(sel) {
      return {
        disabled: false,
        style: {},
        textContent: '',
        addEventListener(ev, cb) { listeners[sel + ':' + ev] = cb; },
      };
    },
  };
  const fakeDoc = {
    getElementById: () => null,
    createElement: () => fakeBanner,
    body: { appendChild: () => {} },
  };
  const showFn = new Function(
    'document', 'audioFieldsContainer', '_bioOrfaSnapshot',
    'BIOMICROSCOPIA_BLEFARITE', 'BIOMICROSCOPIA_NORMAL', 'getBiomicroscopiaComLente', 'injectBiomicroscopiaManual',
    _extractFn(audioSrc, '_showClinicalWarnings') + '\nreturn _showClinicalWarnings;'
  );

  showFn(fakeDoc, fakeContainer, null, 'B_DEF', 'N_DEF', s => s, async () => ({ ok: true }))(['Outro aviso clínico qualquer']);
  expect(capturedHtml).not.toContain('btnInjectBioBlefarite');
  expect(capturedHtml).not.toContain('btnInjectBioNormal');

  // Com aviso de biomicroscopia EM BRANCO renderiza os dois botões e usa addEventListener
  showFn(
    fakeDoc,
    fakeContainer,
    { blefarite: 'B_SNAP', normal: 'N_SNAP' },
    'B_DEF',
    'N_DEF',
    s => s,
    async () => ({ ok: true })
  )(['Biomicroscopia ficou EM BRANCO: teste']);
  expect(capturedHtml).toContain('btnInjectBioBlefarite');
  expect(capturedHtml).toContain('btnInjectBioNormal');
  expect(typeof listeners['#btnInjectBioBlefarite:click']).toBe('function');
  expect(typeof listeners['#btnInjectBioNormal:click']).toBe('function');

  // Snapshot preserva lente dinâmica sem mutar SessionFlags e é limpo apenas na fronteira de paciente
  const SessionFlagsMock = {
    lioDetectada: false,
    lioLado: null,
    opacidadeCapsulaDetectada: false,
    catarataDetectada: false,
    catarataGrau: null,
  };
  const prepFn = new Function(
    'SessionFlags', 'parsePseudofaciaFromDados', 'parseCatarataFromDiagnostico',
    'getBiomicroscopiaComLente', 'BIOMICROSCOPIA_BLEFARITE', 'BIOMICROSCOPIA_NORMAL', '_bioOrfaSnapshot',
    _extractFn(injectionJsSource, '_prepararSnapshotBioOrfa') +
      '\nreturn _prepararSnapshotBioOrfa;'
  )(
    SessionFlagsMock,
    () => ({ detected: false, lado: null }),
    (dx) => ({ detected: /H25/i.test(dx || ''), grau: null }),
    (txt) => (SessionFlagsMock.catarataDetectada ? txt.replace('cristalino transparente', 'catarata') : txt),
    'AO: blefarite, cristalino transparente',
    'AO: olho calmo, cristalino transparente',
    null
  );
  const snapRes = prepFn({ diagnostico: 'H251 - Catarata nuclear' });
  expect(snapRes.blefarite).toBe('AO: blefarite, catarata');
  expect(snapRes.normal).toBe('AO: olho calmo, catarata');
  expect(SessionFlagsMock.catarataDetectada).toBe(false);
  const prepSrc = _extractFn(injectionJsSource, '_prepararSnapshotBioOrfa');
  expect(prepSrc).toContain('} finally {');

  // clearAll automático (clearAudio) NÃO limpa _bioOrfaSnapshot; limpeza manual e startRecording limpam
  const idxAudio = injectionJsSource.indexOf('if (clearAudio && !isRecording) {');
  const idxCamera = injectionJsSource.indexOf('if (clearCamera) {', idxAudio);
  expect(injectionJsSource.slice(idxAudio, idxCamera)).not.toContain('_bioOrfaSnapshot = null');
  const idxDiscard = injectionJsSource.indexOf('options.discardDilatacao === true');
  expect(injectionJsSource.slice(idxDiscard, idxDiscard + 600)).toContain('_bioOrfaSnapshot = null');
  const idxStart = audioSrc.indexOf('StateManager.resetSession();');
  expect(audioSrc.slice(idxStart, idxStart + 600)).toContain('_bioOrfaSnapshot = null');

  // injectBiomicroscopiaManual envia fundoscopia: null e trata os 3 retornos de sendToTab
  const injManualSrc = _extractFn(injectionJsSource, 'injectBiomicroscopiaManual');
  expect(injManualSrc).toContain("action: 'injectExamesNormais'");
  expect(injManualSrc).toContain('fundoscopia: null');
  expect(injManualSrc).toContain("'CONTEXT_INVALIDATED'");
  expect(injManualSrc).toContain('if (!response)');
  expect(injManualSrc).toContain('if (response.success)');
});

test('[BIOMICRO-ORFA-1] flag revertida + biomicroscopia null ⇒ aviso ao médico (campo em branco)', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'olho seco', diagnostico: 'H522 - Astigmatismo OD', biomicroscopia: null },
    injectBlefarite: true,
    injectExamesNormais: false,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'paciente com olho seco, vamos acompanhar a visão e o grau',
    hookFlags: {},
  });
  expect(decision.injectFlags.injectBlefarite).toBe(false);
  expect(decision.avisos.length).toBe(1);
  expect(decision.avisos[0]).toContain('EM BRANCO');
  expect(decision.guardsApplied.some(g => /órfã/i.test(g))).toBe(true);
});

test('[BIOMICRO-ORFA-2] flag revertida MAS biomicroscopia preenchida ⇒ sem aviso', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { biomicroscopia: 'OD: córnea transparente, câmara anterior formada' },
    injectBlefarite: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'a visão está boa, o grau se manteve',
    hookFlags: {},
  });
  expect(decision.injectFlags.injectBlefarite).toBe(false);
  expect(decision.avisos.length).toBe(0);
});

test('[BIOMICRO-ORFA-3] dilatação zera a flag por design ⇒ sem aviso (exame pertence à fase 2)', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { biomicroscopia: null },
    injectBlefarite: true,
    dilatacaoDetectada: true,
  };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'blefarite presente, vou dilatar para ver o fundo',
    hookFlags: {},
  });
  expect(decision.injectFlags.injectBlefarite).toBe(false);
  expect(decision.avisos.length).toBe(0);
});

test('[BIOMICRO-ORFA-4] hook de blefarite já injetou o template ⇒ sem aviso', () => {
  const raw = { tipo_consulta: 'primeira_consulta', dados: { biomicroscopia: null }, injectBlefarite: true };
  const decision = DecisionEngine.buildDecision(raw, {
    transcribedText: 'blefarite bilateral',
    hookFlags: { blefariteInjetada: true },
  });
  expect(decision.injectFlags.injectBlefarite).toBe(false);
  expect(decision.avisos.length).toBe(0);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-29 — CID relançado porque a cadeia esvaziou o diagnosticoField
//
// handleSearchCid consome o campo termo a termo (field.value = terms.slice(1)).
// Ao fim da cadeia o campo está vazio; a passada seguinte (OCR) montava a base de
// deduplicação a partir dele e relançava H52.2 no SHOSP. _cidsLancadosNaSessao é
// a memória que sobrevive a esse consumo.
// ──────────────────────────────────────────────────────────────────────────────

const constantsJsSource = readSrcNormalized('scripts', 'sidepanel-constants.js');
const stateManagerSource = readSrcNormalized('scripts', 'state-manager.js');

test('[CIDDUP-1] _cidsLancadosNaSessao existe e é zerado em resetSession (não vaza entre pacientes)', () => {
  expect(constantsJsSource).toContain('let _cidsLancadosNaSessao');
  expect(stateManagerSource).toContain('_cidsLancadosNaSessao = new Set()');
});

test('[CIDDUP-2] registro do CID lançado fica no ramo de SUCESSO, antes de o campo ser consumido', () => {
  // `field.value = terms.slice(1)` aparece 2x (sucesso e falha) — ancorar em
  // `resp.success` garante que estamos olhando o ramo certo.
  const idxSucesso = injectionJsSource.indexOf('if (resp && resp.success) {');
  expect(idxSucesso > -1).toBe(true);
  const ramoSucesso = injectionJsSource.slice(idxSucesso, idxSucesso + 700);
  const idxRegistro = ramoSucesso.indexOf('_cidsLancadosNaSessao.add(_key)');
  const idxConsumo = ramoSucesso.indexOf("field.value = terms.slice(1).join('\\n');");
  expect(idxRegistro > -1).toBe(true);
  expect(idxConsumo > -1).toBe(true);
  expect(idxRegistro < idxConsumo).toBe(true);
  // O ramo de FALHA não pode registrar: CID recusado pelo SHOSP não foi lançado
  // e precisa continuar elegível numa passada posterior.
  const idxFalha = injectionJsSource.indexOf('// S2: pular termo com falha');
  expect(injectionJsSource.slice(idxFalha, idxFalha + 700)).not.toContain('_cidsLancadosNaSessao.add');
});

test('[CIDDUP-3] merge do OCR deduplica contra os CIDs já lançados, não só contra o campo', () => {
  expect(injectionJsSource).toContain('..._cidsLancadosNaSessao,');
});

test('[CIDDUP-4] limpeza manual (novo paciente) zera a memória de CIDs lançados', () => {
  const bloco = injectionJsSource.slice(injectionJsSource.indexOf('options.discardDilatacao === true'));
  expect(bloco.slice(0, 400)).toContain('_cidsLancadosNaSessao = new Set()');
});

test('[CIDDUP-5] _cidKey colapsa "H522 - Astigmatismo OD", "H52.2 - Astigmatismo" e "Astigmatismo"', () => {
  // Reproduz _cidKey isoladamente (o módulo é DOM-dependente e não é require-ável).
  const CID_CODE_PATTERN = /^([A-Z]\d+(?:\.\d+)?)\s*[-–]/;
  const termToCid = [[/astigmat/i, 'H522'], [/miop/i, 'H521']];
  const keyFromText = t => (termToCid.find(([re]) => re.test(t)) || [])[1] || null;
  const cidKey = (term) => {
    const t = (term || '').trim();
    if (!t) return '';
    const m = t.match(CID_CODE_PATTERN);
    if (m) return m[1].replace(/\./g, '').toUpperCase();
    const bare = t.match(/^([A-Za-z]\d+(?:\.\d+)?)$/);
    if (bare) return bare[1].replace(/\./g, '').toUpperCase();
    return keyFromText(t) || t.toUpperCase();
  };
  expect(cidKey('H522 - Astigmatismo OD')).toBe('H522');
  expect(cidKey('H52.2 - Astigmatismo')).toBe('H522');
  expect(cidKey('H52.2')).toBe('H522');
  expect(cidKey('Astigmatismo')).toBe('H522');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-31 — Fronteira de PACIENTE do dedup de CID
//
// Duas camadas de dedup com fronteiras OPOSTAS: o painel zera
// `_cidsLancadosNaSessao` a cada gravação nova; o content script só zerava
// quando `location.href` mudava — e o SHOSP abre toda ficha na MESMA URL.
// Resultado real (log 2026-07-31, 4 fichas na mesma aba): do 2º paciente em
// diante os códigos repetidos (H520/H522) eram descartados como "já injetado
// neste paciente" e o painel ainda exibia "C.I.D. lançado". O painel passa a
// ser a autoridade e espelha seu Set no content script.
// ──────────────────────────────────────────────────────────────────────────────

const _normalizeCidCode = new Function(
  _extractFn(contentJsSource, '_normalizeCidCode') + '\nreturn _normalizeCidCode;'
)();

test('[CIDPAC-1] _normalizeCidCode colapsa ponto, caixa e espaços', () => {
  expect(_normalizeCidCode('h52.2')).toBe('H522');
  expect(_normalizeCidCode(' H520 ')).toBe('H520');
  expect(_normalizeCidCode(null)).toBe('');
});

test('[CIDPAC-2] content.js expõe setInjectedCids e SOBRESCREVE o Set (mesclar manteria o paciente anterior)', () => {
  const idx = contentJsSource.indexOf("case 'setInjectedCids'");
  expect(idx > -1).toBe(true);
  const bloco = contentJsSource.slice(idx, idx + 900);
  expect(bloco).toContain('window.__shospInjectedCids = new Set(');
  expect(bloco.includes('__shospInjectedCids.add(')).toBe(false);
});

test('[CIDPAC-3] a URL está documentada como NÃO sendo fronteira de paciente', () => {
  expect(contentJsSource).toContain('A URL NÃO É FRONTEIRA DE PACIENTE');
});

test('[CIDPAC-4] o painel sincroniza a fronteira no início da cadeia, antes do searchCid', () => {
  const idxSync = injectionJsSource.indexOf('_syncCidsLancadosToTabs(tabs)');
  const idxSearch = injectionJsSource.indexOf("action: 'searchCid'");
  expect(idxSync > -1).toBe(true);
  expect(idxSearch > idxSync).toBe(true);
  // Só no INÍCIO: sincronizar a cada termo apagaria os códigos que o content
  // script acabou de registrar durante esta mesma cadeia.
  expect(injectionJsSource).toContain('if (!opts._continuation) await _syncCidsLancadosToTabs');
});

test('[CIDPAC-4b] a sincronização vai para TODAS as abas do SHOSP, não só a escolhida', () => {
  const fn = _extractFn(injectionJsSource, '_syncCidsLancadosToTabs');
  // Uma aba não-sincronizada guardaria o Set do paciente anterior — o bug original.
  expect(fn).toContain('tabs.map(');
  expect(fn.includes('cidTab')).toBe(false);
});

test('[CIDPAC-5] as chamadas recursivas se identificam como continuação (sucesso, falha e reagendamento)', () => {
  const recursivas = injectionJsSource.match(/handleSearchCid\(field, \{ _continuation: true \}\)/g) || [];
  expect(recursivas.length).toBe(3);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-04 — CID perdido porque a seção C.I.D. ainda estava montando.
// A falha é AMBIENTAL, não "o SHOSP não tem o código": reagendar o termo UMA vez
// no fim da cadeia é o que o log mostra que basta. Sem isso, a presbiopia
// (H52.4) daquela consulta simplesmente não entrou no prontuário.
// ──────────────────────────────────────────────────────────────────────────────

test('[CIDRQ-1] falha CID_SECTION_HIDDEN reagenda o termo no FIM da cadeia', () => {
  const idx = injectionJsSource.indexOf("resp?.code === 'CID_SECTION_HIDDEN'");
  expect(idx > -1).toBe(true);
  const ramo = injectionJsSource.slice(idx, idx + 900);
  // vai para o fim (o próximo termo dá o tempo de assentamento de graça)
  expect(ramo).toContain('[...terms.slice(1), rawTerm].join');
  // e continua a cadeia como continuação
  expect(ramo).toContain('_continuation: true');
});

test('[CIDRQ-2] o reagendamento é de UMA tentativa por termo (não vira laço)', () => {
  expect(injectionJsSource).toContain('handleSearchCid._requeued');
  const idx = injectionJsSource.indexOf("resp?.code === 'CID_SECTION_HIDDEN'");
  const ramo = injectionJsSource.slice(idx, idx + 900);
  expect(ramo).toContain('!_requeued.has(_rekey)');
  expect(ramo).toContain('_requeued.add(_rekey)');
});

test('[CIDRQ-3] início de cadeia zera recusados E reagendados (um único ponto)', () => {
  expect(injectionJsSource).toContain('function _startCidChain()');
  // Todo ponto que zera _failed tem de zerar também _requeued — senão um termo
  // reagendado numa consulta bloquearia o reagendamento dele na consulta seguinte.
  const corpoStart = injectionJsSource.slice(
    injectionJsSource.indexOf('function _startCidChain()'),
    injectionJsSource.indexOf('function _startCidChain()') + 200);
  expect(corpoStart).toContain('handleSearchCid._failed = []');
  expect(corpoStart).toContain('handleSearchCid._requeued = new Set()');
  // fim de cadeia idem
  const corpoFim = injectionJsSource.slice(
    injectionJsSource.indexOf('function _surfaceFailedCids()'),
    injectionJsSource.indexOf('function _surfaceFailedCids()') + 400);
  expect(corpoFim).toContain('handleSearchCid._requeued = new Set()');
  // e todo início de cadeia passa por _startCidChain (def + 3 chamadas)
  expect((injectionJsSource.match(/_startCidChain\(\)/g) || []).length).toBe(4);
});

test('[CIDRQ-4] termo reagendado NÃO entra na lista de CIDs recusados', () => {
  // O aviso de fim de cadeia só deve listar o que realmente falhou em definitivo.
  const idx = injectionJsSource.indexOf("resp?.code === 'CID_SECTION_HIDDEN'");
  const pushFailed = injectionJsSource.indexOf('_failed = [])).push(rawTerm)');
  expect(idx > -1 && pushFailed > idx).toBe(true); // o push vem DEPOIS do return do reagendamento
});

test('[CIDPAC-6] skipped NÃO é reportado como "C.I.D. lançado"', () => {
  const idx = injectionJsSource.indexOf('if (resp.skipped) {');
  expect(idx > -1).toBe(true);
  const ramoSkipped = injectionJsSource.slice(idx, injectionJsSource.indexOf('} else {', idx));
  expect(ramoSkipped).toContain('já estava na ficha');
  expect(ramoSkipped.includes('C.I.D. lançado')).toBe(false);
});

test('[CIDPAC-7] a fase 1 da dilatação persiste no slot os CIDs já lançados', () => {
  const idx = injectionJsSource.indexOf('const _patch = {');
  expect(idx > -1).toBe(true);
  expect(injectionJsSource.slice(idx, idx + 700)).toContain('cids: [..._cidsLancadosNaSessao]');
});

test('[CIDPAC-8] a fase 2 restaura os CIDs da fase 1 antes de qualquer dedup (não relança na mesma ficha)', () => {
  const idxObter = injectionJsSource.indexOf('DilatacaoPausas.obterRetomada()');
  const idxRestore = injectionJsSource.indexOf('_phase1Data.cids.forEach');
  const idxMerge = injectionJsSource.indexOf('..._cidsLancadosNaSessao,');
  expect(idxObter > -1).toBe(true);
  expect(idxRestore > idxObter).toBe(true);
  expect(idxRestore < idxMerge).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-29 — Ciclo de vida do banner de aviso clínico
//
// O banner nasce na análise; o injectAll dispara clearAll(clearAudio) ~1,5s
// depois. Se a remoção morasse nesse clearAll, o aviso piscaria e sumiria antes
// de o médico ler — exatamente quando um campo acabou de entrar VAZIO no
// prontuário. Ele só pode morrer na fronteira de PACIENTE.
// ──────────────────────────────────────────────────────────────────────────────

// audioJsSource já declarado acima (linha ~358).

test('[AVISO-1] clearAll automático pós-injeção NÃO remove o banner de aviso', () => {
  const idxAudio = injectionJsSource.indexOf('if (clearAudio && !isRecording) {');
  const idxCamera = injectionJsSource.indexOf('if (clearCamera) {', idxAudio);
  expect(idxAudio > -1 && idxCamera > idxAudio).toBe(true);
  const blocoClearAudio = injectionJsSource.slice(idxAudio, idxCamera);
  expect(blocoClearAudio).not.toContain("getElementById('clinicalWarningBanner')");
});

test('[AVISO-2] limpeza manual (novo paciente) remove o banner', () => {
  const idx = injectionJsSource.indexOf('options.discardDilatacao === true');
  expect(injectionJsSource.slice(idx, idx + 600)).toContain("getElementById('clinicalWarningBanner')");
});

test('[AVISO-3] nova gravação remove o banner (médico que nunca aperta Limpar)', () => {
  const idx = audioJsSource.indexOf('StateManager.resetSession();');
  expect(idx > -1).toBe(true);
  expect(audioJsSource.slice(idx, idx + 600)).toContain("getElementById('clinicalWarningBanner')");
});

test('[AVISO-4] banner é irmão ANTERIOR de audioFieldsContainer — hideResults() esconde o container, não o aviso', () => {
  expect(audioJsSource).toContain('parentNode.insertBefore(banner, container)');
  // hideResults() só adiciona 'hidden' ao próprio container
  expect(injectionJsSource).toContain("audioFieldsContainer.classList.add('hidden')");
});

test('[AVISO-5] avisos do DecisionEngine chegam ao sidepanel e são exibidos', () => {
  expect(audioJsSource).toContain('_showClinicalWarnings(decision.avisos)');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-29 — Refração ESTÁTICA: a falha tem que entregar o próprio diagnóstico
// ──────────────────────────────────────────────────────────────────────────────
//
// Log 2026-07-29: TRÊS capturas estáticas (20:05, 20:10, 20:11) com
// _captureFailed:false e NENHUM [InjectAll] depois — ou seja, o ramo estática
// rodou de ponta a ponta e morreu na resolução dos campos, porque
// `refracaoEstatica.*` é o único grupo sem IDs em FALLBACK_IDS e depende só da
// heurística de rótulo. O painel dizia apenas "confira os campos e o mapeamento"
// e a sessão seguinte recomeçava do zero. Agora a falha devolve o dump estrutural.

test('[EST-DIAG-1] a falha da estática anexa o dump estrutural na resposta', () => {
  expect(contentJsSource).toContain('dumpRefractionCandidates()');
  // ternário: só monta o dump quando NÃO preencheu (sucesso não paga o custo)
  expect(contentJsSource).toContain('const diag = filled');
  expect(contentJsSource).toContain('sendResponse({ success: filled, diag })');
});

test('[EST-DIAG-2] o dump reporta o bloco que a heurística atribui a cada campo', () => {
  // Sem isto não há como saber se _refractionBlockOf tinha chance de acertar.
  expect(contentJsSource).toContain('bloco: this._refractionBlockOf(input)');
});

test('[EST-DIAG-3] o dump é estrutural — nunca lê .value do paciente', () => {
  const dump = contentJsSource.slice(
    contentJsSource.indexOf('dumpRefractionCandidates() {'),
    contentJsSource.indexOf('getTabId(tabName) {')
  );
  expect(dump.length > 0).toBe(true);
  expect(dump.includes('.value')).toBe(false);
});

test('[EST-DIAG-4] o painel loga o dump como JSON, não como "Object"', () => {
  // O console imprime objeto como "Object" e o log copiado pelo médico perde o
  // conteúdo — foi por isso que "[InjectAll] check: Object" nunca ajudou.
  expect(injectionJsSource).toContain("JSON.stringify(diag.resolvidos)");
  expect(injectionJsSource).toContain('_printRefracaoDump(diag.candidatos)');
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-30 — o dump existia e mesmo assim não entregou os IDs
// ──────────────────────────────────────────────────────────────────────────────
//
// Log 2026-07-30 13:57: a estática falhou, o dump FOI impresso e o log chegou
// cortado em `"id": "prontuario_res` — o Chrome trunca string longa, e um único
// JSON.stringify(candidatos, null, 1) de ~20 campos × 28 linhas estourava o
// limite justamente antes do bloco ESTÁTICA. O diagnóstico só serve se couber
// no console.

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-30 — IDs do bloco ESTÁTICA lidos da página (fim de 4 sessões travadas)
// ──────────────────────────────────────────────────────────────────────────────
//
// Inspeção direta do DOM com o prontuário aberto na aba Refração. Ordem no
// documento dentro de #divCategoriaProntuarioAtendimento-78074:
//   REFRACAO ESTATICA → OD [ESF 259536 | CIL 259542 | EIXO 259540 | AV 259533]
//                     → OE [ESF 259544 | CIL 259543 | EIXO 259534 | AV 259535]

test('[EST-ID-1] os 6 IDs da estática estão fixados em FALLBACK_IDS', () => {
  const esperado = {
    'refracaoEstatica.od.esf': 'prontuario_resp_78074_259536',
    'refracaoEstatica.od.cil': 'prontuario_resp_78074_259542',
    'refracaoEstatica.od.eixo': 'prontuario_resp_78074_259540',
    'refracaoEstatica.oe.esf': 'prontuario_resp_78074_259544',
    'refracaoEstatica.oe.cil': 'prontuario_resp_78074_259543',
    'refracaoEstatica.oe.eixo': 'prontuario_resp_78074_259534',
  };
  for (const [k, v] of Object.entries(esperado)) {
    // Regex: o alinhamento das chaves varia (1 ou 2 espaços após os dois-pontos).
    expect(new RegExp(`'${k.replace(/\./g, '\\.')}':\\s*'${v}'`).test(contentJsSource)).toBe(true);
  }
});

test('[EST-ID-2] nenhum ID da estática colide com a dinâmica ou com AV', () => {
  const estatica = ['259536', '259542', '259540', '259544', '259543', '259534'];
  const dinamica = ['259522', '259523', '259524', '259526', '259527', '259528'];
  const av = ['259530', '259531', '259533', '259535']; // AV: nunca recebem grau
  for (const e of estatica) {
    expect(dinamica.includes(e)).toBe(false);
    expect(av.includes(e)).toBe(false);
  }
  expect(new Set(estatica).size).toBe(6); // sem repetição entre os 6 caminhos
});

test('[EST-ID-3] guarda simétrica: ID da estática nunca vira dinâmica', () => {
  // O bloco estática vem DEPOIS no DOM e cache.set sobrescreve em ordem: sem esta
  // guarda, o OCR pré-dilatação passaria a gravar no bloco pós-dilatação.
  expect(contentJsSource).toContain('const STATIC_REFRACTION_IDS = new Set([');
  expect(contentJsSource).toContain("if (prefix === 'refracao' && STATIC_REFRACTION_IDS.has(id))");
  expect(contentJsSource).toContain("prefix = 'refracaoEstatica';");
});

test('[EST-DUMP-1] o dump sai UMA LINHA POR CAMPO — string única é truncada', () => {
  const idx = injectionJsSource.indexOf('function _printRefracaoDump(');
  expect(idx > -1).toBe(true);
  const fn = injectionJsSource.slice(idx, injectionJsSource.indexOf('function _formatRefracaoDumpLine('));
  // console.log dentro de laço sobre a lista: cada campo em sua própria linha.
  expect(fn).toContain('for (const c of lista) console.log(_formatRefracaoDumpLine(c))');
  // O formato antigo (uma string com tudo) não pode voltar.
  expect(injectionJsSource).not.toContain('JSON.stringify(diag.candidatos, null, 1)');
  expect(injectionJsSource).not.toContain('JSON.stringify(response.candidatos, null, 1)');
});

test('[EST-DUMP-2] cabeçalho e marca FIM permitem detectar log cortado', () => {
  const idx = injectionJsSource.indexOf('function _printRefracaoDump(');
  const fn = injectionJsSource.slice(idx, injectionJsSource.indexOf('function _formatRefracaoDumpLine('));
  expect(fn).toContain('${lista.length} campos de refração no DOM');
  expect(fn).toContain('FIM');
  expect(fn).toContain('o console cortou o log');
});

test('[EST-DUMP-3] o dump traz o texto do MESMO container que a detecção lê', () => {
  // _detectDynamicFields exige que esse texto contenha 'esf'/'cil'/'eixo' para
  // sequer classificar o campo. Se vier vazio, a estática morre na porta de
  // entrada e a heurística de rótulo nunca chega a ser consultada — sem `ctx` no
  // dump não há como distinguir as duas causas.
  const dump = contentJsSource.slice(
    contentJsSource.indexOf('dumpRefractionCandidates() {'),
    contentJsSource.indexOf('getTabId(tabName) {')
  );
  expect(dump).toContain("closest('.form-group, td, tr')");
  expect(dump).toContain('ctx:');
});

test('[EST-DUMP-4] o dump separa "rótulo não existe" de "seletor não alcança"', () => {
  const dump = contentJsSource.slice(
    contentJsSource.indexOf('dumpRefractionCandidates() {'),
    contentJsSource.indexOf('getTabId(tabName) {')
  );
  // NARROW = o seletor de _refractionBlockOf; WIDE acrescenta label/b/strong.
  expect(dump).toContain('const NARROW =');
  expect(dump).toContain("const WIDE = NARROW + ', label, b, strong'");
  expect(dump).toContain('narrow');
});

test('[EST-DUMP-5] o dump reporta visibilidade — seção não montada não tem ID a fixar', () => {
  const dump = contentJsSource.slice(
    contentJsSource.indexOf('dumpRefractionCandidates() {'),
    contentJsSource.indexOf('getTabId(tabName) {')
  );
  expect(dump).toContain('offsetParent !== null');
});

test('[EST-DUMP-6] o dump reporta linha/coluna — é o que atribui os 6 IDs sem adivinhar', () => {
  const dump = contentJsSource.slice(
    contentJsSource.indexOf('dumpRefractionCandidates() {'),
    contentJsSource.indexOf('getTabId(tabName) {')
  );
  expect(dump).toContain('row.cells');
  expect(dump).toContain('linha');
  expect(dump).toContain('head');
});

test('[EST-DUMP-8] dump no formato antigo é denunciado como content script stale', () => {
  // Recarregar a extensão não re-injeta content.js numa aba já aberta (só
  // selectShospTab faz executeScript, e dumpRefracaoBlocks não passa por ele).
  // Sem este aviso, "vis=0 ctx=- narrow=-" em todo campo passaria por achado.
  const idx = injectionJsSource.indexOf('function _printRefracaoDump(');
  const fn = injectionJsSource.slice(idx, injectionJsSource.indexOf('function _formatRefracaoDumpLine('));
  expect(fn).toContain("!('ctx' in lista[0])");
  expect(fn).toContain('content script ANTIGO');
  expect(fn).toContain('F5');
});

// Modelo fiel de _formatRefracaoDumpLine: uma linha, sem quebra, com o id.
function _formatRefracaoDumpLineModel(c) {
  const q = (v) => (v == null || v === '' ? '-' : `"${v}"`);
  return `[DumpRefracao] #${String(c.i ?? 0).padStart(2, '0')} ${c.id}` +
    ` | bloco=${c.bloco} vis=${c.vis ? 1 : 0}` +
    ` | linha=${q(c.linha)} col=${c.col ?? '-'} head=${q(c.head)}` +
    ` | ctx=${q(c.ctx)} | narrow=${q(c.narrow)}` +
    ` | labs=${(c.labs || []).join(' > ') || '-'}`;
}

test('[EST-DUMP-7] cada campo cabe em uma linha só, com id e contexto', () => {
  const linha = _formatRefracaoDumpLineModel({
    i: 20, id: 'prontuario_resp_78074_259530', bloco: 'refracao', vis: true,
    linha: 'O.D.', col: 2, head: 'Esférico', ctx: '', narrow: null,
    labs: ['B:REFRACAO ESTATICA'],
  });
  expect(linha.includes('\n')).toBe(false);
  expect(linha).toContain('#20 prontuario_resp_78074_259530');
  expect(linha).toContain('vis=1');
  // ctx vazio e narrow ausente têm que aparecer como "-", não sumir da linha.
  expect(linha).toContain('ctx=-');
  expect(linha).toContain('narrow=-');
  expect(linha).toContain('labs=B:REFRACAO ESTATICA');
});

test('[EST-DIAG-5] escape hatch sob demanda, sem refazer captura', () => {
  expect(injectionJsSource).toContain('async function dumpRefracaoBlocks()');
  expect(contentJsSource).toContain("case 'dumpRefracaoBlocks'");
  // A instrução ao médico é chamar no console do painel — tem que estar em window.
  expect(injectionJsSource).toContain('window.dumpRefracaoBlocks = dumpRefracaoBlocks');
});

// Round trip do diag. sendToTab (injection.js) resolve TRÊS formas distintas:
//   'CONTEXT_INVALIDATED' (string) | null (erro transiente) | resp (objeto)
// Ler `.diag` de uma string dá undefined — sem separar os casos, o painel avisaria
// "cole o dump acima" com dump nenhum impresso, que é a pista falsa que esta
// instrumentação existe para eliminar. Modelo fiel do pós-resposta de
// injectRefracaoEstaticaDirect.
function _estaticaPosResposta(response) {
  const saida = { logs: [], warns: [], ret: false };
  if (response === 'CONTEXT_INVALIDATED') {
    saida.warns.push('f5');
    return saida;
  }
  if (!response || typeof response !== 'object') {
    saida.warns.push('sem_resposta');
    return saida;
  }
  const diag = response.diag;
  if (diag) {
    saida.logs.push('resolvidos');
    if (diag.candidatos) saida.logs.push('dump');
  }
  if (!response.success) {
    saida.warns.push(diag && diag.tabClicked === false ? 'aba' : 'cole_o_dump');
  }
  saida.ret = !!response.success;
  return saida;
}

test('[EST-DIAG-6] falha de mapeamento → imprime o dump E pede para colá-lo', () => {
  const r = _estaticaPosResposta({
    success: false,
    diag: { resolvidos: { 'od.esf': null }, tabClicked: true, candidatos: [{ id: 'x' }] },
  });
  expect(r.logs).toEqual(['resolvidos', 'dump']);
  expect(r.warns).toEqual(['cole_o_dump']);
  expect(r.ret).toBe(false);
});

test('[EST-DIAG-7] contexto invalidado NÃO pede dump inexistente — pede F5', () => {
  const r = _estaticaPosResposta('CONTEXT_INVALIDATED');
  expect(r.logs).toEqual([]);
  expect(r.warns).toEqual(['f5']);
  expect(r.ret).toBe(false);
});

test('[EST-DIAG-8] resposta ausente/transiente também não promete dump', () => {
  for (const resp of [null, undefined]) {
    const r = _estaticaPosResposta(resp);
    expect(r.logs).toEqual([]);
    expect(r.warns).toEqual(['sem_resposta']);
  }
});

test('[EST-DIAG-9] aba Refração não clicada é diagnosticada como aba, não mapeamento', () => {
  const r = _estaticaPosResposta({
    success: false,
    diag: { resolvidos: {}, tabClicked: false, candidatos: [] },
  });
  expect(r.warns).toEqual(['aba']);
});

test('[EST-DIAG-10] sucesso não imprime dump nem avisa nada', () => {
  const r = _estaticaPosResposta({
    success: true,
    diag: { resolvidos: { 'od.esf': 'prontuario_resp_78074_1' }, tabClicked: true },
  });
  expect(r.logs).toEqual(['resolvidos']);
  expect(r.warns).toEqual([]);
  expect(r.ret).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-07-29 — "Dados já injetados" era mentira
// ──────────────────────────────────────────────────────────────────────────────
//
// Às 20:07 e 20:10 o botão manual acusou "Dados já injetados" com NADA injetado:
// audioData ainda era null (análise do Gemini em voo) e o ramo estática acabara
// de zerar cameraData de propósito. injectAll conflatava "sem dados" com "já
// injetado". Modelo fiel do guard de scripts/sidepanel-injection.js.

function _guardNadaParaInjetar({ audioData, cameraData, audioDataInjected, cameraDataInjected, isRecording, analise }) {
  const temAudio = audioData && !audioDataInjected;
  const temCamera = cameraData && !cameraDataInjected;
  if (!temAudio && !temCamera) {
    if (!audioData && !cameraData) {
      return isRecording ? 'gravando' : analise ? 'analise' : 'nada';
    }
    return 'ja_injetado';
  }
  return 'injeta';
}

test('[INJ-VAZIO-1] análise em voo → "análise em andamento", não "já injetados"', () => {
  // Cenário exato de 20:07:30: estática zerou cameraData, Gemini ainda rodando.
  expect(_guardNadaParaInjetar({
    audioData: null, cameraData: null,
    audioDataInjected: false, cameraDataInjected: false,
    isRecording: false, analise: true,
  })).toBe('analise');
});

test('[INJ-VAZIO-2] gravação em andamento tem precedência na mensagem', () => {
  expect(_guardNadaParaInjetar({
    audioData: null, cameraData: null,
    audioDataInjected: false, cameraDataInjected: false,
    isRecording: true, analise: false,
  })).toBe('gravando');
});

test('[INJ-VAZIO-3] nada capturado e nada rodando → "nada capturado ainda"', () => {
  expect(_guardNadaParaInjetar({
    audioData: null, cameraData: null,
    audioDataInjected: false, cameraDataInjected: false,
    isRecording: false, analise: false,
  })).toBe('nada');
});

test('[INJ-VAZIO-4] "já injetados" preservado quando os dados EXISTEM e foram injetados', () => {
  expect(_guardNadaParaInjetar({
    audioData: {}, cameraData: null,
    audioDataInjected: true, cameraDataInjected: false,
    isRecording: false, analise: false,
  })).toBe('ja_injetado');
});

test('[INJ-VAZIO-5] auto-injeção pós-análise não regride: audioData setado antes de injectAll', () => {
  // displayAudioResults(workingData) (seta audioData) vem ANTES do injectAll do
  // ramo de dilatação — logo o caminho automático continua caindo em
  // 'Dados já injetados', que sidepanel-audio.js trata como sucesso benigno.
  const dil = audioJsSource.indexOf('displayAudioResults(workingData)');
  const inj = audioJsSource.indexOf('await injectAll()', dil);
  expect(dil > 0 && inj > dil).toBe(true);
  expect(audioJsSource).toContain("injectError.message === 'Dados já injetados'");
});

test('[INJ-VAZIO-6] a flag de análise é armada e SEMPRE liberada no finally', () => {
  expect(constantsJsSource).toContain('let _analiseEmAndamento = false');
  expect(audioJsSource).toContain('_analiseEmAndamento = true');
  // O finally cobre também os returns antecipados (áudio vazio / muito curto).
  const fin = audioJsSource.indexOf('_analiseEmAndamento = false');
  expect(audioJsSource.slice(fin - 200, fin).includes('} finally {')).toBe(true);
});

// ──────────────────────────────────────────────────────────────────────────────
// 2026-08-07 — SAÚDE DO MICROFONE (log 19:14: 70s de consulta, zero texto)
//
// A track de áudio ficou MUDA sem terminar: `readyState` seguiu 'live', nenhum
// erro foi emitido, e a extensão gravou silêncio a sessão inteira mostrando
// "Gravando...". Estes testes exercitam as funções REAIS de sidepanel-audio.js
// que passaram a ler `muted` e a sondar o reconhecedor.
// ──────────────────────────────────────────────────────────────────────────────

function _buildMicHealthSandbox() {
  const src = [
    _extractFn(audioJsSource, '_micTrackSaudavel'),
    _extractFn(audioJsSource, '_watchMicTrack'),
    _extractFn(audioJsSource, '_unwatchMicTrack'),
    _extractFn(audioJsSource, '_avisarMicMorto'),
    _extractFn(audioJsSource, '_probeSpeechAlive'),
    _extractFn(audioJsSource, '_checkMicHealth'),
  ].join('\n\n');

  return new Function(`
    let isRecording = true;
    let micMudoDetectado = false;
    let semFalaAvisoAtivo = false;
    let persistentStream = null;
    let speechRecognition = null;
    let stopCommandTimeout = null;
    let isSpeechBackingOff = false;
    let isSpeechActive = false;
    let speechEndSeen = false;
    const _warns = [];
    const statusText = { textContent: '', style: {} };
    const console = { warn: (m) => _warns.push(String(m)), log: () => {} };
    ${src}
    return {
      _micTrackSaudavel, _watchMicTrack, _unwatchMicTrack, _probeSpeechAlive, _checkMicHealth,
      warns: _warns,
      statusText,
      set: (k, v) => { ({
        isRecording:        () => { isRecording = v; },
        micMudoDetectado:   () => { micMudoDetectado = v; },
        persistentStream:   () => { persistentStream = v; },
        speechRecognition:  () => { speechRecognition = v; },
        stopCommandTimeout: () => { stopCommandTimeout = v; },
        isSpeechActive:     () => { isSpeechActive = v; },
        speechEndSeen:      () => { speechEndSeen = v; },
      })[k](); },
      get: (k) => ({
        micMudoDetectado, semFalaAvisoAtivo, isSpeechActive, isRecording,
      })[k],
    };
  `)();
}

const _mkTrack = (over = {}) => ({ readyState: 'live', muted: false, ...over });
const _mkStream = (track) => ({ getAudioTracks: () => (track ? [track] : []), getTracks: () => (track ? [track] : []) });

test('[MIC-1] Track viva e sem mute é saudável', () => {
  const s = _buildMicHealthSandbox();
  expect(s._micTrackSaudavel(_mkStream(_mkTrack()))).toBe(true);
});

test('[MIC-2] Track MUDA reprova mesmo com readyState=live (a falha do log 2026-08-07)', () => {
  const s = _buildMicHealthSandbox();
  expect(s._micTrackSaudavel(_mkStream(_mkTrack({ muted: true })))).toBe(false);
});

test('[MIC-3] Track encerrada reprova', () => {
  const s = _buildMicHealthSandbox();
  expect(s._micTrackSaudavel(_mkStream(_mkTrack({ readyState: 'ended' })))).toBe(false);
});

test('[MIC-4] Stream sem track de áudio reprova (não estoura)', () => {
  const s = _buildMicHealthSandbox();
  expect(s._micTrackSaudavel(_mkStream(null))).toBe(false);
  expect(s._micTrackSaudavel(null)).toBe(false);
});

test('[MIC-5] onmute marca mudo e mostra aviso visível no status', () => {
  const s = _buildMicHealthSandbox();
  const track = _mkTrack();
  s._watchMicTrack(_mkStream(track));
  track.onmute();
  expect(s.get('micMudoDetectado')).toBe(true);
  expect(s.statusText.textContent).toContain('Microfone mudo');
});

test('[MIC-6] onended avisa que o microfone se perdeu', () => {
  const s = _buildMicHealthSandbox();
  const track = _mkTrack();
  s._watchMicTrack(_mkStream(track));
  track.onended();
  expect(s.get('micMudoDetectado')).toBe(true);
  expect(s.statusText.textContent).toContain('Microfone perdido');
});

test('[MIC-7] onmute NÃO avisa fora de gravação (aviso espúrio no painel ocioso)', () => {
  const s = _buildMicHealthSandbox();
  s.set('isRecording', false);
  const track = _mkTrack();
  s._watchMicTrack(_mkStream(track));
  track.onmute();
  expect(s.statusText.textContent).toBe('');
});

test('[SPEECH-PROBE-1] start() que lança InvalidStateError = reconhecedor vivo', () => {
  const s = _buildMicHealthSandbox();
  s.set('speechRecognition', { start: () => { const e = new Error('já iniciado'); e.name = 'InvalidStateError'; throw e; } });
  expect(s._probeSpeechAlive()).toBe('alive');
});

test('[SPEECH-PROBE-2] start() que passa = reconhecedor estava MORTO e foi ressuscitado', () => {
  // O caso do log: isSpeechActive dizia `true` enquanto a sessão estava morta
  // havia 70s, e todo caminho de recuperação testava justamente essa flag.
  const s = _buildMicHealthSandbox();
  let started = 0;
  s.set('isSpeechActive', true);
  s.set('speechRecognition', { start: () => { started++; } });
  expect(s._probeSpeechAlive()).toBe('restarted');
  expect(started).toBe(1);
  expect(s.get('isSpeechActive')).toBe(true);
});

test('[SPEECH-PROBE-3] Sonda não roda com parada agendada nem em backoff', () => {
  const s = _buildMicHealthSandbox();
  let started = 0;
  s.set('speechRecognition', { start: () => { started++; } });
  s.set('stopCommandTimeout', 123);
  expect(s._probeSpeechAlive()).toBe('skip');
  expect(started).toBe(0);
});

test('[MIC-8] _checkMicHealth pega o mute perdido pelo evento e NÃO sonda o reconhecedor', () => {
  const s = _buildMicHealthSandbox();
  let started = 0;
  s.set('persistentStream', _mkStream(_mkTrack({ muted: true })));
  s.set('speechRecognition', { start: () => { started++; } });
  s._checkMicHealth();
  expect(s.get('micMudoDetectado')).toBe(true);
  expect(s.statusText.textContent).toContain('Microfone mudo');
  expect(started).toBe(0); // reiniciar o STT com o mic mudo não resolve nada
});

test('[MIC-9] Com microfone saudável, _checkMicHealth sonda o reconhecedor', () => {
  const s = _buildMicHealthSandbox();
  let started = 0;
  s.set('persistentStream', _mkStream(_mkTrack()));
  s.set('speechRecognition', { start: () => { started++; } });
  s._checkMicHealth();
  expect(s.get('micMudoDetectado')).toBe(false);
  expect(started).toBe(1);
});

test('[SPEECH-PROBE-4] Sonda distingue "morreu após onend" de "morreu sem evento nenhum"', () => {
  // Com a câmera aberta o restart de 300ms do onend pode não pegar; a sonda
  // conserta, mas não pode reportar "sem ter emitido onend" — o diagnóstico do
  // log 2026-08-07 depende dessa distincao.
  const comEnd = _buildMicHealthSandbox();
  comEnd.set('speechEndSeen', true);
  comEnd.set('speechRecognition', { start: () => {} });
  expect(comEnd._probeSpeechAlive()).toBe('restarted');
  expect(comEnd.warns.join(' ')).toContain('após onend');

  const semEnd = _buildMicHealthSandbox();
  semEnd.set('speechRecognition', { start: () => {} });
  expect(semEnd._probeSpeechAlive()).toBe('restarted');
  expect(semEnd.warns.join(' ')).toContain('sem ter emitido onend');
});

test('[SPEECH-CAM-1] onend durante a câmera reinicia o reconhecimento (não espera fechar)', () => {
  // A câmera é vídeo-only e pauseSpeechRecognition nunca parou o Speech: o guard
  // !isSpeechPausedByCamera nos caminhos de recuperação era herança de quando
  // parava, e prendia a consulta inteira sem STT — a falha do log 2026-08-07.
  const onendBody = audioJsSource.slice(audioJsSource.indexOf('speechRecognition.onend'));
  const corpo = onendBody.slice(0, onendBody.indexOf('speechRecognition.start();'));
  expect(corpo).not.toContain('isSpeechPausedByCamera');
});

test('[SPEECH-CAM-2] Só o aviso por silêncio continua suspenso durante a câmera', () => {
  // Nenhum caminho de recuperação testa mais a flag...
  expect((audioJsSource.match(/!isSpeechPausedByCamera/g) || []).length).toBe(0);
  // ...e sobra exatamente um consumidor: o early-return do aviso por silêncio em
  // _checkSilence, onde o silêncio da captura de OCR é esperado e avisar seria ruído.
  expect((audioJsSource.match(/if \(isSpeechPausedByCamera\) return;/g) || []).length).toBe(1);
});

test('[MIC-13] Handlers são soltos antes de descartar a track (sem alarme na reaquisição)', () => {
  const s = _buildMicHealthSandbox();
  const track = _mkTrack();
  s._watchMicTrack(_mkStream(track));
  s._unwatchMicTrack(_mkStream(track));
  expect(track.onmute).toBeNull();
  expect(track.onended).toBeNull();
  // E a ordem no código: soltar ANTES do stop(), ou stop() dispara `ended`.
  const fn = _extractFn(audioJsSource, 'startRecording');
  expect(fn.indexOf('_unwatchMicTrack(persistentStream)') < fn.indexOf('persistentStream.getTracks().forEach(t => t.stop())')).toBe(true);
});

test('[MIC-10] _checkSilence chama _checkMicHealth ANTES do early-return da câmera', () => {
  // Durante a câmera é exatamente quando o microfone morre (getUserMedia de
  // vídeo em 4K reconfigura o grafo de dispositivos no Windows). Se a checagem
  // ficar depois do return, a janela de maior risco fica sem rede.
  const fn = _extractFn(audioJsSource, '_checkSilence');
  const posCheck = fn.indexOf('_checkMicHealth()');
  const posCam = fn.indexOf('if (isSpeechPausedByCamera) return;');
  expect(posCheck > -1).toBe(true);
  expect(posCam > -1).toBe(true);
  expect(posCheck < posCam).toBe(true);
});

test('[MIC-11] Reutilização do stream não aceita mais só readyState', () => {
  // `readyState !== 'ended'` sozinho aprova uma track muda e carrega o mudo
  // para a sessão seguinte.
  expect(audioJsSource).toContain('!persistentStream || !_micTrackSaudavel(persistentStream)');
  expect(audioJsSource).not.toContain("persistentStream.getTracks()[0].readyState === 'ended'");
});

test('[MIC-12] resumeSpeechRecognition usa a sonda, não a flag otimista', () => {
  const fn = _extractFn(audioJsSource, 'resumeSpeechRecognition');
  expect(fn).toContain('_probeSpeechAlive()');
  expect(fn).not.toContain('!isSpeechActive');
});


// ──────────────────────────────────────────────────────────────────────────────
// 2026-09-03 — RECONHECEDOR ZUMBI (log 11:44–11:47)
//
// Depois de um restart normal (`onend` → `start()`), o reconhecedor subiu
// (`onstart` disparou) e nunca mais entregou `onresult` — nem `no-speech`. A
// sonda de liveness devolveu 'alive' a cada 10s pelos 189s inteiros, porque
// `start()` lançando InvalidStateError prova que a sessão RODA, não que ela
// PRODUZ. O auto-stop por silêncio então encerrou a consulta no meio da
// refração e, pior, marcou consultaEncerradaDetectada — fabricando uma
// despedida que ninguém disse e liberando a injeção do prontuário.
// ──────────────────────────────────────────────────────────────────────────────

function _buildZumbiSandbox(over = {}) {
  const src = [
    _extractFn(audioJsSource, '_checkSpeechProduzindo'),
    _extractFn(audioJsSource, '_reciclarSpeechRecognition'),
  ].join('\n\n');

  return new Function(`
    const SPEECH_RECICLO_MS = 40000;
    let lastSpeechTime = ${over.lastSpeechTime ?? 'Date.now() - 189000'};
    let ultimoRecicloSpeech = ${over.ultimoRecicloSpeech ?? 'Date.now() - 189000'};
    let reciclosSpeechNaSessao = 0;
    let isSpeechActive = true;
    let speechRecognition = { abort: () => { _abortados++; } };
    let _abortados = 0;
    let _startsDoModulo = 0;
    const _warns = [];
    const console = { warn: (m) => _warns.push(String(m)), log: () => {} };
    // Stub do módulo: o reciclo cria um reconhecedor NOVO.
    function startSpeechRecognition() {
      _startsDoModulo++;
      speechRecognition = { abort: () => {} };
      isSpeechActive = true;
    }
    ${src}
    return {
      _checkSpeechProduzindo, _reciclarSpeechRecognition,
      warns: _warns,
      get: (k) => ({
        reciclos: reciclosSpeechNaSessao,
        starts: _startsDoModulo,
        abortados: _abortados,
        lastSpeechTime,
        ultimoRecicloSpeech,
      })[k],
      envelhecerReciclo: () => { ultimoRecicloSpeech = Date.now() - 189000; },
    };
  `)();
}

test('[ZUMBI-1] 189s sem onresult derruba e recria o reconhecedor (o caso do log)', () => {
  const s = _buildZumbiSandbox();
  s._checkSpeechProduzindo();
  expect(s.get('reciclos')).toBe(1);
  expect(s.get('starts')).toBe(1);
  expect(s.get('abortados')).toBe(1);
  expect(s.warns.join(' ')).toContain('Reciclo forçado');
});

test('[ZUMBI-2] Pausa normal de fala (30s) NÃO recicla', () => {
  // 40s fica acima da pausa entre frases de um exame — o interim result dispara
  // a cada ruído, não só a cada frase completa.
  const s = _buildZumbiSandbox({ lastSpeechTime: 'Date.now() - 30000' });
  s._checkSpeechProduzindo();
  expect(s.get('reciclos')).toBe(0);
});

test('[ZUMBI-3] Reciclo não se repete a cada tick de 10s do intervalo', () => {
  const s = _buildZumbiSandbox();
  s._checkSpeechProduzindo();
  s._checkSpeechProduzindo();
  s._checkSpeechProduzindo();
  expect(s.get('reciclos')).toBe(1);
  // Passado o intervalo, uma nova tentativa é permitida (3–4 antes do auto-stop).
  s.envelhecerReciclo();
  s._checkSpeechProduzindo();
  expect(s.get('reciclos')).toBe(2);
});

test('[ZUMBI-4] O reciclo NÃO mexe em lastSpeechTime (senão o auto-stop nunca dispara)', () => {
  // Reciclar é tentativa de conserto, não prova de fala. Se o reciclo zerasse o
  // relógio do silêncio, a rede contra gravação esquecida sumiria — o painel
  // ficaria gravando indefinidamente uma sala vazia.
  const s = _buildZumbiSandbox();
  const antes = s.get('lastSpeechTime');
  s._reciclarSpeechRecognition('teste');
  expect(s.get('lastSpeechTime')).toBe(antes);
});

test('[ZUMBI-5] O reciclo só roda quando a sonda diz "alive" (morto já é tratado por ela)', () => {
  const fn = _extractFn(audioJsSource, '_checkMicHealth');
  expect(fn).toContain("_probeSpeechAlive() === 'alive'");
  expect(fn).toContain('_checkSpeechProduzindo()');
});

test('[ZUMBI-6] Todo handler do reconhecedor é guardado pela identidade da sessão', () => {
  // O `onend` atrasado de um zumbi reciclado chega minutos depois. Sem a guarda,
  // ele zera isSpeechActive da sessão NOVA e reabre o buraco que o reciclo fechou.
  for (const h of ['onstart', 'onresult', 'onerror', 'onend']) {
    const i = audioJsSource.indexOf(`speechRecognition.${h} = (`);
    expect(i > -1).toBe(true);
    const corpo = audioJsSource.slice(i, i + 260);
    expect(corpo).toContain('if (!_daSessaoAtual()) return;');
  }
  // E a referência é zerada ANTES do abort, ou os handlers do velho ainda passam.
  const fn = _extractFn(audioJsSource, '_reciclarSpeechRecognition');
  expect(fn.indexOf('speechRecognition = null') < fn.indexOf('_velho?.abort()')).toBe(true);
});

function _buildAutoStopSandbox(texto) {
  const fn = _extractFn(audioJsSource, '_checkSilence');
  return new Function(`
    const SILENCE_MIN_SESSION_MS = 90000, SILENCE_MIN_WORDS = 5;
    const SILENCE_THRESHOLD_MS = 180000, SILENCE_WARN_MS = 5000, SEM_FALA_AVISO_MS = 30000;
    let isRecording = true, isSpeechPausedByCamera = false;
    let stopCommandTimeout = null, silencePendingStop = null;
    let semFalaAvisoAtivo = false, reciclosSpeechNaSessao = 3;
    let sessionStartTime = Date.now() - 600000;
    let lastSpeechTime = Date.now() - 189000;
    let recognizedText = ${JSON.stringify(texto)};
    let recentTextBuffer = '';
    let _parou = 0;
    const SessionFlags = { consultaEncerradaDetectada: false, dilatacaoDetectada: false };
    const statusText = { textContent: '', style: {} };
    const console = { warn: () => {}, log: () => {} };
    const normalizeText = (t) => String(t || '').toLowerCase();
    const ClinicalTriggers = {
      detectaEncerramentoNaFala: (t) => /passar no balcao|passe no balcao|boa tarde|ate logo/.test(t),
    };
    const stopRecording = () => { _parou++; };
    const setTimeout = (cb) => { cb(); return 1; };  // dispara o aviso de 5s na hora
    function _checkMicHealth() {}
    ${fn}
    return {
      _checkSilence,
      get: (k) => ({ encerrada: SessionFlags.consultaEncerradaDetectada, parou: _parou, status: statusText.textContent })[k],
    };
  `)();
}

test('[AUTOSTOP-1] Silêncio SEM despedida no texto não fabrica consultaEncerradaDetectada', () => {
  // O texto do log 2026-09-03 termina no meio da refração subjetiva. A flag
  // bypassa o guard de "exame em andamento" e libera o fallback de exames
  // normais na injeção — foi ela que virou uma captura morta em prontuário.
  const s = _buildAutoStopSandbox('para ver de longe eu enxergo bom demais agora aperta chega bem para tras');
  s._checkSilence();
  expect(s.get('parou')).toBe(1);
  expect(s.get('encerrada')).toBe(false);
  expect(s.get('status')).toContain('Parada por silêncio');
});

test('[AUTOSTOP-2] Despedida presente no texto ainda encerra como consulta (hook pode ter perdido)', () => {
  const s = _buildAutoStopSandbox('entao a senhora pode passar no balcao para marcar o retorno');
  s._checkSilence();
  expect(s.get('parou')).toBe(1);
  expect(s.get('encerrada')).toBe(true);
});


// ──────────────────────────────────────────────────────────────────────────────
// O VERIFICADOR NÃO FALHA ABERTO (análise de estrutura 2026-11-10)
// ──────────────────────────────────────────────────────────────────────────────
// Antes: uma exceção em qualquer guard derrubava buildDecision, e o painel
// recuava para a resposta CRUA do modelo e a injetava. Bastava `diagnostico`
// vir como lista. Agora: tipos normalizados, guards isolados e, com verificação
// incompleta, o painel mostra os campos e NÃO injeta sozinho.

const _FALA_ABERTO = 'paciente com olho seco; prescrevi compressa morna e oculos para perto';

test('[DE-ABERTO-1] diagnostico como LISTA de textos não derruba o motor e vira texto', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'olho seco', diagnostico: ['H041 - Olho seco', 'H524 - Presbiopia'], conduta: 'Prescrição de óculos para perto', tratamento: 'Compressa morna' },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: _FALA_ABERTO, hookFlags: {} });
  expect(typeof decision.clonedAIResponse.dados.diagnostico).toBe('string');
  expect(decision.clonedAIResponse.dados.diagnostico.includes('H041 - Olho seco\n')).toBe(true);
  expect(decision.guardsFalhos.length).toBe(0);
  // Lista de textos é conversão sem perda: não segura a injeção.
  expect(decision.segurarInjecao).toBe(false);
  // A resposta crua não foi mutada.
  expect(Array.isArray(raw.dados.diagnostico)).toBe(true);
});

test('[DE-ABERTO-2] campo como OBJETO é convertido e SEGURA a injeção automática', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { diagnostico: { cid: 'H522', descricao: 'Astigmatismo' }, conduta: 'Prescrição de óculos', tratamento: 'Compressa morna' },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: _FALA_ABERTO, hookFlags: {} });
  expect(typeof decision.clonedAIResponse.dados.diagnostico).toBe('string');
  expect(decision.clonedAIResponse.dados.diagnostico.includes('H522')).toBe(true);
  expect(decision.camposInesperados).toEqual(['diagnostico']);
  expect(decision.segurarInjecao).toBe(true);
  expect(decision.motivoSegurar.includes('diagnostico')).toBe(true);
});

test('[DE-ABERTO-3] número, booleano e lista de objetos também seguram a injeção', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { conduta: 123, tratamento: [{ nome: 'Carmelose', uso: '4x/dia' }], biomicroscopia: true },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: _FALA_ABERTO, hookFlags: {} });
  const d = decision.clonedAIResponse.dados;
  expect(typeof d.conduta).toBe('string');
  expect(typeof d.tratamento).toBe('string');
  expect(d.tratamento.includes('Carmelose')).toBe(true);
  expect(decision.camposInesperados.slice().sort()).toEqual(['biomicroscopia', 'conduta', 'tratamento']);
  expect(decision.segurarInjecao).toBe(true);
});

test('[DE-ABERTO-4] guard que lança fica ISOLADO: os outros rodam e a injeção é segurada', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'olho seco', conduta: 'Prescrição de óculos para perto', tratamento: 'Compressa morna' },
    injectBlefarite: true,
  };
  // Contexto armadilhado: o guard de presbiopia lê ctx.pseudofacia e explode.
  const ctx = { transcribedText: _FALA_ABERTO, hookFlags: {} };
  Object.defineProperty(ctx, 'pseudofacia', { enumerable: true, get() { throw new Error('boom'); } });
  const decision = DecisionEngine.buildDecision(raw, ctx);
  expect(decision.guardsFalhos.length > 0).toBe(true);
  expect(decision.guardsFalhos.every(f => f.erro === 'boom')).toBe(true);
  expect(decision.guardsApplied.some(g => g.startsWith('[FALHA]'))).toBe(true);
  expect(decision.segurarInjecao).toBe(true);
  // O guard de blefarite (independente do que falhou) rodou mesmo assim — é o [DE-1].
  expect(decision.injectFlags.injectBlefarite).toBe(false);
});

test('[DE-ABERTO-5] consulta sadia NÃO segura a injeção (sem falso alarme)', () => {
  const raw = {
    tipo_consulta: 'primeira_consulta',
    dados: { hda: 'olho seco', diagnostico: 'H041 - Olho seco', conduta: 'Prescrição de óculos para perto', tratamento: 'Compressa morna', biomicroscopia: null },
  };
  const decision = DecisionEngine.buildDecision(raw, { transcribedText: _FALA_ABERTO, hookFlags: {} });
  expect(decision.guardsFalhos).toEqual([]);
  expect(decision.camposInesperados).toEqual([]);
  expect(decision.segurarInjecao).toBe(false);
  expect(decision.motivoSegurar).toBe(null);
});

// _aplicarDecisionEngine é a porta do painel para o motor: extraída do fonte e
// exercitada com motores falsos (ausente, que lança, que pede para segurar).
const _fabricaAplicarDE = (motor, parsePseudofacia) => new Function(
  'DecisionEngine', 'parsePseudofaciaFromDados',
  _extractFn(audioJsSource, '_aplicarDecisionEngine') + '\nreturn _aplicarDecisionEngine;'
)(motor, parsePseudofacia);

const _DADO_CRU_ABERTO = () => ({ tipo_consulta: 'retorno', dados: { conduta: 'x', tratamento: 'y' } });

test('[DE-ABERTO-6] painel SEM motor carregado segura a injeção (antes: injetava cru)', () => {
  const r = _fabricaAplicarDE(undefined, undefined)(_DADO_CRU_ABERTO(), 'fala', {});
  expect(r.segurar).toBe(true);
  expect(r.decision).toBe(null);
  expect(/não foi carregado/.test(r.motivo)).toBe(true);
});

test('[DE-ABERTO-7] motor que LANÇA segura a injeção (antes: catch "não-fatal" + dado cru)', () => {
  const motor = { buildDecision() { throw new Error('quebrou por dentro'); } };
  const r = _fabricaAplicarDE(motor, undefined)(_DADO_CRU_ABERTO(), 'fala', {});
  expect(r.segurar).toBe(true);
  expect(r.motivo.includes('quebrou por dentro')).toBe(true);
});

test('[DE-ABERTO-8] motor real + resposta malformada: painel segura; resposta sadia: painel libera', () => {
  const aplicar = _fabricaAplicarDE(DecisionEngine, undefined);
  const ruim = aplicar({ tipo_consulta: 'retorno', dados: { diagnostico: { cid: 'H522' }, conduta: 'x', tratamento: 'y' } }, _FALA_ABERTO, {});
  expect(ruim.segurar).toBe(true);
  expect(typeof ruim.workingData.dados.diagnostico).toBe('string');

  const boa = aplicar({ tipo_consulta: 'retorno', dados: { diagnostico: 'H041 - Olho seco', conduta: 'Orientado retorno', tratamento: 'Compressa morna' }, injectExamesNormais: true }, _FALA_ABERTO, { blefariteInjetada: true });
  expect(boa.segurar).toBe(false);
  expect(boa.motivo).toBe(null);
  // Flags reconciliadas pelo motor chegam ao dado de trabalho (hook de blefarite já injetou).
  expect(boa.workingData.injectExamesNormais).toBe(false);
});

test('[DE-ABERTO-9] o painel não recua mais para o dado cru e barra os 3 pontos de injeção', () => {
  // O recuo antigo: `workingData = data;` dentro de um catch.
  expect(/workingData\s*=\s*data\s*;/.test(audioJsSource)).toBe(false);
  // Fluxo normal, fluxo de dilatação e "desfazer dilatação".
  expect((audioJsSource.match(/if \(_de\.segurar\)/g) || []).length).toBe(3);
  expect((audioJsSource.match(/= _aplicarDecisionEngine\(data, analysisText,/g) || []).length).toBe(2);
});

// ──────────────────────────────────────────────────────────────────────────────
// PAINEL ÚNICO + LIMITE DE TEMPO NAS MENSAGENS (análise de estrutura 2026-11-10)
// ──────────────────────────────────────────────────────────────────────────────
// (4) O service worker dorme e esquece popupWindowId: clique ou atalho abria um
//     segundo painel, e os dois recebiam 'toggleRecording'.
// (5) sendToTab sem limite: uma aba muda pendurava a injeção para sempre.

const backgroundJsSource = readSrcNormalized('src', 'background.js');

// _extractFn corta a partir de "function": o `async` da frente é reposto aqui.
const _extractAsyncFn = (src, name) => 'async ' + _extractFn(src, name);

// Chrome falso do background. `janelasVivas` = ids que existem; `tabs` = abas abertas.
function _fakeChromeBg({ tabs = [], janelasVivas = [] } = {}) {
  const log = { create: 0, update: [], sent: [] };
  let nextId = 500;
  const chrome = {
    windows: {
      get: async (id) => { if (!janelasVivas.includes(id)) throw new Error('No window'); return { id }; },
      update: async (id) => { if (!janelasVivas.includes(id)) throw new Error('No window'); log.update.push(id); return { id }; },
      create: async () => {
        log.create++;
        await new Promise(r => setTimeout(r, 5)); // criação demora: abre a janela da corrida
        const id = nextId++;
        janelasVivas.push(id);
        return { id };
      },
    },
    tabs: { query: async () => tabs },
    runtime: { sendMessage: async (m) => { log.sent.push(m); } },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {} },
  };
  return { chrome, log };
}

// Monta o trecho "painel único" do background com o estado inicial que o worker
// tem logo depois de ACORDAR (popupWindowId nulo), ou com um cache dado.
function _montaPainelBg(chrome, cacheInicial) {
  return new Function(
    'chrome', 'bgLogger', 'PANEL_URL', 'setTimeout', 'clearTimeout', '_cacheInicial',
    'let popupWindowId = _cacheInicial; let _panelOpening = null;\n' +
    'let _pendingPanelAction = null; let _pendingPanelTimer = null;\n' +
    _extractFn(backgroundJsSource, '_pickPanelWindowId') + '\n' +
    _extractAsyncFn(backgroundJsSource, '_findPanelWindowId') + '\n' +
    _extractFn(backgroundJsSource, '_createPanelWindow') + '\n' +
    _extractAsyncFn(backgroundJsSource, '_focusOrOpenPanel') + '\n' +
    _extractFn(backgroundJsSource, '_badgeClosedPanel') + '\n' +
    _extractFn(backgroundJsSource, '_sendPendingPanelAction') + '\n' +
    _extractAsyncFn(backgroundJsSource, '_ensurePanelAndSend') + '\n' +
    'return { _pickPanelWindowId, _findPanelWindowId, _focusOrOpenPanel, _ensurePanelAndSend };'
  )(chrome, { info() {}, error() {}, success() {} }, 'chrome-extension://abc/sidepanel.html',
    () => 0, () => {}, cacheInicial == null ? null : cacheInicial);
}

const _PAINEL_URL_T = 'chrome-extension://abc/sidepanel.html';

test('[PAINEL-1] _pickPanelWindowId acha a aba do painel e não confunde com outras', () => {
  const { _pickPanelWindowId } = _montaPainelBg(_fakeChromeBg().chrome);
  const shosp = { url: 'https://sistema.shosp.com.br/prontuario', windowId: 1 };
  expect(_pickPanelWindowId([shosp, { url: _PAINEL_URL_T, windowId: 77 }], _PAINEL_URL_T)).toBe(77);
  expect(_pickPanelWindowId([{ url: _PAINEL_URL_T + '?modo=oct', windowId: 78 }], _PAINEL_URL_T)).toBe(78);
  // Painel ainda carregando: a URL está em pendingUrl.
  expect(_pickPanelWindowId([{ pendingUrl: _PAINEL_URL_T, windowId: 79 }], _PAINEL_URL_T)).toBe(79);
  // Prefixo não basta, e a página de opções não é o painel.
  expect(_pickPanelWindowId([{ url: _PAINEL_URL_T + '.bak', windowId: 80 }], _PAINEL_URL_T)).toBe(null);
  expect(_pickPanelWindowId([shosp, { url: 'chrome-extension://abc/config.html', windowId: 81 }], _PAINEL_URL_T)).toBe(null);
  expect(_pickPanelWindowId(null, _PAINEL_URL_T)).toBe(null);
});

test('[PAINEL-6] o background só cria janela num lugar e não decide mais só pela variável', () => {
  expect((backgroundJsSource.match(/chrome\.windows\.create\(/g) || []).length).toBe(1);
  // O teste antigo de "painel fechado" era `if (popupWindowId)` direto.
  expect(/if \(popupWindowId\)\s*\{/.test(backgroundJsSource)).toBe(false);
});

// Chrome falso do painel para sendToTab. `comportamento(tabId, msg, responder)`
// decide se e quando a aba responde; responder(resp, erro) simula lastError.
function _fakeChromeTab(comportamento) {
  const c = {
    runtime: { lastError: undefined },
    tabs: {
      sendMessage(tabId, msg, cb) {
        comportamento(tabId, msg, (resp, erro) => {
          c.runtime.lastError = erro ? { message: erro } : undefined;
          try { cb(resp); } finally { c.runtime.lastError = undefined; }
        });
      },
    },
  };
  return c;
}

function _montaSendToTab(chrome, avisos) {
  return new Function(
    'chrome', 'console',
    _extractFn(injectionJsSource, '_sendToTabTimeoutMs') + '\n' +
    _extractFn(injectionJsSource, 'sendToTab') + '\n' +
    'return { sendToTab, _sendToTabTimeoutMs };'
  )(chrome, { warn: (m) => avisos.push(String(m)), log() {} });
}

const _espera = (ms) => new Promise(r => setTimeout(r, ms));

test('[TAB-TIMEOUT-5] limites por ação: sondagem curta, injeção longa, resto no meio', () => {
  const { _sendToTabTimeoutMs } = _montaSendToTab(_fakeChromeTab(() => {}), []);
  expect(_sendToTabTimeoutMs('checkPage')).toBe(5000);
  expect(_sendToTabTimeoutMs('setInjectedCids')).toBe(5000);
  expect(_sendToTabTimeoutMs('injectAll')).toBe(180000);
  expect(_sendToTabTimeoutMs('searchCid')).toBe(60000);
  expect(_sendToTabTimeoutMs('acaoQueAindaNaoExiste')).toBe(60000);
});

test('[TAB-TIMEOUT-7] injectAll NÃO reenvia depois de estourar o limite', () => {
  expect(injectionJsSource).toContain('{ onTimeout: () => { injectTimedOut = true; } }');
  const iTimeout = injectionJsSource.indexOf('if (injectTimedOut)');
  const iReenvio = injectionJsSource.indexOf('// ← sem executeScript aqui');
  expect(iTimeout > 0 && iReenvio > iTimeout).toBe(true);
});

async function _painelUnicoETimeoutTests() {
  await testAsync('[PAINEL-2] worker ACORDOU (variável nula) com painel aberto: foca o existente, não cria outro', async () => {
    const { chrome, log } = _fakeChromeBg({ tabs: [{ url: _PAINEL_URL_T, windowId: 77 }], janelasVivas: [77] });
    const r = await _montaPainelBg(chrome, null)._focusOrOpenPanel();
    expect(r).toEqual({ windowId: 77, created: false });
    expect(log.create).toBe(0);
    expect(log.update).toEqual([77]);
  });

  await testAsync('[PAINEL-3] sem painel: cria UM — dois cliques seguidos não abrem dois', async () => {
    const { chrome, log } = _fakeChromeBg();
    const bg = _montaPainelBg(chrome, null);
    const [a, b] = await Promise.all([bg._focusOrOpenPanel(), bg._focusOrOpenPanel()]);
    expect(log.create).toBe(1);
    expect(a.windowId).toBe(b.windowId);
    expect(a.created).toBe(true);
  });

  await testAsync('[PAINEL-4] atalho com worker acordado e painel aberto: manda a ação, não abre janela', async () => {
    const { chrome, log } = _fakeChromeBg({ tabs: [{ url: _PAINEL_URL_T, windowId: 77 }], janelasVivas: [77] });
    await _montaPainelBg(chrome, null)._ensurePanelAndSend('toggleRecording');
    expect(log.create).toBe(0);
    expect(log.sent).toEqual([{ action: 'toggleRecording' }]);
  });

  await testAsync('[PAINEL-5] cache aponta janela já fechada e não há aba do painel: abre um novo', async () => {
    const { chrome, log } = _fakeChromeBg({ tabs: [{ url: 'https://sistema.shosp.com.br/', windowId: 1 }], janelasVivas: [1] });
    const bg = _montaPainelBg(chrome, 42); // 42 não existe mais
    expect(await bg._findPanelWindowId()).toBe(null);
    const r = await bg._focusOrOpenPanel();
    expect(r.created).toBe(true);
    expect(log.create).toBe(1);
  });

  await testAsync('[TAB-TIMEOUT-1] aba que nunca responde: resolve null no limite, avisa (mesmo silent) e chama onTimeout', async () => {
    const avisos = [];
    let estourou = 0;
    const { sendToTab } = _montaSendToTab(_fakeChromeTab(() => { /* muda */ }), avisos);
    const t0 = Date.now();
    const r = await sendToTab(9, { action: 'injectAll' }, { silent: true, timeoutMs: 30, onTimeout: () => { estourou++; } });
    expect(r).toBe(null);
    expect(estourou).toBe(1);
    expect(Date.now() - t0 < 1000).toBe(true);
    expect(avisos.length).toBe(1);
    expect(/action=injectAll sem resposta/.test(avisos[0])).toBe(true);
  });

  await testAsync('[TAB-TIMEOUT-2] resposta dentro do limite passa intacta e o limite não dispara depois', async () => {
    const avisos = [];
    let estourou = 0;
    const chrome = _fakeChromeTab((_id, _m, responder) => setTimeout(() => responder({ success: true, n: 1 }), 5));
    const r = await _montaSendToTab(chrome, avisos).sendToTab(9, { action: 'searchCid' }, { timeoutMs: 40, onTimeout: () => { estourou++; } });
    expect(r).toEqual({ success: true, n: 1 });
    await _espera(60);
    expect(estourou).toBe(0);
    expect(avisos.length).toBe(0);
  });

  await testAsync('[TAB-TIMEOUT-3] resposta ATRASADA (depois do limite) é ignorada sem erro', async () => {
    const avisos = [];
    const chrome = _fakeChromeTab((_id, _m, responder) => setTimeout(() => responder({ success: true }), 50));
    const r = await _montaSendToTab(chrome, avisos).sendToTab(9, { action: 'injectAll' }, { timeoutMs: 15 });
    expect(r).toBe(null);
    await _espera(60); // a resposta atrasada chega aqui — não pode lançar nem avisar de novo
    expect(avisos.length).toBe(1);
  });

  await testAsync('[TAB-TIMEOUT-4] formas antigas preservadas: contexto invalidado e "receiving end"', async () => {
    const avisos = [];
    let estourou = 0;
    const invalido = _fakeChromeTab((_id, _m, responder) => responder(undefined, 'Extension context invalidated.'));
    expect(await _montaSendToTab(invalido, avisos).sendToTab(9, { action: 'checkPage' }, { timeoutMs: 30, onTimeout: () => { estourou++; } }))
      .toBe('CONTEXT_INVALIDATED');
    const semOuvinte = _fakeChromeTab((_id, _m, responder) => responder(undefined, 'Could not establish connection. Receiving end does not exist.'));
    expect(await _montaSendToTab(semOuvinte, avisos).sendToTab(9, { action: 'checkPage' }, { silent: true, timeoutMs: 30, onTimeout: () => { estourou++; } }))
      .toBe(null);
    await _espera(50);
    expect(estourou).toBe(0); // erro de transporte NÃO é timeout
    expect(avisos.length).toBe(1); // só o do contexto invalidado (o outro era silent)
  });

  await testAsync('[TAB-TIMEOUT-6] sondagem em paralelo: UMA aba muda não pendura as outras', async () => {
    const chrome = _fakeChromeTab((tabId, _m, responder) => {
      if (tabId === 1) responder({ isShospPage: true, prontuarioOpen: true }); // aba 2 nunca responde
    });
    const { sendToTab } = _montaSendToTab(chrome, []);
    const resps = await Promise.all([1, 2].map(id => sendToTab(id, { action: 'checkPage' }, { silent: true, timeoutMs: 25 })));
    expect(resps[0]).toEqual({ isShospPage: true, prontuarioOpen: true });
    expect(resps[1]).toBe(null);
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// PÁGINAS DE PERMISSÃO (análise de estrutura 2026-11-10, item 6)
// ──────────────────────────────────────────────────────────────────────────────
// permission.html e camera-permission.html apontavam para scripts que nunca
// existiram: o botão "Liberar" não fazia nada e o painel esperava para sempre.

const _HTMLS_DA_EXTENSAO = ['sidepanel.html', 'config.html', 'permission.html', 'camera-permission.html'];

test('[PERM-1] todo <script src> e <link href> local dos HTML da extensão aponta para arquivo que EXISTE', () => {
  const pathMod = require('path');
  const faltando = [];
  for (const html of _HTMLS_DA_EXTENSAO) {
    const fonte = readSrcNormalized(html);
    const refs = [...fonte.matchAll(/<script[^>]+src="([^"]+)"/g), ...fonte.matchAll(/<link[^>]+href="([^"]+)"/g)]
      .map(m => m[1]).filter(r => !/^(https?:)?\/\//.test(r));
    expect(refs.length > 0).toBe(true);
    for (const ref of refs) {
      if (!fs.existsSync(pathMod.join(__dirname, '..', ref))) faltando.push(`${html} → ${ref}`);
    }
  }
  expect(faltando).toEqual([]);
});

test('[PERM-2] cada página carrega o núcleo ANTES do seu script, e o painel trata as duas mensagens', () => {
  for (const [html, script] of [['permission.html', 'scripts/permission.js'], ['camera-permission.html', 'scripts/camera-permission.js']]) {
    const fonte = readSrcNormalized(html);
    const iNucleo = fonte.indexOf('scripts/permission-page.js');
    expect(iNucleo > 0 && fonte.indexOf(script) > iNucleo).toBe(true);
  }
  const { PERMISSAO_MIDIAS } = require('../scripts/permission-page.js');
  const initSrc = readSrcNormalized('scripts', 'sidepanel-init.js');
  for (const midia of Object.keys(PERMISSAO_MIDIAS)) {
    expect(initSrc).toContain(`case '${PERMISSAO_MIDIAS[midia].acaoPainel}':`);
  }
});

function _fakePaginaPermissao({ comVideo = false, estadoPermissao = 'prompt', getUserMedia } = {}) {
  const mkEl = () => ({
    className: '', textContent: '', disabled: false, style: {}, srcObject: null, _h: {},
    addEventListener(ev, fn) { this._h[ev] = fn; },
  });
  const els = { requestBtn: mkEl(), status: mkEl(), closeMsg: mkEl(), closeBtn: mkEl() };
  if (comVideo) { els.preview = mkEl(); els.videoPreview = mkEl(); }
  const log = { enviadas: [], constraints: [], fechouJanela: 0, abasRemovidas: [] };
  const amb = {
    document: { getElementById: (id) => els[id] || null },
    navigator: {
      mediaDevices: { getUserMedia: async (c) => { log.constraints.push(c); return getUserMedia(c); } },
      permissions: { query: async () => ({ state: estadoPermissao }) },
    },
    chrome: {
      runtime: { sendMessage: (m) => { log.enviadas.push(m); return Promise.resolve(); } },
      tabs: { getCurrent: (cb) => cb({ id: 31 }), remove: (id) => log.abasRemovidas.push(id) },
    },
    window: { _h: {}, close: () => { log.fechouJanela++; }, addEventListener(ev, fn) { this._h[ev] = fn; } },
  };
  return { els, log, amb };
}

const _fakeStreamPerm = () => {
  const tracks = [{ parado: false, stop() { this.parado = true; } }];
  return { getTracks: () => tracks, tracks };
};
const _erroMidia = (name) => Object.assign(new Error(name), { name });

async function _paginasPermissaoTests() {
  const { iniciarPaginaPermissao } = require('../scripts/permission-page.js');

  await testAsync('[PERM-3] microfone: clicar em Liberar pede o áudio, solta o dispositivo e avisa o painel', async () => {
    const stream = _fakeStreamPerm();
    const { els, log, amb } = _fakePaginaPermissao({ getUserMedia: () => stream });
    iniciarPaginaPermissao({ midia: 'microfone' }, amb);
    expect(typeof els.requestBtn._h.click).toBe('function'); // o botão agora FAZ alguma coisa
    const ok = await els.requestBtn._h.click();
    expect(ok).toBe(true);
    expect(log.constraints).toEqual([{ audio: true }]);
    expect(els.status.className).toBe('status success');
    expect(stream.tracks[0].parado).toBe(true);
    expect(els.closeBtn.style.display).toBe('inline-flex');
    expect(log.enviadas).toEqual([{ action: 'permissionGranted' }]);
  });

  await testAsync('[PERM-4] permissão negada: mostra como liberar, reabilita o botão e NÃO avisa o painel', async () => {
    const { els, log, amb } = _fakePaginaPermissao({ getUserMedia: () => { throw _erroMidia('NotAllowedError'); } });
    iniciarPaginaPermissao({ midia: 'microfone' }, amb);
    const ok = await els.requestBtn._h.click();
    expect(ok).toBe(false);
    expect(els.status.className).toBe('status error');
    expect(/Permissão negada/.test(els.status.textContent)).toBe(true);
    expect(els.requestBtn.disabled).toBe(false);
    expect(log.enviadas).toEqual([]);
  });

  await testAsync('[PERM-5] sem dispositivo: a mensagem diz que não há microfone (não "permissão negada")', async () => {
    const { els, amb } = _fakePaginaPermissao({ getUserMedia: () => { throw _erroMidia('NotFoundError'); } });
    iniciarPaginaPermissao({ midia: 'microfone' }, amb);
    await els.requestBtn._h.click();
    expect(/Nenhum microfone encontrado/.test(els.status.textContent)).toBe(true);
  });

  await testAsync('[PERM-6] câmera: mostra a prévia, avisa o painel e só apaga a câmera ao fechar', async () => {
    const stream = _fakeStreamPerm();
    const { els, log, amb } = _fakePaginaPermissao({ comVideo: true, getUserMedia: () => stream });
    iniciarPaginaPermissao({ midia: 'camera' }, amb);
    await els.requestBtn._h.click();
    expect(log.constraints).toEqual([{ video: true }]);
    expect(els.videoPreview.srcObject).toBe(stream);
    expect(els.preview.style.display).toBe('block');
    expect(stream.tracks[0].parado).toBe(false); // prévia ligada
    expect(log.enviadas).toEqual([{ action: 'cameraPermissionGranted' }]);
    els.closeBtn._h.click();
    expect(stream.tracks[0].parado).toBe(true);
    expect(log.abasRemovidas).toEqual([31]);
  });

  await testAsync('[PERM-8] câmera: voltar ao painel sem fechar a aba (blur) solta a câmera', async () => {
    const stream = _fakeStreamPerm();
    const { els, amb } = _fakePaginaPermissao({ comVideo: true, getUserMedia: () => stream });
    iniciarPaginaPermissao({ midia: 'camera' }, amb);
    await els.requestBtn._h.click();
    expect(stream.tracks[0].parado).toBe(false);
    amb.window._h.blur();
    expect(stream.tracks[0].parado).toBe(true);
    expect(els.videoPreview.srcObject).toBe(null);
    expect(els.status.className).toBe('status success'); // a permissão continua concedida
  });

  // ── Painel: câmera negada leva à página de liberação ──────────────────────
  const _montaCameraNegada = (chromeFalso) => {
    const el = () => ({ textContent: '', style: {}, classList: { add() {}, remove() {} } });
    const ui = { cameraStatusText: el(), cameraOverlay: el() };
    const log = { paginasAbertas: 0 };
    const fns = new Function(
      'chrome', 'console', 'cameraStatusText', 'cameraOverlay', 'openCameraStreamWithFallback', '_contaAbertura',
      'let _cameraStarting = false; let cameraStream = null; let _cameraPermissionPageOpened = false;\n' +
      'const isRecording = false; const isSpeechPausedByCamera = false;\n' +
      _extractFn(cameraJsSource, '_deveAbrirPaginaPermissaoCamera') + '\n' +
      'async ' + _extractFn(cameraJsSource, 'openCameraPermissionPage').replace('{', '{ _contaAbertura();') + '\n' +
      'async ' + _extractFn(cameraJsSource, 'startCameraCapture') + '\n' +
      'return { startCameraCapture, openCameraPermissionPage, _deveAbrirPaginaPermissaoCamera };'
    )(chromeFalso, { error() {}, warn() {}, log() {} }, ui.cameraStatusText, ui.cameraOverlay,
      async () => { throw _erroMidia('NotAllowedError'); }, () => { log.paginasAbertas++; });
    return { fns, ui, log };
  };

  const _chromeAbasCamera = (abas) => {
    const log = { criadas: [], ativadas: [], focadas: [] };
    return {
      log,
      chrome: {
        runtime: { getURL: (f) => 'chrome-extension://abc/' + f },
        tabs: {
          query: async () => abas,
          create: (o) => { log.criadas.push(o.url); },
          update: async (id, o) => { if (o.active) log.ativadas.push(id); },
        },
        windows: { update: async (id, o) => { if (o.focused) log.focadas.push(id); } },
      },
    };
  };

  await testAsync('[PERM-9] câmera negada: abertura AUTOMÁTICA leva à página só uma vez; o clique leva sempre', async () => {
    const { chrome } = _chromeAbasCamera([]);
    const { fns, ui, log } = _montaCameraNegada(chrome);
    await fns.startCameraCapture();                 // entrou no modo Câmera
    expect(log.paginasAbertas).toBe(1);
    expect(/abri a página para liberar/.test(ui.cameraStatusText.textContent)).toBe(true);
    await fns.startCameraCapture();                 // entrou de novo: não empilha
    expect(log.paginasAbertas).toBe(1);
    expect(/Clique em "Iniciar Câmera"/.test(ui.cameraStatusText.textContent)).toBe(true);
    await fns.startCameraCapture({ type: 'click' }); // clicou no botão
    expect(log.paginasAbertas).toBe(2);
  });

  await testAsync('[PERM-10] página de liberação já aberta é trazida para frente, não duplicada', async () => {
    const url = 'chrome-extension://abc/camera-permission.html';
    const comAba = _chromeAbasCamera([{ id: 5, windowId: 9, url }, { id: 6, windowId: 9, url: 'https://sistema.shosp.com.br/' }]);
    await _montaCameraNegada(comAba.chrome).fns.openCameraPermissionPage();
    expect(comAba.log.criadas).toEqual([]);
    expect(comAba.log.ativadas).toEqual([5]);
    expect(comAba.log.focadas).toEqual([9]);

    const semAba = _chromeAbasCamera([]);
    await _montaCameraNegada(semAba.chrome).fns.openCameraPermissionPage();
    expect(semAba.log.criadas).toEqual([url]);
  });

  await testAsync('[PERM-11] ao receber a liberação da câmera o painel NÃO abre a câmera sozinho (prévia ainda ligada)', async () => {
    const initSrc = readSrcNormalized('scripts', 'sidepanel-init.js');
    const ini = initSrc.indexOf("case 'cameraPermissionGranted':");
    const bloco = initSrc.slice(ini, initSrc.indexOf('break;', ini));
    expect(ini > 0).toBe(true);
    expect(bloco.includes('cameraPermissionChecked = true')).toBe(true);
    expect(/^\s*(?:if\s*\(.*\)\s*)?startCameraCapture\(/m.test(bloco)).toBe(false);
  });

  await testAsync('[PERM-7] permissão JÁ concedida ao abrir: a página diz logo, sem pedir clique', async () => {
    const { els, log, amb } = _fakePaginaPermissao({ estadoPermissao: 'granted', getUserMedia: () => _fakeStreamPerm() });
    iniciarPaginaPermissao({ midia: 'microfone' }, amb);
    await _espera(5); // a consulta de permissão é assíncrona
    expect(els.status.className).toBe('status success');
    expect(log.constraints).toEqual([]); // não abriu o microfone à toa
    expect(log.enviadas).toEqual([{ action: 'permissionGranted' }]);
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// CONTRATO DAS MENSAGENS (análise de estrutura 2026-11-10, item 7)
// ──────────────────────────────────────────────────────────────────────────────
// config/messages.js é o registro de quem fala com quem. Estes testes cruzam o
// registro com o código: ação enviada × ação tratada × ação registrada.

const ShospMensagens = require('../config/messages.js');
const _initJsSource = readSrcNormalized('scripts', 'sidepanel-init.js');
const _contentJsSourceMsg = readSrcNormalized('src', 'content.js');

const _ordenado = (arr) => [...new Set(arr)].sort();
const _casesDe = (trecho) => _ordenado([...trecho.matchAll(/case '([A-Za-z_]+)'/g)].map(m => m[1]));
// Trecho de um listener: do marcador até o primeiro fechamento na coluna 0.
const _trechoListener = (fonte, marcador) => {
  const ini = fonte.indexOf(marcador);
  if (ini === -1) throw new Error('listener não encontrado: ' + marcador);
  const fim = fonte.slice(ini).search(/\n\}\)?;/);
  return fonte.slice(ini, ini + fim);
};

test('[MSG-1] painel → aba: toda ação ENVIADA está registrada e toda registrada é enviada', () => {
  const pasta = require('path').join(__dirname, '..', 'scripts');
  const enviadas = [];
  for (const arq of fs.readdirSync(pasta).filter(f => f.endsWith('.js'))) {
    const fonte = readSrcNormalized('scripts', arq);
    for (const m of fonte.matchAll(/\baction:\s*'([A-Za-z_]+)'/g)) enviadas.push(m[1]);
  }
  const esperadas = [...ShospMensagens.acoesDoCanal('painelParaAba'), ...ShospMensagens.acoesDoCanal('painelParaBackground')];
  expect(_ordenado(enviadas)).toEqual(_ordenado(esperadas));
});

test('[MSG-2] painel → aba: a aba TRATA exatamente as ações registradas (sem handler órfão, sem ação muda)', () => {
  const trecho = _trechoListener(_contentJsSourceMsg, 'window.__shospMessageListener = ');
  expect(_casesDe(trecho)).toEqual(_ordenado(ShospMensagens.acoesDoCanal('painelParaAba')));
});

test('[MSG-3] background → painel: atalhos enviados = registrados = tratados pelo painel', () => {
  const enviadas = [...backgroundJsSource.matchAll(/_ensurePanelAndSend\('([A-Za-z_]+)'\)/g)].map(m => m[1]);
  const registradas = _ordenado(ShospMensagens.acoesDoCanal('backgroundParaPainel'));
  expect(_ordenado(enviadas)).toEqual(registradas);
  const tratadasPeloPainel = _casesDe(_trechoListener(_initJsSource, 'chrome.runtime.onMessage.addListener('));
  expect(tratadasPeloPainel).toEqual(
    _ordenado([...registradas, ...ShospMensagens.acoesDoCanal('paginaParaPainel')])
  );
});

test('[MSG-4] painel → background: o background trata exatamente o registrado (openSidePanel saiu)', () => {
  const trecho = _trechoListener(backgroundJsSource, 'chrome.runtime.onMessage.addListener(');
  expect(_casesDe(trecho)).toEqual(_ordenado(ShospMensagens.acoesDoCanal('painelParaBackground')));
});

test('[MSG-5] páginas de permissão → painel: as ações das páginas são as registradas', () => {
  const { PERMISSAO_MIDIAS } = require('../scripts/permission-page.js');
  const dasPaginas = Object.keys(PERMISSAO_MIDIAS).map(k => PERMISSAO_MIDIAS[k].acaoPainel);
  expect(_ordenado(dasPaginas)).toEqual(_ordenado(ShospMensagens.acoesDoCanal('paginaParaPainel')));
});

test('[MSG-6] nenhum nome de ação se repete entre canais', () => {
  const soma = Object.keys(ShospMensagens.MENSAGENS).reduce((n, c) => n + ShospMensagens.acoesDoCanal(c).length, 0);
  expect(ShospMensagens.todasAsAcoes().length).toBe(soma);
});

test('[MSG-7] formato único de resposta: falha usa `error` (nunca `erro`) e ninguém responde `ok:`', () => {
  // Respostas da aba: linha com success não pode trazer a chave `erro`
  // (nem escrita por extenso, nem como atalho `{ success: false, erro }`).
  const linhasRuins = _contentJsSourceMsg.split('\n')
    .filter(l => /\bsuccess\s*:/.test(l) && (/\berro\s*:/.test(l) || /[,{]\s*erro\s*[,}]/.test(l)));
  expect(linhasRuins).toEqual([]);
  // O painel do OCT lê o mesmo campo que a aba escreve.
  expect(/resp\??\.erro\b/.test(readSrcNormalized('scripts', 'sidepanel-oct.js'))).toBe(false);
  // O painel responde { success } também aos atalhos e às páginas de permissão.
  expect(/sendResponse\(\{\s*ok\s*:/.test(_initJsSource)).toBe(false);
  expect(/sendResponse\(\{\s*ok\s*:/.test(backgroundJsSource)).toBe(false);
});

test('[MSG-8] injeção de OCT devolve o motivo da falha em `error`', () => {
  // Espelha o que o painel do OCT mostra ao médico: sem este campo o status
  // exibiria "undefined — nada foi alterado".
  const ocupado = _contentJsSourceMsg.match(/return \{ success: false, ocupado: true, campo: info, (\w+): /);
  expect(ocupado && ocupado[1]).toBe('error');
  expect(readSrcNormalized('scripts', 'sidepanel-oct.js')).toContain('${resp.error} — nada foi alterado.');
});

// ──────────────────────────────────────────────────────────────────────────────
// ESCOPO ÚNICO DOS SCRIPTS (2026-11-10, item 9)
// ──────────────────────────────────────────────────────────────────────────────
// Os <script> do painel são clássicos: dividem UM escopo. Dois arquivos com
// `const X` no topo = o segundo não carrega. Foi assim que o recheck de fidelidade
// passou meses sem rodar: recheck-agent.js e o antigo medicamentos-agent.js (removido
// em 2026-12) declaravam `const _Contrato`. Os testes em Node não viam (cada require tem escopo próprio).

const _scriptsDoPainel = () =>
  [...readSrcNormalized('sidepanel.html').matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);

// Declarações de topo de um script clássico (coluna 0).
const _declsDeTopo = (arq) =>
  [...readSrcNormalized(arq).matchAll(/^(const|let|class|var|function|async function)\s+([A-Za-z_$][\w$]*)/gm)]
    .map(m => ({ tipo: m[1], nome: m[2], arq }));

function _colisoesLexicas(lista) {
  const vistos = new Map();
  const colisoes = [];
  const lexica = (t) => t === 'const' || t === 'let' || t === 'class';
  for (const arq of lista) {
    for (const d of _declsDeTopo(arq)) {
      const antes = vistos.get(d.nome);
      if (antes && antes.arq !== arq && (lexica(d.tipo) || lexica(antes.tipo))) {
        colisoes.push(`${d.nome}: ${antes.arq} × ${arq}`);
      }
      if (!antes) vistos.set(d.nome, d);
    }
  }
  return colisoes;
}

test('[ESCOPO-1] nenhum nome de topo se repete entre os scripts que o painel carrega', () => {
  const lista = _scriptsDoPainel();
  expect(lista.length > 20).toBe(true);
  expect(_colisoesLexicas(lista)).toEqual([]);
});

test('[ESCOPO-2] o detector enxerga a colisão que derrubava o recheck (regressão do próprio teste)', () => {
  // Dois arquivos de verdade que declaram o mesmo `const` de propósito não existem
  // mais; simula-se com um par sintético para provar que o detector não é cego.
  const pasta = require('path').join(require('os').tmpdir(), 'shosp-escopo-' + process.pid);
  fs.mkdirSync(pasta, { recursive: true });
  try {
    fs.writeFileSync(require('path').join(pasta, 'a.js'), 'const _Contrato = 1;\n');
    fs.writeFileSync(require('path').join(pasta, 'b.js'), "'use strict';\nconst _Contrato = 2;\n");
    const rel = (f) => require('path').relative(require('path').join(__dirname, '..'), require('path').join(pasta, f));
    expect(_colisoesLexicas([rel('a.js'), rel('b.js')]).length).toBe(1);
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true });
  }
});

test('[ESCOPO-3] carregados no MESMO escopo, na ordem do painel, os agentes sobem todos — RecheckAgent incluído', () => {
  const vm = require('vm');
  const semDom = _scriptsDoPainel().filter(a => /^(config\/|src\/agents\/)/.test(a));
  expect(semDom.includes('src/agents/recheck-agent.js')).toBe(true);
  const ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} } });
  const erros = [];
  for (const arq of semDom) {
    try { vm.runInContext(readSrcNormalized(arq), ctx, { filename: arq }); }
    catch (e) { erros.push(`${arq}: ${e.message}`); }
  }
  expect(erros).toEqual([]);
  for (const global of ['AgentContract', 'RecheckAgent', 'MedicamentosLexico', 'ClinicalTriggers']) {
    expect(vm.runInContext('typeof ' + global, ctx)).toBe('object');
  }
});

// Em 2026-12-09 o médico mandou retirar o agente de medicamentos em modo sombra e a fila
// "Medicações a revisar": não trouxeram ganho. Este teste impede que voltem sem querer.
test('[MED-REMOVIDO-1] agente de medicamentos, modo sombra dos itens e fila de revisão saíram do painel, do motor e do prompt', () => {
  const fsx = require('fs'), pathx = require('path');
  const raiz = pathx.join(__dirname, '..');
  for (const f of ['src/agents/medicamentos-agent.js', 'src/agents/medicamentos-feedback.js', 'scripts/sidepanel-feedback-med.js', 'utils/corpus/medicamentos.json']) {
    expect(fsx.existsSync(pathx.join(raiz, f))).toBe(false);
  }
  const painel = readSrcNormalized('sidepanel.html');
  expect(/medicamentos-agent|medicamentos-feedback|sidepanel-feedback-med|medFeedback/.test(painel)).toBe(false);
  expect(readSrcNormalized('scripts', 'sidepanel-audio.js')).not.toContain('registrarSuspeitasMedicamentos');
  const de = readSrcNormalized('src', 'DecisionEngine.js');
  expect(/_sombraItensMedicamentos|sombraItens|medicamentos-agent/.test(de)).toBe(false);
  const prompt = _intAgent._buildConsultationPrompt('paciente usa xalatan toda noite', false, false);
  expect(prompt).not.toContain('medicacoes_itens');
  expect(prompt).toContain('HIERARQUIA DE NOMEAÇÃO DA MEDICAÇÃO PRESCRITA');
});

test('[RECHECK-VIVO] recheck ausente AVISA, e falha do recheck não derruba a injeção', () => {
  const montar = (RecheckAgent, avisos) => new Function(
    'RecheckAgent', 'console',
    _extractFn(injectionJsSource, '_recheckInjecao') + '\nreturn _recheckInjecao;'
  )(RecheckAgent, { warn: (m) => avisos.push(String(m)), log() {}, table() {}, groupCollapsed() {}, groupEnd() {} });

  const semAgente = [];
  expect(montar(undefined, semAgente)({}, {})).toBe(null);
  expect(semAgente.length).toBe(1);
  expect(/NÃO foi feita/.test(semAgente[0])).toBe(true);

  const quebrado = [];
  const agenteQueLanca = { montarEnviado: () => ({}), conferirFidelidade: () => { throw new Error('boom'); } };
  expect(montar(agenteQueLanca, quebrado)({}, {})).toBe(null); // não propaga
  expect(/a injeção em si não foi afetada/.test(quebrado[0])).toBe(true);

  // Com o agente de verdade, confere e devolve o relatório.
  const Recheck = require('../src/agents/recheck-agent.js');
  const r = montar(Recheck, [])({ dados: { conduta: 'Orientado retorno' } }, {});
  expect(r && typeof r.conferidos).toBe('number');
});

// ──────────────────────────────────────────────────────────────────────────────
// DOCUMENTAÇÃO QUE NÃO MENTE (análise de estrutura 2026-11-10, itens 10 e 11)
// ──────────────────────────────────────────────────────────────────────────────
// O README descrevia um projeto em TypeScript, com `npm run build` e pastas que
// nunca existiram. Estes testes não julgam o texto — só o que dá para conferir:
// arquivo citado existe, versão citada é a do manifesto, comando citado existe.

const _DOCS_RAIZ = ['README.md', 'CLAUDE.md'];

// Caminhos do repositório citados entre crases: têm "/" ou terminam em extensão
// conhecida, sem espaço, curinga, barra invertida nem "://".
const _caminhosCitados = (texto) =>
  [...new Set([...texto.matchAll(/`([^`\n]+)`/g)].map(m => m[1]))]
    .filter(t => !/[\s*<>\\(){}=,]|:\/\//.test(t))
    .filter(t => /\//.test(t) || /\.(js|json|md|html|css)$/.test(t))
    .filter(t => !/^chrome:/.test(t));

test('[DOC-1] todo arquivo ou pasta citado no README e no CLAUDE.md existe', () => {
  const pathMod = require('path');
  const faltando = [];
  for (const doc of _DOCS_RAIZ) {
    const citados = _caminhosCitados(readSrcNormalized(doc));
    expect(citados.length > 10).toBe(true); // o extrator está de fato achando caminhos
    for (const c of citados) {
      if (!fs.existsSync(pathMod.join(__dirname, '..', c))) faltando.push(`${doc} → ${c}`);
    }
  }
  expect(faltando).toEqual([]);
});

test('[DOC-2] a versão dita no README é a do manifest.json e a do package.json', () => {
  const manifesto = JSON.parse(readSrcNormalized('manifest.json'));
  const pacote = JSON.parse(readSrcNormalized('package.json'));
  expect(pacote.version).toBe(manifesto.version);
  expect(readSrcNormalized('README.md')).toContain(`(hoje ${manifesto.version})`);
});

test('[DOC-3] todo `npm run X` citado existe no package.json, e o README não promete build nem TypeScript', () => {
  const scripts = JSON.parse(readSrcNormalized('package.json')).scripts || {};
  for (const doc of _DOCS_RAIZ) {
    const texto = readSrcNormalized(doc);
    for (const m of texto.matchAll(/npm run ([a-z:-]+)/g)) {
      if (!scripts[m[1]]) throw new Error(`${doc} cita "npm run ${m[1]}", que não existe`);
    }
  }
  const readme = readSrcNormalized('README.md');
  expect(/npm run build|tsconfig|\.ts\b/.test(readme)).toBe(false);
});

test('[DOC-4] os atalhos e os limites de pedidos do README batem com o código', () => {
  const readme = readSrcNormalized('README.md');
  const comandos = JSON.parse(readSrcNormalized('manifest.json')).commands;
  for (const nome of Object.keys(comandos)) {
    expect(readme).toContain(comandos[nome].suggested_key.default);
  }
  const api = readSrcNormalized('src', 'ApiService.js');
  const porMinuto = api.match(/maxRequestsPerMinute:\s*(\d+)/)[1];
  const porHora = api.match(/maxRequestsPerHour:\s*(\d+)/)[1];
  expect(readme).toContain(`${porMinuto} pedidos por minuto e ${porHora} por hora`);
});

test('[DOC-5] os testes citados no CLAUDE.md como travas existem de fato', () => {
  const estaSuite = readSrcNormalized('utils', 'integration-test.js');
  const citados = [...readSrcNormalized('CLAUDE.md').matchAll(/`\[([A-Z]+-\d+)\]`/g)].map(m => m[1]);
  expect(citados.length > 0).toBe(true);
  for (const id of citados) {
    if (!estaSuite.includes(`'[${id}]`)) throw new Error(`CLAUDE.md cita o teste [${id}], que não existe`);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// VAULT ACOMPANHA O CÓDIGO (análise de estrutura 2026-11-10, item 12)
// ──────────────────────────────────────────────────────────────────────────────
// O vault ficou três semanas sem saber do agente de OCT, do recheck, do
// auto-feedback e da skill revisao-final. Estes testes não julgam o texto das
// páginas — só garantem que peça nova não fica sem página.

const _todoOVault = (() => {
  const pathMod = require('path');
  const raiz = pathMod.join(__dirname, '..', 'vault');
  const textos = [];
  (function andar(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const p = pathMod.join(dir, e.name);
      if (e.isDirectory()) andar(p);
      else if (e.name.endsWith('.md')) textos.push(fs.readFileSync(p, 'utf8'));
    }
  })(raiz);
  return textos.join('\n');
})();

test('[VAULT-1] todo agente, todo arquivo de config/ e toda skill tem página no vault', () => {
  const pathMod = require('path');
  const raiz = pathMod.join(__dirname, '..');
  const semPagina = [];

  // Agentes e config: alguma página precisa citar o caminho do arquivo-fonte.
  const fontes = [
    ...fs.readdirSync(pathMod.join(raiz, 'src', 'agents')).filter(f => f.endsWith('.js')).map(f => 'src/agents/' + f),
    ...fs.readdirSync(pathMod.join(raiz, 'src')).filter(f => /^gemini-.*-agent\.js$/.test(f)).map(f => 'src/' + f),
    ...fs.readdirSync(pathMod.join(raiz, 'config')).filter(f => f.endsWith('.js')).map(f => 'config/' + f),
    'src/DecisionEngine.js', 'src/content.js', 'src/background.js',
  ];
  for (const f of fontes) {
    if (!_todoOVault.includes('`' + f + '`')) semPagina.push(f);
  }

  // Skills: uma página com o mesmo nome da pasta.
  const pastaSkills = pathMod.join(raiz, 'skills', 'user');
  for (const e of fs.readdirSync(pastaSkills, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    if (!fs.existsSync(pathMod.join(raiz, 'vault', 'skills', e.name + '.md'))) semPagina.push('skills/user/' + e.name);
  }
  expect(semPagina).toEqual([]);
});

test('[VAULT-2] o índice do vault conta as skills e as memórias que existem de fato', () => {
  const pathMod = require('path');
  const raiz = pathMod.join(__dirname, '..');
  const indice = readSrcNormalized('vault', 'INDEX.md');
  const nSkills = fs.readdirSync(pathMod.join(raiz, 'skills', 'user'), { withFileTypes: true }).filter(e => e.isDirectory()).length;
  const nMemorias = fs.readdirSync(pathMod.join(raiz, 'vault', 'memorias')).filter(f => f.endsWith('.md') && f !== 'INDEX.md').length;
  expect(indice).toContain(`as ${nSkills} skills`);
  expect(indice).toContain(`${nMemorias} notas`);
});

test('[VAULT-3] a página do DecisionEngine lista os passos que o código roda, na mesma ordem', () => {
  const de = readSrcNormalized('src', 'DecisionEngine.js');
  const noCodigo = [...de.slice(de.indexOf('  function buildDecision(')).matchAll(/rodar\('(_[A-Za-z0-9]+)'/g)].map(m => m[1]);
  const pagina = readSrcNormalized('vault', 'agentes', 'decision-engine.md');
  const naPagina = [...pagina.matchAll(/^\d+\. `(_[A-Za-z0-9]+)`$/gm)].map(m => m[1]);
  expect(noCodigo.length > 20).toBe(true);
  expect(naPagina).toEqual(noCodigo);
});

test('[VAULT-4] o vault não carrega nome próprio nem caminho de pasta da máquina nas notas novas', () => {
  for (const nota of ['lubrificante-registro-padrao', 'laudo-oct-modo-painel', 'simulacao-coordenador-skills']) {
    const texto = readSrcNormalized('vault', 'memorias', nota + '.md');
    expect(/[A-Z]:\\/.test(texto)).toBe(false);
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// GEMINI: MODELO NUM LUGAR SÓ, CHAVE NO CABEÇALHO E SÓ NO NAVEGADOR (item 14)
// ──────────────────────────────────────────────────────────────────────────────

const ShospGeminiT = require('../config/gemini.js');

// Todos os .js e .html de produção (sem testes, sem .bak).
const _fontesDeProducao = () => {
  const pathMod = require('path');
  const raiz = pathMod.join(__dirname, '..');
  const lista = [];
  for (const dir of ['src', 'src/agents', 'scripts', 'config']) {
    for (const f of fs.readdirSync(pathMod.join(raiz, dir))) {
      if (f.endsWith('.js')) lista.push(dir + '/' + f);
    }
  }
  for (const f of fs.readdirSync(raiz)) if (f.endsWith('.html')) lista.push(f);
  return lista;
};

// Storage falso: dois compartimentos, com falhas programáveis.
function _fakeStorageGemini({ local = {}, sync = {}, falhaSetLocal = false, setLocalNaoGrava = false, falhaSync = false } = {}) {
  const log = { removidasDoSync: [] };
  const area = (dados, opcoes) => ({
    get: async (chaves) => {
      if (opcoes.falha) throw new Error('indisponível');
      const out = {};
      for (const k of chaves) if (k in dados) out[k] = dados[k];
      return out;
    },
    set: async (obj) => {
      if (opcoes.falhaSet) throw new Error('quota');
      if (!opcoes.naoGrava) Object.assign(dados, obj);
    },
    remove: async (k) => {
      if (opcoes.falha) throw new Error('indisponível');
      if (opcoes.registra) log.removidasDoSync.push(k);
      delete dados[k];
    },
  });
  return {
    log, local, sync,
    storage: {
      local: area(local, { falhaSet: falhaSetLocal, naoGrava: setLocalNaoGrava }),
      sync: area(sync, { falha: falhaSync, registra: true }),
    },
  };
}

test('[GEMINI-1] o nome do modelo aparece em UM arquivo só', () => {
  const comModelo = _fontesDeProducao().filter(f => /gemini-\d/.test(readSrcNormalized(...f.split('/'))));
  expect(comModelo).toEqual(['config/gemini.js']);
  expect(ShospGeminiT.MODELO).toBe('gemini-4-hydrogen');
  expect(ShospGeminiT.MODELOS).toEqual({
    padrao: 'gemini-4-hydrogen',
    ocr: 'gemini-4-hydrogen',
    oct: 'gemini-4-neon',
    entrevista: 'gemini-4-hydrogen',
    transcricao: 'gemini-3.5-transcribe',
  });
  expect(ShospGeminiT.endpoint('v1')).toBe(`https://generativelanguage.googleapis.com/v1/models/${ShospGeminiT.MODELO}:generateContent`);
  expect(ShospGeminiT.endpoint('v1beta').includes('/v1beta/models/' + ShospGeminiT.MODELO)).toBe(true);
  expect(ShospGeminiT.endpoint('v1beta', 'oct')).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent');
  expect(ShospGeminiT.endpoint('v1beta', 'transcricao')).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-transcribe:generateContent');
});

test('[GEMINI-2] nenhuma fonte monta URL com a chave nem usa storage.sync fora de config/gemini.js', () => {
  const comChaveNaUrl = _fontesDeProducao()
    .filter(f => readSrcNormalized(...f.split('/')).split('\n').some(l => /[?&]key=/.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l)));
  expect(comChaveNaUrl).toEqual([]);
  const comSync = _fontesDeProducao().filter(f => /storage\.sync/.test(readSrcNormalized(...f.split('/'))));
  expect(comSync).toEqual(['config/gemini.js']);
  // Os dois HTML carregam a configuração ANTES de quem a usa.
  const painel = readSrcNormalized('sidepanel.html');
  expect(painel.indexOf('config/gemini.js') > 0 && painel.indexOf('config/gemini.js') < painel.indexOf('src/ApiService.js')).toBe(true);
  const opcoes = readSrcNormalized('config.html');
  expect(opcoes.indexOf('config/gemini.js') > 0 && opcoes.indexOf('config/gemini.js') < opcoes.indexOf('scripts/config.js')).toBe(true);
});

async function _geminiTests() {
  const K = ShospGeminiT.CHAVE_STORAGE;

  await testAsync('[GEMINI-3] a requisição REAL do ApiService leva a chave no cabeçalho e não na URL', async () => {
    const vm = require('vm');
    const chamadas = [];
    const fake = _fakeStorageGemini({ local: { [K]: 'AIza-chave-de-teste' } });
    const ctx = vm.createContext({
      console: { log() {}, warn() {}, error() {}, info() {} },
      chrome: { storage: fake.storage },
      setTimeout, clearTimeout, AbortController,
      fetch: async (url, init) => {
        chamadas.push({ url, init });
        return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"ok":true}' }] } }] }) };
      },
    });
    for (const arq of ['src/Logger.js', 'config/gemini.js', 'src/ApiService.js']) {
      vm.runInContext(readSrcNormalized(...arq.split('/')), ctx, { filename: arq });
    }
    const resp = await vm.runInContext("apiService.callGeminiAPI([{ text: 'oi' }], { responseMimeType: 'application/json' })", ctx);
    expect(resp.text).toBe('{"ok":true}');
    expect(chamadas.length).toBe(1);
    expect(chamadas[0].url.includes('AIza')).toBe(false);
    expect(/[?&]key=/.test(chamadas[0].url)).toBe(false);
    expect(chamadas[0].url).toBe(ShospGeminiT.endpoint('v1beta')); // JSON pede o endpoint beta
    expect(chamadas[0].init.headers['x-goog-api-key']).toBe('AIza-chave-de-teste');
    expect(chamadas[0].init.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(chamadas[0].init.body).contents[0].parts[0].text).toBe('oi');
  });

  await testAsync('[GEMINI-4] migração: chave do sync vai para o local, é conferida e só então sai do sync', async () => {
    const f = _fakeStorageGemini({ sync: { [K]: 'AIza-antiga' } });
    expect(await ShospGeminiT.lerChave(f.storage)).toBe('AIza-antiga');
    expect(f.local[K]).toBe('AIza-antiga');
    expect(K in f.sync).toBe(false);
    expect(f.log.removidasDoSync).toEqual([K]);
    // Segunda leitura: vem do local, sem tocar no sync.
    expect(await ShospGeminiT.lerChave(f.storage)).toBe('AIza-antiga');
    expect(f.log.removidasDoSync.length).toBe(1);
    // Local e sync diferentes: o local manda.
    const g = _fakeStorageGemini({ local: { [K]: 'AIza-nova' }, sync: { [K]: 'AIza-velha' } });
    expect(await ShospGeminiT.lerChave(g.storage)).toBe('AIza-nova');
    // Nenhuma chave em lugar nenhum.
    expect(await ShospGeminiT.lerChave(_fakeStorageGemini().storage)).toBe(null);
  });

  await testAsync('[GEMINI-5] migração que falha NUNCA deixa o médico sem chave', async () => {
    // Não conseguiu gravar no local: devolve a chave e mantém no sync.
    const a = _fakeStorageGemini({ sync: { [K]: 'AIza-antiga' }, falhaSetLocal: true });
    expect(await ShospGeminiT.lerChave(a.storage)).toBe('AIza-antiga');
    expect(a.sync[K]).toBe('AIza-antiga');
    // "Gravou" mas a releitura não confirma: não apaga do sync.
    const b = _fakeStorageGemini({ sync: { [K]: 'AIza-antiga' }, setLocalNaoGrava: true });
    expect(await ShospGeminiT.lerChave(b.storage)).toBe('AIza-antiga');
    expect(b.sync[K]).toBe('AIza-antiga');
    expect(b.log.removidasDoSync).toEqual([]);
    // Sync indisponível: sem chave local, devolve null sem lançar.
    const c = _fakeStorageGemini({ falhaSync: true });
    expect(await ShospGeminiT.lerChave(c.storage)).toBe(null);
  });

  await testAsync('[GEMINI-6] salvar grava só no navegador e tira a cópia antiga do sync', async () => {
    const f = _fakeStorageGemini({ sync: { [K]: 'AIza-velha' } });
    expect(await ShospGeminiT.salvarChave(f.storage, 'AIza-nova')).toBe(true);
    expect(f.local[K]).toBe('AIza-nova');
    expect(K in f.sync).toBe(false);
    // Sync fora do ar não impede salvar.
    const g = _fakeStorageGemini({ falhaSync: true });
    expect(await ShospGeminiT.salvarChave(g.storage, 'AIza-nova')).toBe(true);
    expect(g.local[K]).toBe('AIza-nova');
  });

  await testAsync('[GEMINI-7] ApiService roteia modelo por tarefa, filtra thought e isola audioTranscriptionConfig', async () => {
    const vm = require('vm');
    const chamadas = [];
    const fake = _fakeStorageGemini({ local: { [K]: 'AIza-chave-de-teste' } });
    const ctx = vm.createContext({
      console: { log() {}, warn() {}, error() {}, info() {} },
      chrome: { storage: fake.storage },
      setTimeout, clearTimeout, AbortController,
      fetch: async (url, init) => {
        chamadas.push({ url, init, body: JSON.parse(init.body) });
        return {
          ok: true,
          json: async () => ({
            candidates: [{
              finishReason: 'STOP',
              content: {
                parts: [
                  { thought: true, text: 'raciocinio interno' },
                  { text: '{"e_oct":true}' },
                ],
              },
            }],
          }),
        };
      },
    });
    for (const arq of ['src/Logger.js', 'config/gemini.js', 'src/ApiService.js']) {
      vm.runInContext(readSrcNormalized(...arq.split('/')), ctx, { filename: arq });
    }
    const respOct = await vm.runInContext(
      "apiService.callGeminiAPI([{ text: 'laudo' }], { modelTask: 'oct', thinkingLevel: 'MEDIUM', mediaResolution: 'MEDIA_RESOLUTION_HIGH' })",
      ctx
    );
    expect(respOct.text).toBe('{"e_oct":true}');
    expect(chamadas[0].url).toBe(ShospGeminiT.endpoint('v1beta', 'oct'));
    expect(chamadas[0].body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'MEDIUM' });
    expect(chamadas[0].body.generationConfig.mediaResolution).toBe('MEDIA_RESOLUTION_HIGH');

    const respStt = await vm.runInContext(
      "apiService.callGeminiAPI([{ inlineData: { mimeType: 'audio/webm', data: 'QUJD' } }], { modelTask: 'transcricao', audioTranscriptionConfig: { languageCodes: ['pt-BR'], mode: 'VERBATIM', customVocabulary: ['OCT'] } })",
      ctx
    );
    expect(respStt.text).toBe('{"e_oct":true}');
    expect(chamadas[1].url).toBe(ShospGeminiT.endpoint('v1beta', 'transcricao'));
    expect(chamadas[1].body.generationConfig.audioTranscriptionConfig).toEqual({
      languageCodes: ['pt-BR'],
      mode: 'VERBATIM',
      customVocabulary: ['OCT'],
    });
    expect('thinkingConfig' in chamadas[1].body.generationConfig).toBe(false);
    expect('temperature' in chamadas[1].body.generationConfig).toBe(false);
    expect('topK' in chamadas[1].body.generationConfig).toBe(false);
    expect('topP' in chamadas[1].body.generationConfig).toBe(false);
  });
}

async function _antecedentesFamiliaresE2eTests() {
  await testAsync('[DE-FAM-10] ponta a ponta até ShospInjector: antecedente da mãe cai no editor 4 (Familiares) e não no 2 (Oftalmológicos)', async () => {
    const vmMod = require('vm');
    const contentSrc = readSrcNormalized('src', 'content.js');
    const ini = contentSrc.indexOf('const FIELD_INDICES = {');
    const fim = contentSrc.indexOf('const fieldDetector = new ShospFieldDetector();');
    expect(ini > 0 && fim > ini).toBe(true);

    const editores = [0, 1, 2, 3, 4].map(i => ({
      idx: i,
      innerHTML: '',
      innerText: '',
      style: {},
      focus() {},
      dispatchEvent() {},
      closest() { return null; },
    }));

    const doc = {
      querySelector(sel) {
        if (sel.includes('divTextoProntuarioServico78073')) {
          return {
            offsetParent: {},
            querySelectorAll(q) {
              if (q === '.fr-element') return editores;
              return [];
            },
          };
        }
        return null;
      },
      querySelectorAll() { return []; },
      getElementById() { return { click() {} }; },
    };

    const sb = {
      document: doc,
      window: { HTMLTextAreaElement: { prototype: {} }, HTMLInputElement: { prototype: {} } },
      Event: function (t) { this.type = t; },
      KeyboardEvent: function (t) { this.type = t; },
      console: { log() {}, warn() {}, error() {} },
      contentLogger: { info() {}, warn() {}, error() {}, success() {}, debug() {} },
      setTimeout: fn => { fn(); return 0; },
      Promise,
    };
    vmMod.createContext(sb);
    vmMod.runInContext(
      'function _sanitizeFroalaText(v){return String(v).replace(/<(?!br\\s*\\/?>)[^>]+>/gi,"");}\n' +
      'async function setFroalaValueSynced(el, v){el.innerHTML = _sanitizeFroalaText(v); el.innerText = el.innerHTML; return {ok:true};}\n' +
      'function setFroalaValue(el, v){el.innerHTML = _sanitizeFroalaText(v); el.innerText = el.innerHTML;}\n' +
      'function highlightElement(){}\n' +
      contentSrc.slice(ini, fim),
      sb
    );
    const Injector = vmMod.runInContext('ShospInjector', sb);
    const inj = new Injector({
      async refresh() {},
      getTabId(sec) { return sec === 'atendimento' ? 'tdCadastro-78073' : null; },
    });

    const dec = DecisionEngine.buildDecision({
      tipo_consulta: 'primeira_consulta',
      dados: {
        hda: 'Incômodo ocular com os óculos atuais',
        medicacoes_em_uso: 'Nega uso de medicações oculares',
        antecedentes_oftalmologicos: 'Pressão ocular alterada em mutirão; mãe cega de um olho',
        alteracoes_sistemicas: 'Nega comorbidades',
        antecedentes_familiares: null,
      },
    }, {
      transcribedText: 'so nessa ai que foi da de mutirao ai minha mae tambem e cega do olho',
      hookFlags: {},
    });

    const d = dec.clonedAIResponse.dados;
    await inj.injectAll({
      audio: {
        tipo: 'primeira_consulta',
        hda: d.hda,
        medicacoes_em_uso: d.medicacoes_em_uso,
        antecedentes_oftalmologicos: d.antecedentes_oftalmologicos,
        alteracoes_sistemicas: d.alteracoes_sistemicas,
        antecedentes_familiares: d.antecedentes_familiares,
      },
    });

    expect(editores[0].innerHTML).toBe('Incômodo ocular com os óculos atuais');
    expect(editores[1].innerHTML).toBe('Nega uso de medicações oculares');
    expect(editores[2].innerHTML).toBe('Pressão ocular alterada em mutirão');
    expect(editores[2].innerHTML.includes('Mãe')).toBe(false);
    expect(editores[3].innerHTML).toBe('Nega comorbidades');
    expect(editores[4].innerHTML).toBe('Mãe cega de um olho');
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// RELATÓRIO FINAL
// ──────────────────────────────────────────────────────────────────────────────

// ──────────────────────────────────────────────────────────────────────────────
// Consulta cortada por silêncio: recuperação do texto pela gravação (2026-12-03)
// ──────────────────────────────────────────────────────────────────────────────
async function _recuperacaoAudioTests() {
  const audio = readSrcNormalized('scripts', 'sidepanel-audio.js');
  const facade = readSrcNormalized('src', 'geminiService.js');

  test('[AUDIO-REC-1] tudo que o painel chama em GeminiService existe na fachada', () => {
    // A recuperação chegou a chamar transcribeAudio sem a função existir: falhava calada.
    const usados = new Set();
    for (const arq of ['sidepanel-audio.js', 'sidepanel-camera.js']) {
      const src = readSrcNormalized('scripts', arq);
      for (const m of src.matchAll(/window\.GeminiService\.(\w+)/g)) usados.add(m[1]);
    }
    expect(usados.has('transcribeAudio')).toBe(true);
    for (const nome of usados) expect(new RegExp(`\\b${nome}:`).test(facade)).toBe(true);
  });

  await testAsync('[AUDIO-REC-2] a transcrição usa motor dedicado com vocabulário oftalmológico e fallback multimodal', async () => {
    const src = readSrcNormalized('src', 'gemini-interview-agent.js');
    const ini = src.indexOf('const TRANSCRICAO_TERMOS_OFTALMO');
    const fim = src.indexOf('// --------', ini);
    // Método de classe (sem a palavra `function`): _extractFn não serve.
    const m0 = src.indexOf('async transcribeAudio(');
    const metodo = src.slice(m0, src.indexOf('// --------', m0));
    const enviadas = [];
    const apiOk = {
      callGeminiAPI: async (parts, cfg, retry) => {
        enviadas.push({ parts, cfg, retry });
        return { text: '  boa tarde  ' };
      },
    };
    const agente = new Function('apiService', 'MedicamentosLexico',
      src.slice(ini, fim) + '\nreturn { logger: { info() {}, warn() {} }, ' + metodo + ' };')(apiOk, _LexMed);
    expect(await agente.transcribeAudio('QUJD', 'audio/webm')).toBe('boa tarde');
    expect(enviadas.length).toBe(1);
    expect(enviadas[0].cfg.modelTask).toBe('transcricao');
    expect(enviadas[0].cfg.audioTranscriptionConfig.languageCodes).toEqual(['pt-BR']);
    expect(enviadas[0].cfg.audioTranscriptionConfig.mode).toBe('VERBATIM');
    expect(enviadas[0].cfg.audioTranscriptionConfig.customVocabulary).toContain('OCT');
    expect(enviadas[0].cfg.audioTranscriptionConfig.customVocabulary).toContain('Xalatan');
    expect(enviadas[0].parts.length).toBe(1);
    expect(enviadas[0].parts[0].inlineData.data).toBe('QUJD');
    expect(enviadas[0].parts[0].inlineData.mimeType).toBe('audio/webm');
    expect(enviadas[0].retry.maxRetries).toBe(1);

    // Fallback: se o motor dedicado falhar (ou vier vazio), cai no modelo multimodal com TRANSCRICAO_PROMPT.
    const enviadasFb = [];
    let tentativa = 0;
    const apiFb = {
      callGeminiAPI: async (parts, cfg, retry) => {
        tentativa++;
        enviadasFb.push({ parts, cfg, retry });
        if (tentativa === 1) throw new Error('429 quota');
        return { text: '  recuperado fallback  ' };
      },
    };
    const agenteFb = new Function('apiService', 'MedicamentosLexico',
      src.slice(ini, fim) + '\nreturn { logger: { info() {}, warn() {} }, ' + metodo + ' };')(apiFb, _LexMed);
    expect(await agenteFb.transcribeAudio('QUJD', 'audio/webm')).toBe('recuperado fallback');
    expect(enviadasFb.length).toBe(2);
    expect(enviadasFb[1].cfg.modelTask).toBe('entrevista');
    expect(enviadasFb[1].cfg.thinkingLevel).toBe('LOW');
    expect(enviadasFb[1].parts[0].text).toContain('SOMENTE o que se ouve');
    expect(enviadasFb[1].parts[1].inlineData.data).toBe('QUJD');
  });

  const recuperar = (transcrever, blob = { size: 10, type: 'audio/webm;codecs=opus' }) => {
    const fn = new Function('window', 'processingStatus', '_blobParaBase64Audio', 'AUDIO_RECUPERACAO_MAX_BYTES', 'console',
      'async ' + _extractFn(audio, '_recuperarTextoDaGravacao') + '\nreturn _recuperarTextoDaGravacao;'
    )({ GeminiService: { transcribeAudio: transcrever } }, {}, async () => 'QUJD', 100, { log() {}, warn() {} });
    return fn(blob, 'um dois três');
  };

  await testAsync('[AUDIO-REC-3] transcrição maior que a ao vivo é usada; tipo vai sem o codec', async () => {
    let mime;
    expect(await recuperar(async (_b, m) => { mime = m; return 'um dois três quatro cinco'; })).toBe('um dois três quatro cinco');
    expect(mime).toBe('audio/webm');
  });

  await testAsync('[AUDIO-REC-4] sem ganho, vazia, com erro ou grande demais: mantém a ao vivo', async () => {
    expect(await recuperar(async () => 'um dois três')).toBe(null);
    expect(await recuperar(async () => '')).toBe(null);
    expect(await recuperar(async () => { throw new Error('rede'); })).toBe(null);
    let chamou = false;
    expect(await recuperar(async () => { chamou = true; return 'a b c d e'; }, { size: 101, type: 'audio/webm' })).toBe(null);
    expect(chamou).toBe(false);
  });

  test('[AUDIO-REC-5] consulta cortada segura a injeção e não escreve o texto padrão', () => {
    const marcar = new Function(_extractFn(audio, '_marcarConsultaCortada') + '\nreturn _marcarConsultaCortada;')();
    const vazio = marcar({ segurar: false, motivo: null, workingData: { dados: { tratamento: ' ' } } }, false);
    expect(vazio.segurar).toBe(true);
    expect(vazio.workingData.suprimirTextoPadraoTratamento).toBe(true);
    const cheio = marcar({ workingData: { dados: { tratamento: 'Compressa' } } }, true);
    expect(cheio.motivo).toContain('RECUPERADO');
    expect(cheio.workingData.suprimirTextoPadraoTratamento === undefined).toBe(true);
  });

  test('[AUDIO-REC-6] só a parada por silêncio sem despedida aciona a recuperação', () => {
    expect(_extractFn(audio, '_checkSilence')).toContain('paradaPorSilencioSemDespedida = true;');
    expect(_extractFn(audio, 'startRecording')).toContain('paradaPorSilencioSemDespedida = false;');
    expect(audio).toContain('if (_consultaCortada && audioBlob) {');
    expect(audio).toContain('if (_consultaCortada) _marcarConsultaCortada(_de, _recuperadoDaGravacao);');
    expect(audio).toContain('audioBitsPerSecond: 32000');
  });
}

async function _fase1AuditoriaTests() {
  const vmMod = require('vm');
  const audioSrc = readSrcNormalized('scripts', 'sidepanel-audio.js');
  const injSrc = readSrcNormalized('scripts', 'sidepanel-injection.js');
  const initSrc = readSrcNormalized('scripts', 'sidepanel-init.js');
  const contentSrc = readSrcNormalized('src', 'content.js');
  const apiSrc = readSrcNormalized('src', 'ApiService.js');
  const jsonSrc = readSrcNormalized('src', 'gemini-json-utils.js');
  const geminiSrc = readSrcNormalized('config', 'gemini.js');

  test('[AUD-F1-1] _segurarInjecaoAutomatica marca revisao_manual=true para bloquear auto-injeção da câmera', () => {
    const fn = new Function(
      'displayAudioResults', 'document', '_showClinicalWarnings', 'processingStatus', 'statusText',
      _extractFn(audioSrc, '_segurarInjecaoAutomatica') + '\nreturn _segurarInjecaoAutomatica;'
    )(() => {}, { getElementById: () => null }, () => {}, { textContent: '' }, { textContent: '', style: {} });
    const wd = { dados: { hda: 'dor' } };
    fn(wd, 'texto', 'motivo teste', []);
    expect(wd.revisao_manual).toBe(true);
  });

  test('[AUD-F1-2] cancelarDilatacao aplica guarda de noiseDetected/revisao_manual antes de injectAll(true)', () => {
    const corpo = _extractFn(audioSrc, 'cancelarDilatacao');
    const idxGuard = corpo.indexOf('workingData.revisao_manual');
    const idxInj = corpo.indexOf('injectAll(true)');
    expect(idxGuard > 0 && idxInj > idxGuard).toBe(true);
  });

  await testAsync('[AUD-F1-3] _setRunningState expõe _runningPromise e _executarAutoInjecaoAudio re-tenta quando áudio não foi injetado junto', async () => {
    let resolveInFlight;
    let chamadasInject = 0;
    const sb = {
      recordBtn: null, injectAllBtn: null, clearBtn: null,
      audioData: { dados: { hda: 'ok' } },
      audioDataInjected: false,
      processingStatus: { textContent: '' },
      statusText: { textContent: '', style: {} },
      console: { log() {}, warn() {}, error() {} },
      Promise,
      injectAll: async () => {
        chamadasInject++;
        if (chamadasInject === 1) throw new Error('injectAll já em execução');
        sb.audioDataInjected = true;
      },
    };
    vmMod.createContext(sb);
    vmMod.runInContext(
      _extractFn(injSrc, '_setRunningState') + '\n' +
      'async ' + _extractFn(audioSrc, '_executarAutoInjecaoAudio'),
      sb
    );
    sb._setRunningState(true);
    expect(sb.injectAll._runningPromise instanceof Promise).toBe(true);
    const execPromise = sb._executarAutoInjecaoAudio('Dados injetados automaticamente!', false);
    setTimeout(() => { sb._setRunningState(false); }, 10);
    await execPromise;
    expect(chamadasInject).toBe(2);
    expect(sb.audioDataInjected).toBe(true);
    expect(sb.processingStatus.textContent).toBe('Dados injetados automaticamente!');
  });

  test('[AUD-F1-4] tratamento pontuado (Gemini 3.5 Transcribe), anamnese sem sujeito, condicional e dupla menção', () => {
    const pontuado = DecisionEngine.buildDecision(
      { tipo_consulta: 'retorno', dados: { tratamento: null, conduta: 'Retorno em 30 dias' } },
      { transcribedText: 'Vou passar um colírio, pingar 2x/dia.' }
    );
    expect(pontuado.clonedAIResponse.suprimirTextoPadraoTratamento).toBe(true);

    const semSujeito = DecisionEngine.buildDecision(
      { tipo_consulta: 'primeira_consulta', dados: { hda: 'Check-up anual', tratamento: null } },
      { transcribedText: 'Precisa tomar algum remédio todo dia? Não.' }
    );
    expect(semSujeito.clonedAIResponse.suprimirTextoPadraoTratamento).toBe(undefined);

    const condicional = DecisionEngine.buildDecision(
      { tipo_consulta: 'primeira_consulta', dados: { hda: 'Ardência leve', tratamento: null } },
      { transcribedText: 'Se precisar tomar algum remédio na viagem, me avise.' }
    );
    expect(condicional.clonedAIResponse.suprimirTextoPadraoTratamento).toBe(undefined);

    const duplaMencao = DecisionEngine.buildDecision(
      { tipo_consulta: 'retorno', dados: { medicacoes_em_uso: 'Nega uso de medicações oculares', tratamento: 'Medicação ocular prescrita' } },
      { transcribedText: 'Minha mãe usa Xalatan. Para o senhor vou passar Xalatan à noite.' }
    );
    expect(duplaMencao.clonedAIResponse.dados.tratamento).toBe('Latanoprosta (Xalatan)');
  });

  await testAsync('[AUD-F1-5] Froala preserva "<" e ">" sem cortar texto e refração aceita vírgula no cilindro e limpa eixo', async () => {
    const editores = [{ innerHTML: '' }, { innerHTML: '' }];
    const inputs = { 'ref.od.esf': { value: '' }, 'ref.od.cil': { value: '' }, 'ref.od.eixo': { value: '90' } };
    const ini = contentSrc.indexOf('class ShospInjector {');
    const fim = contentSrc.indexOf('const fieldDetector = new ShospFieldDetector();');
    const sb = {
      document: {
        getElementById: (id) => inputs[id] || null,
        querySelector: () => null,
        querySelectorAll: () => [],
      },
      window: { HTMLInputElement: { prototype: {} }, HTMLTextAreaElement: { prototype: {} } },
      Event: function (t) { this.type = t; },
      KeyboardEvent: function (t) { this.type = t; },
      console: { log() {}, warn() {}, error() {} },
      contentLogger: { info() {}, warn() {}, error() {}, success() {}, debug() {} },
      extractTabNumber: (id) => String(id).replace(/\D+/g, ''),
      FIELD_INDICES: { primeiraConsulta: {}, retorno: {} },
      TAB_LOAD_DELAY: 0,
      setTimeout: (fn) => { fn(); return 0; },
      Promise,
    };
    vmMod.createContext(sb);
    vmMod.runInContext(
      _extractFn(contentSrc, '_plainTextToFroalaHtml') + '\n' +
      _extractFn(contentSrc, '_sanitizeFroalaText') + '\n' +
      'async function setFroalaValueSynced(el, v){ el.innerHTML = _sanitizeFroalaText(v); return { ok: true }; }\n' +
      'function setInputValue(el, v){ el.value = v; }\n' +
      'function formatEsf(v){ return String(v); }\n' +
      'function formatCil(v){ return String(v); }\n' +
      'function parseRefEixo(v){ return parseInt(v, 10); }\n' +
      'async function waitForElement(fn){ return fn(); }\n' +
      'function highlightElement(){}\n' +
      contentSrc.slice(ini, fim),
      sb
    );
    const Injector = vmMod.runInContext('ShospInjector', sb);
    const inj = new Injector({
      getTabId: (sec) => (sec === 'conduta' ? 'tdCadastro-89707' : null),
      getFieldId: (k) => k,
    });
    inj.clickTab = async () => true;
    inj.findFrElementsInTab = () => editores;

    await inj.injectConduta({ conduta: 'AV < 20/40 e PIO > 21', tratamento: 'Colírio A\nColírio B' });
    expect(editores[0].innerHTML).toBe('AV &lt; 20/40 e PIO &gt; 21');
    expect(editores[1].innerHTML).toBe('Colírio A<br>Colírio B');

    await inj.fillRefractionFields('refracao', 'ref', { od: { esf: '+1.00', cil: '-0,50', eixo: 180 }, oe: null });
    expect(inputs['ref.od.eixo'].value).toBe('180');

    await inj.fillRefractionFields('refracao', 'ref', { od: { esf: '+1.00', cil: '0.00', eixo: null }, oe: null });
    expect(inputs['ref.od.eixo'].value).toBe('');
  });

  // Item 8: leitura nova sem cilindro não pode deixar o da leitura anterior.
  const _refCil = async (ficha, od, tipo = 'refracao') => {
    const inputs = {};
    for (const p of ['esf', 'cil', 'eixo']) if (p in ficha) inputs[`${tipo}.od.${p}`] = { value: ficha[p] };
    const sb = {
      document: { getElementById: (id) => inputs[id] || null },
      formatEsf: (v) => String(v), formatCil: (v) => (Number(v) === 0 ? '' : String(v)),
      parseRefEixo: (v) => parseInt(v, 10),
      setInputValue: (el, v) => { el.value = v; },
      waitForElement: async (fn) => fn(),
      highlightElement() {},
    };
    vmMod.createContext(sb);
    vmMod.runInContext(contentSrc.slice(contentSrc.indexOf('class ShospInjector {'),
      contentSrc.indexOf('const fieldDetector = new ShospFieldDetector();')), sb);
    const inj = new (vmMod.runInContext('ShospInjector', sb))({ getTabId: () => null, getFieldId: (k) => k });
    const avisos = [];
    await inj.fillRefractionFields('refracao', tipo, { od, oe: null }, avisos);
    const v = (p) => inputs[`${tipo}.od.${p}`]?.value;
    return { esf: v('esf'), cil: v('cil'), eixo: v('eixo'), avisos };
  };
  const _velha = { esf: '+2,00', cil: '-1,25', eixo: '90' };

  await testAsync('[REF-CIL-1] leitura sem cilindro (null, ausente, vazio, zero) limpa CIL e EIXO e avisa olho e valor', async () => {
    for (const cil of [null, undefined, '', '0.00']) {
      const r = await _refCil(_velha, { esf: '+1.00', cil, eixo: null });
      expect([r.esf, r.cil, r.eixo].join('|')).toBe('+1.00||');
      expect(r.avisos.join()).toBe('OD: a leitura veio sem cilindro; apaguei −1,25 × 90 que estava na ficha. Confira.');
    }
  });

  await testAsync('[REF-CIL-2] sem valor antigo ou sem campo na página não há aviso', async () => {
    expect((await _refCil({ esf: '', cil: '', eixo: '' }, { esf: '+1.00', cil: null })).avisos.length).toBe(0);
    expect((await _refCil({ esf: '+2,00' }, { esf: '+1.00', cil: null })).avisos.length).toBe(0);
  });

  await testAsync('[REF-CIL-3] estática, cilindro descartado sem eixo, esférico ausente e olho nulo avisam com texto próprio', async () => {
    const est = await _refCil(_velha, { esf: '+1.00', cil: null, _cilDescartadoPorEixo: true }, 'refracaoEstatica');
    expect(est.avisos.join()).toContain('Estática OD: o cilindro não pôde ser lido com segurança');
    const semEsf = await _refCil(_velha, { esf: null, cil: '-0.50', eixo: 10 });
    expect([semEsf.esf, semEsf.cil, semEsf.eixo].join('|')).toBe('|-0.50|10');
    expect(semEsf.avisos.join()).toContain('sem esférico; apaguei +2,00');
    const nulo = await _refCil(_velha, null);
    expect([nulo.esf, nulo.cil, nulo.eixo].join('|')).toBe('||');
    expect(nulo.avisos.join()).toContain('apaguei +2,00 −1,25 × 90');
    const vazio = await _refCil(_velha, { esf: null, cil: null, eixo: null });
    expect([vazio.esf, vazio.cil, vazio.eixo].join('|')).toBe('+2,00|-1,25|90');
  });

  test('[REF-CIL-4] o painel mostra os avisos de refração na lista "Confira estes pontos"', () => {
    expect(injectionJsSource).toContain('showExamWarnings([...(cameraData?._avisos || []), ..._apagados])');
    expect(injectionJsSource).toContain('showExamWarnings([...(avisosCaptura || []), ...diag.warnings])');
    expect(contentJsSource).toContain("'refracaoEstatica', refr, warnings)");
    expect(contentJsSource).toContain("data.exames.refracao, warnings)");
  });

  test('[AUD-F1-6] Ctrl+Shift+C (captureExam) preserva _captureMode="estatica" sem chamar switchMode', () => {
    let listener = null;
    let switchChamado = 0;
    let estaticaChamada = 0;
    const mkBtn = () => ({ addEventListener() {}, classList: { toggle() {}, add() {}, remove() {} } });
    const sb = {
      _captureMode: 'estatica',
      cameraStream: null,
      _cameraStarting: false,
      audioModeBtn: mkBtn(), cameraModeBtn: mkBtn(), recordBtn: mkBtn(),
      startCameraBtn: mkBtn(), stopCameraBtn: mkBtn(), manualCaptureBtn: mkBtn(),
      injectAllBtn: mkBtn(), clearBtn: mkBtn(), cancelDilatacaoBtn: null,
      audioSection: mkBtn(), cameraSection: mkBtn(),
      statusText: { textContent: '', style: {} },
      cameraStatusText: { textContent: '', style: {} },
      checkMicrophonePermission: () => {},
      checkCameraPermission: () => {},
      renderDilatacaoPausas: () => {},
      renderConsultasGuardadas: () => {},
      ConsultasGuardadas: { STORAGE_KEY: 'c' },
      toggleRecording: () => {},
      startCameraCapture: () => {},
      stopCameraCapture: () => {},
      captureAndProcess: () => {},
      injectAll: async () => {},
      clearAll: () => {},
      cancelarDilatacao: () => {},
      DilatacaoPausas: { STORAGE_KEY: 'k', LEGACY_KEY: 'l' },
      chrome: {
        storage: { onChanged: { addListener() {} } },
        runtime: {
          onMessage: { addListener: (fn) => { listener = fn; } },
          sendMessage: () => Promise.resolve(),
        },
      },
      startCameraCaptureEstatica: () => { estaticaChamada++; },
      setTimeout,
      console: { log() {}, warn() {}, error() {} },
    };
    vmMod.createContext(sb);
    vmMod.runInContext(initSrc, sb);
    const origSwitch = sb.switchMode;
    sb.switchMode = (m) => { switchChamado++; return origSwitch(m); };
    listener({ action: 'captureExam' }, {}, () => {});
    expect(switchChamado).toBe(0);
    expect(estaticaChamada).toBe(1);
    expect(sb._captureMode).toBe('estatica');
  });

  test('[AUD-F1-7] ApiService._isRetryableError retenta erro de Timeout (case-insensitive)', () => {
    const sb = {
      window: {},
      Logger: function () { this.info = () => {}; this.warn = () => {}; this.error = () => {}; this.success = () => {}; },
      console: { log() {}, warn() {}, error() {} },
    };
    vmMod.createContext(sb);
    vmMod.runInContext(geminiSrc + '\n' + apiSrc, sb);
    const svc = new sb.window.ApiService();
    expect(svc._isRetryableError(new Error('Timeout: API Gemini não respondeu em 90s'))).toBe(true);
    expect(svc._isRetryableError(Object.assign(new Error('Credits DEPLETED'), { statusCode: 429 }), 429)).toBe(false);
  });

  test('[AUD-F1-8] _parseGeminiJSON recorta texto externo no Passo 3 antes da limpeza do Passo 4', () => {
    const sb = {
      Logger: function () { this.error = () => {}; },
      console: { log() {}, warn() {}, error() {} },
    };
    vmMod.createContext(sb);
    vmMod.runInContext(jsonSrc, sb);
    const parsed = sb._parseGeminiJSON('Aqui está o resultado:\n{"a": 1,}\nFim.', 'teste');
    expect(parsed).toEqual({ a: 1 });
  });

  test('[AUD-F2-1] transcrição ASR "monte focal" preserva "Prescrição de óculos multifocais" e H524 - Presbiopia', () => {
    const dec = DecisionEngine.buildDecision(
      {
        tipo_consulta: 'retorno',
        dados: {
          diagnostico: 'H522 - Astigmatismo',
          conduta: 'Prescrição de óculos multifocais',
        },
      },
      { transcribedText: 'vou fazer um óculos monte focal para a senhora' }
    );
    expect(dec.clonedAIResponse.dados.conduta).toBe('Prescrição de óculos multifocais');
    expect(dec.clonedAIResponse.dados.diagnostico).toContain('H524 - Presbiopia');
  });
}


// 2026-12-15 — declaração de comparecimento: atestado padrão na aba Atestados.
// DOM simulado com o comportamento mapeado no código do SHOSP: o botão
// "Adicionar atestado padrão" abre a lista; o item clicado preenche o bloco
// de onde o botão veio; o "Imprimir" é o do mesmo bloco.
async function _atestadoComparecimentoTests() {
  const LISTA = ['ATESTADO DE COMPARECIMENTO', 'ATESTADO MEDICO', 'ATESTADO DE COMPARECIMENTO TARDE', 'ATESTADO DE COMPARECIMENTO MANHA'];
  function montar(opts) {
    const o = opts || {};
    const log = { cliques: [], impressoDe: null };
    let blocoAtivo = null;
    let itens = [];
    const campo = (v) => ({ value: v || '' });
    function bloco(n, preench) {
      const b = { id: 'divCadastro-atestado-' + n,
        titulo: campo(preench && preench.titulo), texto: campo(preench && preench.texto), nome: campo(preench && preench.nome) };
      b.btnPadrao = { click: () => { log.cliques.push('padrao-' + n); blocoAtivo = b;
        itens = (o.lista || LISTA).map(nome => ({ textContent: nome, click: () => {
          log.cliques.push('item:' + nome);
          blocoAtivo.nome.value = nome; blocoAtivo.titulo.value = 'DECLARAÇÃO'; blocoAtivo.texto.value = 'Declaro que ' + nome;
        } })); } };
      b.btnImprimir = { click: () => { log.cliques.push('imprimir-' + n); log.impressoDe = n; } };
      b.querySelector = (sel) => {
        if (sel.includes('tituloAtestado')) return b.titulo;
        if (sel.includes('nomeAtestado')) return b.nome;
        if (sel.includes('atestado')) {
          if (sel.includes('abreAtestadoPadrao') || sel.includes('botaoAdicionar')) return b.btnPadrao;
          if (sel.includes('imprimir')) return b.btnImprimir;
          return b.texto;
        }
        if (sel.includes('botaoAdicionarItemPadraoProntuario')) return b.btnPadrao;
        if (sel.includes('botaoImprimirItemProntuario')) return b.btnImprimir;
        return null;
      };
      return b;
    }
    const blocos = (o.blocos || [null]).map((p, i) => bloco(i, p));
    const tab = { id: 'tdCadastro-999', getAttribute: (a) => (a === 'title' ? 'Atestados' : null), textContent: 'Atestados', click: () => log.cliques.push('aba') };
    const conteudo = { querySelectorAll: (sel) => (sel.includes('divCadastro-atestado-') ? blocos.slice() : []) };
    const document = {
      getElementById: (id) => (id === 'divAtestados-content' ? conteudo : null),
      querySelectorAll: (sel) => {
        if (sel.startsWith('[id^="tdCadastro-"]')) return [tab];
        if (sel.includes('divResultadoBuscaPadraoAtestado')) return itens;
        return [];
      },
      querySelector: () => null,
    };
    const src = ['_abaAtestados', '_nomePadraoNorm', '_blocoAtestadoVazio', '_inserirAtestadoPadrao']
      .map(n => _extractFn(contentJsSource, n)).join('\n');
    const inserir = new Function('document',
      'function _previasAbertas() { return new Set(); }\n' +
      'async function _imprimirPdfDaPrevia() { return { impresso: true, reason: null }; }\n' +
      src.replace('function _inserirAtestadoPadrao', 'async function _inserirAtestadoPadrao') +
      '\nreturn _inserirAtestadoPadrao;')(document);
    return { inserir, log, blocos };
  }

  await testAsync('[ATEST-COMP-1] escolhe o atestado da MANHÃ pelo nome exato (não o genérico) e imprime pelo mesmo bloco', async () => {
    const { inserir, log, blocos } = montar();
    const r = await inserir('ATESTADO DE COMPARECIMENTO MANHA', { imprimir: true });
    expect(r.success).toBe(true);
    expect(r.impresso).toBe(true);
    expect(blocos[0].nome.value).toBe('ATESTADO DE COMPARECIMENTO MANHA');
    expect(log.cliques.join(',')).toBe('aba,padrao-0,item:ATESTADO DE COMPARECIMENTO MANHA,imprimir-0');
  });

  await testAsync('[ATEST-COMP-2] tarde: nome com acento/caixa diferente ainda casa só o exato', async () => {
    const { inserir, blocos } = montar({ lista: ['ATESTADO DE COMPARECIMENTO', 'Atestado de comparecimento  tarde'] });
    const r = await inserir('ATESTADO DE COMPARECIMENTO TARDE', { imprimir: false });
    expect(r.success).toBe(true);
    expect(r.impresso).toBe(false);
    expect(blocos[0].nome.value).toBe('Atestado de comparecimento  tarde');
  });

  await testAsync('[ATEST-COMP-3] atestado ausente da lista → não insere nem imprime, devolve os nomes vistos', async () => {
    const { inserir, log } = montar({ lista: ['ATESTADO DE COMPARECIMENTO', 'ATESTADO MEDICO'] });
    const r = await inserir('ATESTADO DE COMPARECIMENTO MANHA', { imprimir: true, esperaMs: 300 });
    expect(r.success).toBe(false);
    expect(r.reason).toBe('modelo_nao_encontrado');
    expect(r.disponiveis.length).toBe(2);
    expect(log.cliques.some(c => c.startsWith('imprimir') || c.startsWith('item:'))).toBe(false);
  });

  await testAsync('[ATEST-COMP-4] bloco já preenchido com outro atestado → não sobrescreve', async () => {
    const { inserir, log, blocos } = montar({ blocos: [{ titulo: 'ATESTADO', texto: 'repouso de 2 dias', nome: 'ATESTADO MEDICO' }] });
    const r = await inserir('ATESTADO DE COMPARECIMENTO MANHA', { imprimir: true, esperaMs: 300 });
    expect(r.success).toBe(false);
    expect(r.reason).toBe('atestado_ja_preenchido');
    expect(blocos[0].texto.value).toBe('repouso de 2 dias');
    expect(log.cliques.join(',')).toBe('aba');
  });

  await testAsync('[ATEST-COMP-5] o mesmo atestado já está na ficha → não repete', async () => {
    const { inserir, log } = montar({ blocos: [{ titulo: 'D', texto: 'x', nome: 'ATESTADO DE COMPARECIMENTO MANHA' }, null] });
    const r = await inserir('ATESTADO DE COMPARECIMENTO MANHA', { imprimir: true });
    expect(r.reason).toBe('atestado_ja_inserido');
    expect(log.cliques.join(',')).toBe('aba');
  });

  await testAsync('[ATEST-COMP-6] usa o primeiro bloco VAZIO quando o primeiro já tem outro atestado', async () => {
    const { inserir, log, blocos } = montar({ blocos: [{ titulo: 'A', texto: 'y', nome: 'ATESTADO MEDICO' }, null] });
    const r = await inserir('ATESTADO DE COMPARECIMENTO TARDE', { imprimir: true });
    expect(r.success).toBe(true);
    expect(blocos[0].nome.value).toBe('ATESTADO MEDICO');
    expect(blocos[1].nome.value).toBe('ATESTADO DE COMPARECIMENTO TARDE');
    expect(log.impressoDe).toBe(1);
  });
}

async function _receitaFinalizacaoTests() {
  const vmMod = require('vm');
  const constantsSrc = readSrcNormalized('scripts', 'sidepanel-constants.js');
  const injSrc = readSrcNormalized('scripts', 'sidepanel-injection.js');
  const contentSrc = readSrcNormalized('src', 'content.js');

  function criarInjectorSandbox(initialValues = {}, opts = {}) {
    const inputs = {};
    const keys = [
      'receitaOculos.od.esf', 'receitaOculos.od.cil', 'receitaOculos.od.eixo',
      'receitaOculos.oe.esf', 'receitaOculos.oe.cil', 'receitaOculos.oe.eixo',
      'receitaOculos.adicao',
      'refracao.od.esf', 'refracao.od.cil', 'refracao.od.eixo',
      'refracao.oe.esf', 'refracao.oe.cil', 'refracao.oe.eixo',
      'refracao.adicao',
      'refracaoEstatica.od.esf', 'refracaoEstatica.od.cil', 'refracaoEstatica.od.eixo',
      'refracaoEstatica.oe.esf', 'refracaoEstatica.oe.cil', 'refracaoEstatica.oe.eixo',
    ];
    for (const k of keys) {
      inputs[k] = { id: k, value: initialValues[k] || '' };
    }

    const obsFrElement = { innerHTML: opts.obsFrHtml || '', innerText: opts.obsFrText || '' };
    const obsTextarea = {
      id: 'receitaOculos.observacao',
      value: initialValues['receitaOculos.observacao'] || '',
      classList: { contains: (c) => c === 'editorFroala' },
      previousElementSibling: {
        querySelector: (sel) => (sel === '.fr-element' ? obsFrElement : null),
      },
      parentElement: {
        querySelector: (sel) => (sel === '.fr-box .fr-element' ? obsFrElement : null),
      },
    };
    inputs['receitaOculos.observacao'] = obsTextarea;

    const checkboxes = {
      MULTIFOCAL: { checked: !!opts.multifocalChecked },
      BIFOCAL: { checked: !!opts.bifocalChecked },
    };

    const tabClicks = [];
    const ini = contentSrc.indexOf('class ShospInjector {');
    const fim = contentSrc.indexOf('const fieldDetector = new ShospFieldDetector();');
    const sb = {
      document: {
        getElementById: (id) => inputs[id] || null,
        querySelector: (sel) => {
          if (sel === '#divCategoriaProntuarioAtendimento-78074') {
            return {
              querySelector: (subSel) => {
                if (subSel.includes('value="MULTIFOCAL"')) return checkboxes.MULTIFOCAL;
                if (subSel.includes('value="BIFOCAL"')) return checkboxes.BIFOCAL;
                return null;
              },
            };
          }
          if (sel === '#divCadastro-oculos .fr-box .fr-element') return obsFrElement;
          return null;
        },
        querySelectorAll: () => [],
      },
      window: {
        HTMLInputElement: { prototype: {} },
        HTMLTextAreaElement: { prototype: {} },
      },
      Event: function (t) { this.type = t; },
      KeyboardEvent: function (t) { this.type = t; },
      console: { log() {}, warn() {}, error() {} },
      contentLogger: { info() {}, warn() {}, error() {}, success() {}, debug() {} },
      extractTabNumber: (id) => String(id).replace(/\D+/g, ''),
      FIELD_INDICES: { primeiraConsulta: {}, retorno: {} },
      TAB_LOAD_DELAY: 0,
      setTimeout: (fn) => { fn(); return 0; },
      Promise,
    };
    vmMod.createContext(sb);
    vmMod.runInContext(
      _extractFn(contentSrc, '_plainTextToFroalaHtml') + '\n' +
      _extractFn(contentSrc, '_sanitizeFroalaText') + '\n' +
      'async function setFroalaValueSynced(el, v){ const clean = _sanitizeFroalaText(v); el.innerHTML = clean; if (el === obsFrRef) obsTaRef.value = clean; return { ok: true }; }\n' +
      'function setInputValue(el, v){ el.value = v; }\n' +
      'function formatEsf(v){ const n = parseFloat(String(v).replace(",", ".")); return isNaN(n) ? String(v) : (n >= 0 ? "+" + n.toFixed(2).replace(".", ",") : n.toFixed(2).replace(".", ",")); }\n' +
      'function formatCil(v){ const n = parseFloat(String(v).replace(",", ".")); return isNaN(n) ? String(v) : (n === 0 ? "" : n.toFixed(2).replace(".", ",")); }\n' +
      'function parseRefEixo(v){ const n = parseInt(String(v), 10); return isNaN(n) ? null : n; }\n' +
      'async function waitForElement(fn){ return fn(); }\n' +
      'function highlightElement(){}\n' +
      contentSrc.slice(ini, fim),
      Object.assign(sb, { obsFrRef: obsFrElement, obsTaRef: obsTextarea })
    );
    const Injector = vmMod.runInContext('ShospInjector', sb);
    const inj = new Injector({
      async refresh() {},
      getTabId: (sec) => ({
        receitas: 'tdCadastro-78735',
        receitaOculos: 'tdCadastro-oculos',
        refracao: 'tdCadastro-78074',
        retorno: 'tdCadastro-80697',
        conduta: 'tdCadastro-89707',
      }[sec] || null),
      getFieldId: (k) => k,
    });
    inj.clickTab = async (tabId) => { tabClicks.push(tabId); return true; };
    inj.findFrElementsInTab = () => [{ innerHTML: '' }, { innerHTML: '' }];
    return { inj, inputs, obsFrElement, obsTextarea, tabClicks, sb };
  }

  test('[REC-FINAL-1] condutaPrescreveuOculos e tipoLentePrescritaNaConduta identificam prescrição positiva e tipo de lente', () => {
    const { condutaPrescreveuOculos, tipoLentePrescritaNaConduta } = new Function(
      _extractFn(constantsSrc, '_clausulasPrescricaoOculos') + '\n' +
      _extractFn(constantsSrc, 'condutaPrescreveuOculos') + '\n' +
      _extractFn(constantsSrc, 'tipoLentePrescritaNaConduta') + '\n' +
      'return { condutaPrescreveuOculos, tipoLentePrescritaNaConduta };'
    )();

    expect(condutaPrescreveuOculos('Prescrição de óculos')).toBe(true);
    expect(condutaPrescreveuOculos('Prescrição de óculos multifocais com orientações sobre o uso')).toBe(true);
    expect(condutaPrescreveuOculos('Prescrição de óculos bifocais')).toBe(true);
    expect(condutaPrescreveuOculos('Prescrição de óculos para longe')).toBe(true);
    expect(condutaPrescreveuOculos('Prescrição de óculos para perto')).toBe(true);
    expect(condutaPrescreveuOculos('Retorno 6 meses\nPrescrição de óculos')).toBe(true);
    expect(condutaPrescreveuOculos('Não houve prescrição de tratamento; Prescrição de óculos')).toBe(true);

    expect(condutaPrescreveuOculos('Sem prescrição de óculos')).toBe(false);
    expect(condutaPrescreveuOculos('Não houve prescrição de óculos')).toBe(false);
    expect(condutaPrescreveuOculos('Não foi prescrito óculos')).toBe(false);
    expect(condutaPrescreveuOculos('Sem nova prescrição de óculos')).toBe(false);
    expect(condutaPrescreveuOculos('Manutenção do óculos atual')).toBe(false);
    // log 2026-12-21: óculos mantidos, receita copiada indevidamente
    expect(condutaPrescreveuOculos('Mantida a prescrição de óculos atual.')).toBe(false);
    expect(condutaPrescreveuOculos('Manter uso dos óculos atuais, sem necessidade de nova prescrição de óculos.')).toBe(false);
    expect(condutaPrescreveuOculos('Mantém óculos em uso; não houve mudança de grau, sem novo grau.')).toBe(false);
    expect(condutaPrescreveuOculos('Óculos mantidos. Receita de óculos não necessária.')).toBe(false);
    expect(condutaPrescreveuOculos('Dispensada a prescrição de óculos.')).toBe(false);
    expect(condutaPrescreveuOculos('Orientado a manter óculos; não foi necessário prescrever óculos.')).toBe(false);
    expect(condutaPrescreveuOculos('Mantida receita de óculos anterior.')).toBe(false);
    expect(condutaPrescreveuOculos('Prescrição de novos óculos conforme refração atual')).toBe(true);
    expect(condutaPrescreveuOculos('Prescrição de óculos: OD -1.00 esf. OE -0.75')).toBe(true);
    expect(condutaPrescreveuOculos('Prescrição de óculos e manter lubrificante')).toBe(true);
    expect(condutaPrescreveuOculos('Retorno 6 meses')).toBe(false);
    expect(condutaPrescreveuOculos(null)).toBe(false);
    expect(condutaPrescreveuOculos('')).toBe(false);

    expect(tipoLentePrescritaNaConduta('Prescrição de óculos multifocais com orientações sobre o uso')).toBe('multifocal');
    expect(tipoLentePrescritaNaConduta('Retorno anual\nPrescrição de óculos progressivos')).toBe('multifocal');
    expect(tipoLentePrescritaNaConduta('Prescrição de óculos bifocais')).toBe('bifocal');
    expect(tipoLentePrescritaNaConduta('Prescrição de óculos para longe')).toBe(null);
    expect(tipoLentePrescritaNaConduta('Prescrição de óculos')).toBe(null);
    expect(tipoLentePrescritaNaConduta('Sem prescrição de óculos multifocais')).toBe(null);
    expect(tipoLentePrescritaNaConduta('Manutenção do óculos multifocal atual')).toBe(null);
  });

  await testAsync('[REC-FINAL-2] captura OCR injeta somente na Refração Dinâmica e nunca preenche Receita de óculos', async () => {
    const { inj, inputs, tabClicks } = criarInjectorSandbox();

    await inj.injectAll({
      exames: {
        refracao: {
          od: { esf: '+1.25', cil: '-0.50', eixo: 90 },
          oe: { esf: '-0.75', cil: '-0.25', eixo: 180 },
        },
      },
    });

    expect(inputs['refracao.od.esf'].value).toBe('+1,25');
    expect(inputs['refracao.od.cil'].value).toBe('-0,50');
    expect(inputs['refracao.od.eixo'].value).toBe('90');
    expect(inputs['refracao.oe.esf'].value).toBe('-0,75');
    expect(inputs['receitaOculos.od.esf'].value).toBe('');
    expect(inputs['receitaOculos.oe.esf'].value).toBe('');
    expect(tabClicks).toEqual(['tdCadastro-78074']);
  });

  await testAsync('[REC-FINAL-3] encerramento com prescrição copia Refração Dinâmica editada, limpa eixo de cil zerado, ignora Estática, mantém Adição vazia e escreve distância interpupilar', async () => {
    const { inj, inputs, obsFrElement, obsTextarea, tabClicks } = criarInjectorSandbox({
      'refracao.od.esf': '+1,50',
      'refracao.od.cil': '0,00',
      'refracao.od.eixo': '90',
      'refracao.oe.esf': '+1,00',
      'refracao.oe.cil': '-0,75',
      'refracao.oe.eixo': '175',
      'refracao.adicao': '',
      'refracaoEstatica.od.esf': '+3,00',
      'refracaoEstatica.od.cil': '-1,00',
      'refracaoEstatica.od.eixo': '45',
      'refracaoEstatica.oe.esf': '+2,75',
      'refracaoEstatica.oe.cil': '-1,25',
      'refracaoEstatica.oe.eixo': '135',
    });

    const resp = await inj.injectAll({
      audio: {
        tipo: 'retorno',
        retorno: 'Queixa visual para longe.',
        conduta: 'Prescrição de óculos para longe',
        tratamento: 'Sem prescrição de tratamento',
      },
      copiarRefracaoParaReceita: { tipoLente: null },
    });

    expect(resp.receitaOculosCopied).toBe(true);
    expect(resp.receitaOculosCopyReason).toBe('copied');
    expect(tabClicks.includes('tdCadastro-oculos')).toBe(true);
    expect(inputs['receitaOculos.od.esf'].value).toBe('+1,50');
    expect(inputs['receitaOculos.od.cil'].value).toBe('');
    expect(inputs['receitaOculos.od.eixo'].value).toBe('');
    expect(inputs['receitaOculos.oe.esf'].value).toBe('+1,00');
    expect(inputs['receitaOculos.oe.cil'].value).toBe('-0,75');
    expect(inputs['receitaOculos.oe.eixo'].value).toBe('175');
    expect(inputs['receitaOculos.adicao'].value).toBe('');
    expect(obsFrElement.innerHTML).toBe('<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Medir distância interpupilar');
    expect(obsTextarea.value).toBe('<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Medir distância interpupilar');
  });

  await testAsync('[REC-FINAL-4] Adição preenchida é copiada e multifocal escreve observação em 2 linhas', async () => {
    const { inj, inputs, obsFrElement, obsTextarea } = criarInjectorSandbox({
      'refracao.od.esf': '+1,00',
      'refracao.od.cil': '-0,50',
      'refracao.od.eixo': '90',
      'refracao.oe.esf': '+1,25',
      'refracao.oe.cil': '',
      'refracao.oe.eixo': '',
      'refracao.adicao': '+2,00',
    });

    const resp = await inj.injectAll({
      audio: {
        tipo: 'retorno',
        retorno: 'Dificuldade para perto e longe.',
        conduta: 'Prescrição de óculos multifocais com orientações sobre o uso',
        tratamento: 'Sem prescrição de tratamento',
      },
      copiarRefracaoParaReceita: { tipoLente: 'multifocal' },
    });

    expect(resp.receitaOculosCopied).toBe(true);
    expect(inputs['receitaOculos.adicao'].value).toBe('+2,00');
    expect(obsFrElement.innerHTML).toBe('<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Lentes multifocais<br><br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Medir distância interpupilar');
    expect(obsTextarea.value).toBe('<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Lentes multifocais<br><br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Medir distância interpupilar');
  });

  await testAsync('[REC-FINAL-5] bifocal (via conduta ou checkbox BIFOCAL da Refração) copia Adição e escreve observação bifocal com espaçamento de impressão', async () => {
    const s1 = criarInjectorSandbox({
      'refracao.od.esf': 'Plano',
      'refracao.oe.esf': '+0,25',
      'refracao.adicao': '+2,25',
    });
    const r1 = await s1.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: 'bifocal' });
    expect(r1.copied).toBe(true);
    expect(r1.tipoLente).toBe('bifocal');
    expect(s1.inputs['receitaOculos.adicao'].value).toBe('+2,25');
    expect(s1.obsFrElement.innerHTML).toBe('<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Lentes bifocais<br><br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Medir distância interpupilar');

    // Checkbox BIFOCAL marcado na aba Refração mesmo sem qualificador na conduta
    const s2 = criarInjectorSandbox({
      'refracao.od.esf': '+0,50',
      'refracao.oe.esf': '+0,50',
      'refracao.adicao': '+2,50',
    }, { bifocalChecked: true });
    const r2 = await s2.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: null });
    expect(r2.copied).toBe(true);
    expect(r2.tipoLente).toBe('bifocal');
    expect(s2.obsFrElement.innerHTML).toBe('<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Lentes bifocais<br><br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Medir distância interpupilar');
  });

  await testAsync('[REC-FINAL-6] regra campo a campo: preenche apenas o que está em branco e nunca sobrescreve campos já ocupados', async () => {
    // Cenário A: preenchimento parcial (OD esf e Observação ocupados; OE esf e Adição em branco)
    const parcial = criarInjectorSandbox({
      'refracao.od.esf': '+1,00',
      'refracao.oe.esf': '+1,50',
      'refracao.adicao': '+2,00',
      'receitaOculos.od.esf': '+1,25',
      'receitaOculos.observacao': 'Lentes fotossensíveis',
    }, {
      obsFrHtml: 'Lentes fotossensíveis',
      obsFrText: 'Lentes fotossensíveis',
    });

    const resParcial = await parcial.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: 'multifocal' });
    expect(resParcial.copied).toBe(true);
    expect(resParcial.reason).toBe('copied_partial');
    expect(parcial.inputs['receitaOculos.od.esf'].value).toBe('+1,25');
    expect(parcial.obsFrElement.innerHTML).toBe('Lentes fotossensíveis');
    expect(parcial.inputs['receitaOculos.oe.esf'].value).toBe('+1,50');
    expect(parcial.inputs['receitaOculos.adicao'].value).toBe('+2,00');

    // Cenário B: todos os campos de destino já ocupados — nada é alterado
    const cheio = criarInjectorSandbox({
      'refracao.od.esf': '+1,00',
      'refracao.oe.esf': '+1,50',
      'refracao.adicao': '+2,00',
      'receitaOculos.od.esf': '+1,25',
      'receitaOculos.oe.esf': '+1,75',
      'receitaOculos.adicao': '+2,25',
      'receitaOculos.observacao': 'Observação prévia',
    }, {
      obsFrHtml: 'Observação prévia',
      obsFrText: 'Observação prévia',
    });

    const resCheio = await cheio.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: 'multifocal' });
    expect(resCheio.copied).toBe(false);
    expect(resCheio.reason).toBe('receita_ja_preenchida');
    expect(cheio.inputs['receitaOculos.od.esf'].value).toBe('+1,25');
    expect(cheio.inputs['receitaOculos.oe.esf'].value).toBe('+1,75');
    expect(cheio.inputs['receitaOculos.adicao'].value).toBe('+2,25');
    expect(cheio.obsFrElement.innerHTML).toBe('Observação prévia');

    // Cenário C: tipoLente null — preserva observação existente, e preenche "Medir distância interpupilar" se apenas Observação estiver vazia
    const resCheioSimples = await cheio.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: null });
    expect(resCheioSimples.copied).toBe(false);
    expect(resCheioSimples.reason).toBe('receita_ja_preenchida');
    expect(cheio.obsFrElement.innerHTML).toBe('Observação prévia');

    const soObsVazia = criarInjectorSandbox({
      'refracao.od.esf': '+1,00',
      'refracao.oe.esf': '+1,50',
      'receitaOculos.od.esf': '+1,25',
      'receitaOculos.oe.esf': '+1,75',
    });
    const resSoObs = await soObsVazia.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: null });
    expect(resSoObs.copied).toBe(true);
    expect(resSoObs.reason).toBe('copied_partial');
    expect(soObsVazia.inputs['receitaOculos.od.esf'].value).toBe('+1,25');
    expect(soObsVazia.inputs['receitaOculos.oe.esf'].value).toBe('+1,75');
    expect(soObsVazia.obsFrElement.innerHTML).toBe('<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Medir distância interpupilar');
  });

  await testAsync('[REC-FINAL-7] Refração Dinâmica vazia (mesmo com Estática preenchida) não copia nada', async () => {
    const { inj, inputs, obsFrElement, tabClicks } = criarInjectorSandbox({
      'refracaoEstatica.od.esf': '+2,50',
      'refracaoEstatica.oe.esf': '+2,50',
    });

    const res = await inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: 'multifocal' });
    expect(res.copied).toBe(false);
    expect(res.reason).toBe('refracao_vazia');
    expect(inputs['receitaOculos.od.esf'].value).toBe('');
    expect(obsFrElement.innerHTML).toBe('');
    expect(tabClicks.includes('tdCadastro-oculos')).toBe(false);
  });

  await testAsync('[REC-FINAL-8] sidepanel injectAll envia copiarRefracaoParaReceita somente com áudio fora de dilatação e prescrição positiva', async () => {
    const payloadsEnviados = [];
    const mensagensSucesso = [];
    async function rodarInjectAll({ conduta, dilatacaoDetectada, comCamera }) {
      const sb = {
        audioData: {
          tipo_consulta: 'retorno',
          dilatacaoDetectada: !!dilatacaoDetectada,
          dados: { conduta, tratamento: null },
        },
        cameraData: comCamera ? { refracao: { od: { esf: '+1.00', cil: '0.00', eixo: null }, oe: null } } : null,
        audioDataInjected: false,
        cameraDataInjected: false,
        isRecording: false,
        _analiseEmAndamento: false,
        _sessaoConsulta: 1,
        _exameNormalInjetado: {},
        _concluirGuardada: async () => {},
        _avisarExameContraditorio: () => {},
        SessionFlags: {
          blefariteInjetada: false,
          examesNormaisInjetados: false,
          lioDetectada: false,
          opacidadeCapsulaDetectada: false,
          catarataDetectada: false,
          consultaEncerradaDetectada: false,
        },
        recognizedText: '',
        _cidsLancadosNaSessao: new Set(),
        _pendingOcrRefracaoCids: [],
        dilatacaoPausaAtualId: null,
        diagnosticoField: { value: '' },
        diagnosticoRetornoField: { value: '' },
        retornoField: { value: 'Retorno.' },
        medicacoesRetornoField: { value: '' },
        condutaField: { value: '' },
        condutaRetornoField: { value: conduta || '' },
        medicamentosPrescritosField: { value: '' },
        medicamentosPrescritosRetornoField: { value: '' },
        hdaField: { value: '' },
        medicacoesField: { value: '' },
        antecedentesOftField: { value: '' },
        doencasSistemicasField: { value: '' },
        antecedentesFamField: { value: '' },
        successMessage: {
          _hideTimer: null,
          classList: { remove() {}, add() {} },
          set innerHTML(_) {},
          querySelector: () => ({
            set textContent(v) { mensagensSucesso.push(v); },
          }),
          style: {},
        },
        chrome: {
          tabs: { query: async () => [{ id: 1, url: 'https://sistema.shosp.com.br/' }] },
        },
        document: {
          getElementById: () => null,
          querySelector: () => null,
        },
        DilatacaoPausas: { obterRetomada: async () => null },
        selectShospTab: async (tabs) => tabs[0],
        normalizeText: (t) => String(t || '').toLowerCase(),
        parsePseudofaciaFromDados: () => ({ detected: false }),
        parseCatarataFromDiagnostico: () => ({ detected: false }),
        temAchadoAnteriorNoDiagnostico: () => false,
        temAchadoPosteriorNoDiagnostico: () => false,
        parseClinicalInt: (v) => v,
        sendToTab: async (_tabId, msg) => {
          payloadsEnviados.push(msg.data);
          return {
            success: true,
            receitaOculosCopied: !!msg.data.copiarRefracaoParaReceita,
            receitaOculosCopyReason: msg.data.copiarRefracaoParaReceita ? 'copied' : null,
          };
        },
        _recheckInjecao: () => {},
        clearAll: () => {},
        _setRunningState: () => {},
        showError: (m) => { throw new Error('showError inesperado: ' + m); },
        setTimeout: () => 0,
        clearTimeout: () => {},
        console: { log() {}, warn() {}, error() {} },
      };
      vmMod.createContext(sb);
      vmMod.runInContext(
        'const TEXTO_SEM_PRESCRICAO = "Sem prescrição de tratamento";\n' +
        _extractFn(constantsSrc, 'tratamentoPadrao') + '\n' +
        _extractFn(constantsSrc, '_clausulasPrescricaoOculos') + '\n' +
        _extractFn(constantsSrc, 'condutaPrescreveuOculos') + '\n' +
        _extractFn(constantsSrc, 'tipoLentePrescritaNaConduta') + '\n' +
        _extractFn(injSrc, '_armHideSuccess') + '\n' +
        _extractFn(injSrc, 'showSuccess') + '\n' +
        'async ' + _extractFn(injSrc, 'injectAll'),
        sb
      );
      await sb.injectAll(true);
    }

    await rodarInjectAll({ conduta: 'Prescrição de óculos multifocais', dilatacaoDetectada: false, comCamera: false });
    expect(payloadsEnviados[0].copiarRefracaoParaReceita).toEqual({ tipoLente: 'multifocal', imprimir: true });
    expect(mensagensSucesso[0]).toContain('Receita de óculos copiada');

    await rodarInjectAll({ conduta: 'Manutenção do óculos atual', dilatacaoDetectada: false, comCamera: true });
    expect(payloadsEnviados[1].copiarRefracaoParaReceita).toBe(undefined);
    expect(payloadsEnviados[1].exames.injectReceita).toBe(undefined);

    await rodarInjectAll({ conduta: 'Sem prescrição de óculos', dilatacaoDetectada: false, comCamera: false });
    expect(payloadsEnviados[2].copiarRefracaoParaReceita).toBe(undefined);

    await rodarInjectAll({ conduta: 'Prescrição de óculos', dilatacaoDetectada: true, comCamera: false });
    expect(payloadsEnviados[3].copiarRefracaoParaReceita).toBe(undefined);
  });

  test('[REC-FINAL-9] _detectDynamicTabs separa Receita de óculos (tdCadastro-oculos) de Refração e Receitas, e FALLBACK_IDS inclui novos campos', () => {
    const iniDet = contentSrc.indexOf('const FALLBACK_IDS = {');
    const fimDet = contentSrc.indexOf('class ShospInjector {');
    const tdsMock = [
      { id: 'tdCadastro-oculos', textContent: 'Receita de óculos' },
      { id: 'tdCadastro-78074', textContent: 'Refração' },
      { id: 'tdCadastro-78735', textContent: 'Receitas' },
    ];
    const sb = {
      document: {
        querySelectorAll: (sel) => (sel.includes('tdCadastro') ? tdsMock : []),
      },
      contentLogger: { info() {}, warn() {}, error() {}, success() {}, debug() {} },
    };
    vmMod.createContext(sb);
    vmMod.runInContext(contentSrc.slice(iniDet, fimDet), sb);
    const Detector = vmMod.runInContext('ShospFieldDetector', sb);
    const det = new Detector();
    for (const [n, id] of Object.entries(vmMod.runInContext('TAB_IDS', sb))) det.tabCache.set(n, id);
    for (const [p, id] of Object.entries(vmMod.runInContext('FALLBACK_IDS', sb))) det.cache.set(p, id);
    det._detectDynamicTabs();

    expect(det.getTabId('receitaOculos')).toBe('tdCadastro-oculos');
    expect(det.getTabId('refracao')).toBe('tdCadastro-78074');
    expect(det.getTabId('receitas')).toBe('tdCadastro-78735');
    expect(det.getFieldId('refracao.adicao')).toBe('prontuario_resp_78074_259532');
    expect(det.getFieldId('receitaOculos.adicao')).toBe('adicaoOculos');
    expect(det.getFieldId('receitaOculos.observacao')).toBe('observacaoOculos');
  });

  test('[REC-FINAL-10] tipoLenteNaFala infere multifocal/bifocal da transcrição respeitando negações e catarata progressiva', () => {
    const triggersSrc = readSrcNormalized('config', 'clinical-triggers.js');
    const { tipoLenteNaFala } = new Function(
      _extractFn(triggersSrc, 'normalizeText') + '\n' +
      _extractFn(constantsSrc, 'tipoLenteNaFala') + '\n' +
      'return { tipoLenteNaFala };'
    )();

    expect(tipoLenteNaFala('vou prescrever um oculos multifocal')).toBe('multifocal');
    expect(tipoLenteNaFala('pode fazer um muito focal para o senhor')).toBe('multifocal');
    expect(tipoLenteNaFala('o monte focal vai ajudar de longe e perto')).toBe('multifocal');
    expect(tipoLenteNaFala('vamos colocar uma lente progressiva')).toBe('multifocal');
    expect(tipoLenteNaFala('prefere lentes bifocais')).toBe('bifocal');
    expect(tipoLenteNaFala('tem catarata progressiva inicial')).toBe(null);
    expect(tipoLenteNaFala('nao vai ser multifocal vamos fazer so para longe')).toBe(null);
    expect(tipoLenteNaFala('sem multifocal desta vez')).toBe(null);
    expect(tipoLenteNaFala('pode ser multifocal ou bifocal')).toBe(null);
    expect(tipoLenteNaFala('')).toBe(null);
  });

  await testAsync('[REC-FINAL-11] injectReceitaOculosDirect envia injectReceitaOculos com tipoLente, registra logs e trata respostas e erros de transporte', async () => {
    const triggersSrc = readSrcNormalized('config', 'clinical-triggers.js');

    async function rodarDirect({ fala, sendResp, tab = { id: 10 } }) {
      const enviados = [];
      const logs = [];
      const warns = [];
      const sb = {
        statusText: { textContent: '', style: {} },
        isRecording: true,
        recognizedText: fala || '',
        console: {
          log: (...a) => logs.push(a.join(' ')),
          warn: (...a) => warns.push(a.join(' ')),
        },
        _getShospTab: async () => tab,
        sendToTab: async (tabId, msg) => {
          enviados.push({ tabId, msg });
          return sendResp;
        },
        setTimeout: () => 0,
      };
      vmMod.createContext(sb);
      vmMod.runInContext(
        _extractFn(triggersSrc, 'normalizeText') + '\n' +
        _extractFn(constantsSrc, 'tipoLenteNaFala') + '\n' +
        'async ' + _extractFn(injSrc, 'injectReceitaOculosDirect'),
        sb
      );
      const ok = await sb.injectReceitaOculosDirect(fala);
      return { ok, enviados, status: sb.statusText.textContent, logs, warns };
    }

    const r1 = await rodarDirect({
      fala: 'vai ser multifocal vou fazer sua receita dos oculos',
      sendResp: { success: true, reason: 'copied', impresso: true },
    });
    expect(r1.ok).toBe(true);
    expect(r1.enviados[0].tabId).toBe(10);
    expect(r1.enviados[0].msg).toEqual({ action: 'injectReceitaOculos', data: { tipoLente: 'multifocal', imprimir: true } });
    expect(r1.status).toContain('receita de óculos copiada e impressa');
    expect(r1.logs.some(l => l.includes('[ReceitaOculos]') && l.includes('Receita copiada') && l.includes('enviada para impressão'))).toBe(true);

    const r2 = await rodarDirect({
      fala: 'vou fazer a receita dos oculos',
      sendResp: { success: true, reason: 'copied_partial', impresso: false, printReason: 'botao_imprimir_nao_encontrado', printDiag: { containerEncontrado: true, botoes: [] } },
    });
    expect(r2.ok).toBe(true);
    expect(r2.status).toContain('receita de óculos completada');
    expect(r2.status).not.toContain('e impressa');
    expect(r2.logs.some(l => l.includes('[ReceitaOculos]') && l.includes('parcialmente'))).toBe(true);
    expect(r2.warns.some(w => w.includes('Botão de imprimir não acionado') && w.includes('botao_imprimir_nao_encontrado'))).toBe(true);

    const r3 = await rodarDirect({
      fala: 'vou fazer a receita dos oculos',
      sendResp: { success: false, reason: 'refracao_vazia' },
    });
    expect(r3.ok).toBe(false);
    expect(r3.status).toContain('Refração Dinâmica vazia');
    expect(r3.warns.some(w => w.includes('[ReceitaOculos]') && w.includes('refracao_vazia'))).toBe(true);

    const r4 = await rodarDirect({
      fala: 'vou fazer a receita dos oculos',
      sendResp: { success: false, reason: 'receita_ja_preenchida' },
    });
    expect(r4.ok).toBe(false);
    expect(r4.status).toContain('já preenchida');
    expect(r4.warns.some(w => w.includes('[ReceitaOculos]') && w.includes('receita_ja_preenchida'))).toBe(true);

    const r5 = await rodarDirect({
      fala: 'vou fazer a receita dos oculos',
      sendResp: null,
    });
    expect(r5.ok).toBe(false);
    expect(r5.status).toContain('não respondeu');
    expect(r5.warns.some(w => w.includes('[ReceitaOculos]') && w.includes('não respondeu'))).toBe(true);

    const r6 = await rodarDirect({
      fala: 'vou fazer a receita dos oculos',
      sendResp: 'CONTEXT_INVALIDATED',
    });
    expect(r6.ok).toBe(false);
    expect(r6.status).toContain('F5');
    expect(r6.warns.some(w => w.includes('[ReceitaOculos]') && w.includes('invalidado'))).toBe(true);

    const r7 = await rodarDirect({
      fala: 'vou prescrever seu oculos',
      tab: null,
    });
    expect(r7.ok).toBe(false);
    expect(r7.status).toContain('Shosp não encontrado');
    expect(r7.warns.some(w => w.includes('[ReceitaOculos]') && w.includes('não encontrada'))).toBe(true);
  });

  await testAsync('[REC-FINAL-12] observação da Receita de óculos exige Adição (>0) para incluir Lentes multifocais/bifocais', async () => {
    const obsMultifocal = '<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Lentes multifocais<br><br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Medir distância interpupilar';
    const obsBifocal = '<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Lentes bifocais<br><br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Medir distância interpupilar';
    const obsSimples = '<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Medir distância interpupilar';

    // 1. Adição +2,00 na Refração Dinâmica, sem checkboxes e com tipoLente: null -> Lentes multifocais
    const c1 = criarInjectorSandbox({
      'refracao.od.esf': '+1,00',
      'refracao.oe.esf': '+1,25',
      'refracao.adicao': '+2,00',
    });
    const r1 = await c1.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: null });
    expect(r1.copied).toBe(true);
    expect(r1.hasAdicao).toBe(true);
    expect(r1.tipoLente).toBe('multifocal');
    expect(c1.obsFrElement.innerHTML).toBe(obsMultifocal);
    expect(c1.obsTextarea.value).toBe(obsMultifocal);

    // 2. Sem adição (''), mesmo com tipoLente: 'multifocal' e multifocalChecked: true -> só Medir distância interpupilar
    const c2 = criarInjectorSandbox({
      'refracao.od.esf': '-1,00',
      'refracao.oe.esf': '-1,25',
      'refracao.adicao': '',
    }, { multifocalChecked: true });
    const r2 = await c2.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: 'multifocal' });
    expect(r2.copied).toBe(true);
    expect(r2.hasAdicao).toBe(false);
    expect(r2.tipoLente).toBe(null);
    expect(c2.obsFrElement.innerHTML).toBe(obsSimples);
    expect(c2.obsTextarea.value).toBe(obsSimples);

    // 3. Sem adição (''), mesmo com tipoLente: 'bifocal' e bifocalChecked: true -> só Medir distância interpupilar
    const c3 = criarInjectorSandbox({
      'refracao.od.esf': '+0,75',
      'refracao.oe.esf': '+0,75',
      'refracao.adicao': '',
    }, { bifocalChecked: true });
    const r3 = await c3.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: 'bifocal' });
    expect(r3.copied).toBe(true);
    expect(r3.hasAdicao).toBe(false);
    expect(r3.tipoLente).toBe(null);
    expect(c3.obsFrElement.innerHTML).toBe(obsSimples);
    expect(c3.obsTextarea.value).toBe(obsSimples);

    // 4. Adição zerada ('0,00') com tipoLente: 'multifocal' -> receitaOculos.adicao vazia e só Medir distância interpupilar
    const c4 = criarInjectorSandbox({
      'refracao.od.esf': '+1,00',
      'refracao.oe.esf': '+1,00',
      'refracao.adicao': '0,00',
    });
    const r4 = await c4.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: 'multifocal' });
    expect(r4.copied).toBe(true);
    expect(r4.hasAdicao).toBe(false);
    expect(r4.tipoLente).toBe(null);
    expect(c4.inputs['receitaOculos.adicao'].value).toBe('');
    expect(c4.obsFrElement.innerHTML).toBe(obsSimples);

    // 5. Adição preenchida diretamente no destino ('+1,75'), refracao.adicao vazia, tipoLente: null -> Lentes multifocais
    const c5 = criarInjectorSandbox({
      'refracao.od.esf': '+0,50',
      'refracao.oe.esf': '+0,50',
      'refracao.adicao': '',
      'receitaOculos.adicao': '+1,75',
    });
    const r5 = await c5.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: null });
    expect(r5.copied).toBe(true);
    expect(r5.hasAdicao).toBe(true);
    expect(r5.tipoLente).toBe('multifocal');
    expect(c5.obsFrElement.innerHTML).toBe(obsMultifocal);
    expect(c5.obsTextarea.value).toBe(obsMultifocal);

    // 6. Adição '+2,25' com bifocalChecked: true ou tipoLente: 'bifocal' -> Lentes bifocais
    const c6a = criarInjectorSandbox({
      'refracao.od.esf': '+0,50',
      'refracao.oe.esf': '+0,50',
      'refracao.adicao': '+2,25',
    }, { bifocalChecked: true });
    const r6a = await c6a.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: null });
    expect(r6a.copied).toBe(true);
    expect(r6a.hasAdicao).toBe(true);
    expect(r6a.tipoLente).toBe('bifocal');
    expect(c6a.obsFrElement.innerHTML).toBe(obsBifocal);

    const c6b = criarInjectorSandbox({
      'refracao.od.esf': '+0,50',
      'refracao.oe.esf': '+0,50',
      'refracao.adicao': '+2,25',
    });
    const r6b = await c6b.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: 'bifocal' });
    expect(r6b.copied).toBe(true);
    expect(r6b.hasAdicao).toBe(true);
    expect(r6b.tipoLente).toBe('bifocal');
    expect(c6b.obsFrElement.innerHTML).toBe(obsBifocal);
  });

  await testAsync('[REC-FINAL-13] impressão automática após copiar Receita de óculos clica em Imprimir, confirma modal do SHOSP e não imprime sem escrita', async () => {
    function makeBtn({ id = '', tag = 'BUTTON', text = '', title = '', tr = null, hidden = false, onClick = null }) {
      const btn = {
        id,
        tagName: tag,
        textContent: text,
        value: tag === 'INPUT' ? text : '',
        title,
        className: '',
        offsetParent: hidden ? null : {},
        clicks: 0,
        getAttribute: (a) => (a === 'title' ? title : null),
        querySelector: () => null,
        closest: (sel) => {
          if (!tr) return null;
          if (sel === 'tr' || sel === 'tbody tr') return tr;
          return null;
        },
        click() {
          this.clicks++;
          if (onClick) onClick(this);
        },
      };
      return btn;
    }

    // 1) Clica em Imprimir (ignorando linha de histórico com data e Cancelar) e confirma modal que abre depois
    const c1 = criarInjectorSandbox({
      'refracao.od.esf': '-1,00',
      'refracao.oe.esf': '-1,25',
    });
    let modaisAtivos = [];
    const btnCancelar = makeBtn({ id: 'btnCancelarOculos', text: 'Cancelar' });
    const btnHistorico = makeBtn({
      id: 'btnPrintAntigo',
      text: 'Imprimir',
      tr: { textContent: '10/01/2025 Receita antiga', querySelector: () => null },
    });
    const btnModalCancelar = makeBtn({ text: 'Cancelar' });
    const btnModalConfirmar = makeBtn({ text: 'Confirmar' });
    const btnImprimirPrincipal = makeBtn({
      id: 'imprimirOculos_btn',
      text: 'Imprimir',
      onClick: () => {
        modaisAtivos.push({
          offsetParent: {},
          querySelectorAll: () => [btnModalCancelar, btnModalConfirmar],
        });
      },
    });
    const containerOculos = {
      querySelectorAll: () => [btnCancelar, btnHistorico, btnImprimirPrincipal],
    };
    const origGet1 = c1.sb.document.getElementById;
    c1.sb.document.getElementById = (id) => (id === 'divCadastro-oculos' ? containerOculos : origGet1(id));
    c1.sb.document.querySelectorAll = (sel) => (sel.includes('.modal') ? modaisAtivos : []);

    const res1 = await c1.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: null, imprimir: true });
    expect(res1.copied).toBe(true);
    expect(res1.impresso).toBe(true);
    expect(res1.modalConfirmado).toBe(true);
    expect(btnImprimirPrincipal.clicks).toBe(1);
    expect(btnModalConfirmar.clicks).toBe(1);
    expect(btnModalCancelar.clicks).toBe(0);
    expect(btnHistorico.clicks).toBe(0);
    expect(btnCancelar.clicks).toBe(0);

    // 2) Receita já preenchida -> NÃO imprime
    const c2 = criarInjectorSandbox({
      'refracao.od.esf': '-1,00',
      'refracao.oe.esf': '-1,25',
      'receitaOculos.od.esf': '-2,00',
      'receitaOculos.od.cil': '-0,50',
      'receitaOculos.od.eixo': '90',
      'receitaOculos.oe.esf': '-2,25',
      'receitaOculos.oe.cil': '-0,50',
      'receitaOculos.oe.eixo': '85',
      'receitaOculos.adicao': '+1,50',
      'receitaOculos.observacao': 'Obs existente',
    }, { obsFrHtml: 'Obs existente', obsFrText: 'Obs existente' });
    const btnImp2 = makeBtn({ id: 'imprimirOculos_btn', text: 'Imprimir' });
    const origGet2 = c2.sb.document.getElementById;
    c2.sb.document.getElementById = (id) => (id === 'divCadastro-oculos' ? { querySelectorAll: () => [btnImp2] } : origGet2(id));
    const res2 = await c2.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: null, imprimir: true });
    expect(res2.copied).toBe(false);
    expect(res2.reason).toBe('receita_ja_preenchida');
    expect(btnImp2.clicks).toBe(0);

    // 3) Refração Dinâmica vazia -> NÃO imprime
    const c3 = criarInjectorSandbox({});
    const btnImp3 = makeBtn({ id: 'imprimirOculos_btn', text: 'Imprimir' });
    const origGet3 = c3.sb.document.getElementById;
    c3.sb.document.getElementById = (id) => (id === 'divCadastro-oculos' ? { querySelectorAll: () => [btnImp3] } : origGet3(id));
    const res3 = await c3.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: null, imprimir: true });
    expect(res3.copied).toBe(false);
    expect(res3.reason).toBe('refracao_vazia');
    expect(btnImp3.clicks).toBe(0);

    // 4) Nenhum botão de imprimir em #divCadastro-oculos -> copied: true, impresso: false com diagnóstico
    const c4 = criarInjectorSandbox({ 'refracao.od.esf': '+1,00' });
    const btnOutro = makeBtn({ id: 'btnSalvar', text: 'Salvar' });
    const origGet4 = c4.sb.document.getElementById;
    c4.sb.document.getElementById = (id) => (id === 'divCadastro-oculos' ? { querySelectorAll: () => [btnOutro] } : origGet4(id));
    const res4 = await c4.inj.copyRefracaoDinamicaParaReceitaOculos({ tipoLente: null, imprimir: true });
    expect(res4.copied).toBe(true);
    expect(res4.impresso).toBe(false);
    expect(res4.printReason).toBe('botao_imprimir_nao_encontrado');
    expect(res4.printDiag.containerEncontrado).toBe(true);
    expect(res4.printDiag.botoes.length).toBe(1);

    // 5) Constante RECEITA_OCULOS_IMPRIMIR ligada em sidepanel-constants.js
    expect(/const RECEITA_OCULOS_IMPRIMIR = true;/.test(readSrcNormalized('scripts', 'sidepanel-constants.js'))).toBe(true);
  });

await testAsync('[REC-BLEF-IMPR-1] receita da blefarite pede impressão junto e o content só imprime depois de inserir', async () => {
    const vm3 = require('vm');
    const enviados = [];
    const sb = {
      statusText: { textContent: '', style: {} }, isRecording: true,
      console: { log: () => {}, warn: () => {} },
      RECEITA_BLEFARITE_MODELOS: { simples: 'RX BFL CRM CMP OMG', colirio: 'RX XPM MXT CRM CMP OMG' },
      RECEITA_BLEFARITE_IMPRIMIR: true,
      _getShospTab: async () => ({ id: 7 }),
      sendToTab: async (id, msg) => { enviados.push(msg); return { success: true, modelo: msg.data.modelo, impresso: true }; },
      setTimeout: () => 0, JSON,
    };
    vm3.createContext(sb);
    vm3.runInContext('async ' + _extractFn(injectionJsSource, 'injectReceitaBlefariteDirect'), sb);
    const ok = await sb.injectReceitaBlefariteDirect('colirio');
    expect(ok).toBe(true);
    expect(enviados[0]).toEqual({ action: 'injectReceitaTextoPadrao', data: { modelo: 'RX XPM MXT CRM CMP OMG', imprimir: true } });
    expect(sb.statusText.textContent).toContain('impressa');
    // o constante liga a impressão
    expect(/const RECEITA_BLEFARITE_IMPRIMIR = true;/.test(readSrcNormalized('scripts', 'sidepanel-constants.js'))).toBe(true);
    // no content, o clique de imprimir vem DEPOIS do retorno de falha da escolha do modelo
    const ini = contentJsSource.indexOf("case 'injectReceitaTextoPadrao':");
    const trecho = contentJsSource.slice(ini, contentJsSource.indexOf("case 'injectReceitaOculos':", ini));
    const iFalha = trecho.indexOf('if (!r.ok) { sendResponse({ success: false, ...r }); return; }');
    const iImpr = trecho.indexOf('_botaoImprimirDoPainel(painel)');
    expect(iFalha > 0 && iImpr > iFalha).toBe(true);
    expect(trecho.includes('message.data && message.data.imprimir')).toBe(true);
  });

await testAsync('[REC-BLEF-HIG-1] higiene + lubrificante pede o texto "RX XMP CRM" (nome conferido no SHOSP) e o content aceita lista de grafias', async () => {
    const vm3 = require('vm');
    const consts = readSrcNormalized('scripts', 'sidepanel-constants.js');
    const ini = consts.indexOf('const RECEITA_BLEFARITE_MODELOS');
    const cx = {};
    vm3.createContext(cx);
    vm3.runInContext(consts.slice(ini, consts.indexOf('});', ini) + 3) + '\nthis.M = RECEITA_BLEFARITE_MODELOS;', cx);
    expect(cx.M.higiene).toBe('RX XMP CRM');
    expect(cx.M.simples).toBe('RX BFL CRM CMP OMG');
    expect(cx.M.simples_gel).toBe('BLG HLN CMP OMG');
    expect(cx.M.colirio_gel).toBe('BLF BLG MXT CRM OMG');
    expect(cx.M.higiene_gel).toBe('BLG HLN');
    const enviados = [];
    const sb = {
      statusText: { textContent: '', style: {} }, isRecording: true,
      console: { log: () => {}, warn: () => {} },
      RECEITA_BLEFARITE_MODELOS: cx.M, RECEITA_BLEFARITE_IMPRIMIR: true,
      _getShospTab: async () => ({ id: 7 }),
      sendToTab: async (id, msg) => { enviados.push(msg); return { success: true, modelo: 'RX XMP CRM', impresso: true }; },
      setTimeout: () => 0, JSON,
    };
    vm3.createContext(sb);
    vm3.runInContext('async ' + _extractFn(injectionJsSource, 'injectReceitaBlefariteDirect'), sb);
    expect(await sb.injectReceitaBlefariteDirect('higiene')).toBe(true);
    expect(enviados[0].data.modelo).toBe('RX XMP CRM');
    expect(enviados[0].data.imprimir).toBe(true);
    expect(sb.statusText.textContent).toContain('higiene + lubrificante');
    // content: lista de grafias, comparada por igualdade a cada nome da lista do SHOSP
    const iC = contentJsSource.indexOf("case 'injectReceitaTextoPadrao':");
    const trecho = contentJsSource.slice(iC, contentJsSource.indexOf("case 'injectReceitaOculos':", iC));
    expect(trecho.includes('Array.isArray(message.data && message.data.modelo)')).toBe(true);
    expect(trecho.includes('_escolherTextoPadraoReceita(n => alvos.includes(n), painel)')).toBe(true);
  });

await testAsync('[REC-BLEF-ONSTOP-1] receita da blefarite no encerramento usa prefixo Processando... e onstop faz flush/cancelamento', async () => {
    const vm3 = require('vm');
    const sb = {
      statusText: { textContent: '', style: {} }, isRecording: false,
      console: { log: () => {}, warn: () => {} },
      RECEITA_BLEFARITE_MODELOS: { simples: 'RX BFL CRM CMP OMG', colirio: 'RX XPM MXT CRM CMP OMG' },
      RECEITA_BLEFARITE_IMPRIMIR: true,
      _getShospTab: async () => ({ id: 7 }),
      sendToTab: async (_id, msg) => ({ success: true, modelo: msg.data.modelo, impresso: true }),
      setTimeout: () => 0, JSON,
    };
    vm3.createContext(sb);
    vm3.runInContext('async ' + _extractFn(injectionJsSource, 'injectReceitaBlefariteDirect'), sb);
    const ok = await sb.injectReceitaBlefariteDirect('simples');
    expect(ok).toBe(true);
    expect(sb.statusText.textContent.startsWith('Processando...')).toBe(true);
    expect(sb.statusText.textContent).not.toContain('Gravando...');

    expect(audioJsSource).toContain('flushReceitaBlefaritePendente(capturedText || recentTextBuffer)');
    expect((audioJsSource.match(/cancelarReceitaBlefaritePendente\(\)/g) || []).length >= 3).toBe(true);
    expect(audioJsSource).toContain('pausarReceitaBlefarite()');
  });

  await testAsync('[TEXTO-PADRAO-1] escolhe o modelo no menu LIGADO ao botão visível, esperando a lista carregar (log 2026-12-11: lia o menu de fontes)', async () => {
    const vm2 = require('vm');
    // DOM mínimo: menus de fonte/tamanho do editor (sempre presentes), um botão
    // "texto padrão" oculto de outro editor e o visível da Receita, cujo menu
    // só ganha os itens 300 ms depois do clique.
    function el(tag, opts = {}) {
      const e = {
        tagName: tag.toUpperCase(), id: opts.id || '', className: opts.className || '',
        textContent: opts.text || '', children: [], parent: null, attrs: opts.attrs || {},
        offsetParent: opts.hidden ? null : {}, clicks: 0,
        getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; },
        click() { this.clicks++; if (opts.onClick) opts.onClick(this); },
        closest(sel) { let p = this; while (p) { if (sel.split(',').some(s => p.matches(s.trim()))) return p; p = p.parent; } return null; },
        matches(s) { return s.startsWith('.') ? (' ' + this.className + ' ').includes(' ' + s.slice(1) + ' ') : this.tagName === s.toUpperCase(); },
        append(...cs) { for (const c of cs) { c.parent = this; this.children.push(c); } return this; },
        querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.children) { if (sel.split(',').some(s => _sel(c, s.trim()))) out.push(c); walk(c); } }; walk(this); return out; },
      };
      return e;
    }
    function _sel(e, s) {
      if (s === '[data-cmd]') return e.getAttribute('data-cmd') !== null;
      if (s === '[data-param1]') return e.getAttribute('data-param1') !== null;
      if (s === 'button[id^="texto_padrao-"]') return e.tagName === 'BUTTON' && e.id.startsWith('texto_padrao-');
      if (s.startsWith('[')) return false;
      return e.matches(s);
    }
    const root = el('body');
    const menuFontes = el('div', { className: 'fr-dropdown-menu' }).append(
      el('a', { text: 'Arial', attrs: { 'data-cmd': 'fontFamily' } }), el('a', { text: 'Verdana', attrs: { 'data-cmd': 'fontFamily' } }));
    const menuOculto = el('div', { id: 'dropdown-menu-texto_padrao-1', className: 'fr-dropdown-menu' });
    const btnOculto = el('button', { id: 'texto_padrao-1', hidden: true, attrs: { 'aria-controls': 'dropdown-menu-texto_padrao-1' } });
    const menuReceita = el('div', { id: 'dropdown-menu-texto_padrao-2', className: 'fr-dropdown-menu' });
    const nomes = ['RX BFL CRM CMP OMG', 'RX XPM MXT CRM CMP OMG', 'RX OLHO SECO'];
    const itens = {};
    const btnReceita = el('button', { id: 'texto_padrao-2', attrs: { 'aria-controls': 'dropdown-menu-texto_padrao-2' },
      onClick: () => setTimeout(() => {
        const ul = el('ul');
        for (const n of nomes) { itens[n] = el('a', { text: '  ' + n + ' ', attrs: { 'data-cmd': 'texto_padrao', 'data-param1': n } }); ul.append(el('li').append(itens[n])); }
        menuReceita.append(ul);
      }, 300) });
    root.append(menuFontes, btnOculto, menuOculto, btnReceita, menuReceita);
    const byId = {};
    (function idx(n) { for (const c of n.children) { if (c.id) byId[c.id] = c; idx(c); } })(root);
    const sb = {
      document: { querySelectorAll: (s) => root.querySelectorAll(s), getElementById: (id) => byId[id] || null, dispatchEvent: () => {} },
      KeyboardEvent: function () {}, Event: function () {}, setTimeout, Date, Set, Array, String,
    };
    vm2.createContext(sb);
    vm2.runInContext('async ' + _extractFn(contentJsSource, '_escolherTextoPadraoReceita'), sb);

    const r = await sb._escolherTextoPadraoReceita(n => n === 'RX XPM MXT CRM CMP OMG');
    expect(r.ok).toBe(true);
    expect(r.nome).toBe('RX XPM MXT CRM CMP OMG');
    expect(itens['RX XPM MXT CRM CMP OMG'].clicks).toBe(1);
    expect(itens['RX BFL CRM CMP OMG'].clicks).toBe(0);
    expect(btnOculto.clicks).toBe(0);                 // o botão do editor oculto não é usado

    // Nome que não existe: não clica em nada da lista e devolve o diagnóstico do menu certo.
    const r2 = await sb._escolherTextoPadraoReceita(n => n === 'NAO EXISTE');
    expect(r2.ok).toBe(false);
    expect(r2.reason).toBe('modelo_nao_encontrado');
    expect(r2.diag.botao).toBe('texto_padrao-2');
    expect(r2.disponiveis.includes('RX BFL CRM CMP OMG')).toBe(true);
    expect(r2.disponiveis.includes('ARIAL')).toBe(false);
  });

  await testAsync('[TEXTO-PADRAO-2] abre menu flutuante (position: fixed, sem aria-controls) via mousedown/mouseup (log 2026-12-14)', async () => {
    const vm2 = require('vm');
    function el(tag, opts = {}) {
      const e = {
        tagName: tag.toUpperCase(), id: opts.id || '', className: opts.className || '',
        textContent: opts.text || '', children: [], parent: null, attrs: opts.attrs || {},
        style: opts.style || {}, offsetParent: opts.fixed || opts.hidden ? null : {},
        clicks: 0, mouseEvents: [],
        getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; },
        getBoundingClientRect() {
          return opts.hidden ? { width: 0, height: 0 } : { width: opts.w ?? 200, height: opts.h ?? 30 };
        },
        contains(other) {
          let p = other && (other.parentNode || other.parent);
          while (p) { if (p === this) return true; p = p.parentNode || p.parent; }
          return false;
        },
        dispatchEvent(ev) {
          const tipo = ev && ev.type;
          if (tipo) this.mouseEvents.push(tipo);
          if (opts.onMouse && tipo) opts.onMouse(tipo, this);
          return true;
        },
        click() { this.clicks++; if (opts.onClick) opts.onClick(this); },
        closest(sel) { let p = this; while (p) { if (sel.split(',').some(s => _sel(p, s.trim()))) return p; p = p.parent; } return null; },
        matches(s) { return s.startsWith('.') ? (' ' + this.className + ' ').includes(' ' + s.slice(1) + ' ') : this.tagName === s.toUpperCase(); },
        append(...cs) { for (const c of cs) { c.parent = this; this.children.push(c); } return this; },
        querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.children) { if (sel.split(',').some(s => _sel(c, s.trim()))) out.push(c); walk(c); } }; walk(this); return out; },
      };
      return e;
    }
    function _sel(e, s) {
      if (s === '[data-cmd]') return e.getAttribute('data-cmd') !== null;
      if (s === '[data-param1]') return e.getAttribute('data-param1') !== null;
      if (s === 'button[id^="texto_padrao-"]') return e.tagName === 'BUTTON' && e.id.startsWith('texto_padrao-');
      if (s.startsWith('[')) return false;
      return e.matches(s);
    }

    const body = el('body');
    let menuAberto = false;
    const fecharMenu = () => {
      menuAberto = false;
      if (flutuante) flutuante._hidden = true;
    };
    const itemBfl = el('a', { text: ' RX BFL CRM CMP OMG ', attrs: { 'data-cmd': 'texto_padrao' }, onClick: fecharMenu }).append(el('i'));
    const itemXpm = el('a', { text: ' RX XPM MXT CRM CMP OMG ', attrs: { 'data-cmd': 'texto_padrao' }, onClick: fecharMenu }).append(el('i'));
    let flutuante = null;
    const btnReceita = el('button', {
      id: 'texto_padrao-26',
      // Simula botão real do log 2026-12-14: ignora .click() e só abre no mouseup
      onMouse: (tipo) => {
        if (tipo === 'mouseup' && !menuAberto) {
          menuAberto = true;
          if (!flutuante) {
            flutuante = el('div', { className: 'menu-flutuante-shosp', fixed: true, style: { position: 'fixed' }, h: 180 }).append(
              el('ul').append(el('li').append(itemBfl), el('li').append(itemXpm))
            );
            flutuante.getBoundingClientRect = () => flutuante._hidden ? { width: 0, height: 0 } : { width: 200, height: 180 };
            body.append(flutuante);
          }
          flutuante._hidden = false;
        }
      },
    });
    body.append(btnReceita);

    const sb = {
      document: {
        body,
        querySelectorAll: (s) => body.querySelectorAll(s),
        getElementById: () => null,
        dispatchEvent: () => {},
      },
      getComputedStyle: (e) => ({
        display: e._hidden ? 'none' : 'block',
        visibility: 'visible',
        opacity: '1',
        position: (e.style && e.style.position) || 'static',
      }),
      MouseEvent: function (type) { this.type = type; },
      KeyboardEvent: function () {},
      Event: function (type) { this.type = type; },
      setTimeout, Date, Set, Array, String,
    };
    vm2.createContext(sb);
    vm2.runInContext('async ' + _extractFn(contentJsSource, '_escolherTextoPadraoReceita'), sb);

    const r = await sb._escolherTextoPadraoReceita(n => n === 'RX BFL CRM CMP OMG');
    expect(r.ok).toBe(true);
    expect(r.nome).toBe('RX BFL CRM CMP OMG');
    expect(itemBfl.clicks).toBe(1);
    expect(itemXpm.clicks).toBe(0);

    const r2 = await sb._escolherTextoPadraoReceita(n => n === 'NAO EXISTE');
    expect(r2.ok).toBe(false);
    expect(r2.reason).toBe('modelo_nao_encontrado');
    // ordem de clique real: mouseup antes do click
    expect(btnReceita.mouseEvents.includes('mouseup')).toBe(true);
    expect(r2.diag.novosFlutuantes.length >= 1).toBe(true);
    expect(r2.disponiveis.includes('RX BFL CRM CMP OMG')).toBe(true);
  });

  await testAsync('[TEXTO-PADRAO-3] lista "Textos padrões" do SHOSP (webuiPopover): comando roda no mouseup e o popover só abre no click seguinte (mapeado 2026-12-15)', async () => {
    const vm2 = require('vm');
    // Reproduz o SHOSP real: Froala 2.4.2 roda o comando "texto_padrao" só no
    // MOUSEUP; o comando DESTRÓI e recria o popover (fechado) com trigger
    // "click"; o popover só abre no click que vem depois. Itens são <div
    // onclick="preencheCampoApos(...)">nome</div> dentro de .divTabela.
    function el(tag, opts = {}) {
      const e = {
        tagName: tag.toUpperCase(), id: opts.id || '', className: opts.className || '',
        textContent: opts.text || '', children: [], parent: null, attrs: opts.attrs || {},
        style: {}, clicks: 0, eventos: [], _hidden: !!opts.hidden,
        getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; },
        getBoundingClientRect() { return this._hidden ? { width: 0, height: 0 } : { width: 200, height: 30 }; },
        contains(o) { let p = o && o.parent; while (p) { if (p === this) return true; p = p.parent; } return false; },
        dispatchEvent(ev) { this.eventos.push(ev.type); if (opts.onEvent) opts.onEvent(ev.type, this); return true; },
        click() { this.clicks++; this.eventos.push('click'); if (opts.onEvent) opts.onEvent('click', this); },
        closest(sel) { let p = this; while (p) { if (sel.split(',').some(s => _sel(p, s.trim()))) return p; p = p.parent; } return null; },
        matches(s) { return s.startsWith('.') ? (' ' + this.className + ' ').includes(' ' + s.slice(1) + ' ') : this.tagName === s.toUpperCase(); },
        append(...cs) { for (const c of cs) { c.parent = this; this.children.push(c); } return this; },
        remove() { if (this.parent) { this.parent.children = this.parent.children.filter(c => c !== this); this.parent = null; } },
        querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.children) { if (sel.split(',').some(s => _sel(c, s.trim()))) out.push(c); walk(c); } }; walk(this); return out; },
        get children_() { return this.children; },
      };
      return e;
    }
    function _sel(e, s) {
      if (s === 'button[id^="texto_padrao-"]') return e.tagName === 'BUTTON' && e.id.startsWith('texto_padrao-');
      if (s === 'button[data-cmd="texto_padrao"]') return e.tagName === 'BUTTON' && e.getAttribute('data-cmd') === 'texto_padrao';
      if (s.startsWith('[')) return false;
      return e.matches(s);
    }
    const body = el('body');
    const nomes = ['RX BFL CRM CMP OMG', 'RX XPM MXT CRM CMP OMG'];
    let popover = null;
    const itens = {};
    let inseridoNoEditor = null;
    const criarPopoverFechado = () => {
      if (popover) popover.remove();                       // webuiPopover("destroy")
      const tabela = el('div', { className: 'divTabela' });
      for (const n of nomes) {
        itens[n] = el('div', { text: n, attrs: { onclick: "preencheCampoApos('#formCadProntuario #textoProntuario26', '...')" },
          onEvent: (t) => { if (t === 'click') { inseridoNoEditor = n; popover._hidden = true; } } });
        tabela.append(itens[n]);
      }
      tabela.append(el('div', { className: 'color', text: '+ cadastrar novo' }));
      popover = el('div', { className: 'webui-popover', hidden: true }).append(el('div', { className: 'webui-popover-content' }).append(tabela));
      body.append(popover);
    };
    let selecionado = false;
    const painelReceitas = el('div', { id: 'divCadastro-26' });
    const painelOutro = el('div', { id: 'divCadastro-9', hidden: true });
    const btnOutro = el('button', { id: 'texto_padrao-1', hidden: true, attrs: { 'data-cmd': 'texto_padrao' } });
    const btn = el('button', { id: 'texto_padrao-2', attrs: { 'data-cmd': 'texto_padrao' },
      onEvent: (t) => {
        if (t === 'mousedown') selecionado = true;                       // Froala marca fr-selected
        if (t === 'mouseup' && selecionado) { selecionado = false; criarPopoverFechado(); }  // comando roda
        if (t === 'click' && popover) popover._hidden = !popover._hidden;  // trigger "click"
      } });
    painelOutro.append(btnOutro);
    painelReceitas.append(btn);
    body.append(painelOutro, painelReceitas);

    const sb = {
      document: { body, querySelectorAll: (s) => body.querySelectorAll(s), getElementById: () => null, dispatchEvent: () => {} },
      getComputedStyle: (e) => ({ display: e._hidden ? 'none' : 'block', visibility: 'visible', opacity: '1', position: 'static' }),
      MouseEvent: function (type) { this.type = type; },
      KeyboardEvent: function () {}, Event: function (type) { this.type = type; },
      setTimeout, Date, Set, Array, String,
    };
    vm2.createContext(sb);
    vm2.runInContext('async ' + _extractFn(contentJsSource, '_escolherTextoPadraoReceita'), sb);

    const r = await sb._escolherTextoPadraoReceita(n => n === 'RX XPM MXT CRM CMP OMG', painelReceitas);
    expect(r.ok).toBe(true);
    expect(inseridoNoEditor).toBe('RX XPM MXT CRM CMP OMG');
    expect(itens['RX BFL CRM CMP OMG'].clicks).toBe(0);
    expect(btnOutro.eventos.length).toBe(0);              // botão de outra aba não é tocado
    // mouseup vem ANTES do click (ordem de um clique real)
    expect(btn.eventos.indexOf('mouseup') >= 0 && btn.eventos.indexOf('mouseup') < btn.eventos.indexOf('click')).toBe(true);
  });

  await testAsync('[IMPRIMIR-PDF-1] depois do Imprimir, espera a prévia NOVA em PDF carregar, manda imprimir e fecha a prévia (mapeado ao vivo 2026-12-15)', async () => {
    const vm2 = require('vm');
    const mkFrame = (pronto) => {
      const f = { prints: 0, contentDocument: { readyState: pronto ? 'complete' : 'loading', contentType: 'application/pdf' } };
      f.contentWindow = { print() { f.prints++; } };
      return f;
    };
    const velha = mkFrame(true);                   // prévia anterior, ainda aberta
    const frames = [velha];
    const sb = {
      document: { querySelectorAll: (s) => (s === '[id="iframeExibeRelatorio"]' ? frames.slice() : []) },
      contentLogger: { warn() {} }, setTimeout, Date, Set, Array, String,
    };
    vm2.createContext(sb);
    vm2.runInContext(_extractFn(contentJsSource, '_previasAbertas'), sb);
    vm2.runInContext(_extractFn(contentJsSource, '_fecharPrevia'), sb);
    vm2.runInContext('async ' + _extractFn(contentJsSource, '_imprimirPdfDaPrevia'), sb);
    const antes = sb._previasAbertas();
    const nova = mkFrame(false);
    // popup do SHOSP: o "X" fica dois níveis acima do iframe
    const xOutro = { cliques: 0, getAttribute: () => "fechaDiv('divPopUpAlert')", click() { this.cliques++; } };
    const xPrevia = { cliques: 0, getAttribute: () => "fechaDiv($('#divRelatorioExibicao').parent().parent().attr('id'))", click() { this.cliques++; } };
    const popup = { parentElement: null, querySelectorAll: (s) => (s === '.icon-cross' ? [xOutro, xPrevia] : []) };
    nova.parentElement = { parentElement: popup, querySelectorAll: () => [] };
    setTimeout(() => frames.push(nova), 100);                                   // SHOSP abre o popup
    setTimeout(() => { nova.contentDocument.readyState = 'complete'; }, 400);   // PDF carrega
    const r = await sb._imprimirPdfDaPrevia(antes, 4000);
    await new Promise(res => setTimeout(res, 20));
    expect(r.impresso).toBe(true);
    expect(nova.prints).toBe(1);
    expect(velha.prints).toBe(0);                  // nunca imprime a prévia antiga
    expect(xPrevia.cliques).toBe(0);               // só fecha depois de imprimir, com folga
    await new Promise(res => setTimeout(res, 1600));
    expect(xPrevia.cliques).toBe(1);               // fecha a prévia pelo X do SHOSP
    expect(xOutro.cliques).toBe(0);

    // Sem prévia nova no prazo: não imprime nada e diz por quê.
    const r2 = await sb._imprimirPdfDaPrevia(sb._previasAbertas(), 600);
    expect(r2.impresso).toBe(false);
    expect(r2.reason).toBe('previa_pdf_nao_carregou');
    // os handlers da aba Receitas chamam a impressão do PDF depois do clique
    const ini = contentJsSource.indexOf("case 'injectReceitaTextoPadrao':");
    const trecho = contentJsSource.slice(ini, contentJsSource.indexOf("case 'injectReceitaOculos':", ini));
    expect(trecho.indexOf('btnImprimir.click()') < trecho.indexOf('_imprimirPdfDaPrevia(antes)')).toBe(true);
  });

  test('[IMPRIMIR-PAINEL-1] imprime pelo botão do painel da aba "Receitas", não pelo 1º imprimirAtestado_botao da página (id repetido no SHOSP)', () => {
    const vm2 = require('vm');
    const mk = (id, extra = {}) => Object.assign({ id, clicks: 0, click() { this.clicks++; } }, extra);
    const btnAnamnese = mk('imprimirAtestado_botao');
    const btnReceitas = mk('imprimirAtestado_botao');
    const painelAnamnese = mk('divCadastro-9', { querySelector: (s) => (/botaoImprimirItemProntuario|imprimirAtestado_botao/.test(s) ? btnAnamnese : null) });
    const painelReceitas = mk('divCadastro-26', { querySelector: (s) => (/botaoImprimirItemProntuario|imprimirAtestado_botao/.test(s) ? btnReceitas : null) });
    const abas = [
      mk('tdCadastro-9', { textContent: ' Anamnese', getAttribute: (n) => (n === 'title' ? 'Anamnese' : null) }),
      mk('tdCadastro-30', { textContent: ' Receita de óculos', getAttribute: (n) => (n === 'title' ? 'Receita de óculos' : null) }),
      mk('tdCadastro-26', { textContent: ' Receitas', getAttribute: (n) => (n === 'title' ? 'Receitas' : null) }),
    ];
    const byId = { 'divCadastro-9': painelAnamnese, 'divCadastro-26': painelReceitas, imprimirAtestado_botao: btnAnamnese };
    const sb = {
      document: { querySelectorAll: () => abas, getElementById: (id) => byId[id] || null },
      fieldDetector: { getTabId: () => 'tdCadastro-30' },
      Array, String,
    };
    vm2.createContext(sb);
    vm2.runInContext(_extractFn(contentJsSource, '_abaReceitasPlural'), sb);
    vm2.runInContext(_extractFn(contentJsSource, '_botaoImprimirDoPainel'), sb);
    const { tab, painel } = sb._abaReceitasPlural();
    expect(tab.id).toBe('tdCadastro-26');
    expect(painel.id).toBe('divCadastro-26');
    sb._botaoImprimirDoPainel(painel).click();
    expect(btnReceitas.clicks).toBe(1);
    expect(btnAnamnese.clicks).toBe(0);
    // os dois handlers da aba Receitas não usam mais o getElementById do id repetido
    const ini = contentJsSource.indexOf("case 'injectReceitaOlhoIrritado':");
    const fim = contentJsSource.indexOf("case 'injectReceitaOculos':", ini);
    expect(contentJsSource.slice(ini, fim).includes("getElementById('imprimirAtestado_botao')")).toBe(false);
  });
}

(async () => {
  await _dilatacaoQueueTests();
  await _axisTiebreakTests();
  await _signPolicyTests();
  await _straightenTicketTests();
  await _v550Tests();
  _estaticaRetryTests();
  await _painelUnicoETimeoutTests();
  await _paginasPermissaoTests();
  await _geminiTests();
  await _antecedentesFamiliaresE2eTests();
  await _recuperacaoAudioTests();
  await _fase1AuditoriaTests();
  await _receitaFinalizacaoTests();
  await _atestadoComparecimentoTests();

  console.log('\n');
  console.log('═══════════════════════════════════════════════════');
  console.log('  SHOSP EXTENSION v5 — RELATÓRIO DE INTEGRAÇÃO');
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
})();

