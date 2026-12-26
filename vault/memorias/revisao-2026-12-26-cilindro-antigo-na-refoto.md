---
title: "revisao-2026-12-26-cilindro-antigo-na-refoto"
description: "Leitura do TOPCON sem cilindro limpava o eixo e deixava o cilindro antigo na ficha. Agora cilindro e eixo saem juntos, com aviso do olho e do valor apagado; esférico ausente segue a mesma regra"
date: 2026-12-26
tags: [memoria, project]
aliases: ["revisao-2026-12-26-cilindro-antigo-na-refoto"]
---

# revisao-2026-12-26-cilindro-antigo-na-refoto

> Leitura do TOPCON sem cilindro limpava o eixo e deixava o cilindro antigo na ficha. Agora cilindro e eixo saem juntos, com aviso do olho e do valor apagado; esférico ausente segue a mesma regra

Achado da revisão geral de 2026-12-25 (item 8).

Correção em `fillRefractionFields` (`src/content.js`), para a refração dinâmica e a estática: em olho com leitura, cilindro ausente, vazio ou zero limpa CIL e EIXO; esférico ausente com cilindro presente limpa o esférico. O valor apagado vai em `warnings` e aparece em "Confira estes pontos". Captura sem esférico e sem cilindro (só tono, por exemplo) não mexe na refração.

Testes: `[REF-CIL-1]` a `[REF-CIL-4]`. Teste independente no Chromium, com ficha fictícia: 43/43 (versão anterior: 8/43).

**Why:** cilindro de uma leitura com esférico de outra é um grau que não existe, e a receita de óculos lê esses campos.
**How to apply:** campo que a leitura nova não trouxe não pode manter valor antigo do mesmo olho. Um cilindro digitado à mão também sai (decidido), por isso o aviso. LIMITES conhecidos, anteriores ao item: o aviso fica na seção Câmera (não aparece na aba Áudio), permanece depois de "limpar" e é substituído pela foto seguinte.

---

Related: [refracao-estatica-pos-dilatacao](refracao-estatica-pos-dilatacao.md) · [Content script](../modulos/content-script.md)

Up: [Memórias](INDEX.md)
