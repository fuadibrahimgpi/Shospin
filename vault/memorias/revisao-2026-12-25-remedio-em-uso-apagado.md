---
title: "revisao-2026-12-25-remedio-em-uso-apagado"
description: "'Já uso' era lido como passado e o familiar que só comprava ou aplicava o colírio virava dono dele: o remédio do paciente sumia e saía 'Nega uso'. Agora decide quem é o sujeito do verbo de uso; dúvida mantém e avisa; toda retirada avisa"
date: 2026-12-25
tags: [memoria, project]
aliases: ["revisao-2026-12-25-remedio-em-uso-apagado"]
---

# revisao-2026-12-25-remedio-em-uso-apagado

> "Já uso" era lido como passado e o familiar que só comprava ou aplicava o colírio virava dono dele: o remédio do paciente sumia e saía "Nega uso". Agora decide quem é o sujeito do verbo de uso; dúvida mantém e avisa; toda retirada avisa

Achado da revisão geral de 2026-12-25 (item 3), reproduzido com frases fictícias: "já uso o Xalatan faz dois anos" e "meu marido comprou o Lumigan pra mim" apagavam o remédio de `medicacoes_em_uso` e do tratamento.

Correção em `_guardMedicacaoDeOutraPessoa` / `_classificarCitacao` (`src/DecisionEngine.js`): sujeito e alvo do verbo de uso decidem entre outra pessoa, uso anterior, uso atual e dúvida. Dúvida mantém o remédio e avisa "confira se … é do paciente". Toda retirada gera aviso.

Testes: `[MED-USO-7]` a `[MED-USO-15]`. Teste independente: 38/38, 40/40 e 29/30 em três conjuntos de frases. As duas primeiras versões foram reprovadas: emendar regex criava erro novo.

**Why:** remédio do paciente sumir em silêncio é pior do que sobrar um remédio com aviso.
**How to apply:** frase nova que falhe entra primeiro como teste; não acrescente regex solta sem rodar o conjunto inteiro. PENDENTE (decisão do médico): quando o campo esvazia, o guard ainda escreve "Nega uso de medicações oculares" (`[OUTRA-1]`, `[OUTRA-2]`, `[OUTRA-4]`). LIMITE conhecido: "minha filha pinga o Xalatan toda noite", sem dizer em quem, ainda retira, com aviso.

---

Related: [antecedentes-negativa-fabricada](antecedentes-negativa-fabricada.md) · [comorbidade-negativa-fabricada](comorbidade-negativa-fabricada.md) · [DecisionEngine (guards pós-LLM)](../agentes/decision-engine.md) · [Conduta e tratamento (skill)](../skills/conduta-tratamento-oftalmologia.md)

Up: [Memórias](INDEX.md)
