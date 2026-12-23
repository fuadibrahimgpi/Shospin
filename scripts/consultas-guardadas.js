/**
 * CONSULTAS GUARDADAS — nenhuma consulta se perde nem troca de paciente
 * ============================================================================
 * Cada consulta gravada é salva em chrome.storage.local ANTES da análise e só sai
 * daqui quando entra no prontuário (ou quando o médico descarta). Cobre:
 *   - erro na análise (internet, limite do Gemini): "Analisar de novo";
 *   - painel fechado no meio da análise;
 *   - gravação nova iniciada antes de a anterior terminar: o SHOSP não identifica o
 *     paciente na página, então o resultado da anterior NÃO pode ir para a ficha
 *     aberta. Fica aqui, e só entra com clique e confirmação do médico.
 *
 * Item: { id, ts, situacao, motivo, texto, textoAnalise, flags, cids, cidsRefracao,
 *         remedios, exameNormal, slotRetomada, slotDilatacao, cortada, recuperada, resposta }
 *   resposta: retorno cru do modelo, só quando a análise terminou bem e foi retida
 *             pela troca de consulta. Passa de novo pelo DecisionEngine ao inserir.
 * Validade: 12 h (o conteúdo é fala de paciente; não fica no navegador além do dia).
 */
'use strict';

const ConsultasGuardadas = (() => {
  const STORAGE_KEY = '_shospConsultasGuardadas';
  const TTL_MS = 12 * 60 * 60 * 1000;
  // As mutações entram em fila: ler-alterar-gravar em paralelo perderia um item.
  let _fila = Promise.resolve();

  function _get() {
    return new Promise((resolve, reject) => {
      try {
        chrome.storage.local.get([STORAGE_KEY], (d) => {
          const erro = chrome.runtime && chrome.runtime.lastError;
          if (erro) return reject(new Error(erro.message));
          const lista = d && Array.isArray(d[STORAGE_KEY]) ? d[STORAGE_KEY] : [];
          resolve(lista.filter(c => c && c.id && c.texto && Date.now() - (c.ts || 0) <= TTL_MS));
        });
      } catch (e) { reject(e); }
    });
  }

  function _set(lista) {
    return new Promise((resolve, reject) => {
      try {
        chrome.storage.local.set({ [STORAGE_KEY]: lista }, () => {
          const erro = chrome.runtime && chrome.runtime.lastError;
          if (erro) reject(new Error(erro.message)); else resolve();
        });
      } catch (e) { reject(e); }
    });
  }

  function _mutar(fn) {
    const passo = _fila.then(async () => {
      const lista = await _get();
      const nova = fn(lista);
      await _set(nova);
    });
    _fila = passo.catch(() => {});
    return passo;
  }

  async function listar() {
    await _fila;
    return (await _get()).sort((a, b) => (a.ts || 0) - (b.ts || 0));
  }

  async function obter(id) {
    return (await listar()).find(c => c.id === id) || null;
  }

  /** Inclui ou atualiza (mesmo id). Lança se o navegador não gravar. */
  function salvar(item) {
    return _mutar(lista => {
      const i = lista.findIndex(c => c.id === item.id);
      if (i < 0) return [...lista, item];
      return lista.map((c, k) => (k === i ? { ...c, ...item } : c));
    });
  }

  /** Altera só se ainda existir: descartada pelo médico não ressuscita. */
  function atualizar(id, patch) {
    return _mutar(lista => lista.map(c => (c.id === id ? { ...c, ...patch } : c)));
  }

  function remover(id) {
    return _mutar(lista => lista.filter(c => c.id !== id));
  }

  /** A pausa de dilatação foi concluída: a fase 1 retida dela não faz mais sentido. */
  function removerPorDilatacao(slotId) {
    return _mutar(lista => lista.filter(c => !(slotId && c.slotDilatacao === slotId)));
  }

  function hora(item) {
    return new Date(item.ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  return { STORAGE_KEY, TTL_MS, listar, obter, salvar, atualizar, remover, removerPorDilatacao, hora };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ConsultasGuardadas;
if (typeof window !== 'undefined') window.ConsultasGuardadas = ConsultasGuardadas;
