---
title: "revisao-2026-12-26-colirio-suspenso-volta"
description: "Suspender um colírio e manter outro na mesma fala devolvia o suspenso ao tratamento. Agora cada remédio tem a sua situação; suspenso não entra; manutenção genérica ('mantém tudo') só avisa onde a regra antiga não preenchia (decisão do médico)"
date: 2026-12-26
tags: [memoria, project]
aliases: ["revisao-2026-12-26-colirio-suspenso-volta"]
---

# revisao-2026-12-26-colirio-suspenso-volta

> Suspender um colírio e manter outro na mesma fala devolvia o suspenso ao tratamento. Agora cada remédio tem a sua situação; suspenso não entra; manutenção genérica ("mantém tudo") só avisa onde a regra antiga não preenchia (decisão do médico)

Achado da revisão geral de 2026-12-25 (item 4), reproduzido com frases fictícias: "suspende o timolol e mantém o xalatan" punha os dois no tratamento.

Correção em `_guardColirioMantidoSemTratamento`, com `_situacaoDosRemedios` e `_situacaoDaLinha` (`src/DecisionEngine.js`): cada remédio em uso é mantido, suspenso ou dúvida. Suspenso e dúvida não são acrescentados, e a dúvida avisa. Suspenso que o modelo já escreveu fica, com aviso.

**Decisão do médico (2026-12-26):** avisar em vez de adivinhar. Manutenção genérica, sem o nome do remédio, só preenche onde a regra antiga já preenchia ("mantida a conduta"). "Mantém tudo" e "mantém os colírios" avisam. Pergunta, negação ou "suspender/trocar tudo" não preenche e avisa.

Testes: `[SUSP-1]` a `[SUSP-11]`. Teste independente final: 28/30 frases inéditas (versão anterior ao item: 12/30). Uma tentativa de preencher por "mantém tudo" foi reprovada e descartada: "não vou manter os colírios" e "em casa segue tudo normal" preenchiam o tratamento.

**Why:** remédio que o médico não manteve, escrito no prontuário, é pior do que campo vazio com aviso.
**How to apply:** não amplie o que preenche por frase genérica; frase nova que falhe entra primeiro como teste. LIMITES conhecidos: (1) "o fundo de olho continua tudo igual" e "mantida a conduta" seguida de mudança vaga ("hoje vou modificar os colírios", "o timolol fora") ainda preenchem sem aviso, como antes; (2) "mantém o tratamento, o timolol acabou, vamos ficar só com a latanoprosta" põe só o timolol, com aviso; (3) "mesma conduta até o próximo retorno" e "não para de usar, não" deixam o tratamento vazio sem aviso.

---

Related: [revisao-2026-12-25-remedio-em-uso-apagado](revisao-2026-12-25-remedio-em-uso-apagado.md) · [DecisionEngine (guards pós-LLM)](../agentes/decision-engine.md) · [Conduta e tratamento (skill)](../skills/conduta-tratamento-oftalmologia.md)

Up: [Memórias](INDEX.md)
