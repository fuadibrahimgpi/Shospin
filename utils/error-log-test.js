#!/usr/bin/env node
/**
 * Testes do registro de erros (src/error-log.js) — a base da rotina que lê
 * os erros da extensão às 12h e 17h.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
function test(nome, fn) {
  try { fn(); pass++; console.log('  ✓ ' + nome); }
  catch (e) { fail++; console.error('  ✗ ' + nome + '\n    ' + (e && e.message)); }
}
function eq(a, b, msg) { if (a !== b) throw new Error((msg || '') + ` esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); }
function ok(v, msg) { if (!v) throw new Error(msg || 'esperado verdadeiro'); }

const CODIGO = fs.readFileSync(path.join(ROOT, 'src', 'error-log.js'), 'utf8');

/** Carrega o arquivo num contexto simulado (sem document = service worker). */
function carregar(opts = {}) {
  const store = {};
  const downloads = [];
  const alarmes = {};
  const ouvintes = {};
  const consoleErros = [];
  const timers = [];
  const ctx = {
    console: { error: (...a) => consoleErros.push(a), log() {}, warn() {} },
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    Date, JSON, Error, Object, Array, String, Math, encodeURIComponent, RegExp,
    addEventListener: (t, fn) => { ouvintes[t] = fn; },
    chrome: opts.semChrome ? undefined : {
      runtime: { getManifest: () => ({ version: '9.9.9' }), lastError: undefined,
        onInstalled: { addListener: (fn) => { ouvintes.installed = fn; } } },
      storage: { local: {
        get: (k, cb) => cb(k === null ? { ...store } : { [k]: store[k] }),
        set: (o, cb) => { Object.assign(store, o); cb && cb(); },
      } },
      downloads: { download: (o, cb) => { downloads.push(o); cb && cb(1); } },
      alarms: {
        get: (n, cb) => cb(alarmes[n]),
        create: (n, o) => { alarmes[n] = o; },
        onAlarm: { addListener: (fn) => { ouvintes.alarm = fn; } },
      },
    },
  };
  if (opts.document) { ctx.document = {}; ctx.location = opts.location; }
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(CODIGO, ctx);
  const flush = () => { while (timers.length) timers.shift()(); };
  return { ctx, store, downloads, alarmes, ouvintes, consoleErros, flush, L: ctx.ShospErrorLog };
}

console.log('\nerror-log');

test('[ERRLOG-1] console.error com Error vira entrada com peça, mensagem e pilha; o original continua sendo chamado', () => {
  const t = carregar();
  const e = new Error('falhou a injeção'); e.stack = 'Error: falhou a injeção\n    at a (x.js:1)\n    at b (x.js:2)';
  t.ctx.console.error('[Background] ❌ Falha', e);
  t.flush();
  const lista = t.store.shospErrorLog_background;
  ok(Array.isArray(lista), 'gravou na chave da peça background');
  eq(lista.length, 1);
  eq(lista[0].peca, 'background');
  ok(lista[0].msg.includes('falhou a injeção'), 'mensagem do Error');
  ok(lista[0].pilha.includes('x.js:1'), 'pilha');
  eq(t.consoleErros.length, 1, 'console.error original chamado');
});

test('[ERRLOG-2] objetos passados ao console NÃO são guardados (podem ter dado clínico)', () => {
  const t = carregar();
  t.ctx.console.error('Falha no agente', { transcricao: 'paciente refere dor no olho direito' });
  t.flush();
  const s = JSON.stringify(t.store);
  ok(!s.includes('paciente refere'), 'texto do objeto vazou para o registro');
  ok(s.includes('Falha no agente'));
});

test('[ERRLOG-3] log de fala ([Speech]) nunca é guardado', () => {
  const t = carregar();
  t.ctx.console.error('[Speech] o senhor tem catarata no olho esquerdo');
  t.flush();
  eq(JSON.stringify(t.store).includes('catarata'), false);
});

test('[ERRLOG-4] mensagem longa é cortada e a lista não passa do limite', () => {
  const t = carregar();
  for (let i = 0; i < t.L.MAX_ENTRADAS + 30; i++) t.ctx.console.error('erro ' + i + ' ' + 'x'.repeat(500));
  t.flush();
  const lista = t.store.shospErrorLog_background;
  eq(lista.length, t.L.MAX_ENTRADAS);
  ok(lista.every(e => e.msg.length <= 161), 'mensagem cortada');
  ok(lista[lista.length - 1].msg.startsWith('erro ' + (t.L.MAX_ENTRADAS + 29)), 'mantém os mais recentes');
});

test('[ERRLOG-5] erro não tratado e promessa rejeitada também entram', () => {
  const t = carregar();
  t.ouvintes.error({ error: new Error('quebrou') });
  t.ouvintes.unhandledrejection({ reason: new Error('rejeitou') });
  t.flush();
  const tipos = t.store.shospErrorLog_background.map(e => e.tipo).join(',');
  eq(tipos, 'erro,promessa');
});

test('[ERRLOG-6] sem chrome.storage o registro não lança e o console.error segue funcionando', () => {
  const t = carregar({ semChrome: true });
  t.ctx.console.error('algo', new Error('x'));
  t.flush();
  eq(t.consoleErros.length, 1);
});

test('[ERRLOG-7] a peça é reconhecida: painel e content script', () => {
  const p = carregar({ document: true, location: { protocol: 'chrome-extension:', pathname: '/sidepanel.html' } });
  p.ctx.console.error('erro painel'); p.flush();
  ok(p.store.shospErrorLog_painel, 'painel');
  const c = carregar({ document: true, location: { protocol: 'https:', pathname: '/prontuario' } });
  c.ctx.console.error('erro content'); c.flush();
  ok(c.store.shospErrorLog_content, 'content');
});

test('[ERRLOG-8] exportação agendada às 11h50 e 16h50 baixa o arquivo fixo, sobrescrevendo, sem perguntar', () => {
  const t = carregar();
  t.ctx.console.error('erro para exportar'); t.flush();
  t.L.agendarExportacao();
  const nomes = Object.keys(t.alarmes).sort();
  eq(nomes.length, 2);
  for (const n of nomes) {
    const d = new Date(t.alarmes[n].when);
    ok((d.getHours() === 11 || d.getHours() === 16) && d.getMinutes() === 50, 'horário ' + d);
    eq(t.alarmes[n].periodInMinutes, 1440);
  }
  t.ouvintes.alarm({ name: nomes[0] });
  eq(t.downloads.length, 1);
  const dl = t.downloads[0];
  eq(dl.filename, 'shosp-log/erros-extensao.json');
  eq(dl.conflictAction, 'overwrite');
  eq(dl.saveAs, false);
  const json = JSON.parse(decodeURIComponent(dl.url.split(',').slice(1).join(',')));
  eq(json.versao, '9.9.9');
  eq(json.total, 1);
  ok(json.erros[0].msg.includes('erro para exportar'));
});

test('[ERRLOG-9] alarme de outra coisa não exporta; alarme já existente não é recriado', () => {
  const t = carregar();
  t.alarmes['shosp-exporta-erros-11h50'] = { when: 1, periodInMinutes: 1440 };
  t.L.agendarExportacao();
  eq(t.alarmes['shosp-exporta-erros-11h50'].when, 1);
  t.ouvintes.alarm({ name: 'outro' });
  eq(t.downloads.length, 0);
});

test('[ERRLOG-12] ao recarregar a extensão o arquivo é salvo na hora (teste sem esperar 11h50)', () => {
  const t = carregar();
  t.L.agendarExportacao();
  ok(typeof t.ouvintes.installed === 'function', 'escuta onInstalled');
  t.ouvintes.installed({ reason: 'update' });
  t.flush();
  eq(t.downloads.length, 1);
  eq(t.downloads[0].filename, 'shosp-log/erros-extensao.json');
});

test('[ERRLOG-10] proximoHorario: antes do horário é hoje, depois é amanhã', () => {
  const t = carregar();
  const manha = new Date(2026, 11, 17, 9, 0).getTime();
  eq(new Date(t.L.proximoHorario(manha, 11, 50)).getDate(), 17);
  const tarde = new Date(2026, 11, 17, 12, 0).getTime();
  eq(new Date(t.L.proximoHorario(tarde, 11, 50)).getDate(), 18);
});

test('[ERRLOG-11] o registro está ligado nas três peças e o manifesto tem as permissões', () => {
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  ok(man.permissions.includes('alarms'), 'alarms');
  ok(man.permissions.includes('downloads'), 'downloads');
  const js = man.content_scripts[0].js;
  ok(js.indexOf('src/error-log.js') === 0 && js.includes('src/content.js'), 'content script carrega o registro antes');
  const bg = fs.readFileSync(path.join(ROOT, 'src', 'background.js'), 'utf8');
  ok(/import '\.\/error-log\.js';/.test(bg), 'background importa');
  ok(/agendarExportacao\(\)/.test(bg), 'background agenda');
  ok(/files: \['src\/error-log\.js', 'src\/content\.js'\]/.test(bg), 're-injeção leva o registro');
  const html = fs.readFileSync(path.join(ROOT, 'sidepanel.html'), 'utf8');
  const iReg = html.indexOf('src="src/error-log.js"');
  ok(iReg > 0 && iReg < html.indexOf('<script src="config/clinical-triggers.js"'), 'painel carrega o registro primeiro');
});

console.log(`\n${pass} passaram, ${fail} falharam`);
if (fail) process.exit(1);
