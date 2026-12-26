/**
 * ============================================================================
 * SIDEPANEL — HOOK RUNNER
 * ============================================================================
 * Itera sobre VOICE_HOOKS em ordem de prioridade e executa os hooks
 * que correspondem ao texto normalizado atual.
 *
 * Contrato:
 *   - hooks do tipo 'flag'   → nunca interrompem o loop
 *   - hooks do tipo 'inject' → interrompem o loop após execução
 *   - hooks do tipo 'stop'   → interrompem o loop e param a gravação
 *
 * O runner é stateless — todo o estado vem de HOOK_STATE e das variáveis
 * globais do sidepanel (via os getters/setters do HOOK_STATE).
 *
 * Carregado APÓS sidepanel-hooks.js e ANTES de sidepanel-audio.js.
 * ============================================================================
 */

// Pré-ordenar por priority ASC uma única vez (evita sort a cada onresult)
const SORTED_HOOKS = [...VOICE_HOOKS].sort((a, b) => a.priority - b.priority);

/**
 * Janela de negação: retorna true se um negador precede o comando em até 15
 * chars, para ignorar o match e evitar falso positivo clínico.
 * Janela curta (15) evita capturar negadores de cláusulas anteriores
 * (ex: "nao tem blefarite seus exames estao normais" → não bloqueia "exames").
 *
 * "sem" bloqueia somente quando precede DIRETAMENTE o comando (com ou sem
 * amplificador: "sem nenhuma", "sem alguma", "sem nada"). Isso evita
 * bloquear comandos após "sem queixas ..." ou "sem histórico ...", onde
 * "sem" pertence a uma cláusula anterior, não nega o comando em si.
 * Ex correto bloqueado:   "sem blefarite"         → bloqueia "blefarite"
 * Ex correto não bloqueado: "sem queixas biomicroscopia sem alteracoes"
 *                           → não bloqueia "biomicroscopia sem alteracoes"
 *
 * @param {string} src - texto-fonte normalizado
 * @param {number} idx - posição do comando dentro de src
 * @returns {boolean}
 */
function _negadoAntes(src, idx) {
  if (idx <= 0) return false;
  const prefix = src.slice(Math.max(0, idx - 15), idx);
  if (/\b(nao|não|nunca)\b/.test(prefix)) return true;
  if (/\bsem\s+(?:nenhuma?\s+|alguma?\s+|nada\s+)?$/.test(prefix)) return true;
  return false;
}

/**
 * Frase CONDICIONAL antes do comando ("vamos ver se os exames estão normais",
 * "será que o fundo de olho está normal"): é intenção de examinar, não
 * declaração de resultado. Só vale para hooks com `bloqueiaCondicional`
 * (simulação 2026-11-08, caso H09: injetava exames normais antes do exame).
 * Janela curta (25 chars) para não pegar um "se" de cláusula distante.
 */
function _condicionalAntes(src, idx) {
  if (idx <= 0) return false;
  const prefix = src.slice(Math.max(0, idx - 25), idx);
  return /\b(ver|saber|checar|conferir|verificar|confirmar|olhar|examinar)\s+se\b|\bsera\s+que\b|\bse\s+(os\s+|o\s+|seus\s+|suas\s+|a\s+|as\s+)?$/.test(prefix);
}

/**
 * Fronteira de palavra no INÍCIO do comando: rejeita matches que começam no
 * meio de outra palavra. Sem isso, comandos curtos casam por substring dentro
 * de palavras maiores — 'e catarata' casava em "cirurgiada d[e catarata]",
 * marcando catarata presente em paciente pseudofácica (menção histórica).
 * Mesma regra que matchComboPair já aplica ("lata" não casa "relata").
 * O texto-fonte é normalizado (minúsculas, sem acentos), então basta checar
 * se o caractere anterior é alfanumérico.
 *
 * @param {string} src - texto-fonte normalizado
 * @param {number} idx - posição do comando dentro de src
 * @returns {boolean}
 */
function _inicioDePalavra(src, idx) {
  if (idx <= 0) return true;
  return !/[a-z0-9]/.test(src[idx - 1]);
}

/**
 * Verifica se algum comando do hook está presente no texto.
 * Retorna o comando que disparou (string) ou null se não houve match.
 *
 * Modos de fonte:
 *   endAnchored=true → apenas normalizedCurrent, e o comando precisa estar no
 *                      FIM do texto (folga de 10 chars para muletas: "ne", "viu").
 *                      Usado por frases curtas/ambíguas (STOP_COMMANDS_CURTOS).
 *   tailOnly=true    → apenas recentTextBuffer (evita acúmulo no transcript completo)
 *   multiSource=true → [normalizedFinal, normalizedCurrent, recentTextBuffer]
 *   padrão           → apenas normalizedFinal
 *
 * @param {object} hook
 * @param {string} normalizedFinal    - texto acumulado final (normalizado)
 * @param {string} normalizedCurrent  - texto final + interim atual (normalizado)
 * @param {string} recentTextBuffer   - últimas 500 chars do normalizedCurrent
 * @returns {string|null} comando que disparou, ou null
 */
function _hookMatches(hook, normalizedFinal, normalizedCurrent, recentTextBuffer) {
  if (hook.endAnchored) {
    const slack = hook.endAnchorSlack ?? 10;
    for (const cmd of hook.commands) {
      const idx = normalizedCurrent.lastIndexOf(cmd);
      if (idx === -1) continue;
      if (idx + cmd.length < normalizedCurrent.length - slack) continue; // não está no fim
      if (!_inicioDePalavra(normalizedCurrent, idx)) continue;
      if (_negadoAntes(normalizedCurrent, idx)) continue;
      // ignorarFim: o hook diz quando a frase no fim NÃO é despedida (ex.: a
      // pergunta "precisa de declaracao de comparecimento?" espera resposta).
      if (typeof hook.ignorarFim === 'function') {
        let ignora = false;
        try { ignora = !!hook.ignorarFim(normalizedCurrent, idx, cmd); } catch (_e) { ignora = false; }
        if (ignora) continue;
      }
      return cmd;
    }
    return null;
  }

  // Fase 2 da dilatação: quando o hook é fase2TailOnly e esta sessão é o
  // retorno de uma dilatação, só a CAUDA conta. Assim uma narração
  // retrospectiva ("já dilatou?", "pinguei o colírio para dilatar") no meio do
  // transcript acumulado não re-arma a pausa; apenas um comando dito agora, no
  // fim da fala (recentTextBuffer), dispara. Sem isso, o multiSource varreria o
  // transcript inteiro e qualquer menção retrospectiva pausaria a consulta.
  const fase2Tail = hook.fase2TailOnly && HOOK_STATE.fase2DilatacaoAtiva;
  // incluiInterim: lê também o texto provisório (final + interim). Para frases
  // que costumam ser as ÚLTIMAS da consulta (declaração de comparecimento): o
  // encerramento ancorado lê o provisório e para a gravação em 500ms, antes de
  // o texto virar final (caso real 2026-12-18: o atestado nunca disparava).
  const fontesPadrao = hook.incluiInterim ? [normalizedFinal, normalizedCurrent] : [normalizedFinal];
  const sources = (hook.tailOnly || fase2Tail)
    ? [recentTextBuffer]
    : hook.multiSource
      ? [normalizedFinal, normalizedCurrent, recentTextBuffer]
      : fontesPadrao;

  // minOffset: ocorrências que começam antes desse ponto do texto final já
  // foram consumidas (ex.: receita de óculos que falhou — só uma frase NOVA,
  // dita depois, tenta de novo). Vale para normalizedFinal e, com
  // incluiInterim, também para normalizedCurrent (começa pelo texto final).
  const minOff = typeof hook.minOffset === 'function' ? (hook.minOffset(HOOK_STATE) || 0) : 0;
  // negacaoSoImediata: só nega o "não" COLADO no comando ("não vou fazer").
  // Na fala corrida, o "não" do paciente a uma pergunta anterior ("mais alguma
  // dúvida? não. então vou fazer sua declaração") caía na janela de 15
  // caracteres e bloqueava o atestado (caso real 2026-12-21).
  const _negado = hook.negacaoPorVerbo
    ? ClinicalTriggers.negadoNaFala
    : hook.negacaoSoImediata
    ? (src, idx) => /\b(?:nao|não|nunca)\s+$/.test(src.slice(Math.max(0, idx - 8), idx))
    : _negadoAntes;
  const _aceita = (src, idx) => {
    const fonteComOffset = src === normalizedFinal || (hook.incluiInterim && src === normalizedCurrent);
    if (minOff > 0 && fonteComOffset && idx < minOff) return false;
    return _inicioDePalavra(src, idx) && !_negado(src, idx) &&
      !(hook.bloqueiaCondicional && _condicionalAntes(src, idx));
  };

  for (const cmd of hook.commands) {
    for (const src of sources) {
      // Varrer TODAS as ocorrências: se a primeira menção está negada mas uma
      // posterior é afirmativa ("nao precisa dilatar... ok vamos dilatar"),
      // a afirmativa deve disparar.
      let idx = src.indexOf(cmd);
      while (idx !== -1) {
        if (_aceita(src, idx)) return cmd;
        idx = src.indexOf(cmd, idx + cmd.length);
      }
    }
  }

  // matcher: regra flexível além da lista literal (ex.: receita de óculos).
  // Devolve [{ idx, label }]; as mesmas proteções (fronteira de palavra,
  // negação, condicional, minOffset) valem para cada achado.
  if (typeof hook.matcher === 'function') {
    for (const src of sources) {
      let hits = [];
      try { hits = hook.matcher(src) || []; } catch (e) { hits = []; }
      for (const h of hits) {
        if (h && typeof h.idx === 'number' && _aceita(src, h.idx)) return h.label || 'matcher';
      }
    }
  }

  // Detecção por co-ocorrência: sempre verificada apenas no recentTextBuffer.
  // Restringir ao buffer recente evita falsos positivos em consultas longas onde
  // as duas palavras do par aparecem em trechos distantes e sem relação semântica
  // (ex: "colirio" da prescrição + "dilatar" de contexto diferente, páginas atrás).
  // matchComboPair exige fronteira de palavra no início ("lata" não casa "relata").
  if (hook.combos && hook.combos.length > 0) {
    for (const pair of hook.combos) {
      const casaPar = hook.negacaoPorVerbo
        ? ClinicalTriggers.comboDilatacaoAfirmado
        : ClinicalTriggers.matchComboPair;
      if (casaPar(recentTextBuffer, pair)) {
        return `${pair[0]}+${pair[1]}`;
      }
    }
  }

  return null;
}

/**
 * Hooks com minSessionMs só valem depois que a gravação atinge a duração
 * mínima — protege "bom dia"/"boa tarde" (saudação de abertura) de serem
 * lidas como despedida no início da consulta. Fora do sidepanel (testes
 * Node), sessionStartTime pode não existir: nesse caso o hook fica liberado
 * e o teste controla o valor via mock.
 */
function _sessionTooShort(hook) {
  if (!hook.minSessionMs) return false;
  if (typeof sessionStartTime === 'undefined' || !sessionStartTime) return false;
  return (Date.now() - sessionStartTime) < hook.minSessionMs;
}

/**
 * Busca a primeira ocorrência (não negada) de um comando do hook que COMECE
 * a partir de `offset` no texto e retorna a posição do FIM dela, ou -1.
 * Usada pelo gate de captura para exigir uma despedida NOVA depois de um
 * stop bloqueado — a despedida antiga, anterior à âncora, não reativa o
 * encerramento sozinha.
 * Folga de 5 chars: o texto interim pode encolher ao finalizar, deslocando
 * levemente as posições. Nenhum comando de stop não-endAnchored tem menos de
 * 10 chars, então a folga não re-encontra a despedida antiga.
 */
function _findStopCmdEndAfter(hook, text, offset) {
  const from = Math.max(0, offset - 5);
  for (const cmd of hook.commands) {
    let idx = text.indexOf(cmd, from);
    while (idx !== -1) {
      if (!_negadoAntes(text, idx)) return idx + cmd.length;
      idx = text.indexOf(cmd, idx + cmd.length);
    }
  }
  if (typeof hook.matcher === 'function') {
    const h = hook.matcher(text).find(a => a.idx >= from && !_negadoAntes(text, a.idx));
    if (h) return h.idx + h.label.length;
  }
  return -1;
}

/**
 * Gate de captura (condicionante de encerramento): hooks de stop com
 * requireCaptura só encerram a gravação se CONDUTA e TRATAMENTO já tiverem
 * sido ditados na fala (o que é exigido vem de ClinicalTriggers.STOP_GATE).
 *
 * Quando bloqueia, avança a âncora global stopGateOffset para o fim da
 * despedida bloqueada: depois que o médico ditar o que falta, é preciso uma
 * NOVA despedida (dita após o bloqueio) — sem a âncora, a despedida antiga
 * que ficou no transcript encerraria a gravação no meio do ditado da
 * prescrição, assim que o primeiro marcador de tratamento aparecesse.
 *
 * Hooks endAnchored dispensam a âncora: a frase precisa estar no FIM da fala
 * atual, o que por construção já a torna "nova".
 *
 * VÁLVULA DE ESCAPE: a partir da 2ª despedida DISTINTA bloqueada na mesma
 * sessão o gate libera o encerramento. Três casos reais (2026-07-03, 06 e 07)
 * bloquearam consultas com a conduta JÁ ditada — o fraseado só não casava os
 * marcadores. Médico que se despede duas vezes sem captura é sinal de
 * marcador faltando, não de conduta faltando.
 *
 * @param {object} hook
 * @param {string} normalizedCurrent - texto final + interim (normalizado)
 * @param {string} matchedCmd - comando retornado por _hookMatches
 * @returns {boolean} true se o stop deve ser BLOQUEADO (gravação continua)
 */
function _stopGateBlocks(hook, normalizedCurrent, matchedCmd) {
  if (!hook.requireCaptura) return false;
  const gate = ClinicalTriggers.STOP_GATE || {};
  if (!gate.exigirConduta && !gate.exigirTratamento) return false;

  let matchEnd;
  if (!hook.endAnchored && stopGateOffset > 0) {
    // Âncora ativa: só uma despedida encontrada APÓS a âncora conta.
    matchEnd = _findStopCmdEndAfter(hook, normalizedCurrent, stopGateOffset);
    if (matchEnd === -1) return true; // só a despedida antiga — segue gravando
  } else {
    const idx = normalizedCurrent.lastIndexOf(matchedCmd);
    matchEnd = idx === -1 ? normalizedCurrent.length : idx + matchedCmd.length;
  }

  const captura = ClinicalTriggers.checkCondutaTratamentoCaptados(normalizedCurrent);
  if (captura.ok) return false;

  const jaAvisado = matchEnd <= stopGateOffset;
  stopGateOffset = Math.max(stopGateOffset, matchEnd);
  if (jaAvisado) return true; // mesma despedida já bloqueada — sem repetir aviso

  // Válvula de escape: já houve despedida distinta bloqueada nesta sessão →
  // esta 2ª despedida libera o encerramento (provável falso bloqueio do gate)
  if (stopGateBlockCount >= 1) {
    console.log(`[HookRunner] STOP "${matchedCmd}" liberado pela válvula de escape — 2ª despedida distinta sem captura completa (provável marcador de conduta/tratamento faltando)`);
    return false;
  }
  stopGateBlockCount++;

  const faltando = [!captura.conduta && 'CONDUTA', !captura.tratamento && 'TRATAMENTO']
    .filter(Boolean).join(' e ');
  console.log(`[HookRunner] STOP "${matchedCmd}" bloqueado — falta ditar ${faltando}; gravação continua (diga "encerrar consulta" para forçar)`);
  if (typeof statusText !== 'undefined' && statusText) {
    statusText.textContent = `⚠️ Falta ditar ${faltando} — dite ou diga "encerrar consulta"`;
    statusText.style.color = '#eab308';
    setTimeout(() => {
      if (isRecording && !stopCommandTimeout) {
        statusText.textContent = 'Gravando...';
        statusText.style.color = '#ef4444';
      }
    }, 5000);
  }
  return true;
}

/**
 * Agenda stopRecording com o delay do hook e registra o timeout
 * na variável global stopCommandTimeout. Guarda os metadados em
 * stopPendingInfo para permitir cancelamento de stops endAnchored.
 * Guard: só agenda se stopCommandTimeout ainda não estiver ativo.
 */
function _scheduleStop(hook, matchedCmd) {
  if (stopCommandTimeout) return; // já agendado
  stopPendingInfo = {
    hookId: hook.id,
    cmd: matchedCmd,
    endAnchored: !!hook.endAnchored,
    endAnchorSlack: hook.endAnchorSlack ?? 10,
    stopDelay: hook.stopDelay ?? 500,
    onCancel: hook.onCancel || null,
  };
  _armStopTimer(stopPendingInfo.stopDelay);
}

/** Arma (ou re-arma) o timer que confirma o stop pendente por silêncio. */
function _armStopTimer(delayMs) {
  stopCommandTimeout = setTimeout(() => {
    if (isRecording) stopRecording();
    stopCommandTimeout = null;
    stopPendingInfo = null;
  }, delayMs);
}

/**
 * Se há um stop endAnchored agendado e a fala CONTINUOU depois da frase curta
 * que o disparou, cancela o stop (e desfaz o efeito do onMatch via onCancel).
 * Retorna true se o stop foi cancelado (o runner deve seguir processando).
 */
function _maybeCancelAnchoredStop(normalizedCurrent) {
  if (!stopCommandTimeout || !stopPendingInfo || !stopPendingInfo.endAnchored) return false;
  const { cmd, endAnchorSlack = 10 } = stopPendingInfo;
  const idx = normalizedCurrent.lastIndexOf(cmd);
  const aindaNoFim = idx !== -1 && (idx + cmd.length) >= normalizedCurrent.length - endAnchorSlack;
  if (aindaNoFim) return false;

  // Despedida em cadeia ("ta bom entao ate daqui a pouquinho obrigada"): se a
  // continuação é vocabulário de despedida, a intenção de encerrar se mantém —
  // prorroga o timer de silêncio em vez de cancelar. Caso real 2026-07-17.
  if (idx !== -1) {
    const tail = normalizedCurrent.slice(idx + cmd.length);
    if (ClinicalTriggers.isContinuacaoDespedida(tail)) {
      // O reconhecedor repete o mesmo texto várias vezes: só palavra nova prorroga
      // (caso real 2026-12-23, "tchau ate mais um dia" adiado cinco vezes à toa).
      if (tail.trim() === stopPendingInfo.cauda) return false;
      stopPendingInfo.cauda = tail.trim();
      clearTimeout(stopCommandTimeout);
      _armStopTimer(stopPendingInfo.stopDelay ?? 2000);
      console.log(`[HookRunner] STOP "${cmd}" prorrogado — a despedida continuou ("${tail.trim()}")`);
      return false;
    }
  }

  clearTimeout(stopCommandTimeout);
  stopCommandTimeout = null;
  const info = stopPendingInfo;
  stopPendingInfo = null;
  console.log(`[HookRunner] STOP "${info.cmd}" cancelado — a fala continuou após a despedida curta`);
  if (info.onCancel) {
    try { info.onCancel(HOOK_STATE); } catch (e) { /* ignorar */ }
  }
  // Notificação explícita do cancelamento: o médico precisa saber que a
  // consulta NÃO vai encerrar sozinha (antes voltava direto a "Gravando..."
  // e o cancelamento passava despercebido). Após 4s, restaura o status normal.
  if (typeof statusText !== 'undefined' && statusText) {
    statusText.textContent = `⚠️ Encerramento cancelado ("${info.cmd}") — repita a despedida no fim da fala`;
    statusText.style.color = '#eab308';
    setTimeout(() => {
      if (isRecording && !stopCommandTimeout) {
        statusText.textContent = 'Gravando...';
        statusText.style.color = '#ef4444';
      }
    }, 4000);
  }
  return true;
}

/**
 * Verifica apenas os hooks de stop (chamado após um inject disparar).
 * Equivalente ao checkStop() interno do onresult original.
 *
 * @param {string} normalizedFinal
 * @param {string} normalizedCurrent
 * @param {string} recentTextBuffer
 */
function _runStopCheck(normalizedFinal, normalizedCurrent, recentTextBuffer) {
  for (const hook of SORTED_HOOKS) {
    if (hook.type !== 'stop') continue;
    if (stopCommandTimeout) break;
    if (hook.guard && hook.guard(HOOK_STATE)) continue;
    if (_sessionTooShort(hook)) continue;

    // Respeitar cooldown também dentro do check pós-inject
    if (hook.cooldown > 0) {
      const elapsed = Date.now() - HOOK_STATE.lastTriggerTime;
      if (HOOK_STATE.lastTriggerTime > 0 && elapsed < hook.cooldown) continue;
    }

    const matchedCmd = _hookMatches(hook, normalizedFinal, normalizedCurrent, recentTextBuffer);
    if (!matchedCmd) continue;

    // Encerramento (sticky): uma despedida foi DETECTADA — registra mesmo que o
    // gate bloqueie. NÃO marca para stops endAnchored (stop_curto/saudacao/
    // ancorado): essas frases são canceladas quando a fala continua ("bom
    // dia"/"até mais" no meio da consulta), e marcar aqui deixava a flag presa,
    // suprimindo em silêncio uma dilatação legítima depois (caso real
    // 2026-07-17). Só despedida FORTE/não-cancelável é sticky de imediato.
    if (hook.id !== 'dilatacao' && !hook.endAnchored) HOOK_STATE.despedidaNaSessao = true;

    // Gate de captura: sem conduta+tratamento ditados, não encerra a consulta
    if (_stopGateBlocks(hook, normalizedCurrent, matchedCmd)) continue;

    console.log(`[HookRunner] STOP matched — hook "${hook.id}", cmd: "${matchedCmd}"`);
    let stopResult = null;
    if (hook.onMatch) {
      try { stopResult = hook.onMatch(normalizedFinal, HOOK_STATE); } catch (e) { /* ignorar */ }
    }
    if (stopResult && stopResult.statusMessage) {
      statusText.textContent = stopResult.statusMessage;
      if (stopResult.statusColor) statusText.style.color = stopResult.statusColor;
    }
    _scheduleStop(hook, matchedCmd);
    break;
  }
}

/**
 * Depois de um inject disparar, o loop para e o check de stop pode agendar o
 * encerramento — e com o stop agendado nenhum outro hook roda depois. Hooks
 * inject com `sempreAvaliar` (declaração de comparecimento, que costuma vir na
 * mesma fala de outra receita: "vou fazer a receita do óculos e vou fazer sua
 * declaração de comparecimento") são avaliados aqui ANTES do stop
 * (caso real 2026-12-21).
 */
function _runInjectsSempreAvaliados(jaDisparado, normalizedFinal, normalizedCurrent, recentTextBuffer) {
  for (const h of SORTED_HOOKS) {
    if (h === jaDisparado || h.type !== 'inject' || !h.sempreAvaliar) continue;
    if (h.guard && h.guard(HOOK_STATE)) continue;
    if (_sessionTooShort(h)) continue;
    const cmd = _hookMatches(h, normalizedFinal, normalizedCurrent, recentTextBuffer);
    if (!cmd) continue;
    let res = null;
    try { res = h.onMatch ? h.onMatch(normalizedFinal, HOOK_STATE, cmd, normalizedCurrent) : null; }
    catch (e) { console.error(`[HookRunner] Erro em onMatch do hook "${h.id}":`, e); }
    if (res && res.statusMessage && typeof statusText !== 'undefined' && statusText) {
      statusText.textContent = res.statusMessage;
      if (res.statusColor) statusText.style.color = res.statusColor;
    }
    if (typeof h.inject !== 'function') continue;
    const r = h.inject(normalizedFinal);
    if (r && typeof r.catch === 'function') {
      r.catch(err => console.error(`[HookRunner] Erro na injeção "${h.id}":`, err));
    }
  }
}

/**
 * Rede de segurança no encerramento da gravação (2026-12-21): se a fala final
 * contém o pedido da declaração de comparecimento e o atestado não disparou
 * durante a gravação (stop agendado antes, outro inject na mesma fala...),
 * dispara agora, com as MESMAS proteções do hook (negação, condicional,
 * offset). Se ainda assim não casar e o documento foi citado, registra no
 * arquivo de erros (sem a fala). Nunca lança.
 * @param {string} textoFinal fala final acumulada (crua ou normalizada)
 * @returns {boolean} true se o atestado foi disparado aqui
 */
function resgatarAtestadoNoEncerramento(textoFinal) {
  try {
    if (typeof textoFinal !== 'string' || !textoFinal) return false;
    const hook = SORTED_HOOKS.find(h => h.id === 'declaracao_comparecimento');
    if (!hook || (hook.guard && hook.guard(HOOK_STATE))) return false;
    const norm = normalizeText(textoFinal);
    const cmd = _hookMatches(hook, norm, norm, norm.slice(-500));
    if (cmd) {
      console.log('[HookRunner] Declaração de comparecimento achada no encerramento — disparando agora');
      if (hook.onMatch) hook.onMatch(norm, HOOK_STATE, cmd, norm);
      const r = hook.inject(norm);
      if (r && typeof r.catch === 'function') r.catch(err => console.error('[HookRunner] Erro na injeção "declaracao_comparecimento":', err));
      return true;
    }
    if (/comparecimento|\b(?:sua|seu)\s+(?:declaracao|decoracao|atestado)\b/.test(norm)) {
      // Esqueleto da frase (só palavras de lista fixa; o resto vira "·"):
      // mostra a forma da frase sem levar fala do paciente ao arquivo.
      const esq = typeof ClinicalTriggers.esqueletoMencaoComparecimento === 'function'
        ? ClinicalTriggers.esqueletoMencaoComparecimento(norm) : '';
      console.error(`[AtestadoComparecimento] não disparou | frase: ${esq}`);
    }
  } catch (_e) { /* só rede de segurança */ }
  return false;
}

/**
 * Ponto de entrada chamado pelo onresult do speechRecognition.
 *
 * @param {string} normalizedFinal   - texto final acumulado (normalizado)
 * @param {string} normalizedCurrent - texto final + interim atual (normalizado)
 * @param {string} recentTextBuffer  - últimas 500 chars do texto atual (normalizado)
 * @returns {boolean} - true se um hook 'inject' ou 'stop' disparou
 */
function runHooks(normalizedFinal, normalizedCurrent, recentTextBuffer) {
  const state = HOOK_STATE;
  let injectedOrStopped = false;

  // Guard global: se um stop já foi agendado, não processar nenhum hook.
  // Evita os múltiplos disparos "[Hook] STOP detectado" quando o onresult
  // é chamado várias vezes antes do setTimeout(stopDelay) expirar.
  // Exceção: stop endAnchored cuja frase deixou de estar no fim da fala é
  // cancelado aqui, e o processamento segue normalmente neste evento.
  if (stopCommandTimeout) {
    if (!_maybeCancelAnchoredStop(normalizedCurrent)) return false;
  }

  for (const hook of SORTED_HOOKS) {

    // ── Guard ──
    if (hook.guard && hook.guard(state)) continue;

    // ── Sessão mínima (apenas hooks com minSessionMs — ex: stop_saudacao) ──
    if (_sessionTooShort(hook)) continue;

    // ── Cooldown (apenas type='stop' com cooldown > 0) ──
    if (hook.cooldown > 0) {
      const elapsed = Date.now() - state.lastTriggerTime;
      if (state.lastTriggerTime > 0 && elapsed < hook.cooldown) continue;
    }

    // ── Match ──
    const matchedCmd = _hookMatches(hook, normalizedFinal, normalizedCurrent, recentTextBuffer);
    if (!matchedCmd) continue;

    // ── Encerramento (sticky): despedida detectada → suprime dilatação depois.
    //    Exclui stops endAnchored (canceláveis): marcá-los deixava a flag presa
    //    após um "bom dia"/"até mais" cancelado, matando dilatação legítima. ──
    if (hook.type === 'stop' && hook.id !== 'dilatacao' && !hook.endAnchored) HOOK_STATE.despedidaNaSessao = true;

    // ── Gate de captura (stop de fim de consulta): sem conduta+tratamento
    //    ditados na fala, o encerramento é bloqueado e a gravação continua ──
    if (hook.type === 'stop' && _stopGateBlocks(hook, normalizedCurrent, matchedCmd)) continue;

    // ── Executar onMatch — retorna { statusMessage, statusColor } opcional ──
    let hookResult = null;
    if (hook.onMatch) {
      try {
        hookResult = hook.onMatch(normalizedFinal, state, matchedCmd, normalizedCurrent);
      } catch (e) {
        console.error(`[HookRunner] Erro em onMatch do hook "${hook.id}":`, e);
      }
    }

    // ── Atualizar UI com o retorno do hook (responsabilidade do runner) ──
    if (hookResult && hookResult.statusMessage) {
      statusText.textContent = hookResult.statusMessage;
      if (hookResult.statusColor) statusText.style.color = hookResult.statusColor;
    }

    // ── Efeitos por tipo ──
    if (hook.type === 'flag') {
      continue;
    }

    if (hook.type === 'inject') {
      // Fix F1: funções são async — capturar rejeição para evitar falha silenciosa.
      // Promise.resolve() envolve o retorno para compatibilidade com mocks síncronos.
      let injectResult;
      if (typeof hook.inject === 'function') {
        injectResult = hook.inject(normalizedFinal);
      } else {
        console.warn(`[HookRunner] hook "${hook.id}" tipo 'inject' sem função inject definida`);
      }
      if (injectResult && typeof injectResult.catch === 'function') {
        injectResult.catch(err => {
          console.error(`[HookRunner] Erro na injeção "${hook.id}":`, err);
          statusText.textContent = `Erro ao injetar (${hook.id}) — verifique o SHOSP`;
          statusText.style.color = '#dc2626';
        });
      }
      _runInjectsSempreAvaliados(hook, normalizedFinal, normalizedCurrent, recentTextBuffer);
      _runStopCheck(normalizedFinal, normalizedCurrent, recentTextBuffer);
      injectedOrStopped = true;
      break;
    }

    if (hook.type === 'stop') {
      console.log(`[HookRunner] STOP matched — hook "${hook.id}", cmd: "${matchedCmd}"`);
      _scheduleStop(hook, matchedCmd);
      injectedOrStopped = true;
      break;
    }
  }

  return injectedOrStopped;
}
