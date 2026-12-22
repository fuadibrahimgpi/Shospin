---
name: gatilhos-injecao-oftalmologia
description: >
  Define e mantém os gatilhos de voz e a lógica de injeção automática da
  extensão Chrome de oftalmologia (Shosp). Use esta skill sempre que o usuário
  precisar adicionar, remover ou corrigir gatilhos de voz (STOP_COMMANDS,
  DILATACAO_COMMANDS, EXAMES_NORMAIS_COMMANDS, EXAME_BLEFARITE_COMMANDS,
  CATARATA_COMMANDS, LIO_COMMANDS, OPACIDADE_CAPSULA_COMMANDS,
  OLHO_IRRITADO_COMMANDS, RECEITA_OCULOS_COMMANDS), ou quando houver problemas com injeção automática
  (biomicroscopia, fundoscopia, blefarite, receita olho irritado, conduta,
  tratamento). Também use quando a gravação parar cedo demais, não parar,
  ou quando um gatilho disparar no contexto errado. NÃO é a skill de entrada
  quando o tratamento saiu com remédio que o médico não prescreveu: isso é
  extração, e vai para conduta-tratamento-oftalmologia.
---

# Gatilhos de Voz e Injeção Automática

## Onde isso REALMENTE roda (autoridade)

> ⚠️ **As listas de gatilho que executam em produção estão em
> `config/clinical-triggers.js`** (namespace `ClinicalTriggers`). Os hooks que as
> usam estão em `scripts/sidepanel-hooks.js` e `scripts/sidepanel-hook-runner.js`;
> os textos injetados (`BIOMICROSCOPIA_NORMAL` etc.) em `scripts/sidepanel-constants.js`;
> a injeção em `scripts/sidepanel-injection.js`. Esta skill traz as regras e
> **exemplos** de cada lista, não as listas inteiras. Editar esta skill NÃO muda a
> extensão. Regra geral: `skills/user/README.md`.

## Visão Geral

A extensão usa o **Web Speech API** para monitorar o texto transcrito em tempo
real durante a gravação. Quando uma frase de gatilho é detectada, a extensão
executa uma ação automaticamente — sem parar a gravação (exceto STOP e DILATAÇÃO).

Todo texto é **normalizado antes da comparação**:
- Convertido para minúsculas
- Acentos removidos (`NFD + strip diacríticos`)
- Espaços múltiplos normalizados

> ⚠️ Por isso, todos os gatilhos devem ser escritos **SEM acentos** no código.

---

## MAPA DE GATILHOS

| Array | Tipo | Ação | Para gravação? |
|---|---|---|---|
| `STOP_COMMANDS` | Parada | Para gravação e inicia análise | ✅ Sim |
| `DILATACAO_COMMANDS` | Parada | Para gravação, omite conduta/tratamento | ✅ Sim |
| `EXAMES_NORMAIS_COMMANDS` | Injeção direta | Injeta biomicroscopia + fundoscopia normais | ❌ Não |
| `EXAME_BLEFARITE_COMMANDS` | Injeção direta | Injeta biomicroscopia blefarite + fundoscopia | ❌ Não |
| `OLHO_IRRITADO_COMMANDS` | Injeção direta | Injeta receita olho irritado | ❌ Não |
| `RECEITA_OCULOS_COMMANDS` | Injeção direta | Copia Refração Dinâmica para Receita de óculos (proteção campo a campo) | ❌ Não |
| `CATARATA_COMMANDS` | Flag passiva | Modifica lente na biomicroscopia → "catarata" | ❌ Não |
| `LIO_COMMANDS` | Flag passiva | Modifica lente → "pseudofacia, LIO transparente..." | ❌ Não |
| `OPACIDADE_CAPSULA_COMMANDS` | Flag passiva | Modifica lente → "pseudofacia, opacidade de cápsula..." | ❌ Não |
| `LENTE_LIMPA_COMMANDS` | Flag passiva (override) | Cancela a opacidade de cápsula na sessão ("a lente está limpa") | ❌ Não |
| `STOP_COMMANDS_ANCORADOS` | Parada condicional | Despedida que também é ditado de conduta; só vale no fim da fala (2s, cancelável) | ✅ Sim |
| `STOP_COMMANDS_CURTOS` | Parada condicional | Despedida curta ("tchau"); só vale no fim da fala | ✅ Sim |
| `STOP_SAUDACAO_COMMANDS` | Parada condicional | "bom dia" como despedida; fim da fala e fora do início da gravação | ✅ Sim |
| `STOP_FORCAR_COMMANDS` | Parada forçada | Ordem explícita ("encerrar a consulta"); ignora o gate de captura | ✅ Sim |
| `EXAME_EM_ANDAMENTO_COMMANDS` | Guard pré-análise | Instrução de exame nos últimos 300 caracteres ("olha para cima") adia a análise e guarda a transcrição como pausa armada do mesmo paciente (`detectaExameEmAndamento`, `sidepanel-audio.js`) | ❌ Não |
| `DILATACAO_COMBOS` | Co-ocorrência | Pares de palavras que juntos indicam dilatação (ex.: tropicamida + dilatar) | ✅ Sim |
| `CONDUTA_FALA_MARKERS` / `CONDUTA_FALA_REGEXES` | Gate de captura | Decisão clínica falada (retorno, encaminhamento, exame, óculos, cirurgia, alta); conta como conduta ditada | — |
| `CONDUTA_REFRATIVA_MARKERS` / `CONDUTA_REFRATIVA_REGEXES` | Gate de captura | Conduta refrativa (óculos, ótica): conta como conduta **e** satisfaz o tratamento, porque a receita resolve a consulta | — |
| `CONDUTA_PROCEDIMENTO_MARKERS` | Gate de captura | Procedimento em consultório ("vou resolver isso aqui"): conta como conduta **e** satisfaz o tratamento | — |
| `TRATAMENTO_FALA_MARKERS` / `TRATAMENTO_FALA_REGEXES` | Gate de captura | Prescrição ou posologia falada; negativa explícita ("não precisa de tratamento") também conta como captada | — |
| `EXAMES_CATALOGO` | Rede da conduta | Exames pedidos que a fala NOMEIA (OCT, campo visual, retinografia, mapeamento de retina…); um exame ditado e ausente da conduta é acrescentado por `_garantirExamesPedidosNaConduta`. Lê a fala, nunca o diagnóstico | — |

---

## PRIORIDADE DE EXECUÇÃO

A ordem de verificação é crítica para evitar conflitos:

```
1. FLAGS DE CRISTALINO (catarata / LIO / opacidade de cápsula)
   → verificadas PRIMEIRO para que a lente dinâmica esteja correta
   → ajustam a lente dinâmica e NÃO setam examesNormaisInjetados = true (quem seta são blefarite e exames normais)

2. BLEFARITE
   → prioridade sobre exames normais
   → guard: blefariteInjetada OU examesNormaisInjetados

3. EXAMES NORMAIS
   → guard: examesNormaisInjetados

4. OLHO IRRITADO
   → guard: receitaOlhoIrritadoInjetada

4.1. RECEITA DE ÓCULOS (independente)
   → guard: receitaOculosInjetada OU dilatacaoDetectada
   → lê Refração Dinâmica da tela e preenche apenas campos em branco na aba Receita de óculos

4.5. DILATAÇÃO (sem cooldown próprio — cooldown: 0)

5. STOP (sem cooldown — deve sempre funcionar)
```

> ⚠️ **Exclusão mútua**: blefarite e exames normais nunca disparam juntos.
> Blefarite seta `examesNormaisInjetados = true`, bloqueando o gatilho de normais.

---

## INJEÇÃO AUTOMÁTICA SUSPENSA (2026-11-10)

Os gatilhos acima decidem **quando** injetar; o `DecisionEngine` decide **se a análise pode ser injetada sozinha**. Se um guard falhar, o motor não carregar ou um campo vier em formato inesperado, a injeção automática do fim da consulta é suspensa: o painel mostra os campos com um aviso e a injeção passa a depender do botão. Isso vale também para o "Não era dilatação" (reprocessamento). Um gatilho que dispara não ultrapassa essa suspensão.

## TEXTOS INJETADOS

### Biomicroscopia Normal
```
AO: olho calmo, córnea transparente, câmara anterior formada,
pupila regular e reagente, cristalino transparente
```

### Biomicroscopia Blefarite
```
AO: hiperemia e espessamento da margem palpebral, telangiectasias
e disfunção de glândulas de meibômio; córnea transparente, câmara
anterior formada, pupila regular e reagente, cristalino transparente
```
> ⛔ **"com secreção espessa" saiu do template** (2026-08-04): é achado à parte
> (meibum expressível), só escrito quando o médico falou de secreção ou glândula
> entupida. No bloco padrão ela era afirmada em toda blefarite injetada.
> ⛔ **NÃO é texto de rotina** (2026-08-04, atualizado em 2026-12-10). Só entra
> automaticamente quando o médico DESCREVEU inflamação palpebral (blefarite/meibomite,
> pálpebra/bordo vermelho ou inflamado, crosta, caspa, descamação, secreção, glândulas
> entupidas, "pontinhos de inflamação"), achado leigo na margem/cílios ("cílios sujinhos",
> "sujeirinha/gordura/oleosidade/resíduo nos cílios ou pálpebra") OU prescreveu o
> **protocolo ativo completo** de blefarite (cuidado palpebral + colírio da blefarite,
> não apenas lubrificante).
> Prescrever shampoo, compressa ou higiene palpebral **isolados** (sem descrição nem
> colírio da blefarite) **não** autoriza o texto: `injectBlefarite` continua de pé
> (conduta e tratamento entram), a biomicroscopia fica **em branco** e o banner exibe
> aviso com **botões de 1 clique** ("Injetar blefarite" e "Injetar olho calmo (normal)"),
> preservando a lente dinâmica do paciente.
> Gate: `injectFlags.blefariteDescritaNoExame` (DecisionEngine).
> ✅ **"informação na pálpebra" conta como inflamação** (2026-08-05): o ASR troca
> "inflamação" por "informação" ("uma informaçãozinha na pálpebra" — achado real,
> suprimido). Vale só COLADA à pálpebra/bordo/cílios; "uma informação" solta, não.

### Fundoscopia Normal
```
FUNDOSCOPIA INDIRETA: AO retina aplicada, mácula em bom aspecto,
sem alteração do padrão vascular, escavação simétrica e fisiológica
```

### Lente dinâmica (prioridade: opacidade > LIO > catarata > padrão)
| Condição | Substitui "cristalino transparente" por |
|---|---|
| Catarata | `catarata` |
| LIO | `pseudofacia, LIO transparente e bem posicionada` |
| Opacidade de cápsula | `pseudofacia, opacidade de cápsula posterior` |

---

## REGRAS DE QUALIDADE DOS GATILHOS

### ✅ Bom gatilho:
- Longo o suficiente para não aparecer no meio de outra frase
- Específico ao contexto (exame, encerramento, diagnóstico)
- Inclui variações naturais de fala do médico

### ❌ Gatilho problemático:
- Muito curto (ex: `"tudo normal"`, `"pode sair"`) → dispara fora de contexto
- Presente em mais de uma lista → comportamento imprevisível
- Genérico demais (ex: `"bem irritado"`) → falso positivo na queixa do paciente

### Regras específicas por tipo:

**STOP_COMMANDS:**
- Frases de despedida/encerramento que o médico usa AO FIM da consulta
- Devem ser longas ou ter contexto claro (ex: "qualquer duvida me procura")
- ❌ Evitar: `"ate logo"`, `"boa sorte"`, `"um abraco"` → acompanhante pode dizer
- ❌ NUNCA colocar aqui frases que também são DITADO DE CONDUTA ("retorno em
  um ano", "pode trocar os oculos") — o próprio texto satisfaz o gate de
  captura e a gravação para NO MEIO da consulta → usar STOP_COMMANDS_ANCORADOS
- "posso ajudar"/"algo que possa ajudar" SEMPRE com "mais" ("posso ajudar em
  MAIS alguma coisa") — sem o "mais" aparecem no meio de explicações de conduta

**STOP_COMMANDS_ANCORADOS** (encerramentos-conduta — hook `stop_ancorado`):
- Frases legítimas de despedida que também aparecem no meio da consulta como
  ditado de conduta ("retorno em seis meses", "pode trocar os oculos") ou
  entrega de documento ("declaracao de comparecimento")
- Só valem quando são a ÚLTIMA coisa dita (`endAnchored`, 2s de espera,
  cancelamento se a fala continuar) — na lista forte paravam a gravação no
  meio da consulta (revisão 2026-07-16)

**STOP_COMMANDS_CURTOS** (despedidas curtas — hook `stop_curto`):
- Frases curtas/ambíguas ("tchau", "ta bom entao", "ate logo") que só valem
  como despedida quando estão NO FIM da fala (`endAnchored`)
- Stop agendado com 2s de espera — CANCELADO se a fala continuar
- Cancelamento agora exibe aviso visível: "⚠️ Encerramento cancelado"
- **Despedida em cadeia** (2026-07-17): se a continuação for só vocabulário de
  despedida ("ate daqui a pouquinho obrigada"), o stop é PRORROGADO em vez de
  cancelado (`isContinuacaoDespedida` em `clinical-triggers.js`) — vale para
  todos os hooks endAnchored (curto, ancorado, saudação)

**STOP_SAUDACAO_COMMANDS** (saudações-despedida — hook `stop_saudacao`):
- `"bom dia"`, `"boa tarde"`, `"boa noite"` usadas como despedida ("tá ok, bom dia")
- Dupla proteção: `endAnchored` (fim da fala + cancelamento) E `minSessionMs`
  (ignoradas nos primeiros 30 segundos da gravação — `minSessionMs: 30000`, quando são saudação de ABERTURA)
- Origem: caso real 2026-06-12 — consulta encerrada com "tá ok, bom dia" não
  disparou nenhum gatilho e precisou de parada manual

**DILATACAO_COMMANDS:**
- Devem combinar espera + localização física (ex: "esperar la fora")
- ❌ Evitar: `"esperar um pouco"` isolado → muito genérico

**EXAMES_NORMAIS_COMMANDS:**
- Devem indicar claramente que TODOS os exames estão normais
- ❌ Evitar: `"pressao normal"`, `"olho normal"` → só um exame

**OLHO_IRRITADO_COMMANDS:**
- Médico descrevendo o olho DO PACIENTE no exame
- ❌ Evitar: `"olho vermelho"`, `"bem irritado"` → paciente pode dizer na queixa

---

## LÓGICA DE INJEÇÃO — BLEFARITE

Quando `injectBlefarite = true`:

1. Injeta `BIOMICROSCOPIA_BLEFARITE` no campo de biomicroscopia
2. Injeta `FUNDOSCOPIA_NORMAL` no campo de fundoscopia
3. Preenche conduta e tratamento **APENAS** com o que o Gemini extraiu da consulta, depois
   de conferido pelos guards do `src/DecisionEngine.js`

> ⚠️ Nenhum gatilho de voz injeta tratamento de blefarite. O pacote padrão (compressa morna,
> higiene palpebral, `Tobramicina + dexametasona`, lubrificante, ômega 3) só aparece no
> tratamento item a item, conforme o médico **orientou na fala**: o guard
> `_guardBlefaritePadrao` padroniza o texto dos itens orientados e nunca cria item. A única
> exceção é a sequência dita compressas → higiene → colírio 3x/dia, que recebe o pacote com o
> colírio (`_guardBlefariteSequenciaPadrao`). Regras, textos e frequências:
> `skills/user/conduta-tratamento-oftalmologia/TRATAMENTO.md`, seção 7.

---

## LÓGICA DE INJEÇÃO — DILATAÇÃO (fila multi-paciente, 2 fases por paciente)

> **Rotina real do consultório (v5.1.5):** o paciente sai para dilatar e OUTRAS
> consultas acontecem enquanto o colírio faz efeito — inclusive outras
> dilatações. A extensão nunca fica "em espera": cada pausa vira um **slot
> independente** na fila persistida `_shospDilatacaoPausas`
> (`chrome.storage.local`, TTL 6h por slot, módulo `scripts/dilatacao-pausas.js`).
> O painel mostra a **sala de espera**: uma linha por paciente pausado, com
> rótulo (tipo + hora + título da aba do prontuário), botão **Retomar** próprio
> e **✕** para descartar.

### Fase 1 — pausa (`dilatacaoDetectada = true`)

1. Gravação para imediatamente
2. `conduta`, `tratamento`, `biomicroscopia` e `fundoscopia` são zerados (`null`)
   e `injectExamesNormais`/`injectBlefarite` são forçados a `false`
   (DecisionEngine `_guardDilatacao` + `_reconcileInjectFlags`)
3. A **ENTREVISTA é injetada imediatamente**: HDA/retorno, medicações em uso,
   antecedentes, alterações sistêmicas, antecedentes familiares e diagnóstico
   (se já mencionado)
4. Nasce um **slot novo na fila** com a transcrição da fase 1 e a identidade do
   prontuário aberto (URL/título da aba) — **mesmo quando não há dado clínico**
   ("pausa pura"): nada da entrevista se perde. Slots de outros pacientes já em
   dilatação **não são tocados** (o modelo antigo de chave única sobrescrevia)
5. Os dados de áudio injetados também são gravados no slot para re-injeção na
   fase 2 (caso o SHOSP descarte campos não salvos)

### Consultas intercaladas (enquanto o colírio faz efeito)

- Toda gravação sem retomada armada é **paciente NOVO**: nada da fila é
  anexado, mesclado — **nem apagado**. (Correção v5.1.5: a injeção de um
  paciente intercalado apagava a pausa de quem estava esperando.)
- Vários pacientes podem estar na sala de espera ao mesmo tempo; cada um tem
  seu slot e seu botão **Retomar**.

### Fase 2 — retorno da dilatação (armar o slot + nova gravação)

1. O médico clica em **Retomar** na linha do paciente que voltou (arma
   `retomar=true` naquele slot; no máximo UM slot armado por vez — armar um
   desarma o outro; há botão **Desarmar** para desfazer)
2. Ao processar a nova sessão, a transcrição do slot armado é anexada ANTES do
   texto atual, separada pelo marcador `[RETORNO DA DILATACAO]`
3. O Gemini analisa a consulta COMPLETA e agora extrai conduta, tratamento,
   biomicroscopia e fundoscopia normalmente (regra do marcador no prompt)
4. O marcador impede que o *"vai dilatar"* da fase 1 redetecte dilatação;
   os fallbacks de gatilho no código varrem apenas a cauda do texto da sessão
5. A injeção da fase 2 mescla os dados do slot nos campos vazios e **remove só
   aquele slot** ao concluir (injeção só de câmera no meio da fase 2 não
   consome o slot). Se o prontuário aberto difere do prontuário onde a pausa
   nasceu, um aviso é logado (sanidade anti-contaminação)

> ⚠️ O botão **Limpar** manual apenas DESARMA retomadas pendentes (paciente
> novo); as pausas dos demais pacientes ficam na fila — descarte individual
> pelo **✕** da sala de espera. O clearAll automático pós-injeção preserva tudo.
> Pausas com `motivo='exame'` (pausa manual no meio do exame, paciente ainda na
> sala) nascem ARMADAS: a gravação seguinte continua a mesma consulta.

---

## LÓGICA DE INJEÇÃO — EXAMES NORMAIS

Quando `injectExamesNormais = true` (ou gatilho global de exames normais):

- Injeta `BIOMICROSCOPIA_NORMAL` (com lente dinâmica)
- Injeta `FUNDOSCOPIA_NORMAL` **sempre** no caso global (não exige mais a palavra "fundo" na fala); só suprime a fundoscopia quando a menção é explicitamente restrita ao segmento anterior (`"biomicroscopia sem alterações"` sem citar fundo) ou quando já há achado de segmento posterior no diagnóstico/fala

---

## GATILHOS ATUAIS — EXEMPLOS POR LISTA

> A lista completa de cada gatilho está em `config/clinical-triggers.js`; aqui vão
> exemplos e o motivo das remoções. As listas de STOP abaixo estão completas na
> data desta revisão; as demais são **amostras**. O teste `[SKILL-SYNC-GATILHOS]`
> (`utils/integration-test.js`) garante que toda lista exportada é citada aqui pelo
> nome e que todo exemplo entre aspas existe de fato na lista do código. Frase
> removida do código deve sair do exemplo ou ir para uma linha `❌ REMOVIDA`.

### STOP_COMMANDS (encerramento da consulta — lista forte, para em 500ms)
```
Frases de ajudar        'algo mais que eu possa ajudar', 'algo mais que eu posso ajudar',
(sempre com "mais"):    'mais alguma coisa que eu possa ajudar', 'mais alguma coisa que eu posso ajudar',
                        'alguma coisa mais que eu possa ajudar', 'alguma coisa mais que eu posso ajudar',
                        'posso ajudar em mais alguma coisa', 'posso te ajudar em mais alguma coisa',
                        'posso ajudar em alguma coisa mais', 'posso ajudar em algo mais'
                        ❌ REMOVIDAS (2026-07-16): 'algo que (eu) poss(a|o) ajudar',
                           'posso ajudar em alguma coisa', 'posso ajudar alguma duvida'
                           → sem o "mais" aparecem no meio de explicações

Recepção:               'pode ir na recepcao', 'pode buscar na recepcao', 'pode pegar na recepcao',
                        'pode ir la na recepcao', 'pode ir ate a recepcao', 'pode ir para a recepcao',
                        'vai la para a recepcao', 'vai para a recepcao', 'vai ate a recepcao',
                        'pode ir la ate a recepcao', 'passa na recepcao', 'passe na recepcao',
                        'pode passar na recepcao', 'pegar a receita na recepcao', 'pode pegar la na recepcao',
                        'entregar na recepcao', 'entrega na recepcao',
                        'entregar isso na recepcao', 'entrega isso na recepcao'

Balcão                  'passar no balcao', 'passa no balcao', 'passe no balcao',
(2026-07-15/16):        'passar la no balcao', 'passa la no balcao', 'passe la no balcao',
                        'passa ai no balcao', 'passe ai no balcao',
                        'pode ir no balcao', 'pode ir la no balcao', 'pode ir ate o balcao',
                        'pode ir para o balcao', 'vai la no balcao', 'vai ate o balcao', 'vai para o balcao',
                        'entregar no balcao', 'entrega no balcao', 'entregar isso no balcao',
                        'entrega isso no balcao', 'buscar no balcao', 'busca no balcao',
                        'pegar no balcao', 'pega no balcao', 'pega la no balcao',
                        'pagar no balcao', 'paga no balcao', 'paga la no balcao'

Encerramento explícito: 'ate a proxima consulta', 'ate o proximo retorno', 'nos vemos em breve',
                        'ate o proximo ano', 'ate ano que vem', 'nos vemos ano que vem',
                        'ate daqui a um ano', 'ate daqui a seis meses', 'ate daqui a tres meses',
                        'a gente se ve depois', 'nos vemos depois', 'ate a proxima vez'

Dúvidas com ação        'qualquer duvida me procura', 'alguma duvida me procura',
(nunca pergunta         'alguma duvida pode me chamar', 'alguma duvida me chama',
aberta):                'qualquer coisa estamos ai', 'qualquer coisa estamos aqui',
                        'qualquer coisa pode chamar'
                        ❌ REMOVIDAS (2026-07-15): perguntas abertas ('alguma duvida',
                           'tem alguma pergunta'...) e variantes com "me liga"/"pode ligar"
                           → não fazem parte do fraseado do médico e disparavam no meio
                           da consulta (caso real: "alguma pergunta alguma duvida" seguido
                           de ~2 min de consulta)

Saída/farmácia:         'pode se retirar', 'pode ir embora', 'obrigado pela consulta',
                        'pode ir na farmacia', 'vai la na farmacia', 'pode ir la na farmacia',
                        'pode ir ate a farmacia', 'bom viagem', 'boa viagem'
```

### STOP_COMMANDS_ANCORADOS (hook `stop_ancorado` — endAnchored, 2s, cancelável)
```
Óculos/receita:         'pode fazer os oculos', 'pode comprar os oculos', 'pode trocar os oculos',
                        'vai fazer os oculos', 'pode ir pegar a receita', 'pode pegar a receita'

Retorno programado:     'retorno ano que vem', 'retorno no proximo ano', 'retorno daqui a um ano',
                        'retorno em um ano', 'retorno em 1 ano', 'retorno em seis meses',
                        'retorno daqui a seis meses', 'retorno em tres meses',
                        'volte no ano que vem', 'volte daqui a um ano', 'volte em um ano',
                        'volte em seis meses', 'volte daqui a seis meses', 'volte em tres meses'

Retorno condicional:    'volta aqui se nao melhorar', 'volta aqui se piorar', 'volta se nao melhorar',
                        'volta se piorar', 'pode voltar se nao melhorar', 'pode voltar se piorar',
                        'volta aqui se necessario', 'volta se necessario'

Documento:              'declaracao de comparecimento', 'atestado de comparecimento'
```
> Movidas da lista forte em 2026-07-16: são ditado de conduta — o próprio texto
> satisfaz o gate de captura e a gravação parava NO MEIO da consulta. Só casam
> quando são a última coisa dita; o stop é cancelado se a fala continuar.

### STOP_COMMANDS_CURTOS (hook `stop_curto` — endAnchored, 2s, cancelável)
```
'tudo bom entao', 'tudo certo entao', 'ta bom entao', 'foi um prazer',
'ate mais', 'ate logo', 'tchau'
```

### STOP_SAUDACAO_COMMANDS (hook `stop_saudacao` — endAnchored + ignoradas nos primeiros 30s)
```
'bom dia', 'boa tarde', 'boa noite'
```

### STOP_FORCAR_COMMANDS (ordem explícita à extensão — IGNORAM o gate de captura)
```
'pode encerrar a consulta', 'encerrar a consulta', 'encerrar consulta',
'finalizar a consulta', 'finalizar consulta', 'consulta finalizada',
'consulta encerrada', 'fim da consulta', 'fim de consulta',
'pode parar a gravacao', 'parar a gravacao', 'parar gravacao' (+ variantes de gênero)
```

### GATE DE CAPTURA (condicionante de encerramento)

Os stops de fim de consulta só encerram se **CONDUTA e TRATAMENTO** já tiverem
sido ditados na fala (`STOP_GATE` + `checkCondutaTratamentoCaptados`). Quando
bloqueia, o status mostra "⚠️ Falta ditar ..." e é preciso ditar o que falta e
repetir a despedida. Satisfazem o requisito de **tratamento** mesmo sem
prescrição:
- **Conduta REFRATIVA** — a receita de óculos resolve a consulta (2026-07-15)
- **Conduta de PROCEDIMENTO em consultório** — excisão de calázio, drenagem
  ("vou resolver isso aqui") — o procedimento É o tratamento (2026-07-16)

Válvula de escape: a **2ª despedida distinta** bloqueada na mesma sessão libera
o encerramento (provável marcador faltando). `encerrar consulta` ignora o gate.

### DILATACAO_COMMANDS
```
'esperar la fora', 'aguardar la fora', 'espera la fora', 'aguarda la fora',
'esperar um pouco la fora', 'esperar ali fora', 'espera ali fora',
'esperem la fora', 'esperarem la fora', 'leva ele la fora',
'vai precisar dilatar', 'precisa dilatar', 'vou dilatar',
'vai dilatar', 'dar uma dilatada', 'fazer a dilatacao',
'colirio para dilatar', 'efeito para dilatar', 'ja dilatei'
(≈104 frases — ver config/clinical-triggers.js)
```
> `DILATACAO_COMBOS` cobre co-ocorrências como `['tropicamida', 'pingar']`.
> ⚠️ Não entram: `'ja dilatou'` (frase do RETORNO da dilatação, re-disparava a pausa),
> `'dilata'` isolado e as formas de "pingar o colírio" (casavam prescrição de colírio).

### EXAMES_NORMAIS_COMMANDS
```
'seus exames estao todos normais', 'seus exames estao normais',
'seus exames estao otimos', 'seus exames estao bons',
'exames estao todos normais', 'exames estao normais', 'exames normais',
'biomicroscopia e fundoscopia normais', 'biomicroscopia e fundoscopia normal',
'biomicroscopia sem alteracoes', 'fundoscopia sem alteracoes',
'fundo de olho normal', 'fundo de olho sem alteracoes',
'seus olhos estao normais', 'olhos estao normais'
(+ variações — ver config/clinical-triggers.js)
```

### EXAME_BLEFARITE_COMMANDS
```
'blefarite', 'blefaromeibomite', 'meibomite',
'disfuncao de meibomio', 'palpebra inflamada',
'inflamacao palpebral', 'olho seco por blefarite'
(+ variações — ver config/clinical-triggers.js)
```

### CATARATA_COMMANDS
```
'tem catarata', 'com catarata', 'e catarata', 'uma catarata',
'catarata incipiente', 'catarata inicial', 'catarata madura',
'opacidade do cristalino', 'cristalino opaco'
```
> ⚠️ `'a catarata'` foi REMOVIDO (2026-06-15): substring genérico demais — disparava em
> qualquer menção histórica ("antes tinha a catarata"), causando falso positivo em pseudofácicos.

### LIO_COMMANDS
```
'lente intraocular', 'lente esta bem', 'lente ta bem',
'lente esta otima', 'lente ta otima', 'lente esta boa', 'lente ta boa',
'lente bem posicionada', 'lente no lugar',
'operou o olho', 'operou os olhos', 'ja operou o olho', 'ja operou os olhos',
'operou catarata', 'ja operou de catarata', 'operado de catarata', 'operada de catarata',
'fez cirurgia de catarata', 'fez a cirurgia de catarata', 'fez uma cirurgia de catarata',
'cirurgia foi bem', 'cirurgia ta otima', 'cirurgia deu certo',
'pseudofacico', 'pseudofaquico', 'lio bem posicionada', 'lio transparente'
(+ variações — ver config/clinical-triggers.js)
```
> ⚠️ `'cirurgia de catarata'` (sem "fez") foi REMOVIDO: ambíguo — dispara quando o médico
> *planeja* cirurgia futura, causando pseudofacia indevida em paciente fácico com catarata.
> REGRA: só entram frases que indicam cirurgia JÁ REALIZADA (passado/confirmado).

### OPACIDADE_CAPSULA_COMMANDS
```
'opacidade de capsula', 'capsula posterior opaca', 'capsulotomia', 'yag',
'opacificacao da capsula posterior', 'limpar a lente',
— linguagem leiga (2026-08-05):
'lente ta embacada', 'lente ta um pouquinho embacada', 'lente ta embacando',
'sujeirinha na lente', 'lente ta suja', 'embacamento na lente',
'vai precisar fazer uma limpeza', 'dar uma limpada na lente'
(+ variações — ver config/clinical-triggers.js)
```
> ⚠️ `'limpeza da lente'` (substantivo solto) foi REMOVIDO em 2026-06-18: casava o relato
> HISTÓRICO do paciente (*"já fiz a limpeza da lente"*). REGRA para frases de limpeza:
> o marcador de **futuro/necessidade** tem que estar DENTRO da string
> (`'vai precisar fazer uma limpeza'`), ou o objeto explícito (`'limpar a lente'`).
> Embaçamento/sujeira ficam ancorados em `lente`/`capsula` — `embacada` solto é a queixa
> de visão do paciente.
> `LENTE_LIMPA_COMMANDS` continua sendo o override definitivo: dito "a lente está limpa",
> a opacidade não dispara mais naquela sessão.

### OLHO_IRRITADO_COMMANDS
```
'seu olho esta bem irritado', 'seu olho esta irritado',
'seu olho ta irritado', 'seus olhos estao irritados',
'o senhor esta com o olho irritado', 'voce esta com o olho irritado',
'olho esta bem irritado', 'olhos estao irritados'
```

### RECEITA_OCULOS_COMMANDS
```
'vou fazer sua receita dos oculos', 'vou fazer sua receita de oculos',
'vou fazer so a receita dos oculos', 'vou fazer a receita dos oculos',
'vou fazer aqui a receita dos oculos',
'vou fazer a receita do seu oculos', 'vou fazer a receita nova do oculos',
'deixa eu fazer sua receita dos oculos', 'deixa eu fazer a receita dos oculos',
'deixe eu fazer sua receita dos oculos', 'deixe eu fazer a receita dos oculos',
'vou prescrever seu oculos', 'vou prescrever o seu oculos',
'deixa eu prescrever seu oculos', 'vamos prescrever os oculos'
(+ variações com "a sua", "so a", "de oculos", "do oculos", "dos seus oculos",
"receita nova" e "prescrever [a/sua receita de/do/dos] oculos" — ver config/clinical-triggers.js)
```
> Frase cativa dita após terminar de preencher a Refração Dinâmica: copia o grau
> (OD/OE + Adição + observação) para a aba `Receita de óculos`, **sem parar
> a gravação** e preenchendo apenas campos em branco. Na observação, inclui
> `Lentes multifocais` (ou `Lentes bifocais`, quando o checkbox `BIFOCAL` da
> Refração ou `tipoLenteNaFala` indicar bifocal) + `Medir distância interpupilar`
> **somente quando houver Adição preenchida (> 0)**; sem adição (vazia ou zero),
> escreve apenas `Medir distância interpupilar`, mesmo que a fala ou checkbox
> cite multifocal/bifocal. Bloqueia negação e frase
> condicional (`bloqueiaCondicional: true`) e não dispara após `dilatacaoDetectada`.
> Registra no console o comando que disparou (`[Hook] Receita de óculos disparada`)
> e o resultado da cópia/recusa/erro (`[ReceitaOculos]`).
>
> **Regra flexível (2026-12-11, `matchReceitaOculosFlex`)** — além da lista literal,
> o hook usa `matcher`: (A) vou/vamos/deixa/deixe + até 3 palavras + fazer/passar/
> imprimir/preparar/prescrever/escrever/dar + até 5 palavras + "receita" + até 5
> palavras + oculos/oculo/oclos/ocolos; (B) intenção + prescrever/receitar + oculos;
> (C) forma curta "vou fazer sua receita" **sem** óculos, só se óculos/grau/lente/
> refração/miopia etc. já foi dito antes, sem colírio/pomada/remédio/gotas/olho
> irritado num raio de ~100 caracteres antes e 6 palavras depois, e só depois de
> ouvir ≥2 palavras após "receita". Negação ou dúvida dentro do trecho também anulam.
> **2026-12-16:** "prescrição" vale como "receita" em A e C ("deixa eu só fazer a prescrição aqui"), e B aceita até 4 palavras de enchimento (aqui, então, agora, já, para/pra, senhora, você, o, um, seu, sua, novo) entre prescrever e óculos ("vou prescrever aqui o óculos multifocal"). Teste `[REC-VOZ-18]`.

> **2026-12-21:** óculos mantidos não copiam a refração. Forma C não dispara quando, nos 150 caracteres antes, há manutenção ("manter", "continua com o mesmo óculos", "não precisa trocar", "o grau não mudou") ou quando a receita é de outra coisa (lubrificante, xampu, compressa, ômega, vitamina, declaração, atestado, laudo, exame, encaminhamento, óculos escuros). No fim da consulta, a conduta só conta como prescrição se não falar em manutenção ("mantida a prescrição de óculos atual", "óculos em uso", "receita anterior/vigente", "dispensada") nem negar logo antes ou depois ("sem necessidade de nova prescrição de óculos", "receita de óculos não necessária"). Testes `[REC-VOZ-19]` e `[REC-FINAL-1]`.
> **Impressão automática (2026-12-14):** quando `RECEITA_OCULOS_IMPRIMIR = true`, após copiar ao menos um campo da Refração Dinâmica, a extensão clica automaticamente no botão de imprimir dentro de `#divCadastro-oculos` e confirma eventual modal do SHOSP (`[REC-FINAL-13]`).
> **Retentativa:** se a cópia falha (refração vazia, SHOSP sem resposta, F5
> pendente), `receitaOculosInjetada` volta a false e só uma frase NOVA (depois de
> `receitaOculosOffset`) tenta de novo. Testes `[REC-VOZ-13..17]` em utils/hooks-test.js.

### Tratamento da blefarite (hook `tratamento_blefarite`, 2026-12-11, rev. 2026-12-14)
> Sem frase decorada: `ClinicalTriggers.detectaTratamentoBlefariteNaFala` reconhece as
> ORIENTAÇÕES — compressa + xampu/shampoo/higiene/lavar ou limpar os cílios (calázio/terçol
> sem blefarite e compressa negada não contam; "com pressas" é corrigido para compressa).
> Hook tipo flag: na 1ª detecção arma uma **janela fixa de 12 s** (`BLEF_TRAT_ESPERA_MS`);
> falas seguintes sobre outros assuntos **não** reiniciam o cronômetro (apenas atualizam a
> variante caso um colírio seja ditado dentro do prazo). Se a consulta encerrar antes dos 12 s,
> `flushReceitaBlefaritePendente` insere a receita automaticamente no `onstop` (fora de
> dilatação); `StateManager.resetSession()` e descartes cancelam o timer pendente. Insere o
> TEXTO PADRÃO do SHOSP pelo nome exato (`RECEITA_BLEFARITE_MODELOS`):
> `RX BFL CRM CMP OMG` (simples) ou `RX XPM MXT CRM CMP OMG` (colírio: colírio/pingar 3x
> ou de 8/8 h, antibiótico E corticoide por palavra ou léxico, ou "associação"; uma classe só
> ou colírio negado ficam no simples). Ação `injectReceitaTextoPadrao`; imprime logo depois de inserir (`RECEITA_BLEFARITE_IMPRIMIR`, 2026-12-11).
> Um disparo por consulta, compartilhado com o olho irritado; falha libera nova orientação
> (`receitaBlefariteOffset`). Testes `[BLEF-TRAT-1..10]`, `[REC-BLEF-IMPR-1]`, `[REC-BLEF-ONSTOP-1]` e `[DE-COMPRESSA-VOZ-1]`.
> Seleção do modelo (`_escolherTextoPadraoReceita`, src/content.js): botão VISÍVEL, menu ligado a ele
> (aria-controls) ou **menu flutuante** novo (`position: fixed`, visibilidade por bounding box e
> comparação antes/depois do clique, com `mousedown`/`mouseup` se `.click()` não abrir), espera
> até 4 s a lista carregar; sem achar, fecha o menu e o painel loga o diagnóstico. O seletor
> antigo lia os menus de fonte/tamanho do editor (log 2026-12-11) e ignorava menus flutuantes
> sem `aria-controls` (log 2026-12-14). Testes `[TEXTO-PADRAO-1..2]`.
> "blefalite" (erro de voz) é lido como blefarite (normalizeText e DecisionEngine).
> **Só higiene palpebral + lubrificante (2026-12-15):** sem compressa, higiene (xampu/shampoo/
> higiene/lavar ou limpar cílios ou pálpebras) e lubrificante (palavra ou marca do léxico) ditos
> a até ~250 caracteres um do outro dão a variante `higiene`, texto padrão `RX XMP CRM` (nome
> conferido na lista do SHOSP em 2026-12-15; `data.modelo` também aceita lista de grafias).
> Não vale com compressa válida na mesma orientação (pacote completo), lubrificante negado,
> relato do que já usa ("está usando higiene e lubrificante") ou colírio de antibiótico +
> corticoide. Mesma janela de 12 s, impressão e disparo único. Testes `[BLEF-HIG-1..4]`, `[REC-BLEF-HIG-1]`.

### Declaração de comparecimento (hook `declaracao_comparecimento`, 2026-12-15)
> Pergunta do médico + resposta do paciente. Pergunta: verbo de pergunta (precisa, vai
> precisar, quer, deseja, necessita) + "declaração/atestado de comparecimento". Resposta: só
> vale um SIM nas primeiras palavras logo depois da pergunta (sim, preciso, precisa sim, quero,
> vou precisar, pode fazer, pode ser, por favor, claro, com certeza, uhum). "Não", "não
> preciso", "preciso não", "não, obrigado" ou nenhuma resposta: nada. "... ou não?" do próprio
> médico é descartado antes de ler a resposta. Negação antes da pergunta ("você não precisa de
> declaração") e condicional ("se precisar de declaração, me avisa") não disparam.
> Ação: aba Atestados → "Adicionar atestado padrão" do primeiro bloco VAZIO → nome exato
> `ATESTADO DE COMPARECIMENTO MANHA` (antes das 12h no relógio da máquina) ou
> `ATESTADO DE COMPARECIMENTO TARDE` (12h em diante) → "Imprimir" do MESMO bloco → prévia
> em PDF impressa. Nunca o genérico `ATESTADO DE COMPARECIMENTO`; nunca sobrescreve bloco
> preenchido; não repete se o mesmo atestado já está na ficha. Disparo único por consulta;
> falha libera nova tentativa com pergunta NOVA. A pergunta no fim da fala não encerra a
> gravação (`ignorarFim` do `stop_ancorado`); a entrega ("aqui está sua declaração de
> comparecimento") continua encerrando. Testes `[DECL-1..10]`, `[ATEST-COMP-1..6]`.
> **Rev. 2026-12-17 (log real, não disparou):** aceita o erro de voz "decoracao de
> comparecimento"; o médico dizendo que vai fazer/imprimir/dar a declaração dispara sozinho;
> pergunta sem "sim" reconhecível + retomada do médico ("aproveitando essa declaração de
> comparecimento") em até ~400 caracteres dispara. Resposta "não" segue bloqueando a retomada.
> **Rev. 2026-12-18 (ainda não saía):** o hook lê também o texto PROVISÓRIO (`incluiInterim`):
> a frase costuma ser a última, e o `stop_ancorado` (que lê o provisório) parava a gravação
> antes de ela virar texto final, então o atestado nunca disparava. Intenção do médico aceita
> presente e gerúndio ("faço", "estou fazendo", "vou estar fazendo", "vou deixar"), até 5
> palavras entre verbo e documento (sem negação nem verbo de pergunta no meio), artigos
> masculinos ("o/um/seu atestado"), "comprovante de comparecimento" e "do comparecimento".
> "Atestado" sem "de comparecimento" NÃO dispara (pode ser afastamento). Falhas da inserção e
> "comparecimento dito sem disparo" vão para o arquivo de erros. Testes `[DECL-11..13]`.
> **Rev. 2026-12-21 (arquivo de erros: "comparecimento dito, gatilho não disparou"):** só o
> "não" colado ao verbo nega (`negacaoSoImediata`): o "não" do paciente a uma pergunta
> anterior ("mais alguma dúvida? não. então vou fazer sua declaração") bloqueava. O hook é
> avaliado mesmo quando outro inject dispara na mesma fala (`sempreAvaliar`), antes do stop.
> "... e a sua declaração de comparecimento" depois de outra entrega do médico vale. No
> encerramento da gravação, `resgatarAtestadoNoEncerramento` relê a fala final com as mesmas
> proteções e dispara o atestado se ele ficou para trás. Testes `[DECL-14..15]`.
> **Rev. 2026-12-22 (5.1.7 ainda registrava "dito sem disparo"):** qualquer menção AFIRMATIVA
> de "comparecimento" dispara ("aqui está sua declaração", "doutor, preciso de uma
> declaração", "me dá um comprovante de comparecimento"), exceto pergunta ainda sem resposta,
> negação/recusa ("não preciso", "sem", "dispensa") até 3 palavras antes, condicional ("se
> precisar...") e documento já recusado numa pergunta próxima. Resposta SIM ampliada ("isso",
> "seria ótimo", "tá bom", "pode", "se puder", "obrigado"). Quando nada casa, o arquivo de erros
> grava o esqueleto da frase (só palavras de lista fixa, o resto vira "·"). Testes `[DECL-16..17]`.

### LENTE_LIMPA_COMMANDS
```
'lente esta limpa', 'lente ta limpa', 'lente limpa', 'lentes estao limpas',
'capsula limpa', 'capsula posterior limpa', 'capsula transparente'
(+ variações — ver config/clinical-triggers.js)
```
> Override da opacidade: dita uma destas, a flag de opacidade de cápsula disparada
> por histórico é cancelada naquela sessão.

### EXAME_EM_ANDAMENTO_COMMANDS
```
'olha para baixo', 'olha para cima', 'encosta o queixo', 'nao pisca',
'tampa o olho', 'melhor assim ou assim', 'primeira ou segunda'
(+ variações — ver config/clinical-triggers.js)
```
> Só a cauda da fala conta (últimos 300 caracteres). Se a gravação para com o exame
> em curso, a análise é adiada e a transcrição vira pausa ARMADA (`motivo='exame'`):
> a próxima gravação continua a mesma consulta. Não vale se a dilatação ou o
> encerramento já foram detectados.

---

## COMO ADICIONAR UM NOVO GATILHO

1. Identificar qual lista corresponde à ação desejada
2. Escrever a frase **SEM acentos** (normalizeText já remove, mas evita confusão)
3. Verificar se a frase **não aparece em outras listas** (conflito)
4. Verificar se a frase **não aparece naturalmente no meio de consultas** —
   se aparecer mas for despedida legítima no fim (frase de conduta, documento),
   colocar em `STOP_COMMANDS_ANCORADOS`, nunca na lista forte
5. Adicionar variações naturais de fala (ex: `"ta"` e `"esta"`, `"voce"` e `"o senhor"`,
   `"passa"`, `"passar"` E `"passe"` — caso real 2026-07-16)

---

## CASOS DE REFERÊNCIA

### Caso 1 — Médico encerra com frase não mapeada
**Sintoma:** gravação não para, médico clica manualmente
**Solução:** identificar a frase de encerramento do médico e adicionar em `STOP_COMMANDS`
**Exemplo resolvido:** *"posso ajudar em alguma coisa mais"*, *"só entregar na recepção"*

### Caso 2 — Gatilho dispara no meio da consulta
**Sintoma:** gravação para cedo ou injeção acontece antes da hora
**Causa provável:** frase muito curta ou genérica
**Solução:** remover o gatilho problemático ou torná-lo mais específico
**Exemplo resolvido:** `"tudo normal"` removido pois aparecia fora de contexto

### Caso 3 — Blefarite injeta tratamento padrão sem prescrição
**Sintoma:** o tratamento padrão da blefarite aparecia mesmo sem o médico prescrever
**Causa:** lógica antiga preenchia o campo vazio com um texto fixo, sem olhar a resposta do Gemini
**Solução atual:** o texto fixo não existe mais (as constantes foram removidas em 2026-11-15); o tratamento vem só da fala, conferido pelos guards. Se um colírio aparecer sem ter sido prescrito, o problema é da skill de conduta (`TRATAMENTO.md`, seção 7), não dos gatilhos

### Caso 4 — STOP não dispara em consultas após a primeira da sessão ⭐
**Sintoma:** gatilho de encerramento não dispara a partir da 2ª consulta, médico precisa clicar manualmente
**Causa:** `consultaEncerradaDetectada` era setada como `true` na 1ª consulta e **não era resetada** em `StateManager.resetSession()`. O guard do hook STOP (`(s) => s.consultaEncerradaDetectada`) bloqueava todos os disparos subsequentes na mesma sessão do Chrome.
**Arquivo corrigido:** `scripts/state-manager.js` — adicionado `consultaEncerradaDetectada = false` no bloco de reset de flags
**Data:** 2026-05-11

### Caso 5 — Dilatação falsa disparada ao prescrever colírio de blefarite ⭐
**Sintoma:** Hook de dilatação dispara com cmd `"pingar o colirio"` quando médico está prescrevendo tratamento de blefarite (3x/dia), interrompendo a consulta prematuramente
**Causa:** `'pingar o colirio'`, `'vou pingar o colirio'`, `'pingar colirio'` e `'vou pingar os colirios'` eram genéricos demais — aparecem tanto em prescrição de blefarite quanto em dilataçcão
**Arquivo corrigido:** `config/clinical-triggers.js` — removidas as 4 variantes genéricas. Mantidas apenas formas que combinam dilation explícita: `'vou pingar para dilatar'`, `'vou colocar o colirio para dilatar'`
**Data:** 2026-05-11

### Caso 7 — Biomicroscopia injeta "catarata" em paciente pseudofácico ⭐
**Sintoma:** Campo de biomicroscopia mostra "catarata" para paciente que já fez facectomia (pseudofácico)
**Causa:** Duas falhas combinadas:
  1. `'a catarata'` em CATARATA_COMMANDS casava por substring em qualquer menção histórica da consulta ("antes tinha a catarata", "a cirurgia resolveu a catarata"), setando `catarataDetectada = true`
  2. LIO_COMMANDS não continha variantes das frases reais do médico ("lente tá ótima", "cirurgia tá ótima"), então `lioDetectada` ficava `false`; como `getBiomicroscopiaComLente()` prioriza LIO > catarata, o resultado final foi "catarata" indevido
**Arquivo corrigido:** `config/clinical-triggers.js` — removido `'a catarata'`; adicionadas variantes em LIO_COMMANDS: `'lente ta otima'`, `'lente esta otima'`, `'lente ta boa'`, `'cirurgia ta otima'`, `'cirurgia foi bem'`, `'cirurgia deu certo'`, `'operou o olho'`, `'operou os olhos'`
**Data:** 2026-06-15

### Caso 8 — STT morto no fim da consulta engole TODAS as despedidas ⭐
**Sintoma:** médico disse "boa tarde", "passe no balcão" e até "encerrar a consulta" e nada parou — nenhuma linha `[HookRunner]` no log da sessão inteira: as frases nunca viraram texto
**Causa:** reconhecimento de voz degradado/morto no trecho final (ciclos de restart do Web Speech + erros no-speech em sequência + backoff de 3s); o status seguia mostrando "Gravando..." sem nenhum indício de que o áudio não estava chegando. Agravante: "**passe** no balcão" nem existia na lista (só 'passa'/'passar')
**Correções:**
  1. Aviso visual de captura morta — após 30s sem fala reconhecida o status mostra "⚠️ Sem fala há Xs — verifique o microfone antes da despedida" (`sidepanel-audio.js`, `SEM_FALA_AVISO_MS`)
  2. Variantes adicionadas: 'passe/paga/pega/busca no balcao', 'passa ai no balcao', 'passe na recepcao'
  3. Marcadores de conduta de PROCEDIMENTO em consultório (calázio "vou resolver isso aqui") — sem eles o gate bloquearia a despedida mesmo capturada
**Regra prática:** se a despedida não parar a gravação e o status ainda disser "Gravando...", a frase NÃO foi ouvida — aproximar-se do microfone e dizer "encerrar consulta"
**Data:** 2026-07-16

### Caso 9 — Despedida em cadeia cancela o próprio stop ⭐
**Sintoma:** médico encerrou com "tá bom então até daqui a pouquinho obrigada": o `stop_curto` "ta bom entao" foi detectado mas CANCELADO ("a fala continuou após a despedida curta"); como "até daqui a pouquinho" e "obrigada" não são gatilhos, nada re-disparou e foi preciso o "consulta encerrada" forçado. Mesmo padrão na sessão anterior: "bom dia" cancelado 2x — o "tchau" final salvou por acaso
**Causa:** a mecânica endAnchored tratava QUALQUER continuação de fala como cancelamento, mas despedidas reais vêm em cadeia ("tá bom então → até daqui a pouquinho → obrigada"). Mapear cada cauda como gatilho novo não escala — as variações são infinitas
**Correção:** quando a fala continua após uma despedida ancorada, o runner verifica se a continuação é composta APENAS de vocabulário de despedida (`DESPEDIDA_CONTINUACAO_WORDS` + `isContinuacaoDespedida` em `config/clinical-triggers.js`, limite de 12 palavras). Se for, o timer de 2s é PRORROGADO (log "STOP prorrogado — a despedida continuou"); se houver qualquer palavra clínica, cancela como antes. Auto-corretivo: uma cadeia que virar conteúdo clínico em evento posterior ainda cancela
**Arquivos:** `config/clinical-triggers.js` (vocabulário + helper), `scripts/sidepanel-hook-runner.js` (`_maybeCancelAnchoredStop` prorroga; `_armStopTimer` extraído). Testes `[STOP-CURTO-6..8]`, `[STOP-ANCORADO-CADEIA-1]`, `[STOP-SAUDACAO-CADEIA-1]` em `utils/hooks-test.js`
**Data:** 2026-07-17

### Caso 7c — Derivação por diagnóstico marca catarata a partir de menção HISTÓRICA ⭐
**Sintoma:** Biomicroscopia injeta "catarata" em paciente pseudofácica (facectomia por catarata traumática). Log 2026-07-17: `[Catarata] Flag derivada do diagnóstico (gatilho de voz não disparou): (grau não especificado)` — nenhum gatilho de voz de catarata/LIO disparou; a flag veio do fallback de reconciliação pelo diagnóstico do Gemini
**Causa:** Duas falhas combinadas (terceira variação do tema do Caso 7, agora pelo caminho da derivação por diagnóstico):
  1. `parseCatarataFromDiagnostico()` detectava a palavra solta `\bcatarata\b` em qualquer lugar do texto — inclusive dentro do qualificador histórico `"H530 - Ambliopia OD (pós-cirurgia de catarata traumática)"`, que descreve a CAUSA passada da ambliopia, não achado atual. As exclusões só cobriam catarata secundária/H26.4/cápsula posterior
  2. A proteção por LIO do guard (não deriva catarata se `lioDetectada`) falhou porque o gatilho de voz de LIO não disparou: o STT quebrou "catarata" em "catara ta" E a variante falada foi "fez **uma** cirurgia de catarata" — LIO_COMMANDS só tinha 'fez'/'fez a'
**Arquivos corrigidos:** `scripts/sidepanel-constants.js` — `parseCatarataFromDiagnostico()` agora remove os trechos de contexto cirúrgico ('cirurgia de catarata', 'operad[ao] de catarata', 'facectomia') antes da detecção; um diagnóstico real sobrevive por CID H25/H26.0–3 ou pela palavra fora desses contextos. `config/clinical-triggers.js` — adicionado `'fez uma cirurgia de catarata'` em LIO_COMMANDS. Testes `[CAT-DX-7..8]` em `utils/hooks-test.js`
**Data:** 2026-07-17

### Caso 7d — "cristalino transparente" em paciente pseudofácica (o placeholder virou a afirmação) ⭐
**Sintoma:** paciente relatou cirurgia de catarata AO há 1 ano e o médico confirmou a lente boa; a biomicroscopia injetada afirmou **"cristalino transparente"** — um olho sem cristalino descrito como tendo cristalino (log 2026-08-03)
**Causa:** três falhas em série:
  1. O **prompt** mandava terminar TODA linha com `cristalino transparente` ("o sistema substitui automaticamente"). O modelo sabia da pseudofacia — o próprio raciocínio dizia "mantendo 'cristalino transparente' como placeholder" — e ainda assim escreveu a contradição
  2. Nenhum gatilho de LIO disparou: quem falou foi a **paciente, em 1ª pessoa** ("eu fiz a cirurgia de catarata tem um ano") e LIO_COMMANDS só tinha as formas de 3ª pessoa (`fez`/`fez a`/`fez uma cirurgia de catarata`)
  3. Não havia rede determinística: a derivação por diagnóstico só cobre catarata, e esta consulta nem emitiu `Z96.1` (CIDs foram H401/H524/H010) — a cirurgia estava em `antecedentes_oftalmologicos`
**Correções:**
  1. `src/gemini-interview-agent.js` — o placeholder deixou de ser regra absoluta: agora é o caso **fácico**, com exceção obrigatória para o olho pseudofácico (escreve `pseudofacia, LIO transparente e bem posicionada` direto na linha), lista de evidências de cirurgia JÁ realizada e regra de lateralidade + exemplos
  2. `config/clinical-triggers.js` — LIO_COMMANDS ganhou a fala do paciente: `fiz (a/uma) cirurgia de catarata`, `operei de catarata`, `operei a catarata`, `operei o olho(s)`, `fui operad[ao] de catarata`
  3. `scripts/sidepanel-constants.js` — nova `parsePseudofaciaFromDados()` (lê `antecedentes_oftalmologicos` + `diagnostico` + `biomicroscopia`, ignora cirurgia planejada e negativas) e `getBiomicroscopiaComLente()` ganhou **guard de texto misto** (não converte o placeholder do olho fácico quando a outra linha já afirma LIO) e **lateralidade** via `SessionFlags.lioLado`
  4. `scripts/sidepanel-injection.js` — reconciliação de pseudofacia antes da de catarata; só liga a flag com o **lado conhecido**, senão apenas avisa no console
**Regra que ficou:** o texto do modelo é a decisão da lente; o runtime é rede de segurança. Pseudofacia sem lado definido **não** substitui nada — placeholder visível é melhor que cirurgia inventada no olho são.
**Testes:** `[LENTE-5..8]` e `[PSEUDO-1..7]` em `utils/hooks-test.js`
**Data:** 2026-08-03
**Desdobramento (2026-08-04):** a mesma consulta também saiu com `H524 - Presbiopia` num
paciente pseudofácico AO. Olho sem cristalino não tem acomodação a perder — veto de
presbiopia por pseudofacia **bilateral** no prompt e no `_guardPresbiopiaObrigatoria`
(`src/DecisionEngine.js`), usando a lateralidade de `parsePseudofaciaFromDados()`.
Ver `transcricao-consulta-oftalmologia/SKILL.md` → "FLAGS DE DIAGNÓSTICO — Presbiopia".

### Caso 7b — Regressão do Caso 7: catarata vence LIO quando ambas as flags disparam ⭐
**Sintoma:** Biomicroscopia injeta "catarata" em paciente pseudofácico (consulta 2026-06-30: log mostrou `[Hook] Flag: catarata detectada` + `[Hook] Flag: LIO detectada`; o CID veio correto — `Z961 - Presença de lente intra-ocular` — mas a lente da biomicroscopia veio "catarata")
**Causa:** Uma mudança não commitada em `getBiomicroscopiaComLente()` inverteu a prioridade documentada do Caso 7. O código passou a usar `if (lioDetectada && !catarataDetectada) return LIO; if (catarataDetectada) return catarata`, fazendo **catarata vencer LIO** quando as duas flags disparam. A justificativa do comentário (cirurgia futura ativando LIO) já estava obsoleta — `'cirurgia de catarata'` foi removido de LIO_COMMANDS, então uma flag LIO ativa só significa pseudofacia confirmada (sem cristalino natural → impossível ter catarata).
**Arquivo corrigido:** `scripts/sidepanel-constants.js` — restaurada a prioridade **LIO > catarata** (`if (lioDetectada) return LIO`). Adicionados testes de regressão `[LENTE-1..4]` em `utils/hooks-test.js` cobrindo a resolução de lente (incl. catarata+LIO → LIO vence).
**Data:** 2026-06-30

### Caso 6 — injectAll injeta dados de áudio durante pausa de dilatação ⭐
**Sintoma:** Quando a câmera captura OCR enquanto a dilatação está pendente, o `injectAll()` chamado pela câmera encontra `audioData` setado (por `displayAudioResults`) e injeta conduta/tratamento de uma consulta que ainda não terminou
**Causa:** `injectAll()` não tinha guard para `dilatacaoDetectada` — apenas `processAudioInBackground` bloqueava o caminho de áudio, mas o caminho de câmera contornava esse bloqueio
**Arquivo corrigido:** `scripts/sidepanel-injection.js` — adicionado guard no topo de `injectAll()`: quando `dilatacaoDetectada=true`, o áudio é temporariamente removido e apenas a câmera é injetada; o `audioData` é restaurado para injeção manual ao final da consulta
**Data:** 2026-05-11

### Caso 10 — Fundoscopia normal não injetada porque o ASR comeu a palavra "fundo" ⭐
**Sintoma:** consulta 2026-08-05 17:54 — médico declarou os exames normais ("o resto tá tudo tranquilo... normal"), a biomicroscopia normal entrou e o campo de **fundoscopia ficou vazio**.
**Causa:** o bloco de exames normais do `injectAll()` só injetava `FUNDOSCOPIA_NORMAL` se `SessionFlags.fundoscopiaDetectada || mencionouFundoNaFala`, e `mencionouFundoNaFala` era um `includes('fundo')` cru na transcrição. A fala do médico não sobreviveu ao reconhecimento — o ASR devolveu "produção normal" onde provavelmente havia "escavação normal". Ampliar o léxico não resolveria: a palavra simplesmente não chega ao texto.
**Correção:** `scripts/sidepanel-injection.js` — o ramo de `injectExamesNormais` passa a chamar `_fundoNormalSeguro()` direto. A flag já significa, por definição do prompt, que o médico afirmou que **todos** os exames estão normais; o gate desconfiava da própria entrada. As proteções contra laudar fundo não examinado continuam: `!dilatacaoDetectada` na mesma condição, o Guard 7 (`_guardExamesNormaisFase2`) na fase 2 pós-dilatação e o próprio `_fundoNormalSeguro()`, que suprime o template quando o diagnóstico afirma achado de segmento posterior.
**Mesma classe, caminho ao vivo:** o hook `exames_normais` (`scripts/sidepanel-hooks.js`) marcava `fundoscopiaDetectada` com `text.includes('fundo')`, então uma declaração de escopo global ("exames estão todos normais", "seus olhos estão normais") caía no ramo restrito ao segmento anterior — e, como o hook também marca `examesNormaisInjetados`, o `injectAll()` pula o bloco de exames depois e ninguém corrige a omissão. Agora quem decide é o **escopo da frase**: só suprime a fundoscopia quando a fala cita biomicroscopia/segmento anterior **sem** citar o fundo. Testes `[EXNORM-1..4]` em `utils/hooks-test.js`.
**Não alterado:** o **fallback de despedida** (nenhum gatilho disparou, sem `injectExamesNormais`) segue exigindo `mencionouFundoNaFala` — ali não há afirmação nenhuma de que o fundo foi visto. Testes `[FUNDO-4]` e `[FUNDO-5]` em `utils/integration-test.js`.
**Data:** 2026-08-05

---

## Antes do passo final — revisão obrigatória

**Passo final desta skill:** aplicar a mudança de gatilho em `config/clinical-triggers.js` e seguir para testes e commit (as "Regras de qualidade dos gatilhos" desta skill entram inteiras na revisão).

Antes de executá-lo, rodar a skill `revisao-final` sobre o resultado pronto: ela relê os parâmetros desta skill (regras críticas, checagem final, formato de saída, histórico de erros) e as regras do médico na memória, confere item por item e só então libera o passo final. Com algum item violado, corrige e revisa de novo (no máximo 3 rodadas); se ainda falhar, o passo final não é executado e o problema vai para o Fuad.
