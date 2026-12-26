---
title: "revisao-2026-12-26-negacao-dilatacao"
description: "'Hoje não precisa dilatar' virava pausa de dilatação e apagava conduta e exame; 'não vamos encerrar ainda' virava encerramento. Agora o 'não' só vale para o verbo a que está ligado"
date: 2026-12-26
tags: [memoria, project]
aliases: ["revisao-2026-12-26-negacao-dilatacao"]
---

# revisao-2026-12-26-negacao-dilatacao

> "Hoje não precisa dilatar" virava pausa de dilatação e apagava conduta e exame; "não vamos encerrar ainda" virava encerramento. Agora o "não" só vale para o verbo a que está ligado

Achado da revisão geral de 2026-12-25 (item 6). Os fallbacks `detectaDilatacaoNaFala` e `detectaEncerramentoNaFala` usavam `includes` puro, e os pares de palavras do gatilho ao vivo não checavam negação.

Correção: `negadoNaFala` e `comboDilatacaoAfirmado` (`config/clinical-triggers.js`), usados nos dois fallbacks e no hook de dilatação ao vivo (`negacaoPorVerbo`). O "não" só nega quando ligado ao verbo por auxiliares de uma lista fechada; dois verbos seguidos separam orações ("não precisa, pode esperar lá fora"). Ocorrência negada é pulada e a busca continua. O encerramento ao vivo não mudou.

Testes: `[DIL-NEG-1]` a `[DIL-NEG-5]`, `[STOP-NEG-1]` e `[STOP-NEG-2]`. Teste independente: 44/45 e 28/30 frases inéditas nos fallbacks; ao vivo, 44/45 e 23/30 (as 7 falhas já existiam na versão anterior).

**Why:** dilatação falsa apaga conduta, tratamento e exame; dilatação perdida deixa o paciente sem pausa.
**How to apply:** frase negada que ainda dispare entra na lista de auxiliares só com teste das ordens verdadeiras ao lado. LIMITES conhecidos: sem vírgula, "não, vamos dilatar" é lido como negação; "vou dilatar, não", "não precisa a senhora esperar lá fora" e "não vou pedir para esperar lá fora" ainda pausam; ao vivo, "não" até 15 letras antes ainda impede a despedida ("não precisa, pode ir na recepção"), e a checagem ao parar resolve.

---

Related: [log-2026-07-29-gatilho-dilatacao](log-2026-07-29-gatilho-dilatacao.md) · [dilatacao-contaminacao-fase2](dilatacao-contaminacao-fase2.md) · [Gatilhos (skill)](../skills/gatilhos-injecao-oftalmologia.md)

Up: [Memórias](INDEX.md)
