/**
 * SIDEPANEL — FRONTEIRA ENTRE CONSULTAS E CONSULTAS GUARDADAS
 * ============================================================================
 * Liga ConsultasGuardadas (armazenamento) ao fluxo do painel:
 *   - guarda cada consulta antes da análise e a retira quando entra no prontuário;
 *   - retém o resultado de uma consulta quando outra gravação já começou;
 *   - lista as que não entraram, com "Analisar de novo" / "Inserir na ficha aberta";
 *   - avisa quando o exame normal escrito pelo gatilho contradiz o diagnóstico.
 * Nada daqui escreve no SHOSP sem clique e confirmação do médico.
 */
'use strict';

const consultasGuardadasContainer = document.getElementById('consultasGuardadasContainer');
// Consultas com análise em voo neste painel (as outras "analisando" ficaram órfãs).
const _consultasEmVoo = new Set();
const _consultasTextoAberto = new Set();

function _fotografarRemedios() {
  return typeof _remediosPendentes !== 'undefined' ? _remediosPendentes.map(r => ({ ...r })) : [];
}

/** Cria (ou reabre) o registro da consulta. Devolve { id } ou null se o navegador não gravou. */
async function _guardarConsulta(retomada, dados, trocou) {
  const id = retomada ? retomada.id : crypto.randomUUID();
  _consultasEmVoo.add(id);
  if (!trocou()) _consultaAtual = { id, slotRetomada: dados.slotRetomada };
  const item = {
    ...dados, id, situacao: 'analisando', motivo: null, resposta: null,
    cids: [..._cidsLancadosNaSessao], cidsRefracao: [..._pendingOcrRefracaoCids],
    remedios: _fotografarRemedios(), exameNormal: { ..._exameNormalInjetado },
  };
  if (!retomada) item.ts = Date.now();
  try {
    await ConsultasGuardadas.salvar(item);
    return { id, slotRetomada: dados.slotRetomada, flags: dados.flags };
  } catch (e) {
    console.error('[Consultas] Consulta não guardada no navegador:', e && e.message);
    return null;
  }
}

async function _atualizarGuardada(guardada, patch) {
  if (!guardada) return;
  try { await ConsultasGuardadas.atualizar(guardada.id, patch); }
  catch (e) { console.error('[Consultas] Registro não atualizado:', e && e.message); }
}

/** Entrou no prontuário (ou o texto já está em outra fila): sai da lista. */
async function _concluirGuardada() {
  const atual = _consultaAtual;
  // reter: a pausa dela não foi gravada na fila; este registro é a única cópia do texto.
  if (atual && atual.reter) return;
  _consultaAtual = null;
  if (!atual) return;
  _consultasEmVoo.delete(atual.id);
  try { await ConsultasGuardadas.remover(atual.id); }
  catch (e) { console.error('[Consultas] Registro não removido:', e && e.message); }
}

/** Fim do processamento sem injeção: a consulta passa a aparecer na lista. */
async function _marcarPendente(guardada, motivo) {
  if (!guardada) return;
  _consultasEmVoo.delete(guardada.id);
  if (!_consultaAtual || _consultaAtual.id !== guardada.id) return; // já entrou
  _consultasTextoAberto.add(guardada.id);
  await _atualizarGuardada(guardada, { situacao: 'pendente', motivo, resposta: null });
}

/**
 * Outra gravação começou antes de esta terminar. Guarda a resposta e, se era pausa de
 * dilatação, põe o paciente na sala de espera. Não toca em campo, flag nem SHOSP.
 */
async function _reterConsulta(guardada, resposta, motivo) {
  if (!guardada) {
    mostrarAvisoConsulta('consultaPerdida',
      'A consulta anterior não entrou no prontuário e não pôde ser guardada. Registre-a manualmente.');
    return;
  }
  _consultasEmVoo.delete(guardada.id);
  const item = await ConsultasGuardadas.obter(guardada.id).catch(() => null);
  if (!item) return; // descartada pelo médico
  const patch = { situacao: 'retida', motivo, resposta: resposta && resposta.dados ? resposta : null };

  const norm = normalizeText(item.texto);
  const flags = item.flags || {};
  const dilatou = flags.dilatacaoDetectada || (resposta && resposta.dilatacaoDetectada) ||
    ClinicalTriggers.detectaDilatacaoNaFala(flags.fase2DilatacaoAtiva ? norm.slice(-300) : norm);
  if (dilatou) {
    try {
      const dados = { transcript: item.textoAnalise, ts: Date.now(), motivo: 'dilatacao', retomar: false };
      const slot = item.slotRetomada ? await DilatacaoPausas.atualizar(item.slotRetomada, dados) : null;
      patch.slotDilatacao = slot ? slot.id : await DilatacaoPausas.criar(dados);
      patch.slotRetomada = null;
    } catch (e) {
      console.error('[Consultas] Pausa de dilatação não criada:', e && e.message);
      await _soltarRetomada(item.slotRetomada);
      // Outra gravação está em curso: faixa própria (o início dela não a apaga),
      // sem tocar no status.
      const idAviso = 'pausaRetida-' + item.id;
      mostrarAvisoConsulta(idAviso,
        `NÃO foi possível guardar a pausa de dilatação da consulta das ${ConsultasGuardadas.hora(item)}. ` +
        'O texto está em consultas guardadas: depois desta gravação, abra a ficha daquele paciente e use o botão dela.',
        [{ rotulo: 'Entendi', aoClicar: () => document.getElementById(idAviso)?.remove() }]);
      const caixa = document.getElementById(idAviso);
      if (caixa) caixa.style.color = '#dc2626';
    }
  }
  await _atualizarGuardada(guardada, patch);
  console.warn('[Consultas] Resultado retido — ' + motivo + '. Nada foi escrito no SHOSP.');
}

/**
 * Fronteira: nada do que ainda está em voo pertence à consulta que começa agora.
 * Síncrona de propósito — entre ler o estado antigo e zerá-lo não pode haver await.
 */
function _abrirNovaConsulta() {
  const cids = [];
  if (injectAll._cidPendente || handleSearchCid._running) {
    cids.push(diagnosticoField?.value, diagnosticoRetornoField?.value);
    if (injectAll._cidPendente) cids.push(...(cameraData?.cid_refracao || []));
  }
  const anterior = {
    consulta: _consultaAtual,
    cidsPendentes: cids.map(c => String(c || '').trim()).filter(Boolean).join('\n'),
    extras: {
      remedios: _fotografarRemedios(), cids: [..._cidsLancadosNaSessao],
      cidsRefracao: [..._pendingOcrRefracaoCids], exameNormal: { ..._exameNormalInjetado },
    },
  };
  // Pergunta de olho sem resposta é da consulta anterior: sai com o dado dela.
  if (typeof LadoTela !== 'undefined') LadoTela.descartar();
  _sessaoConsulta++;
  _consultaAtual = null;
  injectAll._cidPendente = false;
  _analiseEmAndamento = false;
  processingIndicator.classList.add('hidden');
  return anterior;
}

/** A fila não gravou: a retomada deste slot não pode cair na gravação seguinte. */
async function _soltarRetomada(id) {
  if (!id) return;
  DilatacaoPausas.bloquear(id);
  try { await DilatacaoPausas.atualizar(id, { retomar: false }); }
  catch (e) { console.error('[Consultas] Pausa anterior não desarmada:', e && e.message); }
  // Sem escrita não há storage.onChanged: redesenhar para o botão Retomar aparecer.
  renderDilatacaoPausas();
}

/** Guarda o que faltava da consulta anterior e solta a pausa que ela estava usando. */
async function _soltarConsultaAnterior(anterior) {
  const consulta = anterior && anterior.consulta;
  if (!consulta) return;
  // Retida: os C.I.D. lançados já foram anotados nela um a um; um Limpar no meio
  // esvaziaria a memória do painel e os apagaria aqui.
  if (consulta.reter) delete anterior.extras.cids;
  await _atualizarGuardada(consulta, anterior.extras);
  if (consulta.slotRetomada) {
    // Armada, a pausa do paciente anterior seria anexada a esta gravação.
    try { await DilatacaoPausas.atualizar(consulta.slotRetomada, { retomar: false }); }
    catch (e) {
      console.error('[Consultas] Pausa anterior não desarmada:', e && e.message);
      DilatacaoPausas.bloquear(consulta.slotRetomada);
      renderDilatacaoPausas();
    }
  }
  renderConsultasGuardadas();
}

/** História vazia não é consulta analisada: devolve o motivo para segurar, ou null. */
function _motivoAnaliseIncompleta(wd, emDilatacao) {
  const d = wd && wd.dados;
  if (!d || emDilatacao || wd.dilatacaoDetectada) return null;
  const vazio = (v) => !String(v == null ? '' : v).trim();
  if (wd.tipo_consulta === 'primeira_consulta' && vazio(d.hda)) {
    return 'a análise voltou sem a história da doença atual (HDA)';
  }
  if (wd.tipo_consulta === 'retorno' &&
      [d.retorno, d.medicacoes_em_uso, d.diagnostico, d.conduta, d.tratamento].every(vazio)) {
    return 'a análise do retorno voltou sem nenhum dado';
  }
  return null;
}

// ── AVISOS ──────────────────────────────────────────────────────────────────

/** Aviso fixo (não some sozinho), com botões opcionais: [{ rotulo, aoClicar }]. */
function mostrarAvisoConsulta(id, texto, acoes) {
  const antigo = document.getElementById(id);
  if (antigo) antigo.remove();
  const caixa = document.createElement('div');
  caixa.id = id;
  caixa.className = 'aviso-consulta';
  const p = document.createElement('div');
  p.textContent = texto;
  caixa.appendChild(p);
  for (const a of acoes || []) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-secondary';
    b.textContent = a.rotulo;
    b.addEventListener('click', () => a.aoClicar(b, p));
    caixa.appendChild(b);
  }
  if (consultasGuardadasContainer?.parentNode) {
    consultasGuardadasContainer.parentNode.insertBefore(caixa, consultasGuardadasContainer);
  } else {
    document.body.appendChild(caixa);
  }
}

function limparAvisosConsulta() {
  for (const id of ['exameContraditorio', 'cidsNaoLancados', 'consultaPerdida', 'pausaNaoGuardada',
    'ladoFechado', 'ladoAjuste', 'ladoNaoConfirmado']) {
    const el = document.getElementById(id);
    if (el) el.remove();
  }
}

function _avisarCidsNaoLancados(anterior) {
  if (!anterior || !anterior.cidsPendentes) return;
  mostrarAvisoConsulta('cidsNaoLancados',
    'C.I.D. da consulta anterior que podem não ter entrado. Confira na ficha dela: ' +
    anterior.cidsPendentes.split('\n').join('; '));
}

/**
 * O gatilho de voz escreveu exame NORMAL durante a gravação e o diagnóstico final afirma
 * achado, sem texto novo para o campo. Avisa e oferece apagar; não redige nada.
 */
function _avisarExameContraditorio(dxAnterior, dxPosterior, corrigido) {
  const campos = [];
  if (dxAnterior && _exameNormalInjetado.biomicroscopia && !(corrigido && corrigido.biomicroscopia)) campos.push('biomicroscopia');
  if (dxPosterior && _exameNormalInjetado.fundoscopia && !(corrigido && corrigido.fundoscopia)) campos.push('fundoscopia');
  if (!campos.length) return;
  const textos = { ..._exameNormalInjetado };
  const nomes = campos.join(' e ');
  console.warn('[ExamesNormais] Texto normal do gatilho contradiz o diagnóstico:', nomes);
  mostrarAvisoConsulta('exameContraditorio',
    `Atenção: o diagnóstico tem um achado, mas a ${nomes} ficou como NORMAL na ficha. Corrija antes de fechar.`,
    campos.map(campo => ({
      rotulo: `Apagar a ${campo} normal`,
      aoClicar: async (botao, linha) => {
        if (!confirm(`Apagar o texto normal da ${campo} na ficha aberta agora no SHOSP?\n\nConfira se é a ficha desta consulta.`)) return;
        botao.disabled = true;
        const aba = await _getShospTab();
        const r = aba ? await sendToTab(aba.id, { action: 'removerExameNormal', data: { campo, texto: textos[campo] } }) : null;
        if (r && r.success) {
          linha.textContent = `Texto normal da ${campo} apagado. Descreva o achado na ficha.`;
          return;
        }
        botao.disabled = false;
        linha.textContent = r === 'CONTEXT_INVALIDATED' ? 'Recarregue a aba do SHOSP (F5) e tente de novo.'
          : (r && r.error) || 'O SHOSP não respondeu. Corrija a ficha manualmente.';
      },
    })));
}

// ── LISTA ───────────────────────────────────────────────────────────────────

async function renderConsultasGuardadas() {
  if (!consultasGuardadasContainer) return;
  let lista = [];
  try { lista = await ConsultasGuardadas.listar(); }
  catch (e) { console.error('[Consultas] Lista não carregada:', e && e.message); }
  // A consulta em análise agora já tem o indicador próprio.
  lista = lista.filter(c => !(_consultaAtual && c.id === _consultaAtual.id && _consultasEmVoo.has(c.id)));
  // A que espera o olho já tem a própria tela no alto do painel.
  const aguardaOlho = typeof LadoTela !== 'undefined' ? LadoTela.consultaPendente() : null;
  lista = lista.filter(c => c.id !== aguardaOlho);
  consultasGuardadasContainer.textContent = '';
  consultasGuardadasContainer.classList.toggle('hidden', !lista.length);
  for (const c of lista.reverse()) consultasGuardadasContainer.appendChild(_linhaConsultaGuardada(c));
}

function _linhaConsultaGuardada(c) {
  const emVoo = _consultasEmVoo.has(c.id);
  const caixa = document.createElement('div');
  caixa.className = 'aviso-consulta';
  const titulo = document.createElement('div');
  titulo.textContent = `Consulta das ${ConsultasGuardadas.hora(c)}: ` + (emVoo
    ? 'ainda em análise. Vai ficar guardada aqui.'
    : `não entrou no prontuário (${c.motivo || 'o painel foi fechado antes do fim'}).`);
  caixa.appendChild(titulo);

  const texto = document.createElement('textarea');
  texto.readOnly = true;
  texto.rows = 6;
  texto.value = c.texto;
  texto.classList.toggle('hidden', !_consultasTextoAberto.has(c.id));

  const botao = (rotulo, classe, aoClicar) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn ' + classe;
    b.textContent = rotulo;
    b.addEventListener('click', aoClicar);
    caixa.appendChild(b);
  };
  if (!emVoo) {
    botao(c.resposta ? 'Inserir na ficha aberta' : 'Analisar de novo', 'btn-primary', () => retomarConsultaGuardada(c.id));
  }
  botao('Ver texto', 'btn-secondary', () => {
    if (_consultasTextoAberto.has(c.id)) _consultasTextoAberto.delete(c.id);
    else _consultasTextoAberto.add(c.id);
    texto.classList.toggle('hidden', !_consultasTextoAberto.has(c.id));
  });
  if (!emVoo) {
    botao('Descartar', 'btn-secondary', async () => {
      if (!confirm(`Descartar a consulta das ${ConsultasGuardadas.hora(c)}? O texto será apagado.`)) return;
      if (_consultaAtual && _consultaAtual.id === c.id) _consultaAtual = null;
      try { await ConsultasGuardadas.remover(c.id); }
      catch (e) { titulo.textContent = 'Não foi possível descartar. Tente de novo.'; }
    });
  }
  caixa.appendChild(texto);
  return caixa;
}

/** O médico mandou inserir: recompõe o estado daquela consulta e segue o fluxo normal. */
async function retomarConsultaGuardada(id) {
  const avisar = (msg) => { statusText.textContent = msg; statusText.style.color = '#eab308'; };
  const ocupado = () => isRecording || _analiseEmAndamento || _gravacaoBloqueada() ||
    injectAll._cidPendente || handleSearchCid._running;
  if (ocupado()) { avisar('Termine a consulta em curso antes de inserir a guardada.'); return; }
  if (cameraData && !cameraDataInjected) { avisar('Injete ou limpe os exames da câmera antes.'); return; }

  const c = await ConsultasGuardadas.obter(id).catch(() => null);
  if (!c) { renderConsultasGuardadas(); return; }
  if (!confirm(`A ficha aberta agora no SHOSP é a do paciente das ${ConsultasGuardadas.hora(c)}?\n\nOs dados desta consulta vão entrar nela.`)) return;
  if (ocupado()) { avisar('Termine a consulta em curso antes de inserir a guardada.'); return; }

  _concluindoConsulta = true; // ninguém começa a gravar durante a recomposição
  try {
    _abrirNovaConsulta();
    StateManager.resetSession();
    limparAvisosConsulta();
    document.getElementById('pausaRetida-' + c.id)?.remove();
    const banner = document.getElementById('clinicalWarningBanner');
    if (banner) banner.remove();
    _bioOrfaSnapshot = null;
    if (diagnosticoField) diagnosticoField.value = '';
    if (diagnosticoRetornoField) diagnosticoRetornoField.value = '';

    Object.assign(SessionFlags, c.flags || {});
    recognizedText = c.texto;
    _cidsLancadosNaSessao = new Set(c.cids || []);
    _pendingOcrRefracaoCids = [...(c.cidsRefracao || [])];
    _exameNormalInjetado = { biomicroscopia: null, fundoscopia: null, ...(c.exameNormal || {}) };
    if (typeof _remediosPendentes !== 'undefined') {
      _remediosPendentes = (c.remedios || []).map(r => ({ ...r }));
      _remedioRenderPendentes();
    }
    // injectAll mescla a pausa ARMADA: tem que ser a deste paciente ou nenhuma.
    if (c.slotRetomada) await DilatacaoPausas.marcarRetomada(c.slotRetomada);
    else await DilatacaoPausas.desmarcarRetomadas();
  } catch (e) {
    console.error('[Consultas] Falha ao reabrir a consulta:', e);
    _concluindoConsulta = false;
    avisar('Não foi possível reabrir a consulta. Ela continua guardada.');
    return;
  }
  _concluindoConsulta = false;
  await processAudioInBackground(null, c.texto, c);
}
