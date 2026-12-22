/**
 * LÉXICO DE MEDICAMENTOS OFTALMOLÓGICOS — dados puros, fora de qualquer prompt.
 * ============================================================================
 *
 * Fonte autoritativa de "o que o médico disse" → princípio ativo. Corrigir um
 * nome (marca nova, variante de ASR vista num log) é editar UMA linha aqui; o
 * agente de medicamentos e os testes leem este arquivo.
 *
 * Cada entrada:
 *   id         — chave estável (usada nos testes e no corpus)
 *   principio  — nome registrado no prontuário (princípio ativo, já formatado)
 *   classe     — 'hipotensor' | 'lubrificante' | 'corticoide' | 'antibiotico' |
 *                'associacao_atb_cortic' | 'aine' | 'antialergico' |
 *                'imunomodulador' | 'antiviral' | 'ciclopegico' |
 *                'aprendido' (lido da embalagem, princípio fora das classes acima)
 *   nomes      — palavras que o médico pronuncia (princípio e marcas), SEM acento
 *   marcas     — subconjunto de `nomes` que são NOME COMERCIAL, com a grafia de exibição.
 *                Marca dita vai entre parênteses depois do princípio:
 *                "Vigadexa" → "Moxifloxacino + dexametasona (Vigadexa)". Princípio
 *                dito sozinho NÃO ganha marca (nunca se completa o que não foi dito).
 *   asr        — fragmentos de REGEX para variantes que o reconhecedor de voz
 *                produz ("trometolou"). Casados sobre texto normalizado.
 *   restaurar  — true: a transcrição enviada ao modelo recebe o nome certo no lugar
 *                das variantes de "asr" (ver restaurarVariantesAsr).
 *   radicais   — pedaços que bastam para dizer que o remédio foi CITADO ("cipro",
 *                "tobra"). Só reconhecem; nunca são usados para nomear.
 *   notaPrompt — observação que acompanha a entrada na base de marcas do prompt.
 *
 * UMA LISTA SÓ (2026-11-11): este arquivo é a única lista de nomes de remédio do
 * projeto. A base de marcas do prompt (montarBaseDoPrompt) e as listas dos guards
 * do DecisionEngine (fonteDeClasse, fonteDoRemedio) são GERADAS daqui. Antes havia
 * listas escritas à mão em outros arquivos, e elas divergiam: uma reconhecia 14 dos
 * 84 nomes daqui, outra escrevia "fluorometolon" onde aqui está "Fluormetolona".
 * O teste [LEXICO-UNICO-1] barra lista nova de remédios fora deste arquivo.
 *
 * Matching: texto normalizado (minúsculo, sem acento) com fronteira de palavra.
 * Entradas mais específicas (associações) vêm ANTES das simples: o primeiro
 * casamento numa posição vence.
 */
'use strict';

// Registro do lubrificante quando o médico diz só "lubrificante(s)". O DecisionEngine
// lê esta constante daqui (não há mais cópia).
const LUBRIFICANTE_PADRAO = 'Carmelose sódica ou hialuronato de sódio';

const MEDICAMENTOS_LEXICO = [
  // ── Associações antibiótico + corticoide (antes dos componentes isolados) ──
  { id: 'vigadexa',   principio: 'Moxifloxacino + dexametasona', classe: 'associacao_atb_cortic', nomes: ['vigadexa'], marcas: ['Vigadexa'], asr: [] },
  { id: 'tobradex',   principio: 'Tobramicina + dexametasona',   classe: 'associacao_atb_cortic', nomes: ['tobradex', 'tobracort'], marcas: ['Tobradex', 'Tobracort'], asr: ['tobra\\s*-?\\s*dexa\\w*'],
    notaPrompt: 'também dito "Tobramicina-Dexa"' },
  { id: 'maxitrol',   principio: 'Neomicina + polimixina B + dexametasona', classe: 'associacao_atb_cortic', nomes: ['maxitrol'], marcas: ['Maxitrol'], asr: [] },
  { id: 'cilodex',    principio: 'Ciprofloxacino + dexametasona', classe: 'associacao_atb_cortic', nomes: ['cilodex', 'duodex', 'maxiflox-d', 'maxiflox d'], marcas: ['Cilodex', 'Duodex', 'Maxiflox-D'], asr: [] },

  // ── Glaucoma: associações ──
  { id: 'combigan',   principio: 'Brimonidina + timolol',  classe: 'hipotensor', nomes: ['combigan'], marcas: ['Combigan'], asr: [] },
  { id: 'cosopt',     principio: 'Dorzolamida + timolol',  classe: 'hipotensor', nomes: ['cosopt', 'drusolol lc', 'drusolol'], marcas: ['Cosopt', 'Drusolol LC', 'Drusolol'], asr: [] },
  { id: 'ganfort',    principio: 'Bimatoprosta + timolol', classe: 'hipotensor', nomes: ['ganfort'], marcas: ['Ganfort'], asr: [] },

  // ── Glaucoma: monoterapias ──
  { id: 'latanoprosta', principio: 'Latanoprosta', classe: 'hipotensor', nomes: ['latanoprosta', 'xalatan', 'xalaprost', 'volata'], marcas: ['Xalatan', 'Xalaprost', 'Volata'], asr: [] },
  { id: 'travoprosta',  principio: 'Travoprosta',  classe: 'hipotensor', nomes: ['travoprosta', 'travatan'], marcas: ['Travatan'], asr: [] },
  // ASR (log 2026-11-09): "bimatoprosta com timolol" saiu como "bimato à próstata com timol" e
  // "hematotrófico continua lol". `restaurar` = a transcrição enviada ao modelo recebe o nome certo.
  // Log 2026-12-02: "bridematoprosta com timolol" — qualquer palavra com "matoprost" é bimatoprosta
  // (também cobre "havia matoprosta" → "matoprosta").
  { id: 'bimatoprosta', principio: 'Bimatoprosta', classe: 'hipotensor', nomes: ['bimatoprosta', 'lumigan', 'visan'], marcas: ['Lumigan', 'Visan'],
    asr: ['bimato\\w*(?:\\s+(?:a|e|de)?\\s*prosta\\w*)?', '\\w*matoprost\\w*', 'hematotr\\w*'], restaurar: true },
  // "trometolol"/"timetolol" são TIMOLOL (caso Consulta 4, 2026-10-26). Ficam aqui, e não só
  // na correção de ASR do agente de entrevista: o curinga do cetorolaco ("trometol…", mais
  // abaixo) pegava "trometolol", e os guards — que leem a fala crua — nomeavam Cetorolaco
  // enquanto o modelo recebia "timolol" (revisão 2026-11-10). O timolol vem ANTES do
  // cetorolaco na lista, então a forma exata vence o curinga. "trometolou" segue cetorolaco.
  { id: 'timolol',      principio: 'Timolol',      classe: 'hipotensor', nomes: ['timolol', 'timoptol', 'glaucotrat'], marcas: ['Timoptol', 'Glaucotrat'],
    asr: ['timol\\w*', 'lol', 'trometolol', 'timetolol'], restaurar: true },
  { id: 'brimonidina',  principio: 'Brimonidina',  classe: 'hipotensor', nomes: ['brimonidina', 'alphagan'], marcas: ['Alphagan'], asr: ['brimo\\s+nidina'], restaurar: true },
  { id: 'dorzolamida',  principio: 'Dorzolamida',  classe: 'hipotensor', nomes: ['dorzolamida', 'trusopt', 'ocupress'], marcas: ['Trusopt', 'Ocupress'], asr: ['dorzo\\s+lamida'], restaurar: true },
  { id: 'brinzolamida', principio: 'Brinzolamida', classe: 'hipotensor', nomes: ['brinzolamida', 'azopt'], marcas: ['Azopt'], asr: [] },

  // ── Corticoides ──
  { id: 'dexametasona',  principio: 'Dexametasona',  classe: 'corticoide', nomes: ['dexametasona', 'maxidex'], marcas: ['Maxidex'], asr: [] },
  { id: 'prednisolona',  principio: 'Prednisolona',  classe: 'corticoide', nomes: ['prednisolona', 'pred fort', 'predfort', 'visiopred'], marcas: ['Pred Fort', 'Predfort', 'Visiopred'], asr: [] },
  { id: 'fluormetolona', principio: 'Fluormetolona', classe: 'corticoide', nomes: ['fluormetolona', 'fml', 'flutinol'], marcas: ['FML', 'Flutinol'], asr: [] },
  { id: 'loteprednol',   principio: 'Loteprednol',   classe: 'corticoide', nomes: ['loteprednol', 'loteprol'], marcas: ['Loteprol'], asr: [] },

  // ── Antibióticos ──
  { id: 'gatifloxacino',  principio: 'Gatifloxacino',  classe: 'antibiotico', nomes: ['gatifloxacino', 'zymar'], marcas: ['Zymar'], asr: [], radicais: ['gatiflox'] },
  { id: 'moxifloxacino',  principio: 'Moxifloxacino',  classe: 'antibiotico', nomes: ['moxifloxacino', 'vigamox', 'zanty', 'oftalmox'], marcas: ['Vigamox', 'Zanty', 'Oftalmox'], asr: [], radicais: ['moxifl'] },
  { id: 'tobramicina',    principio: 'Tobramicina',    classe: 'antibiotico', nomes: ['tobramicina', 'tobrex', 'tobracin'], marcas: ['Tobrex', 'Tobracin'], asr: ['tropa\\s+d[oa]\\s+ensino'] /* log 2026-12-11: 'associacao de tropa do ensino com corticoide' */, radicais: ['tobra'] },
  { id: 'ciprofloxacino', principio: 'Ciprofloxacino', classe: 'antibiotico', nomes: ['ciprofloxacino', 'ciloxan'], marcas: ['Ciloxan'], asr: [], radicais: ['cipro'] },
  { id: 'ofloxacino',     principio: 'Ofloxacino',     classe: 'antibiotico', nomes: ['ofloxacino', 'oflox'], marcas: ['Oflox'], asr: [] },
  { id: 'vancomicina',    principio: 'Vancomicina',    classe: 'antibiotico', nomes: ['vancomicina', 'vancocin'], marcas: ['Vancocin'], asr: [] },

  // ── AINEs ──
  // "trometamol/trometamina" é o sufixo do cetorolaco; o ASR devolve "trometolou"
  // (log 2026-10-22: retirada de corpo estranho, "3 vezes ao dia por 5 dias").
  { id: 'cetorolaco',  principio: 'Cetorolaco',  classe: 'aine', nomes: ['cetorolaco', 'acular', 'cetrolac md', 'cetrolac', 'terolac', 'optilar'], marcas: ['Acular', 'Cetrolac MD', 'Cetrolac', 'Terolac', 'Optilar'], asr: ['trometa\\w*', 'trometo\\w*', 'trometol\\w*'],
    notaPrompt: '"trometamol"/"trometamina"/"trometamino" e variantes de ASR como "trometolou" são o Cetorolaco trometamina — o sufixo trometamina é do cetorolaco' },
  { id: 'nepafenaco',  principio: 'Nepafenaco',  classe: 'aine', nomes: ['nepafenaco', 'nevanac'], marcas: ['Nevanac'], asr: [] },
  { id: 'diclofenaco', principio: 'Diclofenaco', classe: 'aine', nomes: ['diclofenaco', 'still'], marcas: ['Still'], asr: [] },

  // ── Antialérgicos ──
  { id: 'olopatadina', principio: 'Olopatadina', classe: 'antialergico', nomes: ['olopatadina', 'patanol'], marcas: ['Patanol'], asr: [] },
  { id: 'cetotifeno',  principio: 'Cetotifeno',  classe: 'antialergico', nomes: ['cetotifeno', 'zaditen'], marcas: ['Zaditen'], asr: [] },
  { id: 'alcaftadina', principio: 'Alcaftadina', classe: 'antialergico', nomes: ['alcaftadina', 'lastacaft'], marcas: ['Lastacaft'], asr: [] },
  { id: 'pemirolaste', principio: 'Pemirolaste', classe: 'antialergico', nomes: ['pemirolaste', 'alegysal'], marcas: ['Alegysal'], asr: [] },

  // ── Imunomoduladores / olho seco ──
  { id: 'ciclosporina', principio: 'Ciclosporina', classe: 'imunomodulador', nomes: ['ciclosporina', 'restasis', 'ikervis'], marcas: ['Restasis', 'Ikervis'], asr: [] },

  // ── Lubrificantes ──
  // Princípio DITO (carmelose, hialuronato) é registrado como dito. Marca dita NÃO
  // autoriza princípio — as marcas não têm princípio único mapeado com segurança — então
  // vira a classe + a marca entre parênteses: "Lubrificante ocular (Systane)".
  //
  // PROTOCOLO DECLARADO (2026-11-05): quando o médico diz a palavra "lubrificante(s)" na
  // conduta, sem marca nem princípio, o registro é LUBRIFICANTE_PADRAO — a escolha dele
  // entre os dois genéricos equivalentes, não uma inferência do diagnóstico.
  { id: 'carmelose',   principio: 'Carmelose',   classe: 'lubrificante', nomes: ['carmelose'],   marcas: [], asr: [] },
  { id: 'hialuronato', principio: 'Hialuronato', classe: 'lubrificante', nomes: ['hialuronato'], marcas: [], asr: [] },
  { id: 'lubrificante_padrao', principio: LUBRIFICANTE_PADRAO, classe: 'lubrificante',
    nomes: ['lubrificante', 'lubrificantes'], marcas: [], asr: [] },
  { id: 'lubrificante', principio: 'Lubrificante ocular', classe: 'lubrificante',
    nomes: ['systane', 'hylo', 'hyabak', 'artelac', 'optive fusion', 'optive', 'refresh', 'lacrifilm', 'plenigell', 'lagrima artificial', 'lagrimas artificiais',
      // Termos LEIGOS do paciente (2026-11-15): só frases com o produto; "lágrima" solta é sintoma (lacrimejamento) e NÃO entra.
      'colirio de lagrima', 'colirio para limpar o olho', 'colirio pra limpar o olho', 'colirio para limpar', 'colirio pra limpar',
      'colirio para hidratar', 'colirio pra hidratar', 'colirio para lubrificar', 'colirio pra lubrificar'],
    marcas: ['Systane', 'Hylo', 'Hyabak', 'Artelac', 'Optive Fusion', 'Optive', 'Refresh', 'Lacrifilm', 'Plenigell'], asr: [] },

  // ── Antivirais ──
  { id: 'aciclovir', principio: 'Aciclovir', classe: 'antiviral', nomes: ['aciclovir', 'zovirax'], marcas: ['Zovirax'], asr: [] },

  // ── Ciclopégicos / midriáticos ──
  { id: 'atropina',   principio: 'Atropina',   classe: 'ciclopegico', nomes: ['atropina'], asr: [] },
  { id: 'tropicamida', principio: 'Tropicamida', classe: 'ciclopegico', nomes: ['tropicamida'], asr: [] },

  // ── Lidos da embalagem (gaveta de amostras, 2026-12-22): só reconhecidos, nenhum guard os usa para nomear ──
  { id: 'dexpantenol', principio: 'Dexpantenol', classe: 'aprendido', nomes: ['dexpantenol', 'epithelize'], marcas: ['Epithelize'], asr: [] },
  { id: 'luteal', principio: 'Luteína + zeaxantina + vitaminas e minerais', classe: 'aprendido', nomes: ['luteal'], marcas: ['Luteal'], asr: [] },
];

/**
 * AMOSTRAS GRÁTIS que o médico tem para entregar (foto da gaveta, 2026-12-22). É o que o
 * painel mostra em "Amostras disponíveis"; não entra no prompt nem decide tratamento.
 * Atualizar = editar aqui. O que acabou o médico desmarca no painel (CHAVE_AMOSTRAS_EM_FALTA).
 * "Druse" NÃO tem entrada no léxico de propósito: o médico diz "druse" para a drusa da
 * retina, e o achado viraria remédio.
 */
const AMOSTRAS_GRATIS = [
  { grupo: 'Anti-inflamatório (cetorolaco)', marca: 'Cetrolac', principio: 'Cetorolaco', concentracao: '5 mg/mL' },
  { grupo: 'Anti-inflamatório (cetorolaco)', marca: 'Cetrolac MD', principio: 'Cetorolaco', concentracao: '4 mg/mL' },
  { grupo: 'Anti-inflamatório (cetorolaco)', marca: 'Optilar', principio: 'Cetorolaco', concentracao: '4 mg/mL' },
  { grupo: 'Anti-inflamatório (cetorolaco)', marca: 'Optilar', principio: 'Cetorolaco', concentracao: '5 mg/mL' },
  { grupo: 'Anti-inflamatório (cetorolaco)', marca: 'Terolac', principio: 'Cetorolaco', concentracao: '5 mg/mL' },
  { grupo: 'Corticoide', marca: 'Flutinol', principio: 'Fluormetolona', concentracao: '1 mg/mL' },
  { grupo: 'Corticoide', marca: 'Visiopred', principio: 'Prednisolona', concentracao: '10 mg/mL' },
  { grupo: 'Antibiótico', marca: 'Oftalmox', principio: 'Moxifloxacino', concentracao: '5 mg/mL' },
  { grupo: 'Antibiótico', marca: 'Zanty', principio: 'Moxifloxacino', concentracao: '5 mg/mL' },
  { grupo: 'Antibiótico', marca: 'Tobracin', principio: 'Tobramicina', concentracao: '3 mg/mL' },
  { grupo: 'Antibiótico + corticoide', marca: 'Duodex', principio: 'Ciprofloxacino + dexametasona', concentracao: '3,5 mg/mL + 1 mg/mL' },
  { grupo: 'Antibiótico + corticoide', marca: 'Maxiflox-D', principio: 'Ciprofloxacino + dexametasona', concentracao: '3,5 mg/mL + 1 mg/mL' },
  { grupo: 'Glaucoma', marca: 'Drusolol LC', principio: 'Dorzolamida + timolol', concentracao: '20 mg/mL + 5 mg/mL' },
  { grupo: 'Glaucoma', marca: 'Ocupress', principio: 'Dorzolamida', concentracao: '2%' },
  { grupo: 'Glaucoma', marca: 'Visan', principio: 'Bimatoprosta', concentracao: '0,3 mg/mL' },
  { grupo: 'Glaucoma', marca: 'Volata', principio: 'Latanoprosta', concentracao: '50 mcg/mL' },
  { grupo: 'Lubrificante e regenerador', marca: 'Plenigell', principio: 'Carmelose sódica', concentracao: '5 mg/mL' },
  { grupo: 'Lubrificante e regenerador', marca: 'Epithelize', principio: 'Dexpantenol', concentracao: '50 mg/g' },
  { grupo: 'Suplemento (cápsulas)', marca: 'Druse', principio: 'Luteína + zeaxantina + vitaminas e minerais', concentracao: '' },
  { grupo: 'Suplemento (cápsulas)', marca: 'Luteal', principio: 'Luteína + zeaxantina + vitaminas e minerais', concentracao: '' },
];
const CHAVE_AMOSTRAS_EM_FALTA = '_shospAmostrasEmFalta';

/** Minúsculo, sem acento, espaços colapsados — a forma em que tudo é comparado. */
function normalizarLexico(texto) {
  return String(texto || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Chave de comparação de marca: sem acento, minúscula e sem espaços ("Pred Fort" = "predfort").
function _chaveMarca(s) {
  return normalizarLexico(s).replace(/[\s-]+/g, '');
}

/** Grafia de exibição da marca se o termo dito é um nome comercial da entrada; senão null. */
function _marcaDita(entrada, termo) {
  const k = _chaveMarca(termo);
  return (entrada.marcas || []).find(m => _chaveMarca(m) === k) || null;
}

/** Nome como vai para o prontuário: princípio ativo + marca dita entre parênteses. */
function nomeRegistrado(achado) {
  return achado.marca ? `${achado.principio} (${achado.marca})` : achado.principio;
}

function _escapar(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Regex por entrada, montada uma vez. Nomes literais + fragmentos de ASR.
function _regexDaEntrada(e) {
  const partes = [...e.nomes.map(n => _escapar(normalizarLexico(n)).replace(/ /g, '\\s+')), ...e.asr];
  return new RegExp(`\\b(?:${partes.join('|')})\\b`, 'g');
}
const _REGEX_POR_ID = new Map(MEDICAMENTOS_LEXICO.map(e => [e.id, _regexDaEntrada(e)]));

// ============================================================================
// REMÉDIOS APRENDIDOS PELA CÂMERA (2026-12-22)
// ============================================================================
// O médico lê a embalagem, confirma o nome no painel, e o remédio entra na lista. Fica
// em chrome.storage.local (CHAVE_APRENDIDOS) e é recarregado ao abrir o painel; dá para
// tirar em config.html. Aqui só entra nome, nunca dado de paciente.
//   - marca nova de princípio conhecido: entra na entrada que já existe (herda a classe);
//   - marca nova de lubrificante: entra nas marcas de lubrificante, sem princípio;
//   - princípio desconhecido: classe 'aprendido', que NENHUM guard usa para nomear linha
//     de tratamento (pode ser remédio sistêmico).
const CHAVE_APRENDIDOS = '_shospRemediosAprendidos';
const _aprendidos = [];
let _versaoLexico = 0; // muda a cada nome aprendido: quem guarda regex pronta refaz

function _nomeAprendivel(v) {
  const s = String(v || '').replace(/\s+/g, ' ').trim();
  return s.length >= 4 && s.length <= 80 && /^[\p{L}\d][\p{L}\d +\-.,/]*$/u.test(s) ? s : '';
}

/** @returns {boolean} true se o nome era novo e entrou na lista */
function aprenderMedicamento(remedio) {
  const principio = _nomeAprendivel(remedio && remedio.principio);
  const marca = _nomeAprendivel(remedio && remedio.marca);
  if (!principio && !marca) return false;
  if (_chaveMarca(marca || principio) === 'druse') return false; // igual ao achado da retina (ver AMOSTRAS_GRATIS)
  const conhecido = n => MEDICAMENTOS_LEXICO.some(e =>
    [...e.nomes, ...(e.marcas || [])].some(x => _chaveMarca(x) === _chaveMarca(n)));
  if (marca && conhecido(marca)) return false;

  const partes = s => normalizarLexico(s).split(/\s*\+\s*/).filter(Boolean).sort();
  const comps = partes(principio);
  // "Timolol maleato" e "Hialuronato de sódio" são o princípio da lista com o sal.
  let entrada = comps.length ? MEDICAMENTOS_LEXICO.find(e => {
    const p = partes(e.principio);
    return p.length === comps.length && p.every((x, i) => (comps[i] + ' ').startsWith(x + ' '));
  }) : null;
  const ehLubrificante = (entrada && entrada.classe === 'lubrificante') ||
    (comps.length > 0 && comps.every(c => EXTRAS_DE_CLASSE.lubrificante.some(x => c.includes(x))));
  if (ehLubrificante) entrada = MEDICAMENTOS_LEXICO.find(e => e.classe === 'lubrificante' && (e.marcas || []).length);

  if (entrada) {
    if (!marca) return false;
    entrada.marcas = [...(entrada.marcas || []), marca];
    entrada.nomes = [...entrada.nomes, normalizarLexico(marca)];
  } else {
    const nomes = [principio, marca].filter(n => n && !conhecido(n)).map(normalizarLexico);
    if (!nomes.length) return false;
    entrada = {
      id: 'camera_' + _chaveMarca(marca || principio), principio: principio || marca, classe: 'aprendido',
      nomes: [...new Set(nomes)], marcas: principio && marca ? [marca] : [], asr: [],
    };
    // Associação antes dos componentes, como no resto da lista.
    if (comps.length > 1) MEDICAMENTOS_LEXICO.unshift(entrada);
    else MEDICAMENTOS_LEXICO.push(entrada);
  }
  _REGEX_POR_ID.set(entrada.id, _regexDaEntrada(entrada));
  _aprendidos.push({ principio, marca });
  _versaoLexico++;
  return true;
}

function versaoLexico() { return _versaoLexico; }

/**
 * Acha os remédios do léxico num texto, na ordem em que aparecem.
 * Num mesmo trecho, a entrada mais específica (a primeira da lista) vence: o
 * "Vigadexa" não vira também "dexametasona".
 * @returns {Array<{id, principio, classe, termo, marca, indice}>}
 */
function encontrarMedicamentos(texto) {
  const t = normalizarLexico(texto);
  const achados = [];
  const ocupado = []; // [ini, fim) já reivindicados por entrada mais específica
  for (const entrada of MEDICAMENTOS_LEXICO) {
    const re = new RegExp(_REGEX_POR_ID.get(entrada.id).source, 'g');
    let m;
    while ((m = re.exec(t))) {
      const ini = m.index;
      const fim = ini + m[0].length;
      if (ocupado.some(([a, b]) => ini < b && fim > a)) continue;
      ocupado.push([ini, fim]);
      achados.push({ id: entrada.id, principio: entrada.principio, classe: entrada.classe, termo: m[0], marca: _marcaDita(entrada, m[0]), indice: ini });
    }
  }
  return achados.sort((a, b) => a.indice - b.indice);
}

/**
 * Reescreve, na transcrição que vai ao modelo, as variantes de ASR das entradas
 * marcadas `restaurar` pelo nome certo ("bimato à próstata" → "bimatoprosta").
 * Só reconhecimento fonético do que foi PRONUNCIADO — nunca dedução por diagnóstico.
 *
 * Casa numa cópia sem acento e minúscula ALINHADA caractere a caractere com o
 * original (os espaços não são colapsados) e troca só os trechos casados; todo o
 * resto do texto volta idêntico. Antes, a função desistia em silêncio se o texto
 * tivesse espaço duplo, espaço nas pontas ou quebra de linha — e a transcrição da
 * fase 2 da dilatação sempre tem quebra de linha (revisão 2026-11-10).
 * @returns {{texto: string, trocas: Array<{de: string, para: string}>}}
 */
function restaurarVariantesAsr(texto) {
  const original = String(texto || '');
  const COMBINANTE = /[\u0300-\u036f]/;
  let norm = '';
  const mapa = []; // mapa[i] = posição, no original, do i-ésimo caractere de `norm`
  for (let i = 0; i < original.length; i++) {
    const c = original[i].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    for (let k = 0; k < c.length; k++) { norm += c[k]; mapa.push(i); }
  }
  const alvos = [];
  for (const entrada of MEDICAMENTOS_LEXICO) {
    if (!entrada.restaurar || !entrada.asr || !entrada.asr.length) continue;
    const re = new RegExp(`\\b(?:${entrada.asr.join('|')})\\b`, 'g');
    let m;
    while ((m = re.exec(norm))) {
      if (!m[0].length) { re.lastIndex++; continue; }
      const ini = mapa[m.index];
      let fim = mapa[m.index + m[0].length - 1] + 1;
      while (fim < original.length && COMBINANTE.test(original[fim])) fim++; // acento solto do último caractere
      if (alvos.some(a => ini < a.fim && fim > a.ini)) continue;
      const de = original.slice(ini, fim);
      // Trecho que já está certo também reserva o lugar: outra entrada não o reescreve.
      alvos.push({ ini, fim, de, para: entrada.nomes[0], certo: normalizarLexico(de) === entrada.nomes[0] });
    }
  }
  const trocar = alvos.filter(a => !a.certo).sort((a, b) => b.ini - a.ini);
  let out = original;
  for (const a of trocar) out = out.slice(0, a.ini) + a.para + out.slice(a.fim);
  return { texto: out, trocas: trocar.slice().reverse().map(a => ({ de: a.de, para: a.para })) };
}

// ============================================================================
// LISTAS GERADAS — tudo o que os guards e o prompt precisam saber de nomes sai daqui
// ============================================================================

/** Como a FALA diz a classe sem nomear o remédio (fragmentos de regex, texto normalizado). */
const PALAVRAS_DE_CLASSE = {
  antibiotico:  'antibi|\\batb\\b',
  hipotensor:   'pressao|glaucoma|hipotensor',
  antialergico: 'alergi|antial',
  corticoide:   'corticoid|cortison',
  aine:         'inflama',
  lubrificante: 'lubrific|lagrima|hidrat',
};

/**
 * Remédios RECONHECIDOS como da classe, mas que NUNCA nomeiam nada: não têm entrada
 * acima (o princípio não foi conferido pelo médico). Servem só para os guards saberem
 * que "a fala citou um antibiótico" ou "a linha já tem um corticoide". São radicais,
 * sem a terminação. "fluorometolon" é a outra grafia de Fluormetolona.
 */
const EXTRAS_DE_CLASSE = {
  antibiotico:           ['neomicin', 'polimixin', 'cloranfenicol', 'gentamicin', 'azitromicin', 'eritromicin'],
  corticoide:            ['fluorometolon', 'sterapred'],
  associacao_atb_cortic: ['garasone'],
  hipotensor:            ['tafluprost'],
  lubrificante:          ['carboximetilcelulos', 'hipromelos', 'hialuronic'],
  ciclopegico:           ['fenilefrin'],
};

/** Protocolos declarados do médico: situação → id da entrada cujo princípio é registrado. */
const PROTOCOLOS = { blefarite: 'tobradex' };

function entradaPorId(id) {
  return MEDICAMENTOS_LEXICO.find(e => e.id === id) || null;
}

function protocolo(nome) {
  const e = entradaPorId(PROTOCOLOS[nome]);
  if (!e) throw new Error(`protocolo "${nome}" sem entrada no léxico`);
  return e;
}

function _radical(palavra) {
  return palavra.replace(/[aeo]$/, '');
}

function _fonteNome(nome) {
  return _escapar(normalizarLexico(nome)).replace(/ /g, '\\s+');
}

/** O nome identifica um PRODUTO (marca ou princípio), e não só a classe ("lubrificante", "lágrima artificial"). */
function _ehNomeProprio(entrada, nome) {
  if ((entrada.marcas || []).some(m => _chaveMarca(m) === _chaveMarca(nome))) return true;
  return normalizarLexico(entrada.principio) === normalizarLexico(nome);
}

/** Alternativas de regex que identificam UMA entrada; cada uma já traz a própria fronteira final. */
function _alternativasDaEntrada(e, opcoes) {
  const { genericos = false, asr = true } = opcoes || {};
  const alts = [];
  for (const n of e.nomes) if (genericos || _ehNomeProprio(e, n)) alts.push(_fonteNome(n) + '\\b');
  if (asr) for (const f of e.asr || []) alts.push(`(?:${f})\\b`);
  // Radical do princípio ("moxifloxacin…" pega "moxifloxacina"), só quando o princípio é um remédio único.
  const p = normalizarLexico(e.principio);
  if (!p.includes(' ') && e.nomes.map(normalizarLexico).includes(p)) alts.push(_escapar(_radical(p)) + '\\w*');
  for (const r of e.radicais || []) alts.push(r + '\\w*');
  return alts;
}

/**
 * Fonte de regex (para texto minúsculo e sem acento) de tudo o que cita um remédio das
 * classes pedidas: nomes, variantes de voz, radicais e os EXTRAS_DE_CLASSE.
 *   genericos — inclui os nomes que só dizem a classe ("lubrificante", "lágrima artificial");
 *   asr       — inclui as variantes de voz (padrão: sim);
 *   extras    — inclui EXTRAS_DE_CLASSE (padrão: sim).
 * Associação entra só pelos próprios nomes: o corticoide de uma associação não vira "antibiótico".
 */
function fonteDeClasse(classes, opcoes) {
  const { extras = true } = opcoes || {};
  const alts = [];
  for (const e of MEDICAMENTOS_LEXICO) {
    if (classes.includes(e.classe)) alts.push(..._alternativasDaEntrada(e, opcoes));
  }
  if (extras) for (const c of classes) for (const x of EXTRAS_DE_CLASSE[c] || []) alts.push(x + '\\w*');
  return `\\b(?:${[...new Set(alts)].join('|')})`;
}

/** Radical de cada componente do princípio: "Tobramicina + dexametasona" → ["tobramicin", "dexametason"]. */
function radicaisDoPrincipio(id) {
  const e = entradaPorId(id);
  if (!e) throw new Error(`remédio "${id}" não está no léxico`);
  return normalizarLexico(e.principio).split(/\s*\+\s*/).map(comp => _escapar(_radical(comp.split(' ')[0])));
}

/** Fonte de regex do que PRONUNCIA um remédio: nomes, variantes de voz e o radical de cada componente. */
function fonteDoRemedio(id) {
  const e = entradaPorId(id);
  if (!e) throw new Error(`remédio "${id}" não está no léxico`);
  const alts = _alternativasDaEntrada(e, { genericos: true });
  for (const r of radicaisDoPrincipio(id)) alts.push(r + '\\w*');
  return `\\b(?:${[...new Set(alts)].join('|')})`;
}

/** Fonte de regex do princípio como ele é ESCRITO numa linha ("tobramicina + dexametasona"). */
function fonteDoPrincipio(id) {
  const e = entradaPorId(id);
  if (!e) throw new Error(`remédio "${id}" não está no léxico`);
  return normalizarLexico(e.principio).split(/\s*\+\s*/)
    .map(p => _escapar(p).replace(/ /g, '\\s+')).join('\\s*\\+\\s*');
}

/** Quantas vezes o texto cita um remédio (entradas do léxico + extras). Para o detector de ruído. */
function contarMencoes(texto) {
  const t = normalizarLexico(texto);
  const extras = Object.values(EXTRAS_DE_CLASSE).reduce((a, l) => a.concat(l), []);
  const re = new RegExp(`\\b(?:${extras.join('|')})\\w*`, 'g');
  return encontrarMedicamentos(t).length + (t.match(re) || []).length;
}

// Ordem e título de cada classe na base de marcas do prompt. `ciclopegico` fica de fora:
// é colírio de exame (dilatação), não de prescrição.
const _CLASSES_NO_PROMPT = [
  ['hipotensor', 'GLAUCOMA (colírios hipotensores)'],
  ['lubrificante', null],
  ['corticoide', 'CORTICOIDES'],
  ['antibiotico', 'ANTIBIÓTICOS'],
  ['associacao_atb_cortic', 'ASSOCIAÇÕES ATB+CORTICOIDE'],
  ['aine', 'ANTI-INFLAMATÓRIOS NÃO ESTEROIDAIS'],
  ['antialergico', 'ANTIALÉRGICOS'],
  ['imunomodulador', 'OLHO SECO / IMUNOMODULADORES'],
  ['antiviral', 'ANTIVIRAIS'],
  ['aprendido', 'INCLUÍDOS PELO MÉDICO A PARTIR DA EMBALAGEM (podem ser sistêmicos: valem as mesmas regras de destino)'],
];

/**
 * Base de marcas → princípio ativo que vai no prompt do agente de entrevista.
 * Gerada das entradas acima: marca nova no léxico aparece no prompt sem outra edição.
 */
function montarBaseDoPrompt() {
  const linhas = ['LISTA DE MEDICAMENTOS OFTALMOLÓGICOS COMUNS (BRASIL) — marca (princípio ativo):'];
  for (const [classe, titulo] of _CLASSES_NO_PROMPT) {
    const entradas = MEDICAMENTOS_LEXICO.filter(e => e.classe === classe);
    if (!entradas.length) continue;
    linhas.push('');
    if (classe === 'lubrificante') {
      const marcas = entradas.reduce((a, e) => a.concat(e.marcas || []), []);
      const principios = entradas
        .filter(e => e.nomes.map(normalizarLexico).includes(normalizarLexico(e.principio)))
        .map(e => normalizarLexico(e.principio));
      linhas.push('LUBRIFICANTES — DOIS MOMENTOS DISTINTOS (a MARCA NÃO identifica um princípio único):');
      linhas.push('  (1) ATENDIMENTO — o que o PACIENTE diz que usa (medicacoes_em_uso): marca ou termo leigo ("lágrima artificial", "colírio para limpar/hidratar o olho") → "Lubrificante ocular"; marca entre parênteses só se o paciente a disse: "Lubrificante ocular (Marca)". Nunca princípio, nunca o registro padrão.');
      linhas.push('  (2) CONDUTA/TRATAMENTO — o que o MÉDICO prescreve: NUNCA marca (o médico não prescreve nome comercial); termo leigo do paciente não cria nem nomeia prescrição; o médico dizendo "lubrificante" vale o registro padrão abaixo.');
      linhas.push('  Marcas conhecidas (reconhecer na fala do paciente):');
      linhas.push('  ' + marcas.join(', '));
      linhas.push(`  (princípio só se o médico o DISSE: ${principios.join(', ')})`);
      linhas.push(`  Médico disse só "lubrificante(s)", sem marca nem princípio → "${LUBRIFICANTE_PADRAO}"`);
      continue;
    }
    linhas.push(titulo + ':');
    for (const e of entradas) {
      const marcas = e.marcas || [];
      const base = marcas.length ? `${marcas.join('/')} (${e.principio})` : e.principio;
      linhas.push('  ' + base + (e.notaPrompt ? ` — ${e.notaPrompt}` : ''));
    }
  }
  return linhas.join('\n');
}

/**
 * Termos prioritários (marcas e princípios simples) para o customVocabulary do
 * motor de transcrição de áudio. Deduplica preservando a primeira ocorrência.
 */
function termosVocabularioAsr(limite = 70) {
  const max = Number.isInteger(limite) && limite > 0 ? limite : 70;
  const vistos = new Set();
  const out = [];
  const add = (termo) => {
    const s = String(termo || '').trim();
    if (!s || s.length < 3 || s === LUBRIFICANTE_PADRAO) return;
    const chave = normalizarLexico(s);
    if (!chave || vistos.has(chave)) return;
    vistos.add(chave);
    out.push(s);
  };
  // Os que o médico incluiu vêm primeiro: a lista completa não cabe no limite.
  for (const a of _aprendidos.slice(-20)) {
    add(a.marca || a.principio);
    if (out.length >= max) return out;
  }
  // Marcas de amostra ficam para o fim: não podem tirar do limite as que já cabiam.
  const deAmostra = new Set(AMOSTRAS_GRATIS.map(a => a.marca));
  for (const e of MEDICAMENTOS_LEXICO) {
    for (const m of e.marcas || []) {
      if (deAmostra.has(m)) continue;
      add(m);
      if (out.length >= max) return out;
    }
    if (e.principio && e.principio !== LUBRIFICANTE_PADRAO) {
      for (const parte of String(e.principio).split('+')) {
        add(parte);
        if (out.length >= max) return out;
      }
    }
  }
  for (const m of deAmostra) {
    if (out.length >= max) return out;
    if (encontrarMedicamentos(m).length) add(m);
  }
  return out;
}

const MedicamentosLexico = {
  MEDICAMENTOS_LEXICO, LUBRIFICANTE_PADRAO, PALAVRAS_DE_CLASSE, EXTRAS_DE_CLASSE, PROTOCOLOS,
  normalizarLexico, encontrarMedicamentos, nomeRegistrado, restaurarVariantesAsr,
  entradaPorId, protocolo, fonteDeClasse, fonteDoRemedio, fonteDoPrincipio, radicaisDoPrincipio, contarMencoes, montarBaseDoPrompt, termosVocabularioAsr,
  CHAVE_APRENDIDOS, aprenderMedicamento, versaoLexico,
  AMOSTRAS_GRATIS, CHAVE_AMOSTRAS_EM_FALTA,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = MedicamentosLexico;
}
if (typeof globalThis !== 'undefined') {
  globalThis.MedicamentosLexico = MedicamentosLexico;
} else if (typeof window !== 'undefined') {
  window.MedicamentosLexico = MedicamentosLexico;
} else if (typeof self !== 'undefined') {
  self.MedicamentosLexico = MedicamentosLexico;
}
