/**
 * ============================================================================
 * SIDEPANEL — MÓDULO DE INJEÇÃO E ORQUESTRAÇÃO
 * ============================================================================
 * Injeção de dados no SHOSP, limpeza, feedback visual,
 * injeção direta de exames normais/blefarite/receita olho irritado.
 * Depende de: sidepanel-constants.js
 *
 * v4.3 — Correções:
 *   - checkPage: aumentado de 2 para 3 tentativas com delay de 1000ms
 *     (reduz necessidade de re-injeção manual via executeScript)
 *   - injectBlefariteDirect() agora injeta fundoscopia normal junto
 *   - injectAll() blefarite também envia fundoscopia normal
 *   - Bloqueio mútuo entre blefarite e exames normais
 */

// ============================================================================
// UI — RESUMO E VISIBILIDADE
// ============================================================================

function updateDataSummary() {
  const hasAudio = audioData !== null;
  const hasCamera = cameraData !== null;

  if (hasAudio || hasCamera) {
    dataSummary.classList.remove('hidden');
    audioBadge.classList.toggle('hidden', !hasAudio);
    cameraBadge.classList.toggle('hidden', !hasCamera);
    actionButtons.classList.remove('hidden');
  } else {
    dataSummary.classList.add('hidden');
    actionButtons.classList.add('hidden');
  }
}

function hideResults() {
  consultationType.classList.add('hidden');
  // Manter audioFieldsContainer visível se ainda há diagnóstico pendente para busca de CID.
  // O botão Buscar fica inacessível se o container for escondido.
  const hasPendingCid = diagnosticoField?.value?.trim() || diagnosticoRetornoField?.value?.trim();
  if (!hasPendingCid) {
    audioFieldsContainer.classList.add('hidden');
  }
  successMessage.classList.add('hidden');
}

// ============================================================================
// INJEÇÃO PRINCIPAL — ORQUESTRAÇÃO
// ============================================================================

// Início de cadeia: zera os acumuladores por cadeia — CIDs recusados (aviso de
// fim de cadeia) e CIDs já reagendados (limite de uma retentativa por termo).
function _startCidChain() {
  handleSearchCid._failed = [];
  handleSearchCid._requeued = new Set();
}

// Início de cadeia manual (não é recursão).
if (btnSearchCid) {
  btnSearchCid.addEventListener('click', () => { _startCidChain(); handleSearchCid(diagnosticoField); });
}
if (btnSearchCidRetorno) {
  btnSearchCidRetorno.addEventListener('click', () => { _startCidChain(); handleSearchCid(diagnosticoRetornoField); });
}

// Remove CIDs duplicados pelo código (ex: H010 = H01.0) antes de iniciar a cadeia.
// Mapeia termos clínicos em texto puro para o código CID normalizado.
// Impede duplicatas quando a IA emite a mesma patologia em dois formatos:
// ex: "H524 - Presbiopia" e "Presbiopia" → ambos resolvem para "H524".
// Extrai o código CID do formato "H01.0 - Descrição" (grupo 1 = código)
const CID_CODE_PATTERN = /^([A-Z]\d+(?:\.\d+)?)\s*[-–]/;

// Retificação de refração: H52.9 (transtorno de refração NÃO especificado) é
// redundante quando já existe um CID refrativo específico no mesmo diagnóstico —
// H52.0 (hipermetropia), H52.1 (miopia), H52.2 (astigmatismo), H52.3 (anisometropia)
// ou H52.4 (presbiopia). Ocorre quando a entrevista devolve H52.9 e o OCR do ticket
// (ou a própria IA) adiciona os específicos: mantém só os específicos, remove o vago.
function _dropUnspecifiedRefraction(fieldValue) {
  if (!fieldValue) return fieldValue;
  const normCid = s => s.replace(/\./g, '').toUpperCase();
  const lines = fieldValue.split('\n');
  const codes = lines.map(l => {
    const m = l.match(CID_CODE_PATTERN);
    return m ? normCid(m[1]) : null;
  });
  const hasSpecific = codes.some(c => c && /^H52[0-4]$/.test(c));
  if (!hasSpecific) return fieldValue;
  // H527 = "transtorno da refração, não especificado" (o código real; H529 não
  // existe na CID-10 nem no cadastro do SHOSP — verificado em 2026-07-30). H529
  // continua sendo removido porque saída antiga da IA pode trazê-lo.
  return lines.filter((_, i) => codes[i] !== 'H527' && codes[i] !== 'H529').join('\n');
}

const _CLINICAL_TERM_TO_CID = [
  [/presbiop/i,      'H524'],
  [/blefarite/i,     'H010'],
  // H11.0 = pterígio. H11.1 (degenerações e depósitos conjuntivais) é outro sítio e
  // era o que estava aqui — a ficha recebia "degeneração da conjuntiva" no lugar.
  [/pterigio/i,      'H110'],
  [/catarata/i,      'H260'],  // fallback genérico; preferência para código específico se vier com dash
  [/glaucoma/i,      'H409'],
  // H52.x — erros refrativos: gerados pelo OCR (_inferCidRefracao) e frequentemente
  // descritos por texto puro no áudio. Sem este mapeamento, "Miopia" e "H52.1 - Miopia"
  // recebem chaves diferentes e ambos são enviados ao SHOSP → CID duplicado.
  [/miop/i,          'H521'],
  [/astigmat/i,      'H522'],
  [/hipermetrop/i,   'H520'],
  [/anisometrop/i,   'H523'],
];

function _cidKeyFromText(text) {
  const norm = normalizeText(text);
  for (const [re, code] of _CLINICAL_TERM_TO_CID) {
    if (re.test(norm)) return code;
  }
  return null;
}

/**
 * Chave canônica de um termo de CID — base ÚNICA de deduplicação do módulo.
 * "H522 - Astigmatismo OD", "H52.2 - Astigmatismo", "H522" e "Astigmatismo"
 * colapsam todos em "H522" (a IA e o OCR escrevem o mesmo código em formatos
 * diferentes: com ponto, sem ponto, com e sem lateralidade).
 */
function _cidKey(term) {
  const t = (term || '').trim();
  if (!t) return '';
  const m = t.match(CID_CODE_PATTERN);
  if (m) return m[1].replace(/\./g, '').toUpperCase();
  const bare = t.match(/^([A-Za-z]\d+(?:\.\d+)?)$/);
  if (bare) return bare[1].replace(/\./g, '').toUpperCase();
  return _cidKeyFromText(t) || t.toUpperCase();
}

function _deduplicateCidField(field) {
  if (!field || !field.value.trim()) return;
  const terms = field.value.split(/\n|,|;/).map(t => t.trim()).filter(Boolean);
  if (terms.length <= 1) return;
  const seen = new Set();
  const unique = terms.filter(t => {
    const key = _cidKey(t);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (unique.length < terms.length) {
    console.log(`[CID] Deduplicados ${terms.length - unique.length} termo(s) duplicado(s):`, terms.filter(t => !unique.includes(t)));
    field.value = unique.join('\n');
  }
}

/**
 * Espelha `_cidsLancadosNaSessao` no content script (fronteira de paciente).
 *
 * O content script mantém o próprio Set de dedup, mas a fronteira dele era
 * `location.href` — e o SHOSP abre toda ficha na mesma URL, então o Set nunca
 * zerava e passou a suprimir CIDs legítimos do paciente seguinte (log
 * 2026-07-31). Aqui o painel assume a autoridade: `_cidsLancadosNaSessao` já
 * tem a semântica certa (zera em resetSession() a cada gravação nova; semeado
 * com a fase 1 quando há dilatação armada), então basta empurrá-lo antes de
 * cada cadeia. Melhor esforço — falha aqui nunca aborta a busca de CID.
 *
 * Vai para TODAS as abas do SHOSP, não só a escolhida para esta cadeia: o Set
 * vive por aba, e uma aba não-sincronizada guardaria o Set do paciente anterior
 * indefinidamente — se `selectShospTab` a escolhesse numa cadeia seguinte, o bug
 * original voltaria inteiro. A mensagem é idempotente, então mandar para todas
 * não custa nada.
 */
async function _syncCidsLancadosToTabs(tabs) {
  const codes = [..._cidsLancadosNaSessao];
  const acks = await Promise.all(
    tabs.map(t => sendToTab(t.id, { action: 'setInjectedCids', codes }, { silent: true }))
  );
  const ok = acks.filter(a => a?.success).length;
  if (ok > 0) {
    console.log(`[CID] Fronteira de paciente sincronizada em ${ok}/${tabs.length} aba(s) do SHOSP:`, codes);
  }
  if (ok < tabs.length) {
    console.warn(`[CID] ${tabs.length - ok} aba(s) do SHOSP não responderam à sincronização da fronteira ` +
      '— dê F5 nelas. Sem isso, um CID legítimo repetido do paciente anterior pode ser ignorado em silêncio.');
  }
}

/**
 * @param {HTMLElement} field
 * @param {{ _continuation?: boolean }} [opts] `_continuation` marca as chamadas
 *        recursivas (termo seguinte da MESMA cadeia): elas não re-sincronizam a
 *        fronteira de paciente, senão apagariam os códigos que o content script
 *        acabou de registrar nesta mesma cadeia.
 */
async function handleSearchCid(field, opts = {}) {
  // Guard: previne chamadas paralelas (câmera + áudio, botão duplo, etc.)
  // Reagenda em vez de descartar silenciosamente — evita perda de CIDs do áudio
  // quando a cadeia do OCR ainda está em andamento.
  if (handleSearchCid._running) {
    console.warn('[CID] Já em execução — reagendando para 2s');
    setTimeout(() => handleSearchCid(field, opts), 2000);
    return;
  }
  // Cadeia de outra consulta: os termos dela não podem entrar na ficha aberta agora.
  if (!opts._continuation) handleSearchCid._sessao = _sessaoConsulta;
  else if (handleSearchCid._sessao !== _sessaoConsulta) return;
  handleSearchCid._running = true;

  const text = field.value.trim();
  if (!text) {
    handleSearchCid._running = false;
    showError('Nenhum diagnóstico para buscar.');
    return;
  }

  // Deduplicar por código CID antes de iniciar a cadeia
  _deduplicateCidField(field);

  // Separar por newline, vírgula ou ponto e vírgula (IA usa \n como separador)
  const terms = field.value.split(/\n|,|;/).map(t => t.trim()).filter(t => t.length > 0);
  if (terms.length === 0) { handleSearchCid._running = false; return; }

  const rawTerm = terms[0];
  // Log diagnóstico: captura o estado do campo a cada passo da cadeia
  console.log(`[CID] Processando "${rawTerm}" | campo completo: ${JSON.stringify(field.value)}`);

  // Extrair só o código CID quando o formato for "H010 - Descrição"
  const codeMatch = rawTerm.match(CID_CODE_PATTERN);
  let termToSearch = codeMatch ? codeMatch[1] : rawTerm;

  // O SHOSP grava os códigos SEM ponto — as linhas do resultado vêm como
  // "H522ASTIGMATISMO.", "H010BLEFARITE." (log 2026-07-30). A versão anterior
  // fazia o INVERSO: convertia "H400" em "H40.0" antes de buscar, "para
  // compatibilidade com o autocomplete". Só não quebrava porque o content script
  // tenta a variante sem ponto primeiro — ou seja, o ponto era adicionado aqui e
  // removido lá. Normalizar na origem alinha o formato à plataforma e faz o log
  // dizer a verdade sobre o que foi buscado ([SearchCid] termo="H522").
  // Cobre também o caminho do OCR, que emite o código com ponto.
  termToSearch = termToSearch.replace(/\./g, '');

  // Feedback visual imediato
  successMessage.classList.remove('hidden');
  successMessage.innerHTML = `<span>🔍 Buscando CID: ${rawTerm}...</span>`;
  successMessage.style.background = '#eff6ff';
  successMessage.style.color = '#1e40af';

  try {
    let tabs = await chrome.tabs.query({ url: '*://*.shosp.com.br/*' });
    if (!tabs.length) {
      handleSearchCid._running = false;
      showError('Shosp não encontrado');
      return;
    }

    // content.js já está no manifest — não reinjetar (causaria instâncias duplicadas).
    // Seleciona a aba com o prontuário aberto (não tabs[0] cega) para não lançar o
    // CID na ficha errada quando há 2+ abas SHOSP.
    const cidTab = await selectShospTab(tabs, { retries: 1, reinject: false }) || tabs[0];

    // Início de cadeia: declarar ao content script de quem é esta ficha.
    if (!opts._continuation) await _syncCidsLancadosToTabs(tabs);

    console.log(`[SearchCid] termo="${termToSearch}" → tab=${cidTab.id}`);
    const resp = await sendToTab(cidTab.id, { action: 'searchCid', term: termToSearch });
    console.log(`[SearchCid] resp=`, resp);

    // Começou outra consulta durante a busca: não registrar este código como já lançado
    // no paciente novo (suprimiria um CID legítimo) nem seguir a cadeia.
    if (handleSearchCid._sessao !== _sessaoConsulta) {
      handleSearchCid._running = false;
      console.warn('[CID] Outra consulta começou — cadeia encerrada.');
      return;
    }

    // Fix C6: contexto inválido → abortar cadeia imediatamente (evita loop infinito)
    if (resp === 'CONTEXT_INVALIDATED') {
      handleSearchCid._running = false;
      showError('Extensão recarregada — reabra o painel e tente novamente.');
      return;
    }

    // Médico navegou para outro paciente durante a cadeia — abortar completamente
    // para não injetar CIDs do paciente anterior na ficha do novo.
    if (resp?.error === 'URL_CHANGED') {
      console.warn('[CID] Paciente mudou durante injeção — cadeia encerrada');
      field.value = '';
      handleSearchCid._running = false;
      showError('Paciente mudou — injeção cancelada para evitar contaminação.');
      return;
    }

    if (resp && resp.success) {
      // Memória de lançamento: o campo é consumido termo a termo logo abaixo e
      // acaba vazio — sem este registro, a passada seguinte (OCR) perde a base de
      // deduplicação e relança o mesmo CID no SHOSP.
      const _key = _cidKey(rawTerm);
      if (_key) _cidsLancadosNaSessao.add(_key);
      // Atualiza o campo com os restantes (remove o termo já buscado)
      field.value = terms.slice(1).join('\n');
      // Consulta que continua guardada (a pausa dela não gravou): o código fica
      // anotado NELA, para o "Analisar de novo" não lançar outra vez.
      if (typeof _consultaAtual !== 'undefined' && _consultaAtual?.reter) {
        _atualizarGuardada(_consultaAtual, { cids: [..._cidsLancadosNaSessao] });
      }
      // Feedback de sucesso.
      // `skipped` = o content script NÃO clicou (código já estava na ficha, ou
      // H52.9 redundante). Dizer "C.I.D. lançado" aí é mentira — foi assim que
      // a supressão cross-paciente do log 2026-07-31 passou despercebida.
      successMessage.classList.remove('hidden');
      if (resp.skipped) {
        const _redundante = resp.reason === 'redundant';
        console.log(_redundante
          ? `[SearchCid] "${termToSearch}" redundante (CID refrativo específico já lançado) — não relançado`
          : `[SearchCid] "${termToSearch}" já estava na ficha — não relançado`);
        successMessage.innerHTML = _redundante
          ? `<span>C.I.D. redundante, não lançado: ${termToSearch}</span>`
          : `<span>C.I.D. já estava na ficha: ${termToSearch}</span>`;
        successMessage.style.background = '#eff6ff';
        successMessage.style.color = '#1e40af';
      } else {
        successMessage.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg><span>C.I.D. lançado: ${termToSearch}</span>`;
        successMessage.style.background = '#dcfce7';
        successMessage.style.color = '#166534';
      }
      _armHideSuccess();
      // Auto-encadear próximo termo após delay.
      // O lock é mantido logicamente: liberamos e re-adquirimos dentro do callback
      // do setTimeout (JS é single-threaded — nenhum outro código corre entre as duas linhas).
      const stillHasCid = field.value.trim();
      if (stillHasCid) {
        setTimeout(() => { handleSearchCid._running = false; handleSearchCid(field, { _continuation: true }); }, 1800);
        return; // Não liberar o lock antes do próximo passo
      } else {
        handleSearchCid._running = false;
        // Verificar se algum campo ainda tem termos pendentes
        const anyPending = diagnosticoField?.value?.trim() || diagnosticoRetornoField?.value?.trim();
        if (!anyPending) {
          audioFieldsContainer.classList.add('hidden');
        }
        _surfaceFailedCids(); // fim de cadeia — mostra CIDs recusados, se houver
      }
    } else {
      // S2: pular termo com falha e continuar a cadeia (não interromper por um CID inválido)
      const errMsg = resp?.error || 'Aba C.I.D. não encontrada na página';
      console.warn(`[CID] Falha ao buscar "${rawTerm}": ${errMsg}`);

      // Falha AMBIENTAL (a seção C.I.D. ainda não estava visível) ≠ "o SHOSP não
      // tem o código". Reagendar UMA vez no FIM da cadeia é o que o log de
      // 2026-08-04 mostra que basta: naquele dia o H010 falhou assim e o H524,
      // buscado 1,8s depois na mesma página, passou — a seção tinha acabado de
      // montar. Sem o reagendamento, um CID legítimo (a presbiopia daquela
      // consulta) simplesmente não entra no prontuário.
      // Vai para o FIM, não para a frente: o próximo termo dá o tempo de
      // assentamento de graça. `_requeued` limita a uma tentativa por termo, para
      // que uma seção genuinamente inacessível não vire laço infinito.
      const _rekey = _cidKey(rawTerm) || rawTerm;
      const _requeued = handleSearchCid._requeued || (handleSearchCid._requeued = new Set());
      if (resp?.code === 'CID_SECTION_HIDDEN' && !_requeued.has(_rekey)) {
        _requeued.add(_rekey);
        field.value = [...terms.slice(1), rawTerm].join('\n');
        console.warn(`[CID] "${rawTerm}" reagendado para o fim da cadeia — seção C.I.D. ainda montando`);
        successMessage.classList.remove('hidden');
        successMessage.innerHTML = `<span>⏳ Aba C.I.D. abrindo — ${rawTerm} será tentado de novo</span>`;
        successMessage.style.background = '#fef3c7';
        successMessage.style.color = '#92400e';
        setTimeout(() => { handleSearchCid._running = false; handleSearchCid(field, { _continuation: true }); }, 1800);
        return;
      }

      // Acumula para o aviso persistente de fim de cadeia (o toast some em 3s).
      (handleSearchCid._failed || (handleSearchCid._failed = [])).push(rawTerm);
      // Segunda falha por seção oculta não é "código inexistente" — dizer isso ao
      // médico o mandaria procurar o CID errado.
      showError(resp?.code === 'CID_SECTION_HIDDEN'
        ? `Aba C.I.D. não abriu — lance ${rawTerm} manualmente`
        : `CID não encontrado: ${rawTerm}`);
      field.value = terms.slice(1).join('\n');
      const stillHasCid = field.value.trim();
      if (stillHasCid) {
        setTimeout(() => { handleSearchCid._running = false; handleSearchCid(field, { _continuation: true }); }, 1800);
        return;
      } else {
        handleSearchCid._running = false;
        _surfaceFailedCids(); // fim de cadeia — mostra CIDs recusados, se houver
      }
    }
  } catch (err) {
    handleSearchCid._running = false;
    showError('Erro ao buscar C.I.D.');
    console.error(err);
  }
}
handleSearchCid._running = false;
handleSearchCid._failed = []; // CIDs recusados pelo SHOSP na cadeia atual
handleSearchCid._requeued = new Set(); // CIDs já reagendados nesta cadeia (1 tentativa cada)

function _setRunningState(running) {
  injectAll._running = running;
  if (running) {
    if (!injectAll._runningPromise) {
      injectAll._runningPromise = new Promise(resolve => { injectAll._resolveRunning = resolve; });
    }
  } else if (injectAll._resolveRunning) {
    const resolve = injectAll._resolveRunning;
    injectAll._resolveRunning = null;
    injectAll._runningPromise = null;
    resolve();
  }
  const elements = [recordBtn, injectAllBtn, clearBtn];
  elements.forEach(el => {
    if (el) {
      if (running) {
        el.setAttribute('disabled', '');
        el.style.opacity = '0.5';
        el.style.pointerEvents = 'none';
      } else {
        el.removeAttribute('disabled');
        el.style.opacity = '';
        el.style.pointerEvents = '';
      }
    }
  });
}

function parseClinicalInt(val) {
  if (val == null) return null;
  let str = String(val).trim();
  if (!str || str === 'ERR' || str === 'ILEGÍVEL') return null;
  const match = str.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const num = Math.round(parseFloat(match[0]));
  return isNaN(num) ? null : num;
}

// ============================================================================
// SELEÇÃO DE ABA SHOSP
// ============================================================================
// Com 2+ abas SHOSP abertas (ex: agenda + prontuário), escolher cega tabs[0]
// frequentemente mira a aba ERRADA → checkPage falha ou a injeção vai para uma
// página sem prontuário, "parando de injetar" silenciosamente.
// Esta função prefere a aba com o PRONTUÁRIO ABERTO (checkPage.prontuarioOpen),
// caindo para a primeira aba responsiva apenas como último recurso.
//
//   retries  — ciclos de espera (1s cada) aguardando o background concluir a
//              re-injeção do content script após navegação SPA.
//   reinject — re-injeta src/content.js nas abas que não respondem (recupera
//              contexto órfão após recarga da extensão) e re-verifica.
//
// Retorna a aba escolhida ou null. Lança Error('...context invalidated') quando
// a extensão foi recarregada (exige F5 na aba do SHOSP).
/**
 * Desempate determinístico entre 2+ abas SHOSP com prontuário no DOM.
 * Pura (só argumentos) para ser exercitada via _extractFn nos testes.
 * @param {Array<{ tab: object, visible?: boolean }>} candidatas
 * @param {number|null} lastNormalWindowId janela normal focada por último
 */
function _pickProntuarioTab(candidatas, lastNormalWindowId) {
  if (!Array.isArray(candidatas) || !candidatas.length) return null;
  if (candidatas.length === 1) return candidatas[0].tab;

  // 1) Prefere prontuário VISÍVEL na tela — elimina abas SPA que voltaram para
  //    a agenda mantendo a ficha anterior oculta (display:none) no DOM.
  const visiveis = candidatas.filter(c => c.visible === true);
  const pool = visiveis.length ? visiveis : candidatas;
  if (pool.length === 1) return pool[0].tab;

  const byRecent = (a, b) => ((b.tab && b.tab.lastAccessed) || 0) - ((a.tab && a.tab.lastAccessed) || 0);

  // 2) Aba ativa na última janela normal focada (o painel abre como popup,
  //    então com 2 janelas Chrome ambas têm t.active === true).
  if (lastNormalWindowId != null) {
    const activeInWin = pool.filter(c => c.tab && c.tab.windowId === lastNormalWindowId && c.tab.active);
    if (activeInWin.length) return activeInWin.slice().sort(byRecent)[0].tab;
  }

  // 3) Entre abas ativas em janelas distintas, ganha a mais recentemente acessada.
  const actives = pool.filter(c => c.tab && c.tab.active);
  if (actives.length) return actives.slice().sort(byRecent)[0].tab;

  // 4) Aba em segundo plano na última janela normal focada (mais recente).
  if (lastNormalWindowId != null) {
    const inWin = pool.filter(c => c.tab && c.tab.windowId === lastNormalWindowId);
    if (inWin.length) return inWin.slice().sort(byRecent)[0].tab;
  }

  // 5) Fallback geral: mais recentemente acessada.
  return pool.slice().sort(byRecent)[0].tab;
}

async function selectShospTab(tabs, { retries = 0, reinject = false } = {}) {
  if (!tabs || !tabs.length) return null;

  // Sonda todas as candidatas: retorna a aba com prontuário aberto e a 1ª responsiva.
  // CRÍTICO: se houver 2+ prontuários abertos (paciente A e B), NÃO escolher por
  // ordem de índice — isso pode lançar os dados na ficha errada (contaminação
  // cruzada, a mesma falha que os guards URL_CHANGED temem). Priorizar prontuário
  // visível, a aba ativa na última janela normal focada e maior .lastAccessed.
  const probeAll = async () => {
    let responsiveTab = null;
    const prontuarioCandidatas = [];
    const resumoCandidatas = [];
    // Sondas em paralelo (cada aba é independente); a escolha abaixo percorre os
    // resultados na ORDEM ORIGINAL das abas, então o desempate não muda.
    const resps = await Promise.all(
      tabs.map(t => sendToTab(t.id, { action: 'checkPage' }, { silent: true }))
    );
    if (resps.includes('CONTEXT_INVALIDATED')) throw new Error('Extension context invalidated');
    for (let i = 0; i < tabs.length; i++) {
      const t = tabs[i];
      const resp = resps[i];
      if (resp?.isShospPage) {
        if (!responsiveTab) responsiveTab = t;
        resumoCandidatas.push({
          tab: t.id,
          win: t.windowId,
          active: !!t.active,
          open: !!resp.prontuarioOpen,
          vis: resp.prontuarioVisible,
          last: t.lastAccessed || 0
        });
        if (resp.prontuarioOpen) {
          prontuarioCandidatas.push({ tab: t, visible: resp.prontuarioVisible });
        }
      }
    }
    let prontuarioTab = null;
    if (prontuarioCandidatas.length === 1) {
      prontuarioTab = prontuarioCandidatas[0].tab;
    } else if (prontuarioCandidatas.length > 1) {
      let lastNormalWindowId = null;
      try {
        if (typeof chrome !== 'undefined' && chrome.windows && typeof chrome.windows.getLastFocused === 'function') {
          const lastWin = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
          if (lastWin && typeof lastWin.id === 'number') lastNormalWindowId = lastWin.id;
        }
      } catch (_e) { /* segue sem filtro de janela */ }
      prontuarioTab = _pickProntuarioTab(prontuarioCandidatas, lastNormalWindowId);
      const visCount = prontuarioCandidatas.filter(c => c.visible === true).length;
      console.warn(
        `[selectShospTab] ${prontuarioCandidatas.length} prontuários abertos (${visCount} visível/eis) — escolhida aba ${prontuarioTab.id} (win=${prontuarioTab.windowId}, lastNormalWin=${lastNormalWindowId}). Confirme o paciente!`,
        'Candidatas:', JSON.stringify(resumoCandidatas)
      );
    }
    return { prontuarioTab, responsiveTab };
  };

  let lastResponsive = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const { prontuarioTab, responsiveTab } = await probeAll();
    if (prontuarioTab) return prontuarioTab;
    lastResponsive = responsiveTab || lastResponsive;
    if (attempt < retries) await new Promise(r => setTimeout(r, 1000));
  }

  // Nenhuma aba com prontuário aberto respondeu. Re-injetar content.js em todas
  // as candidatas (recupera contexto órfão pós-recarga) e re-verificar uma vez.
  if (reinject) {
    console.log('[selectShospTab] Nenhuma aba com prontuário aberto — re-injetando content script nas candidatas...');
    for (const t of tabs) {
      try {
        await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['src/content.js'] });
      } catch (e) {
        console.warn('[selectShospTab] Falha ao re-injetar na aba', t.id, e?.message);
      }
    }
    await new Promise(r => setTimeout(r, 700));
    const { prontuarioTab, responsiveTab } = await probeAll();
    if (prontuarioTab) return prontuarioTab;
    lastResponsive = responsiveTab || lastResponsive;
  }

  return lastResponsive;
}

async function injectAll(force = false) {
  // Guard contra chamadas paralelas (ex: stop hook + botão manual simultâneos)
  if (injectAll._running) {
    console.warn('[InjectAll] Já em execução — ignorando chamada paralela.');
    throw new Error('injectAll já em execução');
  }
  _setRunningState(true);
  const _sessaoInjecao = _sessaoConsulta;
  // Pausa que ESTA consulta consumiu, fotografada antes de qualquer await.
  const _slotConsumido = (typeof _consultaAtual !== 'undefined' && _consultaAtual?.slotRetomada) || null;

  let skipAudioDueToError = false;

  // Guard de segurança: isolar injeção quando transcrição foi sinalizada como ruidosa.
  // Se forçado manualmente (force === true), ignora a trava de segurança e tenta injetar o que houver.
  if (!force && audioData && (audioData.tipo_consulta === 'invalida' || audioData.noiseDetected === true || audioData.revisao_manual === true)) {
    if (!cameraData || cameraDataInjected) {
      _setRunningState(false);
      showError('Revisão manual obrigatória: transcrição ruidosa ou clinicamente insegura.');
      throw new Error('Revisão manual obrigatória');
    } else {
      console.warn('[InjectAll] Áudio ignorado temporariamente devido a necessidade de revisão manual, prosseguindo com injeção da câmera.');
      showError('Áudio ruidoso: Injetando apenas os exames...');
      skipAudioDueToError = true;
    }
  }

  // Olho ainda sem resposta: injeção automática (câmera) leva só os exames.
  if (!force && audioData?.lado_pendente) {
    if (!cameraData || cameraDataInjected) {
      _setRunningState(false);
      throw new Error('Olho a confirmar');
    }
    skipAudioDueToError = true;
  }

  // (Guard de dilatação removido — agora injetamos todos os dados coletados imediatamente)

  // 1. Buscar aba do SHOSP
  // Tenta padrões do mais específico ao mais geral para não perder a aba.
  let tabs;
  try {
    // Tentativa 1: URL exata do sistema principal (HTTPS)
    tabs = await chrome.tabs.query({ url: 'https://sistema.shosp.com.br/*' });

    // Tentativa 2: qualquer subdomínio HTTPS
    if (!tabs.length) {
      tabs = await chrome.tabs.query({ url: 'https://*.shosp.com.br/*' });
    }

    // Tentativa 3: padrão genérico (inclui http — improvavél, mas cobre edge cases)
    if (!tabs.length) {
      tabs = await chrome.tabs.query({ url: '*://*.shosp.com.br/*' });
    }

    // Tentativa 4: aba ativa (o médico pode tê-la focada no momento exato)
    if (!tabs.length) {
      const activeTabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const shosp = activeTabs.filter(t => (t.url || '').includes('shosp.com.br'));
      if (shosp.length) tabs = shosp;
    }

    console.log(`[InjectAll] Abas SHOSP encontradas: ${tabs.length}`, tabs.map(t => t.url?.slice(0, 60)));
  } catch (e) {
    _setRunningState(false);
    showError('Erro ao buscar aba do SHOSP');
    throw e;
  }

  if (!tabs.length) {
    _setRunningState(false);
    showError('Erro: Abra a página do SHOSP primeiro');
    throw new Error('Nenhuma aba do SHOSP');
  }

  // 2. Verificar se há dados para injetar
  const temAudio = audioData && !audioDataInjected && !skipAudioDueToError;
  const temCamera = cameraData && !cameraDataInjected;

  console.log('[InjectAll] check:', { audioData: !!audioData, audioDataInjected, skipAudioDueToError, cameraData: !!cameraData, cameraDataInjected, temAudio, temCamera });

  if (!temAudio && !temCamera) {
    _setRunningState(false);
    // "Nada capturado ainda" ≠ "já injetado". Conflatar os dois fazia o botão
    // manual acusar "Dados já injetados" quando nada havia sido injetado: a
    // análise do Gemini estava em voo (audioData ainda null) e o ramo estática
    // acabara de zerar cameraData de propósito. Log 2026-07-29, 20:07 e 20:10.
    if (!audioData && !cameraData) {
      const motivo = isRecording
        ? 'Gravação em andamento — pare a gravação para injetar.'
        : _analiseEmAndamento
          ? 'Análise em andamento — aguarde o resultado para injetar.'
          : 'Nada capturado ainda — grave a consulta ou fotografe o ticket.';
      showError(motivo);
      throw new Error('Nada para injetar');
    }
    showError('Dados já injetados! Limpe para injetar novamente.');
    throw new Error('Dados já injetados');
  }

  // Marcar como injetado ANTES dos awaits para bloquear chamadas concorrentes.
  // Será revertido em caso de erro.
  if (temAudio) audioDataInjected = true;
  if (temCamera) cameraDataInjected = true;

  try {
  // 3-4. Selecionar a aba SHOSP correta e garantir que o content script responde.
  // selectShospTab prefere a aba com o PRONTUÁRIO ABERTO (não escolhe cega tabs[0]),
  // espera o background concluir a re-injeção pós-nav SPA (retries) e re-injeta o
  // content script nas candidatas órfãs como último recurso (reinject).
  // A leitura do slot de dilatação (storage local) não depende da aba escolhida:
  // roda junto com a sondagem das abas em vez de depois dela.
  // Com áudio, vale o slot que a análise consumiu, não o armado agora: o médico pode
  // ter clicado em Retomar de outro paciente enquanto esta consulta era analisada.
  // Só câmera (no meio da gravação) não tem consulta ainda: usa o armado.
  const _phase1Promise = !temAudio ? DilatacaoPausas.obterRetomada().catch(() => null)
    : !_slotConsumido ? Promise.resolve(null)
    : DilatacaoPausas.listar().then(ps => ps.find(p => p.id === _slotConsumido) || null).catch(() => null);
  let tab;
  try {
    tab = await selectShospTab(tabs, { retries: 4, reinject: true });
  } catch (eSelect) {
    if (/context invalidated/i.test(eSelect?.message || '')) {
      showError('Recarregue a aba do SHOSP (F5) e tente novamente.');
    }
    throw eSelect;
  }

  if (!tab) {
    showError('Abra o prontuário do paciente no SHOSP e tente novamente.');
    throw new Error('Nenhuma aba com prontuário aberto');
  }
  console.log('[InjectAll] Aba de injeção selecionada:', tab.id, tab.url?.slice(0, 60));

  // Carregar dados persistidos da fase 1 SOMENTE do slot desta consulta (o que
  // estava ARMADO quando a gravação foi processada). Sem
  // ele, nenhum campo de fase 1 é mesclado na injeção atual — evita
  // levar a entrevista de um paciente ao prontuário de outro atendido durante
  // a espera (caso 2026-07-17). Slots expirados são podados na leitura; os
  // não-armados são apenas ignorados (seguem aguardando na sala de espera).
  const _phase1Data = await _phase1Promise;

  // Retomada armada = MESMO paciente voltando. `_cidsLancadosNaSessao` foi
  // zerado por resetSession() ao iniciar a gravação da fase 2, então sem esta
  // semeadura a fase 2 relançaria no SHOSP os CIDs que a fase 1 já pôs na ficha
  // (H520 duplicado no caso da dilatação de 2026-07-31). Antes isso não
  // acontecia só porque o Set do content script nunca zerava — a mesma falha
  // que suprimia CIDs entre pacientes diferentes.
  if (Array.isArray(_phase1Data?.cids) && _phase1Data.cids.length) {
    const _antes = _cidsLancadosNaSessao.size;
    _phase1Data.cids.forEach(c => { if (c) _cidsLancadosNaSessao.add(c); });
    console.log('[InjectAll] CIDs da fase 1 restaurados para a dedup da fase 2:',
      _phase1Data.cids, `(${_antes} → ${_cidsLancadosNaSessao.size})`);
  }

  // Texto normal escrito pelo gatilho na fase 1: a conferência com o diagnóstico só
  // acontece agora, na fase 2.
  if (_phase1Data?.exameNormal) {
    for (const campo of ['biomicroscopia', 'fundoscopia']) {
      if (!_exameNormalInjetado[campo]) _exameNormalInjetado[campo] = _phase1Data.exameNormal[campo] || null;
    }
  }

  // Sanidade anti-contaminação: se a pausa armada nasceu em OUTRO prontuário
  // (URL diferente da aba de injeção), avisar — o médico pode ter armado a
  // retomada errada ou trocado de paciente sem desarmar.
  if (_phase1Data?.tabUrl && tab?.url && _phase1Data.tabUrl !== tab.url) {
    console.warn('[InjectAll] ⚠️ Prontuário aberto difere do prontuário da pausa armada:',
      { pausa: _phase1Data.tabUrl.slice(0, 80), atual: tab.url.slice(0, 80) });
  }

  // 5. Preparar dados combinados
  const combinedData = { audio: null, exames: null, examesNormais: null };

  // Exames normais / blefarite / biomicroscopia personalizada
  // Guard !blefariteInjetada && !examesNormaisInjetados evita dupla injeção se exames já foram disparados por hooks de voz.
  // Guard adicional: injectExamesNormais não pode disparar quando há tratamento ativo (consulta patológica).
  const _temTratamentoAtivo = !!(audioData?.dados?.tratamento || audioData?.dados?.conduta?.match(/encaminhamento/i));
  const transcricaoNorm = normalizeText(recognizedText || '');
  const mencionouFundoNaFala = transcricaoNorm.includes('fundo') || transcricaoNorm.includes('fundoscop');
  // Blefarite é achado de segmento ANTERIOR. O fundo normal só entra junto quando a fala
  // o sustenta: citou o fundo ou declarou os exames normais.
  const _fundoSustentado = mencionouFundoNaFala || !!audioData?.injectExamesNormais ||
    !!(typeof GeminiService !== 'undefined' && GeminiService.detectExamTriggers?.(recognizedText || '')?.hasNormalExams);

  // Reconciliação de PSEUDOFACIA a partir dos dados do LLM (rede determinística).
  // Origem (log 2026-08-03): paciente operada de catarata AO há 1 ano; nenhum gatilho
  // de voz de LIO disparou (a fala era do PACIENTE — "eu fiz a cirurgia" — e
  // LIO_COMMANDS só tinha a 3ª pessoa), então a biomicroscopia foi injetada com
  // "cristalino transparente" num olho sem cristalino. O CID não salvava: a consulta
  // não emitiu Z96.1; a cirurgia estava em antecedentes_oftalmologicos.
  // Só liga a flag com o LADO conhecido — pseudofacia sem lado, aplicada em bloco,
  // inventaria cirurgia no olho fácico de quem operou um olho só.
  if (!SessionFlags.lioDetectada && !SessionFlags.opacidadeCapsulaDetectada) {
    const _pf = parsePseudofaciaFromDados(audioData?.dados);
    if (_pf.detected && _pf.lado) {
      SessionFlags.lioDetectada = true;
      SessionFlags.lioLado = _pf.lado;
      console.log('[LIO] Flag derivada dos dados (gatilho de voz não disparou) — lado:', _pf.lado);
    } else if (_pf.detected) {
      console.warn('[LIO] Pseudofacia identificada nos dados, mas sem lado definido — lente NÃO substituída. Confira o cristalino na biomicroscopia.');
    }
  }

  // Reconciliação de catarata a partir do diagnóstico do LLM.
  // O cristalino dinâmico (getBiomicroscopiaComLente) depende de catarataDetectada,
  // ligada apenas pelos gatilhos de voz. Quando a fala do médico é embaralhada pelo
  // reconhecimento e o gatilho CATARATA_COMMANDS não dispara, o Gemini ainda diagnostica
  // catarata (CID H25.x) e a biomicroscopia sairia com "cristalino transparente",
  // contradizendo o diagnóstico. Aqui derivamos a flag do próprio diagnóstico.
  // Respeita a prioridade da lente (opacidade cápsula > LIO > catarata): olho pseudofácico
  // (LIO/opacidade já detectadas) NÃO recebe catarata — a menção seria histórica.
  if (!SessionFlags.catarataDetectada && !SessionFlags.lioDetectada && !SessionFlags.opacidadeCapsulaDetectada) {
    const _cat = parseCatarataFromDiagnostico(audioData?.dados?.diagnostico);
    if (_cat.detected) {
      SessionFlags.catarataDetectada = true;
      if (!SessionFlags.catarataGrau && _cat.grau) SessionFlags.catarataGrau = _cat.grau;
      console.log('[Catarata] Flag derivada do diagnóstico (gatilho de voz não disparou):', SessionFlags.catarataGrau || '(grau não especificado)');
    }
  }

  // Nunca afirmar exame NORMAL que contradiz o próprio diagnóstico da consulta.
  // Origem (log 2026-07-29): diagnóstico "H111 - Pterígio OD" + biomicroscopia null →
  // o fallback de despedida injetou "AO: olho calmo" logo abaixo do pterígio.
  // `_temTratamentoAtivo` não cobria: a consulta não tinha tratamento nem encaminhamento.
  // Política (mesma do _guardExamesNormaisFase2): campo VAZIO — que o médico redige —
  // é preferível a texto fabricado que contradiz o prontuário. Não compomos a descrição
  // por olho aqui: "pterígio nasal grau I" seria invenção; só o médico dita o detalhe.
  const _dxAnterior  = temAchadoAnteriorNoDiagnostico(audioData?.dados?.diagnostico);
  const _dxPosterior = temAchadoPosteriorNoDiagnostico(audioData?.dados?.diagnostico);
  const _bioNormalSeguro = () => {
    if (_dxAnterior) {
      console.warn('[ExamesNormais] Biomicroscopia normal SUPRIMIDA — diagnóstico afirma achado de segmento anterior. Campo deixado vazio para descrição manual.');
      return null;
    }
    return getBiomicroscopiaComLente(BIOMICROSCOPIA_NORMAL);
  };
  const _fundoNormalSeguro = () => {
    if (_dxPosterior) {
      console.warn('[ExamesNormais] Fundoscopia normal SUPRIMIDA — diagnóstico afirma achado de segmento posterior. Campo deixado vazio para descrição manual.');
      return null;
    }
    return FUNDOSCOPIA_NORMAL;
  };

  if (!SessionFlags.blefariteInjetada && !SessionFlags.examesNormaisInjetados) {
    if (!audioData?.dilatacaoDetectada && audioData?.injectExamesNormais && !_temTratamentoAtivo) {
      // `injectExamesNormais` significa, por definição do prompt, que o médico
      // afirmou que TODOS os exames estão normais — o fundo já está dentro da
      // flag. Exigir aqui o token "fundo" na fala era desconfiar da própria
      // entrada: em 2026-08-05 (consulta das 17:54) o médico declarou "o resto
      // tá tudo tranquilo, ... normal" e o prontuário ficou sem fundoscopia
      // porque a palavra "fundo" não apareceu (o ASR devolveu "produção normal"
      // no lugar de "escavação normal"). Ampliar o léxico não resolveria: a
      // palavra simplesmente não sobrevive ao reconhecimento.
      // O risco que o gate protegia — laudar fundo não examinado no pós-dilatação
      // — continua coberto duas vezes acima: pelo `!dilatacaoDetectada` desta
      // mesma condição e pelo Guard 7 (_guardExamesNormaisFase2), que derruba a
      // flag quando a fase 2 não fala dos exames. O achado real, quando existe,
      // ainda prevalece via _fundoNormalSeguro().
      combinedData.examesNormais = {
        biomicroscopia: _bioNormalSeguro(),
        fundoscopia: _fundoNormalSeguro()
      };
    } else if (!audioData?.dilatacaoDetectada && audioData?.injectBlefarite) {
      // Blefarite: se Gemini gerou biomicroscopia personalizada (ex: pterígio + blefarite),
      // usa ela; caso contrário usa o template padrão de blefarite.
      // Com dilatação pendente NÃO injeta — descrição de exames pertence à fase 2.
      //
      // O template descreve achados ("hiperemia e espessamento da margem palpebral,
      // telangiectasias, disfunção de meibômio") e por isso NÃO é rotina: só entra quando o
      // médico descreveu inflamação palpebral (blefariteDescritaNoExame). Blefarite
      // inferida apenas do tratamento (shampoo/compressa/higiene) mantém conduta e
      // medicação, mas deixa a biomicroscopia em branco para o médico redigir — o
      // DecisionEngine emite o aviso correspondente (log 2026-08-04).
      const _blefDescrita = audioData?.blefariteDescritaNoExame === true;
      const _bioBase = audioData?.dados?.biomicroscopia ||
        (_blefDescrita ? BIOMICROSCOPIA_BLEFARITE : null);
      if (!_bioBase) {
        console.warn('[Blefarite] Template de biomicroscopia SUPRIMIDO — nenhuma inflamação palpebral descrita na consulta. Campo deixado vazio para descrição manual.');
      }
      combinedData.examesNormais = {
        biomicroscopia: _bioBase ? getBiomicroscopiaComLente(_bioBase) : null,
        // Blefarite é achado de segmento ANTERIOR — não implica fundo normal.
        // Se o médico discutiu achado posterior (ex.: escavação aumentada suspeita de
        // glaucoma), o Gemini preenche dados.fundoscopia e ela prevalece; o template
        // normal só entra quando nada foi descrito no fundo.
        fundoscopia: audioData?.dados?.fundoscopia || (_fundoSustentado ? _fundoNormalSeguro() : null)
      };
    } else if (!audioData?.dilatacaoDetectada &&
               (audioData?.dados?.biomicroscopia || audioData?.dados?.fundoscopia)) {
      // Biomicroscopia/fundoscopia personalizada gerada pelo Gemini (ex: pinguecula, pterígio, nevo)
      // Quando só fundoscopia foi preenchida (achado posterior com segmento anterior normal),
      // injeta o template normal de biomicroscopia para não deixar o campo em branco.
      combinedData.examesNormais = {
        biomicroscopia: audioData.dados.biomicroscopia
          ? getBiomicroscopiaComLente(audioData.dados.biomicroscopia)
          : _bioNormalSeguro(),
        fundoscopia: audioData.dados.fundoscopia || null
      };
    } else if (audioData && SessionFlags.consultaEncerradaDetectada && !audioData.dilatacaoDetectada && !_temTratamentoAtivo) {
      // Fallback de despedida: a consulta foi encerrada pelo STOP (despedida) e
      // nenhum gatilho de exame disparou (garantido pelo guard externo).
      // Guard: _temTratamentoAtivo impede injeção de exames "normais" em consultas
      // com patologia ativa (conduta com encaminhamento ou tratamento prescrito).
      combinedData.examesNormais = {
        biomicroscopia: _bioNormalSeguro(),
        fundoscopia: mencionouFundoNaFala ? _fundoNormalSeguro() : null,
      };
    }
  } else if (!audioData?.dilatacaoDetectada &&
             (audioData?.dados?.biomicroscopia || audioData?.dados?.fundoscopia)) {
    // Correção pós-análise: um gatilho de voz (blefarite/exames normais) já injetou
    // os templates no momento em que disparou — antes de o médico descrever o exame.
    // Se a análise depois identificou um achado, o achado real prevalece sobre o
    // template, que afirmaria "olho calmo" / "escavação simétrica e fisiológica" e
    // contradiria o diagnóstico.
    // A condição cobre biomicroscopia TAMBÉM (2026-07-29): o caso mais provável é o
    // médico disparar "exames normais" cedo e achar o pterígio depois — antes, só
    // fundoscopia entrava aqui e o "AO: olho calmo" do gatilho ficava no prontuário.
    const _bioExplicita = audioData?.dados?.biomicroscopia ||
      (SessionFlags.blefariteInjetada ? BIOMICROSCOPIA_BLEFARITE : null);
    combinedData.examesNormais = {
      biomicroscopia: _bioExplicita ? getBiomicroscopiaComLente(_bioExplicita) : _bioNormalSeguro(),
      // null = nada a corrigir no fundo; a fundoscopia já injetada pelo gatilho permanece.
      // Exceção: o gatilho da blefarite não escreve o fundo — se a fala o sustenta, entra aqui.
      fundoscopia: audioData.dados.fundoscopia ||
        (SessionFlags.blefariteInjetada && _fundoSustentado ? _fundoNormalSeguro() : null),
    };
    console.log('[ExamesNormais] Exame do gatilho corrigido —',
      [audioData?.dados?.biomicroscopia && 'biomicroscopia',
       audioData?.dados?.fundoscopia && 'fundoscopia'].filter(Boolean).join(' + '),
      'descrito(s) na consulta.');
  } else if (audioData && !audioData.dilatacaoDetectada && SessionFlags.blefariteInjetada && _fundoSustentado) {
    combinedData.examesNormais = { biomicroscopia: null, fundoscopia: _fundoNormalSeguro() };
  }

  // Se a supressão zerou os dois campos, não enviar o objeto vazio: `examesNormais`
  // truthy com tudo null faz o content.js reportar "não foram injetadas" — aviso
  // enganoso, já que a supressão é deliberada. null é o estado pré-existente de
  // "nada a injetar" e já é tratado pelo handler.
  if (combinedData.examesNormais &&
      !combinedData.examesNormais.biomicroscopia &&
      !combinedData.examesNormais.fundoscopia) {
    combinedData.examesNormais = null;
  }

  if (audioData?.injectBlefarite) {
    const campoConduta   = audioData.tipo_consulta === 'retorno' ? condutaRetornoField   : condutaField;
    const campoTratamento = audioData.tipo_consulta === 'retorno' ? medicamentosPrescritosRetornoField : medicamentosPrescritosField;
    if (!campoConduta.value && audioData?.dados?.conduta) {
      campoConduta.value = audioData.dados.conduta;
    }
    // O Gemini é responsável por decidir se a Associação (ATB + corticoide) é indicada.
    // Regra: só inclui quando o médico prescreveu antibiótico/anti-inflamatório explicitamente
    // OU não prescreveu nenhum colírio específico. Não sobrescrever a decisão da IA.
    // Preencher o campo apenas se o Gemini retornou um tratamento E ele está vazio.
    if (!campoTratamento.value && audioData?.dados?.tratamento) {
      campoTratamento.value = audioData.dados.tratamento;
    }
  }

  // Olho sem resposta ou consulta suspensa para conferência: nada do áudio entra, nem
  // o exame. Lido aqui, depois das esperas: a análise pode ter terminado no meio
  // desta injeção.
  const _suspensa = !!audioData && !audioDataInjected &&
    (audioData.revisao_manual === true || audioData.noiseDetected === true || audioData.tipo_consulta === 'invalida');
  const _audioRetido = !force && (_suspensa || !!audioData?.lado_pendente);
  if (_audioRetido) combinedData.examesNormais = null;

  // Áudio
  if (temAudio) {
    const tipo = audioData.tipo_consulta;

    const _dilatacao = !!audioData.dilatacaoDetectada;
    // Sem tratamento ditado e nenhum medicamento mencionado, o campo TRATAMENTO é injetado com o
    // registro explícito "Sem prescrição de tratamento" (o mesmo texto que o painel exibe via
    // displayAudioResults) — o prontuário não fica com tratamento em branco. Quem decide é
    // tratamentoPadrao(audioData), e NÃO só o valor do campo: se a fala prescreve ou mantém uma
    // medicação e o tratamento ficou vazio, o painel mostra o campo vazio com aviso, e injetar
    // não pode devolver o texto padrão (retorna null e o campo não é escrito).
    // Na dilatação (fase 1) permanece null: pertence ao pós-dilatação.
    const _trat = (v) => _dilatacao ? null : (v || tratamentoPadrao(audioData));
    if (tipo === 'conclusao') {
      combinedData.audio = {
        tipo: 'conclusao',
        diagnostico: diagnosticoField.value || diagnosticoRetornoField.value || null,
        conduta: _dilatacao ? null : (condutaField.value || condutaRetornoField.value || null),
        tratamento: _trat(medicamentosPrescritosField.value || medicamentosPrescritosRetornoField.value)
      };
    } else if (tipo === 'retorno') {
      combinedData.audio = {
        tipo: 'retorno',
        retorno: retornoField.value || null,
        uso: medicacoesRetornoField.value || null,
        diagnostico: diagnosticoRetornoField.value || null,
        conduta: _dilatacao ? null : (condutaRetornoField.value || null),
        tratamento: _trat(medicamentosPrescritosRetornoField.value)
      };
    } else {
      // Mesclar com dados da fase 1 de dilatação (se o médico atendeu outro paciente
      // durante a dilatação, o SHOSP pode ter descartado os campos não salvos).
      // Os campos do sidepanel atual têm prioridade; os da fase 1 preenchem o que está vazio.
      const _ph1 = _phase1Data?.audio || null;
      if (_ph1) console.log('[InjectAll] Mesclando dados da fase 1 de dilatação na injeção da fase 2.');
      combinedData.audio = {
        tipo: 'primeira_consulta',
        hda: hdaField.value || _ph1?.hda || null,
        medicacoes_em_uso: medicacoesField.value || _ph1?.medicacoes_em_uso || null,
        antecedentes_oftalmologicos: antecedentesOftField.value || _ph1?.antecedentes_oftalmologicos || null,
        alteracoes_sistemicas: doencasSistemicasField.value || _ph1?.alteracoes_sistemicas || null,
        antecedentes_familiares: antecedentesFamField.value || _ph1?.antecedentes_familiares || null,
        diagnostico: diagnosticoField.value || _ph1?.diagnostico || null,
        conduta: _dilatacao ? null : (condutaField.value || null),
        tratamento: _trat(medicamentosPrescritosField.value)
      };
    }
  }

  // Exames (câmera) — captura preenche somente a aba Refração (nunca Receita de óculos).
  if (temCamera) {
    combinedData.exames = {
      tonometria: {
        od: cameraData.tonometria ? parseClinicalInt(cameraData.tonometria.od) : null,
        oe: cameraData.tonometria ? parseClinicalInt(cameraData.tonometria.oe) : null
      },
      paquimetria: {
        od: cameraData.paquimetria ? parseClinicalInt(cameraData.paquimetria.od) : null,
        oe: cameraData.paquimetria ? parseClinicalInt(cameraData.paquimetria.oe) : null
      },
      refracao: cameraData.refracao
    };
  }

  // Quando a consulta finaliza (áudio fora de dilatação) e a conduta prescreve óculos,
  // sinaliza ao content script para copiar a Refração Dinâmica final (+ Adição e observações
  // de multifocal/bifocal) direto da tela para a aba Receita de óculos.
  if (combinedData.audio && !audioData?.dilatacaoDetectada && condutaPrescreveuOculos(combinedData.audio.conduta)) {
    combinedData.copiarRefracaoParaReceita = {
      tipoLente: tipoLentePrescritaNaConduta(combinedData.audio.conduta),
      imprimir: typeof RECEITA_OCULOS_IMPRIMIR === 'undefined' ? true : RECEITA_OCULOS_IMPRIMIR,
    };
  }

  // 6. Enviar para content script (sem retry com executeScript — evita instâncias duplicadas)
  const requestId = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : `req-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  combinedData.requestId = requestId;

  let injectResp = null;
  let injectTimedOut = false;
  for (let attempt = 1; attempt <= 2; attempt++) {
    injectResp = await sendToTab(tab.id, { action: 'injectAll', data: combinedData },
      { onTimeout: () => { injectTimedOut = true; } });
    if (injectResp === 'CONTEXT_INVALIDATED') {
      showError('Recarregue a aba do SHOSP (F5) e tente novamente.');
      throw new Error('Extension context invalidated');
    }
    if (injectResp) break;
    // Limite estourado: a mensagem CHEGOU e a aba travou no meio. Reenviar só
    // faria esperar outra vez — e parte dos campos pode já estar escrita.
    if (injectTimedOut) {
      showError('O SHOSP não respondeu à injeção. Confira o prontuário: parte dos campos pode ter sido preenchida. Recarregue a aba (F5) antes de injetar de novo.');
      throw new Error('Erro na injeção');
    }
    if (attempt < 2) {
      await new Promise(r => setTimeout(r, 800));
      // ← sem executeScript aqui — content.js já está no manifest
    }
  }

  if (!injectResp) {
    showError('Erro ao injetar dados — content script não respondeu');
    throw new Error('Erro na injeção');
  }

  // 7. Processar resposta
  // (audioDataInjected/cameraDataInjected já foram setados antes dos awaits)
  _setRunningState(false);

  // Recheck de fidelidade: o que foi enviado (console) × o que ficou no prontuário.
  // Só relata — não corrige nada no SHOSP.
  if (injectResp.readback) _recheckInjecao(combinedData, injectResp.readback);

  // Valores que a refoto apagou da ficha: vão por extenso para "Confira estes
  // pontos", junto dos avisos da captura para não substituí-los. Saem de
  // `warnings` antes da faixa que conta "campos não preenchidos".
  const _apagados = (injectResp.warnings || []).filter(w => w.includes('; apaguei '));
  if (_apagados.length) {
    showExamWarnings([...(cameraData?._avisos || []), ..._apagados]);
    injectResp.warnings = injectResp.warnings.filter(w => !_apagados.includes(w));
  }

  if (injectResp.success) {
    if (combinedData.audio) {
      if (audioData?.lado_pendente) {
        LadoTela.injetadoSemResposta();
        delete audioData.lado_pendente; // o áudio já entrou: não retém mais os CIDs da câmera
      }
      await _concluirGuardada();
      _avisarExameContraditorio(_dxAnterior, _dxPosterior, combinedData.examesNormais);
    }
    // v5.1: surfacear warnings clínicos (campos que silenciosamente não
    // puderam ser preenchidos) sem bloquear o sucesso geral.
    if (Array.isArray(injectResp.warnings) && injectResp.warnings.length > 0) {
      console.warn('[InjectAll] Avisos:', injectResp.warnings);
      // Adia a notificação para não sobrescrever o "sucesso" imediato
      setTimeout(() => {
        const banner = document.createElement('div');
        banner.style.cssText = 'background:#fef3c7;color:#92400e;padding:8px 12px;border-radius:6px;font-size:12px;margin-top:8px;';
        banner.textContent = 'Atenção: ' + injectResp.warnings.length + ' campo(s) não foram preenchidos. Veja console para detalhes.';
        const container = document.querySelector('.container') || document.body;
        if (container) {
          container.appendChild(banner);
          setTimeout(() => banner.remove(), 8000);
        }
      }, 1700);
    }
    // Persistir dados de áudio quando a dilatação foi detectada, para que a fase 2
    // possa re-injetá-los caso o SHOSP descarte campos não salvos durante o período.
    // O payload vai para o slot DESTA sessão na fila (criado por
    // processAudioInBackground) — junto com a identidade do prontuário da
    // injeção, usada como rótulo e sanidade na retomada. Slots de OUTROS
    // pacientes em espera nunca são tocados aqui: era exatamente o remove
    // incondicional do modelo antigo que apagava a pausa de quem dilatava
    // quando um paciente intercalado era injetado.
    if (combinedData.audio && audioData?.dilatacaoDetectada) {
      const _slotId = dilatacaoPausaAtualId || _phase1Data?.id || null;
      const _patch = {
        audio: combinedData.audio,
        ts: Date.now(),
        motivo: 'dilatacao',
        retomar: false,
        tabUrl: tab?.url || null,
        tabTitle: tab?.title || null,
        // CIDs que a fase 1 já lançou nesta ficha. A fase 2 os restaura para não
        // relançá-los (resetSession() zera a memória a cada gravação nova).
        cids: [..._cidsLancadosNaSessao],
        exameNormal: { ..._exameNormalInjetado },
      };
      try {
        const _atualizado = _slotId ? await DilatacaoPausas.atualizar(_slotId, _patch) : null;
        if (!_atualizado) {
          // Slot não localizado (sessão fora de ordem) — criar para não perder a fase 1
          await DilatacaoPausas.criar({
            ..._patch,
            transcript: _phase1Data?.transcript || recognizedText || '',
          });
        }
        console.log('[InjectAll] Dados da fase 1 (dilatação) salvos no slot da fila para re-injeção pós-dilatação.');
      } catch (_e) { console.warn('[InjectAll] Falha ao persistir slot de dilatação (não-fatal):', _e?.message); }
    } else if (_phase1Data && combinedData.audio) {
      // Fase 2 concluída (injeção de ÁUDIO sem dilatação): consumir SOMENTE o
      // slot retomado deste paciente. Injeção só de câmera (OCR capturado no
      // meio da fase 2) NÃO consome — a transcrição da fase 1 ainda será
      // anexada quando a gravação da fase 2 terminar.
      try { await DilatacaoPausas.remover(_phase1Data.id); } catch (_e) { /* não-fatal */ }
      try { await ConsultasGuardadas.removerPorDilatacao(_phase1Data.id); } catch (_e) { /* não-fatal */ }
      console.log('[InjectAll] Fase 2 concluída — pausa retomada removida da fila.');
    }

    if (injectResp.receitaOculosCopied === true) {
      const impSuffix = injectResp.receitaOculosImpresso === true ? ' e impressa' : '';
      if (injectResp.receitaOculosCopyReason === 'copied_partial') {
        console.log(`[InjectAll] Receita de óculos preenchida parcialmente${impSuffix ? ' e enviada para impressão' : ''} — campos já ocupados foram preservados.`);
        showSuccess(`Dados injetados! Campos em branco da Receita de óculos preenchidos${impSuffix}.`);
      } else {
        console.log(`[InjectAll] Receita de óculos preenchida a partir da Refração Dinâmica${impSuffix ? ' e enviada para impressão' : ''}.`);
        showSuccess(`Dados injetados! Receita de óculos copiada da Refração${impSuffix}.`);
      }
      const queriaImprimir = typeof RECEITA_OCULOS_IMPRIMIR === 'undefined' ? true : RECEITA_OCULOS_IMPRIMIR;
      if (queriaImprimir && !injectResp.receitaOculosImpresso && injectResp.receitaOculosPrintDiag) {
        console.warn('[InjectAll] Receita de óculos copiada, mas botão de imprimir não foi encontrado:', JSON.stringify(injectResp.receitaOculosPrintDiag));
      }
    } else {
      if (injectResp.receitaOculosCopyReason === 'receita_ja_preenchida') {
        console.log('[InjectAll] Receita de óculos já preenchida manualmente — mantida sem sobrescrever.');
      } else if (injectResp.receitaOculosCopyReason === 'refracao_vazia') {
        console.log('[InjectAll] Refração Dinâmica vazia — Receita de óculos não preenchida.');
      }
      showSuccess();
    }
    // Remédios lidos pela câmera durante a consulta: entram DEPOIS da injeção (que
    // escreve por cima dos campos) e ANTES da cadeia de CID. Gravando = esta injeção é
    // de uma consulta anterior; os remédios guardados são do paciente atual.
    if (combinedData.audio && !isRecording && typeof lancarRemediosPendentes === 'function') {
      await lancarRemediosPendentes(tab, combinedData.audio.tipo);
    }
    injectAll._cidPendente = true;
    setTimeout(() => {
      injectAll._cidPendente = false;
      // Outra consulta começou neste meio segundo: limpar aqui apagaria os dados dela.
      if (_sessaoInjecao !== _sessaoConsulta) return;
      // Capturar campo de diagnóstico ANTES do clearAll (os valores são preservados,
      // mas garantir referência antes de qualquer side-effect)
      const cidField = combinedData.audio
        ? (diagnosticoField?.value?.trim()
            ? diagnosticoField
            : diagnosticoRetornoField?.value?.trim() ? diagnosticoRetornoField : null)
        : null;
      console.log('[AutoCID] campo:', cidField ? (cidField === diagnosticoField ? 'diagnosticoField' : 'diagnosticoRetornoField') : 'nenhum', '| valor:', cidField?.value?.slice(0, 80));

      // Capturar CIDs de refração do OCR antes do clearAll (cameraData será apagado)
      const ocrCids = (combinedData.exames && cameraData?.cid_refracao?.length)
        ? [...cameraData.cid_refracao]
        : [];
      // Persistir os específicos do ticket: a passada de áudio (entrevista) que vem
      // DEPOIS sobrescreve o diagnosticoField com o diagnóstico dela (ex: H52.9 via
      // displayAudioResults) e cameraData já foi anulado pelo clearAll da câmera —
      // sem persistir, H52.0/H52.2 se perdem (regressão do log 2026-07-27).
      if (ocrCids.length) _pendingOcrRefracaoCids = [...ocrCids];

      // CIDs a mesclar: os do OCR desta passada OU, numa passada de áudio, os CIDs
      // refrativos pendentes de uma passada de câmera anterior do mesmo paciente.
      // Áudio retido: o campo ainda tem o diagnóstico sem conferência; os CIDs do
      // ticket ficam pendentes e entram junto com ele.
      const cidsToMerge = _audioRetido ? [] : ocrCids.length
        ? ocrCids
        : (combinedData.audio && _pendingOcrRefracaoCids.length ? [..._pendingOcrRefracaoCids] : []);

      clearAll({
        clearAudio: !!combinedData.audio,
        clearCamera: !!combinedData.exames
      });

      // Mesclar CIDs do OCR ao campo de diagnóstico (deduplicados contra CIDs de áudio)
      let novosCids = [];
      const cidTarget = cidField || (cidsToMerge.length ? diagnosticoField : null);
      if (cidsToMerge.length && cidTarget) {
        // Base de deduplicação = o que ainda está no campo + o que JÁ FOI LANÇADO
        // nesta consulta. A segunda parcela é indispensável: quando a entrevista
        // vem antes do OCR, a cadeia de handleSearchCid já esvaziou o campo e o
        // campo sozinho não prova nada (H52.2 duplicado, log 2026-07-29).
        const existingCodes = new Set([
          ..._cidsLancadosNaSessao,
          ...(cidTarget.value || '').split(/\n|,|;/).map(t => _cidKey(t)).filter(Boolean),
        ]);
        novosCids = cidsToMerge.filter(cid => !existingCodes.has(_cidKey(cid)));
        const _jaLancados = cidsToMerge.filter(cid => existingCodes.has(_cidKey(cid)));
        if (_jaLancados.length) {
          console.log('[AutoCID-OCR] CIDs ignorados (já lançados nesta consulta):', _jaLancados);
        }
        if (novosCids.length) {
          cidTarget.value = [cidTarget.value, ...novosCids].filter(Boolean).join('\n');
          console.log('[AutoCID-OCR] CIDs de refração adicionados:', novosCids);
        }
      }
      // Passada de áudio consumiu os pendentes — não devem vazar p/ o próximo paciente.
      if (combinedData.audio) _pendingOcrRefracaoCids = [];

      // Retificação: remove H52.9 (refração NE) quando já há CID refrativo específico
      // no diagnóstico (vindo do OCR ou da própria entrevista).
      if (cidTarget && cidTarget.value) {
        const reconciled = _dropUnspecifiedRefraction(cidTarget.value);
        if (reconciled !== cidTarget.value) {
          cidTarget.value = reconciled;
          console.log('[AutoCID] H52.9 removido — CID refrativo específico presente no diagnóstico');
        }
      }

      // Auto-buscar CID após injeção.
      // Dispara apenas se: havia CIDs de áudio (cidField) OU novos CIDs de OCR foram adicionados.
      // Evita segunda chamada a handleSearchCid quando injectAll de câmera detecta que
      // diagnosticoField ainda tem os CIDs de áudio (já processados pela primeira chamada).
      const activeField = (cidField?.value?.trim() ? cidField : null)
        || (novosCids.length && cidTarget?.value?.trim() ? cidTarget : null);
      if (activeField) {
        _startCidChain(); // início de cadeia — zera recusados e reagendados
        setTimeout(() => { if (_sessaoInjecao === _sessaoConsulta) handleSearchCid(activeField); }, 300);
      }
    }, 500);
    return true;
  } else {
    console.warn('[InjectAll] Injeção não sucedida (success=false). Revertendo flags para permitir nova tentativa.');
    if (temAudio) audioDataInjected = false;
    if (temCamera) cameraDataInjected = false;
    showError('Alguns campos não foram preenchidos');
    return false;
  }

  } catch (err) {
    // Reverter flags early em caso de qualquer erro
    if (temAudio) audioDataInjected = false;
    if (temCamera) cameraDataInjected = false;
    _setRunningState(false);
    throw err;
  }
}

// Helper: enviar mensagem para tab com tratamento de erros
// Retorna:
//   'CONTEXT_INVALIDATED' — extensão foi recarregada/atualizada; o sidepanel deve pedir F5
//   null                  — sem resposta: erro transiente (SPA ainda carregando, content
//                           script reiniciando) OU limite de tempo estourado (aba travada)
//   <resp>                — resposta normal do content script
// silent=true suprime o warn para erros transientes esperados (ex: checkPage retries)

// Recheck de fidelidade (src/agents/recheck-agent.js): compara o payload enviado
// com o readback do prontuário. Só registra no console e avisa — não corrige nada.
//
// Até 2026-11-10 este recheck NUNCA rodou no painel: recheck-agent.js e
// o antigo agente de medicamentos (removido em 2026-12) declaravam `const _Contrato` no topo, e scripts clássicos
// dividem um escopo só — o segundo falhava ao carregar ("Identifier '_Contrato'
// has already been declared") e RecheckAgent ficava indefinido, caindo em silêncio
// no `return null` abaixo. Por isso o aviso quando ele falta, e o try/catch: é
// código que só relata, e a estreia dele não pode derrubar uma injeção já feita.
function _recheckInjecao(enviado, readback) {
  if (typeof RecheckAgent === 'undefined') {
    console.warn('[Recheck] RecheckAgent não carregou — a conferência enviado × prontuário NÃO foi feita. Veja erros de carregamento no console do painel.');
    return null;
  }
  try {
    const r = RecheckAgent.conferirFidelidade(RecheckAgent.montarEnviado(enviado), readback);
    const titulo = `[Recheck] ${r.conferidos} linha(s) conferida(s), ${r.divergencias.length} divergência(s)`;
    console.groupCollapsed(titulo);
    if (r.divergencias.length) console.table(r.divergencias);
    if (r.naoVerificaveis.length) console.log('[Recheck] não verificável (aba fora do DOM):', r.naoVerificaveis);
    console.groupEnd();
    return r;
  } catch (e) {
    console.warn('[Recheck] falhou ao conferir (a injeção em si não foi afetada):', e && e.message);
    return null;
  }
}

/**
 * Quanto esperar a resposta do content script, por ação. Sem limite, uma aba que
 * recebe a mensagem e nunca responde (página congelada pelo economizador do
 * Chrome, handler preso num await) deixava a promise pendurada para sempre: a
 * sondagem `checkPage` roda em Promise.all, então UMA aba muda travava a injeção
 * inteira sem mensagem nenhuma.
 *
 * Os limites são folgados de propósito — as esperas internas do content script
 * são de poucos segundos por passo. Estourar o limite significa "travou", não
 * "está lento".
 */
function _sendToTabTimeoutMs(action) {
  switch (action) {
    case 'checkPage':        // sondagem: resposta síncrona
    case 'setInjectedCids':  // idempotente, resposta síncrona
      return 5000;
    case 'injectAll':        // percorre abas, Froala, readback
      return 180000;
    default:                 // searchCid, exames, refração estática, OCT, dumps
      return 60000;
  }
}

/**
 * @param {{ silent?: boolean, timeoutMs?: number, onTimeout?: Function }} [opts]
 *   onTimeout — chamado quando o limite estoura (a promise resolve null, a mesma
 *   forma de "sem resposta"); serve para quem precisa NÃO reenviar depois disso.
 */
function sendToTab(tabId, message, opts) {
  // Sem desestruturar na assinatura: o _extractFn dos testes acha o corpo pela
  // primeira chave depois do nome.
  const silent = !!(opts && opts.silent);
  const timeoutMs = opts && opts.timeoutMs;
  const onTimeout = opts && opts.onTimeout;
  return new Promise(resolve => {
    const action = message && message.action;
    const limite = (typeof timeoutMs === 'number' && timeoutMs > 0) ? timeoutMs : _sendToTabTimeoutMs(action);
    let encerrado = false;
    const timer = setTimeout(() => {
      if (encerrado) return;
      encerrado = true;
      // Sempre avisa, mesmo com silent: travamento não é erro transiente esperado.
      console.warn(`[sendToTab] tab=${tabId} action=${action} sem resposta em ${Math.round(limite / 1000)}s — a aba do SHOSP não respondeu`);
      if (typeof onTimeout === 'function') { try { onTimeout(); } catch (_e) { /* aviso nunca derruba o envio */ } }
      resolve(null);
    }, limite);

    chrome.tabs.sendMessage(tabId, message, (resp) => {
      // Ler lastError mesmo depois do limite: sem a leitura o Chrome registra
      // "Unchecked runtime.lastError" no console.
      const lastError = chrome.runtime.lastError;
      if (encerrado) return; // resposta atrasada — o chamador já seguiu
      encerrado = true;
      clearTimeout(timer);
      if (lastError) {
        const errMsg = lastError.message || '';
        const err = errMsg.toLowerCase();
        if (err.includes('context invalidated') || err.includes('extension context')) {
          // Contexto da extensão foi destruído — única situação que exige F5
          if (!silent) console.warn(`[sendToTab] tab=${tabId} action=${message.action} erro: ${errMsg}`);
          resolve('CONTEXT_INVALIDATED');
        } else {
          // "Receiving end does not exist" — content script ainda não carregou (SPA nav ou tab recém-criada)
          if (!silent) console.warn(`[sendToTab] tab=${tabId} action=${message.action} erro: ${errMsg}`);
          resolve(null);
        }
      } else {
        resolve(resp);
      }
    });
  });
}

// ============================================================================
// LIMPEZA
// ============================================================================

function clearAll(options = { clearAudio: true, clearCamera: true }) {
  try {
    const clearAudio = options.clearAudio !== false;
    const clearCamera = options.clearCamera !== false;

    // ── 1. Resetar dados ──
    if (clearAudio) {
      if (typeof LadoTela !== 'undefined') LadoTela.fechar();
      audioData = null;
      audioDataInjected = false;
    }
    if (clearCamera) {
      cameraData = null;
      cameraDataInjected = false;
    }

    // ── 2. Resetar flags de gatilhos (SOMENTE se NÃO está gravando) ──
    // Subconjunto INTENCIONAL: lenteLimpaDetectada, consultaEncerradaDetectada
    // e despedidaNaSessao NÃO são zeradas aqui (só no resetSession da próxima
    // gravação) — são sticky da sessão. Para adicionar flag nova: registrar em
    // SESSION_FLAG_DEFAULTS (sidepanel-constants.js), criar o hook em
    // sidepanel-hooks.js e decidir se ela entra neste reset parcial.
    if (clearAudio && !isRecording) {
      SessionFlags.examesNormaisInjetados = false;
      SessionFlags.blefariteInjetada = false;
      SessionFlags.fundoscopiaDetectada = false;
      SessionFlags.receitaOlhoIrritadoInjetada = false;
      SessionFlags.catarataDetectada = false;
      SessionFlags.catarataGrau = null;
      SessionFlags.lioDetectada = false;
      SessionFlags.lioLado = null;
      SessionFlags.opacidadeCapsulaDetectada = false;
      SessionFlags.dilatacaoDetectada = false;
      SessionFlags.fase2DilatacaoAtiva = false;
      lastTriggerTime = 0;
      if (stopCommandTimeout) { clearTimeout(stopCommandTimeout); stopCommandTimeout = null; }
      stopPendingInfo = null;
      stopGateOffset = 0;
      stopGateBlockCount = 0;
      recognizedText = '';
    }

    // dilatacaoDetectada também é resetada se limpar câmera sem áudio
    // (evita que flag de sessão anterior suprima conduta da próxima gravação)
    if (clearCamera && !clearAudio && !isRecording) {
      SessionFlags.dilatacaoDetectada = false;
    }

    // ── 4. Limpar campos de áudio ──
    // Guard: não limpar campos se gravação ativa (protege dados injetados manualmente)
    if (clearAudio && !isRecording) {
      // diagnosticoField e diagnosticoRetornoField são preservados para permitir
      // busca de CID após a injeção. São limpos quando o campo fica vazio após
      // todos os termos serem processados por handleSearchCid.
      const audioFields = [hdaField, medicacoesField, antecedentesOftField, doencasSistemicasField,
        antecedentesFamField, retornoField, medicacoesRetornoField, condutaField,
        medicamentosPrescritosField, condutaRetornoField, medicamentosPrescritosRetornoField];
      audioFields.forEach(f => { if (f) f.value = ''; });
      // NÃO remover o clinicalWarningBanner aqui: este clearAll é o AUTOMÁTICO
      // pós-injeção, que roda ~1,5s depois da análise. Removê-lo aqui apagaria o
      // aviso (ex: biomicroscopia em branco) antes de o médico conseguir lê-lo —
      // justamente no momento em que o campo acabou de entrar vazio no prontuário.
      // O banner morre só na fronteira de PACIENTE (limpeza manual / nova gravação).
      hideResults();
    }

    // ── 5. Limpar campos de exames ──
    if (clearCamera) {
      ['tonoOdField', 'tonoOeField', 'paquiOdField', 'paquiOeField',
        'refOdEsf', 'refOdCil', 'refOdEixo', 'refOeEsf', 'refOeCil', 'refOeEixo'].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.value = '';
        });
      
      if (examFieldsContainer) examFieldsContainer.classList.add('hidden');
      if (tonometriaSection) tonometriaSection.classList.add('hidden');
      if (paquimetriaSection) paquimetriaSection.classList.add('hidden');
      if (refracaoSection) refracaoSection.classList.add('hidden');

      const banner = document.getElementById('refractionWarningBanner');
      if (banner) banner.remove();
      pendingRefractionConfirmation = false;
    }

    if (clearAudio && clearCamera) {
      if (dataSummary) dataSummary.classList.add('hidden');
      if (actionButtons) actionButtons.classList.add('hidden');
    } else {
      updateDataSummary();
    }

    if (processingIndicator) processingIndicator.classList.add('hidden');

    // ── 10. Resetar timer visual ──
    if (clearAudio && !isRecording) {
      seconds = 0;
      if (timerText) {
        timerText.textContent = '00:00';
        timerText.classList.add('hidden');
      }
      if (statusText) {
        statusText.textContent = 'Clique para iniciar o ditado';
        statusText.style.color = '';
        statusText.style.fontWeight = 'normal';
      }
      if (recordBtn) recordBtn.classList.remove('recording');
    }

    if (clearCamera && cameraStatusText) {
      cameraStatusText.textContent = 'Aponte para o ticket TOPCON ou autorefrator';
      cameraStatusText.style.color = '';
    }

    // Privacidade: remover dados de raciocínio da IA do storage local
    if (clearAudio) {
      chrome.storage.local.remove(['lastGeminiReasoning', 'lastGeminiDate']);
    }

    // Limpeza manual (novo paciente): DESARMAR qualquer retomada pendente —
    // a próxima gravação volta a ser paciente novo. As pausas em si ficam na
    // fila (outros pacientes seguem dilatando); descarte individual é pelo ✕
    // da sala de espera. O clearAll automático pós-injeção não passa a opção.
    if (options.discardDilatacao === true) {
      try { DilatacaoPausas.desmarcarRetomadas(); } catch (_e) { /* não-fatal */ }
      // Novo paciente: a memória de CIDs lançados não pode atravessar fichas —
      // senão um CID legítimo do próximo paciente seria silenciosamente ignorado.
      _cidsLancadosNaSessao = new Set();
      // Fronteira de paciente: o aviso clínico da consulta anterior sai de cena.
      const _warnBanner = document.getElementById('clinicalWarningBanner');
      if (_warnBanner) _warnBanner.remove();
      _bioOrfaSnapshot = null;
      if (typeof limparRemediosCamera === 'function') limparRemediosCamera();
      _exameNormalInjetado = { biomicroscopia: null, fundoscopia: null };
      limparAvisosConsulta();
    }

    console.log('[ClearAll] Limpeza concluída', options);

  } catch (error) {
    console.error('[ClearAll] Erro:', error);
  }
}

// ============================================================================
// FEEDBACK VISUAL
// ============================================================================

// successMessage é um elemento COMPARTILHADO (sucesso, erro, "buscando", e o
// aviso persistente de CIDs recusados). Cada feedback transitório armava seu
// próprio setTimeout de hide sem cancelar os anteriores — então um toast antigo
// podia esconder um aviso posterior. Centralizar num único slot (clear-antes-de-
// set) garante que só há um timer pendente e que o aviso persistente possa
// cancelá-lo. Passar delay=0 (ou omitir o arm) deixa a mensagem fixa.
function _armHideSuccess(delay = 3000) {
  if (successMessage._hideTimer) clearTimeout(successMessage._hideTimer);
  successMessage._hideTimer = setTimeout(() => {
    successMessage.classList.add('hidden');
    successMessage._hideTimer = null;
  }, delay);
}

function showSuccess(message = 'Dados injetados com sucesso!') {
  successMessage.classList.remove('hidden');
  successMessage.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg><span></span>';
  const span = successMessage.querySelector('span');
  if (span) span.textContent = message;
  successMessage.style.background = '#dcfce7';
  successMessage.style.color = '#166534';
  _armHideSuccess();
  // Nota: chrome.notifications não funciona em sidepanels, apenas feedback visual acima
}

function showError(message) {
  successMessage.classList.remove('hidden');
  successMessage.innerHTML = '<span>' + message + '</span>';
  successMessage.style.background = '#fee2e2';
  successMessage.style.color = '#991b1b';
  _armHideSuccess();
}

// Monta a mensagem PERSISTENTE de CIDs recusados pelo SHOSP. Pura (testável):
// retorna null quando não há falhas. Ver _surfaceFailedCids para a exibição.
function _formatFailedCidsMessage(failed) {
  if (!failed || !failed.length) return null;
  const lista = failed.map(c => String(c).trim()).filter(Boolean);
  if (!lista.length) return null;
  const s = lista.length > 1 ? 's' : '';
  return `⚠️ ${lista.length} CID${s} não aceito${s} pelo SHOSP — adicione manualmente: ${lista.join(', ')}`;
}

// Exibe (sem auto-hide) os CIDs que o SHOSP recusou durante a cadeia e consome
// o acumulador. Cancela qualquer hide pendente para o aviso não sumir em 3s.
function _surfaceFailedCids() {
  const msg = _formatFailedCidsMessage(handleSearchCid._failed);
  handleSearchCid._failed = [];
  handleSearchCid._requeued = new Set(); // fim de cadeia — a próxima começa do zero
  if (!msg) return;
  if (successMessage._hideTimer) { clearTimeout(successMessage._hideTimer); successMessage._hideTimer = null; }
  successMessage.classList.remove('hidden');
  successMessage.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg><span>' + msg + '</span>';
  successMessage.style.background = '#fef3c7';
  successMessage.style.color = '#92400e';
  // Sem _armHideSuccess: persistente até a próxima ação de feedback.
}

// ============================================================================
// INJEÇÃO DIRETA (durante gravação, sem parar)
// ============================================================================

async function _getShospTab() {
  const tabs = await chrome.tabs.query({ url: '*://*.shosp.com.br/*' });
  if (!tabs.length) return null;
  // Prefere a aba com o prontuário aberto; cai para tabs[0] se a sondagem falhar
  // (injeções diretas durante a gravação não devem bloquear por erro de sondagem).
  try {
    return (await selectShospTab(tabs, { retries: 0, reinject: false })) || tabs[0];
  } catch (_e) {
    return tabs[0];
  }
}

async function injectExamesNormaisDirect() {
  const tab = await _getShospTab();
  if (!tab) { statusText.textContent = 'Gravando... (Shosp não encontrado)'; return; }
  const textos = {
    biomicroscopia: getBiomicroscopiaComLente(BIOMICROSCOPIA_NORMAL),
    fundoscopia: SessionFlags.fundoscopiaDetectada ? FUNDOSCOPIA_NORMAL : null,
  };
  // Marcado antes do envio: a análise pode terminar primeiro, e apagar confere o texto.
  _exameNormalInjetado = textos;
  const response = await sendToTab(tab.id, { action: 'injectExamesNormais', data: textos });
  if (response?.success) {
    statusText.textContent = 'Gravando... (exames injetados)';
    setTimeout(() => { if (isRecording) statusText.textContent = 'Gravando...'; }, 2000);
  } else {
    statusText.textContent = 'Gravando... (exames não injetados)';
  }
}

async function injectBlefariteDirect() {
  const tab = await _getShospTab();
  if (!tab) { statusText.textContent = 'Gravando... (Shosp não encontrado)'; return; }
  const response = await sendToTab(tab.id, {
    action: 'injectExamesNormais',
    data: {
      biomicroscopia: getBiomicroscopiaComLente(BIOMICROSCOPIA_BLEFARITE),
      // O fundo não foi dito aqui; se a fala o sustentar, injectAll o escreve no fim.
      fundoscopia: null,
    },
  });
  if (response?.success) {
    statusText.textContent = 'Gravando... (biomicroscopia da blefarite injetada)';
    setTimeout(() => { if (isRecording) statusText.textContent = 'Gravando...'; }, 2000);
  } else {
    statusText.textContent = 'Gravando... (exame não injetado)';
  }
}

/**
 * Congela os textos de biomicroscopia (blefarite e olho calmo) já resolvidos com a
 * lente dinâmica (catarata/LIO/opacidade) antes que o clearAll automático zere as flags.
 */
function _prepararSnapshotBioOrfa(dados) {
  const prev = {
    lioDetectada: SessionFlags.lioDetectada,
    lioLado: SessionFlags.lioLado,
    opacidadeCapsulaDetectada: SessionFlags.opacidadeCapsulaDetectada,
    catarataDetectada: SessionFlags.catarataDetectada,
    catarataGrau: SessionFlags.catarataGrau,
  };
  try {
    if (!SessionFlags.lioDetectada && !SessionFlags.opacidadeCapsulaDetectada && dados) {
      const pf = parsePseudofaciaFromDados(dados);
      if (pf.detected && pf.lado) {
        SessionFlags.lioDetectada = true;
        SessionFlags.lioLado = pf.lado;
      }
    }
    if (!SessionFlags.catarataDetectada && !SessionFlags.lioDetectada && !SessionFlags.opacidadeCapsulaDetectada && dados && dados.diagnostico) {
      const cat = parseCatarataFromDiagnostico(dados.diagnostico);
      if (cat.detected) {
        SessionFlags.catarataDetectada = true;
        if (!SessionFlags.catarataGrau && cat.grau) SessionFlags.catarataGrau = cat.grau;
      }
    }
    _bioOrfaSnapshot = {
      blefarite: getBiomicroscopiaComLente(BIOMICROSCOPIA_BLEFARITE),
      normal:    getBiomicroscopiaComLente(BIOMICROSCOPIA_NORMAL),
    };
  } finally {
    SessionFlags.lioDetectada = prev.lioDetectada;
    SessionFlags.lioLado = prev.lioLado;
    SessionFlags.opacidadeCapsulaDetectada = prev.opacidadeCapsulaDetectada;
    SessionFlags.catarataDetectada = prev.catarataDetectada;
    SessionFlags.catarataGrau = prev.catarataGrau;
  }
  return _bioOrfaSnapshot;
}

/**
 * Injeta apenas o campo Biomicroscopia no SHOSP a partir do botão de 1 clique
 * no banner de aviso clínico, sem alterar Fundoscopia nem disparar clearAll.
 */
async function injectBiomicroscopiaManual(textoBio) {
  if (!textoBio) return { ok: false, error: 'Texto de biomicroscopia vazio.' };
  const tab = await _getShospTab();
  if (!tab) return { ok: false, error: 'Aba do SHOSP não encontrada.' };
  const response = await sendToTab(tab.id, {
    action: 'injectExamesNormais',
    data: {
      biomicroscopia: textoBio,
      fundoscopia: null,
    },
  });
  if (response === 'CONTEXT_INVALIDATED') {
    return { ok: false, error: 'Extensão recarregada — atualize a aba do SHOSP (F5) e tente novamente.' };
  }
  if (!response) return { ok: false, error: 'Sem resposta da aba do SHOSP.' };
  if (response.success) return { ok: true };
  return { ok: false, error: response.error || 'Biomicroscopia não foi injetada.' };
}

/** @returns {Promise<boolean>} true se a receita entrou (false → "Tentar de novo") */
async function injectReceitaOlhoIrritadoDirect() {
  const pref = isRecording ? 'Gravando...' : 'Processando...';
  const tab = await _getShospTab();
  if (!tab) { statusText.textContent = `${pref} (Shosp não encontrado)`; return false; }
  const response = await sendToTab(tab.id, {
    action: 'injectReceitaOlhoIrritado',
    data: { receita: RECEITA_OLHO_IRRITADO },
  });
  const entrou = !!(response && response.success);
  if (!entrou) console.warn('[ReceitaOlhoIrritado] Não inserida — motivo:', (response && (response.reason || response.error)) || response || 'sem resposta');
  statusText.textContent = entrou
    ? `${pref} (receita de olho irritado inserida${response.impresso ? ' e impressa' : ''})`
    : `${pref} (receita de olho irritado não inserida)`;
  setTimeout(() => { if (isRecording) statusText.textContent = 'Gravando...'; }, 3000);
  return entrou;
}

/** Receita que ainda não saiu: mostra qual é e o botão para imprimir antes da hora. */
function mostrarReceitaPendente(texto, rotulo, aoClicar) {
  limparReceitaPendente();
  const caixa = document.createElement('div');
  caixa.id = 'receitaPendente';
  caixa.className = 'aviso-consulta';
  const linha = document.createElement('div');
  linha.textContent = texto;
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'btn btn-primary';
  botao.textContent = rotulo;
  botao.addEventListener('click', aoClicar);
  caixa.appendChild(linha);
  caixa.appendChild(botao);
  const vizinho = document.getElementById('consultasGuardadasContainer');
  vizinho.parentNode.insertBefore(caixa, vizinho);
}

function limparReceitaPendente() {
  const el = document.getElementById('receitaPendente');
  if (el) el.remove();
}

/** Aviso que fica na tela (sem sumir sozinho) para conferir a receita já impressa. */
function showReceitaConferirAviso(msg) {
  limparReceitaConferirAviso();
  const banner = document.createElement('div');
  banner.id = 'receitaConferirBanner';
  banner.setAttribute('style', 'background:#fee2e2;border:1px solid #dc2626;border-radius:8px;padding:10px 12px;margin:10px 0;color:#991b1b;font-weight:700;font-size:13px');
  banner.textContent = msg;
  if (statusText && statusText.parentNode) statusText.parentNode.insertBefore(banner, statusText.nextSibling);
  else document.body.appendChild(banner);
}

function limparReceitaConferirAviso() {
  const el = document.getElementById('receitaConferirBanner');
  if (el && typeof el.remove === 'function') el.remove();
}

/**
 * Tratamento da blefarite durante a gravação: escolhe no SHOSP o texto padrão
 * da receita (RECEITA_BLEFARITE_MODELOS) pelo nome exato e, se
 * RECEITA_BLEFARITE_IMPRIMIR, manda imprimir logo depois (só se o texto entrou).
 * @param {string} variante 'simples'|'colirio'|'higiene', com '_gel' se o produto é gel
 * @returns {Promise<boolean>} true se o texto padrão foi inserido
 */
async function injectReceitaBlefariteDirect(variante) {
  // Variante sem modelo não cai no xampu: outra receita impressa é pior que nenhuma.
  const modelo = RECEITA_BLEFARITE_MODELOS[variante];
  if (!modelo) {
    console.warn(`[ReceitaBlefarite] Sem texto padrão para a variante "${variante}" — nada inserido.`);
    return false;
  }
  const pref = isRecording ? 'Gravando...' : 'Processando...';
  const tab = await _getShospTab();
  if (!tab) {
    console.warn('[ReceitaBlefarite] Aba do SHOSP não encontrada.');
    statusText.textContent = `${pref} (Shosp não encontrado)`;
    return false;
  }
  const response = await sendToTab(tab.id, { action: 'injectReceitaTextoPadrao', data: { modelo, imprimir: RECEITA_BLEFARITE_IMPRIMIR } });
  const voltar = (ms) => setTimeout(() => { if (isRecording) { statusText.textContent = 'Gravando...'; statusText.style.color = '#ef4444'; } }, ms);
  if (response === 'CONTEXT_INVALIDATED') {
    console.warn('[ReceitaBlefarite] Contexto da extensão invalidado — dê F5 na aba do SHOSP.');
    statusText.textContent = `${pref} (dê F5 no SHOSP para a receita da blefarite)`;
    voltar(4000);
    return false;
  }
  if (!response) {
    console.warn('[ReceitaBlefarite] SHOSP não respondeu.');
    statusText.textContent = `${pref} (SHOSP não respondeu — receita da blefarite não inserida)`;
    voltar(4000);
    return false;
  }
  if (response.success) {
    console.log(`[ReceitaBlefarite] Texto padrão inserido: "${modelo}" (variante ${variante})${response.impresso ? ' e enviado para impressão' : ''}`);
    statusText.textContent = /^colirio/.test(variante)
      ? `${pref} (receita da blefarite com colírio inserida${response.impresso ? ' e impressa' : ''})`
      : /^higiene/.test(variante)
        ? `${pref} (receita de higiene + lubrificante inserida${response.impresso ? ' e impressa' : ''})`
        : `${pref} (receita da blefarite inserida${response.impresso ? ' e impressa' : ''})`;
    voltar(3000);
    return true;
  }
  console.warn(`[ReceitaBlefarite] Não inserida — motivo: ${response.reason || 'desconhecido'}` +
    (response.disponiveis ? ` | textos padrão vistos: ${JSON.stringify(response.disponiveis)}` : '') +
    (response.error ? ` (${response.error})` : ''));
  if (response.diag) console.warn('[ReceitaBlefarite] Diagnóstico do menu de texto padrão:', JSON.stringify(response.diag));
  statusText.textContent = response.reason === 'modelo_nao_encontrado'
    ? `${pref} (texto padrão "${modelo}" não achado no SHOSP)`
    : `${pref} (receita da blefarite não inserida)`;
  voltar(4000);
  return false;
}

/**
 * Declaração de comparecimento durante a gravação: na aba Atestados do SHOSP,
 * "Adicionar atestado padrão" → atestado de comparecimento da MANHÃ ou da
 * TARDE (relógio da máquina) → imprime (ATESTADO_COMPARECIMENTO_IMPRIMIR).
 * @param {Date} [agora] relógio (só para teste)
 * @returns {Promise<boolean>} true se o atestado entrou
 */
async function injectAtestadoComparecimentoDirect(agora) {
  const periodo = periodoAtestadoComparecimento(agora);
  const modelo = ATESTADO_COMPARECIMENTO_MODELOS[periodo];
  const pref = isRecording ? 'Gravando...' : 'Processando...';
  const voltar = (ms) => setTimeout(() => { if (isRecording) { statusText.textContent = 'Gravando...'; statusText.style.color = '#ef4444'; } }, ms);
  console.log(`[AtestadoComparecimento] Período ${periodo === 'manha' ? 'MANHÃ' : 'TARDE'} (hora ${(agora && typeof agora.getHours === 'function' ? agora : new Date()).getHours()}h, corte ${ATESTADO_COMPARECIMENTO_CORTE_HORA}h) → "${modelo}"`);
  const tab = await _getShospTab();
  if (!tab) {
    console.error('[AtestadoComparecimento] Aba do SHOSP não encontrada.');
    statusText.textContent = `${pref} (Shosp não encontrado)`;
    return false;
  }
  const response = await sendToTab(tab.id, {
    action: 'injectAtestadoComparecimento',
    data: { modelo, imprimir: ATESTADO_COMPARECIMENTO_IMPRIMIR },
  });
  if (response === 'CONTEXT_INVALIDATED') {
    console.error('[AtestadoComparecimento] Contexto da extensão invalidado — dê F5 na aba do SHOSP.');
    statusText.textContent = `${pref} (dê F5 no SHOSP para o atestado de comparecimento)`;
    voltar(4000);
    return false;
  }
  if (!response) {
    console.error('[AtestadoComparecimento] SHOSP não respondeu.');
    statusText.textContent = `${pref} (SHOSP não respondeu — atestado não inserido)`;
    voltar(4000);
    return false;
  }
  if (response.success) {
    console.log(`[AtestadoComparecimento] Inserido: "${modelo}"${response.impresso ? ' e enviado para impressão' : ''}`);
    // Também no arquivo de erros (sem fala): confirma que o caminho inteiro rodou.
    try {
      if (typeof self !== 'undefined' && self.ShospErrorLog) {
        self.ShospErrorLog.registrar('info', [`[AtestadoComparecimento] Inserido (${periodo})${response.impresso ? ' e impresso' : ''}`]);
      }
    } catch (_e) { /* só diagnóstico */ }
    if (ATESTADO_COMPARECIMENTO_IMPRIMIR && !response.impresso) {
      console.error(`[AtestadoComparecimento] Não impresso — motivo: ${response.printReason || 'desconhecido'}`);
    }
    statusText.textContent = `${pref} (atestado de comparecimento da ${periodo === 'manha' ? 'manhã' : 'tarde'} inserido${response.impresso ? ' e impresso' : ''})`;
    voltar(3000);
    return true;
  }
  console.error(`[AtestadoComparecimento] Não inserido — motivo: ${response.reason || 'desconhecido'}` +
    (response.disponiveis ? ` | atestados vistos: ${JSON.stringify(response.disponiveis)}` : '') +
    (response.error ? ` (${response.error})` : ''));
  statusText.textContent = response.reason === 'modelo_nao_encontrado'
    ? `${pref} (atestado "${modelo}" não achado no SHOSP)`
    : `${pref} (atestado de comparecimento não inserido)`;
  voltar(4000);
  return false;
}

/**
 * Copia a Refração Dinâmica atual do SHOSP para a aba Receita de óculos durante
 * a gravação (sem parar a gravação e respeitando a proteção campo a campo).
 */
async function injectReceitaOculosDirect(textoFala) {
  const tab = await _getShospTab();
  if (!tab) {
    console.warn('[ReceitaOculos] Aba do SHOSP não encontrada — cópia não executada.');
    statusText.textContent = 'Gravando... (Shosp não encontrado)';
    return false;
  }

  const fala = (typeof textoFala === 'string' && textoFala)
    ? textoFala
    : (typeof recognizedText === 'string' ? recognizedText : '');
  const tipoLente = tipoLenteNaFala(fala);
  const imprimir = typeof RECEITA_OCULOS_IMPRIMIR === 'undefined' ? true : RECEITA_OCULOS_IMPRIMIR;

  const response = await sendToTab(tab.id, {
    action: 'injectReceitaOculos',
    data: { tipoLente, imprimir },
  });

  if (response === 'CONTEXT_INVALIDATED') {
    console.warn('[ReceitaOculos] Contexto da extensão invalidado — dê F5 na aba do SHOSP.');
    statusText.textContent = 'Gravando... (dê F5 no SHOSP para copiar receita)';
    setTimeout(() => { if (isRecording) { statusText.textContent = 'Gravando...'; statusText.style.color = '#ef4444'; } }, 4000);
    return false;
  }
  if (!response) {
    console.warn('[ReceitaOculos] SHOSP não respondeu à mensagem injectReceitaOculos.');
    statusText.textContent = 'Gravando... (SHOSP não respondeu — receita não copiada)';
    setTimeout(() => { if (isRecording) { statusText.textContent = 'Gravando...'; statusText.style.color = '#ef4444'; } }, 4000);
    return false;
  }

  if (response.success) {
    const tipoLenteEfetivo = 'tipoLente' in response ? response.tipoLente : tipoLente;
    console.log(`[ReceitaOculos] ${response.reason === 'copied_partial' ? 'Receita completada parcialmente' : 'Receita copiada da Refração Dinâmica'} (tipoLente=${tipoLenteEfetivo || 'nenhum'})${response.impresso ? ' e enviada para impressão' : ''}`);
    if (imprimir && !response.impresso) {
      console.warn('[ReceitaOculos] Botão de imprimir não acionado — motivo:', response.printReason || 'desconhecido', response.printDiag ? JSON.stringify(response.printDiag) : '');
    }
    statusText.textContent = response.reason === 'copied_partial'
      ? `Gravando... (receita de óculos completada${response.impresso ? ' e impressa' : ''})`
      : `Gravando... (receita de óculos copiada${response.impresso ? ' e impressa' : ''})`;
    setTimeout(() => { if (isRecording) { statusText.textContent = 'Gravando...'; statusText.style.color = '#ef4444'; } }, 3000);
    return true;
  }

  console.warn(`[ReceitaOculos] Receita não copiada — motivo: ${response.reason || 'desconhecido'}${response.error ? ' (' + response.error + ')' : ''}`);
  if (response.reason === 'receita_ja_preenchida') {
    statusText.textContent = 'Gravando... (receita de óculos já preenchida)';
  } else if (response.reason === 'refracao_vazia') {
    statusText.textContent = 'Gravando... (Refração Dinâmica vazia — receita não copiada)';
  } else {
    statusText.textContent = 'Gravando... (receita de óculos não copiada)';
  }
  setTimeout(() => { if (isRecording) { statusText.textContent = 'Gravando...'; statusText.style.color = '#ef4444'; } }, 4000);
  return false;
}

/**
 * Injeção pós-dilatação: escreve o grau capturado APENAS no bloco Refração
 * ESTÁTICA, sem passar pelo injectAll (não toca em receita, tono, paqui, CID,
 * áudio nem clearAll). Estrutura idêntica à refração dinâmica; só muda o alvo.
 * @param {{od:object|null, oe:object|null}} refracao objeto no formato do OCR
 * @returns {Promise<boolean>} true se ao menos um campo foi preenchido
 */
async function injectRefracaoEstaticaDirect(refracao, avisosCaptura) {
  if (!refracao || (refracao.od == null && refracao.oe == null)) return false;
  const tab = await _getShospTab();
  if (!tab) return false;
  const response = await sendToTab(tab.id, {
    action: 'injectRefracaoEstatica',
    data: { refracao },
  });

  // Falha de TRANSPORTE não traz diag: sendToTab resolve a string
  // 'CONTEXT_INVALIDATED' ou null. Sem separar esses casos, o painel mandaria o
  // médico colar um dump que nunca foi impresso — a mesma pista falsa que este
  // diagnóstico existe para eliminar.
  if (response === 'CONTEXT_INVALIDATED') {
    console.warn('[RefracaoEstatica] Contexto da extensão invalidado — dê F5 na página do SHOSP e refaça a captura.');
    return false;
  }
  if (!response || typeof response !== 'object') {
    console.warn('[RefracaoEstatica] Sem resposta do content script (SPA ainda carregando?) — refaça a captura.');
    return false;
  }

  // JSON.stringify de propósito: o console imprime objeto como "Object" e o log
  // copiado pelo médico perde exatamente o conteúdo que interessa. Ver
  // [InjectAll] check: Object no log 2026-07-29.
  const diag = response.diag;
  if (diag?.warnings?.length) showExamWarnings([...(avisosCaptura || []), ...diag.warnings]);
  if (diag) {
    console.log('[RefracaoEstatica] IDs resolvidos:', JSON.stringify(diag.resolvidos), '| aba clicada:', diag.tabClicked);
    if (diag.candidatos) _printRefracaoDump(diag.candidatos);
  }
  if (!response.success) {
    if (diag && diag.tabClicked === false) {
      console.warn('[RefracaoEstatica] A aba Refração não foi aberta — o mapeamento nem chegou a ser testado. Abra o prontuário na aba Refração e refaça.');
    } else {
      console.warn('[RefracaoEstatica] Nada injetado — bloco ESTÁTICA não mapeado. ' +
        'Cole as linhas [DumpRefracao] acima (da #00 até a marca FIM) para fixar os 6 IDs em FALLBACK_IDS (src/content.js:56-61).');
    }
  }
  return !!response.success;
}

/**
 * Imprime o dump estrutural UMA LINHA POR CAMPO.
 *
 * Um único console.log com todos os campos é justamente o que falhou: o log de
 * 2026-07-30 saiu cortado em `"id": "prontuario_res` — o Chrome trunca strings
 * longas, e os IDs do bloco ESTÁTICA estavam depois do corte. Cada campo em seu
 * próprio console.log não tem esse limite, e o cabeçalho/rodapé com a contagem
 * deixa evidente se o que foi colado veio inteiro.
 * @param {Array<object>} candidatos
 */
function _printRefracaoDump(candidatos) {
  const lista = Array.isArray(candidatos) ? candidatos : [];
  // Recarregar a extensão NÃO re-injeta o content script numa aba já aberta: o
  // dump volta no formato antigo (labels/ph, sem ctx/narrow/vis) e o formatter
  // imprime "vis=0 ctx=- narrow=-" em TODOS os campos — indistinguível de
  // "a seção estática não está montada". Dizer isso aqui evita perseguir um
  // fantasma que só se resolve com F5.
  if (lista.length && !('ctx' in lista[0])) {
    console.warn('[DumpRefracao] A aba do SHOSP ainda roda o content script ANTIGO (dump sem ctx/narrow/vis). Dê F5 na aba do SHOSP e repita — este dump não serve.');
  }
  console.log(`[DumpRefracao] ${lista.length} campos de refração no DOM (estrutura, sem valores):`);
  for (const c of lista) console.log(_formatRefracaoDumpLine(c));
  console.log(`[DumpRefracao] FIM — ${lista.length} campos. Se a última linha não for #${String(Math.max(lista.length - 1, 0)).padStart(2, '0')}, o console cortou o log.`);
}

/**
 * Uma linha compacta por campo. `ctx` é o texto do mesmo container que a detecção
 * inspeciona e `narrow` é o rótulo que o seletor de _refractionBlockOf enxerga —
 * juntos dizem se a estática falha na porta de entrada (ctx vazio ⇒ o campo nunca
 * entra no cache) ou na classificação do bloco (ctx ok, narrow sem "ESTATICA").
 * @param {object} c
 * @returns {string}
 */
function _formatRefracaoDumpLine(c) {
  const q = (v) => (v == null || v === '' ? '-' : `"${v}"`);
  return `[DumpRefracao] #${String(c.i ?? 0).padStart(2, '0')} ${c.id}` +
    ` | bloco=${c.bloco} vis=${c.vis ? 1 : 0}` +
    ` | linha=${q(c.linha)} col=${c.col ?? '-'} head=${q(c.head)}` +
    ` | ctx=${q(c.ctx)} | narrow=${q(c.narrow)}` +
    ` | labs=${(c.labs || []).join(' > ') || '-'}`;
}

/**
 * Dump estrutural dos campos de refração, sob demanda e sem injetar nada.
 * Uso: abrir o console do painel com o prontuário aberto e chamar
 * `dumpRefracaoBlocks()`. Serve para fixar os 6 IDs do bloco ESTÁTICA sem
 * precisar refazer uma captura pós-dilatação.
 * @returns {Promise<boolean>} true se o dump foi obtido
 */
async function dumpRefracaoBlocks() {
  const tab = await _getShospTab();
  if (!tab) { console.warn('[DumpRefracao] Nenhuma aba do SHOSP encontrada.'); return false; }
  const response = await sendToTab(tab.id, { action: 'dumpRefracaoBlocks' });
  if (response === 'CONTEXT_INVALIDATED') {
    console.warn('[DumpRefracao] Contexto da extensão invalidado — dê F5 na página do SHOSP.');
    return false;
  }
  if (!response || typeof response !== 'object' || !response.success) {
    console.warn('[DumpRefracao] Falhou:', (response && response.error) || 'sem resposta do content script');
    return false;
  }
  _printRefracaoDump(response.candidatos);
  return true;
}

// Exposto explicitamente: a instrução ao médico é "chame dumpRefracaoBlocks() no
// console do painel", e isso tem que valer independente de como o console resolve
// o escopo dos scripts concatenados.
window.dumpRefracaoBlocks = dumpRefracaoBlocks;
