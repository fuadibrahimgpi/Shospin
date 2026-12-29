---
title: "revisao-2026-12-29-cilios-viravam-cirurgia"
description: "'Cílios' na queixa virava 'cirurgia ocular prévia' e apagava diagnóstico, porque a busca por LIO não conhecia acento. Corrigido; 'lente artificial' e 'coloquei a lente' passam a valer como evidência de pseudofacia"
date: 2026-12-29
tags: [memoria, project]
aliases: ["revisao-2026-12-29-cilios-viravam-cirurgia"]
---

# revisao-2026-12-29-cilios-viravam-cirurgia

> "Cílios" na queixa virava "cirurgia ocular prévia" e apagava diagnóstico, porque a busca por LIO não conhecia acento. Corrigido; "lente artificial" e "coloquei a lente" passam a valer como evidência de pseudofacia

Item 44, achado nos testes dos itens 5 e 41 e incluído no lote 1 com aprovação do médico.

O guard de pseudofacia sem evidência (`_guardPseudofaciaSemEvidencia`, `src/DecisionEngine.js`) procurava `\bLIOs?\b`. Em JavaScript o `\b` trata letra acentuada como separador, então "cílios" continha "LIO". Efeito quando a consulta não falava de lente nem de catarata: queixa, história e antecedentes ganhavam "cirurgia ocular prévia" e a linha do diagnóstico com "cílios" sumia. O mesmo defeito estava em `_textoJaAfirmaPseudofacia` (`scripts/sidepanel-constants.js`).

Correção: fronteira própria, que conta letra acentuada e acento solto como letra. Na fala, "lente artificial" e "coloquei/troquei a lente" valem como evidência, salvo lente de contato, de grau ou de óculos.

Testes: `[CILIOS-1]` a `[CILIOS-5]`. Teste à parte com casos inéditos: 24/24 (versão 5.1.19: 8/24).

**Why:** o guard que existe para tirar informação inventada estava inventando uma cirurgia.
**How to apply:** nunca usar `\b` em sigla curta comparada com texto acentuado; normalizar o texto antes ou usar fronteira que conheça acento. A fabricação de lente do caso de 2026-09-02 continua desfeita.

---

Related: [Gatilhos clínicos](../modulos/clinical-triggers.md)

Up: [Memórias](INDEX.md)
