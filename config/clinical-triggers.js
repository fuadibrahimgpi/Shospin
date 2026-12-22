/**
 * CLINICAL TRIGGERS v6 — Fonte autoritativa de gatilhos clínicos
 * ============================================================================
 * Carregado ANTES de todos os outros módulos (primeiro <script> no HTML).
 *
 * Este arquivo centraliza:
 *   - normalizeText() — usada por hooks, runner, GeminiInterviewAgent e DecisionEngine
 *   - Todos os arrays de comandos de voz (STOP, DILATACAO, EXAMES_NORMAIS, etc.)
 *   - Namespace ClinicalTriggers para consumo externo (Node/test/geminiService)
 *
 * NÃO duplicar estas listas em sidepanel-constants.js nem em geminiService.js.
 * Para adicionar um gatilho novo: editar apenas este arquivo.
 */
'use strict';

// ============================================================================
// NORMALIZAÇÃO DE TEXTO
// ============================================================================
// Definida aqui (e não em constants.js) porque geminiService.js precisa dela
// antes de constants.js ser carregado.

function normalizeText(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')  // remove diacríticos
    .replace(/\bpra\b/g, 'para')  // contração PT-BR: "pra" → "para"
    .replace(/\bblefalit(e|es)\b/g, 'blefarit$1')  // erro de voz (log 2026-12-11: "controle do tratamento de blefalite")
    .replace(/\s+/g, ' ')
    .trim();
}

// ============================================================================
// STOP_COMMANDS — encerramento de consulta (prioridade 99)
// ============================================================================
// O match é por substring (includes), portanto NÃO adicionar frases que já
// contenham outra frase da lista — a forma mais curta cobre as variantes.
// Frases curtas/ambíguas (despedidas genéricas) ficam em STOP_COMMANDS_CURTOS.

const STOP_COMMANDS = [
  // "ajudar" SEMPRE com "mais": as formas curtas ('algo que eu possa ajudar',
  // 'posso ajudar em alguma coisa') aparecem no meio de explicações de conduta
  // e paravam a gravação cedo — removidas na revisão 2026-07-16.
  'algo mais que eu possa ajudar',
  'algo mais que eu posso ajudar',
  'mais alguma coisa que eu possa ajudar',
  'mais alguma coisa que eu posso ajudar',
  'alguma coisa mais que eu possa ajudar',
  'alguma coisa mais que eu posso ajudar',
  'posso ajudar em mais alguma coisa',
  'posso te ajudar em mais alguma coisa',
  'posso ajudar em alguma coisa mais',
  'posso ajudar em algo mais',
  'pode ir na recepcao',
  'pode buscar na recepcao',
  'pode pegar na recepcao',
  'pode ir la na recepcao',
  'pode ir ate a recepcao',
  'ate a proxima consulta',
  'ate o proximo retorno',
  'nos vemos em breve',
  // Preferências do médico (2026-07-15): variantes com "me liga"/"pode ligar"
  // removidas (não fazem parte do fraseado dele) e perguntas abertas tipo
  // "alguma pergunta alguma duvida"/"ficou alguma duvida" removidas — caso
  // real 2026-07-15: médico disse "alguma pergunta alguma duvida" e continuou
  // a consulta por ~2 minutos (teria cortado o final da gravação).
  'qualquer duvida me procura',
  'alguma duvida me procura',
  'alguma duvida pode me chamar',
  'alguma duvida me chama',
  'pode se retirar',
  'pode ir embora',
  'obrigado pela consulta',
  'entregar na recepcao',
  'entrega na recepcao',
  'entregar isso na recepcao',
  'entrega isso na recepcao',
  'pode ir para a recepcao',
  'vai la para a recepcao',
  'vai para a recepcao',
  'vai ate a recepcao',
  'pode ir la ate a recepcao',
  'passa na recepcao',
  'passe na recepcao',
  'pode passar na recepcao',
  // BALCÃO — fraseado recorrente do médico para encerrar mandando o paciente
  // ao balcão (2026-07-15). Espelha as variantes de "recepcao".
  // "passe" (imperativo formal) — caso real 2026-07-16: médico disse "passe no
  // balcão" e a lista só tinha 'passa'/'passar'.
  'passar no balcao',
  'passa no balcao',
  'passe no balcao',
  'passar la no balcao',
  'passa la no balcao',
  'passe la no balcao',
  'passa ai no balcao',
  'passe ai no balcao',
  'pode ir no balcao',
  'pode ir la no balcao',
  'pode ir ate o balcao',
  'pode ir para o balcao',
  'vai la no balcao',
  'vai ate o balcao',
  'vai para o balcao',
  'entregar no balcao',
  'entrega no balcao',
  'entregar isso no balcao',
  'entrega isso no balcao',
  'buscar no balcao',
  'busca no balcao',
  'pegar no balcao',
  'pega no balcao',
  'pega la no balcao',
  // pagamento no balcão também é encerramento
  'pagar no balcao',
  'paga no balcao',
  'paga la no balcao',
  'pegar a receita na recepcao',
  'pode pegar la na recepcao',
  // ⚠️ Frases que também são DITADO DE CONDUTA ('retorno em um ano', 'pode
  // trocar os oculos', 'volta se piorar'...) NÃO entram nesta lista forte —
  // elas param a gravação no meio da consulta porque o próprio texto satisfaz
  // o gate de captura. Ficam em STOP_COMMANDS_ANCORADOS (só casam no fim da
  // fala, com cancelamento). Revisão 2026-07-16.
  'ate o proximo ano',
  'ate ano que vem',
  'nos vemos ano que vem',
  'ate daqui a um ano',
  'ate daqui a seis meses',
  'ate daqui a tres meses',
  'a gente se ve depois',
  'nos vemos depois',
  'ate a proxima vez',
  'qualquer coisa estamos ai',
  'qualquer coisa estamos aqui',
  'qualquer coisa pode chamar',
  'pode ir na farmacia',
  'vai la na farmacia',
  'pode ir la na farmacia',
  'pode ir ate a farmacia',
  'bom viagem',
  'boa viagem',
];

// ============================================================================
// STOP_COMMANDS_CURTOS — despedidas curtas/ambíguas (match só no FIM da fala)
// ============================================================================
// Estas frases aparecem com frequência NO MEIO da consulta ("tá bom, então
// vamos medir a pressão", paciente contando uma conversa com "tchau"...).
// Por isso o hook que as consome usa endAnchored: só casam quando estão no
// final do texto atual, e o stop agendado é CANCELADO se a fala continuar.

const STOP_COMMANDS_CURTOS = [
  'tudo bom entao',
  'tudo certo entao',
  'ta bom entao',
  'foi um prazer',
  'ate mais',
  'ate logo',
  'tchau',
];

// ============================================================================
// STOP_COMMANDS_ANCORADOS — encerramentos que também são ditado de conduta
// ============================================================================
// Frases legítimas de despedida que TAMBÉM aparecem no meio da consulta como
// ditado de conduta ("retorno em seis meses", "pode trocar os oculos") ou
// entrega de documento ("declaracao de comparecimento"). Na lista forte elas
// paravam a gravação NO MEIO da consulta: o próprio texto satisfaz o gate de
// captura (são marcadores de conduta/conduta refrativa), então o stop
// disparava em 500ms sem cancelamento. O hook que as consome usa endAnchored:
// só casam no FIM da fala atual, e o stop agendado é CANCELADO se a fala
// continuar (mesma mecânica dos STOP curtos). Revisão 2026-07-16.

const STOP_COMMANDS_ANCORADOS = [
  // óculos / receita (conduta refrativa — o próprio texto satisfaz o gate)
  'pode fazer os oculos',
  'pode comprar os oculos',
  'pode trocar os oculos',
  'vai fazer os oculos',
  'pode ir pegar a receita',
  'pode pegar a receita',
  // retorno programado (marcador de conduta)
  'retorno ano que vem',
  'retorno no proximo ano',
  'retorno daqui a um ano',
  'retorno em um ano',
  'retorno em 1 ano',
  'retorno em seis meses',
  'retorno daqui a seis meses',
  'retorno em tres meses',
  'volte no ano que vem',
  'volte daqui a um ano',
  'volte em um ano',
  'volte em seis meses',
  'volte daqui a seis meses',
  'volte em tres meses',
  // retorno condicional
  'volta aqui se nao melhorar',
  'volta aqui se piorar',
  'volta se nao melhorar',
  'volta se piorar',
  'pode voltar se nao melhorar',
  'pode voltar se piorar',
  'volta aqui se necessario',
  'volta se necessario',
  // documento de fim de consulta — caso real 2026-07-16: "declaração de
  // comparecimento" foi a última fala inteligível transcrita antes de o STT
  // morrer e engolir as despedidas
  'declaracao de comparecimento',
  'atestado de comparecimento',
];

// ============================================================================
// STOP_FORCAR_COMMANDS — encerramento explícito que IGNORA o gate de captura
// ============================================================================
// Válvula de escape por voz: se o gate bloquear indevidamente (conduta ditada
// com fraseado que os marcadores não cobrem — caso real 2026-07-03), o médico
// diz um destes comandos e a gravação encerra SEM verificar conduta/tratamento.
// São ordens diretas à extensão, nunca ditas pelo paciente ou em explicação.

const STOP_FORCAR_COMMANDS = [
  'pode encerrar a consulta',
  'encerrar a consulta',
  'encerrar consulta',
  'finalizar a consulta',
  'finalizar consulta',
  // declarações de fim ditas à extensão — caso real 2026-07-07: médico disse
  // "consulta encerrado ... fim da consulta" e nada casou (só "encerrar
  // consulta" parou); cobrir variantes de gênero (STT erra concordância)
  'consulta finalizada',
  'consulta finalizado',
  'consulta encerrada',
  'consulta encerrado',
  'fim da consulta',
  'fim de consulta',
  'pode encerrar a gravacao',
  'encerrar a gravacao',
  'encerrar gravacao',
  'pode parar a gravacao',
  'parar a gravacao',
  'parar gravacao',
];

// ============================================================================
// STOP_SAUDACAO_COMMANDS — saudações usadas como despedida ("tá ok, bom dia")
// ============================================================================
// "bom dia"/"boa tarde"/"boa noite" também ABREM a consulta. O hook que as
// consome usa dupla proteção: endAnchored (só no fim da fala, cancelável se a
// fala continuar) E minSessionMs (ignoradas nos primeiros minutos da gravação,
// quando são saudação de abertura, não despedida).
// Caso real (log 2026-06-12): médico encerrou com "tá ok, bom dia" e nenhum
// gatilho disparou — a gravação precisou ser parada manualmente.

const STOP_SAUDACAO_COMMANDS = [
  'bom dia',
  'boa tarde',
  'boa noite',
];

// ============================================================================
// CONTINUAÇÃO DE DESPEDIDA — prorroga (em vez de cancelar) stops ancorados
// ============================================================================
// Caso real 2026-07-17: a despedida veio em cadeia — "ta bom entao" (agendou o
// stop) seguido de "ate daqui a pouquinho obrigada". A mecânica endAnchored
// cancelou o stop porque "a fala continuou", mas a continuação era a própria
// despedida; como o trecho final não é gatilho, nada re-disparou e o médico
// precisou do "consulta encerrada" forçado. Não adianta mapear cada cauda de
// despedida como gatilho novo (variam infinitamente) — em vez disso, quando a
// fala continua após uma despedida ancorada, o runner verifica se a
// continuação é composta APENAS destas palavras: se for, o timer de silêncio é
// prorrogado; se houver qualquer palavra fora da lista (conteúdo clínico), o
// stop é cancelado como antes.

const DESPEDIDA_CONTINUACAO_WORDS = new Set([
  // conectivos e muletas curtas
  'a', 'o', 'e', 'um', 'uma', 'de', 'do', 'da', 'no', 'na', 'em',
  'pra', 'para', 'com', 'se', 'que', 'ne', 'viu', 'hein', 'entao',
  'ta', 'tao', 'ai', 'la', 'ok', 'beleza', 'certo', 'tudo', 'bem',
  // vocabulário de despedida
  'ate', 'logo', 'mais', 'breve', 'depois', 'amanha', 'daqui',
  'pouquinho', 'pouco', 'tchau', 'obrigado', 'obrigada', 'brigado',
  'brigada', 'valeu', 'prazer', 'foi', 'bom', 'boa', 'dia', 'tarde',
  'noite', 'semana', 'fim', 'sorte', 'viagem', 'cuida', 'cuide',
  'deus', 'vai', 'fica', 'tranquilo', 'tranquila', 'abraco', 'gente',
  'nos', 'vemos', 've', 'proxima', 'consulta', 'retorno', 'ano', 'vem',
]);

/**
 * true se o trecho dito APÓS uma despedida ancorada é continuação da própria
 * despedida ("ate daqui a pouquinho obrigada") e não conteúdo clínico novo.
 * Toda palavra precisa estar no vocabulário; limite de 12 palavras evita
 * prorrogação indefinida. Auto-corretivo: se a cauda crescer com qualquer
 * palavra clínica em eventos seguintes, o cancelamento normal acontece.
 *
 * @param {string} tail - texto normalizado após o fim do comando de despedida
 * @returns {boolean}
 */
function isContinuacaoDespedida(tail) {
  const words = tail.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  if (words.length > 12) return false;
  return words.every(w => DESPEDIDA_CONTINUACAO_WORDS.has(w));
}

// ============================================================================
// DILATACAO_COMMANDS — pausa para dilatar pupila (prioridade 50)
// ============================================================================

// O match é por substring (includes) — manter apenas a forma MÍNIMA de cada
// frase; variantes com prefixo ("vou pedir para...", "pode...") já são
// cobertas pela forma curta e não devem ser re-adicionadas.

const DILATACAO_COMMANDS = [
  'esperar la fora',
  'aguardar la fora',
  'espera la fora',
  'aguarda la fora',
  'esperar um pouco la fora',
  'espera um pouco la fora',
  'aguarda um pouco la fora',
  'aguardar um pouco la fora',
  'esperar ali fora',
  'espera ali fora',
  'aguarda ali fora',
  'aguardar ali fora',
  'fique la fora',
  'fica la fora',
  'fique ali fora',
  'fica ali fora',
  'senta la fora',
  'senta ali fora',
  'pode sentar la fora',
  'pode sentar ali fora',
  'pode ir la fora esperar',
  'pode ir ali fora esperar',
  'pode ir la fora aguardar',
  'vai la fora esperar',
  'vai la fora aguardar',
  'vai ali fora esperar',
  'vai ali fora aguardar',
  'vai para fora esperar',
  'vai para fora aguardar',
  'pode ir para fora esperar',
  'pode ir para fora aguardar',
  'precisa dilatar',
  'precisamos dilatar',
  'vou dilatar',
  'vai dilatar',
  'tem que dilatar',
  'dar uma dilatada',
  'dilatar o olho',
  'dilatar os olhos',
  'dilata ele',
  'dilata ela',
  'pode dilatar',
  'dilata o olho',
  'dilata os olhos',
  // REMOVIDO 'dilata' isolado: por substring ele casava com QUALQUER "dilata*"
  // em qualquer ponto do transcript (ex: "na última consulta dilatamos"),
  // causando pausa indevida. As variantes específicas acima + os combos cobrem
  // os casos legítimos.
  'colirio para dilatar',
  'colirio dilatador',
  'vou pingar para dilatar',
  // REMOVIDOS por serem genéricos demais e causarem falso positivo quando o médico
  // prescreve colírio de blefarite ou lubrificante:
  //   'vou pingar o colirio', 'vou pingar os colirios', 'pingar o colirio', 'pingar colirio'
  // Manter apenas as formas que combinam explicitamente com dilatação:
  // REMOVIDOS 'pingou o colirio', 'coloquei o colirio', 'ja pinguei':
  // são frases que o PACIENTE diz ao relatar adesão ao colírio prescrito
  // ("coloquei o colírio direitinho todo dia") e que o médico diz ao RETOMAR
  // pós-dilatação — nos dois casos disparavam pausa indevida. A aplicação do
  // dilatador na fase 1 continua coberta por 'ja dilatei', 'vou pingar para
  // dilatar' e pelos combos (tropicamida, pinga+dilata) — e o envio para fora
  // ("espera la fora") quase sempre acompanha a aplicação.
  'ja dilatei',
  'esperando o colirio fazer efeito',
  'esperar o colirio fazer efeito',
  'esperar um pouco para fazer efeito',
  'esperar fazer efeito',
  'enquanto o colirio faz efeito',
  'aguardar o efeito do colirio',
  'esperar o efeito do colirio',
  // Caso real 2026-07-29: o ASR comeu "colírio" ("vou colocar o colírio" virou
  // "vou colher"), derrubando o combo ['colirio','dilatar'] — e nada mais casava
  // "de fazer efeito para dilatar". Estas formas ancoram no par efeito+dilatar,
  // que só ocorre ao anunciar a dilatação, sem depender da palavra "colírio".
  // (Não usar combo ['efeito','dilatar']: 'efeito' solto já foi removido dos
  // combos por falso positivo com "fazer efeito" de qualquer medicamento.)
  // ("pra" já vira "para" no normalizeText — não duplicar a contração aqui.)
  // NÃO adicionar 'efeito e dilatar': casa narração retrospectiva afirmativa
  // ("pinguei, fez efeito e dilatar foi rápido") — testado e rejeitado.
  'efeito para dilatar',
  'pode ir sentar la fora',
  'pode ir sentar ali fora',
  'pode sentar do lado de fora',
  'vai sentar la fora',
  'vai sentar ali fora',
  'senta aqui fora',
  // Variantes coloquiais brasileiras — frequentes em consulta informal
  // ("bora dilata" cobre "bora dilatar" por substring, etc.)
  'bora dilata',
  'deixa eu dilatar',
  'deixa dilatar',
  'vamos dilata',
  'precisa de dilata',
  'tem de dilata',
  'hora de dilata',
  'vou aplicar para dilatar',
  // Variantes para enviar paciente aguardar sem citar "dilatar" explicitamente
  'pode aguardar aqui fora',
  'fica fora aguardando',
  'espera aqui fora',
  'aguarda aqui fora',
  // Imperativo PLURAL — médico falando com acompanhante + paciente (criança):
  // "esperem lá fora", "aguardem aqui fora". As formas no singular não casam
  // o plural por substring ('espera la' exige espaço após "espera").
  'esperem la fora',
  'aguardem la fora',
  'esperem ali fora',
  'aguardem ali fora',
  'esperem aqui fora',
  'aguardem aqui fora',
  'vao la fora esperar',
  'vao la fora aguardar',
  // Infinitivo pessoal PLURAL ("-arem") — caso real 2026-07-29, criança com
  // acompanhante: "vocês vão esperarem lá fora um pouquinho". Nenhuma forma
  // acima casa por substring: 'esperar la fora' exige espaço logo após
  // "esperar" e 'esperem la fora' é o imperativo. Mesmo cenário do bloco
  // imperativo acima, só que noutra conjugação — a dilatação passou em branco.
  'esperarem la fora',
  'aguardarem la fora',
  'ficarem la fora',
  'sentarem la fora',
  'esperarem ali fora',
  'aguardarem ali fora',
  'ficarem ali fora',
  'sentarem ali fora',
  'esperarem aqui fora',
  'aguardarem aqui fora',
  'ficarem aqui fora',
  'sentarem aqui fora',
  // Médico instruindo o ACOMPANHANTE a levar a criança para aguardar
  'leva ele la fora',
  'leva ela la fora',
  'levar ele la fora',
  'levar ela la fora',
  // "fazer a dilatação" — frase natural em PT-BR, muito comum
  'fazer a dilatacao',
  'fazer dilatacao',
  // "vai precisar dilatar"
  'vai precisar dilatar',
  'vou precisar dilatar',
  // REMOVIDO 'ja dilatou': é a frase típica do RETORNO da dilatação ("já
  // dilatou? deixa eu ver o fundo") — re-disparava a pausa na fase 2 e a
  // consulta nunca fechava. A pós-aplicação na fase 1 segue coberta por
  // 'ja dilatei' e pelas frases de envio para fora.
  // "dilatação" como substantivo direto
  'dilatacao do olho',
  'dilatacao dos olhos',
];

// ============================================================================
// DILATACAO_COMBOS — pares de palavras que juntos indicam dilatação
// ============================================================================
// Usados pelo hook runner via hook.combos para detecção por co-ocorrência.
// Ambas as palavras devem estar presentes na mesma fonte de texto.

const DILATACAO_COMBOS = [
  // Apenas combos com palavras específicas de dilatação — "dilatar" e "pupila"
  // são inequívocas. Os combos anteriores com 'pingar', 'efeito' e 'la fora'
  // foram removidos: essas palavras aparecem em contextos não-dilatação
  // (prescrição de colírios, "fazer efeito" de qualquer medicamento, "la fora"
  // referindo-se a outros locais), causando falsos positivos em consultas longas
  // onde o texto acumulado contém "colirio" de prescrição junto com termos genéricos.
  ['colirio', 'dilatar'],
  ['pupila', 'dilatar'],
  // STT misrecognition: "colírio" → "currículo" ("pingar o currículo para dilatar")
  ['curriculo', 'dilatar'],
  // "pinga/aplica o colírio (de/para dilatar)" — cobre frases onde o verbo de
  // aplicação aparece próximo de "dilata*" sem a frase completa estar na lista
  ['pinga', 'dilata'],
  ['aplica', 'dilata'],
  // "colírio de dilatação" / "colírio dilatador" descrito com o substantivo
  ['colirio', 'dilatacao'],
  // STT misrecognition: "dilata" → "de lata" na frase "dilata e passa no aparelho".
  // "lata" + "aparelho" juntos no buffer recente são inequívocos em oftalmologia.
  ['lata', 'aparelho'],
  // "fazer a dilatação" em variação livre (verbo + substantivo sem artigo/preposição)
  ['fazer', 'dilatacao'],
  // REMOVIDO ['pupila','dilata']: por prefixo, "dilata" casa "dilatadA" — e
  // "pupila dilatada" é ACHADO DE EXAME (midríase, retorno da dilatação),
  // não anúncio de pausa. Disparava pausa indevida na fase 2 e em descrição
  // de midríase. A intenção de dilatar segue coberta por ['pupila','dilatar'].
  // tropicamida sendo aplicada — nome do colírio dilatador mais usado em oftalmologia
  ['tropicamida', 'pingar'],
  ['tropicamida', 'colocar'],
  ['tropicamida', 'aplicar'],
];

// ============================================================================
// EXAME_EM_ANDAMENTO_COMMANDS — frases que indicam exame/refração em curso
// ============================================================================
// Detectadas no FINAL da transcrição para evitar falsos positivos de frases
// mencionadas no histórico da consulta. Usadas em detectaExameEmAndamento().

const EXAME_EM_ANDAMENTO_COMMANDS = [
  'olha para baixo',
  'olha para cima',
  'olha para frente',
  'encosta o queixo',
  'encosta a testa',
  'nao pisca',
  'abre bem o olho',
  'fecha o outro',
  'tampa o olho',
  'le de cima',
  'le pra mim',
  'consegue ver',
  'melhor assim ou assim',
  'um ou dois',
  'primeira ou segunda',
  'fica mais claro',
  'fica mais embacado',
  'vou colocar uma lente',
  'aproxima',
  'afasta',
  'chega para tras',
];

// ============================================================================
// EXAMES_NORMAIS_COMMANDS — biomicroscopia + fundoscopia normais (prioridade 11)
// ============================================================================

const EXAMES_NORMAIS_COMMANDS = [
  'seus exames estao todos normais',
  'seus exames estao normais',
  'seus exames estao otimos',
  'seus exames estao bons',
  'seus exames hoje estao normais',
  'exames estao todos normais',
  'exames estao normais',
  'exames estao otimos',
  'exames de hoje normais',
  'exames de hoje estao normais',
  'exames todos normais',
  'exames todos bons',
  'exames normais',
  'ta tudo normal nos exames',
  'ta tudo normal no exame',
  'ta tudo certo nos exames',
  'ta tudo bem nos exames',
  'esta tudo normal nos exames',
  'esta tudo certo nos exames',
  'tudo normal nos exames',
  'tudo certo nos exames',
  'biomicroscopia e fundoscopia normais',
  'biomicroscopia e fundoscopia normal',
  'biomicroscopia e a fundoscopia normais',
  'biomicroscopia e a fundoscopia normal',
  'biomicroscopia sem alteracoes',
  'biomicroscopia sem alteracao',
  'fundoscopia sem alteracoes',
  'fundoscopia sem alteracao',
  'biomicroscopia e fundoscopia sem alteracoes',
  'biomicroscopia e fundo de olho sem alteracoes',
  'sem nenhuma alteracao',
  'nao tem nenhuma alteracao',
  'nenhuma alteracao',
  'sem alteracao nenhuma',
  'fundo de olho normal',
  'o fundo de olho ta normal',
  'o fundo de olho esta normal',
  'exame de fundo de olho normal',
  'fundo de olho ta normal',
  'fundo de olho esta normal',
  'fundo de olho sem alteracoes',
  'fundo de olho sem alteracao',
  'seus olhos estao normais',
  'olhos estao normais',
];

// ============================================================================
// EXAME_BLEFARITE_COMMANDS — blefarite/meibomite (prioridade 10)
// ============================================================================

// Apenas gatilhos diagnósticos específicos de blefarite/meibomite.
// Frases genéricas de higiene palpebral (ex: 'higiene palpebral', 'lavar os cílios')
// foram removidas para evitar falsos positivos em orientações de olho irritado ou seco.
const EXAME_BLEFARITE_COMMANDS = [
  'exame com blefarite',
  'exame compativel com blefarite',
  'biomicroscopia com blefarite',
  'blefarite',
  'blefaromeibomite',
  'exame com blefaromeibomite',
  'biomicroscopia com blefaromeibomite',
  'meibomite',
  'disfuncao de meibomio',
  'disfuncao das glandulas de meibomio',
  'sua palpebra esta inflamada',
  'sua palpebra ta inflamada',
  'palpebra inflamada',
  'palpebras inflamadas',
  'inflamacao da palpebra',
  'inflamacao das palpebras',
  'inflamacao palpebral',
  'olho seco por blefarite',
  'ressecamento por blefarite',
  'bordo palpebral',
];

// ============================================================================
// CATARATA_COMMANDS — flag passiva de cristalino (prioridade 1)
// ============================================================================

const CATARATA_COMMANDS = [
  'tem catarata',
  'com catarata',
  // 'e catarata' depende da fronteira de palavra no início do comando
  // (_inicioDePalavra no hook-runner): sem ela, casava por substring dentro de
  // "cirurgiada d[e catarata]" / "cirurgia d[e catarata]", marcando catarata
  // presente em paciente pseudofácica (menção histórica de cirurgia).
  'e catarata',
  'uma catarata',
  // 'a catarata' REMOVIDO: substring genérico demais — dispara em qualquer menção
  // histórica ("antes tinha a catarata", "a cirurgia que resolveu a catarata"),
  // causando falso positivo em pacientes pseudofácicos.
  'catarata incipiente',
  'catarata inicial',
  'catarata madura',
  'catarata nuclear',
  'catarata cortical',
  'catarata subcapsular',
  'catarata senil',
  'opacidade do cristalino',
  'opacidade de cristalino',
  'cristalino opaco',
  'cristalino com opacidade',
];

// ============================================================================
// LIO_COMMANDS — lente intraocular (prioridade 2)
// ============================================================================

const LIO_COMMANDS = [
  'lente intraocular',
  'lente intra ocular',
  'lente esta bem',
  'lente ta bem',
  'lente esta otima',
  'lente ta otima',
  'lente esta boa',
  'lente ta boa',
  'lente bem posicionada',
  'lente no lugar',
  'ja operou de catarata',
  'operou catarata',
  'operou de catarata',
  'operou o olho',
  'operou os olhos',
  'ja operou o olho',
  'ja operou os olhos',
  'fez cirurgia de catarata',
  'fez a cirurgia de catarata',
  'fez uma cirurgia de catarata',   // caso real 2026-07-17: "já que você fez uma cirurgia de catarata traumática"
  // Fala do PRÓPRIO PACIENTE (1ª pessoa) — a transcrição é um stream único, médico e
  // paciente misturados. Caso real 2026-08-03: "eu fiz a cirurgia de catarata tem um
  // ano" não casava com nenhuma forma de 3ª pessoa e a lente saiu "cristalino
  // transparente" em olho pseudofácico. Só formas de PASSADO entram (regra abaixo);
  // 'operei' sozinho fica de fora — casaria com o médico falando de outro paciente.
  'fiz cirurgia de catarata',
  'fiz a cirurgia de catarata',
  'fiz uma cirurgia de catarata',
  'operei de catarata',
  'operei a catarata',
  'operei o olho',
  'operei os olhos',
  'fui operada de catarata',
  'fui operado de catarata',
  // 'cirurgia de catarata' REMOVIDO: ambíguo — dispara quando médico *planeja* cirurgia futura
  // ("agora dá para pensar em mexer"), causando pseudofacia indevida em paciente fácico com catarata.
  // 'fez cirurgia de catarata' já cobre o caso passado com clareza.
  // REGRA: só entram aqui frases que indicam cirurgia JÁ REALIZADA (passado/
  // confirmado). Formas de presente/futuro ("vamos colocar a lente", "a gente
  // coloca a lente") ficam de fora de propósito: quando o médico apenas explica
  // como a cirurgia é feita a um paciente fácico com catarata, a flag de
  // catarata deve prevalecer.
  'cirurgiada de catarata',
  'cirurgiado de catarata',
  'operada de catarata',
  'operado de catarata',
  'colocou a lente',
  'colocou as lentes',
  'colocou duas lentes',
  'colocaram a lente',
  'colocaram as lentes',
  'cirurgia foi bem',
  'cirurgia ta otima',
  'cirurgia esta otima',
  'cirurgia deu certo',
  'cirurgias estao boas',
  'cirurgia estao boas',           // ruído comum do ASR: "a cirurgia estão boas"
  'cirurgias foram boas',
  'cirurgias estao funcionando',
  'cirurgia estao todas funcionando', // ruído do ASR: "a cirurgia estão todas funcionando"
  'cirurgias estao todas funcionando',
  'lentes estao bem',
  'lentes estao boas',
  'lentes estao otimas',
  'lentes bem posicionadas',
  'pseudofacico', 'pseudofaquico',
  'lio bem posicionada',
  'lio transparente',
];

// ============================================================================
// OPACIDADE_CAPSULA_COMMANDS — opacidade de cápsula posterior (prioridade 3)
// ============================================================================

const OPACIDADE_CAPSULA_COMMANDS = [
  // REMOVIDO: 'limpeza da lente', 'limpeza de lente', 'precisa de limpeza'
  // Motivo: frases genéricas que aparecem no relato histórico do paciente
  // ("fez limpeza da lente") causando falso positivo. O sinal de negação
  // ("lente limpa") é tratado por LENTE_LIMPA_COMMANDS.
  'limpar a lente', 'precisa limpar a lente',
  'precisa fazer a limpeza da capsula',
  'opacidade de capsula', 'opacidade da capsula',
  'capsula posterior opaca',
  'capsulotomia', 'yag',
  'capsula opaca',
  'opacificacao de capsula',
  'opacificacao da capsula posterior',

  // ── Linguagem leiga do médico ao paciente (2026-08-05) ────────────────────
  // A consulta é fala médico→paciente, não laudo: a opacidade de cápsula é dita
  // como "a lente tá um pouquinho embaçada", "tem uma sujeirinha na lente",
  // "vai precisar dar uma limpada". Mesmo caso do log 2026-07-29 (blefarite leiga).
  // REGRA para não repetir o falso positivo de 2026-06-18 ("fiz limpeza da lente",
  // relato HISTÓRICO do paciente): toda frase de limpeza carrega o marcador de
  // futuro/necessidade DENTRO da própria string. Substantivo solto ('limpeza da
  // lente') continua PROIBIDO — casa o passado do paciente.
  // Embaçamento/sujeira ficam ancorados na palavra "lente"/"capsula": "embaçado"
  // solto é a queixa de visão do paciente, não a cápsula.
  'lente esta embacada', 'lente ta embacada',
  'lente esta embacando', 'lente ta embacando',
  'lente meio embacada', 'lente esta meio embacada', 'lente ta meio embacada',
  'lente um pouco embacada', 'lente esta um pouco embacada', 'lente ta um pouco embacada',
  'lente um pouquinho embacada', 'lente esta um pouquinho embacada', 'lente ta um pouquinho embacada',
  'embacamento na lente', 'embacamento da lente',
  'capsula esta embacada', 'capsula ta embacada',
  'lente esta suja', 'lente ta suja',
  'sujeira na lente', 'sujeirinha na lente',
  'lente com sujeira', 'lente com uma sujeira', 'lente com uma sujeirinha',
  // "limpar/limpeza" SEM objeto explícito só entra com marcador de futuro: o passado
  // ("já fiz a limpeza") é relato do paciente. 'limpar a lente' (acima) já cobre o
  // objeto explícito, então aqui não há forma genérica de "limpar" sozinha.
  'vai precisar fazer limpeza', 'vai precisar fazer uma limpeza',
  'vai precisar fazer a limpeza',
  'vai precisar de limpeza', 'vai precisar de uma limpeza',
  'vai ter que fazer uma limpeza', 'vamos ter que fazer uma limpeza',
  'dar uma limpada na lente', 'uma limpada na lente', 'uma limpadinha na lente',
];

// ============================================================================
// LENTE_LIMPA_COMMANDS — lente intraocular sem opacidade de cápsula (prioridade 4)
// ============================================================================
// Sinal POSITIVO do médico de que a cápsula está limpa, sem opacificação.
// Quando detectado, cancela qualquer flag de opacidade disparada por histórico.

const LENTE_LIMPA_COMMANDS = [
  'lente esta limpa',
  'lente ta limpa',
  'lente limpa',
  'lente bem limpa',
  'lentes estao limpas',
  'lentes ta limpas',
  'lentes limpas',
  'lentes bem limpas',
  'capsula limpa',
  'capsula esta limpa',
  'capsula ta limpa',
  'capsula posterior limpa',
  'capsula posterior esta limpa',
  'capsula posterior ta limpa',
  'capsula esta transparente',
  'capsula ta transparente',
  'capsula transparente',
  'capsula esta otima',
  'capsula ta otima',
  'sem opacidade de capsula',
  'sem opacidade na capsula',
];

// ============================================================================
// OLHO_IRRITADO_COMMANDS — receita olho irritado (prioridade 20)
// ============================================================================

const OLHO_IRRITADO_COMMANDS = [
  'seu olho esta bem irritado', 'seu olho esta irritado',
  'seu olho ta irritado', 'seu olho ta bem irritado',
  'seus olhos estao irritados',
  'o senhor esta com o olho irritado',
  'a senhora esta com o olho irritado',
  'voce esta com o olho irritado',
  'o senhor ta com o olho irritado',
  'a senhora ta com o olho irritado',
  'voce ta com o olho irritado',
  'olho esta bem irritado', 'olho esta irritado',
  'olhos estao irritados',
  'olho ta irritado', 'olho ta bem irritado',
];

// ============================================================================
// RECEITA_OCULOS_COMMANDS — cópia direta da Refração Dinâmica para Receita de óculos (prioridade 21)
// ============================================================================
// Frases cativas ditas pelo médico após digitar a Refração Dinâmica, para gerar
// a Receita de óculos antes de encerrar a consulta (sem parar a gravação).
// Cobre "fazer" ("sua", "a sua", "a", "aqui a", "aqui sua", "do seu oculos",
// "receita nova" e a corrupção frequente do STT "so a" de "sua") e também
// "prescrever" ("vou/deixa eu/deixe eu/vamos prescrever ... oculos"), sempre
// ancorando em "oculos" com verbo de prescrição em 1ª pessoa.
const RECEITA_OCULOS_COMMANDS = [
  'vou fazer sua receita dos oculos',
  'vou fazer sua receita de oculos',
  'vou fazer sua receita do oculos',
  'vou fazer a sua receita dos oculos',
  'vou fazer a sua receita de oculos',
  'vou fazer a sua receita do oculos',
  'vou fazer so a receita dos oculos',
  'vou fazer so a receita de oculos',
  'vou fazer so a receita do oculos',
  'vou fazer a receita dos oculos',
  'vou fazer a receita de oculos',
  'vou fazer a receita do oculos',
  'vou fazer aqui a receita dos oculos',
  'vou fazer aqui a receita de oculos',
  'vou fazer aqui a receita do oculos',
  'vou fazer aqui sua receita dos oculos',
  'vou fazer aqui sua receita de oculos',
  'vou fazer aqui sua receita do oculos',
  'deixa eu fazer sua receita dos oculos',
  'deixa eu fazer sua receita de oculos',
  'deixa eu fazer sua receita do oculos',
  'deixa eu fazer a sua receita dos oculos',
  'deixa eu fazer a sua receita de oculos',
  'deixa eu fazer a sua receita do oculos',
  'deixa eu fazer so a receita dos oculos',
  'deixa eu fazer so a receita de oculos',
  'deixa eu fazer so a receita do oculos',
  'deixa eu fazer a receita dos oculos',
  'deixa eu fazer a receita de oculos',
  'deixa eu fazer a receita do oculos',
  'deixe eu fazer sua receita dos oculos',
  'deixe eu fazer sua receita de oculos',
  'deixe eu fazer sua receita do oculos',
  'deixe eu fazer a sua receita dos oculos',
  'deixe eu fazer a sua receita de oculos',
  'deixe eu fazer a sua receita do oculos',
  'deixe eu fazer a receita dos oculos',
  'deixe eu fazer a receita de oculos',
  'deixe eu fazer a receita do oculos',
  // Com "do seu óculos" / "dos seus óculos"
  'vou fazer a receita do seu oculos',
  'vou fazer a receita dos seus oculos',
  'vou fazer aqui a receita do seu oculos',
  'vou fazer aqui a receita dos seus oculos',
  'deixa eu fazer a receita do seu oculos',
  'deixa eu fazer a receita dos seus oculos',
  'deixe eu fazer a receita do seu oculos',
  'deixe eu fazer a receita dos seus oculos',
  // Com "receita nova"
  'vou fazer a receita nova do oculos',
  'vou fazer a receita nova dos oculos',
  'vou fazer a receita nova de oculos',
  'deixa eu fazer a receita nova do oculos',
  'deixa eu fazer a receita nova dos oculos',
  'deixa eu fazer a receita nova de oculos',
  'deixe eu fazer a receita nova do oculos',
  'deixe eu fazer a receita nova dos oculos',
  'deixe eu fazer a receita nova de oculos',
  // Com o verbo "prescrever"
  'vou prescrever seu oculos',
  'vou prescrever o seu oculos',
  'vou prescrever seus oculos',
  'vou prescrever os seus oculos',
  'vou prescrever o oculos',
  'vou prescrever os oculos',
  'vou prescrever um oculos',
  'vou prescrever a receita do oculos',
  'vou prescrever a receita dos oculos',
  'vou prescrever a receita de oculos',
  'vou prescrever sua receita do oculos',
  'vou prescrever sua receita dos oculos',
  'vou prescrever sua receita de oculos',
  'deixa eu prescrever seu oculos',
  'deixa eu prescrever o seu oculos',
  'deixa eu prescrever seus oculos',
  'deixa eu prescrever os seus oculos',
  'deixa eu prescrever o oculos',
  'deixa eu prescrever os oculos',
  'deixe eu prescrever seu oculos',
  'deixe eu prescrever o seu oculos',
  'deixe eu prescrever seus oculos',
  'deixe eu prescrever os seus oculos',
  'deixe eu prescrever o oculos',
  'deixe eu prescrever os oculos',
  'vamos prescrever seu oculos',
  'vamos prescrever o seu oculos',
  'vamos prescrever seus oculos',
  'vamos prescrever os seus oculos',
  'vamos prescrever o oculos',
  'vamos prescrever os oculos',
];

// ============================================================================
// RECEITA DE ÓCULOS — regra flexível (complementa a lista acima)
// ============================================================================
// A lista literal acima só casava frases exatas: "vou fazer AGORA a receita
// dos oculos", "vou PASSAR a receita dos oculos", "vamos fazer...", "receita de
// OCULO" e o simples "vou fazer sua receita" falhavam (simulação 2026-12-11:
// 15 de 54 frases naturais disparavam). A regra abaixo aceita:
//   A) intenção em 1ª pessoa (vou/vamos/deixa/deixe) + até 3 palavras soltas +
//      verbo (fazer/passar/imprimir/preparar/prescrever/escrever/dar) + até 5
//      palavras + "receita" + até 5 palavras + "oculos" (ou erro de voz
//      oculo/oclos/ocolos);
//   B) intenção + "prescrever/receitar" + até 2 artigos/possessivos + oculos;
//   C) intenção + verbo + "receita" SEM a palavra óculos — só quando óculos,
//      grau, lente ou refração já foi dito ANTES na consulta, e sem colírio,
//      pomada, remédio etc. nas redondezas (antes ou depois). Exige pelo menos
//      2 palavras ouvidas depois de "receita", para ver se não era "receita do
//      colirio".
// Palavras de remédio dentro do trecho anulam o disparo (A e C): "vou fazer a
// receita do colirio e do oculos" não copia a refração por engano.
// Negação ("nao vou fazer..."), condicional ("sera que vou...") e fronteira
// de palavra continuam sendo aplicadas pelo runner.

const _RO_SEP = '[\\s,.;:!?]+';
const _RO_PAL = '[a-z]+';
const _RO_GAP = (n) => `(?:${_RO_SEP}${_RO_PAL}){0,${n}}?${_RO_SEP}`;
const _RO_INTENCAO = '\\b(?:vou|vamos|deixa|deixe)';
const _RO_OCULOS = '(?:oculos|oculo|oclos|ocolos)\\b';
// 'prescricao' vale como 'receita' (log 2026-12-16: "deixa eu so fazer a prescricao aqui").
const _RO_RECEITA = '(?:receitas?|prescric(?:ao|oes))';
// Palavras de enchimento entre o verbo e 'oculos' (log 2026-12-16: "vou prescrever aqui o oculos multifocal").
const _RO_ENCHIMENTO = '(?:o|os|um|uns|seu|seus|sua|novo|novos|de|aqui|entao|agora|ja|para|pra|senhora|senhor|voce)';

const RECEITA_OCULOS_REGEX_A = new RegExp(
  `${_RO_INTENCAO}${_RO_GAP(3)}(?:fazer|passar|imprimir|preparar|prescrever|escrever|dar)${_RO_GAP(5)}${_RO_RECEITA}${_RO_GAP(5)}${_RO_OCULOS}`, 'g');
const RECEITA_OCULOS_REGEX_B = new RegExp(
  `${_RO_INTENCAO}${_RO_GAP(3)}(?:prescrever|receitar)${_RO_SEP}(?:${_RO_ENCHIMENTO}${_RO_SEP}){0,4}${_RO_OCULOS}`, 'g');
const RECEITA_OCULOS_REGEX_C = new RegExp(
  `${_RO_INTENCAO}${_RO_GAP(3)}(?:fazer|passar|imprimir|preparar|escrever|dar)${_RO_SEP}(?:${_RO_PAL}${_RO_SEP}){0,3}${_RO_RECEITA}\\b`, 'g');

// Negação ou dúvida DENTRO do trecho casado ("vamos ver se vou fazer a receita
// dos oculos", "vou ver se nao..."): o runner só olha ANTES do início, então
// o próprio matcher descarta esses casos.
const RECEITA_OCULOS_DUVIDA_INTERNA_RE = /\b(?:nao|nunca)\b|\b(?:ver|saber|checar|conferir|verificar|confirmar|olhar|examinar)\s+se\b|\bsera\s+que\b/;

// Contexto de remédio: anula o disparo da receita de óculos.
const RECEITA_OCULOS_CONTEXTO_REMEDIO_RE = /\b(?:colirios?|pomadas?|remedios?|comprimidos?|medicamentos?|medicac(?:ao|oes)|gotas?|lagrima|irritado|alergi[ac]o?)\b/;
// Forma curta (C) — receita de outra coisa: "vou fazer sua receita do
// lubrificante / do xampu / da declaração" não é a receita de óculos.
const RECEITA_OCULOS_OUTRA_RECEITA_RE = /\b(?:lubrificantes?|xampu|shampoo|shampu|compressas?|omega|vitaminas?|declaracao|atestado|laudo|exames?|pedido|encaminhamento|escuros?|sol)\b/;
// Forma curta (C) — óculos mantidos (log 2026-12-21): "pode manter o oculos",
// "continua com o mesmo oculos", "nao precisa trocar" nos 150 caracteres antes
// de "vou fazer a receita" — a receita pedida sem a palavra óculos é de outra coisa.
const RECEITA_OCULOS_MANUTENCAO_RE = /\bmant\w*\b|\bcontinu\w*\s+(?:\w+\s+){0,3}?(?:oculos|oculo|grau)\b|\bmesmo\s+(?:oculos|oculo|grau)\b|\bnao\s+(?:\w+\s+){0,2}?(?:precisa|vai\s+precisar|tem\s+que)\s+(?:\w+\s+){0,2}?(?:trocar|mudar|fazer\s+(?:\w+\s+){0,2}?(?:oculos|oculo|lente))\b|\bgrau\s+(?:\w+\s+){0,2}?nao\s+(?:mudou|alterou|aumentou)\b/;
// Contexto refrativo já dito na consulta: libera a forma curta (C).
const RECEITA_OCULOS_CONTEXTO_REFRATIVO_RE = /\b(?:oculos|oculo|oclos|grau|graus|lentes?|refracao|multifocal|bifocal|miopia|miope|hipermetropia|astigmatismo|presbiopia|vista cansada)\b/;

/**
 * Procura pedidos de receita de óculos no texto normalizado.
 * Retorna [{ idx, label }] — idx é o início da frase (para o runner aplicar
 * negação, condicional e fronteira de palavra); label é o trecho casado.
 * @param {string} src texto normalizado (minúsculas, sem acento)
 * @returns {Array<{idx:number,label:string}>}
 */
function matchReceitaOculosFlex(src) {
  const hits = [];
  if (typeof src !== 'string' || !src) return hits;

  for (const re of [RECEITA_OCULOS_REGEX_A, RECEITA_OCULOS_REGEX_B]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
      if (!RECEITA_OCULOS_CONTEXTO_REMEDIO_RE.test(m[0]) && !RECEITA_OCULOS_DUVIDA_INTERNA_RE.test(m[0])) hits.push({ idx: m.index, label: m[0] });
      re.lastIndex = m.index + 1;
    }
  }

  RECEITA_OCULOS_REGEX_C.lastIndex = 0;
  let c;
  while ((c = RECEITA_OCULOS_REGEX_C.exec(src)) !== null) {
    const fim = c.index + c[0].length;
    RECEITA_OCULOS_REGEX_C.lastIndex = c.index + 1;
    const antes = src.slice(0, c.index);
    const depois = src.slice(fim).trim().split(/[\s,.;:!?]+/).filter(Boolean);
    if (depois.length < 2) continue;                       // ainda não dá para ver o que vem depois
    const vizinhanca = antes.slice(-100) + ' ' + c[0] + ' ' + depois.slice(0, 6).join(' ');
    if (RECEITA_OCULOS_CONTEXTO_REMEDIO_RE.test(vizinhanca)) continue;
    if (RECEITA_OCULOS_OUTRA_RECEITA_RE.test(c[0] + ' ' + depois.slice(0, 6).join(' '))) continue;
    if (RECEITA_OCULOS_MANUTENCAO_RE.test(antes.slice(-150))) continue;
    if (RECEITA_OCULOS_DUVIDA_INTERNA_RE.test(c[0])) continue;
    if (!RECEITA_OCULOS_CONTEXTO_REFRATIVO_RE.test(antes)) continue;
    hits.push({ idx: c.index, label: c[0] });
  }

  return hits.sort((a, b) => a.idx - b.idx);
}

// ============================================================================
// TRATAMENTO DA BLEFARITE — gatilho pelas orientações dadas (2026-12-11)
// ============================================================================
// Não é frase decorada: o tratamento é reconhecido pelas próprias orientações
// do médico — COMPRESSA + cuidado da pálpebra (xampu/shampoo/higiene/lavar ou
// limpar os cílios). O painel espera uns segundos de silêncio depois da última
// fala (para ouvir o colírio, se houver) e injeta o TEXTO PADRÃO salvo no
// SHOSP, escolhido pelo nome exato (RECEITA_BLEFARITE_MODELOS).
//   • 'colirio' — na mesma orientação: colírio/pingar/gota 3x ao dia (ou de 8
//     em 8 horas), ou antibiótico E corticoide, ou associação, ou remédio do
//     léxico da classe associação/antibiótico/corticoide (quando o léxico
//     está carregado).
//   • 'simples' — o resto. Colírio negado ("sem corticoide") ou só UMA classe
//     dita ("só antibiótico") também ficam no simples: o modelo com colírio
//     traz antibiótico + corticoide, e não se completa uma classe com a outra.
// Calázio/terçol sem a palavra blefarite não usam o pacote (mesma regra do
// DecisionEngine). Compressa negada/suspensa ("nao precisa de compressa",
// "pode parar a compressa") não conta.

// Erro de voz frequente: "compressas" vira "com pressas" (log 2026-12-11
// 17:52, retorno de blefarite). O plural é sempre a compressa; o singular
// "com pressa" só quando há cuidado de pálpebra/lubrificante por perto, para
// não ler "estou com pressa".
function corrigirCompressaVoz(norm) {
  if (typeof norm !== 'string' || !norm) return norm || '';
  let t = norm.replace(/\bcom\s+pressas\b/g, 'compressas');
  t = t.replace(/\bcom\s+pressa\b/g, (m, off, all) => {
    const viz = all.slice(Math.max(0, off - 60), off + m.length + 60);
    return /higiene|xampu|shampoo|shampu|lubrific|morna|morno|agua|cilio|palpebr/.test(viz) ? 'compressa' : m;
  });
  return t;
}

const BLEF_TRAT_CUIDADO_RE = /\b(?:xampu|shampoo|shampu|higiene|sabonete|blephagel|blefagel|blefos|h(?:ia|i|y)?l[ou]r[ou]p\w*)\b|\bgel\s+(?:\w+\s+){0,4}(?:cilios?|palpebras?)\b|\b(?:lav|limp)\w*\s+(?:\w+\s+){0,3}(?:cilios?|palpebras?|bordo)\b/;
const BLEF_TRAT_COMPRESSA_RE = /\bcompressas?\b/g;
const BLEF_TRAT_COMPRESSA_NEGADA_RE = /\b(?:nao|sem|parar?|pare|suspend\w*|tirar)\b(?:\s+\w+){0,3}\s*$/;
const BLEF_TRAT_COLIRIO_3X_RE = /\b(?:colirios?|ping\w*|gotas?)\b[^.?!]{0,60}?(?:\b(?:3|tres)\s*(?:x|vezes)\b|\b(?:de\s+)?(?:8|oito)\s+em\s+(?:8|oito)\b|\b(?:a\s+)?cada\s+(?:8|oito)\s+horas\b)|(?:\b(?:3|tres)\s*(?:x|vezes)\b|\b(?:8|oito)\s+em\s+(?:8|oito)\b)[^.?!]{0,40}?\b(?:colirios?|ping\w*|gotas?)\b/;
const BLEF_TRAT_NAO_E_COLIRIO_RE = /lubrific|lagrima|hidrat|dilat|pressao|glaucoma|alergi/;
const BLEF_TRAT_COLIRIO_NEGADO_RE = /\b(?:sem|nada\s+de|nao\s+(?:vai\s+)?(?:pode|usa|usar|quero|precisa(?:\s+de)?))\s+(?:\w+\s+){0,2}(?:corticoid|cortison|antibiotic|colirio)/;

/**
 * Reconhece, no texto da fala, as orientações do tratamento da blefarite.
 * @param {string} text fala (crua ou normalizada)
 * @returns {Array<{idx:number,label:string}>} um achado por compressa válida; label =
 *   'simples'|'colirio'|'higiene', com sufixo '_gel' quando o produto dito é o gel
 *   (idx = início da compressa que valeu; label = variante da receita)
 */
function detectaTratamentoBlefariteNaFala(text) {
  if (typeof text !== 'string' || !text) return [];
  const t = corrigirCompressaVoz(normalizeText(text));
  if (/calazio|tercol|hordeolo/.test(t) && !/blefarit|meibomit/.test(t)) return [];

  // Todas as compressas válidas: o runner descarta as já consumidas (minOffset)
  // e fica com a primeira que sobrar.
  const achados = [];
  BLEF_TRAT_COMPRESSA_RE.lastIndex = 0;
  let m;
  while ((m = BLEF_TRAT_COMPRESSA_RE.exec(t)) !== null) {
    const idx = m.index;
    if (BLEF_TRAT_COMPRESSA_NEGADA_RE.test(t.slice(Math.max(0, idx - 30), idx))) continue;
    // Cuidado da pálpebra na mesma orientação (até ~300 chars antes, 400 depois).
    const janela = t.slice(Math.max(0, idx - 300), idx + 400);
    if (!BLEF_TRAT_CUIDADO_RE.test(janela)) continue;
    achados.push({ idx, label: _comProdutoHigiene(_varianteTratamentoBlefarite(t.slice(Math.max(0, idx - 200))), janela) });
  }

  // Só higiene palpebral + lubrificante, SEM compressa (pedido do médico em
  // 2026-12-15): variante 'higiene' (texto padrão próprio). As duas coisas têm
  // de ser ditas perto uma da outra. Não vale se há compressa válida na mesma
  // orientação (aí é o pacote completo), se o colírio de antibiótico +
  // corticoide foi dito (nenhum modelo de higiene tem colírio) nem se é relato
  // do que o paciente já usa ("esta usando higiene e lubrificante").
  BLEF_HIG_CUIDADO_RE.lastIndex = 0;
  let h;
  while ((h = BLEF_HIG_CUIDADO_RE.exec(t)) !== null) {
    const idx = h.index;
    const janela = t.slice(Math.max(0, idx - 250), idx + 250);
    if (!_temLubrificanteNaJanela(janela)) continue;
    if (BLEF_HIG_RELATO_RE.test(t.slice(Math.max(0, idx - 40), idx))) continue;
    if (achados.some(a => a.idx >= idx - 300 && a.idx <= idx + 400)) continue;
    if (_varianteTratamentoBlefarite(t.slice(Math.max(0, idx - 200), idx + 400)) === 'colirio') continue;
    if (achados.some(a => /^higiene/.test(a.label) && Math.abs(a.idx - idx) < 250)) continue;
    achados.push({ idx, label: _comProdutoHigiene('higiene', janela) });
  }
  return achados.sort((a, b) => a.idx - b.idx);
}

// Produto da higiene: GEL no lugar do xampu infantil (pedido do médico,
// 2026-12-22; caso real das 10:28: "gel de higiene" dito e a receita impressa
// saiu com xampu). Só vale quando o gel é DITO como orientação: marca, ou "gel"
// perto de palavra de limpeza da pálpebra. Não valem gel lubrificante/oftálmico,
// gel negado ou trocado ("em vez do gel") nem relato ("estava usando o gel").
// Sem gel dito, segue o xampu infantil.
const GEL_HIG_RE = /\b(?:blephagel|blefagel|blefa\s+gel|blefos|h(?:ia|i|y)?l[ou]r[ou]p\w*|gel)\b/g;
const GEL_HIG_CONTEXTO_RE = /higiene|\blimp|\blav|cilio|palpebr|espum|enxag|massag|xampu|shampoo|shampu/;
const GEL_HIG_NAO_E_RE = /(?:lubrific\w*|lagrima\w*|colirio|oftalmic\w*|pomada)\s+(?:\w+\s+){0,2}$/;
const GEL_HIG_NAO_E_DEPOIS_RE = /^\s+(?:lubrific|oftalmic|ocular|de\s+lagrima|dentro\s+d)/;
const GEL_HIG_NEGADO_RE = /\b(?:nao\s+(?:vai|precisa|usa|usar|use|quero|passa|passar|pode)|sem|par(?:a|ar|e|ou)|suspend\w*|tirar)(?:\s+(?!xampu\b|shampoo\b|shampu\b|usa\b|usar\b|use\b|passa\b|mas\b|e\b|so\b)\w+){0,3}\s*$|\b(?:em\s+vez|no\s+lugar|ao\s+inves)\s+d[eoa]\s+(?:usar\s+)?(?:o\s+)?$/;

/**
 * true se a fala orienta GEL de higiene palpebral (e não xampu).
 * @param {string} text fala crua ou normalizada
 */
function gelHigieneNaFala(text) {
  if (typeof text !== 'string' || !text) return false;
  const t = normalizeText(text);
  GEL_HIG_RE.lastIndex = 0;
  let m;
  while ((m = GEL_HIG_RE.exec(t)) !== null) {
    const antes = t.slice(Math.max(0, m.index - 60), m.index);
    const depois = t.slice(m.index + m[0].length, m.index + m[0].length + 80);
    if (GEL_HIG_NEGADO_RE.test(antes) || BLEF_HIG_RELATO_RE.test(antes)) continue;
    if (m[0] === 'gel') {
      if (GEL_HIG_NAO_E_RE.test(antes) || GEL_HIG_NAO_E_DEPOIS_RE.test(depois)) continue;
      if (!GEL_HIG_CONTEXTO_RE.test(antes + ' ' + depois)) continue;
    }
    return true;
  }
  return false;
}

function _comProdutoHigiene(variante, janela) {
  return gelHigieneNaFala(janela) ? variante + '_gel' : variante;
}

// Higiene palpebral dita (xampu/shampoo/higiene/limpar os cílios ou pálpebras).
const BLEF_HIG_CUIDADO_RE = /\b(?:xampu|shampoo|shampu|higiene|sabonete|blephagel|blefagel|blefos|h(?:ia|i|y)?l[ou]r[ou]p\w*)\b|\bgel\s+(?:\w+\s+){0,4}(?:cilios?|palpebras?)\b|\b(?:lav|limp)\w*\s+(?:\w+\s+){0,3}(?:cilios?|palpebras?|bordo)\b/g;
// Lubrificante dito pela palavra; nomes comerciais vêm do léxico (classe lubrificante).
const BLEF_HIG_LUBRIF_RE = /\blubrific\w*|\blagrimas?\s+artificia/g;
const BLEF_HIG_LUBRIF_NEGADO_RE = /\b(?:nao|sem|parar?|pare|suspend\w*|tirar)\b(?:\s+\w+){0,3}\s*$/;
// Relato do que o paciente já faz, não prescrição.
const BLEF_HIG_RELATO_RE = /\b(?:esta|estava|vem|ja|tava)\s+(?:\w+\s+)?(?:usando|fazendo)\b(?:\s+\w+){0,3}\s*$|\b(?:usou|fez|fazia|usava)\b(?:\s+\w+){0,3}\s*$/;

function _temLubrificanteNaJanela(janela) {
  BLEF_HIG_LUBRIF_RE.lastIndex = 0;
  let m;
  while ((m = BLEF_HIG_LUBRIF_RE.exec(janela)) !== null) {
    if (!BLEF_HIG_LUBRIF_NEGADO_RE.test(janela.slice(Math.max(0, m.index - 30), m.index))) return true;
  }
  const Lex = typeof globalThis !== 'undefined' ? globalThis.MedicamentosLexico : null;
  if (Lex && typeof Lex.encontrarMedicamentos === 'function') {
    for (const a of Lex.encontrarMedicamentos(janela)) {
      if (a.classe !== 'lubrificante') continue;
      const i = typeof a.indice === 'number' ? a.indice : -1;
      if (i >= 0 && BLEF_HIG_LUBRIF_NEGADO_RE.test(janela.slice(Math.max(0, i - 30), i))) continue;
      return true;
    }
  }
  return false;
}

function _varianteTratamentoBlefarite(trecho) {
  if (BLEF_TRAT_COLIRIO_NEGADO_RE.test(trecho)) return 'simples';
  // Classes ditas: por palavra ("antibiotico", "corticoide") ou por remédio do
  // léxico (quando carregado) — "associacao de tropa do ensino com corticoide".
  let atb = /antibiotic/.test(trecho);
  let cort = /corticoid|cortison/.test(trecho);
  const Lex = typeof globalThis !== 'undefined' ? globalThis.MedicamentosLexico : null;
  if (Lex && typeof Lex.encontrarMedicamentos === 'function') {
    for (const a of Lex.encontrarMedicamentos(trecho)) {
      if (a.classe === 'associacao_atb_cortic') { atb = true; cort = true; }
      else if (a.classe === 'antibiotico') atb = true;
      else if (a.classe === 'corticoide') cort = true;
    }
  }
  if (atb && cort) return 'colirio';
  if (atb || cort) return 'simples';                    // só uma classe dita
  if (/\bassociacao\b/.test(trecho)) return 'colirio';
  const c = trecho.match(BLEF_TRAT_COLIRIO_3X_RE);
  if (c && !BLEF_TRAT_NAO_E_COLIRIO_RE.test(c[0])) return 'colirio';
  return 'simples';
}

// ============================================================================
// STOP GATE — condicionante de encerramento (conduta + tratamento captados)
// ============================================================================
// Os hooks de stop de FIM DE CONSULTA (stop, stop_curto, stop_saudacao) só
// podem encerrar a gravação se a fala já contiver evidência de CONDUTA e de
// TRATAMENTO ditados pelo médico. Quando a despedida dispara sem essa captura,
// o encerramento é BLOQUEADO e a gravação continua — o médico dita o que
// falta e repete a despedida.
// Para desligar a exigência de um dos campos, mudar a flag para false.
// EXCEÇÃO: conduta REFRATIVA (óculos/grau/lente — CONDUTA_REFRATIVA_MARKERS)
// satisfaz também o requisito de TRATAMENTO, porque consulta de refração pura
// legitimamente não tem tratamento a ditar (caso real 2026-07-15).
// NÃO passam pelo gate: botão manual de parar, auto-stop por silêncio e o
// stop de dilatação (pausa, não fim de consulta — conduta/tratamento vêm na
// fase 2).

const STOP_GATE = {
  exigirConduta: true,
  exigirTratamento: true,
};

// Marcadores de CONDUTA falada — decisões clínicas: retorno, encaminhamento,
// solicitação de exame, óculos, cirurgia, suspensão/manutenção, alta.
// Match por substring em texto normalizado (sem acentos). Falso positivo aqui
// apenas reverte ao comportamento antigo (o stop libera), então os marcadores
// podem ser moderadamente abrangentes.

const CONDUTA_FALA_MARKERS = [
  // ditado explícito ("a conduta é...")
  'conduta',
  // retorno / reavaliação
  'retorno em', 'retorno daqui', 'retorno com', 'retorno anual', 'retorno semestral',
  'retorna em', 'retorna daqui', 'retornar em', 'retornar daqui',
  'volte em', 'volte daqui', 'volta em', 'volta daqui', 'volta aqui em',
  'voltar em', 'voltar daqui', 'volta se', 'volta aqui se', 'pode voltar se',
  // retorno condicional com "se" ANTES do verbo ("se não tiver bom pode voltar aqui")
  'pode voltar aqui', 'pode voltar la',
  // retorno condicional ditado como "vem/passa aqui falar comigo" — caso real
  // 2026-07-07: "se daqui uns 15 dias ve que nao ta legal passa aqui para
  // falar comigo" não casou nenhum marcador e o gate bloqueou "boa viagem"
  'falar comigo', 'fala comigo', 'me procura', 'me procure',
  'reavaliacao', 'reavaliar',
  'ano que vem', 'daqui a um ano', 'daqui a seis meses', 'daqui a tres meses',
  // encaminhamento (prefixo cobre encaminhar/encaminhamento/encaminho)
  'encaminh',
  // solicitação de exames complementares
  'vou solicitar', 'solicitar exame', 'solicitar o exame', 'solicitar um', 'solicitar uma',
  'vou pedir um exame', 'vou pedir o exame', 'campo visual', 'topografia',
  'vou pedir oct', 'vou pedir um oct', 'vamos pedir oct', 'vamos pedir um oct', 'vamos fazer oct',
  'vamos fazer um oct', 'vou fazer um oct', 'fazer um oct', 'fazer o oct', 'pedir um oct', 'pedir o oct',
  'retinografia', 'paquimetria', 'biometria', 'angiografia', 'ecografia',
  // cirurgia (indicação/programação)
  'indicar cirurgia', 'indicacao de cirurgia', 'indicacao cirurgica',
  'precisa operar', 'vai precisar operar', 'vamos operar',
  'programar a cirurgia', 'agendar a cirurgia', 'marcar a cirurgia',
  // suspensão / manutenção / alta
  'suspender o colirio', 'suspender colirio', 'suspender o uso',
  'suspende o colirio', 'parar o colirio', 'parar de usar o colirio',
  'manter o colirio', 'manter a medicacao', 'manter o tratamento', 'manter o uso',
  'dar alta',
];

// Marcadores de CONDUTA REFRATIVA — prescrição/ajuste/manutenção de óculos e
// lentes. Ficam em lista própria porque, além de contarem como conduta, também
// SATISFAZEM o requisito de tratamento no gate de captura: consulta refrativa
// pura legitimamente não tem tratamento a ditar (a receita de óculos RESOLVE a
// consulta). Caso real 2026-07-15: consulta de refração (multifocal + lente de
// prova) foi bloqueada com "falta ditar TRATAMENTO" e exigiu "encerrar
// consulta" forçado.

const CONDUTA_REFRATIVA_MARKERS = [
  // óculos (prescrição, troca, ajuste ou manutenção é conduta)
  'prescrever oculos', 'prescrever os oculos', 'prescrever o oculos',
  'prescricao de oculos', 'receita de oculos', 'receita do oculos', 'receita dos oculos',
  'vou passar um oculos', 'vou passar oculos', 'fazer o oculos', 'fazer os oculos',
  'fazer um oculos', 'trocar o oculos', 'trocar os oculos', 'trocar de oculos',
  'manter o oculos', 'manter os oculos', 'mesmo oculos', 'continuar com o oculos',
  'continuar com os oculos', 'nao precisa de oculos', 'nao vai precisar de oculos',
  'oculos novo',
  // troca de óculos com o substantivo implícito — caso real 2026-07-06: a
  // conduta foi ditada como "so se voce quiser trocar" / "so se precisar vai
  // trocar" e o gate bloqueou o encerramento com a conduta já completa
  'quiser trocar', 'precisar trocar', 'vai trocar', 'se precisar mesmo',
  'so se precisar',
  // manutenção ditada como "não mexer" no óculos/grau — caso real 2026-07-07:
  // "o oculos nao precisamos mexer" / "para que que vai mexer" / "demora uns
  // bons anos ate precisar mexer" não casaram e o gate bloqueou o stop
  'precisa mexer', 'precisamos mexer', 'precisar mexer', 'vamos mexer',
  'vai mexer', 'mexer no oculos', 'mexer no grau', 'mexer no seu grau',
  'oculos ta tranquilo', 'oculos esta tranquilo',
  // ajuste de grau/óculos — caso real 2026-07-03: médico ditou a conduta como
  // "ajustar o oculos"/"vou aumentar o grau" e o gate não reconheceu conduta
  'ajustar o oculos', 'ajustar os oculos', 'ajustar oculos', 'ajuste de oculos', 'ajuste do oculos', 'ajuste no oculos',
  'ajustar o grau', 'ajuste do grau', 'ajuste de grau',
  'aumentar o grau', 'diminuir o grau', 'aumentar so um pouquinho',
  'grau de perto', 'grau para perto', 'grau de longe', 'grau para longe',
  'multifocal', 'bifocal', 'lente progressiva', 'lentes progressivas',
  // correção de grau — caso real 2026-07-15: "vou corrigir aqui o grau do
  // oculos" não tinha marcador direto (só "multifocal" salvou a conduta)
  'corrigir o grau', 'corrigir aqui o grau', 'grau do oculos', 'corrigir o oculos',
  // teste de lente de contato solicitado pelo médico (conduta refrativa)
  'lente de prova',
  // corrupção STT real 2026-07-06: "bifocal/multifocal" transcrito como
  // "vai ter que ir para um tipo de fogao" — em consulta oftalmológica,
  // "fogao" só aparece como essa corrupção da prescrição de lente.
  // Log 2026-12-09 18:34: Chrome transcreveu "multifocal" como "monte focal" / "muito focal".
  'tipo de fogao', 'muito focal', 'monte focal', 'multi focal',
];

// Marcadores de CONDUTA DE PROCEDIMENTO em consultório — o procedimento
// resolve a consulta (excisão de calázio, drenagem, retirada de corpo
// estranho): conta como conduta E satisfaz o requisito de tratamento no gate,
// como a conduta refrativa. Caso real 2026-07-16: consulta de calázio ("eu vou
// ate resolver isso aqui") não casava nenhum marcador — a despedida seria
// bloqueada com "falta ditar CONDUTA e TRATAMENTO" mesmo com a consulta
// resolvida.

const CONDUTA_PROCEDIMENTO_MARKERS = [
  'resolver isso aqui', 'resolvo isso aqui', 'vou resolver isso',
  'tirar isso aqui', 'vou tirar isso', 'remover isso', 'retirar isso',
  'fazer o procedimento', 'pequeno procedimento', 'pequena cirurgia',
  'drenar', 'drenagem', 'excisao', 'exerese', 'curetagem',
  'no consultorio mesmo', 'aqui no consultorio',
];

// Marcadores de TRATAMENTO falado — prescrição de medicamentos/posologia.
// As negativas explícitas ("não precisa de tratamento") também CONTAM como
// tratamento captado: o médico resolveu o campo verbalmente.

const TRATAMENTO_FALA_MARKERS = [
  // ditado explícito ("o tratamento é...")
  'tratamento',
  // verbos de prescrição
  'vou prescrever', 'vou receitar', 'vou te receitar', 'vou deixar prescrito',
  'vou passar um colirio', 'vou passar o colirio', 'vou passar esse colirio',
  'vou passar uma pomada', 'vou passar um lubrificante', 'vou passar um antibiotico',
  'vou colocar na receita', 'ta na receita', 'esta na receita', 'na receita',
  // uso/aplicação ditada ao paciente
  'usar o colirio', 'usa o colirio', 'usar esse colirio', 'usa esse colirio',
  'pingar o colirio', 'pinga o colirio', 'pingar uma gota', 'pinga uma gota',
  // produtos típicos de prescrição oftalmológica
  'lubrificante', 'lagrima artificial', 'lagrimas artificiais', 'pomada',
  'omega 3', 'compressa morna', 'compressas mornas', 'higiene palpebral',
  // shampoo em oftalmologia = higiene palpebral; caso real 2026-07-03: médico
  // disse "shampoo de nenem" e o STT corrompeu "higiene palpebral" — cobrir
  // as variantes faladas para o tratamento não depender só dos outros itens
  'shampoo infantil', 'shampoo de nenem', 'shampoo de bebe', 'shampoo neutro',
  'antibiotico', 'corticoide', 'antiinflamatorio', 'anti inflamatorio',
  // negativas explícitas — tratamento "resolvido" sem prescrição
  'sem necessidade de tratamento', 'nao precisa de tratamento',
  'nao tem necessidade de tratamento', 'nenhum tratamento',
  'nao vou passar nada', 'nao vou prescrever nada', 'nao vou passar medicacao',
  'nao precisa de remedio', 'nao precisa de colirio',
  'sem medicacao', 'nenhuma medicacao',
];

// Conduta falada em padrões que exigem fronteira de palavra (substring não basta).
// Caso real 2026-07-03: a conduta foi ditada como "pede para OTICA retificar" e
// "fazer uma CONSULTA COM DERMATOLOGISTA" — nenhum marcador simples casou e o
// gate bloqueou o encerramento com a conduta já completa.
const CONDUTA_FALA_REGEXES = [
  // "consulta com [qualquer especialista -ologista]" = encaminhamento
  /consulta com (?:o |a |um |uma )?[a-z]+ologista/,
];

// Conduta refrativa em padrões com fronteira de palavra.
const CONDUTA_REFRATIVA_REGEXES = [
  // menção a ótica = prescrição de óculos em andamento (\b evita "antibiotica")
  /\boticas?\b/,
];

// Posologia falada — padrões que só aparecem quando o médico dita prescrição.
const TRATAMENTO_FALA_REGEXES = [
  /\b(uma|duas|tres|quatro|\d+)\s+got(a|as|inha|inhas)\b/,
  /\bde\s+\d+\s+em\s+\d+\s+horas?\b/,
  /\b(uma|duas|tres|quatro|cinco|seis|\d+)\s+vez(es)?\s+(ao|por)\s+dia\b/,
  /\b\d+\s*x\s+(ao|por)\s+dia\b/,
  /\bpor\s+(\d+|sete|dez|quinze|vinte|trinta)\s+dias\b/,
  /\bem\s+cada\s+olho\b/,
  /\bnos\s+dois\s+olhos\b/,
];

// ============================================================================
// FUNÇÕES DE DETECÇÃO COMPOSTAS
// ============================================================================

/**
 * Verifica um par de palavras de combo com fronteira de palavra no INÍCIO.
 * Prefixo é permitido ("dilata" casa "dilatar"/"dilatacao"), mas a palavra
 * não pode estar embutida em outra ("lata" NÃO casa "relata").
 *
 * @param {string} normText - texto já normalizado
 * @param {[string, string]} pair - par de palavras do combo
 * @returns {boolean}
 */
// Cache de regexes por palavra: matchComboPair roda no caminho quente
// (todo onresult do Speech API × todos os pares), então evita recompilar.
const _comboWordRegexCache = new Map();

function _comboWordRegex(word) {
  let re = _comboWordRegexCache.get(word);
  if (!re) {
    if (word === 'lata') {
      // Fronteira total: evita casar "latanoprosta" (colírio) ou "relata".
      re = /\blata\b/;
    } else if (word === 'dilata') {
      // Aceita formas verbais/substantivos ("dilata", "dilatar", "dilatando",
      // "dilatacao", "dilatador"), mas NÃO "dilatada"/"dilatado" (achado de exame).
      re = /\bdilata(?:r|ndo|cao|coes|dor(?:es)?)?\b/;
    } else {
      re = new RegExp('\\b' + word);
    }
    _comboWordRegexCache.set(word, re);
  }
  return re;
}

function matchComboPair(normText, [a, b]) {
  return _comboWordRegex(a).test(normText) && _comboWordRegex(b).test(normText);
}

/**
 * Detecta dilatação na fala verificando frases exatas E pares de palavras.
 * Mais abrangente que checar apenas DILATACAO_COMMANDS, pois captura
 * combinações como "pingar" + "colirio" mesmo sem prefixo "vou".
 *
 * @param {string} text - texto já normalizado (sem acentos, lowercase)
 * @returns {boolean}
 */
function detectaDilatacaoNaFala(text) {
  const norm = normalizeText(text);
  if (DILATACAO_COMMANDS.some(cmd => norm.includes(cmd))) return true;
  // Combos por co-ocorrência: só na CAUDA do texto (últimas 500 chars),
  // espelhando o hook runner (_hookMatches). No texto acumulado inteiro as
  // duas palavras podem co-ocorrer em trechos distantes e sem relação
  // ("colirio" da prescrição + "dilatar" de outro contexto, páginas atrás),
  // marcando como pausa de dilatação uma consulta COMPLETA no fallback de
  // parada — conduta/tratamento eram zerados indevidamente.
  const tail = norm.slice(-500);
  return DILATACAO_COMBOS.some(pair => matchComboPair(tail, pair));
}

/**
 * Detecta encerramento de consulta no texto final (fallback pós-gravação,
 * espelha o que os hooks 'stop'/'stop_curto' fazem em tempo real).
 * Frases fortes valem em qualquer posição; frases curtas/ambíguas
 * (STOP_COMMANDS_CURTOS) só valem se estiverem no FIM do texto.
 *
 * @param {string} text - texto da transcrição (com ou sem acentos)
 * @returns {boolean}
 */
function detectaEncerramentoNaFala(text) {
  const norm = normalizeText(text);
  if (STOP_FORCAR_COMMANDS.some(cmd => norm.includes(cmd))) return true;
  if (STOP_COMMANDS.some(cmd => norm.includes(cmd))) return true;
  const tail = norm.slice(-40);
  if (STOP_COMMANDS_CURTOS.some(cmd => tail.includes(cmd))) return true;
  // Ancorados: aqui a gravação já terminou — se a frase está na cauda, foi a
  // última coisa dita e vale como encerramento.
  if (STOP_COMMANDS_ANCORADOS.some(cmd => tail.includes(cmd))) return true;
  // Saudações-despedida: aqui a gravação já terminou, então uma saudação no
  // FIM do texto é despedida (a saudação de abertura fica no início do texto).
  return STOP_SAUDACAO_COMMANDS.some(cmd => tail.includes(cmd));
}

/**
 * Detecta se a CONDUTA já foi ditada na fala (decisão clínica: retorno,
 * encaminhamento, exame complementar, óculos, cirurgia, suspensão, alta).
 *
 * @param {string} text - transcrição (com ou sem acentos)
 * @returns {boolean}
 */
function detectaCondutaNaFala(text) {
  const norm = normalizeText(text);
  if (CONDUTA_FALA_MARKERS.some(m => norm.includes(m))) return true;
  if (CONDUTA_FALA_REGEXES.some(re => re.test(norm))) return true;
  if (detectaCondutaProcedimentoNaFala(norm)) return true;
  return detectaCondutaRefrativaNaFala(norm);
}

/**
 * Detecta se uma CONDUTA DE PROCEDIMENTO em consultório foi ditada na fala
 * (excisão de calázio, drenagem, retirada de corpo estranho). Como a conduta
 * refrativa, também satisfaz o requisito de tratamento no gate de captura:
 * o procedimento É o tratamento da consulta.
 *
 * @param {string} text - transcrição (com ou sem acentos)
 * @returns {boolean}
 */
function detectaCondutaProcedimentoNaFala(text) {
  const norm = normalizeText(text);
  return CONDUTA_PROCEDIMENTO_MARKERS.some(m => norm.includes(m));
}

// ============================================================================
// CATÁLOGO DE EXAMES PEDIDOS NA CONDUTA (fonte única — 2026-10-22)
// ============================================================================
// Antes deste catálogo a lista de exames vivia em quatro lugares que divergiam
// (exemplos do prompt, SKILL.md, EXAME_RE e CONDUTA_VALIDA_RE do agente). O
// resultado visível era o OCT sumindo da conduta: o prompt só o aceitava se o
// modelo "reconhecesse" a palavra, e nenhum código conferia a fala depois.
//
// `re` roda em texto NORMALIZADO (minúsculo, sem acento). `label` é o nome que
// vai para a linha "Solicitar <label>". Regra-mãe, inalterada: o NOME do exame
// só pode vir da FALA do médico — este catálogo lê a fala, nunca o diagnóstico.
// Diagnóstico/achado NÃO nomeia exame (caso real 2026-08-17).
//
// Fora do catálogo de propósito: "fundo com dilatação" (é a dilatação, não um
// exame pedido) e tonometria/biomicroscopia (feitos na própria consulta).

const EXAMES_CATALOGO = [
  { id: 'oct',            label: 'OCT',
    re: /\b(?:oct|tomografia(?: de coerencia optica)?|coerencia optica)\b/ },
  { id: 'campo_visual',   label: 'campo visual',
    re: /\b(?:campo visual|campimetria|exame de campo)\b/ },
  { id: 'retinografia',   label: 'retinografia',
    re: /\bretinografia\b|\bfoto(?:grafia)? d[oae] (?:fundo|retina|nervo)\b/ },
  { id: 'paquimetria',    label: 'paquimetria',
    re: /\bpaquimetria\b/ },
  { id: 'topografia',     label: 'topografia corneana',
    re: /\btopografia\b|\bpentacam\b/ },
  { id: 'curva_tensional', label: 'curva de tensão',
    re: /\bcurva (?:de tensao|tensional|de pressao|de pio)\b/ },
  { id: 'biometria',      label: 'biometria',
    re: /\bbiometria\b/ },
  { id: 'angiografia',    label: 'angiografia',
    re: /\bangiografia\b|\bretinofluoresceinografia\b/ },
  { id: 'ecografia',      label: 'ecografia ocular',
    re: /\b(?:ecografia|ultrassonografia|ultrassom) (?:ocular|do olho|dos olhos)\b|\becografia\b/ },
  { id: 'mapeamento_retina', label: 'mapeamento de retina',
    re: /\bmapeamento de retina\b/ },
];

// Região do OCT dita logo depois do nome ("OCT de mácula", "OCT do nervo").
// Só entra se foi DITA; sem região, a linha é apenas "Solicitar OCT".
const _OCT_REGIAO_RE = /^\s*(?:de |da |do |dos |das )?(macula|nervo optico|nervo|disco optico|papila|retina|segmento anterior|camada de fibras)\b/;
const _OCT_REGIAO_LABEL = {
  'macula': 'de mácula', 'nervo optico': 'de nervo óptico', 'nervo': 'de nervo óptico',
  'disco optico': 'de nervo óptico', 'papila': 'de nervo óptico', 'retina': 'de retina',
  'segmento anterior': 'de segmento anterior', 'camada de fibras': 'de camada de fibras',
};

// Intenção de PEDIDO na janela em volta do nome do exame. O ASR não pontua,
// então a janela é em caracteres, não em frases.
//   FUTURO  — decisão do médico; vale mesmo com passado na janela
//             ("vamos repetir o OCT que fez ano passado").
//   FRACO   — "fazer" etc.; só vale se a janela não tiver marcador de passado.
//   PASSADO — relato do paciente / resultado ("fiz OCT", "mandou fazer", "veio").
//   NEGADO  — "não precisa de OCT" nunca vira pedido.
const _EXAME_FUTURO_RE = /\b(?:vou|vamos|vai|vao|iremos|ira|precisa|preciso|precisamos|quero|queremos|temos que|tem que|pedir|pedindo|solicit\w*|repetir|repeticao|marcar|agendar|trazer|traga)\b/;
const _EXAME_FRACO_RE  = /\b(?:fazer|faz|fazemos|realizar|pedido|novo|outro)\b(?! (?:um|dois|tres|\d+) (?:ano|mes|dia|semana))/;
const _EXAME_PASSADO_RE = /\b(?:mandou|pediu|fez|fiz|fizeram|fizemos|feito|feita|realizou|realizado|trouxe|trouxeram|ontem|ano passado|mes passado|em 20\d\d|ha \d+ (?:ano|anos|mes|meses)|faz (?:um|dois|tres|\d+) (?:ano|anos|mes|meses)|veio|deu|mostrou|resultado)\b/;
const _EXAME_NEGADO_RE = /\bnao (?:\w+ ){0,2}(?:precisa|preciso|vou|vamos|necessario|necessita|quero|pedir|fazer)\b|\bsem necessidade\b|\bdispensa\b/;

/**
 * Exames do catálogo que o médico PEDIU na fala. Determinístico: confere a
 * transcrição (já com a sigla OCT restaurada do ASR), não o modelo. É a rede
 * que impede o pedido de sumir da conduta quando o modelo o omite.
 *
 * @param {string} text - transcrição
 * @returns {Array<{id:string,label:string}>} na ordem do catálogo, sem repetição
 */
function detectaExamesPedidosNaFala(text) {
  if (typeof text !== 'string' || !text) return [];
  const norm = normalizeText(text);
  const out = [];
  for (const ex of EXAMES_CATALOGO) {
    const re = new RegExp(ex.re.source, 'g');
    let m;
    while ((m = re.exec(norm))) {
      const ini = Math.max(0, m.index - 55);
      const fim = Math.min(norm.length, m.index + m[0].length + 35);
      const janela = norm.slice(ini, fim);
      if (_EXAME_NEGADO_RE.test(janela)) continue;
      const futuro = _EXAME_FUTURO_RE.test(janela);
      const fraco  = _EXAME_FRACO_RE.test(janela) && !_EXAME_PASSADO_RE.test(janela);
      if (!futuro && !fraco) continue;
      let label = ex.label;
      if (ex.id === 'oct') {
        const reg = _OCT_REGIAO_RE.exec(norm.slice(m.index + m[0].length, m.index + m[0].length + 40));
        if (reg) label += ' ' + _OCT_REGIAO_LABEL[reg[1]];
      }
      out.push({ id: ex.id, label });
      break;
    }
  }
  return out;
}

/**
 * Detecta se uma CONDUTA REFRATIVA foi ditada na fala (prescrição, ajuste,
 * troca ou manutenção de óculos/grau/lentes). Subconjunto da conduta geral
 * que também satisfaz o requisito de tratamento no gate de captura.
 *
 * @param {string} text - transcrição (com ou sem acentos)
 * @returns {boolean}
 */
function detectaCondutaRefrativaNaFala(text) {
  const norm = normalizeText(text);
  if (CONDUTA_REFRATIVA_MARKERS.some(m => norm.includes(m))) return true;
  return CONDUTA_REFRATIVA_REGEXES.some(re => re.test(norm));
}

/**
 * Detecta se o TRATAMENTO já foi ditado na fala (prescrição/posologia ou
 * negativa explícita de tratamento).
 *
 * @param {string} text - transcrição (com ou sem acentos)
 * @returns {boolean}
 */
function detectaTratamentoNaFala(text) {
  const norm = normalizeText(text);
  if (TRATAMENTO_FALA_MARKERS.some(m => norm.includes(m))) return true;
  return TRATAMENTO_FALA_REGEXES.some(re => re.test(norm));
}

/**
 * Condicionante de encerramento: verifica se conduta e tratamento exigidos
 * pelo STOP_GATE já aparecem na fala. Usada pelo hook runner ANTES de
 * encerrar a gravação por gatilho de voz.
 *
 * @param {string} text - transcrição (com ou sem acentos)
 * @returns {{conduta: boolean, tratamento: boolean, ok: boolean}}
 */
function checkCondutaTratamentoCaptados(text) {
  const norm = normalizeText(text);
  const conduta    = !STOP_GATE.exigirConduta    || detectaCondutaNaFala(norm);
  // Conduta REFRATIVA satisfaz o requisito de tratamento: consulta de refração
  // pura não tem tratamento a ditar — a receita de óculos resolve a consulta.
  // Caso real 2026-07-15: gate bloqueou "alguma pergunta alguma duvida" com
  // "falta ditar TRATAMENTO" numa consulta só de óculos + lente de prova,
  // forçando o médico a usar "encerrar consulta".
  // Conduta de PROCEDIMENTO idem: a excisão/drenagem feita em consultório É o
  // tratamento da consulta (caso real 2026-07-16: calázio resolvido na hora,
  // nenhum colírio a ditar).
  const tratamento = !STOP_GATE.exigirTratamento
    || detectaTratamentoNaFala(norm)
    || detectaCondutaRefrativaNaFala(norm)
    || detectaCondutaProcedimentoNaFala(norm);
  return { conduta, tratamento, ok: conduta && tratamento };
}

/**
 * Detecta se o exame/refração ainda está em andamento verificando o FINAL
 * do texto (últimas 300 chars). Não verifica o texto inteiro para evitar
 * falsos positivos de frases mencionadas no histórico.
 *
 * @param {string} text - texto da transcrição (com ou sem acentos)
 * @returns {boolean}
 */
/**
 * A fala nomeia uma cirurgia ocular que NÃO é de catarata?
 *
 * Caso real 2026-09-02: a paciente disse que a cirurgia dos dois olhos foi de
 * PTERÍGIO. As formas genéricas de LIO_COMMANDS ("operou o olho", "operei os
 * olhos") não distinguem o tipo — sozinhas, escreveriam pseudofacia em olho
 * fácico. Este veto exige que a fala NÃO tenha nomeado outra cirurgia: quando o
 * tipo é dito e não é catarata, a lente não pode ser inferida.
 *
 * Só veta o que é AMBÍGUO: se a mesma fala cita catarata/lente/facectomia, o
 * paciente pode ter as duas histórias (pterígio antigo + catarata) e a evidência
 * específica prevalece.
 *
 * @param {string} text - texto normalizado (sem acentos, minúsculo)
 * @returns {boolean}
 */
const CIRURGIA_NAO_CATARATA_RE = /\b(pterigio|terigio|pinguecula|glaucoma|trabeculectomia|valvula|retina|vitrectomia|descolamento|transplante|ceratoplastia|ceratocone|crosslinking|cross\s?linking|estrabismo|palpebra|palpebras|blefaroplastia|ptose|calazio|refrativa|lasik)\b|miopia\s+a\s+laser/;
// "lente" SOLTA fica de fora, pelo mesmo motivo do guard equivalente no
// DecisionEngine (_LENTE_EVIDENCIA_RE): é a mesma palavra da lente de contato e da
// lente do óculos. Aceitá-la aqui cancelaria o veto justamente na consulta em que o
// médico pergunta sobre lente de contato a um paciente operado de pterígio.
const CIRURGIA_CATARATA_RE = /\b(catarat\w*|facectomia\w*|facoemulsifica\w*|lios?)\b|lente\s+intra|\b(?:a|as)\s+lentes?\s+(?:esta|estao|ta|tao|ficou|ficaram)\b|(?:coloc|bot|po[sô]|troc)\w*\s+(?:a|as|uma|duas|essa)?\s*lentes?/;

function cirurgiaNomeadaNaoCatarata(text) {
  const norm = normalizeText(text);
  return CIRURGIA_NAO_CATARATA_RE.test(norm) && !CIRURGIA_CATARATA_RE.test(norm);
}

function detectaExameEmAndamento(text) {
  const norm = normalizeText(text);
  const tail = norm.slice(-300);
  return EXAME_EM_ANDAMENTO_COMMANDS.some(cmd => tail.includes(cmd));
}

// ============================================================================
// DECLARAÇÃO DE COMPARECIMENTO — pergunta do médico + resposta do paciente
// ============================================================================
// Pedido do médico (2026-12-15): quando ele pergunta "Precisa de declaração de
// comparecimento?" e o paciente responde que precisa, a extensão insere o
// atestado padrão de comparecimento (manhã/tarde) e imprime. Resposta negativa
// ("não", "não preciso", "preciso não") ou ainda nenhuma resposta: nada.
//
// A fala é um texto corrido, sem marcação de quem fala. Por isso só vale a
// resposta que vem LOGO depois da pergunta (janela curta), e o "precisa" da
// própria pergunta nunca conta como sim. O achado aponta para o INÍCIO da
// pergunta: o runner aplica ali a negação ("você não precisa de declaração")
// e o condicional ("se precisar de declaração de comparecimento, me avisa").

// Verbo da pergunta logo antes de "declaração/atestado de comparecimento".
const _DECL_VERBO_PERGUNTA = '(?:precisa|precisar|precisaria|vai\\s+precisar|quer|queria|vai\\s+querer|deseja|necessita)';
// Erros de voz vistos no log real (2026-12-17): "decoracao de comparecimento".
// "atestado" e "comprovante" só valem COM "de comparecimento": "atestado"
// sozinho pode ser de afastamento (2026-12-18).
const _DECL_DOC = '(?:declaracao|declaracoes|decoracao|decoracoes|de\\s+claracao|atestado|atestados|comprovante)\\s+(?:de|do|da)\\s+comparecimento';
const _DECL_ARTIGO_PERGUNTA = '(?:(?:de|da|do|a|o|uma|um|de\\s+uma|de\\s+um|alguma|algum)\\s+)?';
const DECLARACAO_COMPARECIMENTO_PERGUNTA_RE = new RegExp(
  `\\b${_DECL_VERBO_PERGUNTA}\\s+${_DECL_ARTIGO_PERGUNTA}${_DECL_DOC}\\b`, 'g');
// Prefixo que transforma a frase em PERGUNTA (usado pelo stop ancorado).
const DECLARACAO_PERGUNTA_PREFIXO_RE = new RegExp(
  `\\b${_DECL_VERBO_PERGUNTA}\\s+${_DECL_ARTIGO_PERGUNTA}$`);
// Respostas afirmativas do paciente (texto normalizado, sem acentos).
// 2026-12-22: + "isso", "seria ótimo", "tá bom", "se puder", "precisaria",
// "obrigado(a)" (um "não" antes ou logo depois continua vencendo).
const DECLARACAO_RESPOSTA_SIM_RE = /\b(?:sim|preciso|precisa\s+sim|quero|queria|vou\s+precisar|vou\s+querer|pode\s+ser|pode\s+fazer|pode\s+sim|pode|por\s+favor|por\s+gentileza|claro|com\s+certeza|uhum|aham|seria\s+bom|seria\s+otimo|seria\s+otima|eu\s+preciso|precisaria|isso|ta\s+bom|ta|se\s+puder|se\s+possivel|obrigado|obrigada|pra\s+(?:o\s+)?trabalho|para\s+(?:o\s+)?trabalho)\b/;
const DECLARACAO_RESPOSTA_NAO_RE = /\b(?:nao|nem|dispenso|precisa\s+nao)\b/;
// Janela da resposta logo depois da pergunta (caracteres).
const DECLARACAO_RESPOSTA_JANELA = 80;
// O sim precisa começar nas primeiras palavras depois da pergunta (caracteres).
const DECLARACAO_RESPOSTA_INICIO_MAX = 30;

/**
 * A frase de comparecimento em `idx` é parte de uma PERGUNTA do médico
 * ("precisa de declaração de comparecimento?")? Nesse caso não é despedida:
 * o stop ancorado não deve encerrar antes de o paciente responder.
 * @param {string} src texto normalizado
 * @param {number} idx início da frase "declaracao/atestado de comparecimento"
 */
function ehPerguntaDeclaracaoComparecimento(src, idx) {
  if (typeof src !== 'string' || !(idx > 0)) return false;
  const prefixo = src.slice(Math.max(0, idx - 30), idx);
  return DECLARACAO_PERGUNTA_PREFIXO_RE.test(prefixo);
}

/**
 * Lê a resposta do paciente logo depois da pergunta.
 * @param {string} resto texto normalizado depois do fim da pergunta
 * @returns {'sim'|'nao'|null} null = ainda sem resposta reconhecível
 */
function _respostaDeclaracao(resto) {
  let r = String(resto || '').slice(0, DECLARACAO_RESPOSTA_JANELA)
    .replace(/[?!.,;:]/g, ' ').replace(/\s+/g, ' ').trim();
  // O próprio médico completando a pergunta: "... ou não?" / "... sim ou não?"
  r = r.replace(/^(?:(?:ou\s+)?sim\s+)?ou\s+nao\b\s*/, '');
  const sim = DECLARACAO_RESPOSTA_SIM_RE.exec(r);
  const nao = DECLARACAO_RESPOSTA_NAO_RE.exec(r);
  if (nao && (!sim || nao.index < sim.index)) return 'nao';
  if (!sim) return null;
  // A resposta vem logo depois da pergunta (primeiras palavras); um "sim" mais
  // adiante é de outro assunto da consulta.
  if (sim.index > DECLARACAO_RESPOSTA_INICIO_MAX) return null;
  // "preciso não", "quero não", "sim... não": negativa logo depois do sim.
  const depois = r.slice(sim.index + sim[0].length, sim.index + sim[0].length + 12);
  if (/^\s*nao\b/.test(depois)) return 'nao';
  return 'sim';
}

/**
 * Pedido de declaração de comparecimento: pergunta do médico seguida de
 * resposta AFIRMATIVA do paciente.
 * @param {string} text fala (crua ou normalizada)
 * @returns {Array<{idx:number,label:'sim'}>} idx = início da pergunta respondida com sim
 */
// O próprio médico diz que vai fazer/imprimir/dar a declaração: intenção
// explícita, vale sozinha (o "sim" do paciente nem sempre chega ao microfone).
// Verbo de intenção: futuro ("vou fazer", "vou estar fazendo"), presente
// ("faço", "estou fazendo", "imprimo") e "vou deixar/colocar" (2026-12-18).
const _DECL_VERBO_INF = '(?:fazer|imprimir|dar|passar|gerar|preparar|emitir|mandar|providenciar|deixar|colocar|soltar|liberar)';
const _DECL_VERBO_GER = '(?:fazendo|imprimindo|preparando|gerando|emitindo|providenciando|passando)';
const _DECL_VERBO_MEDICO =
  `(?:(?:vou|vamos|deixa\\s+eu|deixe\\s+eu|eu\\s+vou|ja\\s+vou|vou\\s+ja)\\s+(?:(?:te|lhe|ja|aqui|logo)\\s+)?(?:${_DECL_VERBO_INF}|estar\\s+${_DECL_VERBO_GER})` +
  `|(?:ja\\s+)?(?:estou|to|tou|eu\\s+estou|eu\\s+to)\\s+${_DECL_VERBO_GER}` +
  `|(?:ja\\s+|eu\\s+)?(?:faco|imprimo|preparo|emito|providencio))`;
// Até 5 palavras entre o verbo e o documento ("aqui pra senhora a sua"),
// nunca uma negação ("vou fazer o exame sem declaração...") nem o verbo de uma
// pergunta ("vou fazer seu exame, precisa de declaração...?" espera a resposta).
const _DECL_INTERVALO = '(?:\\s+(?!nao\\b|sem\\b|nunca\\b|ne\\b|precis|quer|querer|deseja|necessita)[a-z]+){0,5}?';
const DECLARACAO_MEDICO_FAZ_RE = new RegExp(
  `\\b${_DECL_VERBO_MEDICO}${_DECL_INTERVALO}\\s+${_DECL_DOC}\\b`, 'g');
// Depois da pergunta sem resposta reconhecível, o médico retoma o documento
// ("aproveitando essa declaração de comparecimento"): confirma o pedido.
// "... e a sua declaração de comparecimento" depois de outra entrega.
const DECLARACAO_MEDICO_E_RE = new RegExp(
  `\\b(?:e|e\\s+tambem|tambem|e\\s+ja)\\s+(?:(?:a|o|sua|seu|a\\s+sua|o\\s+seu|uma|um)\\s+)?${_DECL_DOC}\\b`, 'g');
const DECLARACAO_VERBO_MEDICO_RE = new RegExp(`\\b${_DECL_VERBO_MEDICO}\\b`);
const DECLARACAO_RETOMADA_RE = new RegExp(`\\b(?:essa|esta|sua|a)\\s+${_DECL_DOC}\\b`, 'g');
// Distância máxima (caracteres) entre a pergunta e a retomada.
const DECLARACAO_RETOMADA_JANELA = 400;

function detectaPedidoDeclaracaoComparecimento(text) {
  if (typeof text !== 'string' || !text) return [];
  const t = normalizeText(text);
  const achados = [];
  // 1) Intenção explícita do médico (não depende da pergunta).
  DECLARACAO_MEDICO_FAZ_RE.lastIndex = 0;
  let f;
  while ((f = DECLARACAO_MEDICO_FAZ_RE.exec(t)) !== null) {
    const depois = t.slice(f.index + f[0].length, f.index + f[0].length + 15);
    if (!/^\s*(?:nao|ne)\b/.test(depois)) achados.push({ idx: f.index, label: 'medico' });
  }
  // 1b) Documento somado a outra entrega do médico (2026-12-21): "vou fazer
  // sua receita do colírio e a sua declaração de comparecimento". O verbo
  // do médico precisa estar nos ~100 caracteres antes, sem negação no meio.
  DECLARACAO_MEDICO_E_RE.lastIndex = 0;
  let e;
  while ((e = DECLARACAO_MEDICO_E_RE.exec(t)) !== null) {
    const antes = t.slice(Math.max(0, e.index - 100), e.index);
    const v = antes.search(DECLARACAO_VERBO_MEDICO_RE);
    if (v === -1) continue;
    if (/\b(?:nao|sem|nunca)\b/.test(antes.slice(v))) continue;
    const depois = t.slice(e.index + e[0].length, e.index + e[0].length + 15);
    if (/^\s*(?:nao|ne)\b/.test(depois)) continue;
    const idx = Math.max(0, e.index - 100) + v;
    if (!achados.some(a => a.idx === idx)) achados.push({ idx, label: 'medico' });
  }
  DECLARACAO_COMPARECIMENTO_PERGUNTA_RE.lastIndex = 0;
  let m;
  while ((m = DECLARACAO_COMPARECIMENTO_PERGUNTA_RE.exec(t)) !== null) {
    const fim = m.index + m[0].length;
    // Só até a próxima pergunta (se o médico repetir, vale a resposta da nova).
    DECLARACAO_COMPARECIMENTO_PERGUNTA_RE.lastIndex = fim;
    const prox = t.slice(fim).search(DECLARACAO_COMPARECIMENTO_PERGUNTA_RE);
    DECLARACAO_COMPARECIMENTO_PERGUNTA_RE.lastIndex = fim;
    const resto = prox === -1 ? t.slice(fim) : t.slice(fim, fim + prox);
    const resp = _respostaDeclaracao(resto);
    if (resp === 'sim') { achados.push({ idx: m.index, label: 'sim' }); continue; }
    if (resp === 'nao') continue;
    // 2) Sem resposta reconhecível: retomada do documento pelo médico logo depois.
    const janela = resto.slice(0, DECLARACAO_RETOMADA_JANELA);
    DECLARACAO_RETOMADA_RE.lastIndex = 0;
    let r;
    while ((r = DECLARACAO_RETOMADA_RE.exec(janela)) !== null) {
      const depois = janela.slice(r.index + r[0].length, r.index + r[0].length + 15);
      if (/^\s*(?:nao|ne)\b/.test(depois)) continue;
      achados.push({ idx: fim + r.index, label: 'retomada' });
      break;
    }
  }
  // 3) Menção afirmativa de "comparecimento" (2026-12-22: o arquivo de erros
  // seguia mostrando "comparecimento dito, gatilho não disparou" com frases
  // fora dos padrões acima). Qualquer menção que NÃO seja pergunta ainda sem
  // resposta, negação, condicional ou documento recusado conta como pedido:
  // "aqui está sua declaração de comparecimento", "doutor, preciso de uma
  // declaração de comparecimento", "o senhor me dá um comprovante de
  // comparecimento?". O atestado de comparecimento não é dado clínico.
  const recusas = [];
  DECLARACAO_COMPARECIMENTO_PERGUNTA_RE.lastIndex = 0;
  let q;
  while ((q = DECLARACAO_COMPARECIMENTO_PERGUNTA_RE.exec(t)) !== null) {
    if (_respostaDeclaracao(t.slice(q.index + q[0].length)) === 'nao') recusas.push(q.index);
  }
  DECLARACAO_COMPARECIMENTO_PERGUNTA_RE.lastIndex = 0;
  const reMencao = /\bcomparecimento\b/g;
  let c;
  while ((c = reMencao.exec(t)) !== null) {
    // Início da expressão: até 2 palavras antes ("declaracao de", "comprovante do").
    const antes2 = /(?:\b[a-z]+\s+(?:de|do|da)\s+)$/.exec(t.slice(Math.max(0, c.index - 30), c.index));
    const ini = antes2 ? c.index - antes2[0].length : c.index;
    const prefixo = t.slice(Math.max(0, ini - 40), ini);
    // Pergunta do médico: tratada acima (vale o sim, a retomada ou nada).
    if (/\b(?:precisa|precisar|precisaria|quer|queria|querer|deseja|necessita)\b(?:\s+[a-z]+){0,3}\s*$/.test(prefixo)) continue;
    // Negação ou recusa logo antes: "não preciso de...", "sem essa declaração".
    if (/\b(?:nao|nem|sem|nunca|dispenso|dispensa|dispensada)\b(?:\s+[a-z]+){0,3}\s*$/.test(prefixo)) continue;
    // Condicional: "se precisar de declaração de comparecimento, me avisa".
    if (/\bse\s+(?:[a-z]+\s+){0,4}$/.test(prefixo + ' ')) continue;
    const depois = t.slice(c.index + c[0].length, c.index + c[0].length + 15);
    if (/^\s*(?:nao|ne)\b/.test(depois)) continue;
    // Documento já recusado numa pergunta anterior próxima.
    if (recusas.some(r => r < ini && ini - r <= DECLARACAO_RETOMADA_JANELA)) continue;
    if (!achados.some(a => Math.abs(a.idx - ini) < 60)) achados.push({ idx: ini, label: 'mencao' });
  }
  achados.sort((a, b) => a.idx - b.idx);
  return achados;
}

/**
 * Esqueleto da fala em volta da última menção de "comparecimento", para o
 * arquivo de erros: só palavras de uma lista fixa (verbos, artigos, nomes do
 * documento, sim/não) aparecem; qualquer outra vira "·". Assim dá para ver a
 * forma da frase sem levar fala do paciente para fora do Chrome.
 * @param {string} text fala
 * @returns {string} ex.: "· · vou · sua declaracao de comparecimento ·"
 */
const _DECL_ESQUELETO_PALAVRAS = new Set((
  'a o as os um uma sua seu suas seus essa esse esta este de do da e ja eu te lhe aqui ' +
  'vou vamos vai faco fazer fazendo faz imprimir imprimo dar da passar gerar preparar emitir mandar deixar ' +
  'estou to estar pode posso precisa preciso precisar precisaria quer quero queria deseja necessita ' +
  'declaracao declaracoes decoracao atestado atestados comprovante papel documento comparecimento presenca ' +
  'sim nao nem sem se claro isso ta bom obrigado obrigada favor por voce senhora senhor doutor doutora'
).split(/\s+/));
function esqueletoMencaoComparecimento(text) {
  try {
    const t = normalizeText(String(text || ''));
    const i = t.lastIndexOf('comparecimento');
    if (i === -1) return '';
    const antes = t.slice(0, i).split(/\s+/).filter(Boolean).slice(-8);
    const depois = t.slice(i + 'comparecimento'.length).split(/\s+/).filter(Boolean).slice(0, 4);
    return [...antes, 'comparecimento', ...depois]
      .map(w => _DECL_ESQUELETO_PALAVRAS.has(w.replace(/[^a-z]/g, '')) ? w.replace(/[^a-z]/g, '') : '·')
      .join(' ');
  } catch (_e) { return ''; }
}

// ============================================================================
// NAMESPACE EXPORTADO
// ============================================================================

const ClinicalTriggers = {
  normalizeText,
  STOP_COMMANDS,
  STOP_COMMANDS_CURTOS,
  STOP_COMMANDS_ANCORADOS,
  STOP_FORCAR_COMMANDS,
  STOP_SAUDACAO_COMMANDS,
  DESPEDIDA_CONTINUACAO_WORDS,
  isContinuacaoDespedida,
  DILATACAO_COMMANDS,
  DILATACAO_COMBOS,
  EXAME_EM_ANDAMENTO_COMMANDS,
  EXAMES_NORMAIS_COMMANDS,
  EXAME_BLEFARITE_COMMANDS,
  CATARATA_COMMANDS,
  LIO_COMMANDS,
  OPACIDADE_CAPSULA_COMMANDS,
  LENTE_LIMPA_COMMANDS,
  OLHO_IRRITADO_COMMANDS,
  RECEITA_OCULOS_COMMANDS,
  RECEITA_OCULOS_REGEX_A,
  RECEITA_OCULOS_REGEX_B,
  RECEITA_OCULOS_REGEX_C,
  matchReceitaOculosFlex,
  corrigirCompressaVoz,
  detectaTratamentoBlefariteNaFala,
  gelHigieneNaFala,
  detectaPedidoDeclaracaoComparecimento,
  ehPerguntaDeclaracaoComparecimento,
  esqueletoMencaoComparecimento,
  STOP_GATE,
  CONDUTA_FALA_MARKERS,
  CONDUTA_FALA_REGEXES,
  CONDUTA_REFRATIVA_MARKERS,
  CONDUTA_REFRATIVA_REGEXES,
  CONDUTA_PROCEDIMENTO_MARKERS,
  TRATAMENTO_FALA_MARKERS,
  TRATAMENTO_FALA_REGEXES,
  matchComboPair,
  CIRURGIA_NAO_CATARATA_RE,
  cirurgiaNomeadaNaoCatarata,
  detectaDilatacaoNaFala,
  detectaExameEmAndamento,
  detectaEncerramentoNaFala,
  detectaCondutaNaFala,
  detectaCondutaRefrativaNaFala,
  detectaCondutaProcedimentoNaFala,
  EXAMES_CATALOGO,
  detectaExamesPedidosNaFala,
  detectaTratamentoNaFala,
  checkCondutaTratamentoCaptados,
};

// UMD-style export — funciona em browser (script tag), Node tests e service worker.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = ClinicalTriggers;
}
if (typeof globalThis !== 'undefined') {
  globalThis.ClinicalTriggers = ClinicalTriggers;
} else if (typeof window !== 'undefined') {
  window.ClinicalTriggers = ClinicalTriggers;
} else if (typeof self !== 'undefined') {
  self.ClinicalTriggers = ClinicalTriggers;
}
