---
title: "revisao-2026-12-26-pausa-exame-paciente-seguinte"
description: "A pausa de exame nascia armada e entrava sozinha na gravação seguinte, mesmo de outro paciente; 'retorno daqui um ou dois anos' criava essa pausa. Agora nasce desarmada e só o clique em Retomar a anexa"
date: 2026-12-26
tags: [memoria, project]
aliases: ["revisao-2026-12-26-pausa-exame-paciente-seguinte"]
---

# revisao-2026-12-26-pausa-exame-paciente-seguinte

> A pausa de exame nascia armada e entrava sozinha na gravação seguinte, mesmo de outro paciente; "retorno daqui um ou dois anos" criava essa pausa. Agora nasce desarmada e só o clique em Retomar a anexa

Achado da revisão geral de 2026-12-25 (item 2).

Correção: em `scripts/sidepanel-audio.js` a pausa de exame é criada e atualizada com `retomar:false`; "um ou dois" de prazo ou quantidade não conta em `detectaExameEmAndamento`. Junto: a injeção remove só o slot consumido pela consulta dela; gravação curta ou sem microfone desarma o próprio slot e guarda o texto; falha ao guardar mostra faixa vermelha e mantém a consulta em "consultas guardadas"; os CIDs já lançados acompanham a consulta guardada.

Testes: `[EXAM-PROGRESS-4]`, `[EXAM-PROGRESS-5]`, `[EXAM-PAUSA-1]` a `[EXAM-PAUSA-10]`, `[DIL-STORAGE-1]` a `[DIL-STORAGE-5]`. Teste independente em quatro rodadas; última: 23/30 casos inéditos. Aprovado pelo médico em 2026-12-26 com as falhas abaixo anotadas.

**Why:** a fala de um paciente no prontuário de outro é o pior erro possível da extensão.
**How to apply:** nenhuma pausa pode nascer armada. PENDENTE, item 42 (início do lote 2): (1) o mesmo CID antes e depois da dilatação sai DUPLICADO, porque o slot salva `cids` antes de a cadeia rodar (uso normal, o mais importante); (2) preenchimento falha, Desarmar e depois Retomar: a continuação sai sem a primeira parte e o slot fica preso (`_soltarConsultaAnterior` desfaz a retomada); (3) com o armazenamento quebrado, Desarmar ou gravação curta não bloqueiam a retomada, e a gravação seguinte recebe o texto anterior (falta `bloquear()`). Também: gravar B logo após parar A perde o texto de A (item 17); "aproximadamente" e "afastamento" contam como comando de exame (lote 3).

---

Related: [dilatacao-contaminacao-fase2](dilatacao-contaminacao-fase2.md) · [cid-dedup-fronteira-de-paciente](cid-dedup-fronteira-de-paciente.md) · [Dilatação: pausas](../modulos/dilatacao-pausas.md)

Up: [Memórias](INDEX.md)
