---
name: fundoscopia-oftalmologia
description: "Descreve o campo fundoscopia (segmento posterior / fundo de olho) em consultas oftalmológicas a partir de transcrições. Use quando o médico examina e descreve ao paciente qualquer achado de segmento posterior — nevo de coroide, retinopatia diabética ou hipertensiva, alteração macular, escavação aumentada suspeita de glaucoma, membrana epirretiniana, descolamento de retina, hemorragia vítrea, oclusão vascular, buraco macular — ou quando o fundo está normal e é preciso decidir entre o template dos dois olhos (injectExamesNormais) e escrever achado por olho. Também use para resolver lateralidade (OD/OE/AO), evitar bilateralizar achado unilateral por natureza, e para o uso correto de 'escavação simétrica' (só AO) vs 'escavação fisiológica' (linha de um olho)."
metadata:
  author: fuad-ibrahim
  version: "1.0"
  domain: oftalmologia
---

# Fundoscopia Oftalmológica (segmento posterior)

## Quando usar esta skill

Use esta skill quando precisar preencher, revisar ou corrigir o campo `fundoscopia` (fundo de olho / mapeamento de retina) em registros oftalmológicos derivados de:

- Transcrições de consulta médica.
- Saídas JSON de extração de prontuário (`dados.fundoscopia`).
- Revisões de casos em que o fundo foi bilateralizado, fabricado ou com lateralidade errada.
- Casos com achado de segmento posterior descrito ao paciente, ou fundo normal a ser injetado.

Esta skill é focada apenas em `fundoscopia`. Ela pode ser usada dentro da skill maior `transcricao-consulta-oftalmologia`, mas deve funcionar de forma autônoma. É **simétrica** à skill `biomicroscopia-oftalmologia` (segmento anterior): as duas seguem a mesma lógica normal-vs-alterado e de lateralidade.

## Onde isso REALMENTE roda (autoridade)

> ⚠️ **A cópia que executa em produção é o prompt do Gemini em
> `src/gemini-interview-agent.js` (`_buildConsultationPrompt`, bloco
> `- fundoscopia:` dentro de `CAMPOS:`).** Regra geral: `skills/user/README.md`.
> Esta skill é o espelho legível dessas regras — editá-la NÃO muda o comportamento
> da extensão. Ao mudar uma regra, altere o prompt e esta skill juntos, para não
> divergirem. A injeção final é feita por `scripts/sidepanel-injection.js`; o
> template normal `FUNDOSCOPIA_NORMAL` entra quando o médico declara os exames
> normais (`injectExamesNormais=true`, sem precisar dizer a palavra "fundo")
> e nada foi descrito no segmento posterior.

## Objetivo

Produzir a descrição do segmento posterior que reflete **exclusivamente o que o médico observou no exame atual**, com lateralidade correta, sem inventar achado no olho são.

Se o fundo é normal nos dois olhos → `dados.fundoscopia: null` (o sistema injeta `FUNDOSCOPIA_NORMAL` quando os exames estão normais e não há achado posterior).

## Princípios críticos

1. **Fonte é o exame do médico**, não o relato do paciente nem o histórico.
2. **Normal nos dois olhos → não escrever texto por olho**; deixar `injectExamesNormais=true` cuidar do template `AO`.
3. **Achado em um olho → descrever o olho afetado em detalhe E o contralateral como `fundo sem alterações`.**
4. **Nunca `AO` em achado unilateral por natureza** (descolamento, hemorragia vítrea, nevo, membrana epirretiniana, oclusão vascular, buraco macular).
5. **Lateralidade sai de TODA a consulta** (queixa/HDA + fala do exame). Exceção: alteração no aspecto ou no tamanho do nervo óptico sem menção de lado (nem assimetria) considera ambos os nervos (`AO`).
6. **`escavação simétrica` é comparação entre olhos** — só na forma `AO`; em linha de um olho, `escavação fisiológica`.

## Decisão central — normal vs. alterado

### Fundo normal nos DOIS olhos
- Não preencher `dados.fundoscopia` → deixar `null`.
- O sistema injeta o template padrão via `injectExamesNormais=true` (não exige a palavra "fundo"/"fundoscopia" na fala; só não injeta se a fala restringiu o normal à biomicroscopia ou se houver achado posterior):
  `FUNDOSCOPIA INDIRETA: AO retina aplicada, mácula em bom aspecto, sem alteração do padrão vascular, escavação simétrica e fisiológica`

### Achado em UM olho (o caso principal desta skill)
- `injectExamesNormais = false`. **Regra de flag:** qualquer achado de fundo obriga a flag a `false`; o texto por olho (achado + contralateral normal) vai **inteiro** em `dados.fundoscopia` e prevalece sobre o template. Nunca deixe `injectExamesNormais=true` junto com `dados.fundoscopia` preenchida.
- Escrever header `FUNDOSCOPIA INDIRETA:` seguido de **uma linha por olho**, separadas por `\n`:
  - Olho afetado: `OD:`/`OE:` + achado detalhado + elementos normais não afetados.
  - Olho contralateral: `OE:`/`OD: fundo sem alterações, ...` (descritor normal completo, liderado por **`fundo sem alterações`**).

### Achado REALMENTE bilateral
- Linha única `AO:` — só quando o achado é dos dois olhos e assim descrito (retinopatia diabética/hipertensiva, papiledema, escavação aumentada simétrica).

## Rede de segurança: alteração de nervo sem a consulta ter falado de nervo (Guard 5c)

Se a fala **não** trata de nervo, papila, escavação, glaucoma, pressão ocular ou de colírio de glaucoma, o `DecisionEngine` (`_guardNervoOpticoSemEvidencia`) não deixa a resposta afirmar doença do nervo. No `diagnostico`, a linha do CID de nervo/glaucoma é removida inteira. Na **fundoscopia** sai **só o trecho** (entre vírgulas) que cita o nervo **e** afirma doença (alteração, suspeita, aumentada, assimetria, glaucoma, escavação 0,5 ou mais). A descrição normal permanece: "escavação simétrica e fisiológica" **não** é apagada (c12d2a8). "A pressão está boa" não sustenta H400. Pressão ocular até 21 também não; acima de 21 em qualquer olho sustenta, assim como "disco suspeito". Pressão arterial sozinha não sustenta, mas arterial e olho na mesma fala nunca retiram a suspeita (decisão do médico, 2026-12-26). Toda retirada avisa no painel. Quem escreve a descrição é o modelo; este guard só retira o que a consulta não sustenta.

## Consistência diagnóstico ↔ exame (regra crítica)

Se o `diagnostico` registra um achado de **segmento posterior como ATUAL** (retinopatia, descolamento, DMRI, membrana epirretiniana, buraco macular, nevo de coroide, oclusão vascular, glaucoma/escavação aumentada), a fundoscopia não pode afirmar `retina aplicada, escavação simétrica e fisiológica` nos dois olhos. Vale a mesma lógica da biomicroscopia — ver `biomicroscopia-oftalmologia`.

> 🛡️ **Rede de segurança no runtime (2026-07-29):** `temAchadoPosteriorNoDiagnostico()` em `scripts/sidepanel-constants.js` suprime o template `FUNDOSCOPIA_NORMAL` quando o diagnóstico afirma achado de fundo — campo **vazio** em vez de normal fabricado. A rede não compõe a descrição; descrever é trabalho desta skill.

## Lateralidade (regra crítica — nunca bilateralizar unilateral)

A lateralidade sai de **toda a consulta** (queixa/HDA + fala do exame).

**Achados unilaterais por natureza (nunca `AO`):** descolamento de retina, hemorragia vítrea, nevo de coroide, membrana epirretiniana, oclusão vascular (arterial/venosa), buraco macular.

| Situação | O que fazer |
|---|---|
| Achado bilateral real (retinopatia diabética/hipertensiva, papiledema, escavação aumentada simétrica) | Linha única `AO:` com `escavação simétrica e fisiológica` (ou a própria alteração de escavação/nervo em `AO`). |
| Alteração no aspecto ou no tamanho do nervo óptico sem olho citado (nem assimetria) | Considerar ambos os nervos (`AO`): linha única `FUNDOSCOPIA INDIRETA: AO ...` com o achado no final da linha (sem `[CONFIRMAR OLHO AFETADO]`), e sufixo `AO` no `diagnostico`. |
| Achado unilateral, lado identificável | Linha do olho afetado (`OD:`/`OE:`) + linha do contralateral como `fundo sem alterações`. **Nunca `AO:`**. |
| Lado impossível de determinar (exceto aspecto/tamanho do nervo óptico) | Prefixar `[CONFIRMAR OLHO AFETADO] `, descrever **só** o olho afetado, **sem** linha do contralateral. |

> Descrever `AO` num achado unilateral inventa a lesão no olho são — mesma classe de erro do log 2026-07-27 (abrasão), agora no fundo. Um descolamento fabricado no olho bom é pior que a abrasão que originou aquela regra.

### Glaucoma e alterações do aspecto/tamanho do nervo NÃO entram na lista de "unilaterais por natureza"
Alterações de escavação, aspecto ou tamanho do nervo/disco óptico costumam ser **bilaterais**:
- **Sem olho citado nem assimetria (regra do médico, 2026-12-11):** quando o médico menciona alteração no **aspecto** do nervo/disco óptico (ex.: escavação aumentada, aspecto alterado/fora do padrão, rima afilada, palidez) ou no **tamanho** do nervo/disco óptico (ex.: disco óptico de tamanho aumentado/amplo/grande, nervo pequeno/reduzido, macrodisco) **sem especificar qual olho (`OD` ou `OE`)** e **sem mencionar assimetria**, considerar **ambos os nervos (`AO`)** — tanto na `fundoscopia` (linha única `AO`, descritiva, achado no final da linha, sem `[CONFIRMAR OLHO AFETADO]`) quanto no `diagnostico` (`AO` em vez de ` - confirmar olho`).
- **Lado citado ou assimetria mencionada:** se o médico especificar um olho (`OD`/`OE`) ou citar assimetria entre os olhos, descrever por olho (`OD:` / `OE:`, com `OD` sempre antes de `OE`). A linha do olho afetado descreve a alteração e **omite** o termo `escavação fisiológica`.

> 🛡️ **Rede de segurança no runtime:** `_guardNervoSemLateralidadeAO` em `src/DecisionEngine.js` converte automaticamente para `AO` a fundoscopia marcada com `[CONFIRMAR OLHO AFETADO]` e o diagnóstico de nervo/glaucoma com ` - confirmar olho` quando a consulta falou de nervo/disco/escavação sem citar olho específico nem assimetria (testes `[FUNDO-NERVO-AO-1]` a `[FUNDO-NERVO-AO-7]`).

## Descritiva, nunca interpretativa (regra do médico, 2026-08-04)

> ⛔ O texto da fundoscopia registra **o que foi visto**, não a leitura diagnóstica do
> achado. **Proibido** escrever `suspeita de glaucoma`, `sugestivo de glaucoma`,
> `compatível com glaucoma`, `escavação glaucomatosa`.
> ✅ Descreva: `escavação aumentada (relação E/D ~0,7)`, `assimetria de escavação entre
> os olhos`, `rima neural afilada inferiormente`.
> A suspeita vai para `diagnostico` (`H400 - Suspeita de glaucoma`) e o exame **que o médico
> pediu e nomeou** para `conduta`. Vale para qualquer doença: descreva o achado, deixe o nome
> da doença no diagnóstico.
> ⛔ O par acima diz **onde** o pedido é registrado, não **qual** exame pedir: a suspeita de
> glaucoma não acompanha exame nenhum por padrão. Sem o nome na fala →
> `Solicitar exame complementar (não especificado na consulta)`; sem exame anunciado → linha
> nenhuma (caso 2026-08-17, `[COND-EXAM-1..3]`).
>
> 🛡️ **Rede no runtime:** `_avisoFundoscopiaInterpretativa()` em `src/DecisionEngine.js`
> **avisa** o médico quando a interpretação aparece — e **não** edita o texto. Em
> "escavação glaucomatosa (0,8)" a interpretação e o achado são a mesma oração;
> recortar apagaria o achado. Quem corrige a frase é o médico.

## Escavação, aspecto e tamanho do nervo vão no FINAL da linha (regras do médico, 2026-10-29 e 2026-12-11)

> Quando a fundoscopia descreve alteração de escavação, aspecto ou tamanho do nervo/disco óptico, ela fica no **fim** da linha do olho,
> depois de retina, mácula e padrão vascular.
> ❌ `OD: escavação aumentada (relação E/D ~0,7); retina aplicada, mácula em bom aspecto, padrão vascular preservado`
> ✅ `OD: retina aplicada, mácula em bom aspecto, padrão vascular preservado, escavação aumentada (relação E/D ~0,7)`

## "Escavação simétrica" vs "escavação fisiológica"

> ⚠️ **`escavação simétrica` é uma comparação ENTRE os olhos** — só faz sentido na forma `AO` (ambos normais/simétricos). Numa linha de **um** olho, use `escavação fisiológica` (sem "simétrica"). No olho cuja escavação **é** o achado (glaucoma), a escavação não é normal — descreva-a e não escreva `fisiológica`.

## Formato de saída

**Unilateral** — header + uma linha por olho (`\n`):
```
FUNDOSCOPIA INDIRETA:
OD: [achado]; retina aplicada, mácula em bom aspecto, padrão vascular preservado, escavação fisiológica
OE: fundo sem alterações, retina aplicada, mácula em bom aspecto, padrão vascular preservado, escavação fisiológica
```

**Bilateral** — linha única `AO`:
```
FUNDOSCOPIA INDIRETA: AO [achado]; retina aplicada, escavação simétrica e fisiológica
```

> **Ordem dos olhos (regra do médico, 2026-09-04): OD SEMPRE antes de OE.** Vale a ordem
> do prontuário (direito → esquerdo), nunca a ordem da fala — mesmo quando o achado é do
> OE. O runtime reordena as duas linhas (`_ordenaOlhosODPrimeiro`, `src/DecisionEngine.js`),
> mas a saída já deve nascer certa.

Quando usada isoladamente, retorne:
```json
{
  "fundoscopia": "string ou null",
  "injectExamesNormais": false
}
```
Quando usada dentro da skill maior, preencha apenas `dados.fundoscopia` e ajuste a flag, preservando os demais campos do esquema.

## Exemplos de referência

```text
Nevo OE (unilateral por natureza):
"FUNDOSCOPIA INDIRETA:
OD: fundo sem alterações, retina aplicada, mácula em bom aspecto, padrão vascular preservado, escavação fisiológica
OE: nevo de coroide inferotemporal, estável, sem sinais de atividade; retina aplicada, mácula em bom aspecto, padrão vascular preservado, escavação fisiológica"

Glaucoma OD com escavação aumentada (unilateral) — só a DESCRIÇÃO; a suspeita vai
para o diagnóstico (`H400 - Suspeita de glaucoma OD`) e, se o médico pediu e NOMEOU
algum exame, o pedido vai para a conduta:
"FUNDOSCOPIA INDIRETA:
OD: retina aplicada, mácula em bom aspecto, padrão vascular preservado, escavação aumentada (relação E/D ~0,7)
OE: fundo sem alterações, retina aplicada, mácula em bom aspecto, padrão vascular preservado, escavação fisiológica"

Retinopatia diabética (bilateral real):
"FUNDOSCOPIA INDIRETA: AO sinais de retinopatia diabética leve (microaneurismas), sem edema macular aparente; retina aplicada, escavação simétrica e fisiológica"

Glaucoma bilateral simétrico (AO) — idem, sem a leitura diagnóstica:
"FUNDOSCOPIA INDIRETA: AO retina aplicada, mácula em bom aspecto, padrão vascular preservado, escavação aumentada e simétrica (relação E/D ~0,7)"

Nervo óptico com alteração de tamanho/aspecto sem olho citado (AO) — achado no final da linha; diagnóstico também usa AO:
"FUNDOSCOPIA INDIRETA: AO retina aplicada, mácula em bom aspecto, padrão vascular preservado, disco óptico de tamanho aumentado"
```

## Lista de checagem final

Antes de finalizar a fundoscopia, confirme:

- O texto descreve o exame do MÉDICO, não relato do paciente nem histórico.
- Fundo normal nos dois olhos → `null` (o sistema injeta `FUNDOSCOPIA_NORMAL` se o médico mencionou "fundo").
- Achado em um olho → `injectExamesNormais=false`, olho afetado detalhado + contralateral `fundo sem alterações`.
- Nenhum achado unilateral por natureza foi descrito como `AO`.
- Glaucoma: simétrico → `AO`; assimétrico → por olho (não está na lista de "unilaterais por natureza").
- `escavação simétrica` só em linha `AO`; `escavação fisiológica` em linha de um olho.
- Nenhuma interpretação diagnóstica no texto (`suspeita/sugestivo/compatível com glaucoma`, `glaucomatosa`) — só a descrição do achado; a suspeita vai para o diagnóstico e os exames para a conduta.
- Lado veio de TODA a consulta; lado indeterminável → `[CONFIRMAR OLHO AFETADO]`, sem linha do contralateral — **exceto** alteração no aspecto ou tamanho do nervo óptico sem olho citado (nem assimetria), que assume `AO` tanto na fundoscopia quanto no diagnóstico.

## Histórico de erros cobertos

### 2026-07-28 — Fundoscopia sem regras de lateralidade (assimetria com a biomicroscopia)
- **Erro**: a fundoscopia tinha só o formato `OD sem alterações / OE achado` em linha única — sem regra de `AO`-proibido para achado unilateral, sem descritor normal completo do olho contralateral, sem escape de lado indeterminável. Dependia 100% do LLM não bilateralizar um descolamento/nevo/glaucoma.
- **Correção**: seção reescrita simétrica à biomicroscopia (prompt + skill): formato por olho (`OD:`/`OE:` em linhas separadas), contralateral como `fundo sem alterações`, `AO` proibido em achado posterior unilateral por natureza, `escavação fisiológica` (não "simétrica") em linha de um olho, e regra de flag `injectExamesNormais=false` quando há achado. Glaucoma mantido fora da lista de "unilaterais por natureza" (costuma ser bilateral).

### 2026-08-04 — Fundoscopia injetada afirmando "suspeita de glaucoma"
- **Erro**: os exemplos canônicos (prompt e skill) mandavam escrever `escavação aumentada (relação E/D ~0,7), suspeita de glaucoma — aguardar campo visual e OCT de nervo óptico` dentro do texto da fundoscopia. O laudo do exame saía carregando a leitura diagnóstica e o plano de exames, que pertencem a `diagnostico` e `conduta`.
- **Correção**: regra "descritiva, nunca interpretativa" no prompt (`src/gemini-interview-agent.js`, seção `fundoscopia`) e nesta skill; os dois exemplos de glaucoma reescritos só com a descrição. O plano some junto porque estava na mesma oração. Rede no runtime: `_avisoFundoscopiaInterpretativa()` avisa sem editar o texto. Testes `[FUNDO-INTERP-1..4]` em `utils/integration-test.js`.

---

## Antes do passo final — revisão obrigatória

**Passo final desta skill:** entregar o texto do campo fundoscopia ou ligar `injectExamesNormais` (a "Lista de checagem final" desta skill entra inteira na revisão).

Antes de executá-lo, rodar a skill `revisao-final` sobre o resultado pronto: ela relê os parâmetros desta skill (regras críticas, checagem final, formato de saída, histórico de erros) e as regras do médico na memória, confere item por item e só então libera o passo final. Com algum item violado, corrige e revisa de novo (no máximo 3 rodadas); se ainda falhar, o passo final não é executado e o problema vai para o Fuad.
