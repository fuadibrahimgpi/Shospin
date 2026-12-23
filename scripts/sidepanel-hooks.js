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

// Janela fixa de espera para o médico ditar eventual colírio após a orientação (ms).
const BLEF_TRAT_ESPERA_MS = 12000;
let _receitaBlefariteTimer = null;
let _receitaBlefaritePendente = null; // { variante: 'simples'|'colirio'|'higiene' (+ '_gel'), fimDoTexto: number }

/** Variante conhecida da receita da blefarite; qualquer outra vira 'simples'. */
function _varianteReceitaBlefarite(v) {
  return /^(?:simples|colirio|higiene)(?:_gel)?$/.test(v || '') ? v : 'simples';
}

/** Trecho da fala (já corrigida) em volta da orientação que valeu, para o log. */
function _trechoTratamentoBlefarite(text) {
  try {
    if (typeof text !== 'string' || !text ||
        typeof ClinicalTriggers === 'undefined' ||
        typeof ClinicalTriggers.detectaTratamentoBlefariteNaFala !== 'function') return '';
    const minOff = (SessionFlags && SessionFlags.receitaBlefariteOffset) || 0;
    const achado = (ClinicalTriggers.detectaTratamentoBlefariteNaFala(text) || []).find(h => h && h.idx >= minOff);
    if (!achado) return '';
    const base = typeof ClinicalTriggers.corrigirCompressaVoz === 'function' && typeof normalizeText === 'function'
      ? ClinicalTriggers.corrigirCompressaVoz(normalizeText(text)) : text;
    return base.slice(Math.max(0, achado.idx - 120), achado.idx + 200);
  } catch (_e) {
    return '';
  }
}

/** Cancela qualquer espera pendente da receita da blefarite. */
function cancelarReceitaBlefaritePendente() {
  if (_receitaBlefariteTimer) {
    clearTimeout(_receitaBlefariteTimer);
    _receitaBlefariteTimer = null;
  }
  _receitaBlefaritePendente = null;
}

/** Executa a inserção da receita pendente da blefarite (por timer ou no encerramento). */
function _executarReceitaBlefaritePendente(origem) {
  if (!_receitaBlefaritePendente) return false;
  const { variante, fimDoTexto } = _receitaBlefaritePendente;
  _receitaBlefaritePendente = null;
  if (SessionFlags.receitaBlefariteInjetada || SessionFlags.receitaOlhoIrritadoInjetada || SessionFlags.dilatacaoDetectada) {
    return false;
  }
  SessionFlags.receitaBlefariteInjetada = true;
  SessionFlags.receitaBlefariteOffset = fimDoTexto;
  SessionFlags.receitaBlefariteVariante = variante;
  console.log(`[Hook] Tratamento da blefarite disparado${origem ? ' (' + origem + ')' : ''} — variante: ${variante}`);
  if (isRecording && typeof statusText !== 'undefined' && statusText) {
    statusText.textContent = /^colirio/.test(variante)
      ? 'Blefarite! Inserindo receita com colírio...'
      : /^higiene/.test(variante)
        ? 'Higiene + lubrificante! Inserindo receita...'
        : 'Blefarite! Inserindo receita...';
    statusText.style.color = '#eab308';
  }
  let r;
  try { r = injectReceitaBlefariteDirect(variante); } catch (e) { r = false; }
  const liberar = (ok) => {
    if (ok === false) {
      SessionFlags.receitaBlefariteInjetada = false;
      console.log('[Hook] Receita da blefarite não inserida — repita a orientação para tentar de novo.');
    }
    return ok;
  };
  if (r && typeof r.then === 'function') r.then(liberar, () => liberar(false));
  else liberar(r);
  return true;
}

/**
 * Arma a inserção da receita da blefarite com prazo fixo de BLEF_TRAT_ESPERA_MS.
 * Falas subsequentes NÃO reiniciam o cronômetro — apenas atualizam a variante
 * (caso o médico dite colírio dentro da janela).
 */
function _armarReceitaBlefarite(text, variante) {
  const fimDoTexto = typeof text === 'string' ? text.length : 0;
  const v = _varianteReceitaBlefarite(variante);
  if (_receitaBlefariteTimer) {
    if (_receitaBlefaritePendente) {
      if (_receitaBlefaritePendente.variante !== v) {
        console.log(`[Hook] Tratamento da blefarite: variante ${_receitaBlefaritePendente.variante} → ${v} | trecho: "${_trechoTratamentoBlefarite(text)}"`);
      }
      _receitaBlefaritePendente.variante = v;
      _receitaBlefaritePendente.fimDoTexto = Math.max(_receitaBlefaritePendente.fimDoTexto, fimDoTexto);
    }
    return;
  }
  _receitaBlefaritePendente = { variante: v, fimDoTexto };
  // O log [Speech] corta a fala em 120 caracteres; aqui vai o trecho que valeu,
  // para conferir depois por que a variante foi essa (log 2026-12-15).
  console.log(`[Hook] Tratamento da blefarite detectado — variante ${v}, receita armada (aguardando ${BLEF_TRAT_ESPERA_MS / 1000}s para eventual colírio) | trecho: "${_trechoTratamentoBlefarite(text)}"`);
  _receitaBlefariteTimer = setTimeout(() => {
    _receitaBlefariteTimer = null;
    // Se a gravação já parou, NÃO descarta _receitaBlefaritePendente:
    // mediaRecorder.onstop chama flushReceitaBlefaritePendente (ou cancelar em dilatação/descarte).
    if (!isRecording) return;
    _executarReceitaBlefaritePendente();
  }, BLEF_TRAT_ESPERA_MS);
}

/**
 * A receita já saiu e a fala seguinte mudou a orientação (caso real 2026-12-22:
 * colírio dito 6s depois da impressão). Não insere nem imprime de novo: avisa,
 * uma vez, para o médico conferir a receita antes de entregar.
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

/**
 * Se a consulta encerrou antes do fim da janela de espera, insere a receita
 * pendente no ato do encerramento (reavaliando o texto final caso o colírio
 * tenha entrado nos últimos instantes).
 */
function flushReceitaBlefaritePendente(textoFinal) {
  if (!_receitaBlefaritePendente) {
    // Receita já saiu: a última fala pode ter mudado a orientação.
    if (SessionFlags.receitaBlefariteInjetada && !SessionFlags.receitaBlefariteAvisada && typeof textoFinal === 'string') {
      try {
        const h = (ClinicalTriggers.detectaTratamentoBlefariteNaFala(textoFinal) || [])[0];
        if (h) _avisarReceitaBlefariteMudou(h.label);
      } catch (_e) { /* só aviso */ }
    }
    return false;
  }
  if (_receitaBlefariteTimer) {
    clearTimeout(_receitaBlefariteTimer);
    _receitaBlefariteTimer = null;
  }
  if (SessionFlags.receitaBlefariteInjetada || SessionFlags.receitaOlhoIrritadoInjetada || SessionFlags.dilatacaoDetectada) {
    _receitaBlefaritePendente = null;
    return false;
  }
  if (typeof textoFinal === 'string' && textoFinal &&
      typeof ClinicalTriggers !== 'undefined' &&
      typeof ClinicalTriggers.detectaTratamentoBlefariteNaFala === 'function') {
    const minOff = SessionFlags.receitaBlefariteOffset || 0;
    let achados = [];
    try { achados = ClinicalTriggers.detectaTratamentoBlefariteNaFala(textoFinal) || []; } catch (_e) { achados = []; }
    const valido = achados.find(h => h && typeof h.idx === 'number' && h.idx >= minOff);
    if (valido) {
      _receitaBlefaritePendente.variante = _varianteReceitaBlefarite(valido.label);
      const normLen = typeof normalizeText === 'function' ? normalizeText(textoFinal).length : textoFinal.length;
      _receitaBlefaritePendente.fimDoTexto = Math.max(_receitaBlefaritePendente.fimDoTexto, normLen);
    }
  }
  return _executarReceitaBlefaritePendente('no encerramento');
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
    type: 'inject',
    priority: 20,
    commands: OLHO_IRRITADO_COMMANDS,
    // Mesma receita do tratamento da blefarite: um só disparo por consulta.
    guard: (s) => s.receitaOlhoIrritadoInjetada || s.receitaBlefariteInjetada,
    inject: () => injectReceitaOlhoIrritadoDirect(),
    onMatch: (text, s) => {
      s.receitaOlhoIrritadoInjetada = true;
      s.lastTriggerTime = Date.now();
      return { statusMessage: 'Olho irritado! Injetando receita...', statusColor: '#dc2626' };
    },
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
    // Tratamento da blefarite pelas orientações dadas (compressa + xampu/
    // higiene; com colírio 3x/dia ou antibiótico + corticoide → modelo com
    // colírio). Tipo 'flag': arma uma janela fixa de BLEF_TRAT_ESPERA_MS sem
    // reiniciar por conversa paralela; falas dentro do prazo apenas atualizam
    // a variante (simples/colirio) e, se a gravação encerrar antes do prazo,
    // flushReceitaBlefaritePendente insere no onstop (fora de dilatação). Um só
    // disparo por consulta, compartilhado com o olho irritado. Se falhar, uma
    // orientação NOVA (depois de receitaBlefariteOffset) tenta de novo.
    id: 'tratamento_blefarite',
    type: 'flag',
    priority: 22,
    commands: [],
    matcher: (src) => ClinicalTriggers.detectaTratamentoBlefariteNaFala(src),
    minOffset: (s) => s.receitaBlefariteOffset,
    guard: (s) => s.receitaBlefariteInjetada || s.receitaOlhoIrritadoInjetada,
    onMatch: (text, s, variante) => {
      _armarReceitaBlefarite(text, _varianteReceitaBlefarite(variante));
      return null;
    },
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
    onMatch: (_text, _s, variante) => { _avisarReceitaBlefariteMudou(variante); return null; },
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
