---
title: "revisao-2026-12-29-olho-confirmado-na-duvida"
description: "Decisão do médico: o olho segue a leitura do Gemini; alteração de exame com lado em dúvida pergunta OD, OE ou AO em uma tela de um clique; olho não mencionado no resto é AO"
date: 2026-12-29
tags: [memoria, project]
aliases: ["revisao-2026-12-29-olho-confirmado-na-duvida"]
---

# revisao-2026-12-29-olho-confirmado-na-duvida

> Decisão do médico: o olho segue a leitura do Gemini; alteração de exame com lado em dúvida pergunta OD, OE ou AO em uma tela de um clique; olho não mencionado no resto é AO

Itens 5 e 41 da revisão geral de 2026-12-25. Decisões do médico de 27 e 29/12.

**Regra.** Alteração específica de exame (pterígio, calázio, corpo estranho, úlcera, uveíte, trauma, descolamento...): lado claro preenche sozinho; lado não dito, em dúvida ou contraditório pergunta. No resto vale a leitura do modelo, e olho não mencionado é AO, com aviso. O código nunca troca um lado escrito.

**Como funciona.** O modelo devolve `lados` (achado, campos, lado, certeza, contexto e trecho literal) junto com a ficha. `DecisionEngine` só confere: o trecho existe na fala, a certeza é clara e o lado é o mesmo do diagnóstico e do exame. A pergunta sai em `perguntasLado`; a tela é `scripts/sidepanel-lado.js`; `aplicarLados` grava todas as respostas juntas. Campo que não dá para separar abre "Ajuste o olho". Enquanto há pergunta, `lado_pendente` segura a injeção automática, inclusive a da câmera.

**Testes.** Falas fictícias no Gemini real: nenhum diagnóstico com olho trocado em 145; 17 perguntas, todas com lado não dito ou contraditório. Teste final independente: motor 15/15, gravação das respostas 20/21, tela 65/66 (o erro era do roteiro do teste). Testes `[LADO-*]`, `[LADO-TELA-*]` e `[LADO-JUNTAS-*]`.

**Why:** seis rodadas de regras escritas à mão para achar o lado na frase falharam. O modelo entende a frase; o código só exige prova.
**How to apply:** não voltar a deduzir lado por palavras. Se aparecer pergunta demais, afrouxar a conferência, não criar regra de frase. LIMITES: erro coerente do modelo (ficha e trecho iguais e errados) não é visto; linha de exame sem olho, entre dois achados respondidos, pode ficar abaixo de "OD:"; "Pronto" sem editar grava o texto original; troca de paciente na mesma aba sem mudar título nem endereço não é detectada (item 1); depois de cancelar a dilatação, usar Injetar em vez de "Pronto" deixa a pausa na fila.

---

Related: [Decision engine](../agentes/decision-engine.md) · [State manager](../modulos/state-manager.md)

Up: [Memórias](INDEX.md)
