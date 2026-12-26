/**
 * CONTENT SCRIPT v5.1.4 — Injeção de dados nos campos do Shosp
 *
 * v5.1.4: Correção do salvamento de Atendimento/Conduta/Retorno. Causa raiz
 *   (confirmada por captura de rede): o SHOSP salva lendo o <textarea> oculto
 *   `prontuario_resp_<servico>_<campo>` que o Froala só sincroniza na digitação
 *   real. A injeção escrevia só o `.fr-element` visível, deixando o textarea
 *   vazio → o POST de autosave enviava o campo em branco. Agora setFroalaValue
 *   grava também esse textarea fonte. Campos via `textoProntuario<num>`
 *   (fundoscopia/receitas) já liam do `.fr-element` e seguem funcionando.
 *   (A ponte de mundo principal da v5.1.3 foi removida — não localizava as
 *   instâncias Froala e era desnecessária.)
 */
// IIFE: cria escopo próprio a cada re-injeção via executeScript,
// evitando SyntaxError de re-declaração de const/let no escopo global.
(function () {
"use strict";

// O listener é gerenciado via window.__shospMessageListener:
// remove o listener órfão (contexto anterior) e registra um novo a cada injeção.
// Isso permite recuperação via executeScript sem exigir F5 na aba do SHOSP.

// ============================================================================
// LOGGER
// ============================================================================

const contentLogger = {
  info: (msg, data) => console.log(`[Content] ℹ️ ${msg}`, data ?? ''),
  warn: (msg, data) => console.warn(`[Content] ⚠️ ${msg}`, data ?? ''),
  error: (msg, data) => console.error(`[Content] ❌ ${msg}`, data ?? ''),
  success: (msg, data) => console.log(`[Content] ✅ ${msg}`, data ?? ''),
  debug: (msg, data) => console.log(`[Content] 🔍 ${msg}`, data ?? '')
};

// ============================================================================
// FALLBACK IDS
// ============================================================================

const FALLBACK_IDS = {
  'tonometria.od': 'prontuario_resp_78726_260839',
  'tonometria.oe': 'prontuario_resp_78726_256484',
  'paquimetria.od': 'prontuario_resp_78726_260846',
  'paquimetria.oe': 'prontuario_resp_78726_260841',
  'refracao.od.esf': 'prontuario_resp_78074_259522',
  'refracao.od.cil': 'prontuario_resp_78074_259523',
  'refracao.od.eixo': 'prontuario_resp_78074_259524',
  'refracao.oe.esf': 'prontuario_resp_78074_259526',
  'refracao.oe.cil': 'prontuario_resp_78074_259527',
  'refracao.oe.eixo': 'prontuario_resp_78074_259528',
  'refracao.adicao': 'prontuario_resp_78074_259532',
  // ── Refração ESTÁTICA (pós-dilatação) — mesma aba tdCadastro-78074 ──
  // IDs LIDOS DA PÁGINA em 2026-07-30 (inspeção direta do DOM com o prontuário
  // aberto na aba Refração), não inferidos. Ordem no documento dentro de
  // #divCategoriaProntuarioAtendimento-78074:
  //   REFRACAO ESTATICA → OD [ESF 259536 | CIL 259542 | EIXO 259540 | AV 259533]
  //                     → OE [ESF 259544 | CIL 259543 | EIXO 259534 | AV 259535]
  // Os números NÃO são sequenciais e não seguem a ordem visual — extrapolar a
  // partir da dinâmica (259522-528) teria acertado os campos de AV. Os 6 abaixo
  // foram conferidos um a um: existem, são input[type=text], visíveis, e o texto
  // imediatamente anterior a cada um é ESF/CIL/EIXO do olho correspondente.
  // Os campos AV ficam de fora de propósito: fillRefractionFields só escreve
  // esf/cil/eixo.
  //
  // SE A CLÍNICA RECRIAR O FORMULÁRIO e estes IDs mudarem: os cabeçalhos de bloco
  // são inputs OCULTOS cujo `value` é o próprio rótulo — 259538="REFRACAO ESTATICA",
  // 259539="OD", 259541="OE". Achar o input oculto de valor "REFRACAO ESTATICA" e
  // pegar os inputs seguintes em ordem de documento (ESF, CIL, EIXO, AV por olho)
  // recupera o mapeamento. Não é heurística de rótulo: é a estrutura declarada pelo
  // próprio SHOSP. Os rótulos VISÍVEIS são nós de texto soltos em <div>, o que é o
  // motivo de _refractionBlockOf (que busca legend/caption/th/h3…) nunca ter tido
  // chance, e de _detectDynamicFields não classificar nada aqui: o container destes
  // inputs não tem texto nenhum.
  'refracaoEstatica.od.esf':  'prontuario_resp_78074_259536',
  'refracaoEstatica.od.cil':  'prontuario_resp_78074_259542',
  'refracaoEstatica.od.eixo': 'prontuario_resp_78074_259540',
  'refracaoEstatica.oe.esf':  'prontuario_resp_78074_259544',
  'refracaoEstatica.oe.cil':  'prontuario_resp_78074_259543',
  'refracaoEstatica.oe.eixo': 'prontuario_resp_78074_259534',
  'receitaOculos.od.esf': 'od_esferico',
  'receitaOculos.od.cil': 'od_cilindrico',
  'receitaOculos.od.eixo': 'od_eixo',
  'receitaOculos.oe.esf': 'oe_esferico',
  'receitaOculos.oe.cil': 'oe_cilindrico',
  'receitaOculos.oe.eixo': 'oe_eixo',
  'receitaOculos.adicao': 'adicaoOculos',
  'receitaOculos.observacao': 'observacaoOculos'
};

// IDs conhecidos da refração DINÂMICA (alvo do OCR normal). Guarda de segurança:
// a detecção da estática NUNCA pode reclassificar um destes como estática — se a
// heurística de rótulo falhar, o pior caso deve ser "não injeta" (seguro), nunca
// gravar o grau dilatado no campo dinâmico errado. Ver _detectDynamicFields.
const DYNAMIC_REFRACTION_IDS = new Set([
  FALLBACK_IDS['refracao.od.esf'], FALLBACK_IDS['refracao.od.cil'], FALLBACK_IDS['refracao.od.eixo'],
  FALLBACK_IDS['refracao.oe.esf'], FALLBACK_IDS['refracao.oe.cil'], FALLBACK_IDS['refracao.oe.eixo'],
].filter(Boolean));

// Guarda simétrica. No DOM real (verificado 2026-07-30) o bloco ESTÁTICA vem
// DEPOIS do dinâmico, e _detectDynamicFields faz cache.set em ordem de documento:
// se um campo da estática fosse classificado como 'refracao', ele sobrescreveria
// o mapeamento dinâmico e o OCR normal (pré-dilatação) passaria a gravar no bloco
// estática. Hoje isso não acontece porque o container desses inputs não tem texto
// algum (o gate `text.includes('esf')` nunca passa), mas essa é uma propriedade da
// marcação do SHOSP, não uma decisão nossa — se ela mudar, a falha seria silenciosa
// e clinicamente grave. O ID conhecido manda em qualquer heurística.
const STATIC_REFRACTION_IDS = new Set([
  FALLBACK_IDS['refracaoEstatica.od.esf'], FALLBACK_IDS['refracaoEstatica.od.cil'], FALLBACK_IDS['refracaoEstatica.od.eixo'],
  FALLBACK_IDS['refracaoEstatica.oe.esf'], FALLBACK_IDS['refracaoEstatica.oe.cil'], FALLBACK_IDS['refracaoEstatica.oe.eixo'],
].filter(Boolean));

const TAB_IDS = {
  biomicroscopia: 'tdCadastro-78728',
  fundoscopia: 'tdCadastro-78727',
  glaucoma: 'tdCadastro-78726',
  refracao: 'tdCadastro-78074',
  conduta: 'tdCadastro-89707',
  receitas: 'tdCadastro-78735',
  receitaOculos: 'tdCadastro-oculos',
  atendimento: 'tdCadastro-78073',
  retorno: 'tdCadastro-80697'
};

const FIELD_INDICES = {
  primeiraConsulta: {
    hda: 2,
    medicacoes_em_uso: 3,
    antecedentes_oftalmologicos: 4,
    alteracoes_sistemicas: 5,
    antecedentes_familiares: 6
  },
  // Índices RELATIVOS dentro da aba Retorno (0-based após clickTab)
  // Não usar índice global — varia conforme o conteúdo da página
  retorno: {
    retorno: 0,
    uso: 1
  }
};

const TAB_LOAD_DELAY = 800;

// Prazo do 1º clique de recuperação da seção C.I.D. (ver o bloco de recuperação
// em `searchCid`). Separado de TAB_LOAD_DELAY porque não é a montagem de uma aba
// de prontuário: é o AJAX do menu da ficha, medido em 2026-08-04 como mais lento
// que 1,6s pelo menos uma vez em cada duas cadeias de CID.
const CID_SECTION_WAIT_MS = 5000;

// Helper robust para extrair número da aba (ID do serviço do banco de dados do SHOSP)
function extractTabNumber(tabId) {
  if (!tabId) return '';
  const match = String(tabId).match(/\d+/);
  return match ? match[0] : '';
}

// ============================================================================
// FIELD DETECTOR
// ============================================================================

class ShospFieldDetector {
  constructor() {
    this.cache = new Map();
    this.tabCache = new Map();
    this.isInitialized = false;
  }

  async initialize() {
    if (this.isInitialized) return;
    
    contentLogger.info('Iniciando detecção de campos...');
    
    // Initialize with known tab IDs
    for (const [name, id] of Object.entries(TAB_IDS)) {
      this.tabCache.set(name, id);
    }
    
    // Initialize with fallback field IDs
    for (const [path, id] of Object.entries(FALLBACK_IDS)) {
      this.cache.set(path, id);
    }
    
    // Try to detect dynamic IDs
    this._detectDynamicTabs();
    await this._detectDynamicFields();
    
    this.isInitialized = true;
    contentLogger.success(`Detecção concluída. ${this.cache.size} campos, ${this.tabCache.size} abas.`);
  }

  _detectDynamicTabs() {
    contentLogger.info('Iniciando detecção dinâmica de abas...');
    let tds = Array.from(document.querySelectorAll('td[id^="tdCadastro-"], [id*="tdCadastro"]'));

    const tabKeywords = {
      biomicroscopia: ['biomicroscopia', 'anterior', 'bio'],
      fundoscopia: ['fundoscopia', 'fundo', 'mapeamento'],
      glaucoma: ['glaucoma', 'pressão', 'pressao', 'tonometria'],
      receitaOculos: ['receita de óculos', 'receita de oculos'],
      refracao: ['refracao', 'refração', 'grau'],
      conduta: ['conduta', 'tratamento'],
      receitas: ['receitas', 'receita', 'receituário', 'receituario'],
      atendimento: ['atendimento', 'anamnese', 'história', 'clinica', 'clínica', 'geral'],
      retorno: ['retorno']
    };

    if (tds.length === 0) {
      // Sem elementos tdCadastro no DOM = prontuário não está aberto.
      // NÃO fazer fallback amplo — elementos da agenda, mensagens e popovers
      // contêm keywords como "retorno", "atendimento", "biomicroscopia" e
      // causam falsos positivos. O refresh() em injectAll() re-detecta
      // quando o prontuário efetivamente abrir.
      contentLogger.info('Nenhum elemento tdCadastro no DOM (prontuário não aberto). Usando mapeamento estático.');
      return;
    }

    for (const td of tds) {
      const id = td.id;
      if (!id) continue;
      // Limitar texto a 120 chars para evitar match em containers com texto
      // extenso (ex: conteúdo de editores Froala dentro da aba).
      const rawText = td.textContent?.toLowerCase().trim() || '';
      const text = rawText.slice(0, 120);
      if (!text) continue;

      for (const [name, keywords] of Object.entries(tabKeywords)) {
        if (keywords.some(kw => text.includes(kw))) {
          this.tabCache.set(name, id);
          contentLogger.success(`Aba "${name}" mapeada dinamicamente para ID: ${id} ("${text}")`);
          break;
        }
      }
    }
  }

  async _detectDynamicFields() {
    const inputs = document.querySelectorAll('input[id*="prontuario_resp" i], input[id*="esferico" i], input[id*="cilindrico" i], input[id*="eixo" i]');
    
    for (const input of inputs) {
      const id = input.id;
      if (!id) continue;

      const container = input.closest('.form-group, td, tr') || input.parentElement;
      if (!container) continue;
      
      const text = container.textContent?.toLowerCase() || '';
      
      // 1. Tonometria
      if (text.includes('tono') || text.includes('pressão') || text.includes('pressao')) {
        if (/\bod\b/.test(text) || text.includes('direito') || text.includes('dir.')) {
          this.cache.set('tonometria.od', id);
        } else if (/\boe\b/.test(text) || text.includes('esquerdo') || text.includes('esq.')) {
          this.cache.set('tonometria.oe', id);
        }
      }

      // 2. Paquimetria
      if (text.includes('paqui') || text.includes('espessura')) {
        if (/\bod\b/.test(text) || text.includes('direito') || text.includes('dir.')) {
          this.cache.set('paquimetria.od', id);
        } else if (/\boe\b/.test(text) || text.includes('esquerdo') || text.includes('esq.')) {
          this.cache.set('paquimetria.oe', id);
        }
      }

      // 3. Refração / Receita Óculos
      if (text.includes('esf') || text.includes('cil') || text.includes('eixo')) {
        const isOd = /\bod\b/.test(text) || text.includes('direito') || text.includes('dir.') || id.includes('od_') || id.startsWith('od');
        const isOe = /\boe\b/.test(text) || text.includes('esquerdo') || text.includes('esq.') || id.includes('oe_') || id.startsWith('oe');
        
        if (isOd || isOe) {
          const eye = isOd ? 'od' : 'oe';
          let fieldType = null;
          if (text.includes('esf') || id.includes('esfer')) fieldType = 'esf';
          else if (text.includes('cil') || id.includes('cilind')) fieldType = 'cil';
          else if (text.includes('eixo')) fieldType = 'eixo';
          
          if (fieldType) {
            const isReceita = text.includes('receita') || text.includes('prescrição') || text.includes('prescricao') || id.includes('esferico') || id.includes('cilindrico') || id.includes('eixo') && (id.startsWith('od') || id.startsWith('oe'));
            // Fora da receita, o campo pode pertencer ao bloco Refração DINÂMICA
            // (padrão, alvo do OCR normal) ou ao bloco Refração ESTÁTICA
            // (pós-dilatação). _refractionBlockOf decide pelo rótulo do bloco.
            let prefix = isReceita ? 'receitaOculos' : this._refractionBlockOf(input);
            // Guarda de segurança: um ID sabidamente dinâmico jamais vira estática
            // (evita gravar o grau dilatado no campo dinâmico se o rótulo enganar).
            if (prefix === 'refracaoEstatica' && DYNAMIC_REFRACTION_IDS.has(id)) {
              prefix = 'refracao';
            }
            // Simétrica: ID sabidamente da estática jamais é remapeado como dinâmica
            // (senão o OCR pré-dilatação escreveria no bloco pós-dilatação).
            if (prefix === 'refracao' && STATIC_REFRACTION_IDS.has(id)) {
              prefix = 'refracaoEstatica';
            }
            this.cache.set(`${prefix}.${eye}.${fieldType}`, id);
          }
        }
      }
    }
  }

  /**
   * Decide a qual bloco de refração um campo esf/cil/eixo pertence, subindo a
   * árvore até achar o rótulo de bloco mais próximo. "estát*" → estática
   * (pós-dilatação); "dinâm*" ou nenhum → dinâmica (padrão, alvo do OCR normal,
   * preservando o comportamento anterior). Só considera rótulos curtos para não
   * casar com blobs de texto de containers grandes (que englobam os dois blocos).
   * @param {Element} input
   * @returns {'refracao'|'refracaoEstatica'}
   */
  _refractionBlockOf(input) {
    let node = input;
    for (let i = 0; i < 7 && node; i++, node = node.parentElement) {
      // 1) cabeçalho estrutural dentro do container atual
      const heads = node.querySelectorAll
        ? node.querySelectorAll('legend, caption, th, h3, h4, h5, .titulo, .title, [class*="titulo" i]')
        : [];
      for (const h of heads) {
        const t = (h.textContent || '').trim();
        if (!t || t.length > 60) continue; // ignora blocos de texto longos
        if (/est[aá]t/i.test(t)) return 'refracaoEstatica';
        if (/din[aâ]m/i.test(t)) return 'refracao';
      }
      // 2) rótulo solto imediatamente antes deste container
      let sib = node.previousElementSibling;
      for (let j = 0; j < 3 && sib; j++, sib = sib.previousElementSibling) {
        const t = (sib.textContent || '').trim();
        if (!t || t.length > 60) continue;
        if (/est[aá]t/i.test(t)) return 'refracaoEstatica';
        if (/din[aâ]m/i.test(t)) return 'refracao';
      }
    }
    return 'refracao'; // padrão seguro: dinâmica
  }

  /**
   * Dump ESTRUTURAL dos campos de refração no DOM: id, o bloco que
   * _refractionBlockOf atribui a cada um, e o contexto estrutural de cada campo
   * (rótulos ancestrais, linha/coluna da tabela, texto do container).
   * NUNCA lê o que está digitado no campo — nenhum dado de paciente sai da página.
   *
   * Existe porque `refracaoEstatica.*` é o único grupo sem IDs em FALLBACK_IDS e
   * depende inteiramente da heurística de rótulo contra um DOM nunca inspecionado.
   *
   * O painel imprime UMA LINHA POR CAMPO. O formato anterior era um único
   * JSON.stringify(..., null, 1) de ~20 campos × 28 linhas: o console do Chrome
   * cortou a string e o log de 2026-07-30 chegou truncado em `"id": "prontuario_res`,
   * justamente antes dos IDs do bloco ESTÁTICA — o dump existia e mesmo assim não
   * entregou o que precisava entregar.
   *
   * Os três campos que decidem o diagnóstico:
   *  - `ctx`: texto do MESMO container que _detectDynamicFields inspeciona
   *    (`closest('.form-group, td, tr')`). Se vier vazio, o teste
   *    `text.includes('esf'|'cil'|'eixo')` nunca passa, o campo jamais entra no
   *    cache e a heurística de rótulo sequer chega a ser consultada — a causa
   *    seria a porta de entrada, não a classificação do bloco.
   *  - `narrow`: primeiro rótulo visível ao seletor ESTREITO de
   *    _refractionBlockOf. `null` com `labs` preenchido = o rótulo do bloco existe
   *    mas está num elemento que o seletor não alcança (b/strong/label).
   *  - `vis`: campo renderizado. Se os campos da estática não estiverem visíveis,
   *    não há ID a fixar — a seção nem está montada no DOM.
   * @returns {Array<{i:number,id:string,bloco:string,vis:boolean,ctx:string|null,linha:string|null,col:number|null,head:string|null,narrow:string|null,labs:string[]}>}
   */
  dumpRefractionCandidates() {
    // NARROW = exatamente o seletor de _refractionBlockOf (o que a detecção vê).
    // WIDE = superconjunto (o que existe na página).
    const NARROW = 'legend, caption, th, h3, h4, h5, .titulo, .title, [class*="titulo" i]';
    const WIDE = NARROW + ', label, b, strong';
    // Rótulo de bloco é curto; texto acima de 60 chars é blob de container e é
    // ignorado — mesmo critério de _refractionBlockOf, para o dump reproduzir
    // fielmente o que a heurística enxerga.
    const rotulo = (el, max) => {
      const t = String(el.textContent || '').replace(/\s+/g, ' ').trim();
      return !t || t.length > 60 ? '' : t.slice(0, max);
    };
    const tagOf = (el) => {
      const cls = typeof el.className === 'string' && el.className.trim()
        ? '.' + el.className.trim().split(/\s+/)[0]
        : '';
      return el.tagName + cls;
    };

    const inputs = document.querySelectorAll('input[id*="prontuario_resp" i], input[id*="esferico" i], input[id*="cilindrico" i], input[id*="eixo" i]');
    return Array.from(inputs).map((input, i) => {
      // Rótulos mais próximos, subindo a árvore. Sem dedupe global e sem o corte
      // em 8 da versão anterior: era esse corte que impedia saber se rótulos de
      // coluna ("Esférico") existiam na ancestralidade dos campos prontuario_resp.
      const labs = [];
      let narrow = null;
      let node = input;
      for (let lvl = 0; lvl < 7 && node; lvl++, node = node.parentElement) {
        if (!node.querySelectorAll) continue;
        if (labs.length < 4) {
          for (const el of node.querySelectorAll(WIDE)) {
            const t = rotulo(el, 40);
            if (!t) continue;
            const entry = tagOf(el) + ':' + t;
            if (!labs.includes(entry)) labs.push(entry);
            if (labs.length >= 4) break;
          }
        }
        if (!narrow) {
          for (const el of node.querySelectorAll(NARROW)) {
            const t = rotulo(el, 40);
            if (!t) continue;
            narrow = tagOf(el) + ':' + t;
            break;
          }
        }
        if (labs.length >= 4 && narrow) break;
      }

      // Posição na tabela: linha (rótulo O.D./O.E.) e coluna (esf/cil/eixo).
      // É o que permite atribuir os 6 IDs do bloco estática sem adivinhar ordem.
      const cell = input.closest('td, th');
      const row = input.closest('tr');
      let linha = null, col = null, head = null;
      if (row && row.cells && cell) {
        const idx = Array.prototype.indexOf.call(row.cells, cell);
        col = idx >= 0 ? idx : null;
        for (const c of row.cells) {
          const t = String(c.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30);
          if (t) { linha = t; break; }
        }
        // Cabeçalho da coluna: primeira linha ACIMA com texto na mesma coluna.
        let prev = col !== null ? row.previousElementSibling : null;
        for (let k = 0; k < 6 && prev && !head; k++, prev = prev.previousElementSibling) {
          const hc = prev.cells && prev.cells[col];
          const t = hc ? String(hc.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30) : '';
          if (t) head = t;
        }
      }

      const container = input.closest('.form-group, td, tr') || input.parentElement;

      return {
        i,
        id: input.id,
        bloco: this._refractionBlockOf(input),
        vis: input.offsetParent !== null,
        ctx: container ? String(container.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40) : null,
        linha,
        col,
        head,
        narrow,
        labs
      };
    });
  }

  getTabId(tabName) {
    return this.tabCache.get(tabName) || TAB_IDS[tabName] || null;
  }

  getFieldId(fieldPath) {
    if (this.cache.has(fieldPath)) {
      return this.cache.get(fieldPath);
    }
    return FALLBACK_IDS[fieldPath] || null;
  }

  getFullMapping() {
    return {
      tonometria: {
        od: this.getFieldId('tonometria.od'),
        oe: this.getFieldId('tonometria.oe')
      },
      paquimetria: {
        od: this.getFieldId('paquimetria.od'),
        oe: this.getFieldId('paquimetria.oe')
      },
      refracao: {
        od: {
          esf: this.getFieldId('refracao.od.esf'),
          cil: this.getFieldId('refracao.od.cil'),
          eixo: this.getFieldId('refracao.od.eixo')
        },
        oe: {
          esf: this.getFieldId('refracao.oe.esf'),
          cil: this.getFieldId('refracao.oe.cil'),
          eixo: this.getFieldId('refracao.oe.eixo')
        }
      }
    };
  }

  async refresh() {
    this.cache.clear();
    this.tabCache.clear();
    this.isInitialized = false;
    await this.initialize();
  }

  getCacheStats() {
    return {
      fieldCount: this.cache.size,
      tabCount: this.tabCache.size,
      fields: Array.from(this.cache.keys())
    };
  }
}

// ============================================================================
// DOM UTILITIES
// ============================================================================

async function waitForElement(selectorOrFn, timeout = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const el = typeof selectorOrFn === 'function' 
      ? selectorOrFn() 
      : document.querySelector(selectorOrFn);
    if (el) return el;
    await new Promise(r => setTimeout(r, 100));
  }
  return null;
}

function setInputValue(input, value) {
  if (!input) return false;
  
  const isTextarea = input.tagName && input.tagName.toLowerCase() === 'textarea';
  const proto = isTextarea ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  
  if (nativeSetter) {
    nativeSetter.call(input, value);
  } else {
    input.value = value;
  }
  
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
  input.dispatchEvent(new Event('blur', { bubbles: true }));
  
  return true;
}

function _plainTextToFroalaHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r?\n/g, '<br>');
}

function _sanitizeFroalaText(value) {
  // Permite apenas <br> — remove qualquer outra tag HTML para evitar XSS
  // de respostas inesperadas da IA ou dados externos.
  return String(value == null ? '' : value).replace(/<(?!br\s*\/?>)[^>]+>/gi, '');
}

// Localiza o <textarea> fonte que o SHOSP submete para um dado editor Froala.
// Estrutura SHOSP: <div.botaoTextoPadrao> <label> <div.fr-box>…<div.fr-element>…
//                  <textarea.editorFroala id="prontuario_resp_<servico>_<campo>">.
// O textarea é irmão do .fr-box. Retorna null para editores que NÃO têm textarea
// (campos salvos via textoProntuario<num>, ex.: fundoscopia/receitas).
function _findFroalaSourceTextarea(frElement) {
  const box = frElement.closest('.fr-box');
  if (!box) return null;
  let sib = box.nextElementSibling;
  while (sib && sib.tagName !== 'TEXTAREA') sib = sib.nextElementSibling;
  if (sib && sib.tagName === 'TEXTAREA') return sib;
  const wrap = box.parentElement;
  return wrap ? wrap.querySelector('textarea.editorFroala, textarea[id^="prontuario_resp"]') : null;
}

// CRÍTICO (v5.1.4): o SHOSP salva lendo o <textarea> fonte (prontuario_resp_*),
// não o .fr-element visível. O Froala só sincroniza esse textarea na digitação
// REAL do usuário; nossa injeção sintética não dispara essa sync, então o
// textarea fica vazio e o campo é salvo em branco (causa do bug de Atendimento/
// Conduta/Retorno não salvarem). Aqui escrevemos o textarea diretamente.
function _syncFroalaSourceTextarea(frElement) {
  const ta = _findFroalaSourceTextarea(frElement);
  if (!ta) return false;
  const html = frElement.innerHTML;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
  if (setter) setter.call(ta, html); else ta.value = html;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  ta.dispatchEvent(new Event('change', { bubbles: true }));
  contentLogger.debug(`[Froala] textarea fonte preenchido: ${ta.id || ta.name} (${html.length} chars)`);
  return true;
}

// ============================================================================
// REMÉDIO LIDO PELA CÂMERA (2026-12-22)
// ============================================================================

function _normalizarRemedio(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
}

// O remédio já está escrito? Componente de associação não conta: "timolol" não
// está registrado só porque existe "Brimonidina + timolol".
function _remedioJaConsta(atual, aliases) {
  const t = _normalizarRemedio(atual);
  return (aliases || []).some(a => {
    const alvo = _normalizarRemedio(a).replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/ /g, '[^a-z0-9]+');
    return !!alvo && new RegExp('(?<![a-z0-9]|\\+ ?)' + alvo + '(?![a-z0-9]| ?\\+)').test(t);
  });
}

// Acrescenta a linha ao que já existe. Só a negativa padrão é substituída, porque
// contradiria o remédio. Pura (testada em utils/remedio-test.js).
function _comporComRemedio(atual, linha, aliases) {
  const texto = String(atual || '').replace(/\u00a0/g, ' ').trim();
  const NEGATIVA = /^(?:nega (?:o )?uso de (?:medica|col[ií]rio|rem[eé]dio)[^\n.;,]*|sem prescri[cç][aã]o de tratamento)\.?$/i;
  if (!texto || NEGATIVA.test(texto)) return { texto: linha, jaConstava: false };
  if (_remedioJaConsta(texto, aliases)) return { texto, jaConstava: true };
  return { texto: texto + '\n' + linha, jaConstava: false };
}

// A injeção da consulta escreve por cima do campo. Se a linha do remédio AINDA está
// no editor (logo, é desta ficha), ela é mantida no texto novo.
function _preservarRemediosCamera(editor, valor, campo) {
  const atual = _normalizarRemedio(editor && editor.innerText);
  if (!atual) return valor;
  return (window.__shospRemediosCamera || [])
    .filter(r => r.campo === campo && atual.includes(_normalizarRemedio(r.texto)))
    .reduce((v, r) => _comporComRemedio(v, r.texto, r.aliases).texto, valor);
}

// ============================================================================
// CAMPO OCT DA ABA GLAUCOMA (laudo de OCT, 2026-11-09)
// ============================================================================
// O ID do campo OCT nunca foi lido do DOM real. Em vez de inventar um ID (o erro
// do `#tdCadastro-cid`), o campo é achado pelo RÓTULO, dentro do container da
// aba Glaucoma, e precisa ser ÚNICO: 0 ou 2+ candidatos → não injeta. Nada de
// fallback por índice/posição — `findEditorByLabel` casaria o `td` que embrulha
// a aba inteira e cairia no índice global, escrevendo o laudo em outro campo.

// Escolhe o campo OCT entre os candidatos {rotulo, ...}. Pura (testada em
// utils/oct-test.js). Sem chaves em regex: o extrator dos testes conta chaves.
function _escolherCampoOct(candidatos) {
  const ROTULO_OCT = /(^|[^a-z0-9à-ÿ])o\.?\s?c\.?\s?t\.?($|[^a-z0-9à-ÿ])|tomografia/i;
  const lista = Array.isArray(candidatos) ? candidatos : [];
  const casam = lista.filter(c => {
    const r = String((c && c.rotulo) || '').trim();
    return r && r.length <= 60 && ROTULO_OCT.test(r);
  });
  if (casam.length === 1) return { campo: casam[0], motivo: null, casam };
  return { campo: null, motivo: casam.length === 0 ? 'nenhum' : 'ambiguo', casam };
}

// O SHOSP monta o Froala depois de abrir a aba: até lá o campo é só o
// <textarea class="editorFroala"> cru. Escrever nele com setInputValue e deixar
// o Froala subir por cima perde as quebras de linha ou o texto inteiro. Pronto =
// editor Froala montado, ou campo que nunca vai virar Froala. Pura (testada).
function _campoOctPronto(campo) {
  if (!campo) return false;
  if (campo.tipo === 'froala') return true;
  return !campo.froalaPendente;
}

// Texto de rótulo de um campo, sem nunca ler conteúdo digitado: ignora qualquer
// elemento que contenha campo editável (um editor vizinho pode ter texto do
// paciente curto o bastante para parecer rótulo).
function _rotuloDoCampoShosp(el) {
  const temCampo = (n) => n.matches?.('input, textarea, select, .fr-box, [contenteditable]') ||
    !!n.querySelector?.('input, textarea, select, .fr-box, [contenteditable]');
  const curto = (n) => {
    if (!n || temCampo(n)) return '';
    const t = String(n.textContent || '').replace(/\s+/g, ' ').trim();
    return t.length > 0 && t.length <= 60 ? t : '';
  };
  // 1) <label for=id> — do próprio campo ou do textarea fonte do Froala
  const alvoId = el.id || (el.classList?.contains('fr-box') ? (_findFroalaSourceTextarea(el.querySelector('.fr-element') || el)?.id || '') : '');
  if (alvoId) {
    const lab = document.querySelector(`label[for="${CSS.escape(alvoId)}"]`);
    const t = lab ? String(lab.textContent || '').replace(/\s+/g, ' ').trim() : '';
    if (t && t.length <= 60) return t;
  }
  // 2) <label> do wrapper SHOSP (<div.botaoTextoPadrao> <label> <div.fr-box>…)
  const wrap = el.closest('.botaoTextoPadrao');
  if (wrap) {
    for (const lab of wrap.querySelectorAll('label')) {
      const t = curto(lab);
      if (t) return t;
    }
  }
  // 3) irmão anterior curto, subindo até 3 níveis
  let node = el;
  for (let i = 0; i < 3 && node; i++, node = node.parentElement) {
    let sib = node.previousElementSibling;
    for (let j = 0; j < 2 && sib; j++, sib = sib.previousElementSibling) {
      const t = curto(sib);
      if (t) return t;
    }
  }
  return '';
}

function setFroalaValue(element, value) {
  if (!element) return;

  element.focus();
  element.innerHTML = _sanitizeFroalaText(value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
  element.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
  element.dispatchEvent(new Event('blur', { bubbles: true }));

  // Preenche o textarea fonte que o SHOSP realmente salva.
  _syncFroalaSourceTextarea(element);

  setTimeout(() => {
    element.dispatchEvent(new Event('blur', { bubbles: true }));
    // Reafirma após o blur, caso o Froala tenha re-sincronizado o textarea vazio.
    _syncFroalaSourceTextarea(element);
  }, 150);
}

// Escreve o valor no editor e no <textarea> fonte que o SHOSP salva.
// (Mantida como wrapper async para compatibilidade com os call sites que usam
// await; a persistência real é feita por setFroalaValue → _syncFroalaSourceTextarea.)
async function setFroalaValueSynced(element, value) {
  if (!element) return { ok: false, found: false, noElement: true };
  setFroalaValue(element, value);
  return { ok: true, found: true };
}

function highlightElement(element) {
  if (!element) return;
  
  const orig = {
    border: element.style.border,
    background: element.style.background,
    boxShadow: element.style.boxShadow,
    transition: element.style.transition
  };
  
  element.style.transition = 'all 0.3s ease';
  element.style.border = '2px solid #22c55e';
  element.style.background = '#f0fdf4';
  element.style.boxShadow = '0 0 10px rgba(34, 197, 94, 0.3)';
  
  setTimeout(() => {
    element.style.border = orig.border;
    element.style.background = orig.background;
    element.style.boxShadow = orig.boxShadow;
    element.style.transition = orig.transition;
  }, 2000);
}

// ============================================================================
// FORMATTING
// ============================================================================

function formatEsf(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') {
    const clean = value.trim().replace(/−/g, '-').replace(/^([+-])\s+/, '$1').replace(',', '.');
    if (/^(plano|pl)$/i.test(clean)) return 'Plano';
    const num = parseFloat(clean);
    if (isNaN(num)) return String(value);
    if (num === 0) return 'Plano';
    const formatted = num.toFixed(2).replace('.', ',');
    return num > 0 ? `+${formatted}` : formatted;
  }
  const num = value;
  if (isNaN(num)) return String(value);
  if (num === 0) return 'Plano';
  const formatted = num.toFixed(2).replace('.', ',');
  return num > 0 ? `+${formatted}` : formatted;
}

function formatCil(value) {
  if (value === null || value === undefined) return '';
  const num = typeof value === 'string'
    ? parseFloat(value.trim().replace(/−/g, '-').replace(/^([+-])\s+/, '$1').replace(',', '.'))
    : value;
  if (isNaN(num)) return String(value);
  if (num === 0) return '';
  return num.toFixed(2).replace('.', ',');
}

function parseRefEixo(value) {
  if (value === null || value === undefined) return null;
  
  let numValue;
  if (typeof value === 'number') {
    numValue = value;
  } else {
    const parsed = parseInt(String(value).replace('°', '').trim());
    if (isNaN(parsed)) return null;
    numValue = parsed;
  }
  
  let rounded = Math.round(numValue / 5) * 5;
  if (rounded < 5) rounded = 5;
  if (rounded > 180) rounded = 180;
  return rounded;
}

// ============================================================================
// SHOSP INJECTOR
// ============================================================================

class ShospInjector {
  constructor(detector) {
    this.detector = detector;
  }

  async clickTab(tabId) {
    const tabNumber = extractTabNumber(tabId);
    const tab = document.getElementById(tabId) ||
                document.querySelector(`[id*="${tabNumber || tabId}"]`);

    if (!tab) {
      contentLogger.warn(`Tab não encontrada: ${tabId}`);
      return false;
    }

    tab.click();

    // v5.1: substitui setTimeout(800) fixo por espera ativa pelo container
    // específico da aba (divTextoProntuarioServico<num> ou #divCadastro-oculos).
    // Se aparecer antes do teto (TAB_LOAD_DELAY), prossegue imediatamente.
    const containerSelector = tabId === 'tdCadastro-oculos'
      ? '#divCadastro-oculos'
      : `[id*="divTextoProntuarioServico${tabNumber}"]`;
    const start = Date.now();
    const POLL = 80;
    while (Date.now() - start < TAB_LOAD_DELAY) {
      const container = document.querySelector(containerSelector);
      if (container && container.offsetParent !== null) {
        // Pequena margem para o conteúdo dentro do container terminar de montar
        await new Promise(r => setTimeout(r, 120));
        return true;
      }
      await new Promise(r => setTimeout(r, POLL));
    }
    // Timeout: prossegue mesmo assim — comportamento histórico era seguir após
    // 800ms cego, então não pioramos nada para o caso em que o seletor não casa.
    return true;
  }

  openSection(sectionName) {
    const sectionMappings = {
      'Atendimento': 'tdCadastro-78073',
      'Refração': 'tdCadastro-78074',
      'Glaucoma': 'tdCadastro-78726',
      'Fundoscopia': 'tdCadastro-78727',
      'Biomicroscopia': 'tdCadastro-78728',
      'Receitas': 'tdCadastro-78735',
      'Receita de óculos': 'tdCadastro-oculos',
      'Retorno': 'tdCadastro-80697',
      'Conduta': 'tdCadastro-89707'
    };

    const tabId = this.detector.getTabId(sectionName.toLowerCase()) || 
                  sectionMappings[sectionName];
    
    if (tabId) {
      const tab = document.getElementById(tabId);
      if (tab) tab.click();
    }
  }

  getEditorByIndex(index) {
    const frBoxes = document.querySelectorAll('.fr-box');
    if (index >= 0 && index < frBoxes.length) {
      return frBoxes[index].querySelector('.fr-element.fr-view');
    }
    return null;
  }



  _toFroalaHtml(value) {
    if (typeof _plainTextToFroalaHtml === 'function') return _plainTextToFroalaHtml(value);
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\r?\n/g, '<br>');
  }

  async injectSingleField(fieldName, value, tipoConsulta) {
    const index = FIELD_INDICES[tipoConsulta]?.[fieldName];
    if (index === undefined) return false;

    let editor;

    // Para campos de retorno: usar índice relativo dentro da aba já ativa
    if (tipoConsulta === 'retorno') {
      const retornoTabId = this.detector.getTabId('retorno');
      if (retornoTabId) {
        const tabNumber = extractTabNumber(retornoTabId);
        const frElements = this.findFrElementsInTab(tabNumber);
        editor = frElements[index] || null;
      }
      // Fallback 1: Buscar por label
      if (!editor) {
        const labels = {
          retorno: 'retorno',
          uso: 'uso'
        };
        const labelText = labels[fieldName];
        if (labelText) {
          editor = this.findEditorByLabel(labelText, index);
        }
      }
      // Fallback 2: índice global se não encontrou via aba/label
      if (!editor) editor = this.getEditorByIndex(index);
    } else if (tipoConsulta === 'primeiraConsulta') {
      const atendimentoTabId = this.detector.getTabId('atendimento');
      if (atendimentoTabId) {
        const tabNumber = extractTabNumber(atendimentoTabId);
        const frElements = this.findFrElementsInTab(tabNumber);
        // Os índices em FIELD_INDICES.primeiraConsulta são 2, 3, 4, 5, 6.
        // Mapeamos para 0, 1, 2, 3, 4 usando index - 2.
        const relativeIndex = index - 2;
        editor = frElements[relativeIndex] || null;
        if (editor) {
          contentLogger.debug(`[injectSingleField] Editor para ${fieldName} encontrado via índice relativo ${relativeIndex} na aba Atendimento`);
        }
      }
      // Fallback 1: Buscar por label
      if (!editor) {
        const labels = {
          hda: 'hda',
          medicacoes_em_uso: 'medicaç',
          antecedentes_oftalmologicos: 'oftal',
          alteracoes_sistemicas: 'sistem',
          antecedentes_familiares: 'famil'
        };
        const labelText = labels[fieldName];
        if (labelText) {
          editor = this.findEditorByLabel(labelText, index - 2);
        }
      }
      // Fallback 2: índice global se não encontrou
      if (!editor) editor = this.getEditorByIndex(index);
    } else {
      editor = this.getEditorByIndex(index);
    }

    if (!editor) {
      contentLogger.warn(`Editor não encontrado para ${fieldName} (índice ${index}, tipo=${tipoConsulta})`);
      return false;
    }

    if (typeof _preservarRemediosCamera === 'function' && (fieldName === 'medicacoes_em_uso' || fieldName === 'uso')) {
      value = _preservarRemediosCamera(editor, value, fieldName);
    }
    await setFroalaValueSynced(editor, this._toFroalaHtml(value));
    highlightElement(editor);
    return true;
  }

  /**
   * Remédio lido pela câmera: ACRESCENTA uma linha, sem apagar o que existe.
   * Só clica na aba se os editores ainda não estão na página: reabrir Atendimento
   * faz o SHOSP remontar os editores e perder o que não foi salvo.
   */
  async injectRemedioCamera(data) {
    const linha = String((data && data.texto) || '').trim();
    if (!linha) return { success: false, error: 'remédio sem nome' };
    await this.detector.refresh();

    let aba = 'conduta';
    let campo = 'tratamento';
    if (data.destino === 'em_uso') {
      aba = this._abaEmUso(data.tipo);
      campo = aba === 'retorno' ? 'uso' : 'medicacoes_em_uso';
    } else if (data.destino !== 'conduta') {
      return { success: false, error: 'destino desconhecido' };
    }

    const tabId = this.detector.getTabId(aba);
    if (!tabId) return { success: false, error: 'aba não encontrada' };
    const num = extractTabNumber(tabId);
    // Nas três abas (Atendimento, Retorno, Conduta) o campo é o SEGUNDO editor.
    let editores = this.findFrElementsInTab(num);
    if (editores.length < 2) {
      await this.clickTab(tabId);
      for (let w = 0; w < 4000; w += 200) {
        editores = this.findFrElementsInTab(num);
        if (editores.length >= 2) break;
        await new Promise(r => setTimeout(r, 200));
      }
    }
    const editor = editores[1];
    if (!editor) return { success: false, error: 'campo não encontrado; abra o prontuário' };

    const { texto, jaConstava } = _comporComRemedio(editor.innerText, linha, data.aliases);
    if (jaConstava) return { success: true, jaConstava: true };
    await setFroalaValueSynced(editor, this._toFroalaHtml(texto));
    highlightElement(editor);
    if (!_normalizarRemedio(editor.innerText).includes(_normalizarRemedio(linha))) {
      return { success: false, error: 'o SHOSP não aceitou o texto' };
    }
    window.__shospRemediosCamera = [...(window.__shospRemediosCamera || []), { campo, texto: linha, aliases: data.aliases || [] }].slice(-50);
    contentLogger.success(`Remédio da câmera registrado (${campo})`);
    return { success: true };
  }

  // Onde fica "em uso": Retorno se a consulta é retorno. Sem essa informação, vale a
  // aba aberta; senão, a que já tem texto; senão, Atendimento.
  _abaEmUso(tipo) {
    if (tipo === 'retorno') return 'retorno';
    if (tipo === 'primeira_consulta') return 'atendimento';
    const editores = nome => {
      const id = this.detector.getTabId(nome);
      const c = id && document.querySelector(`[id*="divTextoProntuarioServico${extractTabNumber(id)}"]`);
      return c ? Array.from(c.querySelectorAll('.fr-element')) : [];
    };
    const ret = editores('retorno');
    const at = editores('atendimento');
    const visivel = els => els.some(e => e.offsetParent !== null);
    const temTexto = els => els.some(e => (e.innerText || '').trim());
    if (visivel(ret) !== visivel(at)) return visivel(ret) ? 'retorno' : 'atendimento';
    return temTexto(ret) && !temTexto(at) ? 'retorno' : 'atendimento';
  }

  /**
   * Identifies an editor by looking for specific label text in its parent container.
   * This is robust against SHOSP hiding/showing multiple tabs and indices shifting.
   */
  findEditorByLabel(labelText, fallbackIndex) {
    const allBoxes = Array.from(document.querySelectorAll('.fr-box'));
    const lowerLabel = labelText.toLowerCase();

    // Helper to check if element is actually visible to the user
    const isVisible = (el) => {
      if (!el.offsetParent) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.top > -5000 && rect.left > -5000;
    };

    const visibleBoxes = allBoxes.filter(isVisible);

    // 1. Search in visible boxes by label
    for (const box of visibleBoxes) {
      const container = box.closest('.form-group') || box.closest('td') || box.parentElement;
      if (container && container.textContent.toLowerCase().includes(lowerLabel)) {
        contentLogger.info(`Editor encontrado por label visível: ${labelText}`);
        return box.querySelector('.fr-element.fr-view');
      }
    }

    // 2. Fallback to visible boxes by relative index (assumes we just clicked the tab)
    if (visibleBoxes.length > 0 && fallbackIndex !== undefined && fallbackIndex < visibleBoxes.length) {
      contentLogger.info(`Editor encontrado por índice visível para ${labelText}: ${fallbackIndex}`);
      return visibleBoxes[fallbackIndex].querySelector('.fr-element.fr-view');
    }

    // 3. Absolute fallback to global array by index
    if (fallbackIndex !== undefined && allBoxes.length > fallbackIndex) {
      contentLogger.warn(`Caindo em fallback global por índice para ${labelText}: ${fallbackIndex}`);
      return allBoxes[fallbackIndex].querySelector('.fr-element.fr-view');
    }

    return null;
  }

  async fillOdOeInputs(tabName, fieldType, data) {
    const tabId = this.detector.getTabId(tabName);
    if (tabId && !(await this.clickTab(tabId))) return false;

    let filled = false;

    for (const eye of ['od', 'oe']) {
      const value = data[eye];
      if (value !== null && value !== undefined) {
        const fieldId = this.detector.getFieldId(`${fieldType}.${eye}`);
        if (!fieldId) continue;

        const input = await waitForElement(() => document.getElementById(fieldId), 2000);
        if (input) {
          setInputValue(input, value);
          highlightElement(input);
          filled = true;
        }
      }
    }

    return filled;
  }

  // `avisos` (opcional) recebe o texto de cada valor que a leitura apagou da
  // ficha: o campo pode ter sido digitado à mão, e o médico precisa saber.
  async fillRefractionFields(tabName, fieldType, data, avisos) {
    const tabId = this.detector.getTabId(tabName);
    if (tabId && !(await this.clickTab(tabId))) return false;

    let filled = false;

    const ausente = (v) => v === null || v === undefined || String(v).trim() === '';
    // Limpa o campo e devolve o que havia nele ('' se vazio ou não encontrado).
    const apagar = async (eye, prop) => {
      const id = this.detector.getFieldId(`${fieldType}.${eye}.${prop}`);
      const input = id ? await waitForElement(() => document.getElementById(id), 200) : null;
      if (!input) return '';
      const antigo = String(input.value == null ? '' : input.value).trim();
      setInputValue(input, '');
      return antigo.replace(/^-/, '−');
    };
    const avisar = (eye, motivo, apagados) => {
      if (!apagados || !avisos) return;
      const bloco = fieldType === 'refracaoEstatica' ? 'Estática ' : '';
      avisos.push(`${bloco}${eye.toUpperCase()}: ${motivo}; apaguei ${apagados} que estava na ficha. Confira.`);
    };
    const cilEixo = (cil, eixo) => (cil && eixo ? `${cil} × ${eixo}` : cil || (eixo && `o eixo ${eixo}`));

    for (const eye of ['od', 'oe']) {
      const eyeData = data[eye];
      if (!eyeData) {
        // [CORREÇÃO CLÍNICA] Se o olho for nulo (ex: olho cego), limpar os campos
        // para evitar que graus de consultas antigas permaneçam residuais na tela.
        const esf = await apagar(eye, 'esf');
        const cil = await apagar(eye, 'cil');
        const eixo = await apagar(eye, 'eixo');
        avisar(eye, 'sem leitura deste olho', [esf, cilEixo(cil, eixo)].filter(Boolean).join(cil ? ' ' : ' e '));
        continue;
      }

      // Objeto sem esfera nem cilindro não é leitura: não mexe na ficha.
      const semEsf = ausente(eyeData.esf);
      const semCil = ausente(eyeData.cil);
      if (semEsf && semCil) continue;

      // ESF — valor antigo ao lado de cilindro novo misturaria duas leituras.
      if (semEsf) {
        avisar(eye, 'a leitura veio sem esférico', await apagar(eye, 'esf'));
      } else {
        const fieldId = this.detector.getFieldId(`${fieldType}.${eye}.esf`);
        if (fieldId) {
          const input = await waitForElement(() => document.getElementById(fieldId), 2000);
          if (input) {
            setInputValue(input, formatEsf(eyeData.esf));
            highlightElement(input);
            filled = true;
          }
        }
      }

      // CIL e EIXO andam juntos: leitura sem cilindro (ausente ou zero) limpa os
      // dois — o cilindro de outra leitura não pode ficar com o esférico novo.
      if (this._isZeroOrEmptyCil(eyeData.cil)) {
        const cil = await apagar(eye, 'cil');
        const eixo = await apagar(eye, 'eixo');
        // O OCR marca quando descartou um cilindro que viu, mas sem eixo.
        const motivo = eyeData._cilDescartadoPorEixo
          ? 'o cilindro não pôde ser lido com segurança (sem eixo)'
          : 'a leitura veio sem cilindro';
        avisar(eye, motivo, cilEixo(cil, eixo));
        continue;
      }

      // CIL
      {
        const fieldId = this.detector.getFieldId(`${fieldType}.${eye}.cil`);
        if (fieldId) {
          const input = await waitForElement(() => document.getElementById(fieldId), 2000);
          if (input) {
            setInputValue(input, formatCil(eyeData.cil));
            highlightElement(input);
            filled = true;
          }
        }
      }

      // EIXO
      const eixoFieldId = this.detector.getFieldId(`${fieldType}.${eye}.eixo`);
      if (eyeData.eixo !== null && eyeData.eixo !== undefined) {
        if (eixoFieldId) {
          const input = await waitForElement(() => document.getElementById(eixoFieldId), 2000);
          if (input) {
            const eixoValue = parseRefEixo(eyeData.eixo);
            setInputValue(input, eixoValue !== null ? String(eixoValue) : String(eyeData.eixo));
            highlightElement(input);
            filled = true;
          }
        }
      } else {
        await apagar(eye, 'eixo');
      }
    }

    return filled;
  }

  _isZeroOrEmptyCil(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return true;
    const n = parseFloat(s.replace(/−/g, '-').replace(/,/g, '.').replace(/^([+-])\s+/, '$1'));
    return !isNaN(n) && n === 0;
  }

  _hasAdicaoValue(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return false;
    const match = s.replace(/−/g, '-').match(/[+-]?\s*\d+(?:[.,]\d+)?/);
    if (!match) return false;
    const n = parseFloat(match[0].replace(/\s+/g, '').replace(/,/g, '.'));
    return !isNaN(n) && n !== 0;
  }

  async _readRefracaoDinamicaFromDom() {
    const readEyes = () => {
      const out = { od: { esf: '', cil: '', eixo: '' }, oe: { esf: '', cil: '', eixo: '' } };
      let found = 0;
      for (const eye of ['od', 'oe']) {
        for (const prop of ['esf', 'cil', 'eixo']) {
          const id = this.detector.getFieldId(`refracao.${eye}.${prop}`);
          const el = id ? document.getElementById(id) : null;
          if (el) {
            found++;
            out[eye][prop] = String(el.value == null ? '' : el.value).trim();
          }
        }
      }
      return { out, found };
    };

    let { out, found } = readEyes();
    if (found === 0) {
      const refTabId = this.detector.getTabId('refracao');
      if (refTabId && (await this.clickTab(refTabId))) {
        await waitForElement(() => {
          const id = this.detector.getFieldId('refracao.od.esf');
          return id ? document.getElementById(id) : null;
        }, 2000);
        ({ out, found } = readEyes());
      }
    }

    for (const eye of ['od', 'oe']) {
      if (this._isZeroOrEmptyCil(out[eye].cil)) {
        out[eye].cil = '';
        out[eye].eixo = '';
      }
    }

    const adicaoId = this.detector.getFieldId('refracao.adicao');
    const adicaoEl = adicaoId ? document.getElementById(adicaoId) : null;
    if (adicaoEl) found++;
    const adicaoRaw = adicaoEl ? String(adicaoEl.value == null ? '' : adicaoEl.value).trim() : '';
    const adicao = this._hasAdicaoValue(adicaoRaw) ? adicaoRaw : '';

    const isCheckboxChecked = (val) => {
      const scope = document.querySelector?.('#divCategoriaProntuarioAtendimento-78074') || document;
      const direct = scope.querySelector?.(`input[type="checkbox"][value="${val}"]`);
      if (direct) return !!direct.checked;
      return !!scope.querySelector?.(`input[type="checkbox"][value="${val}"]:checked`);
    };
    const multifocalChecked = isCheckboxChecked('MULTIFOCAL');
    const bifocalChecked = isCheckboxChecked('BIFOCAL');

    const isEmpty = ![
      out.od.esf, out.od.cil, out.od.eixo,
      out.oe.esf, out.oe.cil, out.oe.eixo,
      adicao
    ].some(Boolean);

    return {
      od: out.od,
      oe: out.oe,
      adicao,
      multifocalChecked,
      bifocalChecked,
      isEmpty,
      foundCount: found
    };
  }

  _findObservacaoOculosElements() {
    const textareaId = this.detector.getFieldId('receitaOculos.observacao');
    const textarea = textareaId ? document.getElementById(textareaId) : null;
    const frElement =
      textarea?.previousElementSibling?.querySelector?.('.fr-element') ||
      textarea?.parentElement?.querySelector?.('.fr-box .fr-element') ||
      document.querySelector?.('#divCadastro-oculos .fr-box .fr-element') ||
      null;
    return { textarea, frElement };
  }

  _isInputOccupied(el) {
    return !!(el && String(el.value || '').trim());
  }

  _isObservacaoOculosOccupied(textarea, frElement) {
    const frText = frElement
      ? String(frElement.innerText ?? frElement.textContent ?? frElement.innerHTML ?? '')
        .replace(/<[^>]*>/g, '')
        .replace(/\u00a0/g, ' ')
        .trim()
      : '';
    if (frText) return true;

    const taText = textarea
      ? String(textarea.value || '')
        .replace(/<[^>]*>/g, '')
        .replace(/\u00a0/g, ' ')
        .trim()
      : '';
    return !!taText;
  }

  _isElementoVisivelImpressao(el) {
    if (!el || el.disabled) return false;
    if (typeof getComputedStyle === 'function') {
      try {
        const st = getComputedStyle(el);
        if (st && (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0')) return false;
      } catch (_e) { /* ambiente sem CSSOM completo */ }
    }
    if ('offsetParent' in el && el.offsetParent === null) return false;
    if (typeof el.getBoundingClientRect === 'function') {
      const r = el.getBoundingClientRect();
      if (r && r.width === 0 && r.height === 0) return false;
    }
    return true;
  }

  _normalizarRotuloImpressao(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  _rotuloDeElementoImpressao(el) {
    if (!el) return '';
    const isInput = String(el.tagName || '').toUpperCase() === 'INPUT';
    const raw = isInput ? (el.value || el.textContent || '') : (el.textContent || el.value || '');
    return this._normalizarRotuloImpressao(raw);
  }

  _encontrarBotaoImprimirOculos() {
    const container =
      document.getElementById('divCadastro-oculos') ||
      document.querySelector?.('#divCadastro-oculos') ||
      null;
    if (!container || typeof container.querySelectorAll !== 'function') {
      return { button: null, diag: { containerEncontrado: false, botoes: [] } };
    }

    const candidatos = Array.from(
      container.querySelectorAll('button, a, input[type="button"], input[type="submit"], [role="button"]')
    );
    const botoesDiag = [];
    let melhor = null;
    let melhorScore = 0;

    for (const el of candidatos) {
      if (!this._isElementoVisivelImpressao(el)) continue;

      const id = String(el.id || '');
      const texto = this._rotuloDeElementoImpressao(el);
      const titleRaw = (el.getAttribute && (el.getAttribute('title') || el.getAttribute('aria-label'))) || el.title || '';
      const title = this._normalizarRotuloImpressao(titleRaw);
      const onclickRaw = (el.getAttribute && el.getAttribute('onclick')) || el.onclick || '';
      const onclick = this._normalizarRotuloImpressao(typeof onclickRaw === 'function' ? '' : onclickRaw);
      const temIconePrint = !!(
        el.querySelector?.('.fa-print, .glyphicon-print, .icon-print, [class*="print"]') ||
        /\bprint\b/i.test(String(el.className || ''))
      );

      if (botoesDiag.length < 20) {
        botoesDiag.push({
          id,
          tag: String(el.tagName || '').toLowerCase(),
          texto,
          title,
          temIconePrint,
        });
      }

      const combinado = `${texto} ${title}`.trim();
      if (/\b(?:nao\s+imprimir|cancelar|excluir|apagar|remover|fechar)\b/.test(combinado)) continue;

      // Ignora botões de linhas do histórico de receitas antigas (tr com data DD/MM/AAAA e sem campos editáveis)
      const tr = typeof el.closest === 'function' ? el.closest('tr') : null;
      if (tr) {
        const trTexto = String(tr.textContent || '');
        const temData = /\b\d{2}\/\d{2}\/\d{4}\b/.test(trTexto);
        const temInputsEdicao = typeof tr.querySelector === 'function' && !!tr.querySelector('input[type="text"], textarea');
        if (temData && !temInputsEdicao) continue;
      }

      let score = 0;
      if (/imprimir/i.test(id)) score = Math.max(score, 10);
      if (/^(?:imprimir|salvar e imprimir|imprimir receita|imprimir oculos|imprimir receita de oculos)$/.test(texto)) {
        score = Math.max(score, 8);
      }
      if (/\bimprimir\b/.test(texto) || /\bimprimir\b/.test(title)) {
        score = Math.max(score, 6);
      }
      if (/\b(?:imprimir|print)\b/.test(onclick) || temIconePrint) {
        score = Math.max(score, 4);
      }

      if (score > 0) {
        const emTabela = typeof el.closest === 'function' && !!el.closest('tbody tr');
        if (!emTabela) score += 1;
        if (score > melhorScore) {
          melhorScore = score;
          melhor = el;
        }
      }
    }

    return {
      button: melhor,
      diag: { containerEncontrado: true, botoes: botoesDiag },
    };
  }

  async _confirmarModalImpressaoSeHouver(modaisAntes) {
    const MODAL_SEL = '.modal.in, .modal.show, .modal[style*="display: block"], .swal2-container, .sweet-alert.visible, .ui-dialog, [role="dialog"], [role="alertdialog"]';
    const antes = modaisAntes instanceof Set ? modaisAntes : new Set();
    const coletarModaisVisiveis = () => {
      if (typeof document.querySelectorAll !== 'function') return [];
      return Array.from(document.querySelectorAll(MODAL_SEL)).filter(m => this._isElementoVisivelImpressao(m));
    };

    const prazo = Date.now() + 600;
    while (Date.now() <= prazo) {
      const modaisNovos = coletarModaisVisiveis().filter(m => !antes.has(m));
      for (const modal of modaisNovos) {
        if (typeof modal.querySelectorAll !== 'function') continue;
        const btns = Array.from(modal.querySelectorAll('button, a, input[type="button"], input[type="submit"], [role="button"]'));
        for (const b of btns) {
          if (!this._isElementoVisivelImpressao(b)) continue;
          const texto = this._rotuloDeElementoImpressao(b);
          const titleRaw = (b.getAttribute && (b.getAttribute('title') || b.getAttribute('aria-label'))) || b.title || '';
          const title = this._normalizarRotuloImpressao(titleRaw);
          const rotulo = texto || title;
          if (!rotulo) continue;
          if (/\b(?:cancelar|nao|fechar|voltar|sair)\b/.test(rotulo)) continue;
          if (/^(?:confirmar|sim|imprimir|ok|sim,?\s*imprimir|confirmar\s+impressao|salvar\s+e\s+imprimir)$/.test(rotulo)) {
            b.click();
            contentLogger.success(`[ReceitaOculos] Modal de impressão confirmado via "${rotulo}"`);
            return { modalConfirmado: true, modalBotao: rotulo };
          }
        }
      }
      if (Date.now() >= prazo) break;
      await new Promise(r => setTimeout(r, 100));
    }
    return { modalConfirmado: false };
  }

  async _imprimirReceitaOculos() {
    const MODAL_SEL = '.modal.in, .modal.show, .modal[style*="display: block"], .swal2-container, .sweet-alert.visible, .ui-dialog, [role="dialog"], [role="alertdialog"]';
    const modaisAntes = new Set(
      (typeof document.querySelectorAll === 'function' ? Array.from(document.querySelectorAll(MODAL_SEL)) : [])
        .filter(m => this._isElementoVisivelImpressao(m))
    );

    const { button, diag } = this._encontrarBotaoImprimirOculos();
    if (!button) {
      contentLogger.warn('[ReceitaOculos] Botão de imprimir não encontrado em #divCadastro-oculos:', JSON.stringify(diag));
      return { impresso: false, modalConfirmado: false, reason: 'botao_imprimir_nao_encontrado', diag };
    }

    const rotulo = this._rotuloDeElementoImpressao(button) || button.id || 'imprimir';
    const previasAntes = typeof _previasAbertas === 'function' ? _previasAbertas() : new Set();
    button.click();
    contentLogger.info(`[ReceitaOculos] Botão de imprimir acionado ("${rotulo}")`);

    const modalRes = await this._confirmarModalImpressaoSeHouver(modaisAntes);
    // O Imprimir do SHOSP só abre a prévia em PDF; manda imprimir a prévia.
    const pdf = typeof _imprimirPdfDaPrevia === 'function'
      ? await _imprimirPdfDaPrevia(previasAntes)
      : { impresso: false, reason: 'sem_previa' };
    if (!pdf.impresso) contentLogger.warn('[ReceitaOculos] Prévia em PDF não impressa:', pdf.reason);
    return {
      pdfImpresso: !!pdf.impresso,
      pdfReason: pdf.reason || null,
      impresso: true,
      modalConfirmado: !!modalRes.modalConfirmado,
      modalBotao: modalRes.modalBotao || null,
      reason: null,
      diag: null,
    };
  }

  async copyRefracaoDinamicaParaReceitaOculos(options) {
    const ref = await this._readRefracaoDinamicaFromDom();
    if (ref.foundCount === 0) {
      contentLogger.warn('[ReceitaOculos] Campos da Refração Dinâmica não encontrados no DOM');
      return { copied: false, reason: 'refracao_nao_encontrada' };
    }
    if (ref.isEmpty) {
      contentLogger.info('[ReceitaOculos] Refração Dinâmica vazia — nada copiado para Receita de óculos');
      return { copied: false, reason: 'refracao_vazia' };
    }

    const tabId = this.detector.getTabId('receitaOculos');
    if (tabId && !(await this.clickTab(tabId))) {
      contentLogger.warn('[ReceitaOculos] Aba Receita de óculos não encontrada — cópia abortada');
      return { copied: false, reason: 'tab_not_found' };
    }

    const firstId = this.detector.getFieldId('receitaOculos.od.esf');
    if (firstId) {
      await waitForElement(() => document.getElementById(firstId), 2000);
    }

    let writtenCount = 0;
    let skippedCount = 0;

    for (const eye of ['od', 'oe']) {
      for (const prop of ['esf', 'cil', 'eixo']) {
        const val = ref[eye][prop] || '';
        if (!val) continue;
        const fieldId = this.detector.getFieldId(`receitaOculos.${eye}.${prop}`);
        if (!fieldId) continue;
        const input = await waitForElement(() => document.getElementById(fieldId), 200);
        if (!input) continue;
        if (this._isInputOccupied(input)) {
          skippedCount++;
          continue;
        }
        setInputValue(input, val);
        highlightElement(input);
        writtenCount++;
      }
    }

    const adicaoId = this.detector.getFieldId('receitaOculos.adicao');
    const adicaoInput = adicaoId
      ? await waitForElement(() => document.getElementById(adicaoId), 200)
      : null;
    if (ref.adicao && adicaoInput) {
      if (this._isInputOccupied(adicaoInput)) {
        skippedCount++;
      } else {
        setInputValue(adicaoInput, ref.adicao);
        highlightElement(adicaoInput);
        writtenCount++;
      }
    }

    const adicaoNoDestino = adicaoInput ? String(adicaoInput.value == null ? '' : adicaoInput.value).trim() : '';
    const temAdicao = this._hasAdicaoValue(adicaoNoDestino) || (!adicaoInput && this._hasAdicaoValue(ref.adicao));

    let tipoLente = null;
    if (temAdicao) {
      if (ref.bifocalChecked && !ref.multifocalChecked) {
        tipoLente = 'bifocal';
      } else if (ref.multifocalChecked && !ref.bifocalChecked) {
        tipoLente = 'multifocal';
      } else if (options && options.tipoLente === 'bifocal') {
        tipoLente = 'bifocal';
      } else {
        tipoLente = 'multifocal';
      }
    }

    const recuo = '     ';
    let observacao = `\n${recuo}Medir distância interpupilar`;
    if (tipoLente === 'multifocal') {
      observacao = `\n${recuo}Lentes multifocais\n\n${recuo}Medir distância interpupilar`;
    } else if (tipoLente === 'bifocal') {
      observacao = `\n${recuo}Lentes bifocais\n\n${recuo}Medir distância interpupilar`;
    }

    if (observacao) {
      let { textarea, frElement } = this._findObservacaoOculosElements();
      const precisaEsperarFroala = !frElement && (
        textarea?.classList?.contains?.('editorFroala') ||
        !!document.querySelector?.('#divCadastro-oculos .fr-box')
      );
      if (precisaEsperarFroala) {
        for (let w = 0; w < 1500; w += 150) {
          ({ textarea, frElement } = this._findObservacaoOculosElements());
          if (frElement) break;
          await new Promise(r => setTimeout(r, 150));
        }
      }
      if (this._isObservacaoOculosOccupied(textarea, frElement)) {
        skippedCount++;
      } else if (frElement) {
        const obsHtml = this._toFroalaHtml(observacao).replace(/(^|<br>)( +)/g, (_m, br, sp) => br + '&nbsp;'.repeat(sp.length));
        await setFroalaValueSynced(frElement, obsHtml);
        highlightElement(frElement);
        writtenCount++;
      } else if (textarea) {
        setInputValue(textarea, observacao);
        highlightElement(textarea);
        writtenCount++;
      }
    }

    if (writtenCount === 0 && skippedCount > 0) {
      contentLogger.info('[ReceitaOculos] Todos os campos de destino já estavam ocupados — mantidos sem sobrescrever');
      return { copied: false, reason: 'receita_ja_preenchida', writtenCount: 0, skippedCount };
    }
    if (writtenCount === 0) {
      return { copied: false, reason: 'refracao_vazia', writtenCount: 0, skippedCount: 0 };
    }

    let impresso = false;
    let modalConfirmado = false;
    let printReason = null;
    let printDiag = null;
    if (options && options.imprimir) {
      await new Promise(r => setTimeout(r, 150));
      const printRes = await this._imprimirReceitaOculos();
      impresso = !!printRes.impresso;
      modalConfirmado = !!printRes.modalConfirmado;
      printReason = printRes.reason || null;
      printDiag = printRes.diag || null;
    }

    const reason = skippedCount > 0 ? 'copied_partial' : 'copied';
    contentLogger.success(
      `[ReceitaOculos] Receita preenchida (${writtenCount} campo(s) copiado(s)` +
      `${skippedCount > 0 ? `, ${skippedCount} já ocupado(s) preservado(s)` : ''})` +
      `${impresso ? ' — impressão acionada' : ''}`
    );
    return {
      copied: true,
      reason,
      writtenCount,
      skippedCount,
      hasAdicao: temAdicao,
      tipoLente,
      impresso,
      modalConfirmado,
      printReason,
      printDiag,
    };
  }

  async injectExamesNormais(data) {
    let success = false;

    // Biomicroscopia — só injeta se o dado for fornecido.
    // Pode vir null quando o diagnóstico afirma achado de segmento anterior e não há
    // texto descrito: nesse caso o campo fica VAZIO para o médico redigir, em vez de
    // receber o template normal que contradiria o diagnóstico (log 2026-07-29).
    const bioTabId = data.biomicroscopia ? this.detector.getTabId('biomicroscopia') : null;
    if (bioTabId && (await this.clickTab(bioTabId))) {
      const tabNumber = extractTabNumber(bioTabId);
      // Polling: aguarda editores Froala inicializarem após o container aparecer
      let frElements = [];
      for (let w = 0; w < 3000; w += 150) {
        frElements = this.findFrElementsInTab(tabNumber);
        if (frElements.length > 0) break;
        await new Promise(r => setTimeout(r, 150));
      }

      if (frElements.length > 0) {
        const bioText = this._toFroalaHtml(data.biomicroscopia);
        await setFroalaValueSynced(frElements[0], bioText);
        highlightElement(frElements[0]);
        success = true;
        contentLogger.success('Biomicroscopia injetada');
      } else {
        contentLogger.warn('Editor Froala para Biomicroscopia não encontrado.');
      }
    }

    // Fundoscopia — só injeta se o dado for fornecido
    if (data.fundoscopia) {
      const fundoTabId = this.detector.getTabId('fundoscopia');
      if (fundoTabId && (await this.clickTab(fundoTabId))) {
        const tabNumber = extractTabNumber(fundoTabId);
        let frElements = [];
        for (let w = 0; w < 3000; w += 150) {
          frElements = this.findFrElementsInTab(tabNumber);
          if (frElements.length > 0) break;
          await new Promise(r => setTimeout(r, 150));
        }
        if (frElements.length > 0) {
          const fundoText = this._toFroalaHtml(data.fundoscopia);
          await setFroalaValueSynced(frElements[0], fundoText);
          highlightElement(frElements[0]);
          success = true;
          contentLogger.success('Fundoscopia injetada');
        } else {
          contentLogger.warn('Editor Froala para Fundoscopia não encontrado.');
        }
      }
    } else {
      contentLogger.info('Fundoscopia não mencionada — campo não injetado.');
    }

    return success;
  }

  /**
   * Apaga o texto NORMAL que o gatilho de voz escreveu em biomicroscopia/fundoscopia.
   * Só apaga se o campo tiver exatamente esse texto: o que o médico digitou ou alterou
   * nunca é removido.
   */
  async removerExameNormal(data) {
    const campo = data && data.campo;
    if (!['biomicroscopia', 'fundoscopia'].includes(campo) || !data.texto) {
      return { success: false, error: 'Pedido inválido' };
    }
    const tabId = this.detector.getTabId(campo);
    if (!tabId || !(await this.clickTab(tabId))) {
      return { success: false, error: 'Aba do exame não encontrada' };
    }
    let editor = null;
    for (let w = 0; w < 3000 && !editor; w += 150) {
      editor = this.findFrElementsInTab(extractTabNumber(tabId))[0] || null;
      if (!editor) await new Promise(r => setTimeout(r, 150));
    }
    if (!editor) return { success: false, error: 'Campo do exame não encontrado' };
    const plano = (html) => String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ')
      .replace(/[\u200B\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
    if (plano(editor.innerHTML) !== plano(this._toFroalaHtml(data.texto))) {
      return { success: false, error: 'O texto do campo já é outro. Confira na ficha.' };
    }
    await setFroalaValueSynced(editor, '');
    highlightElement(editor);
    return { success: true };
  }

  /**
   * Campos de texto da aba Glaucoma, com rótulo e tipo. `el` é o alvo da escrita
   * (o .fr-element para Froala). Não lê valores — só `temConteudo` (booleano).
   */
  _camposDaAbaGlaucoma(container) {
    const out = [];
    const fontes = new Set();
    for (const box of container.querySelectorAll('.fr-box')) {
      const el = box.querySelector('.fr-element');
      if (!el) continue;
      const ta = _findFroalaSourceTextarea(el);
      if (ta) fontes.add(ta);
      out.push({
        tipo: 'froala', id: ta?.id || '', rotulo: _rotuloDoCampoShosp(box), el,
        vis: !!box.offsetParent, temConteudo: !!String(el.textContent || '').trim(),
      });
    }
    for (const f of container.querySelectorAll('textarea, input[type="text"], input:not([type])')) {
      if (fontes.has(f)) continue;
      out.push({
        tipo: f.tagName === 'TEXTAREA' ? 'textarea' : 'input', id: f.id || '', rotulo: _rotuloDoCampoShosp(f), el: f,
        vis: !!f.offsetParent, temConteudo: !!String(f.value || '').trim(),
        froalaPendente: f.tagName === 'TEXTAREA' && f.classList.contains('editorFroala'),
      });
    }
    return out;
  }

  async _abrirAbaGlaucoma() {
    const tabId = this.detector.getTabId('glaucoma') || TAB_IDS.glaucoma;
    if (!(await this.clickTab(tabId))) return { container: null, campos: [] };
    const num = extractTabNumber(tabId);
    let container = null, campos = [];
    for (let w = 0; w < 3000; w += 150) {
      container = document.querySelector(`[id*="divTextoProntuarioServico${num}"]`);
      if (container) {
        campos = this._camposDaAbaGlaucoma(container);
        // Não basta haver rótulo (tonometria aparece antes): espera o campo OCT
        // único e com o editor já montado.
        if (_campoOctPronto(_escolherCampoOct(campos).campo)) break;
      }
      await new Promise(r => setTimeout(r, 150));
    }
    return { container, campos };
  }

  /** Dump estrutural (sem valores) dos campos da aba Glaucoma. */
  async dumpCamposGlaucoma() {
    const { container, campos } = await this._abrirAbaGlaucoma();
    return {
      container: container ? container.id : null,
      campos: campos.map((c, i) => ({ i, tipo: c.tipo, id: c.id, rotulo: c.rotulo, vis: c.vis, temConteudo: c.temConteudo })),
    };
  }

  /**
   * Escreve o laudo de OCT no campo OCT da aba Glaucoma.
   * Não sobrescreve campo com conteúdo sem `substituir: true`.
   */
  async injectOctLaudo({ laudo, substituir } = {}) {
    const texto = String(laudo || '').trim();
    if (!texto) return { success: false, error: 'Laudo vazio' };

    const { container, campos } = await this._abrirAbaGlaucoma();
    if (!container) return { success: false, error: 'Aba Glaucoma não abriu — a ficha do paciente está aberta?' };

    const { campo, motivo, casam } = _escolherCampoOct(campos);
    const resumoCampos = campos.map(c => `${c.tipo}:${c.rotulo || '(sem rótulo)'}`);
    if (!campo) {
      const erro = motivo === 'ambiguo'
        ? `Mais de um campo com rótulo de OCT na aba Glaucoma (${casam.map(c => c.rotulo).join(' | ')}) — nada injetado`
        : 'Campo OCT não encontrado na aba Glaucoma — nada injetado';
      contentLogger.warn(`[OCT] ${erro}. Campos vistos: ${resumoCampos.join(' ; ')}`);
      return { success: false, error: erro, campos: resumoCampos };
    }

    if (!_campoOctPronto(campo)) {
      return { success: false, error: 'O editor do campo OCT ainda não carregou — tente de novo em instantes', campos: resumoCampos };
    }

    const info = { id: campo.id, rotulo: campo.rotulo, tipo: campo.tipo };
    if (campo.temConteudo && !substituir) {
      return { success: false, ocupado: true, campo: info, error: `O campo "${campo.rotulo}" já tem texto` };
    }

    if (campo.tipo === 'froala') {
      // Escapa antes de virar HTML: "E/D < 0,5" seria comido pelo sanitizador de tags.
      const html = texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
      await setFroalaValueSynced(campo.el, html);
    } else {
      setInputValue(campo.el, texto);
    }
    highlightElement(campo.el);

    // Readback: o que o SHOSP vai salvar (textarea fonte), depois do re-sync de 150ms.
    await new Promise(r => setTimeout(r, 400));
    const fonte = campo.tipo === 'froala' ? _findFroalaSourceTextarea(campo.el) : campo.el;
    const salvo = fonte ? String(fonte.value || '') : '';
    contentLogger.success(`[OCT] laudo injetado em "${campo.rotulo}" (${campo.id || 'sem id'}); fonte com ${salvo.length} chars`);
    return { success: true, campo: info, readback: { fonte: !!fonte, chars: salvo.length } };
  }

  /**
   * Encontra editores Froala dentro de uma aba específica pelo número da aba.
   * Esta é a lógica robusta do v4 que funciona corretamente.
   *
   * v5.1: o fallback "todos .fr-box visíveis ordenados por Y" agora é OPT-IN
   * via parâmetro `{ allowYPositionFallback: true }`. Por padrão, retorna
   * array vazio quando não consegue identificar o container correto da aba —
   * forçando quem chamou a tomar decisão explícita (abortar com erro vs.
   * arriscar escrever no editor errado). O fallback original tinha potencial
   * de injetar texto no editor de outra aba quando duas abas estavam
   * simultaneamente visíveis (raro, mas catastrófico clinicamente).
   */
  findFrElementsInTab(tabNumber, options = {}) {
    const allowYPositionFallback = options.allowYPositionFallback === true;

    const isVisible = (el) => {
      if (!el.offsetParent) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
    };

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

    // 1. Tentar encontrar pelo container principal da aba (divTextoProntuarioServico)
    const specificDiv = document.querySelector(`[id*="divTextoProntuarioServico${numTab}"]`);
    if (specificDiv) {
      const elements = Array.from(specificDiv.querySelectorAll('.fr-element'));
      if (elements.length > 0) {
        contentLogger.debug(`[Tab ${tabNumber}] ${elements.length} editor(es) via divTextoProntuarioServico`);
        return elements;
      }
    }

    // 2. Qualquer container com tabNumber ou numTab no ID (exceto o próprio tdCadastro que é o header)
    const candidates = Array.from(document.querySelectorAll(`[id*="${numTab}"], [id*="${tabNumber}"]`))
      .filter(el => !el.id.startsWith('tdCadastro'));
    for (const container of candidates) {
      const elements = Array.from(container.querySelectorAll('.fr-element'));
      if (elements.length > 0) {
        contentLogger.debug(`[Tab ${tabNumber}] ${elements.length} editor(es) via container ${container.id}`);
        return elements;
      }
    }

    // 3. Fallback Y-position — somente se explicitamente autorizado.
    if (!allowYPositionFallback) {
      contentLogger.error(`[Tab ${tabNumber}] Container da aba não encontrado e fallback Y-position desativado — abortando.`);
      return [];
    }

    const allVisible = Array.from(document.querySelectorAll('.fr-box'))
      .filter(box => isVisible(box))
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
      .map(box => box.querySelector('.fr-element'))
      .filter(Boolean);

    if (allVisible.length > 0) {
      contentLogger.warn(`[Tab ${tabNumber}] Fallback Y-position autorizado: ${allVisible.length} editor(es) visíveis (use com cautela)`);
    }
    return allVisible;
  }

  async injectConduta(data) {
    const tabId = this.detector.getTabId('conduta');
    if (!tabId || !(await this.clickTab(tabId))) return false;

    // Diagnóstico (CID) é tratado exclusivamente pelo handleSearchCid no sidepanel.
    // Não escrever no #nomeCid aqui — o autocomplete jQuery do SHOSP reage ao
    // evento input/change e selecionaria o CID antes do searchCid, causando duplicata.

    // Espera ativa pelos editores Froala – aguarda pelo menos 1 editor por até 4s
    // CORREÇÃO: não bloquear em 2 editores; injetar conduta assim que 1 aparecer,
    // depois tentar tratamento com espera adicional se necessário.
    const tabNumber = extractTabNumber(tabId);
    let frElements = [];
    const MAX_WAIT_MS = 4000;
    const POLL_MS = 200;
    let waited = 0;

    while (waited < MAX_WAIT_MS) {
      frElements = this.findFrElementsInTab(tabNumber);
      if (frElements.length >= 1) break;
      await new Promise(r => setTimeout(r, POLL_MS));
      waited += POLL_MS;
    }

    if (frElements.length === 0) {
      contentLogger.warn('Nenhum editor Froala encontrado na aba Conduta após espera');
      return false;
    }

    contentLogger.debug(`Encontrados ${frElements.length} editores Froala na aba ${tabNumber} (após ${waited}ms)`);
    let successCount = 0;

    // Primeiro editor: Conduta
    if (data.conduta && frElements.length > 0) {
      const condutaText = this._toFroalaHtml(data.conduta);
      await setFroalaValueSynced(frElements[0], condutaText);
      highlightElement(frElements[0]);
      successCount++;
      contentLogger.success('Campo Conduta injetado');
    }

    // Segundo editor: Tratamento/Receita
    // Se ainda não há 2 editores, aguarda mais 2s antes de desistir
    if (data.tratamento) {
      if (frElements.length < 2) {
        const EXTRA_WAIT = 2000;
        let extraWaited = 0;
        while (extraWaited < EXTRA_WAIT) {
          frElements = this.findFrElementsInTab(tabNumber);
          if (frElements.length >= 2) break;
          await new Promise(r => setTimeout(r, POLL_MS));
          extraWaited += POLL_MS;
        }
      }
      if (frElements.length > 1) {
        const tratamentoText = this._toFroalaHtml(typeof _preservarRemediosCamera === 'function'
          ? _preservarRemediosCamera(frElements[1], data.tratamento, 'tratamento')
          : data.tratamento);
        await setFroalaValueSynced(frElements[1], tratamentoText);
        highlightElement(frElements[1]);
        successCount++;
        contentLogger.success('Campo Tratamento injetado');
      } else {
        contentLogger.warn(`Tratamento não injetado: apenas ${frElements.length} editor(es) encontrado(s) na aba Conduta`);
      }
    }

    return successCount > 0;
  }

  /**
   * Injeta o diagnóstico em campos de texto simples (input/textarea/select)
   * ou em editores Froala identificados pelo label "diagnóstico"/"CID".
   */
  _injectDiagnosticoField(value) {
    // 1. Procurar por ID/Name explícito — não exige offsetParent pois após clickTab
    //    o container da aba pode existir no DOM antes do layout resolver completamente.
    const directInput = document.getElementById('nomeCid')
      || document.querySelector('input[name="diagnostico"]')
      || document.querySelector('input[name="nomeCid"]');
    if (directInput) {
      directInput.value = value;
      directInput.dispatchEvent(new Event('input', { bubbles: true }));
      directInput.dispatchEvent(new Event('change', { bubbles: true }));
      highlightElement(directInput);
      return true;
    }

    // 2. Procurar input/textarea com label contendo "diagnóst" ou "cid"
    //    Tenta visíveis primeiro, depois qualquer um no DOM (pois o layout pode
    //    ainda não ter resolvido offsetParent após o clickTab).
    const allInputs = Array.from(document.querySelectorAll('input[type="text"], textarea'));
    const byVisibility = [
      ...allInputs.filter(i => i.offsetParent),
      ...allInputs.filter(i => !i.offsetParent)
    ];
    for (const input of byVisibility) {
      const container = input.closest('.form-group, td, tr, div') || input.parentElement;
      const labelText = (container?.textContent || '').toLowerCase();
      if (labelText.includes('diagn') || labelText.includes('cid')) {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        highlightElement(input);
        return true;
      }
    }

    // 3. Procurar editor Froala identificado pelo label
    const editor = this.findEditorByLabel('diagnóst', undefined) ||
                   this.findEditorByLabel('diagnostico', undefined) ||
                   this.findEditorByLabel('cid', undefined);
    if (editor) {
      setFroalaValue(editor, value);
      highlightElement(editor);
      return true;
    }

    return false;
  }

  async injectAll(data) {
    contentLogger.info('Iniciando injeção de dados');
    let fieldsInjected = 0;
    // v5.1: lista de avisos retornada ao popup para que o usuário veja quais
    // campos não puderam ser preenchidos com confiança (em vez de só sumir).
    const warnings = [];

    // Forçar atualização do detector antes de cada injeção para parear com o DOM atualizado da SPA
    await this.detector.refresh();

    // Open section
    if (data.audio) {
      const sectionMap = {
        'conclusao': 'conduta',
        'retorno': 'retorno',
        'primeira_consulta': 'atendimento'
      };
      let sectionName = sectionMap[data.audio.tipo] || 'atendimento';

      // Fase pós-dilatação: se não há campos de anamnese para injetar em
      // primeira_consulta, NÃO re-abrir a aba atendimento — o clique nela causa
      // re-renderização dos editores Froala pelo SHOSP, apagando os dados
      // injetados na fase 1. injectConduta() abre a aba conduta por conta própria.
      if (data.audio.tipo === 'primeira_consulta') {
        const hasAnamnese = !!(data.audio.hda || data.audio.medicacoes_em_uso ||
          data.audio.antecedentes_oftalmologicos || data.audio.alteracoes_sistemicas ||
          data.audio.antecedentes_familiares);
        if (!hasAnamnese) {
          contentLogger.info('Fase pós-dilatação sem anamnese — aba atendimento não re-aberta para preservar dados da fase 1.');
          sectionName = null;
        }
      }

      if (sectionName) {
        const tabId = this.detector.getTabId(sectionName);
        if (tabId) {
          contentLogger.info(`Abrindo aba de áudio: ${sectionName} (${tabId})`);
          const tabOpened = await this.clickTab(tabId);
          if (!tabOpened) {
            warnings.push(`Não foi possível abrir a aba "${sectionName}" (${tabId})`);
          }
        } else {
          contentLogger.warn(`Aba de áudio não mapeada/encontrada para: ${sectionName}`);
          warnings.push(`Aba não mapeada/encontrada para: ${sectionName}`);
          // Fallback histórico
          this.openSection(sectionName.charAt(0).toUpperCase() + sectionName.slice(1));
          await new Promise(r => setTimeout(r, TAB_LOAD_DELAY));
        }
      }
    }

    // Inject audio data
    if (data.audio) {
      const tipo = data.audio.tipo;

      if (tipo === 'primeira_consulta') {
        // Polling: aguarda editores Froala da aba atendimento inicializarem.
        // clickTab confirma apenas que o container apareceu; os editores Froala
        // podem levar ciclos extras para serem montados pelo SHOSP.
        const _atenTabId = this.detector.getTabId('atendimento');
        if (_atenTabId) {
          const _atenNum = extractTabNumber(_atenTabId);
          for (let w = 0; w < 3000; w += 150) {
            if (this.findFrElementsInTab(_atenNum).length > 0) break;
            await new Promise(r => setTimeout(r, 150));
          }
        }

        const fields = ['hda', 'medicacoes_em_uso', 'antecedentes_oftalmologicos', 'alteracoes_sistemicas', 'antecedentes_familiares'];
        for (const field of fields) {
          const value = data.audio[field];
          if (!value) continue;
          if (await this.injectSingleField(field, value, 'primeiraConsulta')) {
            fieldsInjected++;
          } else {
            warnings.push(`Campo "${field}" não foi injetado (editor não encontrado)`);
          }
        }
      } else if (tipo === 'retorno') {
        // Polling: aguarda editores Froala da aba retorno inicializarem.
        const _retTabId = this.detector.getTabId('retorno');
        if (_retTabId) {
          const _retNum = extractTabNumber(_retTabId);
          for (let w = 0; w < 3000; w += 150) {
            if (this.findFrElementsInTab(_retNum).length > 0) break;
            await new Promise(r => setTimeout(r, 150));
          }
        }

        if (data.audio.retorno) {
          if (await this.injectSingleField('retorno', data.audio.retorno, 'retorno')) fieldsInjected++;
          else warnings.push('Campo "retorno" não foi injetado (editor não encontrado)');
        }
        if (data.audio.uso) {
          if (await this.injectSingleField('uso', data.audio.uso, 'retorno')) fieldsInjected++;
          else warnings.push('Campo "uso" não foi injetado (editor não encontrado)');
        }
      }

      // Conduta e tratamento (diagnóstico/CID é tratado pelo handleSearchCid no sidepanel)
      if (data.audio.conduta || data.audio.tratamento) {
        if (await this.injectConduta({
          conduta: data.audio.conduta,
          tratamento: data.audio.tratamento
        })) {
          fieldsInjected++;
        } else {
          warnings.push('Conduta/tratamento não foram injetados');
        }
      }
    }

    // Inject exames normais
    if (data.examesNormais) {
      if (await this.injectExamesNormais(data.examesNormais)) {
        fieldsInjected++;
      } else {
        warnings.push('Biomicroscopia/fundoscopia não foram injetadas');
      }
    }

    // Inject exam data (camera) — captura preenche somente Refração Dinâmica (nunca Receita de óculos).
    if (data.exames) {
      if (data.exames.tonometria) {
        if (await this.fillOdOeInputs('glaucoma', 'tonometria', data.exames.tonometria)) {
          fieldsInjected++;
        }
      }
      if (data.exames.paquimetria) {
        if (await this.fillOdOeInputs('glaucoma', 'paquimetria', data.exames.paquimetria)) {
          fieldsInjected++;
        }
      }
      if (data.exames.refracao) {
        if (await this.fillRefractionFields('refracao', 'refracao', data.exames.refracao, warnings)) {
          fieldsInjected++;
        }
      }
    }

    // Copiar Refração Dinâmica (+ Adição e observações multifocal/bifocal) para Receita de óculos
    // ao encerrar a consulta com prescrição positiva de óculos.
    let receitaOculosCopied = false;
    let receitaOculosCopyReason = null;
    let receitaOculosImpresso = false;
    let receitaOculosPrintReason = null;
    let receitaOculosPrintDiag = null;
    if (data.copiarRefracaoParaReceita) {
      const copyRes = await this.copyRefracaoDinamicaParaReceitaOculos(data.copiarRefracaoParaReceita);
      receitaOculosCopied = !!copyRes.copied;
      receitaOculosCopyReason = copyRes.reason || null;
      receitaOculosImpresso = !!copyRes.impresso;
      receitaOculosPrintReason = copyRes.printReason || null;
      receitaOculosPrintDiag = copyRes.printDiag || null;
      if (receitaOculosCopied) fieldsInjected++;
    }

    // ── Verificação de persistência (fonte real do save) ──
    // Lê o que o SHOSP de fato submete: para abas com <textarea> oculto
    // (prontuario_resp_*), confere o .value do textarea; para abas via
    // textoProntuario<num> (sem textarea), confere o texto do .fr-element.
    // Se a fonte do save estiver vazia, o campo será salvo em branco — avisa
    // em vez de reportar "sucesso" silencioso (bug histórico de atendimento/
    // conduta sumindo no fim da consulta).
    const verifyTargets = [];
    if (data.audio) {
      if (data.audio.tipo === 'primeira_consulta' &&
          (data.audio.hda || data.audio.medicacoes_em_uso || data.audio.antecedentes_oftalmologicos ||
           data.audio.alteracoes_sistemicas || data.audio.antecedentes_familiares)) {
        verifyTargets.push({ label: 'Atendimento', num: '78073' });
      }
      if (data.audio.tipo === 'retorno' && (data.audio.retorno || data.audio.uso)) {
        verifyTargets.push({ label: 'Retorno', num: '80697' });
      }
      if (data.audio.conduta || data.audio.tratamento) {
        verifyTargets.push({ label: 'Conduta', num: '89707' });
      }
    }
    if (data.examesNormais) {
      if (data.examesNormais.biomicroscopia) verifyTargets.push({ label: 'Biomicroscopia', num: '78728' });
      if (data.examesNormais.fundoscopia) verifyTargets.push({ label: 'Fundoscopia', num: '78727' });
    }

    // Readback por rótulo: o que ficou na fonte de save, para o recheck da
    // sidepanel comparar com o que foi enviado (recheck-agent.js).
    const readback = {};
    for (const t of verifyTargets) {
      const container = document.querySelector(`[id*="divTextoProntuarioServico${t.num}"]`);
      if (!container) {
        contentLogger.warn(`[Verify] ${t.label}: aba não está no DOM — não verificável agora`);
        continue;
      }
      const tas = Array.from(container.querySelectorAll('textarea[id^="prontuario_resp"]'));
      let saveText = '';
      let mechanism = '';
      if (tas.length) {
        mechanism = 'textarea';
        saveText = tas.map(ta => (ta.value || '').replace(/<[^>]*>/g, '').replace(/ /g, ' ').trim()).join('');
      } else {
        mechanism = 'froala';
        saveText = Array.from(container.querySelectorAll('.fr-element'))
          .map(fr => (fr.innerText || '').trim()).join('');
      }
      readback[t.label] = saveText;
      if (!saveText) {
        warnings.push(`Campo "${t.label}" pode não ter sido salvo: a fonte do salvamento ficou vazia após a injeção`);
        contentLogger.error(`[Verify] ${t.label}: FONTE DE SAVE VAZIA (${mechanism}) — conteúdo provavelmente não persistirá`);
      } else {
        contentLogger.success(`[Verify] ${t.label}: ${saveText.length} caractere(s) confirmados na fonte de save (${mechanism})`);
      }
    }

    contentLogger.success(`Injeção concluída: ${fieldsInjected} campos`);
    return {
      success: fieldsInjected > 0,
      fieldsInjected,
      warnings,
      readback,
      receitaOculosCopied,
      receitaOculosCopyReason,
      receitaOculosImpresso,
      receitaOculosPrintReason,
      receitaOculosPrintDiag,
    };
  }
}

// ============================================================================
// INITIALIZATION
// ============================================================================

const fieldDetector = new ShospFieldDetector();
const injector = new ShospInjector(fieldDetector);

// ============================================================================
// MESSAGE LISTENER
// ============================================================================

// Remove listener órfão de execuções anteriores antes de registrar um novo.
if (window.__shospMessageListener) {
  try { chrome.runtime.onMessage.removeListener(window.__shospMessageListener); } catch (_e) { /* contexto anterior já inválido */ }
}

// Idempotência: deduplicação por requestId (máx 50 IDs — bounded para evitar leak de memória)
const _seenRequestIds = window.__shospSeenRequestIds || new Set();
window.__shospSeenRequestIds = _seenRequestIds;

// Deduplicação de CIDs por paciente: evita injetar o mesmo código duas vezes
// na mesma aba (ex: áudio "Miopia" + OCR "H52.1 - Miopia" chegando separados).
//
// ⚠️ A URL NÃO É FRONTEIRA DE PACIENTE. O SHOSP abre todas as fichas na mesma
// URL (`https://sistema.shosp.com.br/`, sem path nem hash — ver nota "SHOSP não
// tem id de paciente em URL/DOM"), então o reset por location.href abaixo nunca
// dispara na prática e este Set acumularia do 1º paciente do dia em diante.
// Consequência real (log 2026-07-31, 4 fichas na mesma aba): do 2º paciente em
// diante, H520/H522 repetidos eram descartados como "já injetado neste paciente"
// e o painel ainda dizia "C.I.D. lançado" — CID sumindo da ficha em silêncio.
//
// A autoridade sobre a fronteira de paciente é o PAINEL (`_cidsLancadosNaSessao`,
// que zera em StateManager.resetSession() a cada gravação nova e é semeado com a
// fase 1 quando há retomada de dilatação armada). Ele espelha o set aqui via
// `setInjectedCids` no início de cada cadeia. O reset por URL fica só como rede
// para o caso de o SHOSP passar a rotear por ficha.
if (!window.__shospInjectedCids || window.__shospInjectedCidsUrl !== location.href) {
  window.__shospInjectedCids = new Set();
  window.__shospInjectedCidsUrl = location.href;
}

/** Normaliza um código de CID para a chave do Set (maiúsculo, sem ponto). */
/**
 * Abre o menu "texto padrão" da aba Receitas e clica no item escolhido.
 *
 * Log 2026-12-11 (consulta real): o seletor antigo varria TODOS os menus do
 * editor ('.fr-dropdown-content a') no instante do clique e só achou fonte,
 * tamanho, parágrafo e alinhamento — a lista dos textos padrão ainda não
 * estava lá (ou era de outro editor, oculto). Agora: (1) usa o botão VISÍVEL,
 * (2) lê o menu LIGADO a esse botão (aria-controls / dropdown-menu-<id>),
 * (3) espera até 4 s a lista carregar, (4) se nada casar, procura o nome em
 * qualquer elemento visível da página; (5) sem achar, fecha o menu e devolve
 * um diagnóstico (botão, menu e trecho do HTML) para o console do painel.
 *
 * @param {(nome:string)=>boolean} casa recebe o nome em MAIÚSCULAS e sem espaços extras
 * @returns {Promise<{ok:boolean, nome?:string, reason?:string, disponiveis?:string[], diag?:object}>}
 */
/**
 * Aba "Receitas" (plural) do prontuário e o painel dela.
 *
 * Mapeado no SHOSP em 2026-12-15 (código do próprio SHOSP, _global-babel.js):
 * cada categoria personalizada vira a aba `tdCadastro-<N>` (title = nome) e o
 * painel `divCadastro-<N>`, com seu próprio editor Froala, seu botão
 * `texto_padrao-<k>` e seu botão "Imprimir". Prefere a aba de título exato
 * "Receitas"; sem ela, cai no mapeamento por palavra-chave.
 *
 * @returns {{tab: Element|null, painel: Element|null}}
 */
function _abaReceitasPlural() {
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const abas = Array.from(document.querySelectorAll('[id^="tdCadastro-"]'));
  let tab = abas.find(a => norm(a.getAttribute && a.getAttribute('title')) === 'receitas' || norm(a.textContent) === 'receitas') || null;
  if (!tab) {
    const tabId = fieldDetector.getTabId('receitas');
    tab = tabId ? document.getElementById(tabId) : null;
  }
  const sufixo = tab && tab.id ? String(tab.id).replace(/^tdCadastro-/, '') : '';
  const painel = sufixo ? document.getElementById('divCadastro-' + sufixo) : null;
  return { tab, painel };
}

/**
 * Botão "Imprimir" DO PAINEL da aba Receitas.
 *
 * O SHOSP repete o id `imprimirAtestado_botao` em TODAS as categorias e no
 * atestado: `document.getElementById` pegava o primeiro da página, que pode ser
 * de outra aba (imprimia outra coisa ou nada). Esse botão chama
 * `imprimirProntuarioAvulso('itensPersonalizados', this, <N>)`, que salva o
 * prontuário e abre o relatório da categoria no popup
 * `#divPopUpimprimeProntuarioAvulso`.
 */
function _botaoImprimirDoPainel(painel) {
  if (!painel || typeof painel.querySelector !== 'function') return null;
  return painel.querySelector('.botaoImprimirItemProntuario') ||
    painel.querySelector('[id="imprimirAtestado_botao"]') ||
    null;
}

/** iframes de prévia de relatório já abertos (o id se repete se a prévia anterior não foi fechada). */
function _previasAbertas() {
  return new Set(Array.from(document.querySelectorAll('[id="iframeExibeRelatorio"]')));
}

/**
 * Depois do "Imprimir" do SHOSP: espera a prévia NOVA carregar e manda imprimir.
 *
 * Mapeado ao vivo em 2026-12-15: o Imprimir salva o prontuário e abre um popup
 * com `iframe#iframeExibeRelatorio`, cujo documento é um PDF (contentType
 * application/pdf, mesma origem). Sem esse passo, a receita ficava só na tela.
 * `contentWindow.print()` abre a impressão do Chrome para esse PDF; a janela
 * final do Chrome só é confirmada sozinha com o Chrome aberto com
 * --kiosk-printing (ícone da barra de tarefas do médico).
 *
 * @param {Set<Element>} antes iframes de prévia que já existiam antes do clique
 * @param {number} [prazoMs]
 */
/**
 * Fecha o popup da prévia pelo "X" do próprio SHOSP (mapeado 2026-12-15:
 * span.icon-cross com onclick fechaDiv(...divRelatorioExibicao...)), subindo
 * a partir do iframe para não fechar outro popup.
 */
function _fecharPrevia(iframe) {
  let p = iframe && iframe.parentElement;
  for (let i = 0; p && i < 8; i++, p = p.parentElement) {
    if (typeof p.querySelectorAll !== 'function') continue;
    const x = Array.from(p.querySelectorAll('.icon-cross')).find(el => /divRelatorioExibicao/.test(String((el.getAttribute && el.getAttribute('onclick')) || '')));
    if (x) { x.click(); return true; }
  }
  return false;
}

async function _imprimirPdfDaPrevia(antes, prazoMs) {
  const jaHavia = antes instanceof Set ? antes : new Set();
  const prazo = Date.now() + (prazoMs || 15000);
  while (Date.now() < prazo) {
    const nova = Array.from(document.querySelectorAll('[id="iframeExibeRelatorio"]')).find(f => !jaHavia.has(f));
    if (nova) {
      let doc = null;
      try { doc = nova.contentDocument; } catch (_e) { doc = null; }
      const pronto = doc && doc.readyState === 'complete' && /pdf/i.test(String(doc.contentType || ''));
      if (pronto) {
        // O visualizador de PDF termina de montar logo depois do "complete".
        await new Promise(r => setTimeout(r, 800));
        const janela = nova.contentWindow;
        if (!janela || typeof janela.print !== 'function') return { impresso: false, reason: 'print_indisponivel' };
        // Fora deste fluxo: sem --kiosk-printing, print() fica parado enquanto a
        // janela do Chrome está aberta, e a resposta ao painel não pode esperar.
        setTimeout(() => {
          try { janela.print(); } catch (e) { contentLogger.warn('[Impressao] print() da prévia falhou:', e && e.message); }
          // Depois de imprimir, fecha a prévia (pedido do médico, 2026-12-15).
          // Com --kiosk-printing o print() só volta depois de mandar à
          // impressora; a folga cobre o envio antes de remover o PDF.
          setTimeout(() => _fecharPrevia(nova), 1500);
        }, 0);
        return { impresso: true, reason: null };
      }
    }
    await new Promise(r => setTimeout(r, 250));
  }
  return { impresso: false, reason: 'previa_pdf_nao_carregou' };
}

/**
 * Aba "Atestados" do prontuário e o painel dela.
 *
 * Mapeado no código do SHOSP em 2026-12-15 (_global-babel.js): os atestados
 * ficam em `#divAtestados-content`, um bloco `divCadastro-atestado-<N>` por
 * atestado (o primeiro é o `-0`), cada um com seu botão "Adicionar atestado
 * padrão" e seu "Imprimir". O id da ABA não aparece no código global: a aba é
 * achada pelo id `tdCadastro-atestado` ou pelo rótulo "Atestado(s)".
 *
 * @returns {{tab: Element|null, conteudo: Element|null}}
 */
function _abaAtestados() {
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  let tab = document.getElementById('tdCadastro-atestado') || document.getElementById('tdCadastro-atestados');
  if (!tab) {
    const abas = Array.from(document.querySelectorAll('[id^="tdCadastro-"]'));
    tab = abas.find(a => /^atestados?$/.test(norm(a.getAttribute && a.getAttribute('title'))) || /^atestados?$/.test(norm(a.textContent))) || null;
  }
  const conteudo = document.getElementById('divAtestados-content');
  return { tab, conteudo };
}

// Inserções que trocam de aba e imprimem (receita da blefarite, atestado de
// comparecimento) podem cair juntas no fim da consulta: uma de cada vez.
let _filaImpressaoShosp = Promise.resolve();
function _naFilaDeImpressao(tarefa) {
  const vez = _filaImpressaoShosp.then(tarefa, tarefa);
  _filaImpressaoShosp = vez.catch(() => {});
  return vez;
}

/** Nome de atestado/texto padrão para comparação EXATA (sem acento, espaço extra ou caixa). */
function _nomePadraoNorm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
}

/** Bloco de atestado vazio (sem título e sem texto)? */
function _blocoAtestadoVazio(bloco) {
  const val = (sel) => {
    const el = bloco && typeof bloco.querySelector === 'function' ? bloco.querySelector(sel) : null;
    return el ? String(el.value || '').trim() : '';
  };
  return !val('.tituloAtestado') && !val('textarea.atestado, .atestado') && !val('.nomeAtestado');
}

/**
 * Insere um atestado padrão do SHOSP pelo NOME EXATO e, se pedido, imprime.
 * Tudo dentro do MESMO bloco `divCadastro-atestado-N`: o SHOSP acha o bloco
 * pelo pai do botão clicado (ids dos botões se repetem entre blocos).
 * Nunca sobrescreve um bloco já preenchido.
 *
 * @param {string} modelo nome exato do atestado padrão
 * @param {{imprimir?:boolean, esperaMs?:number}} [opts]
 */
async function _inserirAtestadoPadrao(modelo, opts) {
  const o = opts || {};
  const alvo = _nomePadraoNorm(modelo);
  if (!alvo) return { success: false, reason: 'modelo_vazio' };
  const espera = (ms) => new Promise(r => setTimeout(r, ms));
  const prazoMs = o.esperaMs || 4000;

  const { tab, conteudo } = _abaAtestados();
  if (!tab) return { success: false, reason: 'tab_not_found' };
  tab.click();
  await espera(500);
  const cont = conteudo || document.getElementById('divAtestados-content');
  if (!cont) return { success: false, reason: 'atestados_nao_encontrados' };

  const blocos = () => Array.from(cont.querySelectorAll('[id^="divCadastro-atestado-"]'))
    .filter(b => /^divCadastro-atestado-\d+$/.test(b.id));
  // Já inserido antes nesta ficha (mesmo nome)? Não repete.
  const jaTem = blocos().find(b => {
    const n = b.querySelector('.nomeAtestado');
    return n && _nomePadraoNorm(n.value) === alvo;
  });
  if (jaTem) return { success: false, reason: 'atestado_ja_inserido', modelo };

  let bloco = blocos().find(_blocoAtestadoVazio) || null;
  if (!bloco) {
    // Todos preenchidos: abre um bloco novo pelo "adicionar outro" do SHOSP.
    const add = document.querySelector('[onclick*="adicionaOutroAtestado"]');
    if (!add) return { success: false, reason: 'atestado_ja_preenchido' };
    const antes = new Set(blocos());
    add.click();
    const fim = Date.now() + prazoMs;
    while (!bloco && Date.now() < fim) {
      bloco = blocos().find(b => !antes.has(b) && _blocoAtestadoVazio(b)) || null;
      if (!bloco) await espera(150);
    }
    if (!bloco) return { success: false, reason: 'atestado_ja_preenchido' };
  }

  const btnPadrao = bloco.querySelector('.botaoAdicionarItemPadraoProntuario, [onclick*="abreAtestadoPadrao"]');
  if (!btnPadrao) return { success: false, reason: 'botao_atestado_padrao_nao_encontrado' };
  btnPadrao.click();

  // Lista do popup: <div onclick='selecionaAtestadoProntuario(prk)'>NOME</div>
  let item = null;
  let disponiveis = [];
  const fimLista = Date.now() + prazoMs;
  while (Date.now() < fimLista) {
    const itens = Array.from(document.querySelectorAll('#divResultadoBuscaPadraoAtestado div[onclick*="selecionaAtestadoProntuario"]'));
    disponiveis = itens.map(el => _nomePadraoNorm(el.textContent)).filter(Boolean);
    item = itens.find(el => _nomePadraoNorm(el.textContent) === alvo) || null;
    if (item || itens.length) break;
    await espera(150);
  }
  if (!item) {
    const fechar = document.querySelector('#divAtestadoPadraoPopUp .icon-cross');
    if (fechar) fechar.click();
    return { success: false, reason: 'modelo_nao_encontrado', disponiveis };
  }
  item.click();

  // Confere que o atestado entrou NESTE bloco antes de imprimir (o Imprimir do
  // SHOSP dá alert se título ou texto estiverem vazios).
  let entrou = false;
  const fimConf = Date.now() + prazoMs;
  while (Date.now() < fimConf) {
    const titulo = bloco.querySelector('.tituloAtestado');
    const texto = bloco.querySelector('textarea.atestado, .atestado');
    if (titulo && String(titulo.value || '').trim() && texto && String(texto.value || '').trim()) { entrou = true; break; }
    await espera(150);
  }
  if (!entrou) return { success: false, reason: 'atestado_nao_preenchido', modelo };

  let impresso = false;
  let printReason = null;
  if (o.imprimir) {
    const btnImprimir = bloco.querySelector('.botaoImprimirItemProntuario') || bloco.querySelector('[id="imprimirAtestado_botao"]');
    if (btnImprimir) {
      const antes = _previasAbertas();
      btnImprimir.click();
      const pdf = await _imprimirPdfDaPrevia(antes);
      impresso = !!pdf.impresso;
      printReason = pdf.reason || null;
    } else {
      printReason = 'botao_imprimir_nao_encontrado';
    }
  }
  return { success: true, modelo, impresso, printReason };
}

async function _escolherTextoPadraoReceita(casa, escopo) {
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const nomesDe = (el) => [el.textContent, el.getAttribute && el.getAttribute('title'), el.getAttribute && el.getAttribute('data-param1')].map(norm).filter(Boolean);
  const visivel = (el) => {
    if (!el) return false;
    if (typeof getComputedStyle === 'function') {
      const st = getComputedStyle(el);
      if (st && (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0')) return false;
    }
    if (typeof el.getBoundingClientRect === 'function') {
      const r = el.getBoundingClientRect();
      return r.width > 0 || r.height > 0;
    }
    return el.offsetParent !== null;
  };
  const ehDescendente = (pai, filho) => {
    if (!pai || !filho || pai === filho) return false;
    if (typeof pai.contains === 'function') return pai.contains(filho);
    let p = filho.parentNode || filho.parent;
    while (p) { if (p === pai) return true; p = p.parentNode || p.parent; }
    return false;
  };
  const maisEspecifico = (lista) => lista.find(el => !lista.some(outro => ehDescendente(el, outro)));

  // Só o botão do painel da aba (escopo); cada categoria tem o seu, e todos
  // ficam no DOM. Sem escopo, o primeiro visível da página.
  const raiz = escopo && typeof escopo.querySelectorAll === 'function' ? escopo : document;
  let botoes = Array.from(raiz.querySelectorAll('button[id^="texto_padrao-"], button[data-cmd="texto_padrao"]'));
  if (!botoes.length && raiz !== document) botoes = Array.from(document.querySelectorAll('button[id^="texto_padrao-"]'));
  const btn = botoes.find(visivel) || botoes[0];
  if (!btn) return { ok: false, reason: 'botao_texto_padrao_nao_encontrado', diag: { botoes: 0 } };

  const menuDoBotao = () => {
    const ctrl = btn.getAttribute('aria-controls');
    return (ctrl && document.getElementById(ctrl)) ||
      document.getElementById('dropdown-menu-' + btn.id) ||
      (btn.nextElementSibling && /fr-dropdown-menu/.test(btn.nextElementSibling.className || '') ? btn.nextElementSibling : null);
  };
  const FLUTUANTE_SEL = '.webui-popover, .fr-dropdown-menu, .fr-popup, .dropdown-menu, .modal, .popover, .ui-menu, .ui-dialog, .select2-dropdown, [role="menu"], [role="listbox"], [role="dialog"]';
  const coletarFlutuantesVisiveis = () => {
    const out = new Set();
    for (const el of document.querySelectorAll(FLUTUANTE_SEL)) {
      if (visivel(el)) out.add(el);
    }
    if (typeof document !== 'undefined' && document.body && document.body.children) {
      for (const el of Array.from(document.body.children)) {
        if (visivel(el)) out.add(el);
      }
    }
    const box = typeof btn.closest === 'function' ? btn.closest('.fr-box') : null;
    if (box && typeof box.querySelectorAll === 'function') {
      for (const el of box.querySelectorAll('.fr-popup, .fr-dropdown-menu')) {
        if (visivel(el)) out.add(el);
      }
    }
    if (typeof getComputedStyle === 'function') {
      for (const el of document.querySelectorAll('div, ul, nav, section')) {
        if (!visivel(el)) continue;
        const st = getComputedStyle(el);
        if (st && (st.position === 'fixed' || st.position === 'absolute')) out.add(el);
      }
    }
    return Array.from(out);
  };
  const dispararMouse = (el) => {
    if (!el || typeof el.dispatchEvent !== 'function') return;
    const Ctor = typeof MouseEvent === 'function' ? MouseEvent : (typeof Event === 'function' ? Event : null);
    if (!Ctor) return;
    for (const tipo of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      try { el.dispatchEvent(new Ctor(tipo, { bubbles: true, cancelable: true })); } catch (_e) { /* ignorar */ }
    }
  };
  const clicar = (el) => {
    if (el.tagName === 'OPTION' && el.parentElement) {
      el.parentElement.value = el.value;
      el.parentElement.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      dispararMouse(el);
      if (typeof el.click === 'function') el.click();
    }
  };

  const antesVisiveis = new Set(coletarFlutuantesVisiveis());
  // Ordem de um clique de verdade: mousedown → mouseup → click.
  // Mapeado no SHOSP em 2026-12-15: o Froala 2.4.2 só roda o comando
  // "texto_padrao" no MOUSEUP (o .click() sozinho não roda nada). Esse comando
  // monta a lista ("Textos padrões") num popover jQuery webuiPopover com
  // trigger "click", que só ABRE no evento click seguinte. O código antigo
  // mandava click primeiro e mouseup depois: o mouseup recriava o popover
  // fechado e a lista nunca aparecia.
  const abrirLista = () => { dispararMouse(btn); btn.click(); };
  abrirLista();
  let menu = null;
  let disponiveis = [];
  let ultimosNovos = [];
  let usouMouseEvents = false;
  const inicio = Date.now();
  const prazo = inicio + 4000;
  const ITEM_SEL = '[data-cmd], a, li, [data-param1], option, button, td, [role="menuitem"], [role="option"], span, div';
  const LABEL_SEL = '[data-cmd], a, li, [data-param1], option, button, [role="menuitem"], [role="option"]';

  while (Date.now() < prazo) {
    menu = menuDoBotao();
    const novosFlutuantes = coletarFlutuantesVisiveis().filter(el => !antesVisiveis.has(el));
    ultimosNovos = novosFlutuantes;

    const containers = [];
    if (menu) containers.push(menu);
    for (const f of novosFlutuantes) {
      if (!containers.includes(f)) containers.push(f);
    }

    const todosRotulos = [];
    let match = null;
    for (const cont of containers) {
      const rotulos = Array.from(cont.querySelectorAll(LABEL_SEL)).map(el => nomesDe(el)[0]).filter(Boolean);
      for (const r of rotulos) todosRotulos.push(r);
      const candidatos = Array.from(new Set([
        ...cont.querySelectorAll(LABEL_SEL),
        ...cont.querySelectorAll(ITEM_SEL),
      ]));
      const casados = candidatos.filter(el => nomesDe(el).some(casa));
      const esp = maisEspecifico(casados);
      if (esp) { match = { item: esp, via: cont === menu ? 'menu' : 'flutuante' }; break; }
    }
    if (todosRotulos.length) disponiveis = Array.from(new Set(todosRotulos));

    if (match) {
      clicar(match.item);
      await new Promise(r => setTimeout(r, 500));
      return { ok: true, nome: nomesDe(match.item).find(casa), via: match.via };
    }

    // Nada abriu (a lista ainda carregava no 1º clique): tenta mais uma vez.
    if (!usouMouseEvents && Date.now() - inicio >= 700 && !todosRotulos.length && !novosFlutuantes.length) {
      usouMouseEvents = true;
      abrirLista();
    }
    await new Promise(r => setTimeout(r, 150));
  }

  // Plano B: o nome em qualquer menu/lista visível da página (outro editor, menu
  // montado fora do botão).
  const folhas = Array.from(document.querySelectorAll('a, li, option, span, td, div, button'))
    .filter(el => el.tagName === 'OPTION' || visivel(el))
    // Só dentro de MENUS/listas de escolha: nunca um item do histórico de receitas
    // ou o próprio texto do editor que por acaso tenha o mesmo nome.
    .filter(el => el.closest && el.closest(FLUTUANTE_SEL + ', select'));
  const achado = maisEspecifico(folhas.filter(el => nomesDe(el).some(casa)));
  if (achado) {
    clicar(achado);
    await new Promise(r => setTimeout(r, 500));
    return { ok: true, nome: nomesDe(achado).find(casa), via: 'pagina' };
  }

  // Não achou: fecha o menu para não deixar a ficha com um menu aberto.
  try {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
    if (menu && /fr-active/.test(menu.className || '') || /fr-active/.test(btn.className || '')) btn.click();
  } catch (e) { /* ignorar */ }
  return {
    ok: false,
    reason: 'modelo_nao_encontrado',
    disponiveis: disponiveis.slice(0, 40),
    diag: {
      botao: btn.id,
      botaoHtml: btn.outerHTML ? String(btn.outerHTML).slice(0, 250) : null,
      botoes: botoes.length,
      botoesVisiveis: botoes.filter(visivel).length,
      ariaControls: btn.getAttribute('aria-controls') || null,
      usouMouseEvents,
      menuAchado: !!menu,
      menuHtml: menu ? String(menu.outerHTML || '').slice(0, 800) : null,
      novosFlutuantes: ultimosNovos.slice(0, 5).map(el => ({
        tag: el.tagName,
        id: el.id || null,
        cls: el.className ? String(el.className).slice(0, 80) : null,
        texto: norm(el.textContent).slice(0, 120),
      })),
    },
  };
}

function _normalizeCidCode(code) {
  return String(code || '').toUpperCase().replace(/\./g, '').trim();
}

// Retificação cross-injeção de H52.9: o transtorno de refração NÃO especificado
// é redundante quando um CID refrativo específico (H52.0–H52.4) já foi injetado
// neste paciente. `_dropUnspecifiedRefraction` (sidepanel) só enxerga um campo
// por vez; quando os específicos vêm do OCR numa rodada e o H52.9 vem do áudio
// noutra, ele não os vê. O Set `__shospInjectedCids` é a única visão cumulativa
// cross-round (per-URL, sobrevive à re-injeção). Cobre a ordem OCR→áudio.
// Autocontida (só args + literal) para ser exercitada por _extractFn nos testes.
function _isRedundantUnspecifiedRefraction(normCode, injectedSet) {
  // H527 é o "não especificado" real (H529 não existe na CID-10 nem no SHOSP —
  // busca verificada em 2026-07-30 retorna zero linhas). H529 segue aceito aqui
  // porque saída antiga da IA ainda pode trazê-lo, e nesse caso ele é igualmente
  // redundante: descartar é sempre a decisão certa.
  if ((normCode !== 'H527' && normCode !== 'H529') || !injectedSet) return false;
  return ['H520', 'H521', 'H522', 'H523', 'H524'].some(c => injectedSet.has(c));
}

// Seleção da linha de resultado do CID — ESTRITA por decisão clínica.
//
// O dropdown do SHOSP mistura, no mesmo painel, os resultados da busca e a seção
// "Últimos CIDs selecionados" (documentado no passo 4 da skill cid-oftalmologia).
// A versão anterior aceitava, em 4 caminhos distintos, uma linha com código
// DIFERENTE do pedido: (1) prefixo no onclick, (2) prefixo no texto, (3) qualquer
// linha da mesma categoria de 3 chars, (4) `rows.length === 1`. Com o histórico na
// tela isso lançava o CID ERRADO e respondia success — buscar H52.0 (Hipermetropia)
// clicava em H52.4 Presbiopia, que estava no histórico (log 2026-07-30).
//
// Regra: só casa código IGUAL ao pedido. Sem match ⇒ falha explícita, que o
// sidepanel acumula em `_surfaceFailedCids()` para entrada manual. Num prontuário,
// CID errado silencioso é pior que CID faltando.
//
// Única exceção: quando o PRÓPRIO pedido é uma categoria de 3 chars (H46 Neurite
// óptica, H55 Nistagmo — códigos que só existem nessa forma), aceita a subcategoria
// correspondente (o SHOSP pode gravá-los como "H460"). Não é o caso de "H52.0",
// cujo pedido tem 4 chars e portanto nunca cai aqui.
//
// Onde o código aparece FORA dos painéis de busca — evidência de que o clique
// aterrissou na ficha. `success` do searchCid sempre significou "cliquei na
// linha", nunca "o SHOSP aceitou o registro"; sem saber qual contêiner lista os
// CIDs lançados, esta varredura acha as folhas (tr/li/td) que contêm o código e
// registra o id do contêiner — é ele que permite escrever a verificação real.
// Limitada a 8 ocorrências para não pesar. Recebe `doc` por injeção (testes).
function _findCidOutsideSearchPanels(normCode, doc) {
  const d = doc || document;
  const panels = Array.from(d.querySelectorAll('[id*="ResultadoBuscaCid"], [id*="resultadoCid"], #divResultadoBuscaPadraoCid'));
  const hits = [];
  for (const el of d.querySelectorAll('tr, li, td')) {
    if (hits.length >= 8) break;
    if (panels.some(p => p.contains(el))) continue;
    if (el.querySelector('tr, li, td')) continue; // só folhas
    const txt = (el.textContent || '').toUpperCase().replace(/\./g, '');
    if (!txt.includes(normCode)) continue;
    hits.push({
      tag: el.tagName,
      id: el.id || (el.closest && el.closest('[id]') ? el.closest('[id]').id : ''),
      texto: (el.textContent || '').trim().slice(0, 60),
    });
  }
  return hits;
}

// Autocontida (só args) para ser exercitada por _extractFn nos testes.
function _pickCidRow(rows, requestedTerm) {
  if (!rows || !rows.length) return null;
  const norm = (s) => String(s || '').toUpperCase().replace(/\./g, '');
  const want = norm(requestedTerm).trim();
  if (!want) return null;
  // onclick + texto: o SHOSP grava o código no onclick (selecionaCid('H520',...))
  // e a descrição no texto da linha.
  const haystack = (r) => norm(((r.getAttribute && r.getAttribute('onclick')) || '') + ' ' + (r.textContent || ''));
  // Bordas não-alfanuméricas: evita que H400 case em H4000 (H40.00).
  const bounded = (pat) => new RegExp(`(?<![A-Z0-9])${pat}(?![A-Z0-9])`, 'i');

  if (/^[A-Z]\d{2,4}$/.test(want)) {
    const exact = rows.find(r => bounded(want).test(haystack(r)));
    if (exact) return exact;
    if (/^[A-Z]\d{2}$/.test(want)) {
      // `find` ⇒ PRIMEIRA subcategoria em ordem de documento. Escolha arbitrária
      // mas deliberada: os únicos pedidos que chegam aqui são H46 e H55, que na
      // CID-10 não têm subcategoria — se o SHOSP devolver várias, qualquer uma
      // é um chute. Se um dia um código de 3 chars COM subcategorias reais entrar
      // na tabela, este ramo precisa falhar em vez de escolher.
      const sub = rows.find(r => bounded(want + '\\d').test(haystack(r)));
      if (sub) return sub;
    }
    return null;
  }

  // Termo sem código (a IA emitiu texto livre): casa pela descrição, exigindo
  // TODAS as palavras significativas — "corpo estranho" não pode casar "corpo ciliar".
  const words = want.split(/\s+/).filter(w => w.length > 3);
  if (!words.length) return null;
  return rows.find(r => { const h = haystack(r); return words.every(w => h.includes(w)); }) || null;
}

// Classifica a falha do searchCid a partir das variantes tentadas. Autocontida
// (só args) para ser exercitada por _extractFn nos testes.
//
// `attempts`: [{ variant, exato, linhas, descartadas }] na ordem em que rodaram.
// `exato` marca as variantes que SÃO o código pedido ("H250", "H25.0"); as demais
// (categoria "H25", palavras da descrição) apenas AMPLIAM a consulta.
//
// Por que a distinção importa: a versão anterior usava um único `sawAnyRows`,
// marcado por QUALQUER variante. Como a categoria de um código ausente devolve os
// IRMÃOS dele (pedir H250 → o SHOSP responde H251, H259...), toda ausência do
// subset era reportada como "SHOSP retornou resultados mas nenhum correspondeu —
// verifique matching", que é exatamente o OUTRO diagnóstico. O discriminador que
// a correção de 2026-07-30 pretendia criar existia só no nome: mandava procurar
// bug de matching em cima do caso em que não há nada a corrigir no código.
//
// Regra: só é suspeita de matching quando uma variante de CÓDIGO EXATO trouxe
// linhas — aí o SHOSP consultou o código pedido e devolveu algo que não casou
// (histórico na tela ou bug de casamento). Se apenas os ampliadores trouxeram
// linhas, a consulta ampla rodou e o código não estava nela ⇒ ausência do subset,
// que se resolve com entrada manual e NÃO justifica mexer no prompt.
function _classifyCidFailure(term, attempts) {
  const tentadas = (attempts || []).map(a => a.variant).join(', ');
  const comLinhas = (attempts || []).filter(a => a.linhas > 0);
  const exatasComLinhas = comLinhas.filter(a => a.exato);

  if (exatasComLinhas.length) {
    const descartadas = exatasComLinhas.map(a => a.descartadas).join(' | ');
    return {
      motivo: 'matching',
      error: `CID ${term}: SHOSP retornou resultados para o próprio código mas nenhum correspondeu — verifique matching. Descartadas: ${descartadas}`,
    };
  }
  if (comLinhas.length) {
    const a = comLinhas[0];
    return {
      motivo: 'ausente-no-subset',
      error: `CID ${term} ausente do subset SHOSP: a busca do código não retornou nada e a variante ampla "${a.variant}" devolveu só outros códigos (${a.descartadas}). Lançar manualmente.`,
    };
  }
  return {
    motivo: 'sem-resultado',
    error: `Nenhum resultado no SHOSP para o CID: ${term} (variantes tentadas: ${tentadas})`,
  };
}

// prontuarioOpen: a ficha está aberta quando um marcador ESTRUTURAL da ficha
// existe no DOM. Antes checava só `td[id^="tdCadastro-"]` — seletor que exige um
// elemento <td> com esse prefixo; quando o SHOSP troca a tag/id, ele falha e a
// ficha ABERTA é lida como fechada (8/8 injeções caíram no fallback: ~5s de
// latência morta por retries+reinjeção e escolha cega de aba, log 2026-07-21).
// Os dois primeiros marcadores são os ALVOS REAIS da injeção (campos-fonte e
// containers de aba): "presente" ⇒ "injeção é possível", exatamente a semântica
// deste flag. O terceiro alinha com _detectDynamicTabs. É um SUPERSET do seletor
// antigo → não pode criar falso-negativo; o único risco é falso-positivo (aba
// não-prontuário casando), relevante só com 2+ abas SHOSP. `tdCadastro` é o
// marcador a vigiar: se vazar na agenda, removê-lo e manter os dois primeiros.
// Recebe `doc` por injeção para ser exercitada nos testes (via _extractFn).
function _isProntuarioOpen(doc) {
  if (!doc) return false;
  const markers = [
    '[id*="prontuario_resp"]',           // campos-fonte input/textarea (alvo da injeção)
    '[id*="divTextoProntuarioServico"]', // containers de conteúdo por aba
    '[id*="tdCadastro"]'                 // headers/abas da ficha (idem _detectDynamicTabs)
  ];
  return markers.some(sel => doc.querySelector(sel) !== null);
}

// prontuarioVisible: distingue uma ficha realmente VISÍVEL na tela de uma ficha
// que ficou oculta no DOM (display:none) depois que a aba SPA voltou para a agenda.
// Sem isso, a aba antiga da agenda empata com a ficha aberta e recebe a injeção
// (inclusive passando no readback de textarea oculto enquanto o CID acusa seção oculta).
// Recebe `doc` por injeção para ser exercitada nos testes (via _extractFn).
function _isProntuarioVisible(doc) {
  if (!doc || typeof doc.querySelectorAll !== 'function') return false;
  const directMarkers = [
    '[id*="divTextoProntuarioServico"]',
    'input[id*="prontuario_resp"]',
    '#nomeCid'
  ];
  for (const sel of directMarkers) {
    const els = doc.querySelectorAll(sel);
    for (let i = 0; i < els.length; i++) {
      if (els[i] && els[i].offsetParent !== null) return true;
    }
  }
  const hasProntuarioDom = typeof doc.querySelector === 'function' && (
    doc.querySelector('[id*="prontuario_resp"]') !== null ||
    doc.querySelector('[id*="divTextoProntuarioServico"]') !== null ||
    doc.querySelector('#formCadProntuario') !== null ||
    doc.querySelector('#nomeCid') !== null
  );
  if (hasProntuarioDom) {
    const tabs = doc.querySelectorAll('[id*="tdCadastro"]');
    for (let i = 0; i < tabs.length; i++) {
      if (tabs[i] && tabs[i].offsetParent !== null) return true;
    }
  }
  return false;
}

// Candidatos a "aba C.I.D." do menu lateral da ficha, em ordem de preferência.
//
// A busca de CID do SHOSP só roda com a seção VISÍVEL (medido em 2026-07-30), e
// o caminho de recuperação escrito naquele dia clicava em `#tdCadastro-cid` — um
// ID INVENTADO: todas as abas reais da ficha são `tdCadastro-<número>`
// (TAB_IDS: 78073, 78074, 78726...). Com o elemento inexistente, o `if` inteiro
// era no-op e a busca falhava direto na checagem seguinte. Foi o que aconteceu
// com o H527 no log de 2026-07-31: a 1ª rodada de CIDs passou (seção ainda
// visível), o injectAll navegou para outras abas e a 2ª rodada não conseguiu
// voltar.
//
// Como o ID verdadeiro não é conhecido, a âncora aqui é o RÓTULO: o menu mostra
// "C.I.D.". A comparação é por IGUALDADE do rótulo normalizado ("c.i.d." → "cid")
// — nunca `includes`, senão "CIDADE" (presente em todo cadastro de paciente)
// casaria e o clique navegaria a ficha para longe no meio da injeção.
// Autocontida (só args + literais) para ser exercitada por _extractFn nos testes.
function _findCidTabCandidates(doc) {
  const d = doc || document;
  // Só letras: "C.I.D." → "cid"; pontos, espaços e nbsp somem, e "CIDADE" segue
  // sendo "cidade" (≠ "cid"), que é a comparação que importa.
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
  const out = [];
  const push = (el) => { if (el && out.indexOf(el) === -1 && out.length < 5) out.push(el); };

  // 1) O ID historicamente tentado — mantido como primeiro palpite, caso exista.
  push(d.querySelector('#tdCadastro-cid'));
  // 2) Itens do menu lateral da ficha (mesma família das demais abas).
  // 3) Qualquer outro clicável rotulado exatamente "C.I.D.".
  for (const sel of ['[id*="tdCadastro"]', 'a, li, td, th, span, button']) {
    for (const el of d.querySelectorAll(sel)) {
      const texto = (el.textContent || '').trim();
      if (!texto || texto.length > 12) continue; // rótulo de aba é curto
      if (norm(texto) !== 'cid') continue;
      push(el);
    }
    if (out.length >= 5) break;
  }
  return out;
}

window.__shospMessageListener = (message, _sender, sendResponse) => {
  contentLogger.info('Mensagem recebida:', message.action);

  switch (message.action) {
    case 'checkPage': {
      // prontuarioOpen: discrimina a aba do prontuário (onde a injeção é possível)
      // de outras páginas do SHOSP (agenda, login, mensagens). Sem isto, com 2+
      // abas SHOSP a seleção escolhe cega tabs[0]; e mesmo com 1 aba, o flag falso
      // custa retries+reinjeção. Ver _isProntuarioOpen para os marcadores.
      const prontuarioOpen = _isProntuarioOpen(document);
      const prontuarioVisible = prontuarioOpen && _isProntuarioVisible(document);
      contentLogger.info(`checkPage recebido — content script ativo (prontuarioOpen=${prontuarioOpen}, prontuarioVisible=${prontuarioVisible}):`, window.location.href.slice(0, 60));
      sendResponse({ isShospPage: true, prontuarioOpen, prontuarioVisible });
      return false;
    }

    case 'injectAll': {
      if (!message.data) {
        sendResponse({ success: false, error: 'Nenhum dado fornecido' });
        return false;
      }
      // Deduplicação por requestId
      const reqId = message.requestId || (message.data && message.data.requestId);
      if (reqId) {
        if (_seenRequestIds.has(reqId)) {
          contentLogger.warn('injectAll ignorado — requestId duplicado:', reqId);
          sendResponse({ status: 'duplicate_ignored', requestId: reqId });
          return false;
        }
        _seenRequestIds.add(reqId);
        if (_seenRequestIds.size > 50) {
          const first = _seenRequestIds.values().next().value;
          _seenRequestIds.delete(first);
        }
      }
      // Guard de concorrência — impede duas injeções simultâneas no mesmo content script
      if (injector._injecting) {
        contentLogger.warn('injectAll já em execução — mensagem duplicada ignorada');
        sendResponse({ success: false, error: 'Injeção já em progresso' });
        return false;
      }
      injector._injecting = true;
      injector.injectAll(message.data)
        .then(result => sendResponse(result))
        .catch(err => sendResponse({ success: false, error: err.message }))
        .finally(() => { injector._injecting = false; });
      return true;
    }

    case 'injectExamesNormais':
      injector.injectExamesNormais(message.data)
        .then(success => sendResponse({ success }))
        .catch(err => sendResponse({ success: false, error: err.message }));
      return true;

    case 'removerExameNormal':
      injector.removerExameNormal(message.data)
        .then(sendResponse)
        .catch(err => sendResponse({ success: false, error: err.message }));
      return true;

    case 'injectRefracaoEstatica': {
      // Captura pós-dilatação: escreve SOMENTE o bloco Refração ESTÁTICA.
      // Reusa fillRefractionFields (mesma aba Refração), trocando só o fieldType
      // para o mapeamento estática — nenhum outro campo é tocado.
      const refr = message.data && message.data.refracao;
      if (!refr) { sendResponse({ success: false, error: 'Sem dados de refração' }); return false; }
      (async () => {
        try {
          // A estática não tem fallback de IDs: depende da detecção dinâmica.
          // Clicar na aba Refração garante que os campos estejam no DOM antes de
          // redetectar (senão o bloco estática pode não ser mapeado).
          const tabId = injector.detector.getTabId('refracao');
          // Guardar o resultado do clique: fillRefractionFields retorna false tanto
          // por aba não clicada quanto por campo não mapeado. Sem distinguir, uma
          // falha de aba viraria "confira o mapeamento" + dump da aba errada.
          const tabClicked = tabId ? await injector.clickTab(tabId) : null;
          await injector.detector.refresh();

          const paths = ['od.esf', 'od.cil', 'od.eixo', 'oe.esf', 'oe.cil', 'oe.eixo'];
          const resolvidos = {};
          for (const p of paths) {
            resolvidos[p] = injector.detector.getFieldId(`refracaoEstatica.${p}`) || null;
          }

          const warnings = [];
          const filled = await injector.fillRefractionFields('refracao', 'refracaoEstatica', refr, warnings);

          // Quando não preenche, a causa é sempre mapeamento ausente (a estática não
          // tem FALLBACK_IDS). Anexar o dump estrutural faz a própria falha entregar
          // os IDs necessários para fixá-la: sem isso o painel só diz "confira os
          // campos" e a sessão seguinte recomeça do zero — foi o que aconteceu nas
          // três capturas estáticas do log 2026-07-29.
          const diag = filled
            ? { resolvidos, tabClicked, warnings }
            : { resolvidos, tabClicked, warnings, candidatos: injector.detector.dumpRefractionCandidates() };
          sendResponse({ success: filled, diag });
        } catch (err) {
          sendResponse({ success: false, error: err.message });
        }
      })();
      return true;
    }

    // Dump estrutural dos campos de refração sob demanda (sem injetar nada).
    // Escape hatch para fixar os IDs do bloco ESTÁTICA sem precisar refazer uma
    // captura: chamar dumpRefracaoBlocks() no console do painel.
    case 'dumpRefracaoBlocks': {
      (async () => {
        try {
          const tabId = injector.detector.getTabId('refracao');
          if (tabId) await injector.clickTab(tabId);
          await injector.detector.refresh();
          sendResponse({ success: true, candidatos: injector.detector.dumpRefractionCandidates() });
        } catch (err) {
          sendResponse({ success: false, error: err.message });
        }
      })();
      return true;
    }

    // Laudo de OCT (painel → modo OCT): escreve SÓ o campo OCT da aba Glaucoma.
    case 'injectOctLaudo':
      injector.injectOctLaudo(message.data || {})
        .then(r => sendResponse(r))
        .catch(err => sendResponse({ success: false, error: err.message }));
      return true;

    case 'injectRemedioCamera':
      if (injector._injecting) {
        sendResponse({ success: false, error: 'outra injeção em andamento' });
        return false;
      }
      injector._injecting = true;
      injector.injectRemedioCamera(message.data || {})
        .then(r => sendResponse(r))
        .catch(err => sendResponse({ success: false, error: err.message }))
        .finally(() => { injector._injecting = false; });
      return true;

    case 'dumpCamposGlaucoma':
      injector.dumpCamposGlaucoma()
        .then(r => sendResponse({ success: true, ...r }))
        .catch(err => sendResponse({ success: false, error: err.message }));
      return true;

    case 'searchCid':
      (async () => {
        try {
          // Detectar mudança de URL (navegação SPA para outro paciente)
          if (window.__shospInjectedCidsUrl !== location.href) {
            // Se já havia CIDs injetados, esta mensagem pertence ao paciente anterior:
            // abortar para evitar contaminação cruzada entre fichas.
            if (window.__shospInjectedCids?.size > 0) {
              contentLogger.warn('[searchCid] Paciente mudou durante cadeia de CIDs — abortando injeção residual');
              window.__shospInjectedCids = new Set();
              window.__shospInjectedCidsUrl = location.href;
              sendResponse({ success: false, error: 'URL_CHANGED' });
              return;
            }
            // Primeira injeção do novo paciente: resetar Set normalmente
            window.__shospInjectedCids = new Set();
            window.__shospInjectedCidsUrl = location.href;
            contentLogger.info('[searchCid] Nova URL detectada — Set de CIDs injetados resetado');
          }

          const term = (message.term || '').trim();
          if (!term) { sendResponse({ success: false, error: 'Termo vazio' }); return; }

          // ── Helper: preencher campo e disparar busca ──
          const fillAndSearch = async (searchTerm) => {
            // Limpa todos os possíveis contêineres de resultados de buscas anteriores proativamente
            const divs = document.querySelectorAll('[id*="ResultadoBuscaCid"], [id*="resultadoCid"], #divResultadoBuscaPadraoCid');
            divs.forEach(d => { d.innerHTML = ''; });

            // Aguarda a limpeza do DOM estabilizar antes de nova busca
            await new Promise(r => setTimeout(r, 150));

            const input = document.querySelector('#formCadProntuario #nomeCid')
              || document.getElementById('nomeCid');
            if (!input) return false;

            input.focus();
            const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
            if (nativeSetter) nativeSetter.call(input, searchTerm);
            else input.value = searchTerm;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
            contentLogger.info('[searchCid] Campo preenchido com:', searchTerm);

            await new Promise(r => setTimeout(r, 200));

            // Despreza os "Últimos CIDs" do histórico que aparecem ao focar/digitar
            const divsToClear = document.querySelectorAll('[id*="ResultadoBuscaCid"], [id*="resultadoCid"], #divResultadoBuscaPadraoCid');
            divsToClear.forEach(d => { d.innerHTML = ''; });

            // Tenta clicar no botão de busca. O SHOSP pode usar vários seletores
            // dependendo da versão da página.
            const btn = document.querySelector('#btnBuscaCidProntuario')
                     || document.querySelector('#btn_buscaCidProntuario')
                     || document.querySelector("a[onclick*='buscaCidProntuario']")
                     || document.querySelector("button[onclick*='buscaCidProntuario']")
                     || (() => {
                          // Busca genérica: botão/link próximo ao campo #nomeCid
                          const field = document.getElementById('nomeCid');
                          if (!field) return null;
                          const row = field.closest('tr, .form-group, .input-group') || field.parentElement;
                          return row?.querySelector('a, button') || null;
                        })();
            if (btn) {
              btn.click();
              contentLogger.info('[searchCid] Busca CID disparada via btn.click()');
            } else {
              // Fallback: jQuery UI autocomplete e campos SHOSP respondem ao Enter
              contentLogger.info('[searchCid] Botão não encontrado — disparando Enter no campo');
              input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, keyCode: 13, key: 'Enter' }));
              input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, keyCode: 13, key: 'Enter' }));
            }
            return true;
          };

          // ── Helper: coletar linhas de TODOS os contêineres de resultado ──
          // Antes retornava as linhas do PRIMEIRO contêiner não-vazio: com o
          // histórico ("Últimos CIDs selecionados") e os resultados em painéis
          // distintos, era sorteio qual dos dois era lido.
          const collectRows = () => {
            const divs = document.querySelectorAll('[id*="ResultadoBuscaCid"], [id*="resultadoCid"], #divResultadoBuscaPadraoCid');
            const rows = [];
            for (const div of divs) rows.push(...div.querySelectorAll('tr[onclick]'));
            return rows;
          };

          // ── Helper: dump do DOM dos painéis de CID (diagnóstico) ──
          // Mesmo padrão do auto-dump da refração estática: sem acesso à página
          // real, é o dump que torna a estrutura "resultados vs histórico"
          // CONHECÍVEL na próxima sessão em vez de adivinhada.
          const dumpCidPanels = (label) => {
            const divs = document.querySelectorAll('[id*="ResultadoBuscaCid"], [id*="resultadoCid"], #divResultadoBuscaPadraoCid');
            const dump = Array.from(divs).map(d => ({
              id: d.id || '(sem id)',
              visivel: d.offsetParent !== null,
              linhas: Array.from(d.querySelectorAll('tr[onclick]')).map(r => (r.textContent || '').trim().slice(0, 50)),
            }));
            contentLogger.info(`[searchCid] DUMP ${label}:`, JSON.stringify(dump));
            return dump;
          };

          // ── Helper: aguardar a linha do CID PEDIDO aparecer ──
          // O painel pode conter os "Últimos CIDs selecionados" enquanto o AJAX da
          // busca ainda está em voo: aceitar o primeiro render não-vazio lia o
          // histórico como se fosse resultado. Aqui seguimos aguardando até que a
          // linha do código pedido apareça.
          //
          // Saída antecipada por ESTABILIDADE: se o conteúdo não muda por
          // `stableRounds` ciclos e já passou `minWaitMs`, o painel é a resposta
          // final do SHOSP — sair sem queimar o timeout inteiro. Sem isso, cada
          // código ausente do subset (ex: H04.1) custaria timeout × nº de variantes.
          //
          // `minWaitMs` é o que segura a saída quando o SHOSP re-renderiza o
          // histórico logo após a limpeza: nesse caso `stableRounds` fecha em
          // ~600ms e só o piso impede ler o painel errado. NÃO é um número medido
          // — as linhas [SearchCid] do log não têm timestamp, então não dá para
          // extrair a latência real do AJAX. Escolhido conservador: com piso de 2s
          // e teto de 4s, um código ausente custa ~2,4s por variante (~7s nas 3),
          // que é o mesmo custo já observado no log 2026-07-30 para o H04.1 — ou
          // seja, margem comprada sem tornar a falha mais lenta do que já era.
          // Se algum dia as linhas ganharem timestamp, medir e apertar o piso.
          const waitForCidRow = async (requestedTerm, { timeoutMs = 4000, minWaitMs = 2000, stableRounds = 3 } = {}) => {
            const started = Date.now();
            const deadline = started + timeoutMs;
            let lastSig = null, sameCount = 0, lastRows = [];
            while (Date.now() < deadline) {
              const rows = collectRows();
              if (rows.length) {
                lastRows = rows;
                const picked = _pickCidRow(rows, requestedTerm);
                if (picked) return { picked, rows };
                const sig = rows.map(r => (r.textContent || '').trim()).join('|');
                if (sig === lastSig) sameCount++;
                else { lastSig = sig; sameCount = 1; }
                if (sameCount >= stableRounds && Date.now() - started >= minWaitMs) break;
              }
              await new Promise(r => setTimeout(r, 300));
            }
            return { picked: null, rows: lastRows };
          };

          const categoryMatch = term.match(/^([A-Z]\d{2})/i);
          const category = categoryMatch ? categoryMatch[1].toUpperCase() : null;

          // ── 1. Campo disponível E VISÍVEL? ──
          // MEDIDO na plataforma em 2026-07-30: `buscaCidProntuario()` só executa a
          // consulta quando a seção C.I.D. está VISÍVEL. Com ela oculta, a chamada
          // retorna sem buscar e o painel `divResultadoBuscaPadraoCid` continua
          // exibindo "Últimos CIDs selecionados" — que era lido como se fosse o
          // resultado da busca. Consequência: só entravam os códigos que já estavam
          // no histórico recente; qualquer outro falhava com "SHOSP retornou
          // resultados mas nenhum correspondeu" listando as mesmas 6 linhas.
          // Foi o que aconteceu com H52.9 e com o H16.2 do log 2026-07-21 — e
          // H162 (CERATOCONJUNTIVITE) EXISTE no subset, confirmado na página.
          // "Montada no DOM" não é o mesmo que "visível": a premissa anterior
          // ("quando este handler roda, a seção C.I.D. já está montada") era
          // verdadeira e ainda assim insuficiente.
          const getCidInput = () => document.querySelector('#formCadProntuario #nomeCid')
            || document.getElementById('nomeCid');
          let input = getCidInput();
          // Oculta OU nem montada: nos dois casos o caminho é o mesmo — clicar no
          // item "C.I.D." do menu da ficha. A 2ª rodada de CIDs de uma consulta
          // chega SEMPRE aqui, porque o injectAll navegou para outras abas entre
          // as rodadas (log 2026-07-31: H520/H522 entraram, H527 não).
          if (!input || input.offsetParent === null) {
            const candidatos = _findCidTabCandidates(document);
            contentLogger.info(`[searchCid] Seção C.I.D. oculta — ativando a aba antes de buscar (${candidatos.length} candidato(s))`);
            for (let i = 0; i < candidatos.length; i++) {
              const cand = candidatos[i];
              cand.click();
              // Espera ATIVA pela visibilidade: o menu monta a seção por AJAX e o
              // delay fixo anterior era um chute. Teto generoso porque só se paga
              // quando a seção está mesmo fechada.
              //
              // 2026-08-04: TAB_LOAD_DELAY*2 (1,6s) era CURTO DEMAIS para o 1º
              // clique. Prova no log do dia: numa cadeia de dois CIDs, o H010
              // falhou aqui com "não ficou visível" e o H524 — buscado 1,8s depois,
              // na MESMA página, sem nenhum clique novo — passou. Ou seja: o clique
              // funcionou e a seção só terminou de montar depois do prazo. O 1º
              // candidato (o palpite bom) ganha um prazo maior; os seguintes ficam
              // no prazo curto para não empilhar espera quando o rótulo casado não
              // é a aba certa.
              const espera = i === 0 ? CID_SECTION_WAIT_MS : TAB_LOAD_DELAY * 2;
              const deadline = Date.now() + espera;
              while (Date.now() < deadline) {
                input = getCidInput();
                if (input && input.offsetParent !== null) break;
                await new Promise(r => setTimeout(r, 100));
              }
              if (input && input.offsetParent !== null) {
                contentLogger.success(`[searchCid] Seção C.I.D. ativada via ${cand.tagName}#${cand.id || '(sem id)'} (${Date.now() - (deadline - espera)}ms)`);
                break;
              }
            }
          }
          if (!input) {
            contentLogger.error('[searchCid] Campo #nomeCid não encontrado');
            sendResponse({ success: false, error: 'Campo #nomeCid não encontrado na página' });
            return;
          }
          if (input.offsetParent === null) {
            // Sem visibilidade a busca não roda: falhar explicitamente é melhor que
            // ler o histórico e lançar o CID errado (ou reportar sucesso falso).
            contentLogger.error('[searchCid] Seção C.I.D. permanece oculta — busca não roda');
            // DUMP do menu da ficha, UMA LINHA POR ITEM. Sem acesso ao DOM real,
            // é ele que torna o ID/rótulo verdadeiro da aba C.I.D. conhecível na
            // próxima sessão — em vez de adivinhado, como foi `#tdCadastro-cid`.
            // Uma linha por item porque um JSON.stringify único é truncado pelo
            // console do Chrome (ver a nota do dump da refração estática).
            const linha = (el, origem) => {
              const t = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
              contentLogger.info(`[searchCid] DUMP menu: ${origem} | id=${el.id || '(sem id)'} | ${el.tagName} | "${t}" | visivel=${el.offsetParent !== null}`);
            };
            for (const el of Array.from(document.querySelectorAll('[id*="tdCadastro"]')).slice(0, 20)) {
              linha(el, 'aba');
            }
            // 2ª passada: qualquer rótulo curto que MENCIONE "cid" — cobre o caso
            // de a seção não ser um `tdCadastro` (é a hipótese que sobra se a 1ª
            // passada não mostrar nenhum item "C.I.D.").
            let n = 0;
            for (const el of document.querySelectorAll('a, li, td, th, span, button')) {
              if (n >= 15) break;
              const t = (el.textContent || '').trim();
              if (!t || t.length > 40) continue;
              if (!/cid/i.test(t) || (el.id && el.id.includes('tdCadastro'))) continue;
              linha(el, 'rotulo');
              n++;
            }
            // `code` é o contrato com o painel: a falha é AMBIENTAL (a seção não
            // terminou de montar), não "o SHOSP não tem esse código". O painel
            // reagenda o termo uma vez no fim da cadeia em cima deste código —
            // casar a prosa em português entre os dois arquivos apodreceria.
            sendResponse({
              success: false,
              code: 'CID_SECTION_HIDDEN',
              error: `CID ${term}: seção C.I.D. não ficou visível — a busca do SHOSP não executa oculta`
            });
            return;
          }

          // ── 2. Construir variantes de busca resilientes ──
          // ⚠️ O formato da plataforma é SEM PONTO — confirmado pelo médico e visível
          // nas linhas de resultado ("H522ASTIGMATISMO."). A variante sem ponto vem
          // SEMPRE primeiro; a com ponto é só rede de segurança e roda apenas depois
          // que a sem ponto não retornou nada. Nunca reordenar isso.
          // Cada variante carrega se ela É o código pedido (`exato`) ou se apenas
          // AMPLIA a consulta (categoria, palavra-chave). Essa marca é o que
          // permite, na falha, separar "o SHOSP não tem o código" de "o painel
          // devolveu linhas erradas" — ver _classifyCidFailure.
          const searchVariants = [];
          const addVariant = (v, exato) => {
            if (v && !searchVariants.some(x => x.v === v)) searchVariants.push({ v, exato });
          };
          // Se o termo tem ponto (ex: "H25.0"), tenta primeiro sem ponto ("H250")
          // pois o SHOSP armazena códigos majoritariamente sem ponto no banco
          if (term.includes('.')) {
            addVariant(term.replace(/\./g, ''), true);
            addVariant(term, true);
          } else {
            addVariant(term, true);
            if (/^[A-Z]\d{3}$/.test(term)) {
              // Se tem 4 caracteres sem ponto (ex: "H250"), tenta com ponto ("H25.0")
              addVariant(term.slice(0, 3) + '.' + term.slice(3), true);
            }
          }
          // Fallback de categoria de 3 caracteres (ex: "H25" para Catarata).
          // Só é ampliador quando o pedido tem 4 chars; se o PRÓPRIO pedido é a
          // categoria (H46, H55) esta chamada já é no-op — a variante entrou acima
          // marcada como exata. O segundo argumento é redundante nesse caso e está
          // aqui para a regra não depender da ordem das inserções.
          if (category) addVariant(category, category === term.replace(/\./g, ''));
          // Fallback por palavras-chave (se o termo tem descrição longa)
          const words = term.split(/\s+/).filter(w => w.length > 3 && !/^[A-Z]\d{2,3}$/i.test(w))
            .sort((a, b) => b.length - a.length);
          for (const word of words) addVariant(word, false);
          const variantNames = searchVariants.map(x => x.v);

          // ── Busca + seleção integradas ──
          // As variantes servem para AMPLIAR a consulta (o SHOSP indexa o código
          // ora com ponto, ora sem, e às vezes só a categoria retorna linhas). O
          // que elas NÃO fazem é afrouxar o casamento: qualquer que seja a variante
          // buscada, só é aceita a linha cujo código é o `term` pedido.
          let rows = [];
          let usedVariant = '';
          let targetRow = null;
          // Uma entrada por variante tentada, com quantas linhas ela devolveu e o
          // texto das descartadas. `rows` só é preenchido quando há match (segue
          // com break), então não serve para diagnosticar o ramo de falha.
          const attempts = [];

          for (const { v: variant, exato } of searchVariants) {
            contentLogger.info('[searchCid] Tentando busca com variante:', variant);
            await fillAndSearch(variant);
            const { picked, rows: currentRows } = await waitForCidRow(term);
            const descartadas = currentRows.map(r => (r.textContent || '').trim().slice(0, 60)).join(' | ');
            attempts.push({ variant, exato, linhas: currentRows.length, descartadas });
            if (currentRows.length === 0) continue;

            contentLogger.info(`[searchCid] Encontrados ${currentRows.length} resultado(s) para "${variant}"`);
            contentLogger.debug('[searchCid] Resultados:', descartadas);

            if (picked) {
              targetRow = picked;
              rows = currentRows;
              usedVariant = variant;
              break;
            }

            // Linhas na tela, nenhuma com o código pedido — pode ser o histórico
            // "Últimos CIDs selecionados" ou resultado de outra categoria.
            // Tentar a próxima variante em vez de aceitar um código diferente.
            contentLogger.info(`[searchCid] ${currentRows.length} resultado(s) para "${variant}" mas nenhum corresponde a ${term} — tentando próxima variante`);
          }

          if (!targetRow) {
            // Nenhuma variante funcionou. Distinguir os cenários é crucial para
            // depurar: "SHOSP não indexa este código" exige entrada manual,
            // enquanto "retornou linhas mas nenhuma casou" pode ser bug de matching
            // OU o painel do histórico ocupando a tela — por isso o dump.
            const _dump = dumpCidPanels(`falha "${term}"`);
            const { motivo, error } = _classifyCidFailure(term, attempts);
            const log = motivo === 'matching' ? contentLogger.error : contentLogger.warn;
            log(`[searchCid] falha (${motivo}) em "${term}" — variantes: ${variantNames.join(', ')}`);
            log('[searchCid] Tentativas:', JSON.stringify(attempts.map(a => ({ v: a.variant, exato: a.exato, linhas: a.linhas }))));
            const comLinhas = attempts.filter(a => a.linhas > 0);
            if (comLinhas.length) contentLogger.error('[searchCid] Linhas descartadas:', comLinhas.map(a => `[${a.variant}] ${a.descartadas}`).join('  ||  '));
            sendResponse({ success: false, error, motivo, _dump, _attempts: attempts });
            return;
          }

          // ── 5. Verificar se CID já foi injetado neste paciente e clicar ──
          // Extrai o código normalizado (sem ponto) do onclick da linha para dedup
          const rowOnclick = (targetRow.getAttribute('onclick') || '').toUpperCase().replace(/\./g, '');
          const normMatch = rowOnclick.match(/[A-Z]\d{3,4}/);
          const normCode = normMatch ? normMatch[0] : null;
          const cidSet = window.__shospInjectedCids;
          if (normCode && cidSet && cidSet.has(normCode)) {
            contentLogger.warn('[searchCid] CID já injetado neste paciente — ignorado:', normCode, term);
            sendResponse({ success: true, skipped: true });
            return;
          }
          // Retificação cross-injeção: pula H52.9 quando um específico H52.0–H52.4
          // já foi injetado neste paciente (ver _isRedundantUnspecifiedRefraction
          // e nota de bug "H52.9 duplicado" 2026-07-21). Cobre a ordem OCR→áudio.
          if (_isRedundantUnspecifiedRefraction(normCode, cidSet)) {
            contentLogger.warn('[searchCid] H52.9 ignorado — CID refrativo específico já injetado neste paciente:', [...cidSet]);
            sendResponse({ success: true, skipped: true, reason: 'redundant' });
            return;
          }
          // Sanidade final: a linha escolhida tem mesmo o código pedido? `pickRow`
          // já garante isso, mas o normCode vem do onclick e é ele que alimenta o
          // Set de dedup — um desencontro aqui envenenaria o Set (um CID legítimo
          // depois seria pulado como "já injetado").
          const wantNorm = term.toUpperCase().replace(/\./g, '');
          if (normCode && normCode !== wantNorm && !/^[A-Z]\d{2}$/.test(wantNorm)) {
            contentLogger.error(`[searchCid] ABORTADO: linha escolhida é ${normCode}, mas o pedido era ${wantNorm}`);
            sendResponse({ success: false, error: `CID ${term}: linha divergente (${normCode}) — não injetado`, _dump: dumpCidPanels(`divergência ${term}`) });
            return;
          }

          targetRow.click();
          if (normCode && cidSet) cidSet.add(normCode);
          contentLogger.success('[searchCid] CID selecionado:', targetRow.textContent?.trim().slice(0, 80));

          await new Promise(r => setTimeout(r, 500));
          // `success` até aqui significa "cliquei na linha", não "o código está na
          // ficha" — o SHOSP ainda precisa aceitar o registro (toast "Registro
          // adicionado com sucesso", passo 6 da skill cid-oftalmologia). Qual
          // contêiner lista os CIDs já lançados é desconhecido daqui, então
          // procuramos o código FORA dos painéis de busca: se ele aparece numa
          // folha (tr/li/td) que não é resultado, aterrissou — e o id do contêiner
          // que sai no log é o que falta para escrever a verificação de verdade.
          const _landed = normCode ? _findCidOutsideSearchPanels(normCode) : [];
          contentLogger.info(`[searchCid] Pós-clique ${normCode || term} — ocorrências fora da busca:`, JSON.stringify(_landed));
          if (normCode && _landed.length === 0) {
            contentLogger.warn(`[searchCid] ${normCode} clicado mas NÃO encontrado fora do painel de busca — o SHOSP pode ter recusado o registro`);
          }
          sendResponse({ success: true, _landed });

        } catch (err) {
          contentLogger.error('[searchCid] Erro:', err.message);
          sendResponse({ success: false, error: err.message });
        }
      })();
      return true;

    case 'injectReceitaOlhoIrritado':
      (async () => {
        try {
          const { tab, painel } = _abaReceitasPlural();
          if (!tab) { sendResponse({ success: false, reason: 'tab_not_found' }); return; }
          tab.click();
          await new Promise(r => setTimeout(r, 500));
          const r = await _escolherTextoPadraoReceita(n => n.includes('RX BFL') || n.includes('BFL CRM'), painel);
          if (!r.ok) { sendResponse({ success: false, ...r }); return; }
          const btnImprimir = _botaoImprimirDoPainel(painel);
          let pdf = { impresso: false, reason: 'botao_imprimir_nao_encontrado' };
          if (btnImprimir) {
            const antes = _previasAbertas();
            btnImprimir.click();
            pdf = await _imprimirPdfDaPrevia(antes);
          }
          sendResponse({ success: true, modelo: r.nome, impresso: !!pdf.impresso, printReason: pdf.reason || null });
        } catch (err) {
          sendResponse({ success: false, error: err.message });
        }
      })();
      return true;

    case 'injectReceitaTextoPadrao':
      // Texto padrão salvo no SHOSP (aba Receitas → botão "texto padrão"),
      // escolhido pelo NOME EXATO (espaços e caixa ignorados). Imprime só com
      // data.imprimir (botão imprimirAtestado_botao, o mesmo do olho irritado).
      // Usado pelo gatilho do tratamento da blefarite (2026-12-11).
      _naFilaDeImpressao(async () => {
        try {
          // data.modelo: um nome ou uma lista de grafias aceitas do MESMO texto.
          const brutos = Array.isArray(message.data && message.data.modelo)
            ? message.data.modelo : [message.data && message.data.modelo];
          const alvos = brutos.map(m => String(m || '').replace(/\s+/g, ' ').trim().toUpperCase()).filter(Boolean);
          if (!alvos.length) { sendResponse({ success: false, reason: 'modelo_vazio' }); return; }
          const { tab, painel } = _abaReceitasPlural();
          if (!tab) { sendResponse({ success: false, reason: 'tab_not_found' }); return; }
          tab.click();
          await new Promise(r => setTimeout(r, 500));
          const r = await _escolherTextoPadraoReceita(n => alvos.includes(n), painel);
          const alvo = (r && r.nome) || alvos[0];
          if (!r.ok) { sendResponse({ success: false, ...r }); return; }
          // Impressão só depois de o texto entrar, e só se o painel pedir.
          // Botão "Imprimir" do painel da aba Receitas (o id se repete no SHOSP).
          // Depois do Imprimir, espera a prévia em PDF e manda imprimir.
          let impresso = false;
          let printReason = null;
          if (message.data && message.data.imprimir) {
            const btnImprimir = _botaoImprimirDoPainel(painel);
            if (btnImprimir) {
              const antes = _previasAbertas();
              btnImprimir.click();
              const pdf = await _imprimirPdfDaPrevia(antes);
              impresso = !!pdf.impresso;
              printReason = pdf.reason || null;
            } else {
              printReason = 'botao_imprimir_nao_encontrado';
            }
          }
          sendResponse({ success: true, modelo: alvo, impresso, printReason });
        } catch (err) {
          sendResponse({ success: false, reason: 'erro', error: err.message });
        }
      });
      return true;

    case 'injectAtestadoComparecimento':
      // Declaração de comparecimento (2026-12-15): aba Atestados → "Adicionar
      // atestado padrão" → nome exato (manhã/tarde, escolhido no painel) → imprime.
      (async () => {
        try {
          const d = message.data || {};
          const r = await _naFilaDeImpressao(() => _inserirAtestadoPadrao(d.modelo, { imprimir: !!d.imprimir }));
          sendResponse(r);
        } catch (err) {
          sendResponse({ success: false, reason: 'erro', error: err.message });
        }
      })();
      return true;

    case 'injectReceitaOculos':
      (async () => {
        try {
          const res = await injector.copyRefracaoDinamicaParaReceitaOculos(message.data || {});
          if (res.copied) {
            sendResponse({ success: true, ...res });
          } else {
            const errorByReason = {
              refracao_vazia: 'Refração Dinâmica vazia — nada copiado.',
              refracao_nao_encontrada: 'Campos da Refração Dinâmica não encontrados.',
              tab_not_found: 'Aba Receita de óculos não encontrada.',
              receita_ja_preenchida: 'Receita de óculos já preenchida — mantida sem sobrescrever.',
            };
            sendResponse({
              success: false,
              ...res,
              error: errorByReason[res.reason] || 'Receita de óculos não copiada.',
            });
          }
        } catch (err) {
          sendResponse({ success: false, error: err.message });
        }
      })();
      return true;

    // ('refreshFieldDetector' e 'getFieldMapping' foram removidos: ninguém os enviava.
    // Para depurar, use window.ShospExtension.fieldDetector no console da aba.)

    // Fronteira de paciente: o painel redefine o Set de CIDs já injetados.
    // Sobrescreve (não mescla) — é justamente para DESCARTAR os códigos do
    // paciente anterior, que a URL constante do SHOSP jamais descartaria.
    case 'setInjectedCids': {
      const _codes = Array.isArray(message.codes) ? message.codes : [];
      const _antes = window.__shospInjectedCids ? [...window.__shospInjectedCids] : [];
      window.__shospInjectedCids = new Set(_codes.map(_normalizeCidCode).filter(Boolean));
      window.__shospInjectedCidsUrl = location.href;
      const _depois = [...window.__shospInjectedCids];
      const _descartados = _antes.filter(c => !window.__shospInjectedCids.has(c));
      contentLogger.info(
        `[setInjectedCids] Set redefinido pelo painel: ${JSON.stringify(_depois)}` +
        (_descartados.length ? ` | descartados (paciente anterior): ${JSON.stringify(_descartados)}` : '')
      );
      sendResponse({ success: true, codes: _depois });
      return false;
    }

    default:
      return false;
  }
};

chrome.runtime.onMessage.addListener(window.__shospMessageListener);

// Inicializa sempre — cada re-injeção via executeScript cria novas instâncias de
// fieldDetector/injector no próprio escopo da execução, então initialize() é necessário.
// Debounce: se outra instância inicializou há menos de 500ms, pula detecção redundante.
(async () => {
  try {
    const now = Date.now();
    const lastInit = window.__shospLastInitTimestamp || 0;
    if (now - lastInit < 500) {
      contentLogger.info('Inicialização ignorada (debounce — última há ' + (now - lastInit) + 'ms)');
      return;
    }
    window.__shospLastInitTimestamp = now;
    await fieldDetector.initialize();
    contentLogger.success('Content script v5.1.4 carregado e inicializado');
  } catch (error) {
    contentLogger.error('Erro na inicialização', error);
  }
})();

// Export for compatibility
window.ShospExtension = {
  fieldDetector,
  injector
};

})(); // fim do IIFE
