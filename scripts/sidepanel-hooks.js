/**
 * ============================================================================
 * SIDEPANEL — HOOK REGISTRY
 * ============================================================================
 * Define todos os gatilhos de voz como hooks declarativos.
 * O runner em sidepanel-hook-runner.js itera sobre esta lista.
 *
 * Para adicionar um novo gatilho: registrar um hook aqui.
 * Não editar o onresult do speechRecognition.
 *
 * Carregado APÓS sidepanel-constants.js e ANTES de sidepanel-audio.js.
 * ============================================================================
 */

// ============================================================================
// ESTADO COMPARTILHADO — referência única lida e escrita pelos hooks
// ============================================================================
// Os hooks recebem este objeto por referência — mutações são refletidas em
// SessionFlags. Os acessores das flags são GERADOS do registro canônico
// SESSION_FLAG_DEFAULTS (flag nova entra aqui automaticamente).

const HOOK_STATE = {};
for (const _flagName of Object.keys(SESSION_FLAG_DEFAULTS)) {
  Object.defineProperty(HOOK_STATE, _flagName, {
    get: () => SessionFlags[_flagName],
    set: (v) => { SessionFlags[_flagName] = v; },
    enumerable: true,
  });
}
// lastTriggerTime (cooldown unificado) não é flag de sessão — ponte manual
// para a variável em sidepanel-constants.js.
Object.defineProperty(HOOK_STATE, 'lastTriggerTime', {
  get: () => lastTriggerTime,
  set: (v) => { lastTriggerTime = v; },
  enumerable: true,
});

// ============================================================================
// HOOKS REGISTRADOS
// ============================================================================
// Ordem de verificação pelo runner: priority ASC (menor = primeiro).
// Dentro do mesmo priority, a ordem do array é respeitada.
//
// REGRA DE PRIORIDADE:
//   1–9   → flags passivas de cristalino (verificadas antes de qualquer injeção)
//   10–19 → inject exclusivos com bloqueio mútuo (blefarite > exames normais)
//   20–29 → inject sem bloqueio mútuo (olho irritado, receita de óculos)
//   50    → stop de dilatação (pausa, não fim de consulta)
//   98    → stop forçado (STOP_FORCAR_COMMANDS — ordem explícita, ignora o gate)
//   99    → stop global (STOP_COMMANDS fortes + STOP_COMMANDS_ANCORADOS,
//           STOP_COMMANDS_CURTOS e STOP_SAUDACAO_COMMANDS ancorados no fim
//           da fala, com cancelamento se a fala continuar)
//
// GATE DE CAPTURA (requireCaptura): os stops de FIM DE CONSULTA só encerram
// a gravação se conduta E tratamento já tiverem sido ditados na fala
// (ClinicalTriggers.STOP_GATE + checkCondutaTratamentoCaptados). Sem a
// captura, o runner bloqueia o stop e a gravação continua — é preciso ditar
// o que falta e repetir a despedida. O stop de dilatação NÃO tem o gate
// (é pausa; conduta/tratamento vêm na fase 2).

/**
 * Receita de óculos: quando a cópia devolve false (falhou), libera o gatilho
 * para uma nova frase. Aceita retorno síncrono ou Promise.
 * @param {boolean|Promise<boolean>|undefined} resultado
 */
function _comRetentativaReceitaOculos(resultado) {
  const liberar = (ok) => {
    if (ok === false) {
      SessionFlags.receitaOculosInjetada = false;
      console.log('[Hook] Receita de óculos não copiada — repita a frase para tentar de novo.');
    }
    return ok;
  };
  if (resultado && typeof resultado.then === 'function') return resultado.then(liberar);
  return liberar(resultado);
}

/**
 * Atestado de comparecimento: se a inserção falhar, libera o gatilho para uma
 * nova pergunta (mesma regra da receita de óculos).
 * @param {boolean|Promise<boolean>|undefined} resultado
 */
function _comRetentativaAtestadoComparecimento(resultado) {
  const liberar = (ok) => {
    if (ok === false) {
      SessionFlags.atestadoComparecimentoInjetado = false;
      console.log('[Hook] Atestado de comparecimento não inserido — repita a frase para tentar outra vez.');
    }
    return ok;
  };
  if (resultado && typeof resultado.then === 'function') return resultado.then(liberar, () => liberar(false));
  return liberar(resultado);
}

// ── RECEITA DA BLEFARITE ────────────────────────────────────────────────────
// Sai quando o médico TERMINA de descrever o tratamento, sem esperar o fim da consulta
// (pedido de 2026-12-23), e nunca no meio dele: no mesmo dia um prazo fixo de 12s, contado
// da 1ª orientação, imprimiu sem a associação que ele ditava em seguida. O prazo agora conta
// da última palavra de tratamento ouvida (inclusive no texto provisório) e depende do que
// ainda pode faltar. O fim da consulta e "Imprimir agora" continuam valendo.
const RECEITA_ESPERA_COMPLETA_MS  = 6000;   // colírio já dito, ou frase de fechamento
const RECEITA_ESPERA_SEM_FECHO_MS = 25000;  // sem colírio nem fechamento: pode faltar algo
const RECEITA_TETO_COMPLETA_MS    = 30000;  // colírio já dito: conversa longa não adia mais
let _receitaTimer = null;
let _receitaSituacao = '';      // o que já foi ouvido; mudou, a contagem recomeça
let _receitaFala = '';          // última fala, com o texto provisório
let _receitaCompletaDesde = 0;
let _receitaFalhou = false;     // SHOSP recusou: não repete sozinha no meio da consulta
// A do olho irritado segue a mesma regra; orientação de blefarite dita na consulta a substitui.
let _receitaBlefaritePendente = null; // 'simples'|'colirio'|'higiene' (+ '_gel') ou 'olho_irritado'
// Muda a cada consulta: a resposta atrasada do SHOSP não mexe na consulta seguinte.
let _receitaBlefariteGeracao = 0;

/** Variante conhecida da receita da blefarite; qualquer outra vira 'simples'. */
function _varianteReceitaBlefarite(v) {
  return /^(?:simples|colirio|higiene)(?:_gel)?$/.test(v || '') ? v : 'simples';
}

/** Receita pedida pelo conjunto da fala, ou null se não há orientação de tratamento. */
function _varianteDaFala(text) {
  if (typeof text !== 'string' || !text) return null;
  let achados = [];
  try { achados = ClinicalTriggers.detectaTratamentoBlefariteNaFala(text) || []; } catch (_e) { return null; }
  if (!achados.length) return null;
  const base = ['colirio', 'simples', 'higiene'].find(v => achados.some(h => h.label.replace('_gel', '') === v));
  return base + (achados.some(h => /_gel$/.test(h.label)) ? '_gel' : '');
}

/** Trecho da fala (já corrigida) em volta da orientação que valeu, para o log. */
function _trechoTratamentoBlefarite(text) {
  try {
    const achado = (ClinicalTriggers.detectaTratamentoBlefariteNaFala(text) || [])[0];
    if (!achado) return '';
    const base = ClinicalTriggers.corrigirCompressaVoz(normalizeText(text));
    return base.slice(Math.max(0, achado.idx - 120), achado.idx + 200);
  } catch (_e) {
    return '';
  }
}

/** Associação dita depois do "olho irritado": o modelo padrão dele não a contém. */
function _associacaoDepoisDoOlhoIrritado(text) {
  const t = normalizeText(typeof text === 'string' ? text : '');
  const idx = OLHO_IRRITADO_COMMANDS.map(c => t.indexOf(c)).filter(i => i >= 0);
  return idx.length > 0 && _varianteTratamentoBlefarite(t.slice(Math.min(...idx))) === 'colirio';
}

/** Frase do olho irritado ouvida: deixa a receita padrão pronta para o fim da consulta. */
function _armarReceitaOlhoIrritado() {
  console.log('[Hook] Olho irritado detectado; a receita sai no fim da consulta');
  _receitaBlefaritePendente = 'olho_irritado';
  _mostrarReceitaBlefarite('Sai no fim da consulta.');
}

function _descricaoReceitaBlefarite(variante) {
  const produto = /_gel$/.test(variante) ? 'gel de higiene' : 'xampu infantil';
  if (/^higiene/.test(variante)) return `${produto} e lubrificante, sem compressa`;
  return `compressa e ${produto}, ` + (/^colirio/.test(variante)
    ? 'COM o colírio de antibiótico + corticoide'
    : 'SEM o colírio de antibiótico + corticoide');
}

function _mostrarReceitaBlefarite(aviso, rotulo) {
  if (typeof mostrarReceitaPendente !== 'function') return;
  const qual = _receitaBlefaritePendente === 'olho_irritado'
    ? 'Receita de olho irritado: modelo padrão, SEM o colírio de antibiótico + corticoide'
    : `Receita da blefarite: ${_descricaoReceitaBlefarite(_receitaBlefaritePendente)}`;
  mostrarReceitaPendente(`${qual}. ${aviso}`,
    rotulo || 'Imprimir agora', imprimirReceitaBlefariteAgora);
}

function _esconderReceitaBlefarite() {
  if (typeof limparReceitaPendente === 'function') limparReceitaPendente();
}

/** Consulta descartada ou trocada: esquece a receita que ainda não saiu. */
function cancelarReceitaBlefaritePendente() {
  _pararContagemReceita();
  _receitaCompletaDesde = 0;
  _receitaFalhou = false;
  _receitaBlefaritePendente = null;
  _receitaBlefariteGeracao++;
  _esconderReceitaBlefarite();
}

/** Pausa de dilatação: a receita não sai sozinha, mas continua à mão no painel. */
function pausarReceitaBlefarite() {
  _pararContagemReceita();
  if (_receitaBlefaritePendente) {
    _mostrarReceitaBlefarite('Não saiu, por causa da pausa para dilatar. Antes de imprimir, confira se a ficha aberta é a deste paciente.');
  }
}

/** Insere e imprime a receita pendente. Se falhar, ela continua à mão no painel. */
function _executarReceitaBlefaritePendente(origem) {
  _pararContagemReceita();
  if (!_receitaBlefaritePendente) return false;
  const variante = _receitaBlefaritePendente;
  const geracao = _receitaBlefariteGeracao;
  _receitaBlefaritePendente = null;
  _esconderReceitaBlefarite();
  SessionFlags.receitaBlefariteInjetada = true;
  // A do olho irritado conta como 'simples': colírio ou gel ditos depois geram o aviso.
  const olhoIrritado = variante === 'olho_irritado';
  SessionFlags.receitaOlhoIrritadoInjetada = olhoIrritado;
  SessionFlags.receitaBlefariteVariante = olhoIrritado ? 'simples' : variante;
  console.log(`[Hook] Receita disparada (${origem}) — variante: ${variante}`);
  let r;
  try { r = olhoIrritado ? injectReceitaOlhoIrritadoDirect() : injectReceitaBlefariteDirect(variante); } catch (e) { r = false; }
  const conferir = (ok) => {
    if (ok !== false || geracao !== _receitaBlefariteGeracao) return;
    SessionFlags.receitaBlefariteInjetada = false;
    SessionFlags.receitaOlhoIrritadoInjetada = false;
    _receitaFalhou = true;
    _receitaBlefaritePendente = variante;
    _mostrarReceitaBlefarite('Não entrou no SHOSP.', 'Tentar de novo');
  };
  if (r && typeof r.then === 'function') r.then(conferir, () => conferir(false));
  else conferir(r);
  return true;
}

/** Botão "Imprimir agora": usa tudo o que foi ouvido até o clique. */
function imprimirReceitaBlefariteAgora() {
  if (!_receitaBlefaritePendente) return false;
  const fala = typeof recognizedText === 'string' ? recognizedText : '';
  _receitaBlefaritePendente = _varianteDaFala(fala) || _receitaBlefaritePendente;
  return _executarReceitaBlefaritePendente('botão');
}

/** Orientação ouvida: deixa a receita pronta, ou atualiza a que já estava. */
function _armarReceitaBlefarite(text) {
  const v = _varianteDaFala(text);
  _acompanharDescricao(text, v);
  if (!v || v === _receitaBlefaritePendente) return;
  console.log(`[Hook] Tratamento da blefarite ${_receitaBlefaritePendente ? `mudou: ${_receitaBlefaritePendente} → ${v}` : `detectado — variante ${v}`}; a receita sai quando a descrição terminar | trecho: "${_trechoTratamentoBlefarite(text)}"`);
  _receitaBlefaritePendente = v;
  _mostrarReceitaBlefarite('Sai assim que você terminar de descrever o tratamento.');
}

function _pararContagemReceita() {
  if (_receitaTimer) clearTimeout(_receitaTimer);
  _receitaTimer = null;
  _receitaSituacao = '';
}

/** Conta o tempo desde a última palavra de tratamento; esgotado, a descrição terminou. */
function _acompanharDescricao(text, v) {
  _receitaFala = text;
  if (!v || _receitaFalhou || SessionFlags.dilatacaoDetectada) { _pararContagemReceita(); return; }
  const d = ClinicalTriggers.situacaoDescricaoTratamento(text);
  const completa = /^colirio/.test(v);
  if (!completa) _receitaCompletaDesde = 0;
  else if (!_receitaCompletaDesde) _receitaCompletaDesde = Date.now();
  const situacao = [v, d.ouvido, d.fechou, d.colirioIndefinido].join('|');
  if (situacao === _receitaSituacao) return;
  _pararContagemReceita();
  _receitaSituacao = situacao;
  // Citou um colírio e ainda não disse qual: sem isso não se sabe a receita.
  if (!completa && d.colirioIndefinido) return;
  let espera = completa || d.fechou ? RECEITA_ESPERA_COMPLETA_MS : RECEITA_ESPERA_SEM_FECHO_MS;
  if (completa) espera = Math.max(0, Math.min(espera, _receitaCompletaDesde + RECEITA_TETO_COMPLETA_MS - Date.now()));
  _receitaTimer = setTimeout(() => {
    _receitaTimer = null;
    if (!isRecording || SessionFlags.receitaBlefariteInjetada || SessionFlags.dilatacaoDetectada) return;
    const atual = _varianteDaFala(_receitaFala);
    if (!atual) return;
    _receitaBlefaritePendente = atual;
    _executarReceitaBlefaritePendente('fim da descrição');
  }, espera);
}

/**
 * A receita já saiu e a fala seguinte mudou a orientação. Não insere nem
 * imprime de novo: avisa, uma vez, para o médico conferir a receita antes de entregar.
 */
function _avisarReceitaBlefariteMudou(varianteNova) {
  const antes = SessionFlags.receitaBlefariteVariante;
  const nova = _varianteReceitaBlefarite(varianteNova);
  if (!antes || antes === nova) return false;
  const faltas = [];
  if (/^colirio/.test(nova) && !/^colirio/.test(antes)) faltas.push('saiu SEM o colírio de antibiótico + corticoide');
  if (/_gel$/.test(nova) && !/_gel$/.test(antes)) faltas.push('saiu com XAMPU, e você falou em gel');
  if (/^higiene/.test(antes) && !/^higiene/.test(nova)) faltas.push('saiu SEM a compressa');
  if (!faltas.length) return false;
  SessionFlags.receitaBlefariteAvisada = true;
  const msg = `Confira a receita antes de entregar: ${faltas.join('; ')}.`;
  console.warn(`[ReceitaBlefarite] Orientação mudou depois da receita (${antes} → ${nova}). ${msg}`);
  if (typeof showReceitaConferirAviso === 'function') showReceitaConferirAviso(msg);
  return true;
}

/** Falou de higiene ou compressa e nenhuma receita foi reconhecida: guarda o trecho no console. */
function _registrarTratamentoSemReceita(text) {
  const t = normalizeText(typeof text === 'string' ? text : '');
  const i = t.search(/compress|xampu|shampoo|gel de higiene|higiene palpebr|espuma/);
  if (i >= 0) console.log(`[Hook] Tratamento citado, receita não reconhecida | trecho: "${t.slice(Math.max(0, i - 300), i + 500)}"`);
}

/**
 * Fim da consulta: decide a receita pela fala inteira e a insere. Também vale para a
 * orientação dita junto da despedida, quando os gatilhos já não rodam.
 */
function flushReceitaBlefaritePendente(textoFinal) {
  _pararContagemReceita();
  const v = _varianteDaFala(textoFinal);
  if (!v) _registrarTratamentoSemReceita(textoFinal);
  if (SessionFlags.receitaBlefariteInjetada) {
    const nova = v || (SessionFlags.receitaOlhoIrritadoInjetada && _associacaoDepoisDoOlhoIrritado(textoFinal) ? 'colirio' : null);
    if (nova && !SessionFlags.receitaBlefariteAvisada) _avisarReceitaBlefariteMudou(nova);
    return false;
  }
  if (SessionFlags.dilatacaoDetectada) return false;
  if (!v && _receitaBlefaritePendente === 'olho_irritado') {
    if (_associacaoDepoisDoOlhoIrritado(textoFinal)) {
      _mostrarReceitaBlefarite('Não saiu: você falou desse colírio, e este modelo não o contém.', 'Imprimir assim mesmo');
      return false;
    }
    return _executarReceitaBlefaritePendente('fim da consulta');
  }
  if (!v && _receitaBlefaritePendente) {
    _mostrarReceitaBlefarite('Não saiu: a fala final deixou dúvida sobre o tratamento.');
    return false;
  }
  _receitaBlefaritePendente = v;
  return _executarReceitaBlefaritePendente('fim da consulta');
}

const VOICE_HOOKS = [

  // ── FLAGS DE CRISTALINO ──────────────────────────────────────────────────
  // Prioridade 1–3: verificadas primeiro para que a lente dinâmica
  // (getBiomicroscopiaComLente) esteja correta quando a injeção disparar.

  {
    id: 'catarata',
    type: 'flag',
    priority: 1,
    commands: CATARATA_COMMANDS,
    guard: (s) => s.catarataDetectada,
    onMatch: (text, s) => {
      s.catarataDetectada = true;
      const t = text.toLowerCase();
      if (/incipiente/.test(t)) s.catarataGrau = 'incipiente';
      else if (/inicial/.test(t)) s.catarataGrau = 'inicial';
      else if (/moderada/.test(t)) s.catarataGrau = 'moderada';
      else if (/avan[çc]ad[ao]|madura/.test(t)) s.catarataGrau = 'avançada';
      console.log('[Hook] Flag: catarata detectada', s.catarataGrau || '(grau não especificado)');
      return {
        statusMessage: `Catarata detectada!${s.catarataGrau ? ' (' + s.catarataGrau + ')' : ''}`,
        statusColor: '#eab308',
      };
    },
  },

  {
    id: 'lio',
    type: 'flag',
    priority: 2,
    commands: LIO_COMMANDS,
    guard: (s) => s.lioDetectada,
    onMatch: (text, s) => {
      // Veto do TIPO da cirurgia (caso real 2026-09-02): "operou o olho"/"operei os
      // olhos" são formas genéricas da lista — não dizem de QUÊ. A paciente daquela
      // consulta tinha sido operada de PTERÍGIO nos dois olhos, e a lente inferida
      // daí escreveria pseudofacia em olho fácico (e apagaria a presbiopia dela pelo
      // veto de pseudofacia bilateral). Quando a fala nomeia outra cirurgia e não
      // cita catarata/lente, a lente não pode ser inferida.
      if (typeof cirurgiaNomeadaNaoCatarata === 'function' && cirurgiaNomeadaNaoCatarata(text)) {
        console.log('[Hook] LIO NÃO marcada — a fala nomeia outra cirurgia (não catarata)');
        return null;
      }
      s.lioDetectada = true;
      console.log('[Hook] Flag: LIO detectada');
      return { statusMessage: 'LIO detectada!', statusColor: '#eab308' };
    },
  },

  {
    id: 'opacidade_capsula',
    type: 'flag',
    priority: 3,
    commands: OPACIDADE_CAPSULA_COMMANDS,
    // Bloqueia se já detectado OU se médico confirmou lente limpa (lenteLimpa é override definitivo)
    guard: (s) => s.opacidadeCapsulaDetectada || s.lenteLimpaDetectada,
    onMatch: (text, s) => {
      s.opacidadeCapsulaDetectada = true;
      console.log('[Hook] Flag: opacidade de cápsula detectada');
      return { statusMessage: 'Opacidade de cápsula detectada!', statusColor: '#eab308' };
    },
  },

  {
    id: 'lente_limpa',
    type: 'flag',
    priority: 4,
    commands: LENTE_LIMPA_COMMANDS,
    guard: (s) => s.lenteLimpaDetectada,
    onMatch: (text, s) => {
      s.lenteLimpaDetectada = true;
      s.lioDetectada = true;
      s.opacidadeCapsulaDetectada = false;
      console.log('[Hook] Flag: lente limpa — opacidade de cápsula descartada');
      return { statusMessage: 'Lente limpa! Sem opacidade de cápsula.', statusColor: '#16a34a' };
    },
  },

  // ── INJEÇÕES COM BLOQUEIO MÚTUO ──────────────────────────────────────────

  {
    id: 'blefarite',
    type: 'inject',
    priority: 10,
    commands: EXAME_BLEFARITE_COMMANDS,
    guard: (s) => s.blefariteInjetada || s.examesNormaisInjetados || s.dilatacaoDetectada,
    // Thunk: injectBlefariteDirect só existe após sidepanel-injection.js carregar
    inject: () => injectBlefariteDirect(),
    onMatch: (text, s) => {
      s.blefariteInjetada = true;
      s.examesNormaisInjetados = true;
      s.fundoscopiaDetectada = true;
      s.lastTriggerTime = Date.now();
      return { statusMessage: 'Blefarite detectada! Injetando...', statusColor: '#eab308' };
    },
  },

  {
    id: 'exames_normais',
    type: 'inject',
    priority: 11,
    commands: EXAMES_NORMAIS_COMMANDS,
    // "vamos ver se os exames estão normais" é intenção, não resultado.
    bloqueiaCondicional: true,
    guard: (s) => s.examesNormaisInjetados || s.dilatacaoDetectada,
    inject: () => injectExamesNormaisDirect(),
    onMatch: (text, s) => {
      s.examesNormaisInjetados = true;
      // O que decide se o FUNDO entra é o ESCOPO da declaração, não a palavra
      // "fundo" estar presente. A lista tem frases de escopo global ("exames
      // estão todos normais", "seus olhos estão normais", "sem nenhuma
      // alteração") e frases restritas ao segmento anterior ("biomicroscopia
      // sem alterações") — só as segundas devem suprimir a fundoscopia.
      // Antes, exigir o token "fundo" fazia toda declaração global cair no ramo
      // restrito: a mesma classe de falha do log 2026-08-05 (o médico declarou
      // os exames normais e o campo de fundoscopia ficou vazio), agravada aqui
      // porque `examesNormaisInjetados` faz o injectAll pular o bloco de exames
      // depois — ninguém corrige a omissão.
      const _soAnterior =
        (text.includes('biomicroscopia') || text.includes('segmento anterior')) &&
        !text.includes('fundo') && !text.includes('fundoscop');
      s.fundoscopiaDetectada = !_soAnterior;
      s.lastTriggerTime = Date.now();
      return {
        statusMessage: s.fundoscopiaDetectada
          ? 'Exames normais! Injetando bio + fundo...'
          : 'Biomicroscopia normal! Injetando...',
        statusColor: '#16a34a',
      };
    },
  },

  // ── INJEÇÕES INDEPENDENTES ───────────────────────────────────────────────

  {
    id: 'olho_irritado',
    // Tipo 'flag': só deixa a receita pronta; sai no fim da consulta ou no botão.
    type: 'flag',
    priority: 20,
    commands: OLHO_IRRITADO_COMMANDS,
    // Mesma receita do tratamento da blefarite: um só disparo por consulta.
    guard: (s) => s.receitaBlefariteInjetada || !!_receitaBlefaritePendente,
    onMatch: () => { _armarReceitaOlhoIrritado(); return null; },
  },

  {
    id: 'receita_oculos',
    type: 'inject',
    priority: 21,
    commands: RECEITA_OCULOS_COMMANDS,
    // Regra flexível (verbos, palavras soltas no meio, erros de voz de
    // "oculos", forma curta "vou fazer sua receita" com contexto refrativo).
    matcher: (src) => ClinicalTriggers.matchReceitaOculosFlex(src),
    // Frase que já tentou (e falhou) não conta de novo: só uma frase nova.
    minOffset: (s) => s.receitaOculosOffset,
    bloqueiaCondicional: true,
    guard: (s) => s.receitaOculosInjetada || s.dilatacaoDetectada,
    // Se a cópia falhar (refração vazia, SHOSP sem resposta, F5 pendente), o
    // gatilho volta a ficar disponível: basta repetir a frase. Antes, a falha
    // gastava a única chance da consulta.
    inject: (text) => _comRetentativaReceitaOculos(injectReceitaOculosDirect(text)),
    onMatch: (text, s, matchedCmd) => {
      s.receitaOculosInjetada = true;
      s.receitaOculosOffset = typeof text === 'string' ? text.length : 0;
      s.lastTriggerTime = Date.now();
      console.log(`[Hook] Receita de óculos disparada — cmd: "${matchedCmd || '?'}"`);
      return { statusMessage: 'Receita de óculos! Copiando refração...', statusColor: '#16a34a' };
    },
  },

  {
    // Tratamento da blefarite pelas orientações dadas (compressa + xampu/gel; com
    // colírio 3x/dia ou antibiótico + corticoide → modelo com colírio). Tipo 'flag':
    // só deixa a receita pronta; ela sai em _acompanharDescricao (fim da descrição),
    // no botão ou no fim da consulta. Um só disparo por consulta, compartilhado com o olho irritado.
    id: 'tratamento_blefarite',
    type: 'flag',
    priority: 22,
    commands: [],
    matcher: (src) => ClinicalTriggers.detectaTratamentoBlefariteNaFala(src),
    guard: (s) => s.receitaBlefariteInjetada,
    onMatch: (text, _s, _cmd, atual) => { _armarReceitaBlefarite(atual || text); return null; },
  },

  {
    // Conferência depois da receita da blefarite: se a mesma orientação passou a
    // pedir outro modelo (colírio, gel ou compressa ditos tarde), só avisa.
    id: 'tratamento_blefarite_conferencia',
    type: 'flag',
    priority: 23,
    commands: [],
    matcher: (src) => ClinicalTriggers.detectaTratamentoBlefariteNaFala(src),
    guard: (s) => !s.receitaBlefariteInjetada || s.receitaBlefariteAvisada,
    onMatch: (text) => { _avisarReceitaBlefariteMudou(_varianteDaFala(text)); return null; },
  },

  {
    // Declaração de comparecimento: o médico diz "vou fazer sua declaração" ou
    // "vou fazer seu atestado" (2026-12-23; antes valia a resposta do paciente)
    // → insere o atestado padrão de comparecimento da MANHÃ ou da TARDE
    // (relógio da máquina, corte ATESTADO_COMPARECIMENTO_CORTE_HORA) na aba
    // Atestados e imprime. Um só disparo por consulta; se falhar, repetir a frase.
    id: 'declaracao_comparecimento',
    type: 'inject',
    priority: 23,
    commands: [],
    matcher: (src) => ClinicalTriggers.detectaPedidoDeclaracaoComparecimento(src),
    // Lê também o texto provisório: costuma ser a última frase, e o
    // encerramento ancorado para a gravação antes de ela virar final.
    incluiInterim: true,
    // Só "não" colado ao verbo nega; o "não" de uma resposta anterior não.
    negacaoSoImediata: true,
    // Avaliado mesmo quando outro inject dispara na mesma fala (antes do stop).
    sempreAvaliar: true,
    minOffset: (s) => s.atestadoComparecimentoOffset,
    // "se precisar, vou fazer..." não é intenção firme.
    bloqueiaCondicional: true,
    guard: (s) => s.atestadoComparecimentoInjetado,
    inject: () => _comRetentativaAtestadoComparecimento(injectAtestadoComparecimentoDirect()),
    onMatch: (text, s, _cmd, atual) => {
      s.atestadoComparecimentoInjetado = true;
      // A frase pode ainda estar no texto provisório: consome até o fim dele.
      s.atestadoComparecimentoOffset = Math.max(
        typeof text === 'string' ? text.length : 0,
        typeof atual === 'string' ? atual.length : 0);
      s.lastTriggerTime = Date.now();
      console.log('[Hook] Médico disse que vai fazer a declaração — inserindo atestado padrão');
      return { statusMessage: 'Declaração de comparecimento! Inserindo atestado...', statusColor: '#16a34a' };
    },
  },

  // ── STOP COM COOLDOWN ────────────────────────────────────────────────────

  {
    id: 'dilatacao',
    type: 'stop',
    priority: 50,
    commands: DILATACAO_COMMANDS,
    combos: DILATACAO_COMBOS,
    cooldown: 0,
    stopDelay: 800,
    // Guard de encerramento: se uma despedida já foi detectada na sessão, a
    // consulta está em fim/encerrada — um "vamos dilatar" agora provavelmente
    // se refere a outra pessoa (acompanhante/próximo paciente), não ao paciente
    // atual. Não sequestrar a consulta encerrada com uma pausa de dilatação.
    // fase2DilatacaoAtiva: esta sessão é o RETORNO de uma dilatação. NÃO
    // suprimimos mais o hook por completo (isso matava a pausa quando a
    // gravação seguinte era um PACIENTE DIFERENTE, e não o retorno — caso real
    // 2026-07-17, dois irmãos em sequência). Em vez de bloquear, restringimos o
    // match à CAUDA da fala (fase2TailOnly) — narração retrospectiva espalhada
    // pelo transcript ("já dilatou", "pinguei o colírio para dilatar") não
    // conta; só um comando dito agora, no fim, dispara. Espelha o slice(-300)
    // dos fallbacks onstop/pós-Gemini e a regra dos combos.
    guard: (s) => s.dilatacaoDetectada || s.despedidaNaSessao,
    multiSource: true,
    fase2TailOnly: true,
    // Negação pela ligação com o verbo (a mesma dos fallbacks), também nos
    // combos: "não precisa dilatar a pupila" não pausa.
    negacaoPorVerbo: true,
    onMatch: (text, s) => {
      s.dilatacaoDetectada = true;
      console.log('[Hook] DILATAÇÃO detectada — stop agendado (pausa, não fim de consulta)');
      return {
        statusMessage: 'Dilatação! Pausando — aguardando retorno do paciente...',
        statusColor: '#3b82f6',
      };
    },
  },

  // ── STOP GLOBAL ──────────────────────────────────────────────────────────

  {
    id: 'stop_forcado',
    type: 'stop',
    priority: 98,
    commands: STOP_FORCAR_COMMANDS,
    cooldown: 0,
    stopDelay: 500,
    multiSource: true,
    // SEM requireCaptura: ordem explícita do médico à extensão ("encerrar
    // consulta") ignora o gate de captura — válvula de escape por voz quando
    // o gate bloqueia indevidamente (fraseado de conduta fora dos marcadores).
    guard: (s) => s.consultaEncerradaDetectada,
    onMatch: (text, s) => {
      s.consultaEncerradaDetectada = true;
      console.log('[Hook] STOP forçado por comando explícito — gate de captura ignorado');
      return { statusMessage: 'Encerramento por comando! Parando...', statusColor: '#16a34a' };
    },
  },

  {
    id: 'stop',
    type: 'stop',
    priority: 99,
    commands: STOP_COMMANDS,
    // "passa ai na recepcao", "pega os papeis la no balcao"...
    matcher: (src) => ClinicalTriggers.matchDespedidaRecepcao(src),
    cooldown: 0,
    stopDelay: 500,
    // Fix A4: multiSource=true para verificar normalizedFinal (consultas longas) E
    // normalizedCurrent (detecção em interim). A checagem de negação em _hookMatches
    // previne falsos positivos; o guard bloqueia re-disparo após primeira detecção.
    multiSource: true,
    requireCaptura: true,
    guard: (s) => s.consultaEncerradaDetectada,
    onMatch: (text, s) => {
      s.consultaEncerradaDetectada = true;
      console.log('[Hook] STOP detectado');
      return { statusMessage: 'Comando detectado! Parando...', statusColor: '#16a34a' };
    },
  },

  {
    id: 'stop_ancorado',
    type: 'stop',
    priority: 99,
    commands: STOP_COMMANDS_ANCORADOS,
    cooldown: 0,
    // Frases de encerramento que também são ditado de conduta ("pode trocar os
    // oculos", "retorno em seis meses") ou entrega de documento ("declaracao de
    // comparecimento"). Na lista forte elas paravam a gravação NO MEIO da
    // consulta: o próprio texto satisfaz o gate de captura. endAnchored: só
    // valem como despedida quando são a ÚLTIMA coisa dita — se a fala
    // continuar, o stop é cancelado (mesma mecânica dos STOP curtos).
    endAnchored: true,
    // "precisa de declaracao de comparecimento?" é PERGUNTA: espera a resposta
    // do paciente (gatilho do atestado de comparecimento, 2026-12-15). Só a
    // frase sem verbo de pergunta ("aqui sua declaracao de comparecimento")
    // continua valendo como despedida.
    ignorarFim: (src, idx) => ClinicalTriggers.ehPerguntaDeclaracaoComparecimento(src, idx),
    stopDelay: 2000,
    requireCaptura: true,
    guard: (s) => s.consultaEncerradaDetectada,
    onMatch: (text, s) => {
      s.consultaEncerradaDetectada = true;
      console.log('[Hook] STOP ancorado detectado (aguardando confirmação por silêncio)');
      return { statusMessage: 'Encerramento detectado! Parando em 2s — fale para cancelar', statusColor: '#16a34a' };
    },
    onCancel: (s) => {
      s.consultaEncerradaDetectada = false;
    },
  },

  {
    id: 'stop_curto',
    type: 'stop',
    priority: 99,
    commands: STOP_COMMANDS_CURTOS,
    cooldown: 0,
    // endAnchored: frases curtas/ambíguas ("tá bom então", "tchau") só casam
    // quando estão no FIM da fala atual. stopDelay maior dá tempo de o runner
    // CANCELAR o stop (via onCancel) se a fala continuar — ex: "tá bom então
    // vamos medir a pressão" não encerra a consulta.
    endAnchored: true,
    stopDelay: 2000,
    requireCaptura: true,
    guard: (s) => s.consultaEncerradaDetectada,
    onMatch: (text, s) => {
      s.consultaEncerradaDetectada = true;
      console.log('[Hook] STOP curto detectado (aguardando confirmação por silêncio)');
      return { statusMessage: 'Despedida detectada! Parando em 2s — fale para cancelar', statusColor: '#16a34a' };
    },
    onCancel: (s) => {
      s.consultaEncerradaDetectada = false;
    },
  },

  {
    // "muito obrigado viu", "ta bom obrigado": só encerra depois do tratamento ou da
    // conduta e com 12 s sem mais nenhuma fala; qualquer palavra nova cancela.
    id: 'stop_agradecimento',
    type: 'stop',
    priority: 99,
    commands: STOP_AGRADECIMENTO_COMMANDS,
    cooldown: 0,
    endAnchored: true,
    minSessionMs: 60000,
    stopDelay: 12000,
    // Agradecimento não é despedida: sem captura, não avisa nem gasta a válvula de escape.
    ignorarFim: (src) => !ClinicalTriggers.checkCondutaTratamentoCaptados(src).ok,
    guard: (s) => s.consultaEncerradaDetectada,
    onMatch: (text, s) => {
      s.consultaEncerradaDetectada = true;
      console.log('[Hook] STOP agradecimento detectado (aguardando 12 s de silêncio)');
      return { statusMessage: 'Parece o fim da consulta. Parando em 12s — fale para cancelar', statusColor: '#16a34a' };
    },
    onCancel: (s) => {
      s.consultaEncerradaDetectada = false;
    },
  },

  {
    id: 'stop_saudacao',
    type: 'stop',
    priority: 99,
    commands: STOP_SAUDACAO_COMMANDS,
    cooldown: 0,
    // "bom dia"/"boa tarde"/"boa noite" também são saudação de ABERTURA.
    // Dupla proteção: endAnchored (só casa no fim da fala, com cancelamento
    // se a fala continuar) + minSessionMs (ignorado nos primeiros 30s da
    // gravação, janela em que a saudação é abertura, não despedida).
    // O lastIndexOf já garante que só a ÚLTIMA ocorrência de "bom dia"
    // no transcript é testada — a de abertura fica no início e não é o fim.
    // minSessionMs=30s é suficiente: saudação de abertura ocorre em t<5s;
    // qualquer despedida real ocorre depois de 30s de consulta.
    // Caso real 2026-06-12: "tá ok, bom dia" encerrou a consulta e nenhum
    // gatilho disparou — médico precisou parar manualmente.
    // endAnchorSlack=5 (padrão=10): fillers legítimos após despedida têm ≤5
    // chars ("né", "viu", "hein"). Janela menor evita falso positivo com
    // palavras clínicas curtas como "perto" (6 chars) em contexto de refração
    // ("boa noite perto" = teste de visão noturna para perto).
    endAnchored: true,
    endAnchorSlack: 5,
    minSessionMs: 30000,
    stopDelay: 2000,
    requireCaptura: true,
    guard: (s) => s.consultaEncerradaDetectada,
    onMatch: (text, s) => {
      s.consultaEncerradaDetectada = true;
      console.log('[Hook] STOP saudação-despedida detectado (aguardando confirmação por silêncio)');
      return { statusMessage: 'Despedida detectada! Parando em 2s — fale para cancelar', statusColor: '#16a34a' };
    },
    onCancel: (s) => {
      s.consultaEncerradaDetectada = false;
    },
  },

];
