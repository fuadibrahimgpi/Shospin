---
title: "revisao-2026-12-26-suspeita-glaucoma-some"
description: "Pressão seguida de qualquer número contava como normal: 'pressão 28, vamos investigar' apagava o H400 sem aviso. Agora a suspeita fica por padrão; só sai com tudo até 21 ou só pressão arterial, sempre com aviso; arterial e olho juntos nunca retiram (decisão do médico)"
date: 2026-12-26
tags: [memoria, project]
aliases: ["revisao-2026-12-26-suspeita-glaucoma-some"]
---

# revisao-2026-12-26-suspeita-glaucoma-some

> Pressão seguida de qualquer número contava como normal: "pressão 28, vamos investigar" apagava o H400 sem aviso. Agora a suspeita fica por padrão; só sai com tudo até 21 ou só pressão arterial, sempre com aviso; arterial e olho juntos nunca retiram (decisão do médico)

Achado da revisão geral de 2026-12-25 (item 7), reproduzido com frases fictícias.

Correção no `_guardNervoOpticoSemEvidencia` (`src/DecisionEngine.js`), com `_pressaoSustentaNervo` e `_discoSustentaNervo`: menção de pressão sustenta a suspeita, salvo prova de que tudo o que foi dito é normal (até 21 e sem palavra de alteração, atravessando ponto) ou é só arterial. "Disco suspeito/aumentado/escavado" também sustenta. Toda retirada avisa.

**Decisão do médico (2026-12-26):** pressão arterial e olho na mesma fala, por perto, nunca retiram a suspeita, mesmo com as duas normais.

Testes: `[NERVO-PIO-1]` a `[NERVO-PIO-6]`. Teste independente final: 23/25 frases inéditas. As versões que enumeravam como a leitura continua foram reprovadas: "pressão OD 16. OE 27" via só o 16.

**Why:** perder uma pressão de 27 é pior do que sobrar uma suspeita que o médico retira.
**How to apply:** na dúvida, mantenha; não acrescente palavra para retirar mais. LIMITES conhecidos, iguais à versão anterior: sem a palavra "pressão", a suspeita sai com aviso ("arterial tá 12 por 8 e a do olho trinta"); "a pressão tá normal, não senhor" também retira.

---

Related: [DecisionEngine (guards pós-LLM)](../agentes/decision-engine.md) · [revisao-2026-12-26-colirio-suspenso-volta](revisao-2026-12-26-colirio-suspenso-volta.md)

Up: [Memórias](INDEX.md)
