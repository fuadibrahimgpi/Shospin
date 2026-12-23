---
title: "Consultas guardadas"
description: "Consulta salva até entrar no prontuário; separa uma consulta da outra."
date: 2026-12-23
tags: [modulo, projeto-shosp]
aliases: ["consultas-guardadas"]
---

# Consultas guardadas

**Módulo** · arquivos-fonte: `scripts/consultas-guardadas.js` (armazenamento), `scripts/sidepanel-consultas.js` (painel)

Criado na v5.1.15. Cada consulta é salva em `chrome.storage.local` (`_shospConsultasGuardadas`, validade de 12 h) antes da análise e sai quando entra no prontuário.

- Cada gravação recebe um número (`_sessaoConsulta`). Se ele mudou quando a análise termina, o resultado é retido: nada vai ao SHOSP nem às flags da consulta nova.
- Falha de rede ou painel fechado: a consulta aparece no painel com "Analisar de novo".
- Inserir uma consulta guardada exige clique e confirmação da ficha aberta.
- Limite conhecido: trocar de ficha no SHOSP **sem** iniciar outra gravação não é percebido, porque a página não identifica o paciente.

Testes: `utils/consultas-test.js` (`[CONS-1]` a `[CONS-18]`).

---

Related: [Fila de dilatação](dilatacao-pausas.md) · [StateManager e SessionFlags](state-manager.md) · [cid-dedup-fronteira-de-paciente](../memorias/cid-dedup-fronteira-de-paciente.md)

Up: [Módulos](INDEX.md)
