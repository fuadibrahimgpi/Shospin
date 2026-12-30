/**
 * DECISION ENGINE v6 — Guards pós-LLM centralizados (ponto autoritativo)
 * ============================================================================
 *
 * Tarefa: aplicar regras de segurança clínica DEPOIS que o GeminiInterviewAgent
 * devolveu uma resposta JSON, retornando uma DECISÃO derivada sem mutar a
 * resposta crua.
 *
 * Entradas:
 *   - rawAIResponse: objeto JSON parseado vindo do Gemini (não modificado)
 *   - context: {
 *       transcribedText,  — texto-fonte da transcrição
 *       hookFlags,        — flags do VoiceHookAgent já disparadas durante gravação
 *       requestId,        — UUID gerado pelo caller (opcional; gerado aqui se ausente)
 *       tipoConsulta,     — string descritiva do tipo de consulta (opcional)
 *       pseudofacia,      — { detected, lado } de parsePseudofaciaFromDados (opcional;
 *                           sem ele o guard tenta o global do sidepanel)
 *     }
 *
 * Saída (Decision v6):
 *   - clonedAIResponse  — cópia rasa da resposta com guards aplicados
 *   - injectFlags       — { injectExamesNormais, injectBlefarite, dilatacao }
 *                         JÁ reconciliados com hooks (mutual exclusion aplicado)
 *   - guardsApplied     — array de strings descrevendo o que foi alterado
 *   - guardsFalhos      — [{ guard, erro }] guards que lançaram exceção (os demais rodaram)
 *   - camposInesperados — campos de `dados` que não vieram como texto nem lista de textos
 *   - segurarInjecao    — true quando a verificação ficou incompleta: o painel mostra
 *                         os campos para conferência e NÃO injeta sozinho
 *   - motivoSegurar     — texto do motivo (null quando segurarInjecao é false)
 *   - metadata          — { requestId, timestamp, engineVersion, tipoConsulta }
 *
 * Uso:
 *   const decision = window.DecisionEngine.buildDecision(rawResponse, ctx);
 *   // decision.clonedAIResponse — usar em displayAudioResults / injectAll
 *   // decision.injectFlags.dilatacao — verificar pausa para dilatação
 *   // decision.guardsApplied — logar para auditoria
 */
'use strict';

(function (root) {
  const ENGINE_VERSION = '6.0';

  // ------------------------------------------------------------------
  // Léxico de medicamentos — a ÚNICA lista de nomes de remédio do projeto
  // (config/medicamentos-lexico.js). Este arquivo não escreve nome de remédio:
  // toda lista usada pelos guards é GERADA do léxico em _listasDoLexico(). O
  // teste [LEXICO-UNICO-1] barra lista nova escrita à mão aqui.
  //
  // Em Node (testes) o léxico vem por require; no painel, do <script> carregado
  // antes deste em sidepanel.html. Sem léxico, _lexico() LANÇA: o guard que
  // precisava dele falha, e buildDecision segura a injeção (não falha aberto).
  // ------------------------------------------------------------------
  const _LexicoNode = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('../config/medicamentos-lexico.js') : null;

  function _lexico() {
    const L = _LexicoNode || (typeof globalThis !== 'undefined' ? globalThis.MedicamentosLexico : null);
    if (!L || typeof L.fonteDeClasse !== 'function') {
      throw new Error('léxico de medicamentos não carregado (config/medicamentos-lexico.js)');
    }
    return L;
  }

  // Todas as regex abaixo são para texto MINÚSCULO E SEM ACENTO (_normalizeForGuard).
  let _listasMedCache = null;
  function _listasDoLexico() {
    const L = _lexico();
    // Remédio aprendido pela câmera muda o léxico com o painel aberto.
    if (_listasMedCache && _listasMedCache.versaoLexico === L.versaoLexico()) return _listasMedCache;
    const prot = L.protocolo('blefarite');
    _listasMedCache = {
      versaoLexico: L.versaoLexico(),
      // Nome registrado do colírio do protocolo da blefarite ("Tobramicina + dexametasona").
      protocoloNome: prot.principio,
      // Linha do tratamento que COMEÇA com o nome do protocolo.
      linhaProtocolo: new RegExp('^\\s*(?:[-•*]\\s*)?' + L.fonteDoPrincipio(prot.id) + '\\b'),
      // A fala PRONUNCIA o remédio do protocolo (marca, variante de voz ou um dos princípios).
      protocoloPronunciado: new RegExp(L.fonteDoRemedio(prot.id)),
      // A fala diz a classe ATB/corticoide ou um dos princípios do protocolo (Guard 2).
      classeOuPrincipioDoProtocolo: new RegExp('antibiotico|corticoide|' + L.radicaisDoPrincipio(prot.id).join('|')),
      // A linha já NOMEIA um antibiótico, um corticoide ou uma associação dos dois.
      colirioNomeado: new RegExp(L.fonteDeClasse(['antibiotico', 'corticoide', 'associacao_atb_cortic'])),
      // A fala cita antibiótico: a classe dita ou qualquer antibiótico/associação.
      falaAntibiotico: new RegExp(L.PALAVRAS_DE_CLASSE.antibiotico + '|' + L.fonteDeClasse(['antibiotico', 'associacao_atb_cortic'])),
      // A fala cita corticoide: a classe dita, qualquer corticoide ou uma associação ATB+corticoide.
      falaCorticoide: new RegExp(L.PALAVRAS_DE_CLASSE.corticoide + '|' + L.fonteDeClasse(['corticoide', 'associacao_atb_cortic'])),
      // Remédio de uso contínuo: hipotensor ou lubrificante (inclusive a palavra "lubrificante").
      remedioCronico: new RegExp(L.fonteDeClasse(['hipotensor', 'lubrificante'], { genericos: true })),
      // Lubrificante NOMEADO: marca ou princípio (a palavra "lubrificante" sozinha não conta).
      lubrificanteNomeado: new RegExp(L.fonteDeClasse(['lubrificante'])),
      // Colírio de glaucoma citado.
      hipotensor: new RegExp(L.fonteDeClasse(['hipotensor'])),
    };
    return _listasMedCache;
  }

  // ------------------------------------------------------------------
  // Cópia rasa para evitar mutação acidental do input.
  // ------------------------------------------------------------------
  function _shallowCloneAIResponse(raw) {
    if (!raw || typeof raw !== 'object') return raw;
    const out = Object.assign({}, raw);
    if (raw.dados && typeof raw.dados === 'object') {
      out.dados = Object.assign({}, raw.dados);
    }
    return out;
  }

  // ------------------------------------------------------------------
  // Helpers para detecção de ruído
  // ------------------------------------------------------------------

  function _normalizeForGuard(text) {
    if (!text) return '';
    const t = text
      .toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '');
    // Erro de voz: "compressas" vira "com pressas" (log 2026-12-11 17:52 — a
    // blefarite foi desfeita porque a compressa sumiu da fala). Plural: sempre
    // compressa; singular só com cuidado de pálpebra por perto ("com pressa" comum).
    // Mesma regra de ClinicalTriggers.corrigirCompressaVoz.
    return t
      // "blefalite": erro de voz de blefarite (log 2026-12-11, retorno de blefarite
      // com a flag e o diagnóstico desfeitos).
      .replace(/\bblefalit(e|es)\b/g, 'blefarit$1')
      .replace(/\bcom\s+pressas\b/g, 'compressas')
      .replace(/\bcom\s+pressa\b/g, (m, off, all) => (
        /higiene|xampu|shampoo|shampu|lubrific|morna|morno|agua|cilio|palpebr/.test(all.slice(Math.max(0, off - 60), off + m.length + 60))
          ? 'compressa' : m));
  }

  // Vocabulário clínico oftalmológico mínimo esperado em uma transcrição real.
  const _CLINICAL_VOCAB_RE = /\b(visao|vista|vistas|olho|olhos|ocular|oculares|cega|cego|cegas|cegos|cegueira|retina|cornea|corneal|cristalino|macula|macular|nervo|pressao|tonometria|fundoscopia|dilata|colirio|biometria|refracao|catarata|glaucoma|astigmatismo|miopia|hipermetropia|cirurgia|lio|acuidade|fotofobia|lacrimejamento|conjuntiva|conjuntival|iris|esclerotica|pupila|pupilar|blefarite|calazio|ceratocone|biomicroscopia|campimetria|pachimetria|oct|lente|lentes|oftalmologico|oftalmologica|intraocular|periocular|refrac|oculo|oculos|grau|graus|consulta|consultas|retorno|retornos|receita|receitas|exame|exames|paciente|pacientes|medico|medica|medicos|medicas|doutor|doutora|doutores|doutoras|lagrima|lagrimas|medicacao|medicacoes|medicamento|medicamentos|remedio|remedios|posologia|gotas|gota|gotinha|gotinhas|instilar|pingar|acompanhamento|manutencao|conduta|tratamento|tratamentos|quadro|pterigio|higiene|compressa|compressas|omega|palpebra|palpebras|cilio|cilios|shampoo|casquinha|casquinhas|leitura|ler|perto|longe|multifocal|multifocais|laser|yag|hordeolo|tersol)\b/g;

  // Indicadores de ruído: palavrões ou tokens claramente não-clínicos e incoerentes.
  const _NOISE_INDICATOR_RE = /\b(merda|porra|caralho|puta|fodase|foda.se|cacete|desgraça|desgraca|inferno|droga)\b/;

  // ------------------------------------------------------------------
  // GUARDS — aplicados em sequência sobre a cópia da resposta.
  // Cada guard recebe (cloned, ctx, log) e muta SOMENTE a cópia.
  // ------------------------------------------------------------------

  /**
   * Guard 0: detecta transcrição incoerente (ruído extremo ou ausência de
   * vocabulário clínico mínimo). Deve ser chamado ANTES dos demais guards e
   * FORA do bloco `if (cloned && cloned.dados)`.
   */
  function _guardTranscricaoIncoerente(cloned, ctx, log) {
    if (!cloned) return;
    const text = _normalizeForGuard(ctx.transcribedText || '');
    if (!text) return;

    const words = text.trim().split(/\s+/);
    const totalWords = words.length;
    // Nome de remédio também é vocabulário clínico; quem conta é o léxico.
    const clinicalMatches = (text.match(_CLINICAL_VOCAB_RE) || []).length + _lexico().contarMencoes(text);
    const hasProfanity = _NOISE_INDICATOR_RE.test(text);

    const isNoisy =
      (totalWords >= 15 && clinicalMatches < 2) ||
      (hasProfanity && clinicalMatches < 3);

    if (!isNoisy) return;

    cloned.noiseDetected    = true;
    cloned.revisao_manual   = true;
    cloned.motivo_revisao_manual = 'Transcrição incoerente detectada pelo DecisionEngine.';

    if (cloned.dados) {
      cloned.dados.diagnostico              = null;
      cloned.dados.conduta                  = null;
      cloned.dados.tratamento               = null;
      cloned.dados.antecedentes_familiares  = null;
      cloned.dados.antecedentes_oftalmologicos = null;
    }

    log.push(`Transcrição incoerente: ${totalWords} palavras, ${clinicalMatches} termos clínicos — revisão manual obrigatória`);
  }

  // Anexa um aviso clínico à resposta (exibido ao médico pelo sidepanel).
  function _pushAviso(cloned, texto) {
    if (!cloned) return;
    if (!Array.isArray(cloned.avisos)) cloned.avisos = [];
    if (!cloned.avisos.includes(texto)) cloned.avisos.push(texto);
  }

  /**
   * Evidência de blefarite na transcrição, em DOIS níveis (2026-08-04).
   *
   *   • `exame`     — o médico DESCREVEU inflamação palpebral: palavra-diagnóstico,
   *                   descritor clínico do bordo/margem ou descrição leiga com um
   *                   SINAL observável (vermelhidão, crosta, caspa, secreção,
   *                   pontinho de inflamação…). Só este nível autoriza o texto
   *                   descritivo de biomicroscopia ("hiperemia e espessamento da
   *                   margem palpebral, telangiectasias…").
   *   • `qualquer`  — inclui também a evidência apenas de MANEJO (shampoo,
   *                   compressa + higiene, "glândulas de óleo da pálpebra"). Basta
   *                   para manter a flag, a conduta e o tratamento de blefarite,
   *                   mas NÃO para afirmar achados que ninguém examinou.
   *
   * Motivo da separação: log 2026-08-04 — receita de shampoo + lubrificante fez o
   * prontuário afirmar hiperemia, telangiectasias e disfunção de meibômio em uma
   * consulta de refração, sem uma palavra sobre a pálpebra no exame.
   * (No mesmo dia "com secreção espessa" saiu do template — ver BIOMICROSCOPIA_BLEFARITE.)
   */
  function _detectBlefariteEvidencia(rawText) {
    const text = rawText || '';
    const normText = _normalizeForGuard(text);

    // Estrutura anatômica citada (uma das pontas da conjunção leiga).
    const hasEstruturaPalpebral = /palpebr|cilio|meibom|bordo\s+do\s+olho/.test(normText);
    // SINAL observável — o que caracteriza um achado de exame. "higiene", "óleo" e
    // "glândula" ficam de fora: são manejo/anatomia, não inflamação descrita.
    const hasSinalInflamatorio = /inflama|vermelh|hipereme|hiperemi|crosta|caspa|descama|secre|espess|edema|inchad|entupid|obstru|disfun|telangiectasi|calazio|tercol/.test(normText);
    // ASR come "inflamação" e devolve "informação" (log 2026-08-05: "uma
    // informaçãozinha na pálpebra" — o achado descrito pelo médico, perdido).
    // "informação" é palavra comum demais para valer sozinha; só conta COLADA à
    // estrutura palpebral, onde ninguém fala de informação. Cobre o diminutivo
    // ("-zinha") e as trocas vizinhas de fonema que o reconhecedor faz.
    const _ASR_INFLAMACAO = '(?:in|im|en|em)f[oa]rma[cs][ao]\\w*';
    const hasInflamacaoAsr =
      new RegExp(`${_ASR_INFLAMACAO}\\s+(?:\\w+\\s+){0,2}(?:palpebr|bordo|cilio)`).test(normText) ||
      new RegExp(`(?:palpebr\\w*|bordo|cilios?)\\s+(?:\\w+\\s+){0,2}${_ASR_INFLAMACAO}`).test(normText);
    // "irritado" é o termo leigo mais colado em OLHO ("o olho está irritado, passa o
    // shampoo nos cílios") — na conjunção solta ele transformaria toda consulta de olho
    // irritado em blefarite descrita. Só conta ADJACENTE à estrutura palpebral, que é
    // como o médico descreve o achado de fato ("pálpebra um pouco irritada").
    const hasPalpebraIrritada =
      /(palpebr\w*|bordo|cilios?)\s+(\w+\s+){0,2}irritad/.test(normText) ||
      /irritad\w*\s+(\w+\s+){0,2}(palpebr|bordo|cilio)/.test(normText);
    // Achado leigo na base dos cílios / pálpebra ("cílios sujinhos", "sujeirinha na
    // raiz dos cílios", "gordura/resíduo/oleosidade nos cílios/pálpebra"). Exige
    // adjacência (<= 3 palavras) à estrutura palpebral para não confundir com anatomia
    // geral ("glândulas da pálpebra que produzem óleo") nem com "olho irritado".
    const _ACHADO_LEIGO_PALPEBRA = '(?:sujeir\\w*|suj(?:[oa]|inh[oa])\\w*|residuo\\w*|gordur\\w*|oleosidad\\w*|oleos[oa]\\w*|seborrei\\w*|escama\\w*)';
    const hasAchadoLeigoPalpebral =
      new RegExp(`(?:palpebr\\w*|bordo|cilios?)\\s+(?:\\w+\\s+){0,3}${_ACHADO_LEIGO_PALPEBRA}`).test(normText) ||
      new RegExp(`${_ACHADO_LEIGO_PALPEBRA}\\s+(?:\\w+\\s+){0,3}(?:palpebr\\w*|bordo|cilios?)`).test(normText);
    // Sinal AMPLO (nível de manejo) — mantém o comportamento histórico da flag.
    const hasSinalOuManejo = hasSinalInflamatorio || hasInflamacaoAsr || hasAchadoLeigoPalpebral || /oleos|oleo\b|lipidic|glandul|higiene|vermelhid/.test(normText);

    const exame =
      // (a) palavras-diagnóstico explícitas
      /blefarite|meibomite|disfun[çc][ãa]o\s+de\s+meibom/i.test(text) ||
      /blefarite|meibomite|disfuncao\s+de\s+meibom/.test(normText) ||
      // (b) descritores clínicos da pálpebra (sem acentos, já normalizados)
      /inflamacao\s+(da\s+|na\s+)?palpebra|palpebra\s+inflamada|inflamacao\s+palpebral|bordo\s+palpebral|margem\s+palpebral/.test(normText) ||
      // (c) descrição leiga COM sinal observável (log 2026-07-29)
      (hasEstruturaPalpebral && hasSinalInflamatorio) ||
      // (c') "pálpebra irritada" — exige adjacência (ver hasPalpebraIrritada)
      hasPalpebraIrritada ||
      // (c'') "informação na pálpebra" = "inflamação" comida pelo ASR
      hasInflamacaoAsr ||
      // (c''') achado leigo na base dos cílios / pálpebra
      hasAchadoLeigoPalpebral ||
      // (c'''') protocolo ativo completo (cuidado palpebral + colírio da blefarite)
      _protocoloAtivoBlefarite(text);

    const qualquer =
      exame ||
      // (d) padrão de tratamento de blefarite. "higiene palpebral" adjacente era
      // estrito demais — o médico diz "volta só para higiene" falando da pálpebra.
      (/compressa/.test(normText) && /higiene|palpebr|cilio/.test(normText)) ||
      // (e) shampoo — em oftalmologia indica higiene palpebral (retorno de blefarite sem repetir diagnóstico)
      /shampoo/.test(normText) ||
      // (f) descrição leiga de manejo/anatomia
      (hasEstruturaPalpebral && hasSinalOuManejo);

    return { exame, qualquer };
  }

  /**
   * Guard 1: blefarite só é válida se há evidência clínica na transcrição
   * (nível `qualquer` de _detectBlefariteEvidencia).
   * Remove flag E entrada do diagnóstico quando nenhum sinal está presente.
   */
  function _guardBlefariteLiteral(cloned, ctx, log) {
    const hasBlefariteKeyword = _detectBlefariteEvidencia(ctx.transcribedText).qualquer;

    if (cloned.injectBlefarite === true && !hasBlefariteKeyword) {
      cloned.injectBlefarite = false;
      log.push('injectBlefarite revertido — nenhuma evidência clínica de blefarite na transcrição');
    }

    // Remove blefarite do diagnóstico se foi inferida sem nenhuma evidência.
    if (!hasBlefariteKeyword && cloned.dados && cloned.dados.diagnostico) {
      const lines = cloned.dados.diagnostico.split('\n');
      const filtered = lines.filter(l => !/blefarite|meibomite/i.test(l));
      if (filtered.length !== lines.length) {
        cloned.dados.diagnostico = filtered.join('\n').trim() || null;
        log.push('Blefarite removida do diagnóstico — nenhuma evidência clínica na transcrição');
      }
    }
  }

  /**
   * Guard 2: a linha "Associação ATB+corticoide" (expressão de GRUPO/nível 2) só
   * permanece se há menção explícita de antibiótico/corticoide na transcrição.
   * Sem esse apoio, a classe não pode ser afirmada — mas a prescrição NÃO é apagada:
   * é REBAIXADA ao nível genérico ("Medicação ocular prescrita"), preservando a
   * posologia. Backstop determinístico da HIERARQUIA DE NOMEAÇÃO do prompt (nível 3).
   */
  function _guardAssociacaoATB(cloned, ctx, log) {
    const tratamento = cloned.dados && cloned.dados.tratamento;
    if (!tratamento) return;
    const hasAssocLine = /associa[çc][ãa]o.*atb|atb.*corticoide/i.test(tratamento);
    if (!hasAssocLine) return;
    // TRÊS situações (regra do médico, 2026-11-15): a fala diz (1) antibiótico E corticoide,
    // (2) só antibiótico ou (3) só corticoide. A associação só vale na (1); nas outras
    // a linha cai para a classe que FOI dita. Nada dito → genérico (nível 3).
    const listas = _listasDoLexico();
    const fala = _normalizeForGuard(ctx.transcribedText || '');
    const temATB = listas.falaAntibiotico.test(fala);
    const temCort = listas.falaCorticoide.test(fala);
    if (temATB && temCort) return;
    const novoDescritor = temATB ? 'Colírio antibiótico ' : temCort ? 'Colírio corticoide ' : 'Medicação ocular prescrita ';
    // Remove o descritor de classe (tudo de "Associação" até o início da posologia, isto é,
    // o primeiro dígito), preservando gota/frequência/olho.
    const downgraded = tratamento
      .split('\n')
      .map(line => /associa[çc][ãa]o/i.test(line)
        ? line.replace(/associa[çc][ãa]o\s*(?:\([^)]*\))?\s*/i, novoDescritor).trim()
        : line)
      .join('\n')
      .trim();
    cloned.dados.tratamento = downgraded || null;
    log.push('Linha "Associação" rebaixada para "' + novoDescritor.trim() + '" — ' +
      (temATB ? 'só antibiótico' : temCort ? 'só corticoide' : 'nenhuma classe') + ' mencionado na transcrição');
  }

  /**
   * Guard 2b: PROTOCOLO DECLARADO da blefarite (nível 1.5) aplicado de forma
   * determinística sobre o tratamento — backstop do prompt, não substituto dele.
   *
   * Quando a fala traz o combo do consultório (compressa e/ou higiene/shampoo +
   * um colírio a pingar) e o modelo devolveu o colírio SEM nome ("Medicação ocular
   * prescrita", "Associação (ATB + corticoide ocular)", "Colírio"), a linha é
   * PROMOVIDA para "Tobramicina + dexametasona", preservando a posologia.
   *
   * Três limites, todos deliberados:
   *  1) O nível 1 vence o 1.5: se o tratamento já nomeia um princípio ativo,
   *     o guard não toca em nada (o médico pode ter dito "Maxitrol").
   *  2) PROMOVE, nunca CRIA: sem linha de colírio genérica, nada é acrescentado —
   *     inventar prescrição é o bug que a REGRA ANTI-INVENÇÃO do prompt proíbe.
   *  3) O gatilho NÃO exige os três itens literais nem a posologia "3x/dia".
   *     Essa exigência literal foi justamente o bug de 2026-08-03: a fala real
   *     ("mantém o tratamento fazendo a compressa lavando com shampoo e usando
   *     colírio até ele acabar") não diz "higiene palpebral" nem a frequência.
   *
   * Roda DEPOIS de _guardAssociacaoATB de propósito: aquele guard rebaixa
   * "Associação" → "Medicação ocular prescrita" quando a transcrição não tem as
   * palavras antibiótico/corticoide — que é o caso desta fala. Uma passada só
   * levanta tanto a linha rebaixada quanto a que já veio genérica.
   */
  // O nome do colírio do protocolo ("Tobramicina + dexametasona") e a lista de
  // "colírio já nomeado" (antibióticos, corticoides e associações: se algum aparece
  // na linha, o médico — ou o modelo, via nível 1 — já nomeou o remédio, nada a
  // promover) vêm do léxico: _listasDoLexico().protocoloNome / .colirioNomeado.
  // Linhas que descrevem o colírio SEM identidade — os níveis 2 e 3 da hierarquia.
  const _COLIRIO_GENERICO_RE = /^(?:\s*[-•*]\s*)?(medica[çc][ãa]o\s+ocular\s+prescrita|associa[çc][ãa]o\s*(?:\([^)]*\))?|col[íi]rio(?:\s+(?:antibi[óo]tico|anti-?\s?inflamat[óo]rio|com\s+corticoide|corticoide|prescrito|da\s+blefarite|para\s+desinflamar))?)(?=\s|$)/i;
  // Linhas do mesmo bloco que NÃO são o colírio da blefarite — nunca promover.
  // ANCORADO no início da linha de propósito: a posologia canônica do próprio colírio
  // é "3x/dia após higiene palpebral" e "após a compressa" — casar essas palavras em
  // qualquer posição faria o guard pular justamente a linha que ele existe para promover.
  // Uma linha É o que ela começa dizendo.
  const _NAO_E_COLIRIO_BLEFARITE_RE = /^\s*(?:[-•*]\s*)?(?:lubrificante|carmelose|hialuronato|l[áa]grima|lagrima|hidratante|[ôo]mega|omega|compressa|higiene|shampoo|col[íi]rio\s+(?:lubrificante|hipotensor|antial[ée]rgico|de\s+alergia|para\s+(?:a\s+)?press[ãa]o)|pomada)/i;

  // O colírio da blefarite é um item DISTINTO do lubrificante (log 2026-09-15).
  // A única instrução de pingar daquela consulta era do lubrificante ("um lubrificante,
  // pode pingar quantas vezes quiser") e o detector antigo — /pingar|colírio/ solto —
  // contava isso como o colírio do protocolo. Um só detector para os dois guards do
  // protocolo: promover e remover precisam ler a mesma evidência.
  const _NAO_E_COLIRIO_DA_BLEFARITE_PERTO_RE = /lubrific|lagrima|hidratant|dilat|pressao|glaucoma|alergi/;
  // Intenção de colírio ANTI-INFLAMATÓRIO sem a palavra "colírio" — as falas reais
  // que o médico confirmou como protocolo: "um tratamento mais forte" (2026-07-07,
  // 2026-08-03) e "um tratamento pra desinflamar" (2026-08-03). "vou passar um
  // tratamento para melhorar a irritação, é coisa simples" NÃO está aqui: é o anúncio
  // do pacote compressa + higiene + lubrificante (2026-09-15).
  const _INTENCAO_COLIRIO_BLEFARITE_RE = /mais\s+forte|desinflam|anti-?\s?inflamat|antibiotic|corticoid/;

  /**
   * Guard 2b0 (regra do médico, 2026-11-15): SEQUÊNCIA PADRÃO DA BLEFARITE.
   *
   * Toda vez que a fala traz, NESTA ORDEM, compressa(s) → higiene → pingar/usar "este colírio"
   * com frequência de 3 vezes ao dia, o colírio é NECESSARIAMENTE Tobramicina + dexametasona
   * (o médico não precisa nomeá-lo). É a injeção padrão da blefarite: o pacote inteiro entra
   * no tratamento — compressa, higiene e `Tobramicina + dexametasona 3x/dia após higiene
   * palpebral` — mesmo que o modelo tenha esquecido uma das linhas (o lastro é a própria
   * sequência dita; ao contrário do protocolo 1.5, aqui a prescrição é confirmada pela fala).
   *
   * Limites: (1) o colírio da sequência não pode ser lubrificante/lágrima/hipotensor/etc.;
   * (2) remédio NOMEADO na fala que não seja tobramicina/dexametasona vence (nível 1);
   * (3) classe restrita ("só antibiótico", "sem corticoide") não é a sequência padrão.
   * O texto de cada linha é padronizado depois por _guardBlefaritePadrao.
   */
  const _NAO_E_COLIRIO_DA_SEQUENCIA_RE = /lubrific|lagrima|hidrat|dilat|pressao|glaucoma|alergi/;
  function _sequenciaPadraoBlefarite(rawText) {
    const f = _normalizeForGuard(rawText);
    const comp = f.search(/compressa/);
    if (comp < 0) return false;
    const resto1 = f.slice(comp);
    const hig = resto1.search(/higiene|lav\w*\s+(?:\w+\s+){0,3}(?:cilio|palpebra|xampu|shampoo|sabonete)|xampu|shampoo|sabonete|\bgel\b|blephagel|hialurop/);
    if (hig < 0) return false;
    const resto2 = resto1.slice(hig);
    const m = resto2.match(/(?:ping\w*|colirio|gotas?)\b[^.?!]{0,60}?\b(?:3|tres)\s*(?:x|vezes)\b|\b(?:3|tres)\s*(?:x|vezes)\b[^.?!]{0,40}?(?:ping\w*|colirio|gotas?)\b/);
    if (!m) return false;
    return !_NAO_E_COLIRIO_DA_SEQUENCIA_RE.test(m[0]);
  }

  function _guardBlefariteSequenciaPadrao(cloned, ctx, log) {
    if (!cloned.dados) return;
    if (!_sequenciaPadraoBlefarite(ctx.transcribedText)) return;
    const Lexico = typeof globalThis !== 'undefined' ? globalThis.MedicamentosLexico : null;
    const fala = _normalizeForGuard(ctx.transcribedText);
    // Nível 1 vence: outro remédio NOMEADO na fala (que não seja o do protocolo) → não é a sequência.
    if (Lexico) {
      const outros = Lexico.encontrarMedicamentos(ctx.transcribedText)
        .filter(a => !['lubrificante', 'ciclopegico'].includes(a.classe) && !/tobramicin|dexametason/.test(Lexico.normalizarLexico(a.principio)));
      if (outros.length) return;
    }
    // Classe restrita ou negada não é a sequência padrão (regra das três situações).
    const L = _listasDoLexico();
    const atb = L.falaAntibiotico.test(fala), cort = L.falaCorticoide.test(fala);
    const negou = /(?:sem|nao\s+(?:pode|usa|usar|quero|precisa(?:\s+de)?)|nada\s+de)\s+(?:\w+\s+){0,2}(?:corticoid|cortison|antibiotic)/.test(fala);
    if (negou || (atb !== cort && (atb || cort))) return;

    const atual = typeof cloned.dados.tratamento === 'string' ? cloned.dados.tratamento : '';
    const linhas = atual.split('\n').map(l => l.trim()).filter(Boolean);
    const tem = (re) => linhas.some(l => re.test(_normalizeForGuard(l)));
    // Algum remédio de colírio já nomeado (que não seja o do protocolo): não mexe.
    if (linhas.some(l => L.colirioNomeado.test(_normalizeForGuard(l)) && !/tobramicin\w*\s*\+\s*dexametason/.test(_normalizeForGuard(l)))) return;

    const add = [];
    if (!tem(/^(?:[-•*]\s*)?compressa/)) add.push('Compressa morna');
    if (!tem(/^(?:[-•*]\s*)?higiene/)) add.push('Higiene palpebral');
    const temTobra = tem(/^(?:[-•*]\s*)?tobramicina\s*\+\s*dexametasona/);
    // Linha genérica de colírio (nível 2/3): vira o protocolo; sem linha de colírio: entra.
    let novas = linhas;
    if (!temTobra) {
      let promovidas = 0;
      novas = linhas.map(l => {
        if (_NAO_E_COLIRIO_BLEFARITE_RE.test(l)) return l;
        const m = l.match(_COLIRIO_GENERICO_RE);
        if (!m) return l;
        promovidas++;
        return l.replace(m[1], _listasDoLexico().protocoloNome).trim();
      });
      if (!promovidas) add.push(_listasDoLexico().protocoloNome);
    }
    const final = novas.concat(add);
    if (!add.length && final.join('\n') === linhas.join('\n')) return;
    cloned.dados.tratamento = final.join('\n');
    log.push('Sequência padrão da blefarite (compressa → higiene → colírio 3x/dia): pacote completo com Tobramicina + dexametasona');
  }

  // Cuidado palpebral REALMENTE orientado: higiene/lavagem da pálpebra ou dos cílios (a palavra
  // "shampoo" ou "pálpebra" sozinha não basta: "caiu shampoo no olho da criança"). Calázio/terçol
  // sem a palavra blefarite não usam o pacote (revisão 2026-11-15).
  function _orientouCuidadoPalpebral(rawText) {
    const f = _normalizeForGuard(rawText);
    if (/calazio|tercol|hordeolo/.test(f) && !/blefarit|meibomit|disfuncao\s+de\s+meibom/.test(f)) return false;
    if (/compressa/.test(f) && /xampu|shampoo|sabonete|higiene|blephagel|blefagel|hialurop|\bgel\b/.test(f)) return true;
    return /higiene\s+(?:\w+\s+){0,2}(?:palpebr|cilio)|lav\w*\s+(?:\w+\s+){0,3}(?:cilio|palpebra|bordo)|limp\w*\s+(?:\w+\s+){0,3}(?:cilio|palpebra|bordo)|lav\w*\s+(?:\w+\s+){0,3}(?:xampu|shampoo|sabonete)|(?:xampu|shampoo|sabonete|gel)\s+(?:\w+\s+){0,4}(?:cilio|palpebra)|(?:cilio|palpebra)\w*\s+(?:\w+\s+){0,4}(?:xampu|shampoo|sabonete)|higiene\s+palpebral|blefarit/.test(f);
  }

  function _falaTemColirioDaBlefarite(rawText) {
    const words = _normalizeForGuard(rawText).split(/[^a-z0-9-]+/).filter(Boolean);
    if (_INTENCAO_COLIRIO_BLEFARITE_RE.test(words.join(' '))) return true;
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (/^colirios?$/.test(w)) {
        // "sem colírio nenhum" é a negativa da prescrição, não a prescrição.
        if (words[i - 1] === 'sem' || words[i + 1] === 'nenhum') continue;
        // "o colírio continua normal", "pode parar o colírio": é o colírio de uso contínuo
        // (glaucoma), não o da blefarite (revisão 2026-11-15).
        if (words.slice(Math.max(0, i - 3), i).some(w => /^(?:continu\w*|mant\w*|parar?|pare|suspend\w*|tirar|segue)$/.test(w)) ||
            words.slice(i + 1, i + 4).some(w => /^(?:continua|normal|mesmo)$/.test(w))) continue;
        // "colírio lubrificante", "colírio de lágrima", "colírio da pressão"…
        const depois = words.slice(i + 1, i + 4).join(' ');
        if (_NAO_E_COLIRIO_DA_BLEFARITE_PERTO_RE.test(depois)) continue;
        return true;
      }
      if (/^(?:ping\w*|gotas?)$/.test(w)) {
        // O objeto do pingar vem logo depois dele: "pinga o lubrificante" é do
        // lubrificante; "pinga esse aqui depois da limpeza" (frase do protocolo)
        // tem objeto próprio e é o colírio — mesmo com o lubrificante citado em seguida.
        const depois = words.slice(i + 1, i + 4).join(' ');
        if (_NAO_E_COLIRIO_DA_BLEFARITE_PERTO_RE.test(depois)) continue;
        if (/^(?:esse|este|essa|esta|isso|aqui|desse|deste)$/.test(words[i + 1] || '') ||
            /^(?:esse|este|essa|esta|isso|aqui|desse|deste)$/.test(words[i + 2] || '')) return true;
        // Sem objeto dito ("um lubrificante, pode pingar quantas vezes quiser"): o
        // pingar é do produto citado a até 6 palavras, antes ou depois.
        const janela = words.slice(Math.max(0, i - 6), i + 7).join(' ');
        if (_NAO_E_COLIRIO_DA_BLEFARITE_PERTO_RE.test(janela)) continue;
        return true;
      }
    }
    return false;
  }

  // Protocolo ATIVO de blefarite na fala: cuidado palpebral orientado (já exclui
  // calázio/terçol sem blefarite) COMBINADO a colírio da blefarite (sequência padrão,
  // menção a colírio/pingar não-lubrificante, ou medicação de associação/ATB/corticoide
  // do léxico que não esteja sendo negada/suspensa).
  // Diferencia manejo completo de blefarite ativa de "só shampoo/higiene/compressa" de
  // manutenção numa consulta de refração.
  function _protocoloAtivoBlefarite(rawText) {
    if (!_orientouCuidadoPalpebral(rawText)) return false;
    if (_sequenciaPadraoBlefarite(rawText)) return true;
    if (_falaTemColirioDaBlefarite(rawText)) return true;
    const Lexico = _lexico();
    if (Lexico && typeof Lexico.encontrarMedicamentos === 'function') {
      const tLex = Lexico.normalizarLexico(rawText || '');
      const colirioProtocolo = Lexico.encontrarMedicamentos(rawText || '').some((a) => {
        if (!['associacao_atb_cortic', 'antibiotico', 'corticoide'].includes(a.classe)) return false;
        const antes = tLex.slice(Math.max(0, a.indice - 35), a.indice);
        return !/\b(?:sem|nao\s+(?:usa|usar|pode|precisa(?:\s+de)?)|parar?|pare|suspend\w*|tirar|tirou|acabou)\b/.test(antes);
      });
      if (colirioProtocolo) return true;
    }
    return false;
  }

  function _guardColirioBlefariteProtocolo(cloned, ctx, log) {
    const tratamento = cloned.dados && cloned.dados.tratamento;
    if (!tratamento) return;

    // Gatilho afrouxado: evidência de blefarite (inclui compressa+higiene e shampoo
    // sozinho) MAIS um colírio a ser pingado mencionado na fala — que não seja o
    // lubrificante.
    if (!_detectBlefariteEvidencia(ctx.transcribedText).qualquer) return;
    if (!_orientouCuidadoPalpebral(ctx.transcribedText)) return;
    if (!_falaTemColirioDaBlefarite(ctx.transcribedText)) return;
    // Classe dita SOZINHA ("colírio de antibiótico, sem corticoide") não vira a associação:
    // o protocolo só nomeia quando a fala não restringiu a classe (regra "nunca complete uma
    // classe com a outra", 2026-11-15). Negação de corticoide/antibiótico também bloqueia.
    {
      const fN = _normalizeForGuard(ctx.transcribedText);
      const L = _listasDoLexico();
      const atb = L.falaAntibiotico.test(fN), cort = L.falaCorticoide.test(fN);
      const negou = /(?:sem|nao\s+(?:pode|usa|usar|quero|precisa(?:\s+de)?)|nada\s+de)\s+(?:\w+\s+){0,2}(?:corticoid|cortison|antibiotic)/.test(fN);
      if (negou || (atb !== cort && (atb || cort))) return;
    }

    const linhas = tratamento.split('\n');
    // Nível 1 vence: remédio já nomeado em qualquer linha → não mexer.
    const listas = _listasDoLexico();
    if (linhas.some(l => listas.colirioNomeado.test(_normalizeForGuard(l)))) return;

    let promovidas = 0;
    const novas = linhas.map(linha => {
      if (_NAO_E_COLIRIO_BLEFARITE_RE.test(linha)) return linha;
      const m = linha.match(_COLIRIO_GENERICO_RE);
      if (!m) return linha;
      promovidas++;
      // Substitui só o descritor; o resto da linha (posologia, "após higiene
      // palpebral", "até acabar") sobrevive intacto.
      return linha.replace(m[1], listas.protocoloNome).trim();
    });

    // Nenhuma linha genérica = o médico não prescreveu colírio (ou já está nomeado).
    // Não acrescentamos linha nova: promover ≠ criar.
    if (!promovidas) return;

    cloned.dados.tratamento = novas.join('\n');
    log.push(`Colírio da blefarite promovido para "${listas.protocoloNome}" — protocolo declarado do médico (nível 1.5), ${promovidas} linha(s)`);
  }


  /**
   * Guard 2m: TRATAMENTO PADRÃO DA BLEFARITE (regra do médico, 2026-11-15).
   *
   * A blefarite é recorrente; o médico a conduz sempre com o mesmo pacote:
   *   compressa morna → higiene palpebral → (tobramicina + dexametasona, na versão com
   *   colírio) → lubrificante → ômega 3 oral.
   * O GATILHO são as ORIENTAÇÕES DADAS AO PACIENTE na fala (evidência de blefarite + o item
   * orientado), nunca uma frase-gatilho. Este guard PADRONIZA o texto de cada item que o
   * médico orientou — promove, nunca cria (a regra anti-invenção continua valendo; foi o bug
   * de 2026-09-15). Posologia dita ou já presente na linha sempre vence o padrão.
   *
   * Higiene: o produto vem da fala — xampu infantil, ou gel de higiene palpebral
   * (Hialurop ou Blephagel). Sem produto dito → xampu infantil (padrão do consultório).
   */
  const _BLEF_PAD = {
    compressa: 'Compressa morna por 2 min antes da higiene palpebral',
    compressaPosologiaPadrao: ' — 2x/dia',
    higienePosologiaPadrao: ' — 3x/dia',
    tobraDexaPosologiaPadrao: ' 3x/dia após higiene palpebral',
    lubrificante: 'Carmelose sódica ou hialuronato de sódio em cada olho ao longo do dia',
    omega3: 'Ômega 3 (EPA+DHA) 1000 mg — 1 comprimido no almoço e 1 no jantar por 30 dias',
  };

  // Gel orientado na fala: mesma regra que escolhe a receita (ClinicalTriggers), para o
  // prontuário e a receita impressa não divergirem ("em vez do xampu, usa o gel").
  function _gelHigieneDito(fala) {
    const CT = typeof globalThis !== 'undefined' ? globalThis.ClinicalTriggers : null;
    if (CT && typeof CT.gelHigieneNaFala === 'function') return CT.gelHigieneNaFala(fala);
    return /blephagel|blefagel|blefa\s*gel|blefos|hialurop|\bgel\b/.test(fala) && !/xampu|shampoo|shampu/.test(fala);
  }

  function _produtoHigieneDaFala(fala) {
    if (/blephagel|blefagel|blefa\s*gel/.test(fala)) return 'gel de higiene palpebral (Blephagel)';
    if (/hialurop/.test(fala)) return 'gel de higiene palpebral (Hialurop)';
    if (/blefos/.test(fala)) return 'gel de higiene palpebral (Blefos)';
    return 'gel de higiene palpebral';
  }

  function _guardBlefaritePadrao(cloned, ctx, log) {
    const tratamento = cloned.dados && cloned.dados.tratamento;
    if (!tratamento) return;
    if (!_detectBlefariteEvidencia(ctx.transcribedText).qualquer && !_sequenciaPadraoBlefarite(ctx.transcribedText)) return;
    if (!_orientouCuidadoPalpebral(ctx.transcribedText)) return;
    const fala = _normalizeForGuard(ctx.transcribedText || '');

    // Cada linha do tratamento cai em UMA categoria; o resto passa intacto.
    const cat = { compressa: null, higiene: null, tobra: null, lubrificante: null, omega: null };
    const outras = [];
    // Posologia/produto/duração já escritos na linha: o que foi dito VENCE o padrão.
    const temDetalhe = (l) => /\d|vez(?:es)?\b|manh[aã]|noite|tarde|hora|semana|dias?\b|at[eé]\b|acabar|\bcom\b|\bde\b/i.test(l);
    for (const linha of tratamento.split('\n')) {
      const t = linha.trim();
      if (!t) continue;
      const n = _normalizeForGuard(t);
      if (/^(?:[-•*]\s*)?compressa/.test(n)) { if (!cat.compressa) cat.compressa = t; else outras.push(t); }
      else if (/^(?:[-•*]\s*)?higiene/.test(n)) { if (!cat.higiene) cat.higiene = t; else outras.push(t); }
      else if (/^(?:[-•*]\s*)?tobramicina\s*\+\s*dexametasona/.test(n)) { if (!cat.tobra) cat.tobra = t; else outras.push(t); }
      else if (/^(?:[-•*]\s*)?(?:carmelose|hialuronato|lubrificante)/.test(n)) { if (!cat.lubrificante) cat.lubrificante = t; else outras.push(t); }
      else if (/^(?:[-•*]\s*)?omega/.test(n)) { if (!cat.omega) cat.omega = t; else outras.push(t); }
      else outras.push(t);
    }
    // Nada do pacote da blefarite no tratamento → não há o que padronizar.
    if (!cat.compressa && !cat.higiene && !cat.tobra) return;

    const novas = [];
    if (cat.compressa) {
      // Só a linha "pelada" ("Compressa morna") recebe o texto padrão; "compressa 5 minutos"
      // ou "de manhã e à noite" ficam como o médico disse.
      const pelada = /^(?:[-•*]\s*)?compressas?(?:\s+(?:morna|mornas|quente|quentes))?\s*$/i.test(cat.compressa);
      novas.push(pelada ? _BLEF_PAD.compressa + _BLEF_PAD.compressaPosologiaPadrao : cat.compressa);
    }
    if (cat.higiene) {
      const gelDito = _gelHigieneDito(fala);
      const m = cat.higiene.match(/^(\s*(?:[-•*]\s*)?higiene(?:\s+palpebral)?)(?:\s+com\s+(.+?))?(\s[—-]\s.*|\s\d.*)?$/i);
      let linhaH = cat.higiene;
      if (m) {
        const produtoLinha = m[2] && m[2].trim();
        const tail = (m[3] || '').trim();
        // Produto: gel/marca DITOS na fala vencem; senão vale o que a linha já traz; linha sem
        // produto → xampu infantil (padrão do consultório).
        const produto = gelDito ? _produtoHigieneDaFala(fala) : (produtoLinha || 'xampu infantil');
        const posologia = tail || (produtoLinha && temDetalhe(produtoLinha) ? '' : _BLEF_PAD.higienePosologiaPadrao);
        linhaH = 'Higiene palpebral com ' + produto + (posologia ? (/^[—-]/.test(posologia) ? ' ' + posologia : /^\d/.test(posologia) ? ' — ' + posologia : posologia) : '');
      }
      novas.push(linhaH);
    }
    if (cat.tobra) {
      // Linha já nomeada (marca, posologia ou "até acabar" ditos): só completa o nome puro.
      novas.push(/^(?:[-•*]\s*)?tobramicina\s*\+\s*dexametasona\s*$/i.test(cat.tobra) ? cat.tobra + _BLEF_PAD.tobraDexaPosologiaPadrao : cat.tobra);
    }
    if (cat.lubrificante) {
      const generico = /^(?:[-•*]\s*)?(?:carmelose s[óo]dica ou hialuronato de s[óo]dio|lubrificante(?: ocular)?)\s*$/i.test(cat.lubrificante);
      novas.push(generico ? _BLEF_PAD.lubrificante : cat.lubrificante);
    }
    if (cat.omega) {
      const generico = /^(?:[-•*]\s*)?[ôo]mega\s*3\s*$/i.test(cat.omega);
      novas.push(generico ? _BLEF_PAD.omega3 : cat.omega);
    }
    const final = novas.concat(outras).join('\n');
    if (final !== tratamento) {
      cloned.dados.tratamento = final;
      log.push('Tratamento da blefarite padronizado');
    }
  }

  /**
   * Guard 2c: o protocolo NOMEIA o colírio, nunca o CRIA — o inverso do Guard 2b.
   *
   * Log 2026-09-15: o médico disse "vou passar um tratamento para melhorar essa
   * irritação, isso é coisa simples" e prescreveu compressa + higiene + lubrificante
   * + ômega 3. O modelo leu o anúncio como o colírio do protocolo e escreveu
   * "Tobramicina + dexametasona" — um corticoide que ninguém prescreveu, injetado no
   * prontuário. O Guard 2b só promove linhas genéricas; a linha que o modelo já
   * escreveu com o nome do protocolo não era conferida por ninguém.
   *
   * Remove a linha do protocolo quando:
   *   • a fala NÃO pronuncia o remédio (nível 1 — se pronunciou, o nome é do médico), e
   *   • a fala NÃO tem um colírio que não seja o lubrificante, nem a intenção
   *     anti-inflamatória ("mais forte", "desinflamar") — ver _falaTemColirioDaBlefarite.
   * Remove em vez de rebaixar para "Medicação ocular prescrita": sem colírio na fala
   * não há prescrição a registrar (REGRA ANTI-INVENÇÃO), e o genérico continuaria
   * afirmando uma. Como o ASR pode ter comido a palavra, o médico é avisado.
   */

  function _guardColirioBlefariteSemPrescricao(cloned, ctx, log) {
    const tratamento = cloned.dados && cloned.dados.tratamento;
    if (!tratamento) return;
    const linhas = tratamento.split('\n');
    // Linha que começa com o nome do protocolo, e fala que o pronuncia: listas do léxico.
    const listas = _listasDoLexico();
    const ehLinhaDoProtocolo = (l) => listas.linhaProtocolo.test(_normalizeForGuard(l));
    if (!linhas.some(ehLinhaDoProtocolo)) return;

    if (listas.protocoloPronunciado.test(_normalizeForGuard(ctx.transcribedText))) return;
    if (_falaTemColirioDaBlefarite(ctx.transcribedText)) return;

    const restantes = linhas.filter(l => !ehLinhaDoProtocolo(l));
    cloned.dados.tratamento = restantes.join('\n').trim() || null;
    _pushAviso(cloned,
      `Tratamento: "${listas.protocoloNome}" foi removido — a fala não traz nenhum colírio ` +
      'além do lubrificante, então o protocolo da blefarite não se aplica. Se você prescreveu o colírio, ' +
      'acrescente-o manualmente.');
    log.push(`"${listas.protocoloNome}" removido do tratamento — protocolo sem colírio na fala (só compressa/higiene/lubrificante)`);
  }

  /**
   * Guard 2d (log 2026-10-22): CLASSE de colírio que a fala não sustenta.
   *
   * O médico prescreveu um colírio cujo nome o ASR destruiu ("trometolou 3x ao dia
   * por 5 dias") após retirar corpo estranho. O modelo contornou o nome ilegível
   * escrevendo "Colírio antibiótico" — a classe veio do contexto ("machucado"), não
   * da fala — e o prontuário recebeu um antibiótico que ninguém disse (o nome sugere
   * cetorolaco, um AINE). Mesma classe de erro do Guard 2: a classe (nível 2) só vale
   * com a fala apontando para ela. Sem isso a linha é REBAIXADA ao nível 3, mantendo
   * a posologia — a prescrição existe, só o nome não pode ser afirmado.
   */
  const _LINHA_CLASSE_ATB_RE = /^(\s*(?:[-•*]\s*)?)colirio\s+antibiotico\b/;

  const _AVISO_NOME_NAO_CLARO =
    'Tratamento: o nome do colírio não ficou claro na gravação — registrado como "Medicação ocular prescrita". ' +
    'Confira e ajuste o nome manualmente.';

  function _guardClasseAntibioticoSemFala(cloned, ctx, log) {
    const tratamento = cloned.dados && cloned.dados.tratamento;
    if (!tratamento) return;
    const L = _listasDoLexico();
    const Lex = _lexico();
    const fala = _normalizeForGuard(ctx.transcribedText);
    // Classes de colírio que a FALA precisa sustentar (revisão 2026-11-15: antes só o antibiótico
    // era conferido; "colírio pra desinflamar" saía "Colírio corticoide"). A classe dita ou
    // qualquer remédio da classe citado vale.
    const classes = [
      { nome: 'antibiótico', re: _LINHA_CLASSE_ATB_RE, troca: /^(\s*(?:[-•*]\s*)?)col[ií]rio\s+antibi[oó]tico/i, fala: L.falaAntibiotico },
      { nome: 'corticoide', re: /^(\s*(?:[-•*]\s*)?)colirio\s+(?:com\s+)?corticoide\b/, troca: /^(\s*(?:[-•*]\s*)?)col[ií]rio\s+(?:com\s+)?corticoide/i, fala: L.falaCorticoide },
      { nome: 'antialérgico', re: /^(\s*(?:[-•*]\s*)?)colirio\s+antialergico\b/, troca: /^(\s*(?:[-•*]\s*)?)col[ií]rio\s+antial[eé]rgico/i,
        fala: new RegExp(Lex.PALAVRAS_DE_CLASSE.antialergico + '|' + Lex.fonteDeClasse(['antialergico'])) },
      { nome: 'hipotensor', re: /^(\s*(?:[-•*]\s*)?)colirio\s+hipotensor\b/, troca: /^(\s*(?:[-•*]\s*)?)col[ií]rio\s+hipotensor(?:\s+ocular)?/i, fala: L.hipotensor ?
        new RegExp(Lex.PALAVRAS_DE_CLASSE.hipotensor + '|' + L.hipotensor.source) : null },
    ];
    let linhas = tratamento.split('\n');
    let rebaixadas = 0;
    for (const c of classes) {
      if (!c.fala || !linhas.some(l => c.re.test(_normalizeForGuard(l)))) continue;
      if (c.fala.test(fala)) continue;
      linhas = linhas.map(l => {
        if (!c.re.test(_normalizeForGuard(l))) return l;
        rebaixadas++;
        return l.replace(c.troca, '$1Medicação ocular prescrita');
      });
      log.push(`Guard 2d: "Colírio ${c.nome}" rebaixado para "Medicação ocular prescrita" — fala não cita ${c.nome}`);
    }
    if (!rebaixadas) return;
    cloned.dados.tratamento = linhas.join('\n');
    _pushAviso(cloned, _AVISO_NOME_NAO_CLARO);
  }

  /**
   * Guard 2h (regra do médico, 2026-11-15): MEDICAÇÃO DE OUTRA PESSOA não entra na consulta, e
   * medicação ANTERIOR (já abandonada) é só oftalmológica e vai para `antecedentes_oftalmologicos`.
   *
   *  • Remédio citado SÓ como de terceiro ("minha mãe pinga Xalatan", "meu pai usa timolol") →
   *    as linhas desse remédio saem de `medicacoes_em_uso` e de `tratamento`. Nada é movido.
   *  • Remédio oftalmológico citado SÓ como passado explícito ("ano passado usei Tobrex",
   *    "já usei dexametasona") → sai de `medicacoes_em_uso`/`tratamento` e entra em
   *    `antecedentes_oftalmologicos` como "Uso prévio de <nome dito>" (nome e lastro vêm da fala).
   *  • Se QUALQUER citação do remédio é atual (em uso, prescrição, manutenção), nada é mexido.
   * Subtrativo: só remove linhas que NOMEIAM o remédio; nunca inventa nome.
   */
  const _TERCEIRO_RE = /\b(?:mae|pai|avo|avos|marido|esposa|filho|filha|irmao|irma|tia|tio|primo|prima|vizinh\w*|amig\w*|sogr\w*|cunhad\w*|namorad\w*)\b/g;
  const _EU_ENTRE_RE = /\b(?:eu|uso|usando|estou|tomo|pingo|minha\s+vez|comigo)\b/;
  // "já" só é passado com verbo no passado: "já uso/pingo/tomo" é presente.
  const _JA_PASSADO = String.raw`\bja\s+(?:usei|usou|usaram|usamos|usava\w*|usad[oa]|tomei|tomou|tomaram|tomamos|tomava\w*|tomad[oa]|pinguei|pingou|pingaram|pingamos|pingava\w*)\b`;
  const _PASSADO_EXPLICITO_RE = new RegExp(String.raw`ano\s+passado|anos\s+atras|meses\s+atras|tempo\s+atras|antigamente|\busei\b.*\bantes\b|` + _JA_PASSADO);
  const _INICIO_DE_USO_RE = /comec|inici|passei\s+a|voltei|voltar|retom/;
  const _SEGUE_USANDO_RE = /\bcontinu(?:o|a|amos)\s+(?:usando|pingando|tomando)\b|\bcontinuo(?=\s*(?:$|[.,;!?]))|\bainda\s+(?:uso|usamos|tomo|pingo|estou\s+(?:usando|pingando|tomando))\b/;

  // De quem é o remédio se decide por sujeito, verbo e alvo. Verbo de USO com familiar de
  // sujeito tira o remédio; verbo de APLICAR ("minha esposa coloca o Timolol") pode ser no
  // paciente, então sem alvo é dúvida e nada sai. O trecho entre o verbo e o nome só admite
  // artigo e afins — "usa óculos, o Xalatan eu uso" não liga o verbo ao remédio.
  const _LIGACAO = String.raw`(?:\s+(?:o|a|os|as|um|uma|esse|este|aquele|tal|de|do|colirio|remedio|chamado|tambem|so|ja|todo|toda|dia|noite|(?:em|pra|para)\s+mim))*\s*$`;
  const _USA = String.raw`usa|usam|usava|usavam|usou|usando|utiliza|utilizam|utilizava|utilizando|(?:faz|fazem|fazia)\s+uso|toma|tomam|tomava|tomou|tomando|pinga|pingam|pingava|pingando`;
  const _APLICA = String.raw`coloca|colocou|colocando|poe|bota|botou|aplica|aplicou|pingou`;
  const _VERBO_USO_RE = new RegExp(String.raw`(\bme\s+)?\b(${_USA}|${_APLICA})` + _LIGACAO);
  const _VERBO_APLICAR_RE = new RegExp(`^(?:${_APLICA})$`);
  // "pinga" é uso do familiar, mas também pode ser no paciente ("me pinga o", "pinga em mim o").
  const _ALVO_POSSIVEL_RE = new RegExp(`^(?:pinga|pingando|${_APLICA})`);
  const _NO_PACIENTE_ENTRE_RE = /\b(?:em|pra|para)\s+mim\b/;
  const _NO_PACIENTE_DEPOIS_RE = /^(?:(?:toda|todo)\s+(?:noite|dia|manha)\s+)?(?:(?:em\s+mim|no\s+meu\s+olho|nos\s+meus\s+olhos)\b(?!\s+(?:nunca|nao|ninguem))|(?:pra|para)\s+mim\b(?!\s*,?\s*(?:o\s+senhor|a\s+senhora|voce|(?:o\s+)?doutor|(?:a\s+)?doutora)\b))/;
  // Outro sujeito entre o familiar e o verbo: o verbo já não é do familiar.
  const _OUTRO_SUJEITO_RE = /\b(?:eu|uso|pingo|tomo|estou|senhor|senhora|voce|vou|vamos|mandou|passou|receitou)\b/;
  const _EU_USO_ANTES_RE = /(?<!\b(?:faz|fazem|fazia)\s)\b(?:uso|pingo|tomo|usamos|pingamos|tomamos|estou\s+(?:usando|pingando|tomando))(?:\s+(?:o|a|um|uma|esse|este|colirio|remedio|de|so|tambem|ainda))*\s*$/;
  const _PACIENTE_JUNTO_RE = /\beu\s+e\s+(?:o\s+|a\s+)?(?:meu|minha)\b|\bnos\s+dois\b|\b(?:usamos|pingamos|tomamos)\b|\bo\s+meu\s+e\b/;
  // "eu também" no fim da frase é certeza; seguido de outra coisa, só dúvida.
  const _EU_TAMBEM_CLARO_RE = /\b(?:igual|como)\s+(?:a\s+)?eu\b|\beu\s+tambem(?:\s+(?:uso|pingo|tomo))?(?=\s*(?:$|[.,;!?]))|\beu\s+(?:uso|pingo|tomo)\s+tambem\b/;
  const _EU_TAMBEM_RE = /\beu\s+tambem\b(?!\s+nao\b)/;
  // Sinais de que o remédio é do paciente (ou de prescrição) quando o verbo não decide.
  const _SINAL_ANTES_RE = /\b(?:pra|para|em)\s+mim\b|\bme\s+(?:comprou|trouxe|deu|passa|passou|lembra|ajuda|manda)\b|\b(?:vou|vamos|senhor|senhora)\b/;
  const _SINAL_DEPOIS_RE = /^(?:(?:pra|para|em)\s+mim|no\s+meu\s+olho|nos\s+meus\s+olhos)\b|\b(?:pinga|coloca|poe|bota|aplica)\s+(?:em|pra|para)\s+mim\b|\b(?:pra|para)\s+eu\s+(?:usar|pingar|tomar)\b/;
  const _EU_USO_DEPOIS_RE = /^,?\s*(?:(?:que|ele|esse)\s+)?eu\s+(?:tambem\s+)?(?:uso|pingo|tomo|coloco|boto|aplico|estou\s+(?:usando|pingando|tomando))\b/;
  // Familiar DEPOIS do nome, na mesma frase: "o X que minha mãe usa", "o X é do meu pai".
  const _FAM = String.raw`(?:meu|minha|nosso|nossa)\s+(?:mae|pai|avo|marido|esposa|filho|filha|irmao|irma|tia|tio|primo|prima|vizinh\w*|amig\w*|sogr\w*|cunhad\w*|namorad\w*)`;
  const _DONO_DEPOIS_RE = new RegExp(String.raw`^(?:que\s+(?:ela|ele|(?:(?:o|a)\s+)?${_FAM})\s+(?:tambem\s+)?(?:${_USA})\b|(?:(?:o|a)\s+)?${_FAM}\s+(?:tambem\s+)?(?:${_USA})\b|(?:e\s+)?d[oa]\s+${_FAM}\b|quem\s+(?:${_USA})\s+e\s+(?:(?:o|a)\s+)?${_FAM}\b)`);
  const _QUEM_USA_ANTES_RE = new RegExp(String.raw`\bquem\s+(?:${_USA})(?:\s+(?:o|a))?\s*$`);
  const _QUEM_USA_DEPOIS_RE = new RegExp(String.raw`^e\s+(?:(?:o|a)\s+)?${_FAM}\b`);

  // 'terceiro' | 'passado' | 'atual' | 'duvida'. `fim` = onde começa o próximo remédio citado.
  function _classificarCitacao(a, t, fim) {
    const trecho = t.slice(Math.max(0, a.indice - 120), a.indice).trim();
    const antes = trecho.split(/\s+/).slice(-7);
    const depois = t.slice(a.indice + a.termo.length, a.indice + a.termo.length + 70).trim();
    const resto = t.slice(a.indice + a.termo.length, Math.min(fim, a.indice + a.termo.length + 70)).trim();
    const janela = antes.join(' ') + ' ' + depois.split(/\s+/).slice(0, 7).join(' ');
    const passadoOuAtual = () => (_PASSADO_EXPLICITO_RE.test(janela) && !_INICIO_DE_USO_RE.test(janela) && !_SEGUE_USANDO_RE.test(janela)) ? 'passado' : 'atual';
    const frase = resto.split(/[.!?]/)[0];

    // 1) o paciente é o sujeito, ou usa junto
    if (_EU_USO_ANTES_RE.test(trecho) || _PACIENTE_JUNTO_RE.test(antes.join(' '))) return passadoOuAtual();
    if (_EU_TAMBEM_CLARO_RE.test(frase)) return passadoOuAtual();
    const talvezTambem = _EU_TAMBEM_RE.test(frase);
    const doPaciente = _EU_USO_DEPOIS_RE.test(resto) || _SINAL_DEPOIS_RE.test(resto);

    // 2) o dono vem depois do nome
    if (_DONO_DEPOIS_RE.test(resto) || (_QUEM_USA_ANTES_RE.test(trecho) && _QUEM_USA_DEPOIS_RE.test(resto))) {
      return doPaciente ? passadoOuAtual() : (talvezTambem ? 'duvida' : 'terceiro');
    }

    // 3) o familiar vem antes
    const palavras = trecho.split(/\s+/);
    let ult = -1;
    palavras.forEach((w, i) => { _TERCEIRO_RE.lastIndex = 0; if (_TERCEIRO_RE.test(w)) ult = i; });
    if (ult < 0) return passadoOuAtual();
    const entre = palavras.slice(ult + 1).join(' ');
    const uso = entre.match(_VERBO_USO_RE);
    if (uso && !_OUTRO_SUJEITO_RE.test(entre.slice(0, uso.index))) {
      const noPaciente = _ALVO_POSSIVEL_RE.test(uso[2])
        && (!!uso[1] || _NO_PACIENTE_ENTRE_RE.test(uso[0]) || _NO_PACIENTE_DEPOIS_RE.test(resto));
      if (noPaciente) return passadoOuAtual();
      return (talvezTambem || _VERBO_APLICAR_RE.test(uso[2])) ? 'duvida' : 'terceiro';
    }
    // Sem verbo que ligue, só um familiar por perto levanta dúvida.
    if (ult < palavras.length - 7 || doPaciente || _EU_ENTRE_RE.test(entre) || _SINAL_ANTES_RE.test(entre)) return passadoOuAtual();
    return 'duvida';
  }

  function _guardMedicacaoDeOutraPessoa(cloned, ctx, log) {
    const d = cloned.dados;
    const Lexico = typeof globalThis !== 'undefined' ? globalThis.MedicamentosLexico : null;
    if (!d || !Lexico || !ctx.transcribedText) return;
    const t = Lexico.normalizarLexico(ctx.transcribedText);
    const porId = new Map();
    const citados = Lexico.encontrarMedicamentos(ctx.transcribedText);
    citados.forEach((a, i) => {
      const r = porId.get(a.id) || { a, tipos: [] };
      r.tipos.push(_classificarCitacao(a, t, citados[i + 1] ? citados[i + 1].indice : t.length));
      porId.set(a.id, r);
    });
    // Na dúvida o remédio fica, o médico é avisado e nenhum antecedente é criado.
    for (const r of porId.values()) {
      if (r.tipos.includes('duvida') && !r.tipos.includes('atual')) {
        _pushAviso(cloned, `Medicação: confira se ${r.a.principio} é do paciente — foi citado junto de um familiar.`);
      }
    }
    const removiveis = [...porId.values()].filter(r => r.tipos.length && r.tipos.every(x => x === 'terceiro' || x === 'passado'));
    if (!removiveis.length) return;

    const tokensDe = (a) => Lexico.normalizarLexico(a.principio).split(/\s*\+\s*/).map(x => x.split(' ')[0]).filter(Boolean);
    const linhaTem = (linha, a) => { const n = Lexico.normalizarLexico(linha); return tokensDe(a).some(tk => n.includes(tk)); };
    const previos = [];
    for (const r of removiveis) {
      let tirou = false;
      for (const campo of ['medicacoes_em_uso', 'tratamento']) {
        if (typeof d[campo] !== 'string' || !d[campo].trim()) continue;
        const linhas = d[campo].split('\n');
        const resto = linhas.filter(l => !linhaTem(l, r.a));
        if (resto.length !== linhas.length) {
          // medicacoes_em_uso nunca fica vazio (contrato do prompt): o padrão do campo.
          d[campo] = resto.join('\n').trim() || (campo === 'medicacoes_em_uso' ? 'Nega uso de medicações oculares' : null);
          tirou = true;
        }
      }
      const soPassado = r.tipos.every(x => x === 'passado');
      if (soPassado && cloned.tipo_consulta !== 'retorno') previos.push(Lexico.nomeRegistrado(r.a));
      if (tirou) {
        // Retirada calada esconderia um erro de leitura da fala: o médico confere.
        _pushAviso(cloned, `${r.a.principio} retirado: a fala atribui a ${soPassado ? 'uso anterior' : 'outra pessoa'} — confira`);
        log.push(`Guard 2h: ${r.a.principio} citado como ${soPassado ? 'uso anterior' : 'medicação de outra pessoa'} — fora de uso/tratamento`);
      }
    }
    if (previos.length) {
      const novo = 'Uso prévio de ' + previos.join(' + ');
      const atual = typeof d.antecedentes_oftalmologicos === 'string' ? d.antecedentes_oftalmologicos.trim() : '';
      if (!atual) d.antecedentes_oftalmologicos = novo;
      else if (!_normalizeForGuard(atual).includes(_normalizeForGuard(previos[0]).split(' ')[0])) d.antecedentes_oftalmologicos = atual + '\n' + novo;
    }
  }

  /**
   * Guard 2g (log 2026-11-09): remédio NOMEADO na fala não pode sair como classe.
   *
   * Regra do médico: havendo nome (comercial ou princípio ativo), o prontuário leva o
   * remédio EXPLÍCITO; classe ("Colírio hipotensor ocular") e genérico ("Medicação ocular
   * prescrita") só valem quando a fala não deu nenhum dos dois. Caso real: "bimato à
   * próstata com timol" (ASR: "hematotrófico continua lol") virou "Colírio hipotensor
   * ocular 1x/dia" em medicacoes_em_uso E em tratamento. O léxico (com as variantes de
   * ASR) acha o remédio na fala; este guard só PROMOVE linhas que o modelo já escreveu
   * em nível de classe — nunca cria linha (promover ≠ criar, REGRA ANTI-INVENÇÃO).
   *
   * Limites deliberados:
   *  • a classe da linha tem que bater com a do remédio citado (hipotensor ↔ hipotensor);
   *  • no máximo 2 remédios da classe ("bimatoprosta com timolol"); 3+ é ambíguo → fica;
   *  • "Medicação ocular prescrita" só é promovida se a fala cita UM remédio;
   *  • remédio negado/suspenso/alérgico/trocado ("sem timolol", "timolol suspenso", "trocar o
   *    timolol por Xalatan") → o guard inteiro se cala: não sabe qual era "em uso" e qual é novo;
   *  • remédio que já consta em medicacoes_em_uso só nomeia a linha do tratamento quando ela é
   *    idêntica à de medicacoes_em_uso; linha diferente pode ser um colírio novo → fica e avisa;
   *  • nome que veio de variante de ASR (não do nome literal) gera aviso para conferir.
   */
  const _CLASSE_LINHA_RE = {
    hipotensor:   /^(\s*(?:[-•*]\s*)?)col[ií]rio\s+hipotensor(?:\s+ocular)?\b/i,
    antibiotico:  /^(\s*(?:[-•*]\s*)?)col[ií]rio\s+antibi[oó]tico\b/i,
    antialergico: /^(\s*(?:[-•*]\s*)?)col[ií]rio\s+antial[eé]rgico\b/i,
    corticoide:   /^(\s*(?:[-•*]\s*)?)col[ií]rio\s+(?:com\s+)?corticoide\b/i,
  };
  const _LINHA_MED_GENERICA_RE = /^(\s*(?:[-•*]\s*)?)medica[çc][ãa]o\s+ocular\s+prescrita\b/i;
  const _MED_NEGADO_ANTES_RE = /\b(?:nao|sem|nunca|parou|parar|pare|suspend\w*|interromp\w*|trocar|troca|trocou|tirar|tire|alergi\w*|intoleran\w*|reacao)\b/;
  // Negação DEPOIS do nome: "o timolol suspenso", "o timolol ela não pode usar".
  const _MED_SUSPENSO_DEPOIS_RE = /^\s*(?:\w+\s+){0,3}(?:nao\s+(?:pode|deve|usa|usar|toler\w*|consegue|funcion\w*|serve)|nunca|suspens\w*|suspend\w*|parar|parou|interromp\w*|contraindic\w*)/;
  const _CLASSES_FORA_DO_GUARD = ['lubrificante', 'ciclopegico', 'aprendido'];

  function _medicamentosCitadosNaFala(fala) {
    const Lexico = typeof globalThis !== 'undefined' ? globalThis.MedicamentosLexico : null;
    if (!Lexico || !fala) return { validos: [], excluidos: 0, ocorrencias: [] };
    const t = Lexico.normalizarLexico(fala);
    const validos = [];
    const ocorrencias = [];
    let excluidos = 0;
    for (const a of Lexico.encontrarMedicamentos(fala)) {
      const antes = t.slice(Math.max(0, a.indice - 50), a.indice).split(' ').slice(-4).join(' ');
      const depois = t.slice(a.indice + a.termo.length, a.indice + a.termo.length + 40);
      if (_MED_NEGADO_ANTES_RE.test(antes) || _MED_SUSPENSO_DEPOIS_RE.test(depois)) { excluidos++; continue; }
      ocorrencias.push(a);
      const prevIdx = validos.findIndex(v => v.id === a.id);
      if (prevIdx === -1) {
        validos.push(a);
      } else if (!_citacaoSustentaPrescricao(validos[prevIdx], t) && _citacaoSustentaPrescricao(a, t)) {
        validos[prevIdx] = a;
      }
    }
    return { validos, excluidos, ocorrencias };
  }

  function _juntarNomesMedicamento(achados, Lexico) {
    return achados
      .map(a => Lexico.nomeRegistrado(a))
      .map((n, i) => (i === 0 ? n : n.charAt(0).toLowerCase() + n.slice(1)))
      .join(' + ');
  }

  // O remédio foi citado como PRESCRIÇÃO/MANUTENÇÃO (verbo de prescrever perto) e não como
  // história de terceiro ("minha mãe pinga Xalatan") ou passado ("ano passado usei Tobrex").
  const _CITACAO_TERCEIRO_OU_PASSADO_RE = /\b(?:mae|pai|avo|avos|marido|esposa|filho|filha|irmao|irma|vizinh\w*|amig\w*|antigamente)\b|ano\s+passado|anos\s+atras|tempo\s+atras/;
  const _CITACAO_VERBO_PRESCRICAO_RE = /\b(?:pass\w+|prescrev\w+|receit\w+|inici\w+|comec\w+|troc\w+|ping\w+|usar|use|coloc\w+|aplic\w+|tom(?:ar|e|a)|mant\w+|continu\w+|segue)\b/;
  function _citacaoSustentaPrescricao(a, t) {
    const antes = t.slice(Math.max(0, a.indice - 80), a.indice).trim().split(/\s+/).slice(-7).join(' ');
    const depois = t.slice(a.indice + a.termo.length, a.indice + a.termo.length + 70).split(' ').slice(0, 7).join(' ');
    if (_CITACAO_TERCEIRO_OU_PASSADO_RE.test(antes) || new RegExp(_JA_PASSADO).test(antes)) return false;
    return _CITACAO_VERBO_PRESCRICAO_RE.test(antes + ' ' + depois);
  }

  /** Linha de classe/genérico → os remédios citados na fala que poderiam nomeá-la (ou null). */
  function _candidatosNomeDaLinha(linha, citados) {
    for (const [classe, re] of Object.entries(_CLASSE_LINHA_RE)) {
      const m = linha.match(re);
      if (!m) continue;
      const doClasse = citados.filter(a => a.classe === classe);
      if (!doClasse.length || doClasse.length > 2) return null;
      return { re, prefixo: m[1], lista: doClasse };
    }
    const g = linha.match(_LINHA_MED_GENERICA_RE);
    if (g) {
      const elegiveis = citados.filter(a => !_CLASSES_FORA_DO_GUARD.includes(a.classe));
      if (elegiveis.length !== 1) return null;
      return { re: _LINHA_MED_GENERICA_RE, prefixo: g[1], lista: elegiveis };
    }
    return null;
  }

  /** Devolve o teste "este remédio citado já consta em medicacoes_em_uso?" para os dados atuais. */
  function _constaEmMedicacoesEmUso(d, Lexico) {
    const emUso = Lexico.normalizarLexico(`${d.medicacoes_em_uso || ''} ${d.uso || ''}`);
    const ids = new Set(Lexico.encontrarMedicamentos(emUso).map(a => a.id));
    return (a) => ids.has(a.id) ||
      Lexico.normalizarLexico(a.principio).split(/\s*\+\s*/).every(p => emUso.includes(p.split(' ')[0]));
  }

  /**
   * Aviso que fecha o Guard 2g: linha do tratamento que continuou em classe/genérico
   * porque o único nome citado na fala é de um remédio que o paciente JÁ usa. Roda
   * depois de todos os guards de medicação, para não avisar sobre a linha que o
   * protocolo da blefarite (Guard 2b) acabou nomeando. Só avisa; não altera nada.
   */
  function _avisoTratamentoSemNomeRemedioEmUso(cloned, ctx, log) {
    const d = cloned.dados;
    // O Guard 2d avisa "o nome não ficou claro" ao rebaixar a classe para o genérico. Se um
    // guard seguinte nomeou a linha (o 2g reconhece "trometolou" como Cetorolaco; o 2b aplica
    // o protocolo da blefarite), não sobrou linha genérica e o aviso seria falso.
    if (d && Array.isArray(cloned.avisos) && cloned.avisos.includes(_AVISO_NOME_NAO_CLARO)) {
      const sobrouGenerica = String(d.tratamento || '').split('\n').some(l => _LINHA_MED_GENERICA_RE.test(l));
      if (!sobrouGenerica) {
        cloned.avisos = cloned.avisos.filter(a => a !== _AVISO_NOME_NAO_CLARO);
        log.push('Aviso "nome do colírio não ficou claro" retirado — a linha acabou nomeada por um guard seguinte');
      }
    }
    const Lexico = typeof globalThis !== 'undefined' ? globalThis.MedicamentosLexico : null;
    if (!d || !Lexico || typeof d.tratamento !== 'string' || !d.tratamento.trim()) return;
    const { validos: citados, excluidos } = _medicamentosCitadosNaFala(ctx.transcribedText);
    if (!citados.length || excluidos) return;
    const jaConstaEmUso = _constaEmMedicacoesEmUso(d, Lexico);
    for (const linha of d.tratamento.split('\n')) {
      const c = _candidatosNomeDaLinha(linha, citados);
      if (!c) continue;
      const nomes = [...new Set(c.lista.filter(jaConstaEmUso).map(a => a.principio))];
      if (!nomes.length) continue;
      _pushAviso(cloned,
        `Tratamento: a linha "${linha.trim()}" ficou sem o nome do colírio. A fala cita ${nomes.join(' e ')}, ` +
        'que já consta nas medicações em uso, e não dá para saber se é o mesmo colírio. Confira o nome.');
      log.push(`Aviso: linha do tratamento "${linha.trim()}" segue sem nome — ${nomes.join(', ')} já consta em medicacoes_em_uso`);
    }
  }

  /**
   * Direção inversa do Guard 2g (log 2026-11-11): a linha NOMEIA um remédio, uma
   * associação ou uma (Marca) que a fala não pronunciou. Caso real: o paciente disse
   * "timolol" duas vezes por dia e o modelo escreveu "Brimonidina + timolol (Combigan)
   * 2x/dia". A linha é corrigida para o(s) remédio(s) efetivamente dito(s), com a
   * posologia preservada.
   *
   * Quem pode substituir, nesta ordem:
   *  1) remédio dito cujos princípios estão TODOS na linha ("timolol" dentro de
   *     "Brimonidina + timolol") — é o mesmo remédio, escrito a mais;
   *  2) na falta dele, o remédio dito da MESMA classe (1 ou 2). Este é mais fraco: a
   *     linha pode ser outro colírio. Por isso `vetarPorClasse` pode recusá-lo (o remédio
   *     já tem linha própria no campo, ou já consta em medicacoes_em_uso e a linha do
   *     tratamento não é a mesma — a regra do colírio novo, de 2026-11-11).
   * Não mexe na linha do protocolo da blefarite, nem funde duas prescrições (posologia
   * entre os dois nomes). Lubrificante e ciclopégico ficam de fora.
   * @returns {{linha: string, substitutos: Array, trocouPrincipio: boolean}|null}
   */
  const _SAL_ANTES_DO_NOME_RE = /^(\s*(?:[-•*]\s*)?)(?:(?:maleato|tartarato|cloridrato|besilato|fumarato|acetato|fosfato|sulfato)\s+de\s+)$/i;
  const _POSOLOGIA_ENTRE_NOMES_RE = /\b(?:\d+\s*x|dia|noite|manha|tarde|gota|gotas|hora|horas|\d+\/\d+)\b/i;

  function _corrigirNomeNaoPronunciado(linha, citados, Lexico, vetarPorClasse) {
    if (_listasDoLexico().linhaProtocolo.test(_normalizeForGuard(linha))) return null;
    const s = linha.replace(/\s+/g, ' ').trim();
    // Os índices do léxico são sobre o texto sem acento: só reescreve se estiverem alinhados.
    const sNorm = s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (!s || sNorm.length !== s.length) return null;

    const naLinha = Lexico.encontrarMedicamentos(s).filter(a => !_CLASSES_FORA_DO_GUARD.includes(a.classe));
    if (!naLinha.length) return null;
    const componentes = (a) => Lexico.normalizarLexico(a.principio).split(/\s*\+\s*/);
    const principiosFalados = new Set(citados.reduce((acc, c) => acc.concat(componentes(c)), []));
    const marcasFaladas = new Set(citados.map(c => c.marca && Lexico.normalizarLexico(c.marca)).filter(Boolean));
    const temNaoPronunciado = naLinha.some(item =>
      !componentes(item).every(comp => principiosFalados.has(comp)) ||
      (item.marca && !marcasFaladas.has(Lexico.normalizarLexico(item.marca))));
    if (!temNaoPronunciado) return null;

    const ultimo = naLinha[naLinha.length - 1];
    // Posologia entre dois remédios da mesma linha = duas prescrições distintas: não fundir.
    if (_POSOLOGIA_ENTRE_NOMES_RE.test(s.slice(naLinha[0].indice, ultimo.indice))) return null;

    const naLinhaComps = new Set(naLinha.reduce((acc, x) => acc.concat(componentes(x)), []));
    let substitutos = citados.filter(c =>
      !_CLASSES_FORA_DO_GUARD.includes(c.classe) && componentes(c).every(comp => naLinhaComps.has(comp)));
    if (!substitutos.length) {
      const doClasse = citados.filter(c => c.classe === naLinha[0].classe);
      if (doClasse.length < 1 || doClasse.length > 2) return null;
      if (vetarPorClasse && vetarPorClasse(doClasse)) return null;
      substitutos = doClasse;
    }
    if (substitutos.length < 1 || substitutos.length > 2) return null;

    let iniSpan = naLinha[0].indice;
    const mSal = s.slice(0, iniSpan).match(_SAL_ANTES_DO_NOME_RE);
    if (mSal) iniSpan = mSal[1].length;
    let fimSpan = ultimo.indice + ultimo.termo.length;
    if (s[fimSpan] === ')') fimSpan++;
    const novosComps = new Set(substitutos.reduce((acc, x) => acc.concat(componentes(x)), []));
    const trocouPrincipio = novosComps.size !== naLinhaComps.size || [...novosComps].some(c => !naLinhaComps.has(c));
    return {
      linha: s.slice(0, iniSpan) + _juntarNomesMedicamento(substitutos, Lexico) + s.slice(fimSpan),
      substitutos,
      trocouPrincipio,
      // Componentes da linha que a correção tiraria ("bimatoprosta" de "Bimatoprosta + timolol").
      faltando: [...naLinhaComps].filter(c => !novosComps.has(c)),
    };
  }

  function _guardMedicamentoNomeadoNaFala(cloned, ctx, log) {
    const d = cloned.dados;
    const Lexico = typeof globalThis !== 'undefined' ? globalThis.MedicamentosLexico : null;
    if (!d || !Lexico) return;
    const { validos: citados, excluidos } = _medicamentosCitadosNaFala(ctx.transcribedText);
    if (!citados.length) return;
    // Remédio negado/suspenso/trocado na mesma fala: não dá para saber, sem o modelo, qual
    // era "em uso" e qual é o novo ("trocar o timolol por Xalatan"). Nomear o errado em
    // medicacoes_em_uso seria pior que a classe — o guard se cala e deixa o prompt decidir.
    if (excluidos) {
      log.push('Guard 2g: fala cita remédio negado/suspenso/trocado — nomeação deixada ao modelo (ambíguo)');
      return;
    }

    const usados = [];
    const candidatosDaLinha = (linha) => _candidatosNomeDaLinha(linha, citados);
    const promover = (linha, c) => {
      usados.push(...c.lista);
      return linha.replace(c.re, c.prefixo + _juntarNomesMedicamento(c.lista, Lexico));
    };
    const chaveLinha = (l) => _normalizeForGuard(l).replace(/\s+/g, ' ').trim();
    // Linha que nomeia remédio NÃO pronunciado (log 2026-11-11) → o remédio dito.
    const trocas = [];
    let corrigidas = 0;
    // Revisão 2026-12-02 ("bridematoprosta com timolol" → "Timolol"): a correção não pode
    // tirar um componente da linha quando (a) a fala tem palavra que SOA como ele (mesma
    // terminação: "-prosta", "-nidina", "-lamida") — é o léxico que não reconheceu a variante
    // de voz, não o modelo que inventou —, nem (b) deixar na linha um remédio que a própria
    // conduta manda SUSPENDER (o tratamento saía "Timolol" com "Suspender Timolol" na conduta).
    const palavrasFala = Lexico.normalizarLexico(ctx.transcribedText || '').split(/[^a-z0-9]+/).filter(Boolean);
    const soaNaFala = (comp) => {
      const raiz = comp.split(' ')[0];
      if (raiz.length < 8) return false;
      const fim = raiz.slice(-6);
      return palavrasFala.some(p => p !== raiz && p.length >= 6 && p.includes(fim));
    };
    const linhasSuspensao = String(d.conduta || '').split('\n')
      .filter(l => /suspend|suspens|interromp|parar/i.test(l)).map(l => Lexico.normalizarLexico(l));
    const suspensoNaConduta = (a) => linhasSuspensao.some(l =>
      Lexico.normalizarLexico(a.principio).split(/\s*\+\s*/).every(p => l.includes(p.split(' ')[0])));
    const corrigir = (linha, vetarPorClasse) => {
      const r = _corrigirNomeNaoPronunciado(linha, citados, Lexico, vetarPorClasse);
      if (!r) return linha;
      const soados = r.faltando.filter(soaNaFala);
      if (soados.length) {
        log.push(`Guard 2g: linha "${linha.trim()}" mantida — a fala tem palavra parecida com ${soados.join(', ')} (variante de voz não reconhecida)`);
        _pushAviso(cloned, `Medicação: "${linha.trim()}" foi mantido — a fala parece citar ${soados.join(', ')} com outra pronúncia. Confira o nome.`);
        return linha;
      }
      const suspensos = r.substitutos.filter(suspensoNaConduta);
      if (suspensos.length) {
        log.push(`Guard 2g: linha "${linha.trim()}" mantida — ${suspensos.map(a => a.principio).join(', ')} está suspenso na conduta`);
        _pushAviso(cloned, `Medicação: "${linha.trim()}" foi mantido — trocar por ${suspensos.map(a => a.principio).join(', ')} contradiria a suspensão da conduta. Confira.`);
        return linha;
      }
      usados.push(...r.substitutos);
      corrigidas++;
      if (r.trocouPrincipio) trocas.push({ de: linha.trim(), para: r.linha.trim() });
      return r.linha;
    };
    // O remédio dito já tem linha própria no mesmo campo: a linha em questão é outro colírio.
    const nomeadoEmOutraLinha = (linhas, i, remedios) => {
      const outras = Lexico.normalizarLexico(linhas.filter((_, j) => j !== i).join(' '));
      return remedios.some(a => outras.includes(Lexico.normalizarLexico(a.principio).split(/[ +]/)[0]));
    };

    let alteradas = 0;

    // 1) medicacoes_em_uso: o nome citado é, por definição do campo, do remédio em uso.
    const emUsoOriginal = typeof d.medicacoes_em_uso === 'string' ? d.medicacoes_em_uso : '';
    if (emUsoOriginal.trim()) {
      const linhas = emUsoOriginal.split('\n');
      const novo = linhas.map((l, i) => {
        const c = candidatosDaLinha(l);
        return c ? promover(l, c) : corrigir(l, (subs) => nomeadoEmOutraLinha(linhas, i, subs));
      }).join('\n');
      if (novo !== emUsoOriginal) { d.medicacoes_em_uso = novo; alteradas++; }
    }

    // 2) tratamento: o remédio que JÁ CONSTA em medicacoes_em_uso não nomeia uma linha
    //    DIFERENTE do tratamento (revisão 2026-11-10). O nome citado pode ser só o do
    //    colírio que o paciente já usava, e a linha genérica, um colírio NOVO sem nome:
    //    "uso o Xalatan… vou passar um colírio 4x/dia por 7 dias" virava "Latanoprosta
    //    (Xalatan) 4x/dia por 7 dias", e o colírio da blefarite de quem usa timolol virava
    //    "Timolol 3x/dia" antes de o protocolo (Guard 2b) poder nomeá-lo. Só é o MESMO
    //    remédio com certeza quando a linha é idêntica à de medicacoes_em_uso (o caso de
    //    2026-11-09, classe repetida nos dois campos). Fora disso a linha fica como o
    //    modelo escreveu; se nenhum guard seguinte a nomear, o médico é avisado
    //    (_avisoTratamentoSemNomeRemedioEmUso). O colírio MANTIDO continua chegando ao
    //    tratamento, já com o nome, pelo Guard 2e.
    const linhasEmUso = new Set(emUsoOriginal.split('\n').map(chaveLinha).filter(Boolean));
    const jaConstaEmUso = _constaEmMedicacoesEmUso(d, Lexico);
    // Revisão 2026-11-15: remédio citado como história de terceiro/passado ou sem verbo de
    // prescrição perto NÃO nomeia o colírio novo ("minha mãe pinga Xalatan… vou passar um
    // colírio 4x/dia" saía "Latanoprosta (Xalatan) 4x/dia"). A linha fica genérica e o médico
    // é avisado.
    const tNorm = Lexico.normalizarLexico(ctx.transcribedText || '');
    const citadosTrat = citados.filter(a => _citacaoSustentaPrescricao(a, tNorm));
    const naoSustentados = citados.filter(a => !citadosTrat.includes(a));
    const candidatosTrat = (linha) => _candidatosNomeDaLinha(linha, citadosTrat);
    if (typeof d.tratamento === 'string' && d.tratamento.trim()) {
      const linhas = d.tratamento.split('\n');
      if (naoSustentados.length && linhas.some(l => _candidatosNomeDaLinha(l, naoSustentados))) {
        log.push(`Guard 2g: ${naoSustentados.map(a => a.principio).join(', ')} citado sem ser prescrição (terceiro/passado) — linha do tratamento mantida genérica`);
        _pushAviso(cloned, `Medicação: "${naoSustentados.map(a => a.principio).join(', ')}" foi citado na fala, mas não como prescrição; a linha do tratamento ficou genérica. Confira o nome do colírio prescrito.`);
      }
      const novo = linhas.map((l, i) => {
        const c = candidatosTrat(l);
        // Linha já nomeada: corrige o nome não pronunciado. A troca "pela classe" obedece
        // à mesma regra do colírio novo: remédio em uso só entra na linha idêntica.
        if (!c) {
          return corrigir(l, (subs) => nomeadoEmOutraLinha(linhas, i, subs) ||
            (subs.some(jaConstaEmUso) && !linhasEmUso.has(chaveLinha(l))));
        }
        const emUso = c.lista.filter(jaConstaEmUso);
        if (emUso.length && !linhasEmUso.has(chaveLinha(l))) {
          log.push(`Guard 2g: linha do tratamento "${l.trim()}" NÃO promovida — ${[...new Set(emUso.map(a => a.principio))].join(', ')} já consta em medicacoes_em_uso e a linha não é a mesma (pode ser outro colírio)`);
          return l;
        }
        return promover(l, c);
      }).join('\n');
      if (novo !== d.tratamento) { d.tratamento = novo; alteradas++; }
    }
    if (!alteradas) return;

    // O nome que o modelo escreveu foi trocado: o médico precisa saber.
    for (const t of trocas.filter((x, i, arr) => arr.findIndex(y => y.de === x.de && y.para === x.para) === i)) {
      _pushAviso(cloned,
        `Medicação: o texto trazia "${t.de}", mas a fala não cita esse remédio — registrado "${t.para}". Confira.`);
    }

    const deVariante = usados.filter(a => {
      const entrada = Lexico.MEDICAMENTOS_LEXICO.find(e => e.id === a.id);
      return entrada && !entrada.nomes.map(Lexico.normalizarLexico).includes(Lexico.normalizarLexico(a.termo));
    });
    if (deVariante.length) {
      _pushAviso(cloned,
        'Medicação: o nome do colírio foi reconhecido por semelhança de som ' +
        `(${deVariante.map(a => `"${a.termo}" → ${a.principio}`).join(', ')}). Confira se é esse mesmo.`);
    }
    log.push(`Guard 2g: ${corrigidas ? 'linha com remédio ou marca não pronunciados corrigida para o que a fala diz' : 'remédio nomeado na fala promovido de classe/genérico para o nome'} (${[...new Set(usados.map(a => a.principio))].join(', ')}; ${alteradas} campo(s))`);
  }

  /**
   * Guard 2e (log 2026-10-22, rev 2026-12-04): colírio MANTIDO some do tratamento.
   *
   * "o paciente está em uso de timolol duas vezes ao dia, mantido timolol": o modelo
   * deixou tratamento null por já constar em medicacoes_em_uso, e a injeção escreveu
   * "Sem prescrição de tratamento" — o oposto da fala. Quando tratamento está vazio e a
   * fala liga "mantido/mantém/continua" a um remédio de medicacoes_em_uso, a linha
   * desse remédio (com a posologia já extraída) vira o tratamento.
   *
   * Revisão 2026-12-04 (alucinação em retorno de óculos):
   *   1) Manter ÓCULOS/GRAU/ARMAÇÃO ("mantido óculos anterior") nunca é manter colírio.
   *   2) Linhas narrativas da anamnese ou uso esporádico/ocasional/raro ("relata uso
   *      esporádico de lubrificante ocular quando irritado") nunca são copiadas para
   *      `tratamento` — só entram linhas de uso regular/ativo com lastro na fala.
   *   3) Removida a antiga Regra 3 (em retorno, qualquer "mantido" trazia todo uso
   *      ativo sem o médico ter falado do remédio ou da conduta medicamentosa).
   */
  const _OBJ_NAO_REMEDIO_RE = '(?:a\\s+|em\\s+|com\\s+)?(?:o\\s+|os\\s+|a\\s+|as\\s+|seu\\s+|seus\\s+|mesm[oa]s?\\s+)?(?:oculos|grau|armacao|armacoes|lentes?\\s+de\\s+contato|acompanh\\w*|vindo|vir|retorn\\w*|monitor\\w*|controle|consult\\w*|avali\\w*)';
  const _VERBO_MANTER_RE = new RegExp(`\\b(?:mantid[oa]s?|mantem|mantenho|manter|mantendo|continu(?:a|ar|e|o|ando)|segue\\s+com|seguir\\s+com)(?!\\s+${_OBJ_NAO_REMEDIO_RE})\\b`, 'i');
  const _VERBO_SUSPENDER_RE = /\b(?:suspend(?:er|o|e|a|eu|ido|am|em)?|interromp(?:er|a|o|eu|ido|am|em)?|par(?:ar|o|a|ou|em)?|descontinu(?:ar|e|o|ou|em)?|retir(?:ar|o|a|ou|em)?|cort(?:ar|o|a|ou|em)?|tir(?:ar|o|a|e|amos|ou)|troc(?:ar|o|a|e|amos|ou))\b/i;
  const _MANTER_GERAL_RE = /\b(?:mantid[oa]s?\s+(?:as?\s+)?(?:conduta|medicac(?:ao|oes)|remedios?|colirios?|tratamento|o\s+que|o\s+uso|prescric(?:ao|oes))|manter\s+(?:as?\s+)?(?:conduta|medicac(?:ao|oes)|remedios?|colirios?|tratamento|o\s+que|o\s+uso|prescric(?:ao|oes))|continua\s+(?:com\s+)?(?:tudo|o\s+mesmo|as?\s+mesmas?)|mesm[oa]\s+(?:conduta|tratamento))\b/i;
  const _USO_NAO_PRESCRITIVO_RE = /\b(?:nega\s+uso\s+regular|sem\s+uso\s+regular|uso\s+esporadic|esporadic[oa]|eventual(?:mente)?|ocasional(?:mente)?|rar[oa]|raramente|as\s+vezes|quando\s+(?:irritad|ard|vermelh|sec|incomod)|nao\s+identificad|uso\s+previo|ja\s+usou|parou\s+de\s+usar)\b/i;
  const _NARRATIVA_ANAMNESE_RE = /^(?:relata|refere)\s+uso\b/i;
  const _NAO_E_REMEDIO_RE = /^(?:nega|relata|refere|uso|usa|usando|colirio|medicacao|medicacoes|ocular|oculares|nao|identificado|consulta|paciente|vezes|dia|olho|olhos|direito|esquerdo|ambos|gotas?|noite|manha|tarde|ao|esporadico|esporadica|eventual|eventualmente|ocasional|ocasionalmente|raro|rara|raramente|quando|irritado|irritada|regular|apenas|somente|seco|vermelho|ardendo|necessario|conforme|sintoma|sintomas|previo|previa|anterior|atual|ativo|continuo|diario|diariamente|horas|semana|semanas|meses|anos|cada|dois|duas|tres|quatro|pela|pelo|para|como|mais|menos|muito|pouco|antes|depois|durante|sobre|entre|alem|tambem|ainda|agora|hoje|sempre|nunca|pingar|pinga|aplicar|passar|tomar|comprimido|comprimidos|capsula|capsulas|frasco|vidro|tratamento|conduta|quadro|pressao|glaucoma|alergia|blefarite|catarata|visao|vista|remedio|remedios|oculos|grau)$/i;

  function _extrairNomesRemedioLinha(linha, normLinha) {
    const ids = new Set();
    const Lex = _lexico();
    const achados = Lex.encontrarMedicamentos(linha);
    for (const a of achados) {
      for (const src of [a.principio, a.termo]) {
        const words = (_normalizeForGuard(src).match(/[a-z]{4,}/g) || []).filter(w => !_NAO_E_REMEDIO_RE.test(w));
        for (const w of words) ids.add(w);
      }
      if (a.classe === 'lubrificante') ids.add('lubrific');
    }
    if (ids.size === 0) {
      const words = (normLinha.match(/[a-z]{4,}/g) || []).filter(w => !_NAO_E_REMEDIO_RE.test(w));
      for (const w of words) ids.add(w);
    }
    return [...ids];
  }

  // O que a fala (ou uma linha da conduta) manda fazer com cada remédio. Os nomes viram "#n" e
  // cada verbo é ligado a UM remédio: o objeto logo depois ("para a Dorzolamida") ou o sujeito
  // antes ("a Dorzolamida vai parar"). A fala ditada quase não tem pontuação, por isso um
  // remédio que é sujeito do verbo seguinte ("… vai parar o Timolol continua") não é objeto do anterior.
  const _DET_REMEDIO = String.raw`(?:\s+(?:o|a|os|as|de|do|da|com|esse|este|essa|esta|seu|sua|colirio|remedio|uso|usar|pingar|usando|pingando|mais|so|apenas|somente|igual|como|estava|estavam))*\s*`;
  const _VERBOS_SITUACAO = [
    ['S', String.raw`nao\s+(?:(?:vai|precisa|deve|pode|e\s+pra|e\s+para)\s+)*(?:mais\s+(?:usar|usa|pingar|pinga|tomar|toma|precisa\w*)|(?:usar|usa|pingar|pinga|tomar|toma)\s+mais|precisa\s+mais)|nao\s+(?:usa|pinga|toma|coloca)(?=\s+(?:o|a|os|as)\s+#)`],
    ['S', String.raw`suspend\w*|interromp\w*|descontinu\w*|retir(?:ar|a|e|o|ou|ado|ada)|cort(?:ar|a|e|o|ou)|tir(?:ar|a|e|o|ou|amos)|parar|parou|pare|troc(?:ar|a|o|ou|amos)|troque|substitu\w*|larg\w*(?:\s+de\s+mao)?|encerr\w*|chega\s+de|deix(?:a|ar|e|am|ou)\s+de\s+(?:usar|pingar|tomar)|para(?=\s+de\s+(?:usar|pingar|tomar)\b|\s+(?:o|a|os|as)\s+#|\s*(?:$|[.,;!?])|\s+n[oa]\s+(?:olho\s+)?(?:direit|esquerd))`],
    ['M', String.raw`mantid[oa]s?|mantem|mantenha|mantenho|manter|mantendo|continu(?:a|am|ar|e|em|o|ando)|segue(?:m)?|seguir|fica(?:m)?(?=\s+(?:so|somente|apenas)\b)`],
  ];
  // Verbo sem objeto só puxa o remédio anterior se nada mais lhe servir de objeto ("vou tirar a pressão").
  const _SEM_OBJETO_RE = /^\s*(?:$|[.,;!?]|#|(?:e|mas|so|agora|hoje|tambem|por|se|caso|quando|esse|este|mantem|mantenha|mantendo|continua|continue|segue|igual|como|normal|toda|todo|sem|que)\b|de\s+(?:usar|pingar|tomar)(?=\s*(?:$|[.,;!?]|e\b))|nao\s*,?\s*(?:na\s+verdade|alias|melhor|pera|espera|pensando)\b|de\s+(?:jeito|forma|maneira)\b|em\s+hipotese\b|retorn\w*\b|(?:ele|ela|isso)\b|(?:alias|ou\s+melhor|na\s+verdade|pensando|melhor|pera|nao\s*,?\s*(?:pera|espera|melhor))\b|(?:uma|duas|tres|quatro|seis)\s+vez|\d|cada\b|a\s+noite\b|de\s+(?:manha|noite|doze|oito|seis)\b|n[oa]\s+(?:olho\s+)?(?:direit|esquerd))/;
  const _NEGA_SUSPENSAO_RE = /\b(?:nao|nunca|sem)\s+(?:(?:precisa|e|para|pra|vai|vamos|pode|deve|que|de)\s+){0,3}$/;
  const _SUSPENSAO_INCERTA_RE = /\bse\s+(?!o\b|a\b)\w+|\bcaso\b|\bquando\b|\bpor\s+(?:\d+|um|uma|dois|duas|tres|alguns|uns)\s+(?:dias?|semanas?|mes(?:es)?)\b|\bdepois\s+(?:continua|volta|retoma)|\b(?:direit[oa]|esquerd[oa]|od|oe)\b/;

  // Remédio sistêmico (ou outro prescritor) entre o nome do colírio e o verbo: o verbo não é do colírio.
  const _OUTRO_REMEDIO_RE = /\b(?:losartana|metformina|insulina|enalapril|captopril|atenolol|propranolol|anlodipino|sinvastatina|aas|clinico|cardiologista|endocrinologista)\b/;

  // Autocorreção ("continua… aliás, não, melhor suspender"): o verbo sem objeto volta ao mesmo remédio.
  // "melhor" é quase sempre adjetivo ("enxergando bem melhor"): só corrige em "ou melhor",
  // "melhor dizendo" ou colado ao remédio/verbo. "na verdade" também é fecho comum de frase.
  const _CORRECAO_CLARA = String.raw`alias|(?<!\b(?:igual|mesmo|bom|boa)\s)ou\s+melhor|melhor\s+dizendo|nao\s*,?\s*(?:pera|espera)|pera|pensando\s+(?:bem|melhor)`;
  const _AUTOCORRECAO_RE = new RegExp(String.raw`\b(?:${_CORRECAO_CLARA}|na\s+verdade)\b`);
  const _SO_LIGACAO_RE = /^(?:\s|[.,;!?]|#\d+|\b(?:e|mas|entao|nao|vamos|vou|a\s+gente|pode|o\s+senhor|a\s+senhora|que|(?:(?:acho|seria|vai\s+ser)\s+)?melhor)\b)*$/;
  // Decisão desfeita no fim, sem outro verbo: só colada ao remédio/verbo. Longe dele
  // ("mantém o Xalatan. A pressão está boa, aliás") é fecho de outra frase.
  const _DESFEITO_NO_FIM_RE = new RegExp(String.raw`^(?:[\s.,;!?]|#\d+|\b(?:o|a|e|mas|colirio)\b)*\b(?:(?:${_CORRECAO_CLARA}|na\s+verdade)\b|melhor(?=\s*,|\s+nao\b))[\s,.]*(?:nao)?[\s,.!]*$`);

  // "o Timolol suspende a pressão deu dezesseis": fala sem pontuação, verbo de parar colado ao
  // nome e seguido de outra frase. É dúvida: não vai ao tratamento e avisa. Não conta quando o
  // verbo tem outro objeto ("suspende a lente de contato", "vou tirar a pressão", "parou de arder").
  const _COLADO_AO_NOME = String.raw`#(\d+)(?:\s+(?:o\s+senhor|a\s+senhora|a\s+gente|eu|voce|vai|vou|vamos|pode|podemos|deve|quero|que|ja|hoje|agora|entao|esse|este|ai))*\s+`;
  const _OUTRO_OBJETO_PARAR = String.raw`(?!\s+de\s+(?!usar|pingar|tomar)|(?:\s+(?:o|a|os|as|seu|sua|uso|de|do|da))*\s+(?:lentes?|maquiagem|rimel|cigarro|fumo|oculos|celular|tela|academia|natacao|piscina|losartana|metformina|insulina|enalapril|captopril|atenolol|propranolol|anlodipino|sinvastatina|aas)\b)`;
  const _OUTRA_FRASE_DEPOIS = String.raw`(?=\s+(?:a\s+pressao\s+(?:deu|esta|ta|ficou|caiu|baixou|subiu)|vamos|retorno|(?:o\s+senhor|a\s+senhora)\s+(?:volta|retorna|vai|vem|faz|esta))\b)`;
  const _PARAR_COLADO_RE = new RegExp(String.raw`${_COLADO_AO_NOME}(?:(?:suspend\w*|interromp\w*|descontinu\w*|parar|parou|pare|encerr\w*)(?![a-z])${_OUTRO_OBJETO_PARAR}|(?:para|tirar|tira|tiro|retirar|retira|cortar|corta)(?![a-z])${_OUTRA_FRASE_DEPOIS})`, 'g');

  // Marca entre parênteses que o léxico não conhece ("Carmelose (Fresh Tears)") também nomeia a linha.
  function _apelidosDasLinhas(linhas, Lexico) {
    const apelidos = [];
    for (const linha of linhas) {
      const marca = (String(linha).match(/\(([^)]{4,})\)/) || [])[1];
      if (!marca || Lexico.encontrarMedicamentos(marca).length) continue;
      const dono = Lexico.encontrarMedicamentos(linha)[0];
      if (dono) apelidos.push({ termo: Lexico.normalizarLexico(marca), principio: dono.principio });
    }
    return apelidos;
  }

  /** Devolve Map principio → { suspende, mantem, negou, incerto } para um texto. */
  function _situacaoDosRemedios(texto, Lexico, mapa, apelidos) {
    const norm = Lexico.normalizarLexico(texto);
    const achados = Lexico.encontrarMedicamentos(texto);
    for (const a of apelidos || []) {
      for (let i = norm.indexOf(a.termo); i >= 0; i = norm.indexOf(a.termo, i + 1)) {
        achados.push({ indice: i, termo: a.termo, principio: a.principio });
      }
    }
    achados.sort((x, y) => x.indice - y.indice);
    if (!achados.length) return mapa;
    let t = '';
    let fim = 0;
    achados.forEach((a, i) => { t += norm.slice(fim, a.indice) + '#' + i + ' '; fim = a.indice + a.termo.length; });
    t += norm.slice(fim);
    // "Latanoprosta (Xalatan)" é um remédio só.
    t = t.replace(/(#\d+)\s*\(\s*#\d+\s*\)/g, '$1').replace(/\s+/g, ' ');
    const marcar = (i, chave) => {
      const nome = Lexico.normalizarLexico(achados[i].principio);
      const s = mapa.get(nome) || {};
      s[chave] = true;
      mapa.set(nome, s);
    };

    const eventos = [];
    for (const [tipo, fonte] of _VERBOS_SITUACAO) {
      const re = new RegExp(String.raw`\b(?:${fonte})(?![a-z])`, 'g');
      let m;
      while ((m = re.exec(t))) {
        const ini = m.index;
        const depois = t.slice(ini + m[0].length);
        if (eventos.some(e => ini < e.fim && ini + m[0].length > e.ini)) continue;
        // "Timolol mantido, retorno em…": o particípio colado ao nome é do remédio, não do retorno.
        const doNome = /^mantid/.test(m[0]) && /#\d+\s*$/.test(t.slice(0, ini));
        if (tipo === 'M' && !doNome && new RegExp(`^\\s+${_OBJ_NAO_REMEDIO_RE}\\b`).test(depois)) continue;
        const obj = depois.match(new RegExp(`^${_DET_REMEDIO}#(\\d+)`));
        const negado = tipo === 'S' && !m[0].startsWith('nao') && _NEGA_SUSPENSAO_RE.test(t.slice(0, ini));
        eventos.push({ ini, fim: ini + m[0].length, tipo: negado ? 'N' : tipo, obj: obj ? Number(obj[1]) : null, depois });
      }
    }
    eventos.sort((a, b) => a.ini - b.ini);

    const sujeitoDe = (e, ocupados) => {
      const antes = t.slice(0, e.ini).split(/[.;!?]/).pop().slice(-60);
      const base = e.ini - antes.length;
      const nomes = [...antes.matchAll(/#(\d+)/g)].reverse();
      for (const n of nomes) {
        const pos = base + n.index;
        if (_OUTRO_REMEDIO_RE.test(t.slice(pos, e.ini))) return null;
        if (eventos.some(x => x !== e && x.ini > pos && x.ini < e.ini)) return null;
        if (!ocupados.has(Number(n[1]))) return Number(n[1]);
      }
      return null;
    };
    const ocupados = new Map();
    for (const e of eventos) {
      if (e.obj !== null || !_SEM_OBJETO_RE.test(e.depois)) continue;
      e.alvo = sujeitoDe(e, ocupados);
      if (e.alvo !== null) ocupados.set(e.alvo, e);
    }
    // Verbo órfão que contradiz o anterior: com autocorreção ou só palavras de ligação no meio.
    eventos.forEach((e, i) => {
      const antes = eventos[i - 1];
      if (!antes || e.obj !== null || (e.alvo !== null && e.alvo !== undefined) || !_SEM_OBJETO_RE.test(e.depois)) return;
      if ((antes.tipo === 'M') === (e.tipo === 'M')) return;
      const meio = t.slice(antes.fim, e.ini);
      if (!_AUTOCORRECAO_RE.test(meio) && !_SO_LIGACAO_RE.test(meio)) return;
      const alvo = antes.alvo !== null && antes.alvo !== undefined ? antes.alvo : antes.obj;
      if (alvo !== null) e.alvo = alvo;
    });
    for (const e of eventos) {
      if (e.obj !== null) {
        const dono = ocupados.get(e.obj);
        const outro = dono && dono.ini > e.ini ? sujeitoDe(e, ocupados) : null;
        e.alvo = outro !== null ? outro : e.obj;
      }
    }
    for (const e of eventos) {
      if (e.alvo === undefined || e.alvo === null) continue;
      const incerto = e.tipo === 'S' && _SUSPENSAO_INCERTA_RE.test(e.depois.split(/[.,;!?]/)[0].slice(0, 45).split(/\b(?:mantem|mantenha|continua|continue|segue)\b(?!\s+n[oa]\b)/)[0]);
      // A ação vale para a lista inteira ("o Timolol, a Dorzolamida e o Alphagan"), até o
      // remédio que tem verbo próprio de outra ação.
      const lista = [e.alvo];
      for (const sentido of [1, -1]) {
        for (let i = e.alvo + sentido; achados[i]; i += sentido) {
          const [a, b] = sentido === 1 ? [i - 1, i] : [i, i + 1];
          if (!new RegExp(`#${a}(?!\\d)\\s*(?:,|\\be\\b|\\bcom\\b)\\s*(?:(?:o|a|os|as)\\s+)?#${b}(?!\\d)`).test(t)) break;
          if (eventos.some(x => x.alvo === i && x.tipo !== e.tipo)) break;
          lista.push(i);
        }
      }
      for (const i of lista) {
        marcar(i, e.tipo === 'S' ? 'suspende' : (e.tipo === 'N' ? 'negou' : 'mantem'));
        if (incerto) marcar(i, 'incerto');
      }
    }

    // Verbo de parar colado ao nome que nenhuma regra ligou a ele: dúvida.
    for (const m of t.matchAll(_PARAR_COLADO_RE)) {
      const nome = Number(m[1]);
      const fimVerbo = m.index + m[0].length;
      const e = eventos.find(x => x.tipo === 'S' && x.fim === fimVerbo);
      if (e && e.alvo === nome) continue;
      if (e && e.alvo !== null && e.alvo !== undefined) {
        // "o Timolol pode parar o Xalatan continua a pressão…": não dá para saber qual dos dois.
        const segue = eventos.find(x => x.tipo === 'M' && x.obj === null && x.ini > e.fim);
        if (e.obj === null || !segue || !new RegExp(`#${e.obj}\\s*$`).test(t.slice(e.fim, segue.ini))) continue;
        if (eventos.some(x => x !== e && x.alvo === nome)) continue;
        marcar(e.obj, 'incerto');
      }
      marcar(nome, 'suspende');
      marcar(nome, 'incerto');
    }

    // "suspende o X, aliás, não": a decisão foi desfeita sem outro verbo.
    const ultimo = eventos.filter(e => e.alvo !== null && e.alvo !== undefined).pop();
    if (ultimo && _DESFEITO_NO_FIM_RE.test(t.slice(ultimo.fim))) {
      marcar(ultimo.alvo, 'suspende');
      marcar(ultimo.alvo, 'incerto');
    }

    // "tudo menos o X", "o X deu alergia", "alergia ao X".
    const extras = [
      new RegExp(String.raw`(?<!\b(?:pelo|ou)\s)\b(?:menos|exceto|tirando|a\s+nao\s+ser|so\s+nao)\b${_DET_REMEDIO}#(\d+)`, 'g'),
      /#(\d+)(?:(?!#|\bnao\b)[^.;!?]){0,40}?\b(?:deu|dando|causou|fez)\s+(?:uma\s+)?(?:alergia|reacao)/g,
      /(?<!\bnao\s(?:tem|teve|deu)\s)\b(?:alergia|alergico|alergica|reacao|intolerancia)\s+(?:a|ao|do|da|pelo|pela|com)\s+(?:(?:o|a|colirio)\s+)*#(\d+)/g,
    ];
    // "sem a Dorzolamida os outros mantém", "mantém os colírios, só que o Timolol não".
    extras.push(new RegExp(String.raw`\bsem\b${_DET_REMEDIO}#(\d+)(?=[^.;!?]{0,12}\b(?:os\s+outros|o\s+resto|os\s+demais)\b)`, 'g'),
      new RegExp(String.raw`\bso\s+que\b${_DET_REMEDIO}#(\d+)\s+nao\b`, 'g'));
    for (const re of extras) {
      for (const m of t.matchAll(re)) {
        let i = Number(m[1]);
        marcar(i, 'suspende');
        // "menos o Timolol e a Dorzolamida": a exceção também vale para a lista.
        while (achados[i + 1] && new RegExp(`#${i}(?!\\d)\\s*(?:,|\\be\\b)\\s*(?:(?:o|a|os|as)\\s+)?#${i + 1}(?!\\d)`).test(t)
          && !eventos.some(x => x.alvo === i + 1 && x.tipo !== 'S')) marcar(++i, 'suspende');
      }
    }
    return mapa;
  }

  /** 'suspenso' | 'duvida' | 'mantido' (suspensão negada) | null, para uma linha de remédio. */
  function _situacaoDaLinha(linha, mapa, Lexico) {
    const partes = (x) => x.split(/\s*\+\s*/).map(p => p.split(' ')[0]);
    let parcial = false;
    for (const a of Lexico.encontrarMedicamentos(linha)) {
      const daLinha = partes(Lexico.normalizarLexico(a.principio));
      for (const [nome, s] of mapa) {
        const citado = partes(nome);
        if (!citado.some(p => daLinha.includes(p))) continue;
        const inteiro = daLinha.every(p => citado.includes(p));
        if (s.suspende) {
          if (!inteiro || s.incerto || s.mantem || s.negou) parcial = true;
          else return 'suspenso';
        } else if ((s.negou || s.mantem) && inteiro) return 'mantido';
      }
    }
    return parcial ? 'duvida' : null;
  }

  // Manutenção genérica ("mantém tudo"): o que já preenchia continua; o resto só AVISA.
  const _VERBO_MANTER_GENERICO = String.raw`(?:mantem|mantenha|manter|mantenho|mantendo|mantid[oa]s?|continu(?:a|am|ar|e|o|ando)|segue(?:m)?|seguir)`;
  const _TUDO_OU_COLIRIOS = String.raw`(?:com\s+)?(?:tudo\b|os\s+mesmos\b|(?:(?:o|os)\s+)?(?:mesmos?\s+)?colirios?\b)`;
  // "segue tudo normal", "em casa continua tudo": fala de outra coisa, sem aviso.
  const _GENERICO_AVISO_RE = new RegExp(String.raw`(?<!\b(?:exame|em\s+casa|trabalho)\b[^.,;!?]{0,20})\b(?:${_VERBO_MANTER_GENERICO}\s+(?:${_TUDO_OU_COLIRIOS}|(?:com\s+)?(?:(?:o|a|os|as)\s+)?(?:mesm[oa]s?\s+)?(?:tratamento|medicac(?:ao|oes)|medicamentos?|remedios?)\b)(?!\s+(?:igual\s+)?(?:bem|normal|certo|tranquilo|limpo|ok|otimo|joia|em\s+ordem|em\s+casa|n[oa]\s+(?:exame|casa|trabalho))\b)|tudo\s+mantido\b)`);
  // Manutenção genérica nunca preenche além do que a regra antiga preencheria, e nem isso quando a
  // fala a nega, a pergunta, ou manda parar/trocar sem dizer qual. "#" é um nome de remédio.
  const _VERBO_MANUT = String.raw`(?:mantem|mantenha|mantenho|manter|mantendo|mantid[oa]s?|continu(?:a|am|ar|e|em|o|ando)|segue(?:m)?|seguir)\b`;
  const _MANUT_NEGADA_RE = new RegExp(String.raw`\b(?:nao|nunca|nem)\b(?:\s+[a-z]+){0,3}?\s+${_VERBO_MANUT}`);
  const _MANUT_DUVIDOSA_RE = new RegExp(String.raw`\b${_VERBO_MANUT}(?:[\s\S]*\?|[^.;!]*?(?:,|\balias\b|\bquer\s+dizer\b|\bou\s+melhor\b)\s*nao\b|[\s\S]*\bnao\s*[.!]*$)`);
  const _PARAR_QUALQUER_RE = /\b(?:suspend\w*|suspens\w*|interromp\w*|descontinu\w*|parar|pare|troc\w+|troque|mud(?:ar|a|e|o|amos)|tir(?:ar|a|e|o|amos)|retir\w*|cort(?:ar|a|e|o)|encerr\w*|larg\w*|chega\s+de|deix\w*\s+de\s+(?:usar|pingar|tomar)|para(?=\s+(?:com\b|de\s+(?:usar|pingar|tomar)\b|tudo\b|todos\b|os\s+(?:colirios|remedios|dois)\b)))(?![a-z])/g;
  const _COLETIVO = String.raw`(?:tudo|todos|todas|ambos|eles|elas|deles|delas|nenhum|(?:um|uma|algum|alguns|algumas)\b(?!\s+(?:colirio\s+)?#)|(?:(?:os|as|esses|todos\s+os)\s+)(?:dois|duas|colirios|remedios|medicamentos|medicacoes|outros))\b`;
  const _OBJ_INDEFINIDO_RE = new RegExp(String.raw`^(?:\s+(?:de\s+(?:usar|pingar|tomar)|com|mais|de))*\s*(?:(${_COLETIVO}|esses?\b(?!\s+#)|isso\b|outr\w+)|$|[.,;!?]|(?:e|mas)\b)`);
  const _COLETIVO_ANTES_RE = new RegExp(String.raw`\b${_COLETIVO}(?:\s+(?:o\s+senhor|a\s+senhora|a\s+gente|eu|voce|vai|vou|vamos|pode))*\s*$`);
  const _NOME_ANTES_RE = /#(?:\s+(?:o\s+senhor|a\s+senhora|a\s+gente|eu|voce|vai|vou|vamos|pode|ja|hoje|entao|esse))*\s*$/;

  /** { veto, coletivo }: a manutenção genérica desta fala não vale. */
  function _vetoDaManutencaoGenerica(fala, Lexico) {
    let marcada = Lexico.normalizarLexico(fala);
    for (const a of Lexico.encontrarMedicamentos(fala).slice().reverse()) {
      marcada = marcada.slice(0, a.indice) + '#' + marcada.slice(a.indice + a.termo.length);
    }
    let coletivo = false;
    let parar = false;
    for (const m of marcada.matchAll(_PARAR_QUALQUER_RE)) {
      const antes = marcada.slice(0, m.index).split(/[.;!?]/).pop();
      if (/\b(?:nao|nunca|sem|nem)\s+(?:(?:vou|vamos|vai|e|para|pra|precisa|pode|deve)\s+){0,3}$/.test(antes)) continue;
      const obj = marcada.slice(m.index + m[0].length).match(_OBJ_INDEFINIDO_RE);
      if (_COLETIVO_ANTES_RE.test(antes) || (obj && obj[1])) coletivo = true;
      // Sem objeto, mas com o nome antes ("o Timolol pode parar"), a suspensão é daquele nome.
      else if (!obj || _NOME_ANTES_RE.test(antes)) continue;
      parar = true;
    }
    const veto = parar || _MANUT_NEGADA_RE.test(marcada) || _MANUT_DUVIDOSA_RE.test(marcada);
    return { veto, coletivo };
  }

  // Linhas de em uso que são colírio regular (fora negativas, narrativa e remédio sistêmico).
  function linhasDeColirio(emUso) {
    return String(emUso || '').split(/[\n;]+/).map(l => l.trim()).filter(l => {
      const n = _normalizeForGuard(l);
      return n && !/^nega\b/.test(n) && !_NARRATIVA_ANAMNESE_RE.test(n) && !_USO_NAO_PRESCRITIVO_RE.test(n) && !_OUTRO_REMEDIO_RE.test(n);
    });
  }

  function _guardColirioMantidoSemTratamento(cloned, ctx, log) {
    const d = cloned.dados;
    if (!d) return;
    const Lexico = _lexico();
    const apelidos = _apelidosDasLinhas(`${d.medicacoes_em_uso || d.uso || ''}\n${d.tratamento || ''}`.split(/[\n;]+/), Lexico);
    const situacao = _situacaoDosRemedios(ctx.transcribedText || '', Lexico, new Map(), apelidos);
    for (const l of String(d.conduta || '').split(/[\n;]+/)) _situacaoDosRemedios(l, Lexico, situacao, apelidos);
    const em_uso = d.medicacoes_em_uso || d.uso;
    // Não se remove o que o modelo escreveu: só se avisa.
    for (const linha of String(d.tratamento || '').split('\n')) {
      const s = _situacaoDaLinha(linha, situacao, Lexico);
      if (/suspend|interromp|trocar|parar/i.test(linha) || (s !== 'suspenso' && s !== 'duvida')) continue;
      _pushAviso(cloned, `Medicação: "${linha.trim()}" consta no tratamento, mas a fala/conduta indica suspensão — confira.`);
    }
    for (const linha of String(em_uso || '').split(/[\n;]+/)) {
      if (_situacaoDaLinha(linha, situacao, Lexico) !== 'duvida') continue;
      if (_situacaoDaLinha(String(d.tratamento || ''), situacao, Lexico) === 'duvida') continue;
      _pushAviso(cloned, `Medicação: "${linha.trim()}" — a fala é incerta sobre suspender; não foi acrescentado ao tratamento. Confira.`);
    }
    if (!em_uso) return;
    const fala = _normalizeForGuard(ctx.transcribedText);
    // Fase 1 de dilatação: nada muda.
    const dilatando = !!(cloned.dilatacaoDetectada || (ctx.hookFlags && ctx.hookFlags.dilatacaoDetectada));
    const { veto, coletivo } = dilatando ? {} : _vetoDaManutencaoGenerica(ctx.transcribedText || '', Lexico);
    const temManutencaoGeral = !veto && _MANTER_GERAL_RE.test(fala);
    const avisarGenerico = (tratamentoFinal) => {
      if (dilatando) return;
      if (!_GENERICO_AVISO_RE.test(fala) && !(veto && (coletivo || _VERBO_MANTER_RE.test(fala)))) return;
      const final = _normalizeForGuard(tratamentoFinal);
      const fora = linhasDeColirio(em_uso).filter(l => {
        const s = _situacaoDaLinha(l, situacao, Lexico);
        if (s === 'suspenso' || s === 'duvida') return false;
        if (_extrairNomesRemedioLinha(l, _normalizeForGuard(l)).some(n => final.includes(n))) return false;
        return !(cloned.avisos || []).some(a => a.includes(`"${l}"`));
      });
      if (!fora.length) return;
      _pushAviso(cloned, veto
        ? 'Medicação: a fala indica suspender ou não manter os colírios em uso — confira o tratamento.'
        : 'Medicação: a fala indica manter os colírios em uso — confira o tratamento.');
    };
    const verboPorRemedio = [...situacao.values()].some(s => (s.negou || s.mantem) && !s.suspende);
    if (!_VERBO_MANTER_RE.test(fala) && !verboPorRemedio) return avisarGenerico(d.tratamento || '');

    const linhas = String(em_uso).split(/[\n;]+/).map(l => l.trim()).filter(Boolean);
    const mantidas = linhas.filter(linha => {
      const normLinha = _normalizeForGuard(linha);
      if (/^nega\b/i.test(normLinha)) return false;
      if (_NARRATIVA_ANAMNESE_RE.test(normLinha) || _USO_NAO_PRESCRITIVO_RE.test(normLinha)) return false;
      const nomes = _extrairNomesRemedioLinha(linha, normLinha);
      if (!nomes.length) return false;

      // Suspenso ou incerto, pela fala ou pela conduta, não é acrescentado.
      const s = _situacaoDaLinha(linha, situacao, Lexico);
      if (s === 'suspenso' || s === 'duvida') return false;
      // Manutenção nominal (o verbo ligado a este remédio). O resto só pela regra antiga.
      if (s === 'mantido') return true;
      if (veto || !_VERBO_MANTER_RE.test(fala)) return false;

      // Nome fora do léxico: vale a ordem expressa de suspender colada ao nome.
      const suspenso = nomes.some(nome => {
        const padraoNome = nome === 'lubrific' ? 'lubrific\\w*' : nome;
        // DEPOIS do nome, "para" é preposição ("timolol para a pressão"), não o verbo
        // parar: lido como suspensão, o colírio mantido sumia do tratamento e o painel
        // gravava "Sem prescrição de tratamento" (revisão 2026-11-10). Só as formas que
        // são inequivocamente do verbo contam aqui.
        const reSusp = new RegExp(`(?:${_VERBO_SUSPENDER_RE.source})\\s+(?:com\\s+)?(?:o|a|os|as)?\\s*${padraoNome}|${padraoNome}\\s+(?:suspend|interromp|par(?:ar|ou|e|em|ad[oa])\\b|para\\s+de\\b|descontinu|retir|cort)|nao\\s+precisa\\s+mais\\s+(?:de\\s+|do\\s+|da\\s+)?(?:o\\s+|a\\s+)?${padraoNome}|nao\\s+(?:ping|us|tom|coloc)\\w*\\s+(?:mais\\s+)?(?:o\\s+|a\\s+|os\\s+|as\\s+)?${padraoNome}|${padraoNome}\\s+(?:\\w+\\s+){0,2}nao\\s+precisa\\s+mais`, 'i');
        return reSusp.test(fala);
      });
      if (suspenso) {
        // O analisador não viu suspensão e a regra antiga viu ("para com o X… continua"): avisa.
        if (Lexico.encontrarMedicamentos(linha).length) {
          _pushAviso(cloned, `Medicação: "${linha}" — a fala é incerta sobre suspender; não foi acrescentado ao tratamento. Confira.`);
        }
        return false;
      }

      // 1. Verbo de manutenção colado ao remédio (regra estrita)
      const pertoDoRemedio = nomes.some(nome => {
        const padraoNome = nome === 'lubrific' ? 'lubrific\\w*' : nome;
        const re = new RegExp(`\\b${padraoNome}\\b`, 'g');
        let m;
        while ((m = re.exec(fala))) {
          const janela = fala.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40);
          if (_VERBO_MANTER_RE.test(janela)) return true;
        }
        return false;
      });
      if (pertoDoRemedio) return true;

      // 2. Manutenção geral de conduta/medicação (só para linhas regulares que passaram no filtro acima)
      if (temManutencaoGeral) return true;

      return false;
    });

    // Rede: remédio em uso que ficaria de fora apesar de a fala mandar manter não some calado.
    const finais = _normalizeForGuard(`${d.tratamento || ''}\n${mantidas.join('\n')}`);
    for (const linha of linhas) {
      const s = _situacaoDaLinha(linha, situacao, Lexico);
      if (s === 'suspenso' || s === 'duvida' || (!temManutencaoGeral && s !== 'mantido')) continue;
      const nomes = _extrairNomesRemedioLinha(linha, _normalizeForGuard(linha));
      if (!nomes.length || nomes.some(n => finais.includes(n))) continue;
      _pushAviso(cloned, `Medicação: "${linha}" está em uso e não entrou no tratamento, embora a fala indique manter — confira.`);
    }

    avisarGenerico(`${d.tratamento || ''}\n${mantidas.join('\n')}`);
    if (!mantidas.length) return;

    if (!d.tratamento || !String(d.tratamento).trim()) {
      d.tratamento = mantidas.join('\n');
      log.push(`Guard 2e: tratamento vazio preenchido com colírio mantido na fala (${mantidas.length} linha(s))`);
    } else {
      // Se já tem tratamento, certificar que os remédios mantidos não foram esquecidos
      const tratNorm = _normalizeForGuard(d.tratamento);
      const faltantes = mantidas.filter(m => {
        const normM = _normalizeForGuard(m);
        const nomesM = _extrairNomesRemedioLinha(m, normM);
        return !nomesM.some(nome => tratNorm.includes(nome));
      });
      if (faltantes.length > 0) {
        d.tratamento = d.tratamento.trim() + '\n' + faltantes.join('\n');
        log.push(`Guard 2e: colírio(s) mantido(s) adicionado(s) ao tratamento (${faltantes.length} linha(s))`);
      }
    }
  }

  /**
   * Guard 3 (intercalado): move itens da LISTA NEGRA da conduta (ações físicas
   * do paciente) para tratamento quando o LLM os alocou incorretamente.
   * Também substitui termos de grau proibidos por "Prescrição de óculos".
   * Padrões são inequívocos e sem exceção — independem do contexto clínico.
   * Documentado em 2026-05-13 e recorrente em 2026-05-14.
   */
  function _guardCondutaContaminada(cloned, _ctx, log) {
    if (!cloned.dados || !cloned.dados.conduta) return;

    // Fix B2: substituir termos de grau proibidos (restauração do _guardTermosOculosProibidos)
    const TERMOS_GRAU_RE = /^(?:atualiza[çc][ãa]o de grau|mudan[çc]a de grau|novo grau|ajuste de grau)\b/i;
    const linhasConduta = cloned.dados.conduta.split('\n');
    let grauAlterado = false;
    const linhasCorrigidas = linhasConduta.map(linha => {
      const trimmed = linha.trim();
      if (TERMOS_GRAU_RE.test(trimmed)) {
        grauAlterado = true;
        log.push(`Termo proibido "${trimmed}" substituído por "Prescrição de óculos" na conduta`);
        return 'Prescrição de óculos';
      }
      return linha;
    });
    if (grauAlterado) {
      cloned.dados.conduta = linhasCorrigidas.join('\n');
    }

    const LISTA_NEGRA = [
      /compressa\s+(morna|quente|fria|[uú]mida)/i,
      /higiene\s+palpebral/i,
      // "de neném"/"nenê" — variante falada real (log 2026-07-03: "shampoo de nenem")
      /shampoo\s+(infantil|neutro|de\s+beb[êe]|de\s+nen[eéê]m?)/i,
      /sabonete\s+palpebral/i,
      /lubrificante\s+ocular/i,
      // Nome registrado quando o médico diz "lubrificante" (Guard 2f): o modelo pode
      // escrevê-lo direto, e a linha continua sendo tratamento, nunca conduta.
      /carmelose\s+s[óo]dica\s+ou\s+hialuronato/i,
      /[oô]mega[\s-]*3/i,
    ];

    const condutaLines = cloned.dados.conduta.split('\n');
    const keepInConduta = [];
    const moveToTratamento = [];

    for (const line of condutaLines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (LISTA_NEGRA.some(re => re.test(trimmed))) {
        moveToTratamento.push(trimmed);
      } else {
        keepInConduta.push(trimmed);
      }
    }

    if (moveToTratamento.length === 0) return;

    cloned.dados.conduta = keepInConduta.join('\n').trim() || null;

    const existingLines = cloned.dados.tratamento
      ? cloned.dados.tratamento.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
      : [];

    for (const item of moveToTratamento) {
      const norm = item.replace(/\s+/g, ' ').toLowerCase();
      if (!existingLines.some(l => l.replace(/\s+/g, ' ').toLowerCase() === norm)) {
        existingLines.push(item);
      }
    }

    cloned.dados.tratamento = existingLines.join('\n');
    log.push(`Conduta contaminada: ${moveToTratamento.length} item(ns) movido(s) para tratamento — "${moveToTratamento.join('; ')}"`);
  }

  /**
   * Guard 2f (2026-11-05): LUBRIFICANTE dito vira o registro padrão do médico.
   *
   * Protocolo declarado: toda vez que o médico diz "lubrificante(s)" na conduta, o
   * prontuário registra "Carmelose sódica ou hialuronato de sódio" — são os dois
   * genéricos equivalentes que ele prescreve, escolha dele, não inferência.
   *
   * Limites deliberados (revistos em 2026-11-15, regra dos DOIS MOMENTOS do lubrificante):
   *  1) Só RENOMEIA linha que o modelo já escreveu ("Lubrificante ocular …"); nunca cria
   *     prescrição (a REGRA ANTI-INVENÇÃO governa o *se*, este guard governa o *nome*).
   *  2) Princípio dito (hialuronato, carmelose) vence o registro padrão. Marca dita NÃO
   *     impede mais: o médico não prescreve nome comercial.
   *  3) Marca de lubrificante entre parênteses na linha do tratamento é REMOVIDA (momento 2);
   *     ela continua valendo em medicacoes_em_uso (momento 1, o que o paciente diz usar).
   *  4) Exige a palavra "lubrificante(s)" na fala — "lágrima artificial" não dispara.
   * A posologia da linha ("AO ao longo do dia", "6/6h") sobrevive intacta.
   *
   * Roda DEPOIS de _guardCondutaContaminada (que traz o lubrificante da conduta para o
   * tratamento) e dos guards do protocolo da blefarite, que ainda leem o nome antigo.
   */
  // O registro padrão (LUBRIFICANTE_PADRAO) e a lista de lubrificantes NOMEADOS (marca ou
  // princípio) vêm do léxico — não há mais cópia aqui.
  const _LUBRIFICANTE_FALA_RE = /\blubrificantes?\b/;
  // Início da linha: "Lubrificante ocular", "Lubrificantes oculares", "Colírio lubrificante".
  // O lookahead recusa "(Marca)" colada ao nome.
  const _LINHA_LUBRIFICANTE_RE = /^(\s*(?:[-•*]\s*)?)(?:col[íi]rio\s+)?lubrificantes?(?:\s+ocular(?:es)?)?(?![A-Za-zÀ-ÿ])(?!\s*\()/i;

  // Linha de lubrificante (com marca entre parênteses) — só para o MOMENTO 2 do Guard 2f.
  const _LINHA_LUBRIFICANTE_COM_MARCA_RE = /^\s*(?:[-•*]\s*)?(?:col[íi]rio\s+)?lubrificantes?(?:\s+ocular(?:es)?)?\s*\(/i;

  function _guardLubrificanteGenerico(cloned, ctx, log) {
    const d = cloned.dados;
    if (!d || !d.tratamento) return;
    const Lex = _lexico();
    const LUBRIFICANTE_PADRAO = Lex.LUBRIFICANTE_PADRAO;

    // MOMENTO 2 — conduta/tratamento: o médico NÃO prescreve nome comercial. Marca de lubrificante
    // (que veio do paciente: "Lubrificante ocular (Systane)") sai do tratamento; a classe fica.
    // A marca continua valendo em medicacoes_em_uso (MOMENTO 1, o que o paciente diz usar).
    const entradaLub = Lex.entradaPorId && Lex.entradaPorId('lubrificante');
    const marcas = (entradaLub && entradaLub.marcas) || [];
    let semMarca = 0;
    let linhas = String(d.tratamento).split('\n');
    if (marcas.length) {
      const reMarca = new RegExp('\\s*\\(\\s*(?:' + marcas.map(m => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\s*\\)', 'i');
      linhas = linhas.map(l => {
        if (!_LINHA_LUBRIFICANTE_COM_MARCA_RE.test(l) || !reMarca.test(l)) return l;
        semMarca++;
        return l.replace(reMarca, '');
      });
    }

    // O registro padrão é do MÉDICO dizendo "lubrificante". Marca dita (pelo paciente) não impede;
    // só princípio dito (hialuronato, carmelose…) vence o padrão. Termo leigo ("lágrima artificial",
    // "colírio para limpar o olho") nunca dispara o padrão: não é a palavra do médico.
    const fala = _normalizeForGuard(ctx.transcribedText);
    const principioNomeado = new RegExp(Lex.fonteDoRemedio('carmelose') + '|' + Lex.fonteDoRemedio('hialuronato') + '|' +
      ((Lex.EXTRAS_DE_CLASSE && Lex.EXTRAS_DE_CLASSE.lubrificante) || []).map(x => x + '\\w*').join('|'));
    let trocadas = 0;
    if (_LUBRIFICANTE_FALA_RE.test(fala) && !principioNomeado.test(fala)) {
      linhas = linhas.map(linha => {
        if (principioNomeado.test(_normalizeForGuard(linha))) return linha;
        const m = linha.match(_LINHA_LUBRIFICANTE_RE);
        if (!m) return linha;
        trocadas++;
        return m[1] + LUBRIFICANTE_PADRAO + linha.slice(m[0].length);
      });
    }
    if (!trocadas && !semMarca) return;

    d.tratamento = linhas.join('\n');
    if (semMarca) log.push(`Guard 2f: marca de lubrificante removida do tratamento — o médico não prescreve nome comercial (${semMarca} linha(s))`);
    if (trocadas) log.push(`Guard 2f: lubrificante dito → "${LUBRIFICANTE_PADRAO}" (${trocadas} linha(s))`);
  }

  /**
   * Par longe+perto COLADO ("longe e perto", "longe perto junto", "perto e longe")
   * com uma âncora na janela de ~10 palavras de cada lado.
   *
   * Compartilhado por _guardMultifocalSemEvidencia e _guardPresbiopiaObrigatoria:
   * os dois liam a MESMA evidência clínica com regexes separadas, e foi a divergência
   * entre elas que apagou o multifocal legítimo de 2026-08-27 (a presbiopia sobreviveu,
   * o tipo da lente não). Cada guard passa a própria âncora — a do multifocal é mais
   * estreita, ver ANCORA_PRESCRICAO_OCULOS.
   *
   * A adjacência é o filtro anti-ASR: "não é para perto, sim para longe, não"
   * (log 2026-08-05) não casa porque há palavra no meio.
   */
  function _hasParLongePertoAncorado(cleanText, ancoraRe) {
    // Instância nova por chamada: /g carrega lastIndex entre usos.
    const par = /longe\s+(?:e\s+)?(?:de\s+|para\s+|pra\s+)?perto|perto\s+(?:e\s+)?(?:de\s+|para\s+|pra\s+)?longe/g;
    let m;
    while ((m = par.exec(cleanText)) !== null) {
      const janela = cleanText.slice(Math.max(0, m.index - 60), m.index + m[0].length + 60);
      if (ancoraRe.test(janela)) return true;
    }
    return false;
  }

  /**
   * Guard 3b: "multifocais/bifocais/progressivos" na conduta SEM a palavra na fala.
   *
   * Origem (log 2026-08-05, consulta das 17:54): a conduta saiu "Prescrição de
   * óculos multifocais com orientações sobre o uso" numa consulta em que o médico
   * nunca disse multifocal. O modelo apoiou-se no critério (c) do prompt (um único
   * óculos que atende longe E perto) lendo como evidência de perto uma queixa
   * sobre os óculos ANTIGOS ("esse aqui era muito miopia, incomoda demais para
   * perto") e um trecho de pergunta/resposta cheio de negativas que o ASR
   * embaralhou ("não é para perto, sim para longe, não"). O tipo da lente é
   * decisão clínica: inferi-lo de co-ocorrência de tokens fabrica prescrição.
   *
   * Regra: o qualificador de tipo só sobrevive se a palavra (multifocal,
   * progressivo, bifocal — singular ou plural) aparecer na TRANSCRIÇÃO. Sem ela,
   * a linha cai para "Prescrição de óculos", preservando qualquer sufixo de
   * orientação ("com orientações sobre o uso"). Não é veto à prescrição — é veto
   * ao tipo inferido.
   *
   * 2026-08-27 (consulta das 13:04): a exigência da palavra literal era estreita
   * DEMAIS. O médico descreveu o multifocal sem nomeá-lo — "tem grau de longe perto
   * junto, aí eu vou fazer a receita" — e o guard rebaixou uma conduta correta. O
   * prompt (2º critério de "multifocais") e a SKILL sempre aceitaram "longe + perto
   * na mesma armação"; só a rede determinística não aceitava. Segunda porta: o par
   * longe+perto COLADO, com contexto de PRESCRIÇÃO na janela.
   *
   * A âncora aqui é mais estreita que a do guard de presbiopia de propósito. Lá
   * basta "grau"/"óculos" na janela, porque a pergunta é "este paciente é présbita?"
   * — e comentar que os óculos atendem longe e perto já responde. Aqui a pergunta é
   * "o médico prescreveu multifocal AGORA?", e SKILL.md exige que a referência seja
   * sobre o óculos sendo prescrito nesta consulta. Sem verbo de prescrição na janela,
   * "os óculos estão bons, enxerga de longe e de perto" viraria multifocal.
   *
   * Roda ANTES de _guardPresbiopiaObrigatoria de propósito: PADRAO_MULTIFOCAL
   * testa a conduta, então a conduta fabricada arrastava H524 junto (foi o que
   * aconteceu na mesma consulta). Limpar a conduta depois deixaria meia correção.
   */
  function _guardMultifocalSemEvidencia(cloned, ctx, log) {
    if (!cloned.dados || !cloned.dados.conduta) return;

    const PALAVRA_TIPO_RE = /multifoca(?:l|is)|bifoca(?:l|is)|progressiv[oa]s?/i;
    if (!PALAVRA_TIPO_RE.test(cloned.dados.conduta)) return;

    const transcricaoNorm = _normalizeForGuard(ctx.transcribedText || '');
    if (/multifoca(?:l|is)|bifoca(?:l|is)|progressiv|m(?:ui|on)t[eo]\s+foca(?:l|is)|multi\s+foca(?:l|is)/.test(transcricaoNorm)) return;

    // Segunda porta: longe + perto na MESMA armação, dita junto da prescrição.
    // A âncora é o ato de prescrever ("vou fazer a receita", "vou passar", "receita
    // nova", "armação"), não a mera presença de "óculos"/"grau" na frase.
    const ANCORA_PRESCRICAO_OCULOS =
      /receita|prescrev|prescricao|armacao|vou\s+(?:fazer|passar|deixar|dar|receitar)|vai\s+(?:fazer|usar|levar)|fazer\s+(?:um|uns|o|os)\s+oculos/;
    const cleanText = transcricaoNorm.replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?]/g, ' ');
    if (_hasParLongePertoAncorado(cleanText, ANCORA_PRESCRICAO_OCULOS)) return;

    // "Prescrição de óculos multifocais [resto]" → "Prescrição de óculos [resto]".
    // Ancorado na forma canônica que o prompt manda emitir. Fraseado fora dela
    // ("Uso de lente progressiva") passa intacto e continua alimentando
    // PADRAO_MULTIFOCAL — buraco aceito: reescrever uma linha de forma livre
    // arriscaria mutilar conduta legítima, e o prompt já proíbe esse fraseado.
    const LINHA_RE = /^(\s*prescri[çc][ãa]o de [oó]culos)\s+(?:multifoca(?:l|is)|bifoca(?:l|is)|progressiv[oa]s?)\b/i;
    const linhas = cloned.dados.conduta.split('\n');
    const alteradas = [];
    const corrigidas = linhas.map(linha => {
      if (!LINHA_RE.test(linha)) return linha;
      const nova = linha.replace(LINHA_RE, '$1');
      alteradas.push(linha.trim());
      return nova;
    });

    if (!alteradas.length) return;
    cloned.dados.conduta = corrigidas.join('\n');
    log.push(`Tipo de lente removido da conduta — "multifocal/bifocal/progressivo" não foi dito na consulta (linha original: "${alteradas.join('; ')}")`);
  }

  /**
   * Guard 5: corrige "Sem prescrição de óculos" → "Manutenção do óculos atual"
   * quando o transcript indica que o paciente já usa óculos e o médico manteve
   * o grau. O LLM confunde "não precisa trocar o grau" com ausência de indicação.
   */
  function _guardManutencaoOculos(cloned, ctx, log) {
    if (!cloned.dados || !cloned.dados.conduta) return;

    const conduta = cloned.dados.conduta;
    const temSemPrescricao =
      /sem\s+prescri[çc][ãa]o\s+de\s+[oó]culos/i.test(conduta) ||
      /n[aã]o\s+houve\s+prescri[çc][ãa]o\s+de\s+[oó]culos/i.test(conduta);
    if (!temSemPrescricao) return;

    const norm = _normalizeForGuard(ctx.transcribedText || '');

    // Frases que indicam manutenção do grau atual (paciente já usa óculos).
    const MANUTENCAO_RE = [
      /nao\s+precisa\s+trocar\s+(o\s+)?grau/,
      /grau\s+(ta|esta|está|esta)\s+(parecido|igual|similar|bom)/,
      /grau\s+praticamente\s+igual/,
      /grau\s+nao\s+mudou/,
      /oculos\s+(?:atuais?\s+)?(?:ainda\s+)?(?:(?:estao|esta|ta)\s+)?(servindo|servem|serve|ta\s+bom|esta\s+bom|bons?|bom)/,
      /mant[eé](m|r)\s+(os\s+)?oculos/,
      /continuar\s+(com\s+)?(os\s+)?oculos\s+(atuais?|que\s+tem)/,
      /nao\s+precisa\s+(fazer|comprar|trocar)\s+(?:de\s+|os?\s+|o\s+|novo\s+)?oculos/,
      /pode\s+continuar\s+com\s+(os\s+)?oculos/,
    ];

    if (!MANUTENCAO_RE.some(re => re.test(norm))) return;

    cloned.dados.conduta = conduta
      .replace(/sem\s+prescri[çc][ãa]o\s+de\s+[oó]culos/gi, 'Manutenção do óculos atual')
      .replace(/n[aã]o\s+houve\s+prescri[çc][ãa]o\s+de\s+[oó]culos/gi, 'Manutenção do óculos atual');

    log.push('Guard 5: "Sem prescrição de óculos" → "Manutenção do óculos atual" — transcript indica manutenção de grau');
  }

  // Frase negativa padrão de antecedentes oftalmológicos (canônica do prompt e paráfrases do LLM).
  const _NEGATIVA_ANTEC_OFT_RE = /^\s*nega\s+(?:diagn[oó]sticos?\s+e\s+procedimentos?\s+oftalmol[oó]gicos?|cirurgias?\s+(?:ou|e)\s+patologias?\s+(?:oculares?|oftalmol[oó]gicas?)|patologias?\s+(?:oculares?|oftalmol[oó]gicas?)|antecedentes?\s+(?:oculares?|oftalmol[oó]gicos?))(?:\s+pr[eé]vi[oa]s?)?\s*\.?\s*$/i;

  // Evidência, na TRANSCRIÇÃO, de história ocular anterior a esta consulta.
  // Deliberadamente estreita: são frases que o paciente/médico só produz quando
  // já houve encontro, diagnóstico ou procedimento oftalmológico prévio. Termos
  // soltos ("glaucoma", "catarata") ficam de fora de propósito — o médico os
  // pronuncia ao PERGUNTAR ("alguém na família tem glaucoma?"), e transformar a
  // pergunta em evidência é o mesmo erro, invertido.
  // (Testadas sobre texto já normalizado por _normalizeForGuard: minúsculas e
  // SEM acentos — por isso os padrões não trazem acentuação.)
  const _PRIOR_OFT_EVIDENCE_RE = [
    /\bja\s+(fui|foi|passei|passou|consultei|consultou)\s+(no|na|com|em)\s+(oftalmo|oculista|outro\s+medico)/,
    /\bultima\s+consulta\b/,
    /\bconsulta\s+(passada|anterior)\b/,
    /\bja\s+(me\s+)?(falaram|disseram|falou|disse)\s+que\s+(eu\s+)?(tenho|tinha|tem)\b/,
    // Simulação 2026-11-08 (D23): diagnóstico dado por OUTRO profissional, sem "já".
    /\b(outro|outra)\s+(medico|medica|doutor|doutora|oftalmo|oftalmologista|oculista)\s+(me\s+)?(falou|disse|falaram|disseram)\s+que\s+(eu\s+)?(tenho|tinha|tem|tava|estava)\b/,
    /\b(me\s+)?(falaram|disseram)\s+que\s+eu\s+(tenho|tinha|tava|estava)\b/,
    // D22: laser/YAG em 1ª pessoa ou no passado ("já fiz laser", "fizeram laser no olho").
    // "vamos fazer laser" (plano de hoje) fica de fora: infinitivo não casa.
    /\b(fiz|fizeram|fez|feito|fizemos)\s+(um\s+|uma\s+|o\s+|a\s+)?(laser|lazer|yag|capsulotomia|fotocoagulacao|panfotocoagulacao)\b/,
    /\bja\s+(tenho|tinha|tive)\s+(diagnostico|glaucoma|catarata|pressao\s+alta\s+no\s+olho|pressao\s+ocular)/,
    /\b(descobriram|descobri|descobriu)\s+(o|a)\s+(glaucoma|catarata|pressao)/,
    /\bja\s+(operou|operei|operado|operada)\b/,
    /\b(fez|fiz|feito)\s+(uma\s+)?cirurgia\s+(no|nos|do|dos)\s+olhos?\b/,
    /\bja\s+(usa|uso|usava|usei)\s+colirio\s+(pra|para|de)\s+(pressao|glaucoma)/,
    /\btrat(a|o|ava|amento)\s+(de|para|pra)\s+glaucoma\b/,
    // Lente de contato (log 2026-08-06): usar lente é história ocular prévia, e a
    // negativa saía junto com a HDA descrevendo 2 anos de uso. A menção NUA de
    // "lente de contato" fica de fora — o médico a pronuncia ao PERGUNTAR; exige-se
    // verbo de uso em 1ª pessoa, prazo, ou a orientação corretiva (que só se dá a
    // quem usa). "usa lente" em 3ª pessoa fica de fora: é a forma da PERGUNTA
    // ("o senhor usa lente de contato?"), e virou falso positivo em teste.
    /\b(uso|usava|usei|usando)\s+(a|as|essa|essas|minha|minhas|de)?\s*lentes?\b/,
    /\blentes?\s+de\s+contato\s+(ha|desde|faz|tem)\b/,
    /\b(adaptaram|adaptou|adaptei|adaptada|adaptacao)\s+(a|essa|minha)?\s*lentes?\b/,
    /\btirar?\s+(a\s+)?lente\s+(pra|para)\s+dormir\b/,
    /\bdormir\s+(de|com)\s+lentes?\b/,
  ];
  // Óculos de grau é deliberadamente omitido daqui: também é antecedente, mas a
  // maioria dos pacientes usa óculos — guardar por isso esvaziaria o campo em quase
  // toda consulta. Óculos fica a cargo do prompt (regra específica para óculos).

  // Marcas de história ocular prévia nos CAMPOS já redigidos pelo modelo.
  // Aqui o texto é prosa clínica escrita pelo próprio LLM (não ruído de ASR),
  // então o vocabulário pode ser mais direto — mas cada marca precisa apontar
  // para um ENCONTRO/PROCEDIMENTO anterior, não para o tempo do sintoma atual.
  // "há 2 anos" e "prévio" soltos ficaram de fora de propósito: "Baixa de visão
  // progressiva há 2 anos" é a HDA mais comum que existe, e "sem tratamento
  // prévio" é uma NEGATIVA — as duas derrubariam a negativa em consulta de rotina.
  const _PRIOR_OFT_IN_FIELDS_RE = new RegExp([
    'consulta\\s+(pr[eé]via|anterior|passada)',
    'diagnosticad[oa]\\s+(em|h[aá]|previamente|por)\\b',   // "…hoje/nesta consulta" não casa
    'j[aá]\\s+(diagnosticad[oa]|indicad[oa]|operad[oa]|tratad[oa])',
    'cirurgia\\s+(j[aá]\\s+)?indicada',
    'indica[çc][ãa]o\\s+cir[uú]rgica\\s+(pr[eé]via|anterior)',
    'acompanhamento\\s+(pr[eé]vio|anterior)',
    'outro\\s+(servi[çc]o|m[eé]dico)',
    // Aqui a prosa é do próprio modelo: se ELE escreveu que o paciente usa lente de
    // contato, a negativa de antecedentes no mesmo JSON é autocontraditória.
    'usu[aá]ri[oa]\\s+de\\s+lentes?',
    'lentes?\\s+de\\s+contato',
  ].join('|'), 'i');

  /**
   * Guard 8 (log 2026-08-03): a negativa de antecedentes oftalmológicos era
   * FABRICADA. O prompt manda usar a frase negativa padrão sempre que o médico
   * perguntou e nenhuma resposta positiva foi capturada — regra criada para o
   * campo vazio, mas que, com ASR ruim, escreve no prontuário que o paciente
   * NEGOU o que ele de fato relatou. Nesta consulta o paciente havia relatado
   * glaucoma prévio e o campo saiu "Nega diagnósticos e procedimentos
   * oftalmológicos prévios"; a HDA do MESMO JSON descrevia consulta anterior com
   * catarata diagnosticada e cirurgia indicada — duas afirmações contraditórias
   * no mesmo prontuário.
   *
   * O guard é ESTRITAMENTE SUBTRATIVO: nunca escreve um antecedente (isso
   * recriaria a alucinação que a frase negativa veio conter). Ele apenas retira
   * a afirmação falsa, deixa o campo em branco e chama o médico para preencher.
   * Recusar-se a afirmar é sempre seguro; afirmar não é.
   */
  function _guardAntecedentesNegativaFabricada(cloned, ctx, log) {
    const d = cloned.dados;
    if (!d) return;
    const valor = d.antecedentes_oftalmologicos;
    if (typeof valor !== 'string' || !_NEGATIVA_ANTEC_OFT_RE.test(valor)) return;

    // (a) Contradição interna: os campos que o próprio modelo redigiu já contam
    // uma história ocular anterior a hoje.
    const camposNarrativos = [d.hda, d.retorno, d.medicacoes_em_uso, d.diagnostico]
      .filter(v => typeof v === 'string').join(' \n ');
    const contradizCampos = _PRIOR_OFT_IN_FIELDS_RE.test(camposNarrativos);

    // (b) Evidência direta na transcrição.
    const norm = _normalizeForGuard(ctx.transcribedText || '');
    const contradizTranscricao = _PRIOR_OFT_EVIDENCE_RE.some(re => re.test(norm));

    if (!contradizCampos && !contradizTranscricao) return;

    d.antecedentes_oftalmologicos = null;
    const origem = [contradizCampos && 'campos da própria análise', contradizTranscricao && 'transcrição']
      .filter(Boolean).join(' + ');
    _pushAviso(cloned, 'Antecedentes oftalmológicos: a negativa automática foi removida — há sinais de história ocular prévia nesta consulta. Preencha o campo manualmente.');
    log.push(`Guard 8: negativa de antecedentes_oftalmologicos removida (evidência de história prévia em: ${origem})`);
  }

  // Frase negativa padrão de comorbidades, como o prompt a define.
  const _NEGATIVA_COMORBIDADES_RE = /^\s*nega\s+comorbidades\s*\.?\s*$/i;

  // Pergunta sistêmica do médico — os fraseados que ele realmente usa no
  // consultório ("tem alguma doença…", "toma remédio sempre?"). Serve de ÂNCORA:
  // a resposta afirmativa só conta quando vem logo depois de uma destas.
  // (Aplicado sobre texto já normalizado por _normalizeForGuard: minúsculo e
  // sem acentos.)
  const _PERGUNTA_SISTEMICA_RE = /alguma\s+doenca|outras\s+doencas|tomar\s+remedio\s+sempre|toma\s+(algum\s+)?remedio|usa\s+algum\s+remedio|remedio\s+sempre|sempre\s+no\s+medico|acompanhar\s+com\s+o\s+medico|faz\s+(algum\s+)?tratamento/g;

  // Resposta afirmativa do paciente. Janela curta (40 chars) depois da pergunta:
  // é onde a resposta cai numa transcrição sem pontuação.
  const _AFIRMATIVA_SISTEMICA_RE = /\b(sim|tenho|tomo|faco\s+uso|sou\s+diabetic|sou\s+hipertens)\b/;

  // Doença/medicação sistêmica NOMEADA em qualquer ponto da consulta.
  // "pressao alta" carrega uma armadilha oftalmológica: em metade das consultas
  // ela é a pressão DO OLHO ("a pressão do olho está alta"), que não é comorbidade
  // sistêmica. O lookahead descarta esse uso; a hipertensão sistêmica ainda entra
  // por "hipertens*" e pelos anti-hipertensivos nomeados.
  const _DOENCA_SISTEMICA_RE = /\bdiabet\w*|acucar\s+(alto|no\s+sangue)|glicemi\w*|hipertens\w*|pressao\s+alta(?!\s+(n?[oa]s?|d[oa]s?)\s+olhos?|\s+ocular)|tireoid\w*|colesterol|insulina|metformina|losartan|enalapril|anlodipino|atenolol|hidroclorotiazida|sinvastatina|levotiroxina|anticoagulant\w*|varfarina|marevan/;

  /**
   * Guard 9 (log 2026-08-04): "Nega comorbidades" FABRICADA. Mesma classe do
   * Guard 8, no campo vizinho. À pergunta "tem alguma doença que precisa ir
   * sempre no médico ou tomar remédio sempre?" o paciente respondeu "sim" — e
   * alteracoes_sistemicas saiu "Nega comorbidades". O diabetes dele não entrou no
   * prontuário, e o campo passou a AFIRMAR uma negativa que o paciente não deu.
   *
   * A negativa implícita do prompt existe para a pergunta SEM RESPOSTA; com
   * resposta afirmativa ela é uma mentira. Aqui verificamos duas evidências:
   *   (a) afirmativa do paciente logo após uma pergunta sistêmica;
   *   (b) doença/medicação sistêmica nomeada em qualquer ponto da fala.
   *
   * ESTRITAMENTE SUBTRATIVO, como o Guard 8: nunca escreve "Diabetes mellitus" a
   * partir do token "diabetes" — o próprio médico pronuncia a palavra ao PERGUNTAR
   * ("tem diabetes?"), e transformar a pergunta em diagnóstico é o mesmo erro
   * invertido. O guard retira a afirmação falsa, deixa o campo em branco e chama o
   * médico. Quem REGISTRA a doença é o prompt (regra de alteracoes_sistemicas).
   */
  function _guardComorbidadesNegativaFabricada(cloned, ctx, log) {
    const d = cloned.dados;
    if (!d) return;
    const valor = d.alteracoes_sistemicas;
    if (typeof valor !== 'string' || !_NEGATIVA_COMORBIDADES_RE.test(valor)) return;

    const norm = _normalizeForGuard(ctx.transcribedText || '');

    // (a) afirmativa na janela imediatamente posterior à pergunta sistêmica
    let respostaAfirmativa = false;
    _PERGUNTA_SISTEMICA_RE.lastIndex = 0;
    let m;
    while ((m = _PERGUNTA_SISTEMICA_RE.exec(norm)) !== null) {
      const janela = norm.slice(m.index + m[0].length, m.index + m[0].length + 40);
      if (_AFIRMATIVA_SISTEMICA_RE.test(janela)) { respostaAfirmativa = true; break; }
    }

    // (b) doença sistêmica nomeada em qualquer ponto (inclusive fora do bloco de
    // anamnese — é onde o paciente costuma soltar "eu sou diabético")
    const doencaNomeada = _DOENCA_SISTEMICA_RE.test(norm);

    if (!respostaAfirmativa && !doencaNomeada) return;

    d.alteracoes_sistemicas = null;
    const origem = [respostaAfirmativa && 'resposta afirmativa à pergunta sistêmica',
      doencaNomeada && 'doença/medicação sistêmica citada na consulta'].filter(Boolean).join(' + ');
    _pushAviso(cloned, 'Doenças sistêmicas: a negativa automática ("Nega comorbidades") foi removida — ' +
      'a consulta indica que o paciente TEM comorbidade (resposta afirmativa ou doença citada). ' +
      'Preencha o campo manualmente.');
    log.push(`Guard 9: negativa de alteracoes_sistemicas removida (evidência: ${origem})`);
  }

  // Frase negativa padrão de antecedentes familiares (canônica do prompt e paráfrases).
  const _NEGATIVA_ANTEC_FAM_RE = /^\s*nega\s+(?:diagn[oó]sticos?\s+(?:oftalmol[oó]gicos?\s+)?)?(?:antecedentes?\s+|hist[oó]ri(?:a|co)\s+)?familiar(?:es)?\s*\.?\s*$/i;

  const _FAM_CABECALHO_RE = /^(?:(?:a?\s*paciente\s+)?(?:refere|relata|informa|menciona|cita)\s+(?:que\s+|ter\s+)?)?(?:(?:historia|historico|antecedentes?)\s+(?:familiar(?:es)?|matern[oa]s?|patern[oa]s?)|hf)\s*(?::|-|—|\bde\b|\bpositiv|\bcom\b)/;

  const _FAM_SUJEITO_SRC = '(?:(?:a?\\s*paciente\\s+)?(?:refere|relata|informa|menciona|cita)\\s+(?:que\\s+)?)?' +
    '(?:(?:minha|sua|seu|a|o|os|as)\\s+)?' +
    '(?:mae|pai|pais|irmao|irma|irmaos|irmas|avo|avos|tio|tia|tios|tias|primo|prima|primos|primas|filho|filha|filhos|filhas)' +
    '(?:\\s+(?:matern[oa]s?|patern[oa]s?))?' +
    '(?:\\s+e\\s+(?:(?:a|o|sua|seu)\\s+)?(?:mae|pai|irmao|irma|avo|avos))?';

  // Familiar como INFORMANTE ("Mãe relata estrabismo na infância") descreve o paciente, não a mãe.
  const _FAM_INFORMANTE_RE = new RegExp(
    '^' + _FAM_SUJEITO_SRC + '\\s+(?:relat\\w*|refer\\w*|inform\\w*|cont\\w*|diz|disse|notou|percebeu|observou|trouxe|acompanha\\w*)\\b' +
    '(?!\\s+(?:ser\\s+ceg|estar\\s+ceg|ter\\s+(?:glaucom|cegueir|perdido\\s+(?:a\\s+)?visao|problema\\s+que\\s+(?:da|causa)\\s+ceg)))'
  );

  const _FAM_CONDICAO_OCULAR_SRC = '(?:\\bglaucom\\w*|\\bcegueir\\w*|\\bceg[oa]s?\\b|\\bamauros\\w*|\\bamaurotic\\w*|\\bperda\\s+(?:visual|d[ea]\\s+visao)|\\bbaixa\\s+visao|\\bsem\\s+visao\\b|' +
    '\\bpressao\\s+(?:alta\\s+|alterada\\s+|elevada\\s+)?(?:no|do|nos|dos|ocular)|\\bretin\\w*|\\bmacul\\w*|\\bdmri\\b|\\bestrabism\\w*|\\bceratocon\\w*|' +
    '\\bdescolament\\w*|\\bcatarat\\w*|\\bfacectom\\w*|\\bfacoemulsif\\w*|\\btransplant\\w*\\s+de\\s+cornea|' +
    '\\bproblema\\s+(?:ocular|oftalm\\w*|de\\s+visao|no\\s+olho|nos\\s+olhos|que\\s+(?:da|causa)\\s+ceg\\w*)|' +
    '\\bdoenca\\s+(?:ocular|oftalm\\w*|heredit\\w*|de\\s+visao|no\\s+olho|nos\\s+olhos))';

  const _FAM_PREDICADO_RE = new RegExp(
    '^' + _FAM_SUJEITO_SRC + '(?:' +
      '(?:\\s+tambem)?\\s+(?:(?:e|esta|ficou|era|foi)\\s+)?(?:ceg[oa]s?|amaurotic[oa]s?)\\b' +
      '|(?:\\s+tambem)?\\s+(?:perdeu|perda\\s+d[ea])\\s+(?:a\\s+)?visao\\b' +
      '|(?:\\s+tambem)?\\s+(?:nao\\s+enxerga|sem\\s+visao)\\b' +
      '|(?:\\s*[:—-]\\s*|\\s+(?:tambem\\s+)?(?:com|tem|tinha|teve|apresenta\\w*|portador\\w*\\s+de|sofre\\s+de|trata\\w*|em\\s+(?:tratamento|acompanhamento)\\s+(?:de|para|por)|diagnosticad\\w*\\s+(?:com|por)|quadro\\s+de|historico\\s+de|historia\\s+de)\\s+)[^.;\\n]*' + _FAM_CONDICAO_OCULAR_SRC +
      '|\\s+(?:ja\\s+)?(?:operou|operad[oa]s?|fez\\s+(?:cirurgia|transplante)|submetid[oa]\\s+a\\s+cirurgia)\\b[^.;\\n]*(?:\\bolhos?\\b|\\bocular\\w*|\\bcatarat\\w*|\\bglaucom\\w*|\\bretin\\w*|\\bestrabism\\w*|\\bcornea\\b|\\btransplant\\w*)' +
    ')'
  );

  const _ABERTURA_ANTEC_PACIENTE_RE = /^(?:usuari[oa]\s+de\s+(?:oculos|lentes?)|usa\s+(?:oculos|lentes?)|uso\s+(?:de\s+|previo\s+de\s+)?(?:oculos|lentes?|colirio)|pressao\s+ocular|consulta\s+(?:previa|anterior)|avaliacao\s+previa|cirurgia\s+(?:ocular|previa|de)|acompanhamento\s+(?:previo|por)|suspeita\s+de)\b/;

  function _tipoClausulaFamiliar(clausula) {
    const n = _normalizeForGuard(clausula || '').replace(/^[-•*\s,;:.—]+/, '').replace(/[.]+$/, '').trim();
    if (!n) return null;
    if (/^(?:nega|sem|ausencia\s+de)\s+(?:diagnosticos?\s+(?:oftalmologicos?\s+)?)?(?:antecedentes?\s+|historia\s+|historico\s+)?familiar(?:es)?\b/.test(n)) {
      return 'negativa';
    }
    let positiva = _FAM_CABECALHO_RE.test(n);
    if (!positiva) {
      if (_FAM_INFORMANTE_RE.test(n)) return null;
      positiva = _FAM_PREDICADO_RE.test(n);
    }
    if (!positiva) return null;

    const temCatarata = /\b(?:catarat\w*|facectom\w*|facoemulsif\w*)\b/.test(n);
    const temOutraCondicao = /\b(?:glaucom\w*|cegueir\w*|ceg[oa]s?\b|amauros\w*|amaurotic\w*|perdeu\s+(?:a\s+)?visao|perda\s+(?:visual|d[ea]\s+visao)|baixa\s+visao|sem\s+visao|nao\s+enxerga|retin\w*|macul\w*|dmri\b|estrabism\w*|ceratocon\w*|descolament\w*|transplant\w*|pressao)\b/.test(n);
    if (temCatarata && !temOutraCondicao) return 'catarata_isolada';
    return 'positiva';
  }

  function _dividirClausulasMistasAntec(sentenca) {
    const s = String(sentenca || '').trim();
    if (!s) return [];
    const sepRe = /(?:,\s+|\s+[—–-]\s+|\s+e\s+)/g;
    const tipoInteira = _tipoClausulaFamiliar(s);
    let m;
    while ((m = sepRe.exec(s)) !== null) {
      const esq = s.slice(0, m.index).trim();
      const dir = s.slice(m.index + m[0].length).trim();
      if (esq.length < 4 || dir.length < 4) continue;
      const esqNorm = _normalizeForGuard(esq);
      const dirNorm = _normalizeForGuard(dir);
      // Caso 1: antecedente do paciente à esquerda + cláusula familiar à direita
      if (!tipoInteira && _tipoClausulaFamiliar(dir) !== null) {
        if (/^(?:mae|pai|pais|irmao|irma|irmaos|avo|avos|tio|tia|primo|prima|filho|filha)\b/.test(esqNorm)) continue;
        if (/\b(?:devido\s+a|por|pela|pelo|por\s+causa\s+de|em\s+funcao\s+de)$/.test(esqNorm)) continue;
        return [esq, ..._dividirClausulasMistasAntec(dir)];
      }
      // Caso 2: cláusula familiar à esquerda + antecedente explícito do paciente à direita
      if (tipoInteira && /,|\s+[—–-]\s+/.test(m[0]) && _ABERTURA_ANTEC_PACIENTE_RE.test(dirNorm)) {
        return [esq, ..._dividirClausulasMistasAntec(dir)];
      }
    }
    return [s];
  }

  function _segmentarAntecedentesOftalmologicos(texto) {
    const protegido = String(texto || '').replace(/\b(Dr|Dra|Sr|Sra|aprox|obs|ex)\./gi, '$1\u0000')
      .replace(/\b([OA])\.([DEO])\./g, '$1\u0000$2\u0000');
    const partes = [];
    for (const bloco of protegido.split(/\n|;/)) {
      for (const sent of bloco.split(/\.\s+/)) {
        const restaurada = sent.replace(/\u0000/g, '.').trim();
        if (!restaurada) continue;
        partes.push(..._dividirClausulasMistasAntec(restaurada));
      }
    }
    return partes;
  }

  function _capitalizarClausula(s) {
    const limpo = String(s || '').replace(/^[\s,;:.—–-]+/, '').replace(/[\s,;]+$/, '').trim();
    if (!limpo) return '';
    return limpo.charAt(0).toUpperCase() + limpo.slice(1);
  }

  /**
   * Guard 8a (log 2026-12-03): antecedente ocular de FAMILIAR alocado em
   * `antecedentes_oftalmologicos` em vez de `antecedentes_familiares`.
   *
   * Consulta real: ao responder sobre pressão ocular alterada num mutirão, a
   * paciente emendou espontaneamente "minha mãe também é cega do olho..." e o
   * modelo gravou o antecedente da mãe em `antecedentes_oftalmologicos`.
   *
   * Separa cláusulas cujo sujeito é um familiar:
   *  • doença hereditária / cegueira / perda visual → move para `antecedentes_familiares`
   *    (substituindo "Nega diagnósticos oftalmológicos familiares" se lá estivesse);
   *  • catarata familiar isolada → apenas remove de `antecedentes_oftalmologicos`
   *    (catarata senil isolada não entra em `antecedentes_familiares`).
   * Preserva intactas as cláusulas que são do próprio paciente.
   */
  function _guardAntecedenteFamiliarDeslocado(cloned, _ctx, log) {
    if (!cloned || !cloned.dados || cloned.tipo_consulta !== 'primeira_consulta') return;
    const d = cloned.dados;
    const valor = d.antecedentes_oftalmologicos;
    if (typeof valor !== 'string' || !valor.trim() || _NEGATIVA_ANTEC_OFT_RE.test(valor)) return;

    const segmentos = _segmentarAntecedentesOftalmologicos(valor);
    const ficamNoPaciente = [];
    const moverParaFamilia = [];
    let removeuCatarataFam = false;
    let moveuNegativaFam = false;

    for (const seg of segmentos) {
      const tipo = _tipoClausulaFamiliar(seg);
      if (tipo === 'positiva') {
        const fmt = _capitalizarClausula(seg);
        if (fmt) moverParaFamilia.push(fmt);
      } else if (tipo === 'catarata_isolada') {
        removeuCatarataFam = true;
      } else if (tipo === 'negativa') {
        moveuNegativaFam = true;
      } else {
        const fmt = _capitalizarClausula(seg);
        if (fmt) ficamNoPaciente.push(fmt);
      }
    }

    if (!moverParaFamilia.length && !removeuCatarataFam && !moveuNegativaFam) return;

    d.antecedentes_oftalmologicos = ficamNoPaciente.length ? ficamNoPaciente.join('; ') : null;

    if (moverParaFamilia.length) {
      const famAtual = typeof d.antecedentes_familiares === 'string' ? d.antecedentes_familiares.trim() : '';
      const basePositiva = famAtual && !_NEGATIVA_ANTEC_FAM_RE.test(famAtual)
        ? famAtual.split('\n').map(l => l.trim()).filter(Boolean)
        : [];
      for (const item of moverParaFamilia) {
        const itemNorm = _normalizeForGuard(item).replace(/[.]+$/, '');
        const jaExiste = basePositiva.some(ex => {
          const exNorm = _normalizeForGuard(ex).replace(/[.]+$/, '');
          return exNorm.includes(itemNorm) || itemNorm.includes(exNorm);
        });
        if (!jaExiste) basePositiva.push(item);
      }
      d.antecedentes_familiares = basePositiva.join('\n') || null;
      log.push(`Antecedente familiar movido de antecedentes_oftalmologicos → antecedentes_familiares: "${moverParaFamilia.join('; ')}"`);
    } else if (moveuNegativaFam && (!d.antecedentes_familiares || !String(d.antecedentes_familiares).trim())) {
      d.antecedentes_familiares = 'Nega diagnósticos oftalmológicos familiares';
      log.push('Negativa de antecedentes familiares movida de antecedentes_oftalmologicos → antecedentes_familiares');
    }

    if (removeuCatarataFam) {
      log.push('Catarata de familiar removida de antecedentes_oftalmologicos (não pertence ao paciente nem entra em antecedentes_familiares)');
    }
  }

  const _FAM_FALA_POSITIVA_RE = /\b(?:minha\s+mae|meu\s+pai|meu\s+irmao|minha\s+irma|minha\s+avo|meu\s+avo)\s+(?:tambem\s+|ja\s+|ate\s+)?(?:(?:e|esta|ficou|era)\s+ceg[oa]\b|ceg[oa]\s+d[eo]\s+(?:um\s+)?olho\b|perdeu\s+(?:a\s+)?visao\b|(?:tem|tinha|teve|trata)\s+(?:glaucom\w*|cegueir\w*|retinose|ceratocon\w*|degeneracao\s+macular))/g;
  const _FAM_EM_CAMPOS_RE = /\b(?:historia|historico|antecedentes?)\s+familiar(?:es)?\s+de\s+(?:glaucom|cegueir|retin|macul|dmri|ceratocon|descolament|estrabism)/i;

  /**
   * Guard 9b (log 2026-12-03): "Nega diagnósticos oftalmológicos familiares"
   * FABRICADA quando o paciente relatou explicitamente em 1ª pessoa cegueira ou
   * doença hereditária de familiar próximo. Estritamente subtrativo como os
   * Guards 8 e 9: remove a negativa falsa e avisa o médico.
   */
  function _guardFamiliaresNegativaFabricada(cloned, ctx, log) {
    const d = cloned && cloned.dados;
    if (!d) return;
    const valor = d.antecedentes_familiares;
    if (typeof valor !== 'string' || !_NEGATIVA_ANTEC_FAM_RE.test(valor)) return;

    const camposNarrativos = [d.hda, d.antecedentes_oftalmologicos]
      .filter(v => typeof v === 'string').join(' \n ');
    const contradizCampos = _FAM_EM_CAMPOS_RE.test(_normalizeForGuard(camposNarrativos));

    const fala = _normalizeForGuard(ctx.transcribedText || '');
    let contradizFala = false;
    _FAM_FALA_POSITIVA_RE.lastIndex = 0;
    let m;
    while ((m = _FAM_FALA_POSITIVA_RE.exec(fala)) !== null) {
      const antes = fala.slice(Math.max(0, m.index - 15), m.index);
      if (!/\b(?:nao|nem|nunca)\s+$/.test(antes)) { contradizFala = true; break; }
    }

    if (!contradizCampos && !contradizFala) return;

    d.antecedentes_familiares = null;
    const origem = [contradizCampos && 'campos da própria análise', contradizFala && 'transcrição']
      .filter(Boolean).join(' + ');
    _pushAviso(cloned, 'Antecedentes familiares: a negativa automática ("Nega diagnósticos oftalmológicos familiares") foi removida — há relato de doença ou cegueira ocular na família nesta consulta. Preencha o campo manualmente.');
    log.push(`Guard 9b: negativa de antecedentes_familiares removida (evidência em: ${origem})`);
  }

  /**
   * Guard de dilatação: quando o médico vai dilatar, conduta e tratamento
   * pertencem ao pós-dilatação. Zera ambos para evitar injeção prematura.
   * Roda antes dos demais guards de conduta para evitar trabalho desnecessário.
   */
  function _guardDilatacao(cloned, ctx, log) {
    const flags = ctx.hookFlags || {};
    const dilatacao = !!(cloned.dilatacaoDetectada || flags.dilatacaoDetectada);
    if (!dilatacao || !cloned.dados) return;

    const changed = [];
    if (cloned.dados.conduta != null) { cloned.dados.conduta = null; changed.push('conduta'); }
    if (cloned.dados.tratamento != null) { cloned.dados.tratamento = null; changed.push('tratamento'); }
    // Fix E2: zerar também medicamentos_prescritos (chave legada que displayAudioResults lê como fallback)
    if (cloned.dados.medicamentos_prescritos != null) { cloned.dados.medicamentos_prescritos = null; changed.push('medicamentos_prescritos'); }
    // Descrição dos exames (biomicroscopia/fundoscopia) é feita após a dilatação —
    // na fase 1 injeta-se apenas a entrevista.
    if (cloned.dados.biomicroscopia != null) { cloned.dados.biomicroscopia = null; changed.push('biomicroscopia'); }
    if (cloned.dados.fundoscopia != null) { cloned.dados.fundoscopia = null; changed.push('fundoscopia'); }
    if (changed.length) {
      log.push(`Dilatação: ${changed.join(', ')} zerado(s) — pertencem ao pós-dilatação`);
    }
  }

  // Marcador inserido por sidepanel-audio.js quando a transcrição da fase 1
  // (pré-dilatação) é anexada como contexto da análise da fase 2.
  const _MARCADOR_FASE2_RE = /\[\s*retorno\s+da\s+dilatacao\s*\]/;

  // Fala que caracteriza a DESCRIÇÃO ou DECLARAÇÃO dos exames pelo médico.
  // Termos anatômicos do fundo só são ditos ao descrever o exame; as frases de
  // "exames normais" são o gatilho de voz equivalente (EXAMES_NORMAIS_COMMANDS).
  const _FALA_EXAMES_RE = new RegExp([
    // Até 3 modificadores entre "exames" e o qualificador: cobre "exames estão
    // TODOS normais" e "exames DE HOJE ESTÃO normais" (entradas literais de
    // EXAMES_NORMAIS_COMMANDS). Um único slot opcional não dava conta.
    'exames?\\s+(?:[a-z]+\\s+){0,3}(?:normais|normal|otimos|bons|tranquilos|certos?|paz)',
    '(?:tudo|ta\\s+tudo|esta\\s+tudo)\\s+(?:normal|certo|bem|tranquilo|em\\s+paz)\\s+(?:n?os?\\s+)?exames?',
    'biomicroscopia|fundoscopia|mapeamento\\s+de\\s+retina',
    // "fundo de olho", "fundo alterado", "fundo tá bem" — mas não "lá no fundo".
    'fundo\\s+d[eo]\\s+olho',
    'fundo\\s+(?:(?:esta|ta|foi|ficou|estava)\\s+)?(?:alterado|normal|limpo|bom|bem|tranquilo|ok|sem)',
    'retina|macula|macular|nervo\\s+optico|escavacao|papila|vitreo',
    'cristalino|camara\\s+anterior|cornea|conjuntiva|iris\\b'
  ].join('|'));

  /**
   * Guard 7: na fase 2 (retomada pós-dilatação), a declaração de exames normais
   * precisa vir da fala DA FASE 2 — não da fase 1.
   *
   * 2026-07-21: consulta das 13:39. A fase 2 teve 37 palavras, nenhuma sobre
   * fundo de olho, e mesmo assim injectExamesNormais saiu true: o LLM se apoiou
   * em "o resto tá tudo em paz com olho", dito ANTES da dilatação. A dilatação
   * existe justamente para ver o fundo — declarar fundoscopia normal a partir
   * de fala pré-dilatação lauda um exame que não foi feito.
   *
   * Só o trecho após o marcador é varrido. Fase 2 silenciosa sobre os exames →
   * derruba a flag e a descrição de fundoscopia. Perder uma biomicroscopia
   * legítima da fase 1 (o médico redigita) é preferível a fabricar fundoscopia.
   */
  function _guardExamesNormaisFase2(cloned, ctx, log) {
    const texto = _normalizeForGuard(ctx.transcribedText || '');
    const marcador = texto.match(_MARCADOR_FASE2_RE);
    if (!marcador) return; // não é fase 2 — guard não se aplica

    const falaFase2 = texto.slice(marcador.index + marcador[0].length);
    if (_FALA_EXAMES_RE.test(falaFase2)) return; // exames descritos na fase 2

    const alterado = [];
    if (cloned.injectExamesNormais === true) {
      cloned.injectExamesNormais = false;
      alterado.push('injectExamesNormais');
    }
    if (cloned.dados && cloned.dados.fundoscopia != null) {
      cloned.dados.fundoscopia = null;
      alterado.push('fundoscopia');
    }
    if (alterado.length) {
      log.push(`Fase 2 pós-dilatação: ${alterado.join(', ')} zerado(s) — os exames não foram descritos após a dilatação (evidência vinha da fala pré-dilatação)`);
    }
  }

  /**
   * Guard 4: garante indicação sobre óculos na conduta.
   * Só dispara quando a conduta já contém ao menos uma DECISÃO CLÍNICA
   * (retorno, encaminhamento, exame solicitado, suspensão) — evita adicionar
   * a nota em condutas compostas apenas por orientações procedimentais
   * (compressa, higiene) onde óculos simplesmente não foi discutido.
   */
  function _guardOculosNaConduta(cloned, _ctx, log) {
    if (cloned.noiseDetected || cloned.revisao_manual) return;
    const conduta = cloned.dados && cloned.dados.conduta;
    if (!conduta) return;
    if (/prescri[çc][ãa]o de [oó]culos|manuten[çc][ãa]o d[eo]s? [oó]culos/i.test(conduta)) return;
    // Se há tratamento farmacológico, a consulta é de patologia — óculos irrelevante.
    // Evita confusão: "Não houve prescrição de óculos" sendo lido como negação de medicamento.
    if (cloned.dados.tratamento) return;
    // Só adicionar quando há ao menos uma decisão clínica — não para condutas
    // com orientações procedimentais puras (compressa, higiene palpebral, etc.)
    const temDecisaoClinica = /retorno\b|encaminhamento|solicitar|suspender\b|manter\b|alta\b|avalia[çc][ãa]o|campo visual|tonometria|prescrição/i.test(conduta);
    if (!temDecisaoClinica) return;
    cloned.dados.conduta = conduta.trimEnd() + '\nNão houve prescrição de óculos';
    log.push('"Não houve prescrição de óculos" adicionado à conduta');
  }

  // ------------------------------------------------------------------
  // PSEUDOFACIA SEM EVIDÊNCIA NA FALA (log 2026-09-02)
  // ------------------------------------------------------------------
  //
  // Consulta real: o médico perguntou "já teve algum tratamento, cirurgia,
  // acidente?" e a paciente respondeu "nos dois". O TIPO da cirurgia nunca foi
  // dito. O modelo deduziu catarata, escreveu nos antecedentes "cirurgia nos dois
  // olhos (confirmado como cirurgia de catarata pela presença de LIOs)" — uma
  // dedução circular — e daí saíram Z961 AO, "pseudofacia, LIO transparente e bem
  // posicionada" na biomicroscopia e, por tabela, a REMOÇÃO da H52.4 legítima pelo
  // veto de pseudofacia bilateral. Uma alucinação, dois erros de prontuário.
  //
  // parsePseudofaciaFromDados() não tem culpa: ele leu fielmente um antecedente
  // fabricado. A rede determinística precisa ser ANTERIOR a ele — confrontar a
  // afirmação de lente com a FALA, que é a única fonte primária.
  //
  // Vocabulário deliberadamente AMPLO (política de log-2026-07-29-blefarite-leiga e
  // log-2026-08-27-multifocal-apagado: guard literal estreito já apagou achado real
  // duas vezes neste repo). Falso negativo aqui = comportamento de hoje; falso
  // positivo = apaga uma lente verdadeira. Inclui as formas leigas do médico e a
  // mutilação de ASR já vista ("catara ta").
  //
  // "cirurgia"/"cirúrgico" ficam de FORA da lista de propósito: cirurgia de tipo não
  // especificado é exatamente o vetor da fabricação. "operou/operei/operado" ficam
  // DENTRO — são os gatilhos de voz de LIO que o médico já configurou (CASO8-9), e
  // discordar deles aqui criaria duas regras para o mesmo fato.
  //
  // "lente" SOLTA fica de fora: é a mesma palavra da lente de contato e da lente do
  // óculos ("queria ver de lente", "a lente do óculos riscou") — aceitá-la faria o
  // guard não disparar justamente na consulta que o motivou. Entram as formas em que
  // a lente é a INTRAOCULAR: o médico falando dela no exame, ou o relato do implante.
  // Óculos e lente de contato usam os mesmos verbos: na forma "coloquei"
  // e em "lente artificial" essas palavras por perto anulam a evidência.
  const _LENTE_DE_FORA = '(?:contato|grau|oculos?|gelatinosas?|armacao)';
  const _SEM_LENTE_DE_FORA_ANTES = `(?<!\\b${_LENTE_DE_FORA}\\b(?:\\s+\\w+){0,6}\\s*)`;
  const _SEM_LENTE_DE_FORA_DEPOIS = `(?!(?:\\s+\\w+){0,4}\\s+${_LENTE_DE_FORA}\\b)`;

  const _LENTE_EVIDENCIA_RE = new RegExp([
    'catarat|catara\\s?ta|cata\\s?rata|facectomia|facoemulsif|\\blios?\\b|intra\\s?ocular',
    'pseudofac|\\byag\\b|capsulotomi|implant',
    // "operou/operei" SOZINHO ficou de fora (revisão 2026-09-02): a paciente do caso
    // tinha sido operada de PTERÍGIO nos dois olhos — cirurgia relatada, tipo dito, e
    // nenhuma delas é lente. Verbo de cirurgia só conta quando o objeto é a catarata,
    // e essa forma já entra pelo `catarat` acima.
    // formas leigas do médico sobre a LIO (ver a regra de opacidade de cápsula no prompt)
    'lente\\s+intra',
    '(?:coloc|bot|po[sô]|troc|limp)\\w*\\s+(?:a|as|uma|duas|essa)?\\s*lentes?',
    // ordem inversa, com o verbo depois: "a lente multifocal que a senhora colocou"
    'lentes?\\s+(?:\\w+\\s+){0,4}(?:coloc|implant|bot|po[sô]|troc)\\w*',
    'limpeza\\s+d[ao]s?\\s+lentes?',
    '\\b(?:a|as)\\s+lentes?\\s+(?:esta|estao|est\\wo|ta|tao|t\\wo|ficou|ficaram|e)\\b',
    'lentes?\\s+(?:transparente|bem\\s+posicionada|opacificada|do\\s+olho|dentro\\s+do\\s+olho)',
    `lentes?\\s+artificia(?:l|is)\\b(?!\\s+(?:d[eo]s?\\s+)?${_LENTE_DE_FORA}\\b)`,
    `${_SEM_LENTE_DE_FORA_ANTES}\\bcoloqu\\w*\\s+(?:(?:a|as|uma|duas|essa)\\s+)?lentes?\\b${_SEM_LENTE_DE_FORA_DEPOIS}`,
    `${_SEM_LENTE_DE_FORA_ANTES}\\blentes?\\s+(?:(?!${_LENTE_DE_FORA}\\b)\\w+\\s+){0,4}coloqu\\w*${_SEM_LENTE_DE_FORA_DEPOIS}`,
  ].join('|'));

  // Afirmações de lente na SAÍDA do modelo (o que o guard procura para desfazer).
  // "LIO" com fronteira própria: o \b não conhece acento e achava LIO dentro de
  // "cílios". Letra acentuada e acento solto (NFD) contam como letra.
  const _LETRA = '[A-Za-z0-9_\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u024F\\u0300-\\u036F]';
  const _LENTE_AFIRMADA_SRC = 'pseudofac\\w*|lentes?\\s+intra-?\\s?ocular(?:es)?|(?<!' + _LETRA + ')LIOs?(?!' + _LETRA + ')|\\bZ\\s?96\\.?1\\b|facectomia\\w*|facoemulsifica\\w*|cirurgia(?:\\s+\\S+){0,2}\\s+de\\s+catarata|catarata\\s+operada|operad[ao]s?\\s+de\\s+catarata';
  const _NEUTRO_CIRURGIA = 'cirurgia ocular prévia (tipo não especificado)';

  // Marca as respostas em que a pseudofacia foi desfeita por falta de evidência —
  // lida por _pseudofaciaBilateral. Sem isto o veto de presbiopia continuaria vendo
  // o `ctx.pseudofacia` que o caller calculou sobre os dados AINDA fabricados
  // (sidepanel-audio.js:638 e :960) e mataria a H52.4 assim mesmo.
  const _SEM_EVIDENCIA_DE_LENTE = new WeakSet();

  /**
   * Remove de um campo narrativo (antecedentes/hda/retorno) a afirmação de lente
   * ou de cirurgia de catarata, PRESERVANDO a cirurgia realmente relatada.
   *
   * Estratégia em duas passadas, nesta ordem:
   *   1. parêntese inteiro que contenha a afirmação sai — é onde o modelo põe a
   *      dedução ("(confirmado como cirurgia de catarata pela presença de LIOs)");
   *   2. o que sobrar vira o termo neutro — deletar a frase apagaria a cirurgia
   *      que o paciente de fato relatou, que é antecedente legítimo.
   */
  function _neutralizaLenteNarrativa(texto) {
    if (!texto) return texto;
    const afirmada = new RegExp(_LENTE_AFIRMADA_SRC, 'i');
    const afirmadaG = new RegExp(_LENTE_AFIRMADA_SRC, 'gi');
    const neutroRepetido = new RegExp(
      `(${_NEUTRO_CIRURGIA.replace(/[()]/g, '\\$&')})(?:[\\s,;e]+\\1)+`, 'gi');

    return texto
      .split('\n')
      .map(linha => {
        let l = linha.replace(/\s*\([^)]*\)/g, par => afirmada.test(par) ? '' : par);
        if (afirmada.test(l)) {
          l = l.replace(afirmadaG, _NEUTRO_CIRURGIA).replace(neutroRepetido, '$1');
        }
        return l.replace(/\s{2,}/g, ' ').replace(/\s+([,;.])/g, '$1').trim();
      })
      .filter(l => l)
      .join('\n');
  }

  /**
   * Guard 5b: desfaz pseudofacia/LIO que o modelo afirmou sem que a consulta
   * tenha falado de lente, catarata ou olho operado.
   *
   * Roda ANTES de _guardPresbiopiaObrigatoria: o veto de pseudofacia bilateral é
   * regente lá dentro, então limpar depois deixaria a H52.4 apagada por uma lente
   * que já não existe.
   *
   * Sem transcrição não faz nada — não há fonte primária contra a qual confrontar.
   */
  function _guardPseudofaciaSemEvidencia(cloned, ctx, log) {
    if (!cloned.dados) return;
    const fala = _normalizeForGuard(ctx.transcribedText || '');
    if (!fala || _LENTE_EVIDENCIA_RE.test(fala)) return;

    const d = cloned.dados;
    const afirmada = new RegExp(_LENTE_AFIRMADA_SRC, 'i');
    const alterados = [];

    // 1) Diagnóstico: linha inteira fora. Z96.1/pseudofacia não têm meia-verdade —
    //    ou o olho foi operado, ou não foi.
    if (d.diagnostico && afirmada.test(d.diagnostico)) {
      const restantes = d.diagnostico.split('\n')
        .filter(l => l.trim() && !afirmada.test(l));
      d.diagnostico = restantes.join('\n').trim();
      alterados.push('diagnóstico');
    }

    // 2) Biomicroscopia: a lente afirmada volta a ser o cristalino. Sem cirurgia
    //    dita e sem catarata descrita, o olho é fácico — é o mesmo texto do
    //    template normal, não uma afirmação nova.
    if (d.biomicroscopia && afirmada.test(d.biomicroscopia)) {
      d.biomicroscopia = d.biomicroscopia
        .replace(/pseudofacia\s*,?\s*(?:LIOs?[^,\n]*|opacidade\s+de\s+c[áa]psula[^,\n]*)?/gi,
                 'cristalino transparente')
        .replace(/\b(cristalino transparente)(?:\s*,\s*cristalino transparente)+/gi, '$1')
        .replace(/\s{2,}/g, ' ')
        .replace(/\s+([,;.])/g, '$1');
      alterados.push('biomicroscopia');
    }

    // 3) Campos narrativos — são as fontes de parsePseudofaciaFromDados na injeção
    //    (sidepanel-injection.js:639). Sem limpá-los, a lente ressuscita lá.
    for (const campo of ['antecedentes_oftalmologicos', 'hda', 'retorno']) {
      if (d[campo] && afirmada.test(d[campo])) {
        d[campo] = _neutralizaLenteNarrativa(d[campo]);
        alterados.push(campo);
      }
    }

    if (!alterados.length) return;
    _SEM_EVIDENCIA_DE_LENTE.add(cloned);
    log.push(`Pseudofacia/LIO removida de ${alterados.join(', ')} — a consulta não falou de lente, catarata nem olho operado (cirurgia de tipo não especificado não é evidência de pseudofacia)`);
  }

  // Vocabulário mínimo para o médico ter falado do nervo/pressão/glaucoma ou colírios hipotensores. ASR-tolerante.
  // "pressão" não entra aqui: quem decide é _pressaoSustentaNervo.
  const _NERVO_EVIDENCIA_RE = /nervo|papila|macrodisc|escava[cç]|excava[cç]|glaucom|tens[aã]o\s+ocular|hipertensao\s+(?:ocular|intraocular)|\bpio\b/;

  // "disco" com qualificador a poucas palavras; hérnia, coluna e compressa ficam fora.
  function _discoSustentaNervo(fala) {
    for (const m of fala.matchAll(/\bdisc[oa]s?\b/g)) {
      if (/hernia|protrusao|coluna|lombar|cervical|compressa|vertebr/.test(fala.slice(Math.max(0, m.index - 40), m.index + 60))) continue;
      if (/^(?:\W+\w+){0,6}?\W+(?:optic|suspeit|aumentad|escavad|alterad|palid|atrofi|assimetric|inchad|borrad|grande|pequen)/
        .test(fala.slice(m.index + m[0].length))) return true;
    }
    return false;
  }

  // Valor por extenso → algarismo. "um/uma" sozinho é artigo e fica.
  const _UNIDADES_PIO = { um: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9 };
  const _NUMEROS_PIO = { dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16,
    dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80 };
  function _algarismosPio(fala) {
    const tem = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    return fala.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\b(vinte|trinta|quarenta|cinquenta|sessenta|setenta)\s+e\s+(um|dois|duas|tres|quatro|cinco|seis|sete|oito|nove)\b/g,
        (m, d, u) => String(_NUMEROS_PIO[d] + _UNIDADES_PIO[u]))
      .replace(/\b[a-z]+\b/g, p => (tem(_NUMEROS_PIO, p) ? String(_NUMEROS_PIO[p])
        : (p !== 'um' && tem(_UNIDADES_PIO, p) ? String(_UNIDADES_PIO[p]) : p)))
      .replace(/(\d+)\s+e\s+meio\b/g, '$1,5')
      .replace(/(\d+)\s+virgula\s+(\d)/g, '$1,$2');
  }

  // Números que a palavra vizinha mostra serem de outra coisa (idade, tempo, hora,
  // grau, dose, eixo, data, acuidade). Na dúvida o número fica e sustenta.
  const _NUMERO_DE_OUTRA_COISA_RE = /\b(?:acuidade|visao)(?:\s+visual)?\s+\d+(?:\s*(?:\/|por)?\s*\d+)?|\b20\s*\/\s*\d+|\d+\s*:\s*\d+|\b\d+\/\d+\/\d+|\d+(?:[.,]\d+)?\s*(?:anos?|dias?|semanas?|mes(?:es)?|horas?|h|minutos?|vezes|graus?|dioptrias?|mg|miligramas?|ml|%)(?![a-z])|\b\d+\s+de\s+(?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b|\b(?:tenho|idade(?:\s+de)?|aos|eixo|grau|dia|(?:volta|voltar|retorno|retornar)\s+(?:em|daqui(?:\s+a)?))\s+\d+(?:[.,]\d+)?/g;
  const _PIO_ALTERADA_RE = /\b(?:alt[ao]s?|subi\w*|sobe\w*|elevad\w*|aumentad\w*|aumentou|limitrofe|limite|suspeit\w*|investig\w*|alterad\w*|acima|ruim|descompensad\w*)\b|\bfora\s+do\s+normal|\bnao\s+(?:\w+\s+){0,2}(?:boa|normal|otima)|\b(?:boa|normal|otima)\s+nao\s+(?:ta|esta|e)\b/;
  const _PIO_BOA_RE = /\b(?:boas?|normal|normais|normalidade|otim[ao]s?|tranquil[ao]s?|certinh[ao]|ok)\b/;
  const _PAR_ARTERIAL_RE = /(\d+)\s*(?:por|x|\/)\s*(\d+)/g;
  // "12 por 8" ou, em mmHg, "120 por 80": olho nenhum chega a 90.
  const _ehParArterial = (m, x, y) => (+x >= 9 && +x <= 25 && +y >= 4 && +y <= 14 && +x > +y) ||
    (+x >= 90 && +x <= 260 && +y >= 40 && +y <= 150 && +x > +y);

  const _FALA_ARTERIAL_RE = /\barterial|losartan|enalapril|captopril|anlodipin|atenolol|hidroclorotiazida|cardiolog|(?:remedio|comprimido)s?\s+(?:pra|para|de|da)\s+(?:a\s+)?press|hipertens[ao]\b/;
  const _numerosPio = trecho => (trecho.match(/\d+(?:[.,]\d+)?(?!\d|\s*olhos?\b)/g) || []).map(n => parseFloat(n.replace(',', '.')));

  /**
   * true quando alguma menção a "pressão" sustenta suspeita de glaucoma. A regra é
   * sustentar, salvo prova de que é arterial ou de que está tudo normal: há leitura
   * (até 21 ou "boa/normal") e, atravessando ponto e palavra desconhecida, não há
   * número de 22 a 80 nem palavra de alteração.
   */
  function _pressaoSustentaNervo(fala) {
    const texto = _algarismosPio(fala);
    const mencoes = [...texto.matchAll(/\bpress(?:ao|oes)\b/g)].map(m => m.index);
    return mencoes.some((ini, i) => {
      // Decisão do médico (2026-12-26): arterial e olho na mesma fala, por perto, nunca
      // retiram a suspeita. Separar qual das duas está alta errava frase comum.
      const vizinhanca = texto.slice(0, ini).split(/\s+/).slice(-15).join(' ') + ' ' +
        texto.slice(ini).split(/\s+/).slice(0, 20).join(' ');
      if (/\bolhos?\b|ocular|\bvistas?\b|\bpio\b/.test(vizinhanca) &&
          (_FALA_ARTERIAL_RE.test(vizinhanca) || [...vizinhanca.matchAll(_PAR_ARTERIAL_RE)].some(p => _ehParArterial(...p)))) return true;
      const bruto = texto.slice(ini, mencoes[i + 1]).split(/\s+/).slice(0, 40).join(' ');
      const antes = texto.slice(Math.max(0, ini - 60), ini);
      let trecho = bruto.replace(_NUMERO_DE_OUTRA_COISA_RE, ' ');
      const anterior = antes.replace(_NUMERO_DE_OUTRA_COISA_RE, ' ').split(/\s+/).slice(-8).join(' ');
      const altos = t => _numerosPio(t).some(v => v > 21 && v <= 80);

      const perto = antes.slice(-30) + bruto.slice(0, 60);
      const parProximo = [...(bruto.split(' ').slice(0, 7).join(' ')).matchAll(_PAR_ARTERIAL_RE)].some(p => _ehParArterial(...p)) ||
        [...(antes.match(/\d+\s*(?:por|x|\/)\s*\d+(?=\s+de\s+$)/g) || []).join(' ').matchAll(_PAR_ARTERIAL_RE)].some(p => _ehParArterial(...p));
      const remedioArterial = !/olho|vista|ocular|colirio|pinga|\bgotas?\b/.test(perto) &&
        (/losartan|enalapril|captopril|anlodipin|atenolol|hidroclorotiazida|cardiolog/.test(perto) ||
         /(?:remedio|comprimido)s?\s+(?:pra|para|de|da)\s+(?:a\s+)?$/.test(antes));
      if (parProximo || remedioArterial || /^press\w+\s+(?:\w+\s+)?arterial/.test(bruto)) {
        // Só arterial: não conta, mas um valor alto solto no trecho ainda pode ser do olho.
        return altos(trecho.replace(_PAR_ARTERIAL_RE, (...p) => (_ehParArterial(...p) ? ' ' : p[0])));
      }

      const leitura = _PIO_BOA_RE.test(trecho) || _numerosPio(trecho).some(v => v >= 5 && v <= 21);
      return !leitura || altos(trecho) || altos(anterior) ||
        _PIO_ALTERADA_RE.test(trecho) || _PIO_ALTERADA_RE.test(anterior);
    });
  }

  const _NERVO_AFIRMADO_RE = /nervo|papila|disco\s*[óo]ptic|macrodisc|escava[cç]|excava[cç]|glaucom|\bH40\d?\b|\bH47\d?\b/i;
  // Na fundoscopia, só sai o trecho de nervo que afirma DOENÇA; descrição normal fica.
  const _NERVO_DOENCA_RE = /altera[cç]|alterad|suspeit|sugestiv|aumentad|glaucom|assimetr|fora\s+do\s+padr|\bH40|0[,.][5-9]|escavad|p[aá]lid|edema|atrofi|entalhe|notch|hemorrag|macrodisc|megalopapil|tamanho|ampl[oa]|grande|pequen|reduzid/i;

  /**
   * Guard 5c: alteração de nervo óptico / suspeita de glaucoma sem que a consulta
   * tenha falado de nervo, papila, escavação, glaucoma ou pressão (log 2026-09-29).
   *
   * Causa-raiz: o prompt trazia, como "caso real", a fala literal "o nervo do olho
   * do senhor tá um pouquinho fora do padrão" e o modelo a citou como se fosse do
   * médico numa consulta de miopia. O exemplo foi reescrito; este guard é a rede
   * determinística contra o mesmo vazamento vindo de outra fonte.
   * Sem transcrição não faz nada.
   */
  function _guardNervoOpticoSemEvidencia(cloned, ctx, log) {
    if (!cloned.dados) return;
    const fala = _normalizeForGuard(ctx.transcribedText || '');
    // Colírio de glaucoma citado também é evidência; a lista deles é a do léxico.
    if (!fala || _NERVO_EVIDENCIA_RE.test(fala) || _discoSustentaNervo(fala) || _pressaoSustentaNervo(fala) ||
        _listasDoLexico().hipotensor.test(fala)) return;

    const d = cloned.dados;
    const alterados = [];
    const saiu = [];   // o que o médico precisa conferir, no aviso

    // Diagnóstico: cada linha é um CID — a linha de nervo/glaucoma sai inteira.
    if (d.diagnostico && _NERVO_AFIRMADO_RE.test(d.diagnostico)) {
      saiu.push(...String(d.diagnostico).split('\n')
        .filter(l => _NERVO_AFIRMADO_RE.test(l)).map(l => `"${l.trim()}"`));
      d.diagnostico = String(d.diagnostico).split('\n')
        .filter(l => l.trim() && !_NERVO_AFIRMADO_RE.test(l)).join('\n').trim();
      alterados.push('diagnostico');
    }

    // Fundoscopia: sai só o TRECHO que afirma doença de nervo. A descrição normal
    // ("escavação simétrica e fisiológica" do texto padrão) e os achados de retina
    // na mesma linha ficam (regressão D29, simulação 2026-11-08: o guard apagava a
    // fundoscopia normal inteira numa consulta de pterígio).
    if (d.fundoscopia && _NERVO_AFIRMADO_RE.test(d.fundoscopia)) {
      const antes = String(d.fundoscopia);
      const depois = antes.split('\n').map(linha => {
        const trechos = linha.split(/(,\s+|;\s*)/);
        const out = [];
        for (let i = 0; i < trechos.length; i += 2) {
          const t = trechos[i];
          if (_NERVO_AFIRMADO_RE.test(t) && _NERVO_DOENCA_RE.test(t)) continue;
          if (out.length) out.push(trechos[i - 1]);
          out.push(t);
        }
        return out.join('').replace(/^[\s,;]+|[\s,;]+$/g, '');
      }).filter(l => l.trim()).join('\n').trim();
      if (depois !== antes.trim()) {
        d.fundoscopia = depois || null;
        alterados.push('fundoscopia');
        saiu.push('o trecho do nervo óptico na fundoscopia');
      }
    }
    if (!alterados.length) return;
    _pushAviso(cloned, `Nervo óptico: retirei ${saiu.join(' e ')} — não ouvi nervo, glaucoma nem pressão do olho acima de 21. Confira.`);
    log.push(`Nervo óptico/glaucoma removido de ${alterados.join(', ')} — a consulta não falou de nervo, papila, escavação, glaucoma nem pressão`);
  }

  const _NERVO_ESTRUTURA_FALA_RE = /nervo|papila|disc[oa]\s*optic|macrodisc|escava[cç]|excava[cç]/;
  const _LADO_OU_ASSIMETRIA_FALA_RE = /\b(?:od|oe)\b|(?:olho|lado|nervo)\s+(?:direit[oa]|esquerd[oa])|\b(?:no|do|pro|para\s+o)\s+(?:direit[oa]|esquerd[oa])\b|\bdireit[oa]\s+(?:ta|esta|e|tem|com)\b|\besquerd[oa]\s+(?:ta|esta|e|tem|com)\b|assimetr|diferen[cç]a\s+entre\s+os\s+(?:dois\s+)?(?:olhos|nervos)|(?:so|apenas|somente)\s+(?:em\s+)?um(?:\s+dos)?\s+(?:olho|nervo)|um\s+(?:olho|nervo)\s+so/;
  const _FUNDO_UNILATERAL_RE = /descolamento\s+de\s+retina|hemorragia\s+v[íi]trea|nevo\s+de\s+coroide|membrana\s+epirretiniana|oclus[aã]o\s+(?:vascular|arterial|venosa|da\s+art[ée]ria|da\s+veia)|buraco\s+macular/i;

  /**
   * Guard: alteração no aspecto ou no tamanho do nervo óptico sem menção de
   * lateralidade (nem assimetria) assume ambos os olhos (AO) na fundoscopia
   * e no diagnóstico (regra do médico, 2026-12-11).
   */
  function _guardNervoSemLateralidadeAO(cloned, ctx, log) {
    if (!cloned.dados) return;
    const fala = _normalizeForGuard(ctx.transcribedText || '');
    if (!fala || !_NERVO_ESTRUTURA_FALA_RE.test(fala) || _LADO_OU_ASSIMETRIA_FALA_RE.test(fala)) return;
    // O modelo ouviu um olho só, ou ficou em dúvida com trecho: não assume os dois.
    if ((_lerLados(cloned.lados) || []).some(e => (_NERVO_ESTRUTURA_FALA_RE.test(e.achado) || /glaucom/.test(e.achado)) &&
        (/^O[DE]$/.test(e.lado) || (!e.clara && e.trecho)) && e.contexto === 'atual')) return;

    const d = cloned.dados;
    const alterados = [];

    if (
      typeof d.fundoscopia === 'string' &&
      /\[CONFIRMAR OLHO AFETADO\]/i.test(d.fundoscopia) &&
      _NERVO_AFIRMADO_RE.test(d.fundoscopia) &&
      !_FUNDO_UNILATERAL_RE.test(d.fundoscopia) &&
      !/(?:^|\n)\s*(?:\[[^\]]*\]\s*)?(?:OD|OE)\s*:/i.test(d.fundoscopia)
    ) {
      let limpo = d.fundoscopia
        .replace(/\[CONFIRMAR OLHO AFETADO\]\s*/gi, '')
        .replace(/^\s*FUNDOSCOPIA INDIRETA\s*:\s*/i, '')
        .replace(/^\s*AO\s*:\s*/i, '')
        .replace(/^\s*AO\s+/, '');
      const linhas = limpo.split('\n').map(l => l.trim()).filter(Boolean);
      if (linhas.length === 1) {
        const novoFundo = `FUNDOSCOPIA INDIRETA: AO ${linhas[0]}`;
        if (novoFundo !== d.fundoscopia) {
          d.fundoscopia = novoFundo;
          alterados.push('fundoscopia');
        }
      }
    }

    if (typeof d.diagnostico === 'string' && /-\s*confirmar\s+olho\b/i.test(d.diagnostico)) {
      const novoDiag = d.diagnostico
        .split('\n')
        .map((linha) => {
          if (_NERVO_AFIRMADO_RE.test(linha) && /\s*-\s*confirmar\s+olho\s*$/i.test(linha)) {
            const semMarcador = linha.replace(/\s*-\s*confirmar\s+olho\s*$/i, '').trim();
            return /\bAO\s*$/i.test(semMarcador) ? semMarcador : `${semMarcador} AO`;
          }
          return linha;
        })
        .join('\n');
      if (novoDiag !== d.diagnostico) {
        d.diagnostico = novoDiag;
        alterados.push('diagnostico');
      }
    }

    if (!alterados.length) return;
    _pushAviso(cloned, 'Nervo óptico/glaucoma: nenhum olho citado — escrevi AO. Confira.');
    log.push(`Alteração de aspecto/tamanho do nervo óptico sem lateralidade normalizada para AO em ${alterados.join(', ')}`);
  }

  /*
   * LADO DO OLHO (desenho aprovado pelo médico): quem ENTENDE o lado é o Gemini,
   * na mesma chamada que lê a consulta (campo `lados`). O código confere o trecho
   * contra a fala, preenche só o que falta e avisa. Lado escrito nunca é trocado.
   */
  const _CAMPOS_COM_LADO = ['queixa', 'queixa_principal', 'hda', 'retorno', 'antecedentes', 'antecedentes_oftalmologicos',
    'medicacoes_em_uso', 'biomicroscopia', 'fundoscopia', 'diagnostico', 'conduta', 'tratamento'];
  const _CAMPOS_NARRATIVOS = /^(?:queixa|queixa_principal|hda|retorno|antecedentes|antecedentes_oftalmologicos|medicacoes_em_uso)$/;
  const _CAMPOS_EXAME = /^(?:biomicroscopia|fundoscopia)$/;

  // [id, rótulo, no texto da ficha, na fala (inclui o nome leigo), AO dispensa pergunta]
  const _ACHADOS_LADO = [
    ['pterigio', 'Pterígio', /pterigio|\bh11\.?0\b/, /pterigi\w*|carne(?!\s+(?:de|vermelha)\b)|carnosidade|pelezinha/],
    ['pinguecula', 'Pinguécula', /pinguecula/, /pinguecula/],
    ['hemorragia_subconjuntival', 'Hemorragia subconjuntival', /hemorragia\s+subconjuntival|hiposfagma|\bh11\.?3\b/,
      /hemorragia|derrame|mancha\s+de\s+sangue|sangue|sangramento|sangr(?:ou|ando)|estourou|placa\s+vermelha|vasinho/],
    ['corpo_estranho', 'Corpo estranho', /corpo\s+estranho|\bt15/, /corpo\s+estranho|cisco|areia|farpa|caco|fagulha|limalha|ferro/],
    ['erosao_cornea', 'Lesão de córnea', /erosao|abrasao|arranh|lacera|\bs05\.?0/, /arranh\w+|ralad\w+|erosao/],
    ['ceratite', 'Ceratite/úlcera', /ceratite|ulcera|\bh16/, /ceratite|ulcera/],
    ['trauma', 'Trauma', /trauma|contus|hematoma|equimose|hifema|\bs05/, /pancada|bati\b|bateu|cotovelada|bolada|soco|machu\w+|trauma\w*/],
    ['conjuntivite', 'Conjuntivite', /conjuntivite|\bh10\.?\d/, /conjuntivite/, false],
    ['calazio', 'Calázio/terçol', /calazio|hordeolo|tercol|\bh00/, /calazio|hordeolo|tercol|caroc\w+|bolinha/],
    ['pseudofacia', 'Pseudofacia', /pseudofac|\blio\b|\bz96\.?1|lente\s+intra/, /operad\w+|operei|operou|cirurgia|lente/, true],
    ['catarata', 'Catarata', /catarata|facectomia|\bh2[56]/, /catarata\w*/, true],
    ['nervo', 'Nervo óptico/glaucoma', /glaucom|\bh4[07]|escavacao\s+(?:\w+\s+)?aumentad|escavad|disco\s+optico\s+(?:de\s+)?(?:tamanho\s+)?(?:aumentad|palid)/,
      /glaucom\w*|nervo|papila|escavac\w+/],
    ['retinopatia', 'Retinopatia', /retinopatia|\bh36/, /retinopatia|diabetes\s+no\s+olho/],
    ['descolamento', 'Descolamento de retina', /descolamento|rasgadura|rotura\s+de\s+retina|\bh33/, /descola\w+|rasg\w+\s+na\s+retina/],
    ['macula', 'Alteração de mácula', /degeneracao\s+macular|dmri|buraco\s+macular|membrana\s+epirretin|edema\s+macular|\bh35\.?3/, /macula\w*|membrana/],
    ['nevo', 'Nevo de coroide', /\bnevo\b/, /\bnevo\b|pinta/],
    ['vascular', 'Oclusão vascular', /oclusao|\bh34/, /oclusao|entupi\w+/],
    ['vitreo', 'Alteração do vítreo', /vitre(?!ctom)|\bh43/, /vitre\w+|mosca\w*|mosquinha\w*|floater/],
    ['uveite', 'Uveíte', /uveite|irite|iridociclite|\bh20/, /uveite|irite/],
    ['cornea', 'Alteração de córnea', /leucoma|ceratocone|opacidade\s+(?:de|da)\s+cornea|\bh1[78]/, /ceratocone|mancha\s+na\s+cornea/],
    ['palpebra', 'Alteração de pálpebra', /\bptose\b|ectropio|entropio|triquiase|dacriocist|\bh02|\bh04\.?[345]/, /ptose|palpebra\s+caida|cilio/],
    ['paralisia', 'Paralisia ocular', /paralisia|paresia|\bh49/, /paralisia|paresia/],
    ['estrabismo', 'Estrabismo', /estrabismo|esotropia|exotropia|\bh50/, /estrabismo|vesgo|torto/],
    ['blefarite', 'Blefarite', /blefarite|meibomit|\bh01\.?0/, /blefarite/, true],
    ['olho_seco', 'Olho seco', /olho\s+seco|\bh04\.?1/, /olho\s+seco|secura/, true]
  ].map(([id, rotulo, texto, fala, aoLivre]) => ({ id, rotulo, texto, fala, aoLivre: !!aoLivre }));

  // Achado que se pergunta mesmo sem lado e sem marcador: costuma ser de um olho
  // só. O valor é o recorte dentro do grupo (true = o grupo todo).
  const _LATERALIZAVEL = {
    pterigio: true, pinguecula: true, hemorragia_subconjuntival: true, corpo_estranho: true, erosao_cornea: true,
    ceratite: true, trauma: true, calazio: true, pseudofacia: true, descolamento: true, nevo: true, vascular: true,
    uveite: true, palpebra: true, paralisia: true, conjuntivite: /^(?!.*alergic)/,
    macula: /buraco|membrana/, cornea: /leucoma|opacidade|\bh17/, vitreo: /hemorragia/
  };
  // "sem corpo estranho" não é achado.
  const _ACHADO_NEGADO_RE = /\b(?:sem|ausencia\s+de|nao\s+ha|nega)\s[^,;.]*/g;
  const _MARCADOR_LADO_RE = /\[CONFIRMAR OLHO AFETADO\]|-?\s*\bconfirmar olho\b/i;
  const _LINHA_REFRATIVA_RE = /\bh52|miopia|hipermetropia|astigmat|presbiop|refracao|refrativ|oculos/;
  const _LINHA_NORMAL_RE = /olho\s+calmo|sem\s+alterac|fundo\s+normal|transparente|retina\s+aplicada|dentro\s+d[ao]\s+normal/;
  const _ANTECEDENTE_DATADO_RE = /\b(?:previ[ao]|ha\s|em\s+(?:19|20)\d\d|anos?|infancia|operad[oa]|passad[oa])\b/;

  const _LINHA_DE_UM_OLHO_RE = /^\s*(?:FUNDOSCOPIA INDIRETA\s*:\s*)?(?:\[[^\]]*\]\s*)?(?:OD|OE)\s*:/i;
  const _COMPARACAO_RE = /(?:\b(?:abaixo|acima)\s+d[oae]|\bem\s+rela[çc][ãa]o\s+(?:ao|a|à)|\bcomparad[oa]\s+(?:com|ao|a|à)(?:\s+[oa]\b)?|\b(?:pior|melhor|maior|menor)\s+(?:do\s+)?que(?:\s+[oa]\b)?|\b(?:mais|menos)\s+\S+\s+(?:do\s+)?que(?:\s+[oa]\b)?)\s+(?:(?:o|a)\s+)?(?:OD\b|OE\b|(?:olho\s+)?(?:direit|esquerd)[oa]\b|contralateral\b)/gi;

  /** Lados escritos num texto da ficha: 'OD' | 'OE' | 'AO' | null. */
  function _ladoEscrito(trecho) {
    // "OE: margem 2 mm abaixo do OD": o outro olho é só a comparação.
    if (_LINHA_DE_UM_OLHO_RE.test(trecho)) trecho = String(trecho).replace(_COMPARACAO_RE, ' ');
    const t = _normalizeForGuard(trecho);
    const siglas = String(trecho).match(/\b(?:OD|OE|AO)\b/g) || [];
    const od = siglas.includes('OD') || /\b(?:olho|olhinho)\s+direito\b|\bvista\s+direita\b/.test(t);
    const oe = siglas.includes('OE') || /\b(?:olho|olhinho)\s+esquerdo\b|\bvista\s+esquerda\b/.test(t);
    if (siglas.includes('AO') || (od && oe) || /\bambos\s+os\s+olhos\b|\bdois\s+olhos\b/.test(t)) return 'AO';
    return od ? 'OD' : (oe ? 'OE' : null);
  }

  /** Cada linha da ficha que fala de um achado, com o lado que ela traz. */
  function _itensComLado(dados) {
    const itens = [];
    for (const campo of _CAMPOS_COM_LADO) {
      if (typeof dados[campo] !== 'string') continue;
      for (const linha of dados[campo].split('\n')) {
        // Cabeçalho sozinho ("FUNDOSCOPIA INDIRETA:") não é linha de achado.
        if (!linha.trim() || /^\s*[^:]{0,40}:\s*$/.test(linha)) continue;
        const marcada = _MARCADOR_LADO_RE.test(linha);
        const narrativo = _CAMPOS_NARRATIVOS.test(campo);
        const vistos = new Set();
        // "carne no olho direito e terçol no olho esquerdo": cada achado com o seu lado.
        const doisNaLinha = (p) => {
          const pedacos = p.split(/[,;]|\se\s/);
          return pedacos.length > 1 && pedacos.every(x => /^(?:OD|OE)$/.test(_ladoEscrito(x)) &&
            _ACHADOS_LADO.some(a => a.texto.test(_normalizeForGuard(x)))) ? pedacos : [p];
        };
        const partes = !narrativo ? doisNaLinha(linha) : [].concat(...linha.split(/[.;](?!\d)/).map((p) => {
          const pedacos = p.split(/,|\se\s/);
          return _ladoEscrito(p) === 'AO' && pedacos.length > 1 && pedacos.every(x => /^(?:OD|OE)$/.test(_ladoEscrito(x))) ? pedacos : [p];
        }));
        for (const parte of partes) {
          const t = _normalizeForGuard(parte);
          if (!t.trim()) continue;
          const lado = _ladoEscrito(parte);
          const afirmado = t.replace(_ACHADO_NEGADO_RE, ' ');
          let achados = _ACHADOS_LADO.filter(a => a.texto.test(afirmado));
          // No pedaço separado vale o nome leigo ("carne").
          if (!achados.length && partes.length > 1) achados = _ACHADOS_LADO.filter(a => !a.aoLivre && a.id !== 'trauma' && a.fala.test(afirmado));
          // Pseudofacia manda sobre "facectomia/catarata" na mesma linha.
          if (/^antecedentes/.test(campo) && /cirurgia|operad|facectomia/.test(t)) {
            achados = achados.map(a => (a.id === 'catarata' ? _ACHADOS_LADO.find(x => x.id === 'pseudofacia') : a));
          }
          if (achados.some(a => a.id === 'erosao_cornea')) achados = achados.filter(a => a.id !== 'trauma');
          if (achados.some(a => a.id === 'pseudofacia')) achados = achados.filter(a => a.id !== 'catarata');
          // "Mãe com glaucoma no olho direito": achado sem pergunta, de parente, não se confere.
          if (narrativo && new RegExp(_TERCEIRO_RE.source).test(t) && achados.length &&
              achados.every(a => a.aoLivre || a.id === 'nervo' || a.id === 'retinopatia')) continue;
          if (/^antecedentes/.test(campo) && !achados.length && new RegExp(_TERCEIRO_RE.source).test(t)) continue;
          const datado = /^(?:antecedentes|medicacoes)/.test(campo) && _ANTECEDENTE_DATADO_RE.test(t);
          for (const a of achados) {
            // Sem lado e sem marcador só interessa onde o lado costuma ser escrito.
            const antigoSemLado = !lado && !marcada && /^antecedentes/.test(campo);
            if (!lado && !marcada && !antigoSemLado && !_CAMPOS_EXAME.test(campo) && campo !== 'diagnostico') continue;
            const id = datado || antigoSemLado ? `antecedente_${a.id}` : a.id;
            if (vistos.has(id)) continue;
            vistos.add(id);
            itens.push({ id, rotulo: datado || antigoSemLado ? `Antecedente: ${a.rotulo}` : a.rotulo, campo, linha, lado, marcada,
              aoLivre: a.aoLivre, soComEntrada: antigoSemLado,
              // AO que dispensa a fala: achados habitualmente bilaterais.
              bilateral: a.aoLivre || a.id === 'nervo' || a.id === 'retinopatia' || /alergic|senil/.test(t), passado: datado || antigoSemLado || a.id === 'pseudofacia', generico: null,
              lateral: !!_LATERALIZAVEL[a.id] && (_LATERALIZAVEL[a.id] === true || _LATERALIZAVEL[a.id].test(t)) &&
                (_CAMPOS_EXAME.test(campo) || campo === 'diagnostico') });
          }
          const soComEntrada = !lado && !marcada;
          if (achados.length || (soComEntrada && !_CAMPOS_EXAME.test(campo) && campo !== 'diagnostico') ||
              _LINHA_REFRATIVA_RE.test(t)) continue;
          if (_CAMPOS_EXAME.test(campo) && !marcada && _LINHA_NORMAL_RE.test(t)) continue;
          const palavras = t.replace(_MARCADOR_LADO_RE, ' ').replace(/\[[^\]]*\]|\bh\d\d\.?\d?\b|\b(?:od|oe|ao)\b|\b(?:olhos?|olhinho|vista|direit[oa]|esquerd[oa]|ambos)\b/g, ' ')
            .match(/[a-z]{4,}/g) || ['achado'];
          const generico = narrativo ? 'queixa' : (/^(?:conduta|tratamento)$/.test(campo) ? 'remedio' : 'linha');
          const id = generico === 'queixa' ? (datado ? 'antecedente' : 'queixa') : `${generico}_${palavras[0]}`;
          const rotulo = generico === 'queixa' ? (datado ? 'Antecedente' : 'Queixa')
            : parte.replace(_MARCADOR_LADO_RE, '').replace(/\[[^\]]*\]|\b[A-Z]\d\d\.?\d?\s*-\s*|\b(?:OD|OE|AO)\b:?/g, '').trim().slice(0, 50);
          itens.push({ id, rotulo, campo, linha, lado, marcada, aoLivre: false, bilateral: true, passado: datado,
            generico: datado ? null : generico, soComEntrada });
        }
      }
    }
    return itens;
  }

  /**
   * Junta por achado. Queixa e remédio sem achado próprio acompanham o único
   * achado unilateral da consulta — é o mesmo olho.
   */
  function _agruparPorAchado(itens) {
    const grupos = new Map();
    const por = (i, id) => {
      if (!grupos.has(id)) grupos.set(id, { id, rotulo: i.rotulo, aoLivre: i.aoLivre, bilateral: i.bilateral, passado: i.passado, itens: [] });
      grupos.get(id).itens.push(i);
    };
    itens.filter(i => !i.generico || i.soComEntrada).forEach(i => por(i, i.id));
    const principais = [...grupos.values()].filter(g => !g.passado && !g.aoLivre && !g.itens[0].soComEntrada);
    for (const i of itens.filter(x => x.generico && !x.soComEntrada)) {
      const alvo = principais.length === 1 ? principais[0] : null;
      const ladoAlvo = alvo && alvo.itens.map(x => x.lado).find(Boolean);
      // Remédio com o lado oposto ao do achado pode ser de outra coisa: fica à parte.
      if (alvo && (i.generico !== 'remedio' || i.marcada || !i.lado || i.lado === ladoAlvo)) alvo.itens.push(i);
      else por(i, i.id);
    }
    return [...grupos.values()];
  }

  // "direito" solto é quase sempre advérbio: só conta preso a olho, artigo ou lado.
  const _LADO_DITO_RE = /\b(?:od|oe)\b|(?:^\W*|\b(?:olho|olhinho|vista|face|rosto|palpebra|lado|o|a|no|na|do|da|pro|pra)\s+)direit[oa]\b|\besquerd[oa]\b/g;
  const _AMBOS_DITO_RE = /\b(?:ambos|bilateral|(?:dois|duas)\s+(?:olhos|vistas)|n[oa]s\s+(?:dois|duas))\b/;

  /** Lados citados num texto já normalizado: subconjunto de ['OD','OE','AO']. */
  function _ladosCitados(texto) {
    const lados = new Set((texto.match(_LADO_DITO_RE) || []).map(m => (/od$|direit/.test(m) ? 'OD' : 'OE')));
    if (_AMBOS_DITO_RE.test(texto)) lados.add('AO');
    return [...lados];
  }

  /** Um lado só para o conjunto: 'OD' | 'OE' | 'AO' | null (nenhum). */
  function _juntarLados(lados) {
    const s = new Set(lados.filter(Boolean));
    if (s.has('AO') || (s.has('OD') && s.has('OE'))) return 'AO';
    return s.has('OD') ? 'OD' : (s.has('OE') ? 'OE' : null);
  }

  const _palavrasDe = texto => [...texto.matchAll(/[a-z0-9]+/g)];

  /**
   * Acha a citação do modelo na fala, sem ligar para pontuação, acento e caixa.
   * Aceita quase todas as palavras em sequência (o modelo lê o texto com nomes de
   * remédio corrigidos), mas os lados e o número de "não" têm de ser os mesmos.
   * @returns {{ini:number, fim:number}|null} posição na fala normalizada
   */
  function _acharTrecho(fala, trecho) {
    const t = _palavrasDe(_normalizeForGuard(trecho)).map(m => m[0]);
    const f = _palavrasDe(fala);
    const n = t.length;
    if (!n) return null;
    const corte = (i, j) => ({ ini: f[i].index, fim: f[j].index + f[j][0].length });
    for (let i = 0; i + n <= f.length; i++) {
      if (t.every((p, k) => f[i + k][0] === p)) return corte(i, i + n - 1);
    }
    if (n < 5) return null;
    const minimo = Math.ceil(n * 0.85);
    const assinatura = ps => `${_ladosCitados(ps.join(' ')).sort()}|${ps.filter(p => p === 'nao').length}`;
    const esperado = assinatura(t);
    const noTrecho = new Set(t);
    for (let i = 0; i < f.length; i++) {
      if (!noTrecho.has(f[i][0])) continue;
      for (let tam = n - 1; tam <= n + 2; tam++) {
        const janela = f.slice(i, i + tam).map(m => m[0]);
        if (janela.filter(p => noTrecho.has(p)).length < minimo || assinatura(janela) !== esperado) continue;
        // Maior subsequência comum: as palavras na mesma ordem.
        let linha = new Array(janela.length + 1).fill(0);
        for (const p of t) {
          const nova = [0];
          janela.forEach((q, k) => nova.push(p === q ? linha[k] + 1 : Math.max(nova[k], linha[k + 1])));
          linha = nova;
        }
        if (linha[janela.length] >= minimo) return corte(i, i + janela.length - 1);
      }
    }
    return null;
  }

  /** `lados` da resposta do modelo. null = ausente ou em formato que não é lista. */
  function _lerLados(lados) {
    if (!Array.isArray(lados)) return null;
    return lados.filter(e => e && typeof e === 'object').map((e) => {
      const lado = String(e.lado || '').trim().toUpperCase();
      const campos = (Array.isArray(e.campos) ? e.campos : []).map(c => String(c).replace(/^dados\./, ''));
      let contexto = String(e.contexto || 'atual');
      // Só campos de antecedente: é história, mesmo sem o atributo.
      if (contexto === 'atual' && campos.length && campos.every(c => /^antecedentes/.test(c))) contexto = 'antecedente';
      return {
        achado: _normalizeForGuard(String(e.achado || '')), campos, contexto,
        // Para COMPLETAR, o contexto tem de vir escrito pelo modelo (ausente não serve).
        declarado: e.contexto === contexto,
        lado: /^(?:OD|OE|AO)$/.test(lado) ? lado : null,
        // Contexto desconhecido não prova nada.
        clara: e.certeza === 'clara' && (contexto === 'atual' || contexto === 'antecedente'),
        trecho: typeof e.trecho === 'string' ? e.trecho : ''
      };
    }).filter(e => e.contexto !== 'outra_pessoa');
  }

  /** Confere uma entrada: o trecho existe e traz o lado informado? */
  function _conferirEntrada(e, fala) {
    const onde = _acharTrecho(fala, e.trecho);
    const citados = onde ? _ladosCitados(_normalizeForGuard(e.trecho)) : [];
    const provado = e.clara && !!e.lado && citados.length > 0;
    // Trecho com os DOIS lados não diz qual é o do achado: não sustenta lado único.
    const doisLados = citados.includes('OD') && citados.includes('OE');
    const fraca = provado && doisLados && e.lado !== 'AO';
    if (onde) onde.citado = true;
    return Object.assign({}, e, { onde, fraca, citou: citados.length > 0, ok: provado && !fraca && _juntarLados(citados) === e.lado });
  }

  const _mesmoTrecho = e => _palavrasDe(_normalizeForGuard(e.trecho)).map(m => m[0]).join(' ');

  /** Dois achados com o mesmo trecho, e ele nomeia o outro: não prova o lado deste. */
  function _trechoDeOutro(e, g, grupos, entradas) {
    const t = _mesmoTrecho(e);
    if (!t || !entradas.some(o => o.achado !== e.achado && _mesmoTrecho(o) === t)) return false;
    const nomeados = _ACHADOS_LADO.filter(a => a.fala.test(t) || a.texto.test(t)).map(a => a.id);
    const id = x => x.id.replace(/^antecedente_/, '');
    return !nomeados.includes(id(g)) && grupos.some(o => id(o) !== id(g) && nomeados.includes(id(o)));
  }

  // "não enxergo do olho direito" é queixa, não negação do lado.
  const _NEGACAO_ANTES_RE = /\b(?:nao|nem|nunca)\b(?!\s+(?:(?:estou|to|esta)\s+)?(?:enxerg|vej|consig))/;
  const _NEGACAO_DEPOIS_RE = /^[\s,]*(?:nao|nem)\b(?=\s*(?:$|[.,;!?]|e\b|foi\b|no\b|na\b))/;
  const _CORRECAO_RE = /\b(?:minto|desculp\w*|falei\s+errado|alias|quer\s+dizer|me\s+enganei|corrigindo|ou\s+melhor|mentira)\b/;
  /** Todas as posições do trecho na fala (a aproximada, só a primeira). */
  function _ocorrencias(fala, trecho) {
    const t = _palavrasDe(_normalizeForGuard(trecho)).map(m => m[0]);
    const f = _palavrasDe(fala);
    const exatas = [];
    for (let i = 0; t.length && i + t.length <= f.length; i++) {
      if (!t.every((p, k) => f[i + k][0] === p)) continue;
      const u = f[i + t.length - 1];
      exatas.push({ ini: f[i].index, fim: u.index + u[0].length });
    }
    const aproximada = exatas.length ? null : _acharTrecho(fala, trecho);
    return aproximada ? [aproximada] : exatas;
  }

  /** O trecho está na fala sem negação nem correção coladas. */
  function _semNegacao(e, fala) {
    const onde = _ocorrencias(fala, e.trecho);
    return onde.length > 0 && onde.every((o) => {
      const seg = fala.slice(o.ini, o.fim);
      const lado = [...seg.matchAll(new RegExp(_LADO_DITO_RE.source, 'g'))][0];
      const pos = o.ini + (lado ? lado.index + Math.max(0, lado[0].search(/direit|esquerd|od$|oe$/)) : 0);
      const antes = fala.slice(0, pos).split(/[.!?\n]/).pop().split(/\W+/).filter(Boolean).slice(-4).join(' ');
      const colado = fala.slice(0, o.ini).split(/[.!?\n]/).pop().split(/\W+/).filter(Boolean).slice(-3).join(' ');
      const depois = fala.slice(o.fim);
      const logoDepois = (depois.match(/^(?:\W*\w+){0,6}/) || [''])[0];
      return !(_NEGACAO_ANTES_RE.test(antes) || _NEGACAO_ANTES_RE.test(colado) || _NEGACAO_DEPOIS_RE.test(depois) || _CORRECAO_RE.test(`${seg}${logoDepois}`));
    });
  }

  /** O trecho fala de outro achado (causa como pancada e a cirurgia não contam)? */
  const _nomeiaOutro = (e, id) => _ACHADOS_LADO.some(a => a.id !== id && a.id !== 'pseudofacia' && a.id !== 'trauma' &&
    (a.texto.test(_mesmoTrecho(e)) || a.fala.test(_mesmoTrecho(e))));

  // O outro olho citado em QUALQUER forma, de quem for. "não sei direito" é advérbio.
  const _OUTRO_OLHO_RE = {
    OD: /\besquerd[oa]\b|\boe\b/,
    OE: /(?<!\b(?:sei|lembro|vejo|ver|enxergo|enxergar|consigo|ouvi|entendi|dormi|durmo|explicar)\s)\bdireit[oa]\b|\bod\b/
  };
  const _DOIS_OLHOS_RE = /\bambos\b|\bbilateral\w*|\b(?:os|nos|dos|as|nas|das)\s+(?:dois|duas)\b|\b(?:dois|duas)\s+(?:olhos|vistas)\b/;
  const _OUTRO_RE = /\boutr[oa]\s+(?:olho|olhinho|vista|lado|palpebra)\b|\b(?:o|a|no|na|do|da)\s+outr[oa]\b|\b[oa]\s+de\s+la\b/;

  /**
   * Achado de exame: o lado ausente só é completado se TUDO valer (regra única,
   * médico 2026-12-29). Devolve o lado ou null; qualquer outra coisa é pergunta.
   */
  function _ladoComProva(g, entradas, fala) {
    if (entradas.length !== 1) return null;
    const e = entradas[0];
    const trecho = _mesmoTrecho(e);
    const achado = _ACHADOS_LADO.find(a => a.id === g.id);
    if (!e.clara || !e.declarado || e.contexto !== 'atual' || !e.lado || !achado || !trecho) return null;
    const literal = ` ${_palavrasDe(fala).map(m => m[0]).join(' ')} `.includes(` ${trecho} `);
    if (!literal || !(achado.texto.test(trecho) || achado.fala.test(trecho)) || !_semNegacao(e, fala)) return null;
    if (_nomeiaOutro(e, g.id)) return null;
    if (e.lado === 'AO') return _DOIS_OLHOS_RE.test(trecho) ? 'AO' : null;
    const citado = _juntarLados(_ladosCitados(_normalizeForGuard(e.trecho)));
    return citado === e.lado && !_OUTRO_OLHO_RE[e.lado].test(fala) && !_DOIS_OLHOS_RE.test(fala) &&
      !_OUTRO_RE.test(fala) ? e.lado : null;
  }

  /** Achados do dicionário que o nome dado pelo modelo designa. */
  function _idsDoNome(nome) {
    let achados = _ACHADOS_LADO.filter(a => a.texto.test(nome));
    if (!achados.length) achados = _ACHADOS_LADO.filter(a => a.fala.test(nome));
    return achados.map(a => a.id);
  }

  const _NOME_GENERICO_RE = /^(?:olhos?|direit[oa]|esquerd[oa]|lado|cirurgia|exame|queixa|achado|alteracao|lesao|colirio)$/;
  const _soAntecedente = e => e.contexto === 'antecedente';

  function _falaDoItem(e, item) {
    const id = item.id.replace(/^antecedente_/, '');
    const ids = _idsDoNome(e.achado);
    if (ids.includes(id) || (id === 'pseudofacia' && ids.includes('catarata'))) return true;
    const linha = _normalizeForGuard(item.linha);
    return (e.achado.match(/[a-z]{4,}/g) || []).some(p => !_NOME_GENERICO_RE.test(p) && linha.includes(p));
  }

  /** Entradas de `lados` que valem para um achado da ficha. */
  function _entradasDoAchado(g, entradas) {
    let dele = entradas.filter(e => g.itens.some(i => _falaDoItem(e, i)));
    // Queixa sem nome de achado: vale a entrada que o modelo ligou àquele campo.
    if (!dele.length && /^(?:queixa|antecedente)$/.test(g.id)) {
      dele = entradas.filter(e => g.itens.some(i => e.campos.includes(i.campo)));
    }
    // Antecedente nunca completa nem confirma diagnóstico, exame ou conduta de hoje.
    const antigas = dele.filter(_soAntecedente), atuais = dele.filter(e => !_soAntecedente(e));
    if (g.itens.every(i => /^antecedentes/.test(i.campo)) || /^antecedente/.test(g.id)) {
      // Linha sem lado só se completa com entrada de antecedente.
      return antigas.length || g.itens.every(i => i.soComEntrada) ? antigas : atuais;
    }
    if (g.itens.every(i => _CAMPOS_NARRATIVOS.test(i.campo))) return atuais.length ? atuais : antigas;
    return atuais;
  }

  const _DE_PARENTE_RE = new RegExp(`${_TERCEIRO_RE.source}(?:(?!\\b(?:eu|mas)\\b)[^.,;!?\\n])*`, 'g');
  const _ladosDe = ms => [...new Set(ms.map(m => m.lado))];
  const _oposto = l => (l === 'OD' ? 'OE' : 'OD');

  /**
   * Função pura: perguntas de lado, uma por achado. Não altera `dados`.
   * `resolvidos`: ids que o médico já respondeu (o id vem do achado, não do lado
   * nem da ordem), para a pergunta não voltar. `lados`: o campo da resposta do modelo.
   * @returns {Array<{id, achado, campos:Array<{campo,linha,ladoEscrito}>,
   *   motivo:'sem_lado'|'fala_oposta'|'fala_dois'|'fala_nao_cita'|'campos_divergem',
   *   sugestao:'OD'|'OE'|'AO'|null, trecho:string|null}>}
   */
  /** Perguntas e preenchimentos de lado. Item com `completar` = preencher sem clique. */
  /**
   * O lado desta linha pode divergir do achado? Diagnóstico e exame sempre. Queixa e
   * história não, se citam os dois lados ou outro achado. Conduta/tratamento só se a
   * linha nomeia o próprio achado, com um lado só.
   */
  function _contaLado(i, id) {
    if (i.campo === 'diagnostico' || _CAMPOS_EXAME.test(i.campo)) return true;
    const proprio = id.replace(/^antecedente_|_cirurgia$/g, '');
    const t = _normalizeForGuard(i.linha);
    if (_ladoEscrito(i.linha) === 'AO' || _ACHADOS_LADO.some(a => a.id !== proprio && a.id !== 'pseudofacia' && a.texto.test(t))) return false;
    return !/^(?:conduta|tratamento)$/.test(i.campo) || _ACHADOS_LADO.some(a => a.id === proprio && (a.texto.test(t) || a.fala.test(t)));
  }

  function _analisarLados(dados, transcricao, resolvidos, lados, ver) {
    if (!dados || typeof dados !== 'object') return [];
    const original = String(transcricao || '');
    const fala = _normalizeForGuard(original);
    const entradas = _lerLados(lados);
    const perguntas = [];
    const respondidos = new Set(resolvidos || []);
    const itens = _itensComLado(dados);
    // Cirurgia antiga de um olho e o mesmo achado hoje no outro: duas coisas, não uma.
    for (const i of itens) {
      if (!entradas || !/^antecedentes/.test(i.campo) || /^antecedente/.test(i.id)) continue;
      if (entradas.some(e => _soAntecedente(e) && _falaDoItem(e, i))) {
        Object.assign(i, { id: `antecedente_${i.id}`, rotulo: `Antecedente: ${i.rotulo}`, passado: true, generico: null });
      }
    }

    const grupos = _agruparPorAchado(itens);
    for (const g of grupos) {
      if (respondidos.has(g.id)) continue;
      let dele = entradas ? _entradasDoAchado(g, entradas).map((e) => {
        const c = _conferirEntrada(e, fala);
        return _trechoDeOutro(e, g, grupos, entradas) ? Object.assign(c, { ok: false, fraca: false }) : c;
      }) : [];
      const soComEntrada = g.itens.every(i => i.soComEntrada);
      if (soComEntrada && !dele.length) continue;

      const marcada = g.itens.some(i => i.marcada);
      // Diagnóstico AO com "operar primeiro o direito" não é divergência.
      const daCirurgia = e => e.campos.length > 0 && e.campos.every(c => /^(?:conduta|tratamento)$/.test(c));
      const temAO = g.itens.some(i => i.lado === 'AO') || dele.some(e => e.ok && e.lado === 'AO' && !daCirurgia(e));
      const plano = i => temAO && i.campo === 'conduta' && /^(?:OD|OE)$/.test(i.lado) &&
        /\b(?:operar|facectomia|cirurgia|exerese|primeiro)\b/.test(_normalizeForGuard(i.linha));
      if (temAO) {
        // ... mas se o modelo ouviu mandar operar o OUTRO olho, pergunta só a conduta.
        const daConduta = dele.filter(e => daCirurgia(e) && e.lado !== 'AO');
        const doPlano = daConduta.filter(e => e.ok);
        const trocado = g.itens.filter(i => plano(i) && _contaLado(i, g.id) && doPlano.length && doPlano.every(e => e.lado !== i.lado));
        if (trocado.length && !respondidos.has(`${g.id}_cirurgia`)) {
          perguntas.push(_perguntaDeLado({ id: `${g.id}_cirurgia`, rotulo: `${g.rotulo}: cirurgia`, itens: trocado },
            'fala_oposta', doPlano[0].lado, doPlano[0].onde, original, fala));
        }
        dele = dele.filter(e => !daConduta.includes(e));
      }

      // Lado por campo: linhas OD e OE no mesmo campo somam AO.
      const porCampo = new Map();
      for (const i of g.itens) {
        if (!i.lado || i.marcada || plano(i) || !_contaLado(i, g.id)) continue;
        porCampo.set(i.campo, _juntarLados([porCampo.get(i.campo), i.lado]));
      }
      const escritos = [...new Set(porCampo.values())];
      const divergem = escritos.length > 1;
      // Achado de um olho só, sem lado em campo nenhum dele (queixa não conta).
      const semLado = !marcada && g.itens.some(i => i.lateral) && !g.itens.some(i => !i.generico && i.lado);
      const vazios = g.itens.some(i => (!i.generico || i.soComEntrada) && !i.lado && !i.marcada &&
        (i.campo === 'diagnostico' || _CAMPOS_EXAME.test(i.campo) || i.soComEntrada));
      if (ver) ver({ g, dele, escritos, marcada, semLado, vazios, usados: g.itens.filter(i => !plano(i)) });
      if (!fala && !marcada) continue;

      const base = marcada || semLado ? 'sem_lado' : (divergem ? 'campos_divergem' : null);
      let motivo = base, sugestao = null, completar = null, onde = null;
      const prova = _doExame(g) ? _ladoComProva(g, dele, fala) : null;
      if (dele.length) {
        onde = (dele.find(e => e.onde) || {}).onde || null;
        const informados = [...new Set(dele.map(e => e.lado).filter(Boolean))];
        // Entradas que se contradizem são dúvida, nunca "AO" por soma.
        const conflito = informados.length > 1;
        const L = informados[0];
        if (conflito || !dele.every(e => e.ok || e.fraca)) {
          // Nada escrito nem a escrever (catarata senil sem lado): não pergunta.
          if (!marcada && !semLado && !escritos.length) continue;
          // AO habitual só se discute quando a fala citada aponta um lado.
          if (!base && escritos[0] === 'AO' && g.bilateral && !dele.some(e => e.citou)) continue;
          motivo = base || 'fala_nao_cita';
        } else if (dele.some(e => e.fraca)) {
          // Lado já escrito igual ao informado: não incomoda. Qualquer outra coisa pergunta.
          if (!base && !vazios && escritos.length && escritos.every(w => w === L)) continue;
          motivo = base || 'fala_dois';
        } else if (escritos.some(w => w !== L)) {
          motivo = divergem ? 'campos_divergem' : 'fala_oposta';
          sugestao = L;
        } else if (marcada || semLado || vazios) {
          // Algum campo (mesmo marcado) já traz outro lado: nunca trocar sozinho.
          const outroEscrito = !g.itens.every(i => plano(i) || !_contaLado(i, g.id) || [null, L].includes(_ladoEscrito(i.linha)));
          if (!outroEscrito && prova === L) completar = L;
          else {
            motivo = 'sem_lado';
            sugestao = outroEscrito || dele.every(e => _semNegacao(e, fala) && !_nomeiaOutro(e, g.id.replace(/^antecedente_/, ''))) ? L : null;
          }
        } else continue;
      } else if (!base) {
        // Sem entrada do modelo: só a citação literal do mesmo lado cala.
        let F = _juntarLados(_ladosCitados(fala));
        // Lado dito de parente não é um segundo lado da fala.
        if (F === 'AO') F = _juntarLados(_ladosCitados(fala.replace(_DE_PARENTE_RE, ' '))) || F;
        const W = escritos[0];
        if (!W || F === W) continue;
        // Sem `lados`, achado de um olho só com nenhum olho ou com os dois ditos na fala:
        // não há leitura confiável.
        const deUmOlho = g.itens.some(i => _LATERALIZAVEL[i.id.replace('antecedente_', '')]);
        if (!entradas) { if (W === 'AO' || ((!F || F === 'AO') && !deUmOlho)) continue; }
        else if (W === 'AO' && g.bilateral) continue;
        motivo = !F ? 'fala_nao_cita' : (F === 'AO' ? 'fala_dois' : 'fala_oposta');
      }

      if (!onde) {
        const m = fala.match(new RegExp(_LADO_DITO_RE.source));
        onde = m && !dele.length ? { ini: m.index, fim: m.index + m[0].length } : null;
      }
      const p = _perguntaDeLado(g, completar ? 'sem_lado' : motivo, sugestao, onde, original, fala);
      perguntas.push(completar ? Object.assign(p, { completar }) : p);
    }
    return perguntas;
  }

  /** O trecho citado, literal; senão a vizinhança em palavras inteiras, com "…" no corte. */
  function _recorte(onde, original, fala) {
    const base = original.length === fala.length ? original : fala;
    if (onde.citado) return base.slice(onde.ini, onde.fim).trim();
    let ini = Math.max(0, onde.ini - 40), fim = Math.min(base.length, onde.fim + 40);
    while (ini > 0 && /\S/.test(base[ini - 1])) ini--;
    while (fim < base.length && /\S/.test(base[fim])) fim++;
    return `${ini > 0 ? '… ' : ''}${base.slice(ini, fim).trim()}${fim < base.length ? ' …' : ''}`;
  }

  function _perguntaDeLado(g, motivo, sugestao, onde, original, fala) {
    let trecho = null;
    if (onde) trecho = _recorte(onde, original, fala);
    return { id: g.id, achado: g.rotulo,
      campos: g.itens.map(i => ({ campo: i.campo, linha: i.linha, ladoEscrito: i.marcada && !_ladoEscrito(i.linha) ? null : i.lado })),
      motivo, sugestao, trecho };
  }

  /*
   * Dois grupos (decisão do médico, 2026-12-29):
   *  A) alteração específica de exame (achado de um olho só, no exame ou no diagnóstico):
   *     o lado se confirma. Sem prova completa o texto fica como está e vira pergunta.
   *  B) todo o resto, incluindo lente/pseudofacia: segue o modelo; sem olho nenhum
   *     na fala, AO (nunca na lente); só aviso.
   */
  const _doExame = g => !/pseudofacia/.test(g.id) && g.itens.some(i => i.lateral);

  // "fundo de olho", "olho seco" e afins não apontam um olho.
  const _OLHO_DE_EXPRESSAO_RE = /\b(?:fundo\s+d[eo]\s+olhos?|olhos?\s+secos?|pressao\s+d[oe]s?\s+olhos?|(?:exame|medico|doutor)\s+d[eo]\s+olhos?)\b/g;

  /** A fala sem o que se disse do olho de parente ("meu filho bateu no MEU olho" fica). */
  const _semParente = fala => fala.replace(_DE_PARENTE_RE, t => (/\b(?:meu|minha)\s+(?:olho|olhinho|vista)\b/.test(t) ? t : ' '));

  /** Algum olho do paciente foi mencionado, com ou sem lado ("nesse olho", "no outro")? */
  function _mencionaOlho(fala) {
    const f = _semParente(fala).replace(_OLHO_DE_EXPRESSAO_RE, ' ');
    return _ladosCitados(f).length > 0 || _LADO_OU_ASSIMETRIA_FALA_RE.test(f) || /\b(?:olho|olhinho)\b|\b(?:no|do)\s+outro\b|\bnesse\s+aqui\b/.test(f);
  }

  /** Linhas sem lado de queixa/conduta/tratamento que falam do mesmo achado: vão na mesma pergunta. */
  function _outrasLinhas(dados, g) {
    const a = _ACHADOS_LADO.find(x => x.id === g.id);
    const campos = [];
    if (!a) return campos;
    for (const campo of ['queixa', 'queixa_principal', 'conduta', 'tratamento']) {
      if (typeof dados[campo] !== 'string') continue;
      for (const linha of dados[campo].split('\n')) {
        const t = _normalizeForGuard(linha).replace(_ACHADO_NEGADO_RE, ' ');
        if (_ladoEscrito(linha) || g.itens.some(i => i.campo === campo && i.linha === linha) ||
            new RegExp(_TERCEIRO_RE.source).test(t) || !(a.texto.test(t) || a.fala.test(t))) continue;
        campos.push({ campo, linha, ladoEscrito: null });
      }
    }
    return campos;
  }

  /**
   * As entradas do PRÓPRIO achado: pelo nome. Numa linha com dois achados, o outro não
   * entra. Nome fora do dicionário vale pela linha.
   */
  function _entradasProprias(dele, id, itens) {
    const proprio = id.replace(/^antecedente_/, '');
    const porNome = dele.filter(e => _idsDoNome(e.achado).includes(proprio));
    return porNome.length ? porNome : dele.filter(e => !_idsDoNome(e.achado).length && itens.some(i => _falaDoItem(e, i)));
  }

  /**
   * Conduta/tratamento que o modelo ligou ao achado (`campos` da entrada clara) e que
   * só traz o lado OPOSTO: devolve essas linhas. Linha de outro achado com entrada
   * própria naquele lado não conta.
   */
  function _condutaNoOlhoOposto(dados, id, dele, usados, entradas) {
    const noProprio = usados.filter(i => i.campo === 'diagnostico' || _CAMPOS_EXAME.test(i.campo));
    const minhas = _entradasProprias(dele, id, noProprio).filter(e => e.clara && e.onde && /^O[DE]$/.test(e.lado));
    const lados = [...new Set(minhas.map(e => e.lado))];
    if (lados.length !== 1) return [];
    const campos = [];
    for (const campo of ['conduta', 'tratamento']) {
      if (typeof dados[campo] !== 'string') continue;
      const ligado = minhas.some(e => e.campos.includes(campo));
      // Sem o campo em `campos`, só vale a linha que nomeia este achado e nenhum outro.
      const nomeia = (linha) => {
        const t = _normalizeForGuard(linha);
        const ids = _ACHADOS_LADO.filter(a => a.id !== 'pseudofacia' && a.id !== 'trauma' && (a.texto.test(t) || a.fala.test(t))).map(a => a.id);
        return ids.length === 1 && ids[0] === id;
      };
      const comLado = dados[campo].split('\n').map(linha => ({ campo, linha, ladoEscrito: _ladoEscrito(linha) }))
        .filter(c => c.ladoEscrito && (ligado || nomeia(c.linha)) && !(entradas || []).some(o => !minhas.some(m => m.achado === o.achado) &&
          o.lado === c.ladoEscrito && _falaDoItem(o, { id, linha: c.linha })));
      if (comLado.length && comLado.every(c => c.ladoEscrito === _oposto(lados[0]))) campos.push(...comLado);
    }
    return campos;
  }

  /** Perguntas do grupo A. Item com `completar` = o motor preenche sozinho. */
  function _perguntasDoExame(dados, transcricao, resolvidos, lados) {
    const original = String(transcricao || '');
    const fala = _normalizeForGuard(original);
    const falado = _juntarLados(_ladosCitados(_semParente(fala)));
    const entradas = _lerLados(lados);
    const achados = [];
    const feitas = _analisarLados(dados, transcricao, resolvidos, lados, a => achados.push(a));
    const saida = [];
    for (const { g, dele, escritos, usados, marcada, semLado, vazios } of achados) {
      if (!_doExame(g)) continue;
      let p = feitas.find(x => x.id === g.id);
      // Lado já escrito e nada faltando: vale a entrada do modelo (decisão do médico,
      // 2026-12-29). Clara, com trecho que existe e o mesmo lado do diagnóstico e do
      // exame: silêncio. Não se reconfere o conteúdo do trecho.
      const noExame = e => e.campos.some(c => c === 'diagnostico' || _CAMPOS_EXAME.test(c));
      const porCampo = new Map();
      for (const i of usados) {
        const w = (i.campo === 'diagnostico' || _CAMPOS_EXAME.test(i.campo)) && !i.marcada && i.lado;
        if (w) porCampo.set(i.campo, _juntarLados([porCampo.get(i.campo), w]));
      }
      const noProntuario = [...new Set(porCampo.values())];
      if (fala && noProntuario.length && !marcada && !semLado && !vazios) {
        // Só as entradas do próprio achado (a conduta com dois achados traz a do outro).
        const noProprio = usados.filter(i => i.campo === 'diagnostico' || _CAMPOS_EXAME.test(i.campo));
        const proprias = _entradasProprias(dele, g.id, noProprio).filter(noExame);
        const juizes = proprias.length ? proprias : dele;
        const provado = juizes.length
          ? juizes.every(e => e.clara && e.onde && noProntuario.every(w => w === e.lado))
          : noProntuario.every(w => w === falado);
        if (provado) p = undefined;
        // Sem entrada do modelo, a pergunta já montada tem o motivo mais preciso.
        else if (juizes.length || !p) {
          const informados = [...new Set(juizes.map(e => e.lado).filter(Boolean))];
          const L = entradas && informados.length === 1 && juizes.every(e => e.clara && e.onde) ? informados[0] : null;
          const oposto = L && noProntuario.some(w => w !== L);
          const citado = juizes.find(e => e.onde);
          const solto = fala.match(new RegExp(_LADO_DITO_RE.source));
          const onde = citado ? citado.onde : (solto && { ini: solto.index, fim: solto.index + solto[0].length });
          p = _perguntaDeLado({ id: g.id, rotulo: g.rotulo, itens: usados },
            noProntuario.length > 1 ? 'campos_divergem' : (oposto ? 'fala_oposta' : (!falado ? 'fala_nao_cita' : 'sem_prova')),
            oposto ? L : null, onde || null, original, fala);
        }
      }
      const opostas = fala && (!p || p.completar) ? _condutaNoOlhoOposto(dados, g.id, dele, usados, entradas) : [];
      if (opostas.length) {
        p = _perguntaDeLado({ id: g.id, rotulo: g.rotulo, itens: usados }, 'campos_divergem', null, null, original, fala);
        p.campos = p.campos.filter(c => !opostas.some(o => o.campo === c.campo && o.linha === c.linha)).concat(opostas);
      }
      if (p) saida.push(Object.assign(p, { campos: p.campos.concat(_outrasLinhas(dados, g)) }));
      const cirurgia = feitas.find(x => x.id === `${g.id}_cirurgia`);
      if (cirurgia) saida.push(cirurgia);
    }
    return saida;
  }

  /** Perguntas para a tela de um clique: uma por achado, ids estáveis; `resolvidos` não voltam. */
  function perguntasLado(dados, transcricao, resolvidos, lados) {
    return _perguntasDoExame(dados, transcricao, resolvidos, lados).filter(p => !p.completar)
      .map(({ completar, ...p }) => p);
  }

  /** Escreve o lado só onde falta. Devolve os dados novos, ou null se algum lado escrito mudaria. */
  function _escreverLado(dados, itens, lado) {
    const alvos = itens.filter(i => (!_ladoEscrito(i.linha) || i.marcada) &&
      (i.marcada || i.soComEntrada || i.campo === 'diagnostico' || _CAMPOS_EXAME.test(i.campo)));
    if (!alvos.length || alvos.some(i => ![null, lado].includes(_ladoEscrito(i.linha)))) return null;
    const r = aplicarLado(dados, { campos: alvos.map(i => ({ campo: i.campo, linha: i.linha, ladoEscrito: _ladoEscrito(i.linha) })) }, lado);
    if (r.naoAplicados.length) return null;
    const trocou = alvos.some(({ campo }) => dados[campo].split('\n').some(l =>
      !alvos.some(i => i.linha === l) && _ladoEscrito(l) && !r.dados[campo].split('\n').includes(l)));
    return trocou ? null : r.dados;
  }

  /**
   * Guard do lado. Sem tela por enquanto e sem segurar a injeção. Só preenche lado
   * AUSENTE ou marcado; lado escrito NUNCA é trocado. Um aviso por achado.
   * Devolve as perguntas do grupo A (`perguntasLado`), para a tela que virá.
   */
  function _guardLadoDaAnamnese(cloned, ctx, log) {
    const original = String(ctx.transcribedText || '');
    const fala = _normalizeForGuard(original);
    const mencionado = _mencionaOlho(fala);
    const analisar = ver => _analisarLados(cloned.dados, original, null, cloned.lados, ver);
    const avisados = new Set();
    const avisar = (id, texto, onde) => {
      if (avisados.has(id)) return;
      avisados.add(id);
      // No aviso vai a vizinhança, não só a citação.
      const trecho = onde ? _recorte({ ini: onde.ini, fim: onde.fim }, original, fala).replace(/[<>&]/g, ' ') : '';
      _pushAviso(cloned, trecho ? `${texto} Trecho: "${trecho}"` : texto);
    };

    const ids = [];
    analisar(a => ids.push(a.g.id));
    for (const id of ids) {
      // Um achado completado antes pode ter mudado a mesma linha: relê.
      let a = null;
      const feitas = analisar(x => { if (x.g.id === id) a = x; });
      if (!a) continue;
      const { g, dele, marcada, semLado, vazios, usados } = a;
      const p = feitas.find(x => x.id === id);
      const informados = [...new Set(dele.map(e => e.lado).filter(Boolean))];
      const L = informados.length === 1 ? informados[0] : null;
      const citado = dele.find(e => e.onde);
      const solto = fala.match(new RegExp(_LADO_DITO_RE.source));
      const onde = citado ? citado.onde : (solto && { ini: solto.index, fim: solto.index + solto[0].length });
      const escritos = [...new Set(usados.map(i => _ladoEscrito(i.linha)).filter(Boolean))];
      // Grupo B não escreve olho em linha que também traz achado de um olho: o
      // pterígio de "Pterígio nasal, catarata nuclear" seria lido com o olho da catarata.
      const dividida = i => !_doExame(g) && (i.campo === 'diagnostico' || _CAMPOS_EXAME.test(i.campo)) &&
        _achadosDaLinha(i.linha).some(x => x.id !== id.replace(/^antecedente_/, '') && _LATERALIZAVEL[x.id] &&
        x.texto.test(_normalizeForGuard(i.linha)) &&
        (_LATERALIZAVEL[x.id] === true || _LATERALIZAVEL[x.id].test(_normalizeForGuard(i.linha))));
      const escrever = (lado) => {
        const novos = _escreverLado(cloned.dados, usados.filter(i => !dividida(i)), lado);
        if (novos) { cloned.dados = novos; log.push(`Lado escrito: ${id} → ${lado}`); }
        return !!novos;
      };
      // Bilateral habitual sem lado, sem marcador e sem entrada do modelo não é "lado faltando".
      // Nervo sem olho na fala: AO também no diagnóstico (regra de 2026-12-11).
      const nervo = id === 'nervo' && !mencionado && _NERVO_ESTRUTURA_FALA_RE.test(fala) &&
        usados.some(i => i.campo === 'diagnostico' && !i.lado);
      const falta = marcada || semLado || nervo || (vazios && (dele.length > 0 || !g.bilateral));

      if (_doExame(g)) {
        if (falta && p && p.completar && escrever(p.completar)) avisar(id, `Lado preenchido pela fala: ${g.rotulo} → ${p.completar}.`, onde);
        continue;
      }

      if (falta) {
        // Nenhum olho na fala inteira: AO. Lente (cirurgia antiga) fica de fora: AO criaria duas.
        if (fala && !mencionado && !escritos.length && !/pseudofacia/.test(id) && escrever('AO')) {
          avisar(id, `${g.rotulo}: nenhum olho citado — escrevi AO. Confira.`, null);
          continue;
        }
        // Olho citado e prova falha: vale o que o modelo informou, se o trecho se sustenta.
        const serve = mencionado && L && escritos.every(w => w === L) && dele.some(e => e.onde &&
          _semNegacao(e, fala) && (L === 'AO' || !_OUTRO_OLHO_RE[L].test(fala) ||
            _ACHADOS_LADO.some(a => a.id === id.replace(/^antecedente_/, '') && (a.texto.test(_mesmoTrecho(e)) || a.fala.test(_mesmoTrecho(e)))) ||
            e.achado.split(/\W+/).some(w => w.length > 3 && _mesmoTrecho(e).includes(w))) &&
          (L === 'AO' || [null, L].includes(_juntarLados(_ladosCitados(_normalizeForGuard(e.trecho))))));
        if (serve && escrever(L)) {
          avisar(id, dele.every(e => e.ok) ? `Lado preenchido pela fala: ${g.rotulo} → ${L}.`
            : `${g.rotulo}: escrevi ${L}, lado sem prova completa — confira.`, onde);
          continue;
        }
        if (marcada || !escritos.length) {
          avisar(id, `${g.rotulo}: o lado não ficou claro — deixei como veio. Confira.`, onde);
          continue;
        }
      }

      // Divergência no grupo B: só o diagnóstico contradizendo a entrada clara do achado.
      if (/^antecedente/.test(id)) continue;
      const W = _juntarLados(usados.filter(i => i.campo === 'diagnostico').map(i => i.lado));
      const doDx = usados.filter(i => i.campo === 'diagnostico');
      const claras = _entradasProprias(dele, id, doDx).filter(e => e.clara && e.lado && e.onde && e.contexto === 'atual');
      const dito = _juntarLados(claras.map(e => e.lado));
      if (!W || !claras.length || dito === W || claras.some(e => e.lado === W)) continue;
      avisar(id, `${g.rotulo}: ficha ${W}, fala sugere ${dito} — confira.`, claras[0].onde);
    }
    const perguntas = _perguntasDoExame(cloned.dados, original, null, cloned.lados)
      .map(({ completar, ...p }) => (completar ? Object.assign(p, { sugestao: completar }) : p));
    if (perguntas.length) log.push(`Lado a confirmar: ${perguntas.map(p => `${p.id} (${p.motivo})`).join(', ')}`);
    return perguntas;
  }

  /** Troca o lado de UMA linha; null = formato que não dá para mexer com segurança. */
  function _linhaComLado(campo, linha, lado) {
    let t = linha.replace(/\[CONFIRMAR OLHO AFETADO\]\s*/gi, '').replace(/\s*-?\s*\bconfirmar olho\b/gi, '').replace(/\s+$/, '');
    const siglas = t.match(/\b(?:OD|OE|AO)\b/g) || [];
    const PROSA = /\b(?:(no|do|o)\s+)?(olho|olhinho)\s+(?:direito|esquerdo)\b|\b(?:(na|da|a)\s+)?vista\s+(?:direita|esquerda)\b/gi;
    const prosa = t.match(PROSA) || [];
    if (siglas.length + prosa.length > 1) {
      return siglas.concat(prosa).length && _ladoEscrito(t) === lado ? t : null;
    }
    if (siglas.length) return t.replace(/\b(?:OD|OE|AO)\b/, lado);
    if (prosa.length) {
      return t.replace(PROSA, (m, artM, olho, artF) => {
        const art = artM || artF;
        if (lado === 'AO') {
          const prep = art ? { no: 'em ', na: 'em ', do: 'de ', da: 'de ' }[art.toLowerCase()] || '' : '';
          return `${prep}ambos os olhos`;
        }
        const nome = olho ? `${olho} ${lado === 'OD' ? 'direito' : 'esquerdo'}` : `vista ${lado === 'OD' ? 'direita' : 'esquerda'}`;
        return art ? `${art} ${nome}` : nome;
      });
    }
    if (_CAMPOS_EXAME.test(campo)) return t.replace(/^(\s*(?:FUNDOSCOPIA INDIRETA\s*:\s*)?)/i, `$1${lado}: `);
    // CID: o lado vai antes de " - resolvida".
    return /\s+-\s+[^-]*resolvid\w*$/i.test(t) && campo === 'diagnostico'
      ? t.replace(/(\s+-\s+[^-]*resolvid\w*)$/i, ` ${lado}$1`) : `${t} ${lado}`;
  }

  const _PREFIXO_OLHO_RE = /^\s*(?:FUNDOSCOPIA INDIRETA\s*:\s*)?(?:\[[^\]]*\]\s*)?(OD|OE|AO)\b\s*:?/i;

  /** Biomicroscopia/fundoscopia: linhas por olho. Devolve o texto novo ou null. */
  function _exameComLado(campo, texto, alvos, lado) {
    let linhas = texto.split('\n');
    const idx = alvos.map(l => linhas.indexOf(l));
    if (idx.some(i => i < 0)) return null;
    const ladoDe = l => { const m = l.match(_PREFIXO_OLHO_RE); return m ? m[1].toUpperCase() : null; };
    const outras = linhas.map((l, i) => i).filter(i => !idx.includes(i) && ladoDe(linhas[i]));
    if (idx.length > 1) {
      // Achado já descrito nos dois olhos: só "AO" é compatível sem reescrever texto.
      return lado === 'AO' && _ladosDe(idx.map(i => ({ lado: ladoDe(linhas[i]) }))).length === 2 ? texto : null;
    }
    const nova = _linhaComLado(campo, linhas[idx[0]], lado);
    if (nova === null || outras.length > 1) return null;
    linhas[idx[0]] = nova.replace(/\bAO:?\s+/, lado === 'AO' ? (/FUNDOSCOPIA/i.test(nova) ? 'AO ' : 'AO: ') : 'AO ');
    if (outras.length) {
      const o = outras[0], t = _normalizeForGuard(linhas[o]);
      const normal = _LINHA_NORMAL_RE.test(t) && !_ACHADOS_LADO.some(a => a.id !== 'pseudofacia' && a.texto.test(t));
      if (lado === 'AO') {
        if (!normal) return null;
        linhas = linhas.filter((_, i) => i !== o);
      } else if (ladoDe(linhas[o]) === lado || ladoDe(linhas[o]) === 'AO') {
        if (!normal) return null;
        linhas[o] = linhas[o].replace(/\b(?:OD|OE|AO)\b/, _oposto(lado));
      }
    }
    // OD antes de OE.
    const od = linhas.findIndex(l => ladoDe(l) === 'OD'), oe = linhas.findIndex(l => ladoDe(l) === 'OE');
    if (od >= 0 && oe >= 0 && od === oe + 1) [linhas[oe], linhas[od]] = [linhas[od], linhas[oe]];
    return linhas.join('\n');
  }

  /**
   * Função pura: põe o lado escolhido em todos os campos do achado. Só mexe na
   * marca de lado; formato inesperado fica como está e volta em `naoAplicados`.
   * @returns {{dados: object, naoAplicados: string[]}}
   */
  function aplicarLado(dados, pergunta, ladoEscolhido) {
    const saida = Object.assign({}, dados);
    const campos = (pergunta && pergunta.campos) || [];
    const nomes = [...new Set(campos.map(c => c.campo))];
    if (!['OD', 'OE', 'AO'].includes(ladoEscolhido)) return { dados: saida, naoAplicados: nomes };
    const naoAplicados = [];
    for (const campo of nomes) {
      const doCampo = campos.filter(c => c.campo === campo);
      const alvos = [...new Set(doCampo.map(c => c.linha))];
      const texto = saida[campo];
      let novo = null;
      // Linha com outro achado junto: trocar o lado levaria o outro junto.
      const misturada = doCampo.some(c => c.ladoEscrito && c.ladoEscrito !== ladoEscolhido &&
        _ACHADOS_LADO.filter(a => a.id !== 'pseudofacia' && (a.texto.test(_normalizeForGuard(c.linha)) ||
          (a.id !== 'trauma' && a.fala.test(_normalizeForGuard(c.linha))))).length > 1);
      if (typeof texto === 'string' && !misturada) {
        if (_CAMPOS_EXAME.test(campo)) novo = _exameComLado(campo, texto, alvos, ladoEscolhido);
        else {
          const linhas = texto.split('\n');
          const trocas = alvos.map(l => [linhas.indexOf(l), _linhaComLado(campo, l, ladoEscolhido)]);
          if (trocas.every(([i, n]) => i >= 0 && n !== null)) {
            trocas.forEach(([i, n]) => { linhas[i] = n; });
            novo = linhas.join('\n');
          }
        }
      }
      if (novo === null) naoAplicados.push(campo);
      else saida[campo] = novo;
    }
    return { dados: saida, naoAplicados };
  }

  /** Achados de um olho que a linha nomeia (lente e negados de fora). */
  function _achadosDaLinha(linha) {
    const t = _normalizeForGuard(linha).replace(_ACHADO_NEGADO_RE, ' ');
    return _ACHADOS_LADO.filter(a => a.id !== 'pseudofacia' &&
      (a.texto.test(t) || (a.id !== 'trauma' && a.fala.test(t))));
  }

  /**
   * Campo de exame com TODAS as respostas juntas: escrever uma de cada vez faz o
   * achado de baixo ser lido com o olho do de cima. `itens`: { linha, lado, id }.
   * Devolve o texto novo, ou null quando não dá para separar com segurança.
   */
  function _exameComLados(campo, texto, itens) {
    const linhas = texto.split('\n');
    const alvos = new Map(); // índice da linha → olho
    for (const item of itens) {
      const i = linhas.indexOf(item.linha);
      if (i < 0 || (alvos.has(i) && alvos.get(i) !== item.lado)) return null;
      alvos.set(i, item.lado);
    }
    const idx = [...alvos.keys()].sort((a, b) => a - b);
    for (const i of idx) {
      const achados = _achadosDaLinha(linhas[i]).length;
      if (achados > 1 && achados > new Set(itens.filter(x => x.linha === linhas[i]).map(x => x.id)).size) return null;
    }
    const ladoDe = l => { const m = l.match(_PREFIXO_OLHO_RE); return m ? m[1].toUpperCase() : null; };
    // Achado sem olho e sem pergunta abaixo de uma linha que vai ganhar olho seria lido com ele.
    if (linhas.some((l, i) => i > idx[0] && !alvos.has(i) && !ladoDe(l) && _achadosDaLinha(l).length)) return null;
    const limpa = l => l.replace(/\[CONFIRMAR OLHO AFETADO\]\s*/gi, '').replace(/\s*-?\s*\bconfirmar olho\b/gi, '').replace(/\s+$/, '');

    // Já está como respondido (inclusive AO descrito em uma linha para cada olho).
    const cobreOsDois = id => _ladosDe(itens.filter(x => x.id === id).map(x => ({ lado: ladoDe(x.linha) })))
      .filter(l => l === 'OD' || l === 'OE').length === 2;
    if (itens.every(x => ladoDe(x.linha) === x.lado || (x.lado === 'AO' && cobreOsDois(x.id)))) {
      return linhas.map((l, i) => (alvos.has(i) ? limpa(l) : l)).join('\n');
    }
    if (idx.length === 1) return _exameComLado(campo, texto, [linhas[idx[0]]], alvos.get(idx[0]));

    // Vários achados: só recompõe texto que ainda não está dividido por olho.
    if (linhas.some(l => ladoDe(l)) || idx.some(i => /FUNDOSCOPIA/i.test(linhas[i]))) return null;
    const lados = [...new Set(alvos.values())];
    const misto = lados.length > 1;
    const sobra = linhas.filter((l, i) => !alvos.has(i));
    // Texto comum aos dois olhos não tem onde ficar quando eles se separam.
    if (misto && sobra.some((l, k) => l.trim() && !(k === 0 && /:\s*$/.test(l)))) return null;
    const montar = (olho, doOlho) => `${olho}: ` + doOlho
      .map((i, k) => { const t = limpa(linhas[i]).trim(); return k < doOlho.length - 1 ? t.replace(/[.;,]+$/, '') : t; })
      .join('; ');
    const novas = misto
      ? ['OD', 'OE'].map(o => montar(o, idx.filter(i => [o, 'AO'].includes(alvos.get(i)))))
      : [montar(lados[0], idx)];
    const saida = linhas.filter((l, i) => !alvos.has(i));
    saida.splice(idx[0] - linhas.slice(0, idx[0]).filter((l, i) => alvos.has(i)).length, 0, ...novas);
    return saida.join('\n');
  }

  /**
   * Função pura: aplica de uma vez as respostas de todos os achados (`respostas`:
   * id da pergunta → olho). Campo com qualquer falha fica exatamente como estava.
   * @returns {{dados: object, naoAplicados: Array<{campo:string, achados:Array<{achado,lado}>}>}}
   */
  function aplicarLados(dados, perguntas, respostas) {
    const saida = Object.assign({}, dados);
    const porCampo = new Map();
    for (const p of perguntas || []) {
      for (const c of p.campos || []) {
        if (!porCampo.has(c.campo)) porCampo.set(c.campo, []);
        porCampo.get(c.campo).push(Object.assign({}, c, { id: p.id, achado: p.achado, lado: respostas[p.id] }));
      }
    }
    const naoAplicados = [];
    for (const [campo, itens] of porCampo) {
      const texto = saida[campo];
      let novo = null;
      if (typeof texto === 'string' && itens.every(x => ['OD', 'OE', 'AO'].includes(x.lado))) {
        if (_CAMPOS_EXAME.test(campo)) novo = _exameComLados(campo, texto, itens);
        else {
          const linhas = texto.split('\n');
          const trocas = [...new Set(itens.map(x => x.linha))].map((linha) => {
            const daLinha = itens.filter(x => x.linha === linha);
            const lado = daLinha[0].lado;
            const achados = _achadosDaLinha(linha).length;
            // Um olho na linha vale para tudo o que ela nomeia.
            const serve = daLinha.every(x => x.lado === lado) &&
              (achados < 2 || achados <= new Set(daLinha.map(x => x.id)).size);
            return [linhas.indexOf(linha), serve ? _linhaComLado(campo, linha, lado) : null];
          });
          if (trocas.every(([i, n]) => i >= 0 && n !== null)) {
            trocas.forEach(([i, n]) => { linhas[i] = n; });
            novo = linhas.join('\n');
          }
        }
      }
      if (novo === null) {
        const achados = new Map(itens.map(x => [x.id, { achado: x.achado, lado: x.lado }]));
        naoAplicados.push({ campo, achados: [...achados.values()] });
      } else saida[campo] = novo;
    }
    return { dados: saida, naoAplicados };
  }

  /**
   * Os DOIS olhos já são pseudofácicos?
   *
   * NÃO há parser próprio aqui de propósito: o canônico é
   * `parsePseudofaciaFromDados()` (scripts/sidepanel-constants.js), que já trata
   * cirurgia planejada, negativa, cirurgia de terceiro e lateralidade. Um segundo
   * parser divergiria dele — e prompt/guard discordando entre si é justamente a
   * causa-raiz documentada no docblock do guard de presbiopia.
   *
   * Duas portas de entrada, nesta ordem:
   *   1. `ctx.pseudofacia` — o caller (sidepanel-audio) já calculou;
   *   2. o global `parsePseudofaciaFromDados`, presente no sidepanel.
   * Sem nenhuma das duas (ex.: teste que não passa o contexto), não há veto —
   * o guard se comporta como antes.
   */
  function _pseudofaciaBilateral(cloned, ctx) {
    // A lente já foi desfeita por falta de evidência na fala: o `ctx.pseudofacia`
    // do caller foi calculado sobre os dados fabricados e não vale mais.
    if (_SEM_EVIDENCIA_DE_LENTE.has(cloned)) return false;
    let r = ctx && ctx.pseudofacia;
    if (!r || typeof r !== 'object') {
      const g = (typeof globalThis !== 'undefined') ? globalThis : root;
      if (g && typeof g.parsePseudofaciaFromDados === 'function') {
        try { r = g.parsePseudofaciaFromDados(cloned.dados); } catch (_) { r = null; }
      }
    }
    return !!(r && r.detected && r.lado === 'AO');
  }

  /**
   * Guard 6: Presbiopia obrigatória quando QUALQUER um destes é verdade:
   *   (a) óculos multifocal/bifocal/progressivo aparece na conduta OU na fala;
   *   (b) foi dito que os óculos são para longe E perto;
   *   (c) "presbiopia" é mencionada explicitamente na transcrição.
   * Garante que o diagnóstico contém "H524 - Presbiopia".
   *
   * 2026-07-21: a evidência de "perto" exigia o token literal `oculos` a ≤6
   * palavras de `perto`. Na fala real o médico explica o multifocal SEM repetir
   * "óculos" — o AND falhava e o guard REMOVIA presbiopia legítima em 3 de 3
   * consultas daquele log. A evidência de perto passou a aceitar a dupla
   * longe+perto e o vocabulário de leitura, mas o AND (multifocal E perto) foi
   * mantido.
   *
   * 2026-07-31: o AND caiu, por decisão do médico. Na consulta das 13:58 a
   * conduta tinha "óculos multifocais" e o paciente já usava multifocal, e ainda
   * assim nenhum dos padrões de "perto" casou com a fala real (ASR devolveu
   * "para onde" no lugar de "para longe") — presbiopia foi removida de novo. É a
   * terceira recorrência da mesma classe: cada correção só ampliava a lista de
   * fraseados aceitos, e a fala real sempre trouxe um fraseado a mais.
   * Regra nova: multifocal É a correção da presbiopia — quem prescreve ou usa
   * multifocal tem presbiopia, sem precisar que a consulta fale de perto.
   *
   * Também de 2026-07-31, (d): óculos PARA PERTO / de leitura / para ler bastam
   * sozinhos. O prompt (`gemini-interview-agent.js`, regra da presbiopia) já
   * mandava a IA emitir H52.4 nesses fraseados e o guard apagava em seguida — os
   * dois discordavam entre si, e o resultado visível era o mesmo sintoma
   * ("presbiopia sumiu do diagnóstico"). O médico decidiu alinhar pelo prompt.
   * Custo aceito: hipermetrope jovem que recebe óculos só para perto ganha H52.4.
   *
   * O que continua NÃO bastando: falar de visão de perto sem óculos ("enxerga bem
   * de perto"), e o par longe/perto solto, que exige âncora de óculos (ver
   * `hasOculosLongeEPerto`) — sem ela, todo míope ("enxerga mal de longe e bem de
   * perto") viraria presbiopia.
   *
   * 2026-08-04 — VETO DE PSEUDOFACIA BILATERAL (decisão do médico): quem tem lente
   * intraocular nos DOIS olhos não pode receber H52.4. Presbiopia é a perda da
   * acomodação do CRISTALINO; no olho pseudofácico o cristalino já não existe e a
   * adição de perto corrige a ausência de acomodação da LIO, não presbiopia.
   * Consulta real de 2026-08-03 (a mesma do Caso 7d): pseudofácica AO saiu com
   * H401/H524/H010. O veto é REGENTE — roda ANTES dos critérios de inclusão, porque
   * `hasMultifocal` sozinho já liga `canHavePresbiopia` e o ramo de remoção nunca
   * seria alcançado. De quebra, cobre "lente multifocal" como IMPLANTE (LIO premium
   * discutida com paciente já operado), que hoje casa `PADRAO_MULTIFOCAL` sem que
   * nenhum óculos tenha sido citado.
   * Só BILATERAL veta: com um olho fácico, o olho não operado pode ser présbita de
   * verdade — e apagar presbiopia legítima já é a falha mais recorrente deste guard.
   * Pseudofacia sem lado definido NÃO veta (mesma regra do runtime da lente).
   */
  function _guardPresbiopiaObrigatoria(cloned, ctx, log) {
    if (!cloned.dados) return;

    if (_pseudofaciaBilateral(cloned, ctx)) {
      const dx = cloned.dados.diagnostico || '';
      if (/h52\.?4|presbiop/i.test(dx)) {
        const filtered = dx.split('\n').filter(l => l.trim() && !/h52\.?4|presbiop/i.test(l));
        if (filtered.length > 0) {
          cloned.dados.diagnostico = filtered.join('\n').trim();
          log.push('Presbiopia (H52.4) removida — pseudofacia bilateral: olho sem cristalino não tem acomodação a perder (a adição de perto corrige a ausência de acomodação da LIO)');
        } else {
          // Diferente do Fix A5 abaixo: aqui não é "critério fraco", é fato clínico
          // conhecido. Trocar por Z96.1 evita tanto o diagnóstico nulo quanto manter
          // um código sabidamente errado.
          // O sufixo "AO" é obrigatório: é a mesma linha que o prompt manda emitir e,
          // numa passagem posterior, é o que faz parsePseudofaciaFromDados devolver
          // lado='AO' a partir do próprio diagnóstico (sem ele, sai detected sem lado
          // — que não veta nada).
          cloned.dados.diagnostico = 'Z961 - Presença de lente intra-ocular AO';
          log.push('Presbiopia (H52.4) substituída por "Z961 - Presença de lente intra-ocular AO" — pseudofacia bilateral e H52.4 era a única linha do diagnóstico');
        }
      }
      return;
    }

    const condutaNorm = _normalizeForGuard(cloned.dados.conduta || '');
    const transcricaoNorm = _normalizeForGuard(ctx.transcribedText || '');

    // Limpa pontuações da transcrição para busca robusta de termos próximos.
    const cleanText = transcricaoNorm.replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?]/g, " ");

    // (b) "os óculos são para longe e perto". O par longe+perto SÓ conta quando
    // a frase é sobre óculos/lente/grau — a âncora é o que separa "o óculos tem
    // grau de longe e de perto" (presbiopia) de "enxerga mal de longe e bem de
    // perto" (queixa refrativa de qualquer idade).
    // O par tem de vir COLADO ("longe e perto", "longe de perto junto", "perto e
    // longe") — não a 4 palavras de distância. Com a folga antiga, "enxerga mal de
    // longe e bem de perto" (queixa refrativa de qualquer idade) casava.
    // Mesmo helper do guard do tipo de lente (_hasParLongePertoAncorado): a âncora
    // é que difere — aqui basta falar de óculos/grau, ver o docblock de lá.
    const ANCORA_OCULOS = /oculos|lente|grau|armacao|receita|multifoca|bifoca|progressiv|m(?:ui|on)t[eo]\s+focal|multi\s+focal/;
    const hasOculosLongeEPerto = _hasParLongePertoAncorado(cleanText, ANCORA_OCULOS);

    // (a) Plural obrigatório: a frase canônica do prompt é "Prescrição de óculos
    // MULTIFOCAIS" — e "multifocais" NÃO contém "multifocal". O padrão antigo
    // (/multifocal/) nunca casava com a conduta que o prompt manda emitir; os
    // testes passavam só porque usavam o singular. Causa raiz da remoção de
    // presbiopia em 3 de 3 consultas do log de 2026-07-21.
    // A fala também conta: o médico pode discutir o multifocal na consulta e a
    // conduta sair com outro fraseado — e "já era multifocal" (óculos em uso)
    // é evidência de presbiopia tanto quanto a prescrição nova.
    const PADRAO_MULTIFOCAL = /multifoca(?:l|is)|bifoca(?:l|is)|progressiv|m(?:ui|on)t[eo]\s+foca(?:l|is)|multi\s+foca(?:l|is)/;
    const hasMultifocal = PADRAO_MULTIFOCAL.test(condutaNorm) || PADRAO_MULTIFOCAL.test(transcricaoNorm);
    const hasPresbiopiaNoTexto = /presbiop/.test(transcricaoNorm);

    // (d) Óculos PARA perto / de leitura. Exige a preposição ("óculos para perto",
    // "óculos de perto") e no máximo 3 palavras de folga: é o que separa o óculos
    // destinado ao perto de um comentário sobre a visão de perto ("os óculos estão
    // bons, ele enxerga bem de perto"), que não é diagnóstico de nada.
    const hasOculosParaPerto =
      /oculos\s+(?:[a-z]+\s+){0,3}(?:para|pra|de)\s+perto/.test(cleanText) ||
      /oculos\s+(?:[a-z]+\s+){0,3}(?:para|pra|de)\s+perto/.test(condutaNorm);
    const hasLeitura =
      /oculos\s+(?:[a-z]+\s+){0,3}(?:de\s+|para\s+|pra\s+)?(?:leitura|farmacia|pronto|ler)\b/.test(cleanText) ||
      /oculos\s+(?:de\s+|para\s+)?leitura\b/.test(condutaNorm);

    // Cada critério basta por si só — ver docblock (regra de 2026-07-31).
    const canHavePresbiopia = hasPresbiopiaNoTexto || hasMultifocal || hasOculosLongeEPerto
      || hasOculosParaPerto || hasLeitura;

    const diagnostico = cloned.dados.diagnostico || '';
    const hasPresbiopia = /h52\.?4|presbiop/i.test(diagnostico);

    if (canHavePresbiopia) {
      if (!hasPresbiopia) {
        const lines = diagnostico ? diagnostico.split('\n') : [];
        lines.push('H524 - Presbiopia');
        cloned.dados.diagnostico = lines.join('\n').trim();

        const motivo = hasMultifocal
          ? 'óculos multifocal/bifocal/progressivo na conduta ou na consulta'
          : (hasOculosLongeEPerto
              ? 'óculos descritos como para longe E perto na consulta'
              : ((hasOculosParaPerto || hasLeitura)
                  ? 'óculos para perto/leitura na consulta'
                  : 'menção explícita de presbiopia na transcrição'));
        log.push(`Diagnóstico de Presbiopia (H52.4) adicionado automaticamente — ${motivo}`);
      }
    } else {
      if (hasPresbiopia) {
        const lines = diagnostico.split('\n');
        const filtered = lines.filter(l => !/h52\.?4|presbiop/i.test(l));
        // Fix A5: só remove presbiopia se sobrarem outros diagnósticos.
        // Se era a única entrada, manter — evitar nular o diagnóstico inteiro.
        if (filtered.length > 0) {
          cloned.dados.diagnostico = filtered.join('\n').trim();
          log.push('Presbiopia removida do diagnóstico — critérios de elegibilidade não atendidos (sem multifocal, sem óculos para perto/leitura, sem óculos para longe e perto, sem menção explícita de presbiopia)');
        } else {
          log.push('Presbiopia mantida no diagnóstico — era a única entrada; critérios não atendidos mas remoção causaria diagnóstico nulo');
        }
      }
    }
  }

  /**
   * Reconcilia flags entre o agente LLM e os hooks de voz já disparados.
   * Aplica exclusão mútua: blefarite > exames normais; hook disparado bloqueia reinjeção.
   */
  function _reconcileInjectFlags(cloned, ctx) {
    const flags = ctx.hookFlags || {};
    const out = {
      injectExamesNormais: cloned.injectExamesNormais === true,
      injectBlefarite:     cloned.injectBlefarite === true,
      dilatacao:           !!(cloned.dilatacaoDetectada || (flags.dilatacaoDetectada)),
      // Autoriza (ou não) o TEXTO descritivo de blefarite na biomicroscopia.
      // Independe da flag: a blefarite inferida do tratamento mantém conduta e
      // medicação, mas não descreve um exame que o médico não relatou.
      blefariteDescritaNoExame: _detectBlefariteEvidencia(ctx.transcribedText).exame,
    };

    if (flags.blefariteInjetada) {
      out.injectBlefarite    = false;
      out.injectExamesNormais = false;
    } else if (flags.examesNormaisInjetados) {
      out.injectExamesNormais = false;
      out.injectBlefarite    = false;
    } else if (out.injectBlefarite) {
      out.injectExamesNormais = false;
    } else if (out.injectExamesNormais) {
      out.injectBlefarite = false;
    }

    // Dilatação: a descrição dos exames pertence ao pós-dilatação — nenhuma
    // injeção de biomicroscopia/fundoscopia (normais ou blefarite) na fase 1.
    if (out.dilatacao) {
      out.injectExamesNormais = false;
      out.injectBlefarite     = false;
    }

    return out;
  }

  /**
   * Rede de segurança pós-reconciliação: BIOMICROSCOPIA ÓRFÃ.
   *
   * O prompt manda o LLM devolver biomicroscopia=null quando injectBlefarite=true —
   * o texto do exame viria do TEMPLATE de blefarite. Se qualquer etapa posterior
   * (guard 1 por falta de evidência, hook já injetado, exclusão mútua) derrubar a
   * flag, sobra um estado que o contrato do prompt nunca previu: sem template E
   * sem texto → o bloco de exame sai silenciosamente EM BRANCO. Foi exatamente o
   * que aconteceu no log 2026-07-29 (consulta inteira de blefarite, prontuário só
   * com H52.2).
   *
   * Não inventamos achado — sinalizamos ao médico. Duas exceções legítimas, em
   * que a flag cai mas o campo NÃO fica órfão:
   *   • dilatação — a descrição dos exames pertence à fase 2, por design;
   *   • hook de voz já injetou um template AO VIVO (blefarite ou exames normais)
   *     durante a gravação — o texto já está no prontuário.
   *
   * Desde 2026-08-04 o campo também fica órfão com a flag DE PÉ: se a blefarite veio
   * só do tratamento (shampoo/compressa), o texto descritivo é suprimido e o médico
   * precisa saber que a biomicroscopia ficou em branco.
   */
  function _avisoBiomicroscopiaOrfa(rawAIResponse, cloned, injectFlags, ctx, log) {
    if (!cloned || !cloned.dados) return;
    if (injectFlags.dilatacao) return;                        // exame pertence à fase 2
    const hooks = (ctx && ctx.hookFlags) || {};
    if (hooks.blefariteInjetada || hooks.examesNormaisInjetados) return; // template já no prontuário
    if (!(rawAIResponse && rawAIResponse.injectBlefarite === true)) return;
    if (cloned.dados.biomicroscopia) return;                  // há texto próprio — nada órfão

    // (a) a flag caiu (guard, exclusão mútua) e nenhum template a substitui
    const flagCaiu = !injectFlags.injectBlefarite && !injectFlags.injectExamesNormais;
    // (b) flag de pé, mas sem inflamação palpebral descrita — template suprimido
    const templateSuprimido = injectFlags.injectBlefarite && !injectFlags.blefariteDescritaNoExame;
    if (!flagCaiu && !templateSuprimido) return;

    if (templateSuprimido) {
      _pushAviso(cloned,
        'Biomicroscopia ficou EM BRANCO: a blefarite foi inferida do tratamento ' +
        '(higiene/shampoo/compressa), sem inflamação palpebral descrita nem protocolo ativo ' +
        'completo — o texto padrão não foi injetado automaticamente. Use um dos botões abaixo ' +
        'ou descreva o exame manualmente.');
      log.push('Biomicroscopia órfã — blefarite sem descrição de inflamação palpebral; template suprimido (aviso emitido ao médico)');
      return;
    }

    _pushAviso(cloned,
      'Biomicroscopia ficou EM BRANCO: a blefarite sugerida pela IA não foi injetada ' +
      '(sem evidência na transcrição ou template já aplicado) e nenhum outro achado de ' +
      'segmento anterior foi descrito. Use um dos botões abaixo ou preencha o exame manualmente.');
    log.push('Biomicroscopia órfã — injectBlefarite caiu com biomicroscopia=null (aviso emitido ao médico)');
  }

  /**
   * FUNDOSCOPIA INTERPRETATIVA — aviso, nunca edição do texto.
   *
   * 2026-08-04, decisão do médico: a descrição injetada da fundoscopia não pode
   * dizer que o achado é sugestivo de glaucoma. O campo descreve O QUE FOI VISTO
   * (escavação aumentada, relação E/D, assimetria); a leitura diagnóstica vai para
   * `diagnostico` (H400) e os exames para `conduta`. O prompt é a autoridade — aqui
   * só verificamos se ele foi obedecido.
   *
   * Por que NÃO recortar a frase: em "escavação glaucomatosa (0,8)" a interpretação
   * e o achado são a MESMA oração — qualquer recorte por vírgula/ponto-e-vírgula ou
   * apaga o achado ou deixa o texto quebrado. Nenhum guard deste projeto opera dentro
   * da prosa clínica; quando o texto está errado, o padrão é campo vazio ou aviso
   * (ver `_avisoBiomicroscopiaOrfa`). O médico corrige a frase; o sistema não a reescreve.
   */
  function _avisoFundoscopiaInterpretativa(cloned, log) {
    if (!cloned || !cloned.dados) return;
    const texto = cloned.dados.fundoscopia;
    if (!texto) return;

    const INTERPRETACAO_GLAUCOMA =
      /glaucomatos|(?:suspeit|sugestiv|compat[íi]ve|indicativ)\w*\s+(?:de|para|com)\s+glaucoma|glaucoma\s+(?:suspeit|prov[áa]ve)/i;
    if (!INTERPRETACAO_GLAUCOMA.test(texto)) return;

    _pushAviso(cloned,
      'A descrição da FUNDOSCOPIA traz a interpretação diagnóstica de glaucoma. ' +
      'Esse campo é descritivo (escavação aumentada, relação E/D, assimetria): a suspeita ' +
      'pertence ao diagnóstico (H400) e os exames à conduta. Revise o texto antes de salvar.');
    log.push('Fundoscopia com leitura diagnóstica de glaucoma — texto preservado, aviso emitido ao médico');
  }

  /**
   * OD SEMPRE ANTES DE OE em qualquer texto que descreva os olhos separadamente.
   *
   * Regra do médico (2026-09-04): a leitura do prontuário é sempre olho direito
   * primeiro. O prompt já traz os exemplos nessa ordem, mas sem regra explícita o
   * modelo derivava para a ordem da FALA — na consulta do pterígio OE ele escreveu
   * "OE: ...\nOD: ..." porque o achado do olho esquerdo foi o assunto. Aqui o
   * runtime é a autoridade: o prompt pede, esta função garante.
   *
   * Escopo deliberado: APENAS biomicroscopia e fundoscopia — os campos em que cada
   * linha é o MESMO exame descrito por olho. `diagnostico` fica de fora: lá cada
   * linha é um CID diferente (não uma descrição por olho), e reordenar embaralharia
   * a ordem de lançamento no SHOSP e a dedup de CID.
   *
   * Troca CONDICIONAL, não ordenação: só age quando existe exatamente uma linha OD,
   * exatamente uma linha OE, elas são ADJACENTES e a de OE vem antes. Linhas "AO:",
   * cabeçalho ("FUNDOSCOPIA INDIRETA:") e linhas sem prefixo nunca se movem — exigir
   * adjacência é o que impede uma linha de atravessar o cabeçalho.
   *
   * O prefixo é ancorado no início da linha (tolerando "[CONFIRMAR OLHO AFETADO] "),
   * mesma política de _aplicaLente: OD/OE solto acharia a menção ao outro olho no
   * meio da frase.
   */
  function _ordenaOlhosODPrimeiro(cloned, log) {
    if (!cloned || !cloned.dados) return;
    const PREFIXO = /^\s*(?:\[[^\]]*\]\s*)?(OD|OE)\b/i;

    ['biomicroscopia', 'fundoscopia'].forEach((campo) => {
      const texto = cloned.dados[campo];
      if (!texto || typeof texto !== 'string' || !texto.includes('\n')) return;

      const linhas = texto.split('\n');
      const idxOD = [];
      const idxOE = [];
      linhas.forEach((linha, i) => {
        const m = linha.match(PREFIXO);
        if (!m) return;
        (m[1].toUpperCase() === 'OD' ? idxOD : idxOE).push(i);
      });

      if (idxOD.length !== 1 || idxOE.length !== 1) return;
      if (idxOE[0] < idxOD[0]) {
        if (idxOD[0] - idxOE[0] !== 1) {
          console.warn(`[OrdemOlhos] ${campo}: OE antes de OD, mas as linhas não são adjacentes — ordem preservada para revisão manual.`);
          return;
        }
        const tmp = linhas[idxOE[0]];
        linhas[idxOE[0]] = linhas[idxOD[0]];
        linhas[idxOD[0]] = tmp;
        cloned.dados[campo] = linhas.join('\n');
        log.push(`${campo}: linhas reordenadas — OD antes de OE`);
      }
    });
  }

  // ------------------------------------------------------------------
  // API principal
  // ------------------------------------------------------------------

  /**
   * Recebe a resposta crua do Gemini e retorna uma decisão derivada e auditável.
   * @param {object} rawAIResponse
   * @param {{ transcribedText?: string, hookFlags?: object, requestId?: string, tipoConsulta?: string }} context
   * @returns {{ clonedAIResponse, injectFlags, guardsApplied, metadata }}
   */
  /**
   * MODO SOMBRA de medicamentos. Usa SÓ o léxico.
   * Não altera nada: só registra quando o léxico acha na FALA um remédio que o
   * `tratamento` final não nomeia (nem pelo princípio ativo).
   */
  function _sombraMedicamentos(cloned, ctx, log) {
    const Lexico = typeof globalThis !== 'undefined' ? globalThis.MedicamentosLexico : null;
    if (!Lexico || !cloned || !cloned.dados) return;
    const fala = ctx.transcribedText || '';
    if (!fala) return;
    const trat = Lexico.normalizarLexico(cloned.dados.tratamento || '');
    const faltando = Lexico.encontrarMedicamentos(fala).filter(a => {
      const primeiro = Lexico.normalizarLexico(a.principio).split(/[ +]/)[0];
      return !trat.includes(primeiro);
    });
    if (faltando.length) {
      log.push(`[sombra:medicamentos] fala cita ${faltando.map(a => `${a.principio} ("${a.termo}")`).join(', ')} e o tratamento não nomeia — conferir`);
    }
  }

  // Palavras genéricas de medicação, só para o log de diagnóstico [Med]. O léxico
  // enxerga marcas e princípios; "colírio", "lubrificação" e "ômega" ele não vê, e é
  // justamente o que o médico mais diz quando o nome do remédio não vem.
  const _MED_GENERICO_TOKEN_RE = /^(?:colirios?|pomadas?|gotas?|gotinhas?|pingar|instilar|lubrific\w*|lagrimas?|omega|remedios?|medicacao|medicacoes|medicamentos?|comprimidos?|capsulas?|suplementos?|vitaminas?)$/;

  /**
   * TEXTO PADRÃO DO TRATAMENTO (regra do médico, 2026-11-12): quando NENHUM medicamento foi
   * mencionado na conduta, o campo tratamento recebe "Sem prescrição de tratamento". Quem
   * escreve o texto é o painel (`tratamentoPadrao`, em sidepanel-constants.js); este guard
   * decide só a EXCEÇÃO: o tratamento ficou vazio, mas a fala PRESCREVE ou MANTÉM uma
   * medicação. Escrever o texto padrão aí seria o oposto da fala; o campo fica vazio e o
   * médico é avisado para preencher (flag `suprimirTextoPadraoTratamento`, no nível de cima
   * da resposta: dentro de `dados` seria "formato inesperado" e seguraria a injeção).
   *
   * Leitura desta regra (a instrução foi uma frase; a exceção foi confirmada pelo médico
   * em 2026-11-12): "medicamento mencionado" = remédio do léxico ou palavra genérica
   * de medicação (colírio, pomada, gota, pingar, remédio…) perto de um verbo de PRESCRIÇÃO ou
   * MANUTENÇÃO (passar, prescrever, manter, continuar, iniciar, pingar, "pode usar"…). Verbo
   * de histórico ("usa", "uso", "usando") não conta: paciente de glaucoma que só relata o
   * Xalatan, numa consulta de óculos, continua recebendo o texto padrão. Negação perto do
   * verbo ("não precisa de colírio", "sem colírio") também não conta, nem remédio
   * negado/suspenso (já excluído por _medicamentosCitadosNaFala).
   *
   * Falso positivo = campo vazio + aviso (o médico escreve o texto); falso negativo = o
   * comportamento de antes. Nenhum dos dois inventa prescrição. Não usa lista de remédios
   * própria: remédio vem do léxico, e o resto são palavras genéricas.
   */
  // Pretérito NÃO é prescrição (2026-11-30): "começou a usar colírio", "iniciei o colírio", "continuou
  // pingando" são histórico contado na anamnese — contavam como prescrição, suprimiam o texto padrão e o
  // campo tratamento ia vazio ao prontuário. Só as formas de agora/ordem ("começar", "comece", "inicia")
  // contam.
  const _VERBO_PRESCRICAO_TOKEN_RE = /^(?:passar|passo|prescrev\w*|receit\w*|indic(?!ou$|ei$|aram$|ava$|avam$)\w*|manter|mantem|mantenho|mantido|mantida|mantidos|mantidas|mantendo|continu(?!ou$|aram$|ava$|avam$)\w*|inici(?!ou$|ei$|aram$|ava$|avam$)\w*|comec(?!ou$|ei$|aram$|ava$|avam$)\w*|aplique|aplica|pinga|pingue|pinguem|tome|coloque|coloca|passa|passe|trocar|troco|troque|use)$/;
  // Infinitivos de ação do paciente ("usar", "tomar", "pingar", "aplicar", "colocar") só contam
  // como prescrição quando precedidos de auxiliar modal ("pode/vai/precisa tomar") ou verbo
  // introdutório do médico ("eu deixei para você tomar"). Infinitivos soltos ("se eu tomar",
  // "parou de tomar", "no médico tomar remédio") não são prescrição.
  const _VERBO_PACIENTE_INF_RE = /^(?:usar|tomar|pingar|aplicar|colocar)$/;
  const _MODAL_PRESCRICAO_RE = /^(?:pode|podem|vai|va|deve|devem|precisa|precisar|vamos|vou|quero|tem|tenha|recomendo|convem)$/;
  const _INTRO_PRESCRICAO_RE = /^(?:deixei|deixo|deixar|passei|prescrevi|receitei|mandei|orientei|indiquei)$/;
  const _NEGACAO_TOKEN_RE = /^(?:nao|sem|nunca|nenhum|nenhuma|dispenso|dispensa|dispensar|desnecessario|parou|parei|parar|pare|parando|suspendeu|suspender|suspende|interrompeu|interromper|largou|tirou|tirei)$/;
  const _DEIXAR_DE_RE = /\bdeix(?:ou|ei|ar)\s+de\b/;
  const _VERBO_CONSUMO_PACIENTE_RE = /^(?:usar|tomar|pingar|aplicar|colocar|pinga|aplica|coloca)$/;
  const _PASSAR_LOCAL_PROX_RE = /^(?:no|na|nos|nas|pelo|pela|aqui|la|ali|com|por)$/;
  const _PASSA_ALIVIO_ANTES_RE = /^(?:dor|cabeca|enxaqueca|ardencia|coceira|irritacao|sintoma|sintomas|crise|crises)$/;
  // Colírio de EXAME não é prescrição: o que se pinga para dilatar, anestesiar ou corar para medir a
  // pressão ("vou pingar um colírio pra dilatar") não pode suprimir o texto padrão — dilatação é comum
  // e o texto da fase 1 volta junto na fase 2.
  const _CONTEXTO_DE_EXAME_TOKEN_RE = /^(?:dilat\w*|midri\w*|pupilas?|anestesic\w*|fluoresce\w*|corante|medir|exame|tonometria|aplanacao)$/;
  const _MED_GENERICO_SISTEMICO_RE = /^(?:remedios?|medicacao|medicacoes|medicamentos?|comprimidos?|capsulas?|suplementos?|vitaminas?)$/;
  const _CONTEXTO_SISTEMICO_RE = /\b(?:dor\s+de\s+cabeca|cefaleia|enxaqueca|pressao\s+alta|hipertensao|diabetes|diabetico|diabetica|tireoide|hipertireoidismo|hipotireoidismo|colesterol|coracao|cardiac\w*|estomago|gastrite|ansiedade|depressao|febre|gripe|(?:no|ao)\s+medico|cardiologista|endocrinologista|neurologista|psiquiatra)\b/;
  const _VERBO_MEDICO_EXPLICITO_RE = /^(?:prescrev\w*|receit\w*|passo|tome)$/;
  const _JANELA_PRESCRICAO_TOKENS = 6;
  // Perguntas de triagem da anamnese ("alguma doença que você precisa ir sempre no médico, tomar
  // remédio sempre?", "tem costume de tomar remédio?", "precisa tomar algum remédio?") NÃO são
  // prescrição (log 2026-12-09). Só isenta verbos no infinitivo sem auxiliar de prescrição imediata
  // ("vai/vou/pode/deve tomar" continuam contando como prescrição).
  const _VERBO_ANAMNESE_INF_RE = /^(?:tomar|usar|pingar|aplicar|colocar)$/;
  const _AUX_PRESCRICAO_IMEDIATA_RE = /^(?:vou|vamos|vai|va|pode|podem|deve|devem|recomendo|convem)$/;
  const _TRIAGEM_ANAMNESE_RE = /\b(?:alguma\s+doencas?|algum\s+problemas?\s+(?:de\s+saude|clinico|sistemico)?|doencas?\s+(?:cronicas?|que)|(?:no|ao)\s+medico)\b/;
  const _HABITO_ANAMNESE_RE = /\b(?:costume\s+de|costuma|costumava|habito\s+de)\b/;

  function _guardTratamentoVazioComMedicacao(cloned, ctx, log) {
    const d = cloned && cloned.dados;
    if (!d) return;
    if (String(d.tratamento == null ? '' : d.tratamento).trim()) return; // o campo não está vazio
    const flags = ctx.hookFlags || {};
    if (cloned.dilatacaoDetectada || flags.dilatacaoDetectada) return; // fase 1: o campo fica nulo de qualquer jeito
    const Lexico = typeof globalThis !== 'undefined' ? globalThis.MedicamentosLexico : null;
    if (!Lexico) return; // sem léxico: vale o comportamento de antes (texto padrão)
    const t = Lexico.normalizarLexico(ctx.transcribedText || '');
    if (!t) return;

    const tokens = t.split(' ').map(tk => tk.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''));
    const mencoes = [];
    const mencoesLexico = new Set();
    tokens.forEach((tk, i) => { if (_MED_GENERICO_TOKEN_RE.test(tk)) mencoes.push(i); });
    for (const a of _medicamentosCitadosNaFala(ctx.transcribedText).ocorrencias) {
      if (a.classe === 'ciclopegico') continue; // tropicamida/atropina: colírio de exame
      const idx = t.slice(0, a.indice).split(' ').length - 1; // índice do token
      mencoes.push(idx);
      mencoesLexico.add(idx);
    }
    if (!mencoes.length) return;

    const _MANTER_OCULOS_RE = /^(?:o|os|a|as|seu|seus|mesm[oa]s?)$/;
    const ehVerboDePrescricao = (i) => {
      const tk = tokens[i];
      const ehInfComModalOuIntro = _VERBO_PACIENTE_INF_RE.test(tk) && (
        tokens.slice(Math.max(0, i - 2), i).some(x => _MODAL_PRESCRICAO_RE.test(x)) ||
        tokens.slice(Math.max(0, i - 4), i).some(x => _INTRO_PRESCRICAO_RE.test(x))
      );
      const ehVerbo = _VERBO_PRESCRICAO_TOKEN_RE.test(tk) || ehInfComModalOuIntro;
      if (!ehVerbo) return false;
      if (/^(?:passar|passa|passe)$/.test(tk) && _PASSAR_LOCAL_PROX_RE.test(tokens[i + 1] || '')) return false;
      if (tk === 'passa' && tokens.slice(Math.max(0, i - 4), i).some(x => _PASSA_ALIVIO_ANTES_RE.test(x))) return false;
      if (/^(?:mantid[oa]s?|manter|mantem|mantenho|mantendo)$/.test(tk)) {
        for (let k = i + 1; k < Math.min(tokens.length, i + 4); k++) {
          if (_MANTER_OCULOS_RE.test(tokens[k])) continue;
          if (/^(?:oculos|grau|armacao|armacoes)$/.test(tokens[k])) return false;
          break;
        }
      }
      if (_VERBO_CONSUMO_PACIENTE_RE.test(tk)) {
        const janEu = tokens.slice(Math.max(0, i - 3), i);
        const idxEu = janEu.lastIndexOf('eu');
        if (idxEu !== -1 && !janEu.slice(idxEu + 1).some(x => _INTRO_PRESCRICAO_RE.test(x))) return false;
      }
      const janNeg = tokens.slice(Math.max(0, i - 4), i);
      if (janNeg.some(x => _NEGACAO_TOKEN_RE.test(x))) return false;
      if (_DEIXAR_DE_RE.test(janNeg.join(' '))) return false;
      return true;
    };

    const ehPerguntaAnamnese = (m, v) => {
      if (!_VERBO_ANAMNESE_INF_RE.test(tokens[v])) return false;
      if (tokens.slice(Math.max(0, v - 2), v).some(x => _AUX_PRESCRICAO_IMEDIATA_RE.test(x))) return false;
      const iniPar = Math.min(m, v);
      const fimPar = Math.max(m, v);
      const antesCurto = tokens.slice(Math.max(0, v - 6), v).join(' ');
      if (_HABITO_ANAMNESE_RE.test(antesCurto)) return true;
      const antesLongo = tokens.slice(Math.max(0, iniPar - 12), fimPar + 1).join(' ');
      if (_TRIAGEM_ANAMNESE_RE.test(antesLongo)) return true;
      const trechoLocal = tokens.slice(Math.max(0, iniPar - 6), Math.min(tokens.length, fimPar + 4)).join(' ');
      const temMedGenericoAlgum = /\balgum(?:a|as|ns)?\s+(?:remedios?|medicac(?:ao|oes)|medicamentos?|colirios?|pomadas?|comprimidos?)\b/.test(trechoLocal);
      if (/\b(?:voce|senhor|senhora)\s+(?:precisa|tem\s+que)\b/.test(antesLongo) && temMedGenericoAlgum) {
        return true;
      }
      if (!mencoesLexico.has(m) && temMedGenericoAlgum &&
          (/\b(?:precisa|tem\s+que)\b/.test(antesCurto) || /\bse\s+(?:eu\s+|voce\s+|o\s+senhor\s+|a\s+senhora\s+)?precisar\b/.test(antesCurto))) {
        return true;
      }
      return false;
    };

    for (const m of mencoes) {
      const ini = Math.max(0, m - _JANELA_PRESCRICAO_TOKENS);
      const fim = Math.min(tokens.length - 1, m + _JANELA_PRESCRICAO_TOKENS);
      if (tokens.slice(ini, fim + 1).some(x => _CONTEXTO_DE_EXAME_TOKEN_RE.test(x))) continue;
      for (let v = ini; v <= fim; v++) {
        if (v === m || !ehVerboDePrescricao(v)) continue;
        if (ehPerguntaAnamnese(m, v)) continue;
        if (!mencoesLexico.has(m) && _MED_GENERICO_SISTEMICO_RE.test(tokens[m])) {
          const ehMedicoExplicito = _VERBO_MEDICO_EXPLICITO_RE.test(tokens[v]) ||
            (tokens[v] === 'passar' && tokens.slice(Math.max(0, v - 2), v).some(x => /^(?:vou|vamos)$/.test(x)));
          if (!ehMedicoExplicito) {
            const janSist = tokens.slice(
              Math.max(0, Math.min(m, v) - 10),
              Math.min(tokens.length, Math.max(m, v) + 11)
            ).join(' ');
            if (_CONTEXTO_SISTEMICO_RE.test(janSist)) continue;
          }
        }
        const trecho = tokens.slice(Math.max(0, Math.min(m, v) - 2), Math.max(m, v) + 3).join(' ');
        cloned.suprimirTextoPadraoTratamento = true;
        _pushAviso(cloned,
          `Tratamento: a fala indica medicação ("…${trecho}…"), mas o campo ficou vazio. ` +
          'O texto "Sem prescrição de tratamento" NÃO foi escrito — preencha o tratamento manualmente.');
        log.push(`Texto padrão do tratamento suprimido — tratamento vazio com medicação prescrita/mantida na fala ("…${trecho}…")`);
        return;
      }
    }
  }

  /**
   * DIAGNÓSTICO [Med] — só log, nunca altera dado. Uma linha por consulta mostrando,
   * lado a lado, o que a fala cita, o que o modelo escreveu e o que sobrou depois dos
   * guards, para dizer ONDE um remédio dito se perdeu (decisão do modelo, guard ou
   * placeholder) sem deduzir pelo raciocínio. Nunca lança: log não pode quebrar a decisão.
   * @returns {string|null}
   */
  function _diagMedicacao(raw, cloned, ctx, guardsApplied) {
    try {
      if (!cloned || !cloned.dados) return null;
      const Lexico = typeof globalThis !== 'undefined' ? globalThis.MedicamentosLexico : null;
      const norm = (s) => Lexico ? Lexico.normalizarLexico(s) : String(s || '').toLowerCase();
      const fala = ctx.transcribedText || '';
      const falaN = norm(fala);

      const achados = Lexico ? Lexico.encontrarMedicamentos(fala) : [];
      const lexicoTxt = achados.map(a => `${a.principio} ("${a.termo}")`);

      // Palavras genéricas com ±4 palavras de contexto (janelas sobrepostas viram uma).
      const tokens = falaN.split(' ').map(tk => tk.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''));
      const janelas = [];
      let fimUltima = -1;
      tokens.forEach((tk, i) => {
        if (i <= fimUltima || !_MED_GENERICO_TOKEN_RE.test(tk)) return;
        const ini = Math.max(0, i - 4);
        const fim = Math.min(tokens.length - 1, i + 4);
        janelas.push(tokens.slice(ini, fim + 1).join(' '));
        fimUltima = fim;
      });
      const genericos = janelas.slice(0, 6).map(j => `"…${j}…"`);

      const v = (x) => {
        if (x == null || String(x).trim() === '') return '∅';
        const s = String(x).replace(/\s*\n\s*/g, ' ⏎ ');
        return JSON.stringify(s.length > 220 ? s.slice(0, 220) + '…' : s);
      };
      const antes = (raw && raw.dados) || {};
      const campo = (rotulo, a, b) => (a === b || (a == null && b == null) || String(a) === String(b))
        ? `${rotulo}=${v(b)}`
        : `${rotulo}=${v(a)} → ${v(b)}`;

      const d = cloned.dados;
      const emUsoAntes = antes.medicacoes_em_uso != null ? antes.medicacoes_em_uso : antes.uso;
      const emUsoDepois = d.medicacoes_em_uso != null ? d.medicacoes_em_uso : d.uso;
      const suspensoes = String(d.conduta || '').split('\n').filter(l => /suspend|suspens|interromp|parar/i.test(l));

      const guardsMed = (guardsApplied || [])
        .filter(g => /col[ií]rio|tratamento|medica|antibi|associa|protocolo|lubrific/i.test(String(g)))
        .map(g => String(g).slice(0, 160));

      const linhas = [
        `[Med] fala: lexico=[${lexicoTxt.join(', ')}] generico=[${genericos.join(' ; ')}]`,
        `      ${campo('em_uso', emUsoAntes, emUsoDepois)}`,
        `      ${campo('trat', antes.tratamento, d.tratamento)}`,
        `      conduta-suspensao=${suspensoes.length ? v(suspensoes.join(' ⏎ ')) : '∅'}`,
        `      guards-med=${guardsMed.length ? JSON.stringify(guardsMed) : '[]'}`,
      ];

      // Remédio do léxico dito e não nomeado em nenhum dos dois campos.
      const nomeados = norm(`${emUsoDepois || ''} ${d.tratamento || ''}`);
      const naoNomeados = achados.filter(a => !nomeados.includes(norm(a.principio).split(/[ +]/)[0]));
      if (naoNomeados.length) {
        linhas.push(`      ALERTA: fala cita ${naoNomeados.map(a => a.principio).join(', ')} e nem em_uso nem trat nomeiam`);
      }
      // Ponto A: o painel troca tratamento vazio por "Sem prescrição de tratamento" — salvo quando a
      // fala prescreve/mantém medicação (_guardTratamentoVazioComMedicacao): aí o campo fica vazio.
      if ((!d.tratamento || !String(d.tratamento).trim()) && (achados.length || genericos.length)) {
        linhas.push(cloned.suprimirTextoPadraoTratamento
          ? '      ATENÇÃO: trat vazio com medicação prescrita/mantida na fala — o painel NÃO vai escrever "Sem prescrição de tratamento"; o médico foi avisado para preencher'
          : '      ATENÇÃO: trat vazio com palavra de medicação na fala — o painel vai escrever "Sem prescrição de tratamento" (conferir se procede)');
      }
      return linhas.join('\n');
    } catch (e) {
      return `[Med] diagnóstico falhou (não-fatal): ${e && e.message}`;
    }
  }

  // ------------------------------------------------------------------
  // Tipos dos campos + isolamento dos guards (o motor NÃO pode falhar aberto)
  // ------------------------------------------------------------------
  // Antes: os guards rodavam em fila, sem isolamento. Uma exceção em qualquer um
  // derrubava buildDecision inteiro, e o painel recuava para a resposta CRUA do
  // modelo e a injetava — a rede contra alucinação sumia justamente quando o
  // modelo saía do formato. Bastava `diagnostico` vir como lista
  // (`diagnostico.split is not a function`).
  //
  // Agora: (1) os campos de `dados` são normalizados para texto antes dos guards;
  // (2) cada guard roda isolado — o que falha é registrado e os outros seguem;
  // (3) qualquer falha, ou campo em formato inesperado, levanta `segurarInjecao`,
  // e o painel mostra os campos para conferência em vez de injetar sozinho.

  function _achatarEmTexto(v, prefixo) {
    if (v == null) return '';
    if (typeof v !== 'object') return (prefixo ? prefixo + ': ' : '') + String(v);
    const linhas = [];
    if (Array.isArray(v)) {
      for (const item of v) { const t = _achatarEmTexto(item, prefixo); if (t) linhas.push(t); }
    } else {
      for (const k of Object.keys(v)) {
        const t = _achatarEmTexto(v[k], prefixo ? `${prefixo} ${k}` : k);
        if (t) linhas.push(t);
      }
    }
    return linhas.join('\n');
  }

  /**
   * O prompt declara TODO campo de `dados` como "string ou null". Lista de textos
   * é só outro jeito de escrever "um item por linha": une sem perda. Qualquer
   * outra forma (objeto, lista de objetos, número, booleano) vira texto no melhor
   * esforço e é devolvida como INESPERADA — o conteúdo pede olho humano.
   * @returns {string[]} nomes dos campos em formato inesperado
   */
  function _normalizarTiposDados(cloned, log) {
    const inesperados = [];
    const dados = cloned && cloned.dados;
    if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return inesperados;
    const textual = (x) => x == null || typeof x === 'string' || typeof x === 'number';
    for (const campo of Object.keys(dados)) {
      const v = dados[campo];
      if (v == null || typeof v === 'string') continue;
      if (Array.isArray(v) && v.every(textual)) {
        const texto = v.filter(x => x != null && String(x).trim()).map(String).join('\n');
        dados[campo] = texto || null;
        log.push(`[tipos] dados.${campo} veio como lista — unido em texto, um item por linha`);
        continue;
      }
      const forma = Array.isArray(v) ? 'lista de objetos' : typeof v;
      dados[campo] = _achatarEmTexto(v) || null;
      inesperados.push(campo);
      log.push(`[tipos] dados.${campo} veio em formato inesperado (${forma}) — convertido em texto; conferir antes de injetar`);
    }
    return inesperados;
  }

  function buildDecision(rawAIResponse, context) {
    const ctx = context || {};
    const cloned = _shallowCloneAIResponse(rawAIResponse);
    const guardsApplied = [];
    const guardsFalhos = [];
    let perguntas = [];

    // Executor isolado: um guard que lança não leva os outros junto.
    const rodar = (nome, fn) => {
      try {
        return fn();
      } catch (e) {
        const erro = (e && e.message) || String(e);
        guardsFalhos.push({ guard: nome.replace(/^_/, ''), erro });
        guardsApplied.push(`[FALHA] ${nome.replace(/^_/, '')} não rodou: ${erro}`);
        return undefined;
      }
    };

    // `lados` é da raiz; dentro de `dados` viraria "campo em formato inesperado".
    if (cloned && cloned.dados && cloned.dados.lados !== undefined) {
      if (cloned.lados === undefined) cloned.lados = cloned.dados.lados;
      delete cloned.dados.lados;
    }

    // Antes de qualquer guard: eles usam .split/.replace direto nos campos.
    const camposInesperados = rodar('_normalizarTiposDados', () => _normalizarTiposDados(cloned, guardsApplied)) || [];

    // Guard 0: ruído/incoerência — roda ANTES e fora do bloco dados (dados pode ser null)
    if (cloned) {
      rodar('_guardTranscricaoIncoerente', () => _guardTranscricaoIncoerente(cloned, ctx, guardsApplied));
      // Guard 7: fase 2 pós-dilatação. Fora do bloco `dados` porque
      // injectExamesNormais vive na raiz da resposta. Precede _reconcileInjectFlags.
      rodar('_guardExamesNormaisFase2', () => _guardExamesNormaisFase2(cloned, ctx, guardsApplied));
    }

    if (cloned && cloned.dados) {
      rodar('_guardDilatacao', () => _guardDilatacao(cloned, ctx, guardsApplied));
      rodar('_guardBlefariteLiteral', () => _guardBlefariteLiteral(cloned, ctx, guardsApplied));
      rodar('_guardAssociacaoATB', () => _guardAssociacaoATB(cloned, ctx, guardsApplied));
      rodar('_guardClasseAntibioticoSemFala', () => _guardClasseAntibioticoSemFala(cloned, ctx, guardsApplied));
      // Antes do 2e: ele copia linhas de medicacoes_em_uso para o tratamento, e a
      // cópia tem que levar o nome, não a classe (log 2026-11-09).
      rodar('_guardMedicacaoDeOutraPessoa', () => _guardMedicacaoDeOutraPessoa(cloned, ctx, guardsApplied));
      rodar('_guardMedicamentoNomeadoNaFala', () => _guardMedicamentoNomeadoNaFala(cloned, ctx, guardsApplied));
      rodar('_guardColirioMantidoSemTratamento', () => _guardColirioMantidoSemTratamento(cloned, ctx, guardsApplied));
      // Depois do rebaixamento da "Associação": promove o colírio genérico da
      // blefarite ao protocolo declarado (Tobramicina + dexametasona).
      rodar('_guardBlefariteSequenciaPadrao', () => _guardBlefariteSequenciaPadrao(cloned, ctx, guardsApplied));
      rodar('_guardColirioBlefariteProtocolo', () => _guardColirioBlefariteProtocolo(cloned, ctx, guardsApplied));
      // O inverso: a linha do protocolo que o modelo escreveu sem colírio na fala sai.
      rodar('_guardColirioBlefariteSemPrescricao', () => _guardColirioBlefariteSemPrescricao(cloned, ctx, guardsApplied));
      rodar('_guardCondutaContaminada', () => _guardCondutaContaminada(cloned, ctx, guardsApplied));
      // Depois da contaminada (traz o lubrificante da conduta) e do protocolo da
      // blefarite (que ainda lê "Lubrificante ocular" como não-colírio).
      rodar('_guardLubrificanteGenerico', () => _guardLubrificanteGenerico(cloned, ctx, guardsApplied));
      rodar('_guardBlefaritePadrao', () => _guardBlefaritePadrao(cloned, ctx, guardsApplied));
      // Depois de TODOS os guards de medicação: só avisa da linha que ninguém nomeou.
      rodar('_avisoTratamentoSemNomeRemedioEmUso', () => _avisoTratamentoSemNomeRemedioEmUso(cloned, ctx, guardsApplied));
      // Antes do guard de presbiopia: PADRAO_MULTIFOCAL lê a conduta, e uma
      // conduta com tipo fabricado arrastaria H524 junto (log 2026-08-05).
      rodar('_guardMultifocalSemEvidencia', () => _guardMultifocalSemEvidencia(cloned, ctx, guardsApplied));
      rodar('_guardManutencaoOculos', () => _guardManutencaoOculos(cloned, ctx, guardsApplied));
      rodar('_guardAntecedenteFamiliarDeslocado', () => _guardAntecedenteFamiliarDeslocado(cloned, ctx, guardsApplied));
      rodar('_guardAntecedentesNegativaFabricada', () => _guardAntecedentesNegativaFabricada(cloned, ctx, guardsApplied));
      rodar('_guardComorbidadesNegativaFabricada', () => _guardComorbidadesNegativaFabricada(cloned, ctx, guardsApplied));
      rodar('_guardFamiliaresNegativaFabricada', () => _guardFamiliaresNegativaFabricada(cloned, ctx, guardsApplied));
      // Antes do guard de presbiopia: o veto de pseudofacia bilateral é regente
      // lá dentro — desfazer a lente depois deixaria a H52.4 apagada por uma
      // pseudofacia que já não existe (log 2026-09-02).
      rodar('_guardPseudofaciaSemEvidencia', () => _guardPseudofaciaSemEvidencia(cloned, ctx, guardsApplied));
      rodar('_guardNervoOpticoSemEvidencia', () => _guardNervoOpticoSemEvidencia(cloned, ctx, guardsApplied));
      rodar('_guardNervoSemLateralidadeAO', () => _guardNervoSemLateralidadeAO(cloned, ctx, guardsApplied));
      perguntas = rodar('_guardLadoDaAnamnese', () => _guardLadoDaAnamnese(cloned, ctx, guardsApplied)) || [];
      // Guard de óculos e presbiopia só se não há dilatação
      const flags = ctx.hookFlags || {};
      const dilatacao = !!(cloned.dilatacaoDetectada || flags.dilatacaoDetectada);
      if (!dilatacao) {
        rodar('_guardOculosNaConduta', () => _guardOculosNaConduta(cloned, ctx, guardsApplied));
        rodar('_guardPresbiopiaObrigatoria', () => _guardPresbiopiaObrigatoria(cloned, ctx, guardsApplied));
      }
      // POR ÚLTIMO no bloco `dados`: guards acima reescrevem o texto da
      // biomicroscopia (blefarite literal, lente narrativa da pseudofacia).
      // Reordenar antes deixaria a reescrita pousando na ordem antiga.
      rodar('_ordenaOlhosODPrimeiro', () => _ordenaOlhosODPrimeiro(cloned, guardsApplied));
      // Depois de TODO guard que pode esvaziar o tratamento (2c remove linha; dilatação zera):
      // tratamento vazio + medicação prescrita/mantida na fala = o painel não escreve o texto padrão.
      rodar('_guardTratamentoVazioComMedicacao', () => _guardTratamentoVazioComMedicacao(cloned, ctx, guardsApplied));
      rodar('_sombraMedicamentos', () => _sombraMedicamentos(cloned, ctx, guardsApplied));
    }

    // Se a reconciliação falhar, nenhum template é injetado: é o lado seguro.
    const injectFlags = rodar('_reconcileInjectFlags', () => _reconcileInjectFlags(cloned || {}, ctx)) || {
      injectExamesNormais: false,
      injectBlefarite: false,
      dilatacao: !!((cloned && cloned.dilatacaoDetectada) || (ctx.hookFlags && ctx.hookFlags.dilatacaoDetectada)),
      blefariteDescritaNoExame: false,
    };
    rodar('_avisoBiomicroscopiaOrfa', () => _avisoBiomicroscopiaOrfa(rawAIResponse, cloned, injectFlags, ctx, guardsApplied));
    // Depois dos guards que podem ZERAR a fundoscopia (dilatação, fase 2): não avisar
    // sobre um texto que nem vai ser injetado.
    rodar('_avisoFundoscopiaInterpretativa', () => _avisoFundoscopiaInterpretativa(cloned, guardsApplied));

    const requestId = ctx.requestId ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `de-${Date.now()}-${Math.random().toString(36).slice(2)}`);

    const metadata = {
      requestId,
      timestamp:     new Date().toISOString(),
      engineVersion: ENGINE_VERSION,
      tipoConsulta:  ctx.tipoConsulta || (rawAIResponse && rawAIResponse.tipo_consulta) || null,
    };

    // Verificação incompleta = o painel não injeta sozinho (ver bloco de isolamento).
    const motivos = [];
    if (guardsFalhos.length) {
      motivos.push(`${guardsFalhos.length} verificação(ões) automática(s) não rodaram (${guardsFalhos.map(f => f.guard).join(', ')})`);
    }
    if (camposInesperados.length) {
      motivos.push(`campo(s) em formato inesperado: ${camposInesperados.join(', ')}`);
    }

    return {
      clonedAIResponse: cloned,
      injectFlags,
      guardsApplied,
      guardsFalhos,
      perguntasLado: perguntas,
      camposInesperados,
      segurarInjecao: motivos.length > 0,
      motivoSegurar: motivos.length ? motivos.join('; ') : null,
      diagMedicacao: _diagMedicacao(rawAIResponse, cloned, ctx, guardsApplied),
      avisos: (cloned && Array.isArray(cloned.avisos)) ? cloned.avisos : [],
      metadata,
    };
  }

  const api = { buildDecision, perguntasLado, aplicarLado, aplicarLados };

  // Export universal — funciona em service worker, sidepanel e Node tests.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.DecisionEngine = api;
  } else if (typeof window !== 'undefined') {
    window.DecisionEngine = api;
  } else if (typeof self !== 'undefined') {
    self.DecisionEngine = api;
  }
})(typeof self !== 'undefined' ? self : this);
