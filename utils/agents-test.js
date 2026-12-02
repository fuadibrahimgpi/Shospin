/**
 * Teste dos subagentes da conduta. Execute com: node utils/agents-test.js
 * Roda sem IA: valida o contrato, o léxico e o agente de medicamentos sobre o
 * corpus em utils/corpus/medicamentos.json.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Contrato = require('../src/agents/agent-contract.js');
const Lexico = require('../config/medicamentos-lexico.js');
const Med = require('../src/agents/medicamentos-agent.js');
const corpus = JSON.parse(fs.readFileSync(path.join(__dirname, 'corpus', 'medicamentos.json'), 'utf8'));

let ok = 0, falhas = 0;
function t(nome, cond, extra) {
  if (cond) { ok++; console.log(`✅  [${nome}]`); }
  else { falhas++; console.log(`❌  [${nome}]${extra ? ' ' + extra : ''}`); }
}

// Contrato
t('CONTRATO-1', Contrato.conferirAgente(Med).length === 0, Contrato.conferirAgente(Med).join(','));
t('CONTRATO-2', Contrato.conferirAgente({ nome: 'x', campo: 'foo' }).length >= 4);
t('CONTRATO-3', Contrato.verificarEvidencia([{ evidencia: '' }], 'qualquer fala').descartados.length === 1);

// Léxico: ids únicos e regex válidos; nenhum nome vazio
const ids = Lexico.MEDICAMENTOS_LEXICO.map(e => e.id);
t('LEXICO-1', new Set(ids).size === ids.length, 'ids repetidos');
t('LEXICO-2', Lexico.MEDICAMENTOS_LEXICO.every(e => e.nomes.length && e.principio && e.classe));
t('LEXICO-3', Lexico.encontrarMedicamentos('Vigadexa de manhã').length === 1, 'Vigadexa não pode virar também dexametasona');
t('LEXICO-4', Lexico.encontrarMedicamentos('trometolou')[0]?.id === 'cetorolaco');
t('LEXICO-5', Lexico.encontrarMedicamentos('Lágrima artificial e Xalatan').map(a => a.id).join() === 'lubrificante,latanoprosta');
const _nome = txt => { const a = Lexico.encontrarMedicamentos(txt)[0]; return a && Lexico.nomeRegistrado(a); };
t('LEXICO-6', _nome('Vigadexa') === 'Moxifloxacino + dexametasona (Vigadexa)', _nome('Vigadexa'));
t('LEXICO-7', _nome('dorzolamida') === 'Dorzolamida', 'princípio dito sozinho não ganha marca');
t('LEXICO-8', _nome('Systane') === 'Lubrificante ocular (Systane)' && _nome('hialuronato') === 'Hialuronato' && _nome('lubrificante') === 'Carmelose sódica ou hialuronato de sódio' && _nome('lubrificantes') === Lexico.LUBRIFICANTE_PADRAO, 'só "lubrificante(s)" dito vira o registro padrão; marca e princípio ditos vencem');
t('LEXICO-8b', _nome('lagrima artificial') === 'Lubrificante ocular', '"lágrima artificial" não é a palavra "lubrificante": segue como classe');
t('LEXICO-9', _nome('trometolou') === 'Cetorolaco' && _nome('tobra-dexa') === 'Tobramicina + dexametasona', 'variante de ASR não vira marca');
t('LEXICO-10', Lexico.MEDICAMENTOS_LEXICO.every(e => (e.marcas || []).every(m => e.nomes.some(n => Lexico.normalizarLexico(n).replace(/ /g, '') === Lexico.normalizarLexico(m).replace(/ /g, '')))), 'marca fora de nomes nunca casaria');

// Detecção
for (const [i, d] of corpus.deteccao.entries()) {
  t(`DETECTAR-${i + 1}`, Med.detectar(d.fala) === d.detectar, d.fala);
}

// Casos do corpus
for (const c of corpus.casos) {
  const r = Med.validar(c.modelo, c.fala);
  const f = Med.formatar(r.aceitos);
  const e = c.esperado;
  t(`MED-${c.id}`,
    r.aceitos.length === e.aceitos && r.descartados.length === e.descartados &&
    f.tratamento === e.tratamento &&
    (e.avisos == null || r.avisos.length === e.avisos) &&
    (e.suspensos == null || JSON.stringify(f.suspensos) === JSON.stringify(e.suspensos)),
    JSON.stringify({ aceitos: r.aceitos.length, descartados: r.descartados.length, tratamento: f.tratamento, avisos: r.avisos, suspensos: f.suspensos }));
}


// Modo sombra no DecisionEngine: só registra, nunca altera o tratamento. O que o Guard 2g
// já resolve (UM remédio nomeado + linha de classe/genérico) é promovido de verdade e a
// sombra se cala; a sombra segue valendo para o que o guard não cobre (2+ remédios).
const DecisionEngine = require('../src/DecisionEngine.js');
function sombra(fala, tratamento) {
  const raw = { dados: { tratamento }, tipo_consulta: 'retorno' };
  const d = DecisionEngine.buildDecision(raw, { transcribedText: fala });
  return { log: d.guardsApplied.filter(g => g.startsWith('[sombra:medicamentos]')), trat: d.clonedAIResponse.dados.tratamento };
}
const s1 = sombra('Vou passar o Xalatan à noite e o Tobrex de dia.', 'Medicação ocular prescrita');
t('SOMBRA-1', s1.log.length === 1 && s1.trat === 'Medicação ocular prescrita', JSON.stringify(s1));
const s1b = sombra('Vou passar o Xalatan à noite.', 'Medicação ocular prescrita à noite');
t('SOMBRA-1b', s1b.log.length === 0 && s1b.trat === 'Latanoprosta (Xalatan) à noite', 'Guard 2g promove o genérico: ' + JSON.stringify(s1b));
const s2 = sombra('Vou passar o Xalatan à noite.', 'Latanoprosta à noite');
t('SOMBRA-2', s2.log.length === 0, JSON.stringify(s2));
const s3 = sombra('Exame normal, volta em um ano.', null);
t('SOMBRA-3', s3.log.length === 0);

// Auto-feedback de medicações (captura + fila de revisão)
const Fb = require('../src/agents/medicamentos-feedback.js');
const sus = (f, t) => Fb.encontrarSuspeitas(f, t).map(x => x.termo).join();
t('FEEDBACK-1', sus('Vou passar o colírio Zirgan duas vezes ao dia', 'Medicação ocular prescrita') === 'zirgan');
t('FEEDBACK-2', sus('Vou passar um colírio de trometolou três vezes ao dia', null) === '', 'variante de ASR já conhecida não é suspeita');
t('FEEDBACK-3', sus('Usa o Xalatan à noite', 'Latanoprosta (Xalatan)') === '', 'remédio do léxico não é suspeito');
t('FEEDBACK-4', sus('Faz compressa morna e passa um colírio para pressão', null) === '', 'classe/finalidade não é nome de remédio');
t('FEEDBACK-5', sus('Vou receitar o Eylid de manhã', null) === 'eylid');
t('FEEDBACK-6', Fb.encontrarSuspeitas('Pode usar o Lacrimax quando precisar', 'Medicação ocular prescrita')[0].genericoNoTratamento === true);
let fila = Fb.adicionarNaFila([], Fb.encontrarSuspeitas('passa o colírio Zirgan', null));
fila = Fb.adicionarNaFila(fila, Fb.encontrarSuspeitas('de novo o colírio zirgan', null));
t('FEEDBACK-7', fila.length === 1 && fila[0].ocorrencias === 2, JSON.stringify(fila));
t('FEEDBACK-8', Fb.adicionarNaFila(Array.from({ length: 100 }, (_, i) => ({ id: 'x' + i, termo: 'termo' + i })), [{ termo: 'novo' }]).length === Fb.MAX_FILA);
const rV = Fb.resolver(fila, fila[0].id, { acao: 'variante', alvoId: 'ciclosporina' });
t('FEEDBACK-9', !rV.erro && rV.fila.length === 0 && rV.aprovado.alvoId === 'ciclosporina');
t('FEEDBACK-10', !!Fb.resolver(fila, fila[0].id, { acao: 'variante', alvoId: 'inexistente' }).erro && !!Fb.resolver(fila, fila[0].id, { acao: 'novo', principio: '', classe: 'antiviral' }).erro && !!Fb.resolver(fila, fila[0].id, { acao: 'novo', principio: 'Ganciclovir', classe: 'xx' }).erro);
const rN = Fb.resolver(fila, fila[0].id, { acao: 'novo', principio: 'Ganciclovir', classe: 'antiviral', marca: 'Zirgan' });
const rR = Fb.resolver(fila, fila[0].id, { acao: 'ruido' });
t('FEEDBACK-11', rR.aprovado === null && rR.fila.length === 0);
const exp = Fb.montarExportacao([rV.aprovado, rN.aprovado]);
t('FEEDBACK-12', exp.variantes.length === 1 && exp.novos.length === 1 && exp.novos[0].marca === 'Zirgan' && exp.versao === 1, JSON.stringify(exp));

// 1ª revisão da fila (2026-11-13): 52 entradas, nenhuma era remédio. Fala comum que
// caía nos gatilhos não pode mais virar suspeita.
const RUIDO_FILA = [
  'toda vez que eu tomar banho lavar o rosto',
  'um lubrificante você pode pingar direto sem dó',
  'tanto faz qual pingar primeiro, só não pode pingar junto',
  'espera 15 minutos para pingar o próximo senão eles não funcionam',
  'tem que usar o tempo todo ou usar para trabalhar',
  'quando for usar o computador outra coisa que faz muita diferença',
  'a senhora continua usando colírio do jeito que a senhora usa',
  'tem vários jeitos: remédio, cirurgia, laser',
  'tem usado algum remédio de canto? diabetes não tem',
  'eu vou te passar um negócio para você fazer à noite',
  'a noite pode usar o vidro inteiro',
  'a compressa é só manter a limpeza',
  'isso aí não precisa trocar geralmente depois que faz a cirurgia',
  'no restaurante tem os recomendados Michelin',
  'quem mexe com leilão usa cheque como título',
  'se a pressão manter assim está excelente',
];
const ruidoAchado = RUIDO_FILA.map(f => [f, sus(f, null)]).filter(([, s]) => s);
t('FEEDBACK-13', ruidoAchado.length === 0, 'fala comum virou suspeita: ' + JSON.stringify(ruidoAchado));
// "matoprosta" (o exemplo original) virou variante de voz do léxico em 2026-12-02; o exemplo agora é "travoposta".
const sMato = Fb.encontrarSuspeitas('é só um colírio havia travoposta, ele é só à noite', null);
t('FEEDBACK-14', sMato.length === 1 && sMato[0].termo === 'travoposta' && sMato[0].parecidoComId === 'travoprosta',
  'nome do léxico deformado pela voz vira suspeita, com o remédio parecido: ' + JSON.stringify(sMato));
t('FEEDBACK-15', sus('Pode usar o colírio Lacrifresh à noite', null) === 'lacrifresh' && sus('usa o Lacrifresh', null) === '',
  'verbo sem fala de remédio por perto não basta; "colírio X" basta');
t('FEEDBACK-16', sus('tem usado algum remédio chamado Zirgan?', null) === 'zirgan' && sus('usou algum remédio Zirgan', null) === '',
  '"remédio" só vale como gatilho com "chamado"');
const filaVelha = [
  { id: 'a', termo: 'banho', trecho: 'toda vez que eu tomar banho lavar o rosto', ocorrencias: 7, origem: 'auto', ts: 1 },
  { id: 'b', termo: 'havia', trecho: 'que um colirio havia travoposta ele e so a', ocorrencias: 1, origem: 'auto', ts: 2 },
  { id: 'c', termo: 'lacrimaxx', trecho: '', ocorrencias: 1, origem: 'manual', ts: 3 },
];
const refilt = Fb.refiltrarFila(filaVelha);
t('FEEDBACK-17', refilt.length === 2 && refilt[0].termo === 'travoposta' && refilt[0].parecidoCom === 'Travoprosta' && refilt[1].origem === 'manual',
  'refiltrar tira o ruído, troca "havia" pela suspeita real e preserva o manual: ' + JSON.stringify(refilt));

// Recheck da injeção — fidelidade enviado × prontuário (camada 1)
const Recheck = require('../src/agents/recheck-agent.js');
const enviadoAten = Recheck.montarEnviado({ audio: {
  tipo: 'primeira_consulta', hda: 'Paciente refere dor ocular há 3 dias.',
  medicacoes_em_uso: null, antecedentes_oftalmologicos: null, alteracoes_sistemicas: null, antecedentes_familiares: null,
  conduta: 'Retorno em 30 dias.', tratamento: null } });
t('RECHECK-1', enviadoAten.length === 2 && enviadoAten[0].label === 'Atendimento' && enviadoAten[1].label === 'Conduta',
  JSON.stringify(enviadoAten.map(i => i.label)));

const r1 = Recheck.conferirFidelidade(enviadoAten, {
  Atendimento: 'Paciente refere dor ocular há 3 dias.',
  Conduta: 'Retorno em 30 dias.' });
t('RECHECK-2', r1.divergencias.length === 0 && r1.conferidos === 2, JSON.stringify(r1));

// Truncamento: o SHOSP gravou só o começo da frase
const r2 = Recheck.conferirFidelidade(enviadoAten, { Atendimento: 'Paciente refere dor ocular', Conduta: 'Retorno em 30 dias.' });
t('RECHECK-3', r2.divergencias.length === 1 && r2.divergencias[0].label === 'Atendimento', JSON.stringify(r2.divergencias));

// Texto que não foi enviado aparece no prontuário (alteração/alucinação na injeção) — o enviado precisa estar lá
const r3 = Recheck.conferirFidelidade([{ label: 'Conduta', texto: 'Retorno em 30 dias.' }], { Conduta: 'Solicitar OCT de nervo óptico' });
t('RECHECK-4', r3.divergencias.length === 1, JSON.stringify(r3));

// Rótulo ausente do readback (aba não estava no DOM) é não-verificável, não divergência
const r4 = Recheck.conferirFidelidade(enviadoAten, { Conduta: 'Retorno em 30 dias.' });
t('RECHECK-5', r4.naoVerificaveis.join() === 'Atendimento' && r4.divergencias.length === 0, JSON.stringify(r4));

// Fonte de save vazia: divergência com motivo próprio
const r5 = Recheck.conferirFidelidade([{ label: 'Biomicroscopia', texto: 'Córnea transparente' }], { Biomicroscopia: '' });
t('RECHECK-6', r5.divergencias.length === 1 && r5.divergencias[0].motivo === 'fonte de save vazia', JSON.stringify(r5));

// Prontuário já tinha texto antes: a linha enviada só precisa estar contida
const r6 = Recheck.conferirFidelidade([{ label: 'Conduta', texto: 'Retorno em 30 dias.' }], { Conduta: 'Texto antigo do médico.\nRetorno em 30 dias.' });
t('RECHECK-7', r6.divergencias.length === 0, JSON.stringify(r6));

// Froala muda pontuação e acento no innerText: não pode gerar divergência falsa
const r7 = Recheck.conferirFidelidade([{ label: 'Conduta', texto: 'Sem alteração de pressão; ocular.' }], { Conduta: 'sem alteracao de pressao ocular' });
t('RECHECK-8', r7.divergencias.length === 0, JSON.stringify(r7));

// Biomicroscopia multilinha: uma linha alterada basta para divergir
const r8 = Recheck.conferirFidelidade([{ label: 'Biomicroscopia', texto: 'Córnea transparente\nCâmara anterior profunda' }], { Biomicroscopia: 'Córnea transparente\nCâmara anterior rasa' });
t('RECHECK-9', r8.divergencias.length === 1 && r8.divergencias[0].linha === 'Câmara anterior profunda', JSON.stringify(r8));

// Diagnóstico [Med] (só log): mostra fala × modelo × final e NUNCA altera o dado
function diag(fala, dados, tipo) {
  const raw = { dados, tipo_consulta: tipo || 'retorno' };
  const antes = JSON.stringify(raw);
  const d = DecisionEngine.buildDecision(raw, { transcribedText: fala });
  return { texto: d.diagMedicacao, intacto: JSON.stringify(raw) === antes, final: d.clonedAIResponse.dados };
}
const dg1 = diag('Eu estou usando o colírio só para hidratar. Continua caprichando a lubrificação e toma ômega 3.',
  { medicacoes_em_uso: 'Colírio lubrificante', tratamento: null });
t('DIAG-1', /^\[Med\] fala:/.test(dg1.texto) && /generico=\[.*colirio so para hidratar/.test(dg1.texto) && /lubrific/.test(dg1.texto) && /omega/.test(dg1.texto), dg1.texto);
// "continua" + colírio em uso: o Guard 2e preenche o tratamento; o [Med] tem que MOSTRAR a mudança
t('DIAG-2', /trat=∅ → "Colírio lubrificante"/.test(dg1.texto) && /Guard 2e/.test(dg1.texto), dg1.texto);
const dg1b = diag('Eu estou usando o colírio só para hidratar. Toma ômega 3.', { medicacoes_em_uso: 'Colírio lubrificante', tratamento: null });
t('DIAG-3', /ATENÇÃO: trat vazio/.test(dg1b.texto), 'tratamento vazio + palavra de medicação deve avisar o placeholder: ' + dg1b.texto);
t('DIAG-3b', dg1b.intacto && dg1b.final.tratamento === null, 'o diagnóstico não pode alterar nada');
const dg2 = diag('Vou passar o Xalatan à noite e o Tobrex de dia.', { medicacoes_em_uso: 'Nega uso de medicações oculares', tratamento: 'Medicação ocular prescrita' });
t('DIAG-4', /ALERTA: fala cita Latanoprosta/.test(dg2.texto), dg2.texto);
const dg2b = diag('Vou passar o Xalatan à noite.', { medicacoes_em_uso: 'Nega uso de medicações oculares', tratamento: 'Medicação ocular prescrita' });
t('DIAG-4b', /→ "Latanoprosta \(Xalatan\)"/.test(dg2b.texto) && !/ALERTA/.test(dg2b.texto), dg2b.texto);
const dg3 = diag('Vou passar o Xalatan à noite.', { medicacoes_em_uso: 'Nega uso de medicações oculares', tratamento: 'Latanoprosta (Xalatan) à noite' });
t('DIAG-5', !/ALERTA/.test(dg3.texto) && !/ATENÇÃO/.test(dg3.texto), dg3.texto);
const dg4 = diag('Suspende o Xalatan e começa Timoptol.', { conduta: 'Suspender Xalatan', tratamento: 'Timolol' });
t('DIAG-6', /conduta-suspensao="Suspender Xalatan"/.test(dg4.texto), dg4.texto);
const dg5 = diag('Tudo normal, volta em um ano.', { tratamento: null });
t('DIAG-7', !/ALERTA|ATENÇÃO/.test(dg5.texto), 'sem medicação na fala não há alerta: ' + dg5.texto);
t('DIAG-8', DecisionEngine.buildDecision({ dados: null }, { transcribedText: 'colírio' }).diagMedicacao === null, 'dados nulos não quebra');
const dg7 = DecisionEngine.buildDecision({ dados: { tratamento: 'Xalatan', medicacoes_em_uso: 'Xalatan' }, tipo_consulta: 'retorno' }, { transcribedText: 'mantém o Xalatan' });
t('DIAG-9', /em_uso="Xalatan"/.test(dg7.diagMedicacao) && !/ → /.test(dg7.diagMedicacao.split('\n')[1]), 'campo igual não mostra seta: ' + dg7.diagMedicacao);

console.log(`\n  Total: ${ok + falhas}  |  ✅ ${ok}  |  ❌ ${falhas}`);
process.exit(falhas ? 1 : 0);
