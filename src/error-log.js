/**
 * REGISTRO DE ERROS DA EXTENSÃO
 *
 * Guarda, em chrome.storage.local, os últimos erros de cada peça (painel,
 * service worker, content script) para que uma rotina externa leia duas vezes
 * ao dia sem abrir o console do Chrome.
 *
 * O que entra: hora, peça, a primeira frase do erro (cortada) e as primeiras
 * linhas da pilha. O que NÃO entra: objetos passados ao console, logs de fala
 * ([Speech], [Transcrição]...), qualquer texto além do corte. A fala é do
 * paciente e não pode sair do Chrome.
 *
 * Nunca lança e nunca muda o comportamento da extensão: tudo aqui está em
 * try/catch e o console.error original continua sendo chamado.
 *
 * O service worker também agenda a exportação (11h50 e 16h50, horário local):
 * baixa o arquivo Downloads/shosp-log/erros-extensao.json, sobrescrevendo.
 *
 * Arquivo clássico em IIFE: o único nome de topo é self.ShospErrorLog
 * (os scripts do painel dividem um escopo só — [ESCOPO-1]).
 */
(function (g) {
  'use strict';
  if (g.ShospErrorLog) return;

  const MAX_ENTRADAS = 200;
  const MAX_MSG = 160;
  const MAX_PILHA = 3;
  const PREFIXO_CHAVE = 'shospErrorLog_';
  const PREFIXOS_SENSIVEIS = /^\s*\[(speech|transcri|fala|audio|áudio|interview|entrevista|anamnese)/i;
  const HORARIOS_EXPORTACAO = [[11, 50], [16, 50]];
  const ARQUIVO_EXPORTACAO = 'shosp-log/erros-extensao.json';
  const ALARME_PREFIXO = 'shosp-exporta-erros-';

  let _peca = 'desconhecida';
  let _fila = [];
  let _timer = null;
  let _instalado = false;

  function _corta(s, n) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  function _pilha(stack) {
    if (!stack) return '';
    return String(stack).split('\n').slice(1, 1 + MAX_PILHA)
      .map(l => _corta(l, 160)).join(' | ');
  }

  /** Monta a entrada a partir dos argumentos do console.error ou de um Error. Devolve null se não deve ser guardada. */
  function montarEntrada(tipo, args) {
    try {
      args = Array.isArray(args) ? args : [args];
      let msg = '';
      let pilha = '';
      for (const a of args) {
        if (a instanceof Error || (a && typeof a === 'object' && typeof a.message === 'string' && typeof a.stack === 'string')) {
          if (!msg) msg = (a.name ? a.name + ': ' : '') + a.message;
          else msg += ' — ' + (a.name ? a.name + ': ' : '') + a.message;
          if (!pilha) pilha = _pilha(a.stack);
        } else if (typeof a === 'string' && !msg) {
          msg = a;
        }
        // objetos e demais valores ficam de fora de propósito (podem ter dado clínico)
      }
      if (!msg) return null;
      if (PREFIXOS_SENSIVEIS.test(msg)) return null;
      return {
        hora: new Date().toISOString(),
        peca: _peca,
        tipo,
        msg: _corta(msg, MAX_MSG),
        pilha,
      };
    } catch (_) {
      return null;
    }
  }

  function _storage() {
    try { return g.chrome && g.chrome.storage && g.chrome.storage.local ? g.chrome.storage.local : null; }
    catch (_) { return null; }
  }

  function _grava() {
    _timer = null;
    const st = _storage();
    if (!st || !_fila.length) return;
    const novos = _fila; _fila = [];
    const chave = PREFIXO_CHAVE + _peca;
    try {
      st.get(chave, (res) => {
        try {
          const antigos = (res && Array.isArray(res[chave])) ? res[chave] : [];
          const lista = antigos.concat(novos).slice(-MAX_ENTRADAS);
          st.set({ [chave]: lista }, () => { void (g.chrome.runtime && g.chrome.runtime.lastError); });
        } catch (_) { /* nunca lança */ }
      });
    } catch (_) { /* nunca lança */ }
  }

  function registrar(tipo, args) {
    try {
      const e = montarEntrada(tipo, args);
      if (!e) return;
      _fila.push(e);
      if (_fila.length > MAX_ENTRADAS) _fila = _fila.slice(-MAX_ENTRADAS);
      if (!_timer) _timer = setTimeout(_grava, 1000);
    } catch (_) { /* nunca lança */ }
  }

  function instalar(peca) {
    if (_instalado) return;
    _instalado = true;
    _peca = peca || _peca;
    try {
      const original = g.console && g.console.error;
      if (typeof original === 'function') {
        g.console.error = function () {
          try { registrar('console.error', Array.prototype.slice.call(arguments)); } catch (_) {}
          return original.apply(this, arguments);
        };
      }
    } catch (_) {}
    try {
      if (typeof g.addEventListener === 'function') {
        g.addEventListener('error', (ev) => {
          try {
            if (ev && ev.error) registrar('erro', [ev.error]);
            else if (ev && ev.message) registrar('erro', [String(ev.message)]);
          } catch (_) {}
        });
        g.addEventListener('unhandledrejection', (ev) => {
          try {
            const r = ev && ev.reason;
            registrar('promessa', [r instanceof Error ? r : (typeof r === 'string' ? r : 'Promessa rejeitada sem tratamento')]);
          } catch (_) {}
        });
      }
    } catch (_) {}
  }

  /** Próximo instante (ms) em que o relógio local marca hh:mm, a partir de agora. */
  function proximoHorario(agora, hh, mm) {
    const d = new Date(agora);
    d.setHours(hh, mm, 0, 0);
    if (d.getTime() <= agora) d.setDate(d.getDate() + 1);
    return d.getTime();
  }

  function _lerTudo(cb) {
    const st = _storage();
    if (!st) { cb([]); return; }
    try {
      st.get(null, (res) => {
        try {
          let todos = [];
          for (const k of Object.keys(res || {})) {
            if (k.startsWith(PREFIXO_CHAVE) && Array.isArray(res[k])) todos = todos.concat(res[k]);
          }
          todos.sort((a, b) => String(a.hora).localeCompare(String(b.hora)));
          cb(todos);
        } catch (_) { cb([]); }
      });
    } catch (_) { cb([]); }
  }

  function montarArquivo(erros, agora) {
    let versao = '';
    try { versao = g.chrome.runtime.getManifest().version; } catch (_) {}
    return JSON.stringify({ geradoEm: new Date(agora).toISOString(), versao, total: erros.length, erros }, null, 1);
  }

  function exportar(cb) {
    _lerTudo((erros) => {
      try {
        const conteudo = montarArquivo(erros, Date.now());
        g.chrome.downloads.download({
          url: 'data:application/json;charset=utf-8,' + encodeURIComponent(conteudo),
          filename: ARQUIVO_EXPORTACAO,
          conflictAction: 'overwrite',
          saveAs: false,
        }, () => { void (g.chrome.runtime && g.chrome.runtime.lastError); if (cb) cb(true); });
      } catch (_) { if (cb) cb(false); }
    });
  }

  /** Só no service worker: agenda as exportações diárias e responde aos alarmes. */
  function agendarExportacao() {
    try {
      const alarms = g.chrome && g.chrome.alarms;
      if (!alarms) return;
      const agora = Date.now();
      for (const [hh, mm] of HORARIOS_EXPORTACAO) {
        const nome = ALARME_PREFIXO + hh + 'h' + mm;
        alarms.get(nome, (existente) => {
          try {
            if (!existente) alarms.create(nome, { when: proximoHorario(agora, hh, mm), periodInMinutes: 24 * 60 });
          } catch (_) {}
        });
      }
      alarms.onAlarm.addListener((alarme) => {
        try { if (alarme && String(alarme.name).startsWith(ALARME_PREFIXO)) exportar(); } catch (_) {}
      });
      // Ao instalar/recarregar a extensão, salva o arquivo uma vez na hora:
      // confirma o caminho até a rotina sem esperar 11h50.
      const onInstalled = g.chrome.runtime && g.chrome.runtime.onInstalled;
      if (onInstalled && typeof onInstalled.addListener === 'function') {
        onInstalled.addListener(() => { try { setTimeout(() => exportar(), 5000); } catch (_) {} });
      }
    } catch (_) {}
  }

  g.ShospErrorLog = {
    instalar, registrar, montarEntrada, proximoHorario, montarArquivo, exportar, agendarExportacao,
    _gravarAgora: _grava,
    MAX_ENTRADAS, ARQUIVO_EXPORTACAO, HORARIOS_EXPORTACAO, PREFIXO_CHAVE,
  };

  // Instala sozinho, dando o nome da peça pelo lugar onde carregou.
  try {
    let peca = 'desconhecida';
    if (typeof g.document === 'undefined') peca = 'background';
    else if (g.location && g.location.protocol === 'chrome-extension:') {
      peca = /sidepanel/.test(g.location.pathname || '') ? 'painel' : 'pagina-' + _corta((g.location.pathname || '').replace(/^\//, ''), 40);
    } else peca = 'content';
    instalar(peca);
  } catch (_) {}
})(typeof self !== 'undefined' ? self : globalThis);
