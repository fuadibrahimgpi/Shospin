---
title: "revisao-2026-12-29-camera-em-consulta-suspensa"
description: "Consulta suspensa para conferência deixava a câmera levar à ficha o exame do áudio e, na primeira consulta, buscar o CID do diagnóstico não conferido. Agora a câmera leva só as medidas até o médico clicar em Injetar"
date: 2026-12-29
tags: [memoria, project]
aliases: ["revisao-2026-12-29-camera-em-consulta-suspensa"]
---

# revisao-2026-12-29-camera-em-consulta-suspensa

> Consulta suspensa para conferência deixava a câmera levar à ficha o exame do áudio e, na primeira consulta, buscar o CID do diagnóstico não conferido. Agora a câmera leva só as medidas até o médico clicar em Injetar

Item 45, achado no teste dos itens 5 e 41 e incluído no lote 1 com aprovação do médico. Existia na 5.1.19.

`injectAll` (`scripts/sidepanel-injection.js`) já segurava o áudio quando havia `revisao_manual`, `noiseDetected` ou tipo `invalida`, mas `examesNormais` é montado à parte e seguia com a biomicroscopia do áudio. Os CIDs do ticket também eram somados ao campo que ainda tinha o diagnóstico sem conferência.

Correção: uma só condição (`_audioRetido`) vale para a consulta suspensa e para a pergunta do olho pendente. Exame não entra; CID do ticket fica guardado e entra junto com o áudio, depois do Injetar.

Testes: `[SUSPENSA-CAMERA-1]` e `[SUSPENSA-CAMERA-2]`. Teste no Chromium com casos fictícios: 25/25 (versão 5.1.19: 11/25).

**Why:** o que foi suspenso para conferência entrava na ficha por outra porta.
**How to apply:** todo caminho novo que leve dado do áudio na injeção automática precisa consultar `_audioRetido`.

---

Related: [State manager](../modulos/state-manager.md)

Up: [Memórias](INDEX.md)
