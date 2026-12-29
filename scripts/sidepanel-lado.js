/**
 * SIDEPANEL — TELA DE UM CLIQUE: QUAL É O OLHO?
 * ============================================================================
 * O DecisionEngine devolve `perguntasLado` para o achado de exame sem olho claro.
 * Aqui a injeção automática espera, o médico toca OD, OE ou AO em cada achado e o
 * fluxo segue pelo mesmo caminho de antes. Nada é pré-escolhido.
 *
 * Enquanto não há resposta, o dado leva `lado_pendente`: injeção automática de
 * outra origem (câmera) não o leva. A marca fica no dado mesmo depois de a tela
 * fechar sem resposta.
 *
 * Todo texto entra por textContent: vem do modelo.
 */
'use strict';

const LadoTela = (() => {
  const container = document.getElementById('ladoContainer');
  const NOMES = { OD: 'olho direito', OE: 'olho esquerdo', AO: 'ambos os olhos' };
  const CAMPOS = {
    hda: 'história', retorno: 'retorno', queixa_principal: 'queixa', uso: 'medicações em uso',
    medicacoes_em_uso: 'medicações em uso', antecedentes_oftalmologicos: 'antecedentes oftalmológicos',
    diagnostico: 'diagnóstico', conduta: 'conduta', tratamento: 'tratamento', medicamentos_prescritos: 'tratamento',
    biomicroscopia: 'biomicroscopia', fundoscopia: 'fundoscopia',
  };
  let _atual = null;

  /** Que campo da tela mostra cada chave dos dados (mesma escolha de displayAudioResults). */
  function _camposDaTela(wd) {
    const d = wd.dados;
    if (wd.tipo_consulta === 'primeira_consulta' || wd.tipo_consulta === 'conclusao') {
      return {
        hda: hdaField, medicacoes_em_uso: medicacoesField, antecedentes_oftalmologicos: antecedentesOftField,
        [d.alteracoes_sistemicas ? 'alteracoes_sistemicas' : 'doencas_sistemicas']: doencasSistemicasField,
        antecedentes_familiares: antecedentesFamField, diagnostico: diagnosticoField, conduta: condutaField,
        [d.tratamento ? 'tratamento' : 'medicamentos_prescritos']: medicamentosPrescritosField,
      };
    }
    return {
      [d.retorno ? 'retorno' : 'hda']: retornoField, [d.uso ? 'uso' : 'medicacoes_em_uso']: medicacoesRetornoField,
      diagnostico: diagnosticoRetornoField, conduta: condutaRetornoField,
      [d.tratamento ? 'tratamento' : 'medicamentos_prescritos']: medicamentosPrescritosRetornoField,
    };
  }

  /** Identidade da ficha que receberia a injeção agora; null = não deu para saber. */
  async function _ficha() {
    try {
      const t = await _getShospTab();
      return t ? [t.id, t.url, t.title].join('|') : null;
    } catch (_e) { return null; }
  }

  function _el(tag, classe, texto) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto) e.textContent = texto;
    return e;
  }

  function _desenhar(a) {
    container.textContent = '';
    container.appendChild(_el('h2', 'lado-titulo', 'Qual é o olho?'));
    a.perguntas.forEach((p, i) => {
      const bloco = _el('div', 'lado-pergunta');
      bloco.setAttribute('role', 'group');
      bloco.setAttribute('aria-labelledby', 'ladoAchado' + i);
      const nome = _el('div', 'lado-achado', p.achado);
      nome.id = 'ladoAchado' + i;
      bloco.appendChild(nome);
      bloco.appendChild(_el('div', 'lado-trecho', p.trecho ? `"${p.trecho}"` : 'O olho não foi dito na consulta'));
      const linha = _el('div', 'lado-botoes');
      const botoes = Object.keys(NOMES).map((lado) => {
        const provavel = p.sugestao === lado;
        const b = _el('button', provavel ? 'lado-btn sugerido' : 'lado-btn', lado);
        b.type = 'button';
        b.setAttribute('aria-label', `${p.achado}: ${NOMES[lado]}${provavel ? ' (provável)' : ''}`);
        b.setAttribute('aria-pressed', 'false');
        if (provavel) b.appendChild(_el('small', '', 'provável'));
        b.addEventListener('click', () => {
          if (_atual !== a || a.aplicando) return;
          a.respostas.set(p.id, lado);
          botoes.forEach(o => o.setAttribute('aria-pressed', String(o === b)));
          if (a.respostas.size === a.perguntas.length) return _concluir(a);
        });
        linha.appendChild(b);
        return b;
      });
      bloco.appendChild(linha);
      container.appendChild(bloco);
    });
    container.classList.remove('hidden');
    // Foco na tela, não num botão: um Enter distraído não pode responder.
    container.focus();
    if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
  }

  /**
   * @param {object} dados dado de trabalho (o mesmo objeto que vira audioData)
   * @param {Function|null} seguir o que injetaria agora; null = já está suspensa por outro motivo
   * @returns {boolean} false sem pergunta: quem chamou segue sem espera
   */
  function perguntar(dados, perguntas, seguir) {
    if (!perguntas || !perguntas.length) return false;
    dados.lado_pendente = true;
    const a = _atual = {
      dados, perguntas, seguir, respostas: new Map(), sessao: _sessaoConsulta,
      consulta: _consultaAtual && _consultaAtual.id, ficha: _ficha(),
    };
    _desenhar(a);
    if (seguir) {
      statusText.textContent = 'Responda o olho no alto do painel para preencher o prontuário';
      statusText.style.color = '#b45309';
    }
    renderConsultasGuardadas();
    return true;
  }

  function fechar() {
    if (!_atual) return;
    _atual = null;
    container.textContent = '';
    container.classList.add('hidden');
    renderConsultasGuardadas();
  }

  /** Outra consulta ou outra ficha: a tela some e o dado sem resposta sai do painel. */
  function descartar(aviso) {
    const a = _atual;
    if (!a) return;
    fechar();
    if (audioData === a.dados) {
      audioData = null;
      audioDataInjected = false;
      Object.values(_camposDaTela(a.dados)).forEach(f => { f.value = ''; });
      consultationType.classList.add('hidden');
      audioFieldsContainer.classList.add('hidden');
      document.getElementById('clinicalWarningBanner')?.remove();
      updateDataSummary();
    }
    if (aviso) mostrarAvisoConsulta('ladoFechado', aviso);
  }

  const _FICHA_MUDOU = 'A pergunta do olho foi fechada porque a ficha aberta mudou. Nada foi preenchido. ' +
    'A consulta continua guardada: abra a ficha daquele paciente para inserir.';

  async function _conferirFicha() {
    const a = _atual;
    if (!a || a.aplicando) return;
    const antes = await a.ficha;
    const agora = await _ficha();
    if (_atual === a && !a.aplicando && antes && agora !== antes) descartar(_FICHA_MUDOU);
  }

  /** Põe as respostas sobre o texto ATUAL dos campos. Devolve o que ficou para ajuste à mão. */
  function _aplicar(a) {
    const d = a.dados.dados;
    const tela = _camposDaTela(a.dados);
    const envolvidos = [...new Set(a.perguntas.flatMap(p => p.campos.map(c => c.campo)))];
    let atual = { ...d };
    for (const campo of envolvidos) if (tela[campo]) atual[campo] = tela[campo].value;
    const antes = { ...atual };
    // Linha comum a achados respondidos com olhos diferentes não recebe nenhum: um
    // olho só na linha valeria também para o outro achado.
    const chave = c => c.campo + '\n' + c.linha;
    const respondidas = new Map();
    for (const p of a.perguntas) {
      for (const c of p.campos) {
        respondidas.set(chave(c), (respondidas.get(chave(c)) || new Set()).add(a.respostas.get(p.id)));
      }
    }
    const escritas = new Set();
    const falhas = [];
    for (const p of a.perguntas) {
      const lado = a.respostas.get(p.id);
      const ruins = new Set(p.campos.filter(c => respondidas.get(chave(c)).size > 1).map(c => c.campo));
      const campos = p.campos.filter(c => respondidas.get(chave(c)).size === 1 && !escritas.has(chave(c)));
      const r = DecisionEngine.aplicarLado(atual, { campos }, lado);
      atual = r.dados;
      r.naoAplicados.forEach(c => ruins.add(c));
      campos.filter(c => !r.naoAplicados.includes(c.campo)).forEach(c => escritas.add(chave(c)));
      ruins.forEach(c => falhas.push(`${p.achado} (${lado}) em ${CAMPOS[c] || c}`));
    }
    for (const campo of envolvidos) {
      if (atual[campo] === antes[campo]) continue;
      d[campo] = atual[campo];
      if (tela[campo]) tela[campo].value = atual[campo];
    }
    return falhas;
  }

  /** Tira do banner os avisos dos achados respondidos. */
  function _limparBanner(perguntas) {
    const banner = document.getElementById('clinicalWarningBanner');
    if (!banner) return;
    banner.querySelectorAll('li').forEach((li) => {
      if (perguntas.some(p => li.textContent.startsWith(p.achado + ':'))) li.remove();
    });
    if (!banner.querySelectorAll('li').length && !banner.querySelector('#bioOrfaActions')) banner.remove();
  }

  async function _concluir(a) {
    a.aplicando = true;
    const antes = await a.ficha;
    const agora = await _ficha();
    // Durante a espera: nova gravação, Limpar ou injeção manual já fecharam a tela.
    if (_atual !== a) return;
    if (a.sessao !== _sessaoConsulta || audioData !== a.dados) { descartar(); return; }
    if (antes && agora !== antes) { descartar(_FICHA_MUDOU); return; }
    const falhas = _aplicar(a);
    fechar();
    _limparBanner(a.perguntas);
    if (falhas.length) {
      // O texto ficou sem o olho respondido, ou com outro: `lado_pendente` continua e
      // nada entra sozinho (nem pela câmera) até o médico ajustar e clicar em Injetar.
      mostrarAvisoConsulta('ladoAjuste', 'Nada foi preenchido na ficha. Ajuste o olho no painel e clique em Injetar: ' + falhas.join('; ') + '.');
      statusText.textContent = 'Ajuste o olho no painel e clique em Injetar';
      statusText.style.color = '#b45309';
      return;
    }
    delete a.dados.lado_pendente;
    if (a.seguir && antes) { await a.seguir(); return; }
    statusText.textContent = 'Olho preenchido. Confira os campos e clique em Injetar.';
    statusText.style.color = '#b45309';
  }

  /** O médico injetou com o botão sem responder: vai o que está nos campos. */
  function injetadoSemResposta() {
    const a = _atual;
    if (!a) return;
    fechar();
    mostrarAvisoConsulta('ladoNaoConfirmado',
      `Injetado sem confirmar o olho de: ${a.perguntas.map(p => p.achado).join(', ')}. Confira na ficha.`);
  }

  chrome.tabs.onActivated?.addListener(() => _conferirFicha());
  chrome.tabs.onUpdated?.addListener((_id, mudou) => { if (mudou && (mudou.url || mudou.title)) _conferirFicha(); });

  return {
    perguntar, fechar, descartar, injetadoSemResposta,
    consultaPendente: () => (_atual ? _atual.consulta : null),
  };
})();
