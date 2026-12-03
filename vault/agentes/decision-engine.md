---
title: "DecisionEngine (guards pós-LLM)"
description: "Ponto autoritativo de segurança clínica: aplica guards determinísticos à resposta do Gemini sem mutar a resposta crua."
date: 2026-10-22
tags: [agente, projeto-shosp]
aliases: ["decision-engine"]
---

# DecisionEngine (guards pós-LLM)

**Agente** · arquivo-fonte: `src/DecisionEngine.js`

Guards pós-LLM centralizados (v6): recebem a resposta JSON do [Agente de entrevista](gemini-interview-agent.md) e o contexto (transcrição, flags dos hooks) e devolvem uma DECISÃO derivada, sem mutar a resposta crua. Cada guard é determinístico e cobre uma falha real que já aconteceu.

## Passos do pipeline (ordem de execução)

Lista conferida com o código em 2026-11-15 (o teste `[VAULT-3]` compara nome e ordem a cada execução). Inclui a normalização de tipos, os guards, a reconciliação das flags e os avisos. O texto abaixo cita cada passo pelo **nome**, não pelo número: o número muda sempre que um passo entra na lista.

1. `_normalizarTiposDados`
2. `_guardTranscricaoIncoerente`
3. `_guardExamesNormaisFase2`
4. `_guardDilatacao`
5. `_guardBlefariteLiteral`
6. `_guardAssociacaoATB`
7. `_guardClasseAntibioticoSemFala`
8. `_guardMedicacaoDeOutraPessoa`
9. `_guardMedicamentoNomeadoNaFala`
10. `_guardColirioMantidoSemTratamento`
11. `_guardBlefariteSequenciaPadrao`
12. `_guardColirioBlefariteProtocolo`
13. `_guardColirioBlefariteSemPrescricao`
14. `_guardCondutaContaminada`
15. `_guardLubrificanteGenerico`
16. `_guardBlefaritePadrao`
17. `_avisoTratamentoSemNomeRemedioEmUso`
18. `_guardMultifocalSemEvidencia`
19. `_guardManutencaoOculos`
20. `_guardAntecedenteFamiliarDeslocado`
21. `_guardAntecedentesNegativaFabricada`
22. `_guardComorbidadesNegativaFabricada`
23. `_guardFamiliaresNegativaFabricada`
24. `_guardPseudofaciaSemEvidencia`
25. `_guardNervoOpticoSemEvidencia`
26. `_guardOculosNaConduta`
27. `_guardPresbiopiaObrigatoria`
28. `_ordenaOlhosODPrimeiro`
29. `_guardTratamentoVazioComMedicacao`
30. `_sombraMedicamentos`
31. `_sombraItensMedicamentos`
32. `_reconcileInjectFlags`
33. `_avisoBiomicroscopiaOrfa`
34. `_avisoFundoscopiaInterpretativa`

## Modo sombra dos itens de medicação (2026-11-11)

O passo `_sombraItensMedicamentos` não corrige nada. O modelo devolve, ao lado do texto de `tratamento`, uma lista `medicacoes_itens` (um item por colírio, pomada ou lubrificante: nome, nível, novo/mantido/suspenso, posologia e o trecho da fala que o sustenta). O passo valida os itens com o [Agente de medicamentos](medicamentos-agent.md) e compara, **por nome**, com o `tratamento` que os guards produziram. O resultado sai só no console: `[sombra:itens]` e a linha `[Med]` (`itens(sombra): CONCORDA` ou `DIVERGE`, com item sem linha, linha sem item e nome diferente).

- **A lista fica no nível de cima da resposta, fora de `dados`.** Lista dentro de `dados` seria "formato inesperado" e seguraria a injeção.
- **O passo nunca lança erro nem segura a injeção.** `rodar()` conta exceção como guard que falhou; por isso o corpo tem o próprio `try/catch`. Agente ausente, campo ausente ou formato estranho só viram uma linha de log.
- **A evidência vale contra a fala crua ou a restaurada.** O modelo lê o texto com os nomes de remédio já restaurados ("bimatoprosta"); o motor recebe a fala crua ("bimato à próstata").
- **Compressa, higiene, shampoo e ômega 3 não são itens** nem entram na comparação; senão toda consulta de blefarite divergiria.

Para que serve: medir, em consultas reais, quantas vezes o item estruturado discorda do texto. Só com essa medição se decide deixar o agente escrever o campo. Testes `[MED-SOMBRA-0]` a `[MED-SOMBRA-8]`.

## Texto padrão do tratamento (2026-11-12)

Regra do médico: quando **nenhum medicamento foi mencionado na conduta**, o campo tratamento recebe "Sem prescrição de tratamento". O painel escreve o texto; um ponto só decide (`tratamentoPadrao`, em `scripts/sidepanel-constants.js`), usado pela tela (primeira consulta e retorno) e pela injeção.

O passo `_guardTratamentoVazioComMedicacao` trata a exceção: o tratamento ficou vazio, mas a fala **prescreve ou mantém** uma medicação ("vou passar um colírio", "continua com o colírio da pressão", "pode usar um lubrificante"). Escrever o texto padrão aí seria o oposto da fala. O campo fica vazio, o médico recebe um aviso para preencher, e a flag `suprimirTextoPadraoTratamento` (no nível de cima da resposta, fora de `dados`) impede que a injeção reponha o texto.

- **A exceção foi confirmada pelo médico.** A instrução original dizia só "quando não houver medicamento, escreva…"; a exceção (fala prescreve ou mantém, campo vazio → fica vazio e avisa) é a metade que faltava.
- **O que conta:** remédio do léxico ou palavra genérica (colírio, pomada, gota, remédio…) perto de um verbo de prescrição ou manutenção. **O que não conta:** histórico ("o senhor usa o Xalatan"), negação ("não vou passar colírio"), remédio negado ou suspenso, e colírio de exame (dilatar, anestesiar, corar). Os últimos são frequentes e voltam junto na fase 2 da dilatação.
- **Erro para o lado seguro:** falso positivo = campo vazio com aviso (o médico escreve); falso negativo = o comportamento de antes. Nenhum inventa prescrição.
- **Tratamento com só compressa, higiene ou ômega 3 não é vazio:** nada é acrescentado nem suprimido.
- **Na dilatação (fase 1)** o campo continua nulo, como antes.
- **O caminho perigoso era a injeção manual:** com o campo vazio na tela, `injectAll` leria o valor vazio e repunha o texto. O `_trat` agora consulta a flag.

Testes `[TRAT-1]` a `[TRAT-9]`.

## Tratamento e medicamentos: o que cada passo faz (2026-11-15)

As regras, com exemplos, estão em `skills/user/conduta-tratamento-oftalmologia/TRATAMENTO.md`. Aqui fica só o mapa passo → regra.

| Passo | Regra do médico que ele garante |
|---|---|
| `_guardAssociacaoATB` | Antibiótico, corticoide ou associação são três situações: a linha de associação só fica se a fala disse os dois; senão vira a classe dita |
| `_guardClasseAntibioticoSemFala` | Classe que a fala não disse vira "Medicação ocular prescrita" |
| `_guardMedicacaoDeOutraPessoa` | Remédio de outra pessoa não entra; remédio oftalmológico anterior vai para os antecedentes ("Uso prévio de …") |
| `_guardMedicamentoNomeadoNaFala` | Nome dito vence a classe; associação ou marca não pronunciada é corrigida |
| `_guardColirioMantidoSemTratamento` | Colírio mantido é tratamento |
| `_guardBlefariteSequenciaPadrao` | Compressas → higiene → colírio 3x/dia, nesta ordem: pacote completo com Tobramicina + dexametasona |
| `_guardColirioBlefariteProtocolo` | Na blefarite, colírio sem nome vira Tobramicina + dexametasona (promove, nunca cria) |
| `_guardColirioBlefariteSemPrescricao` | Tobramicina + dexametasona sem colírio na fala é removida, com aviso |
| `_guardCondutaContaminada` | Compressa, higiene, lubrificante e ômega 3 saem da conduta e vão para o tratamento |
| `_guardLubrificanteGenerico` | Lubrificante em dois momentos: marca sai do tratamento; "lubrificante" dito pelo médico vira "Carmelose sódica ou hialuronato de sódio" |
| `_guardBlefaritePadrao` | Texto padrão de cada item da blefarite que o médico orientou (fonte única dos textos e das frequências: `_BLEF_PAD`, no próprio arquivo). As frequências ainda não foram confirmadas pelo médico |
| `_guardTratamentoVazioComMedicacao` | Sem medicamento mencionado, "Sem prescrição de tratamento"; fala que prescreve com campo vazio fica vazio e avisa |

## Remédio em uso não nomeia colírio novo (2026-11-11)

O passo `_guardMedicamentoNomeadoNaFala` troca classe ou genérico pelo nome dito na fala. Ele trocava também quando o nome era só o do colírio que o paciente já usava e a linha do tratamento era um colírio novo, sem nome: "uso o Xalatan… vou passar um colírio 4x/dia por 7 dias" virava "Latanoprosta (Xalatan) 4x/dia por 7 dias", e o colírio da blefarite de quem usa timolol virava "Timolol 3x/dia".

- **No tratamento, remédio que já consta em `medicacoes_em_uso` só nomeia a linha idêntica** à de `medicacoes_em_uso` (a classe repetida nos dois campos). Linha diferente fica como o modelo escreveu.
- **O protocolo da blefarite volta a alcançar a linha**, porque ela chega genérica ao passo `_guardColirioBlefariteProtocolo`.
- **O passo `_avisoTratamentoSemNomeRemedioEmUso` avisa o médico** quando a linha termina sem nome por esse motivo. Só avisa.

Testes `[MED-USO-1]` a `[MED-USO-5]`.

## Não falha aberto (2026-11-10)

Antes, os guards rodavam em fila sem isolamento: uma exceção em qualquer um derrubava todos, e o painel recuava para a resposta crua do modelo e a injetava. Bastava `diagnostico` vir como lista.

- **Tipos normalizados antes dos guards.** Lista de textos é unida sem perda; objeto, número ou lista de objetos vira texto e é marcado como inesperado.
- **Cada passo roda isolado.** O que falha é registrado em `guardsFalhos` e os outros seguem.
- **Verificação incompleta segura a injeção.** A decisão devolve `segurarInjecao` e `motivoSegurar`; o painel mostra os campos com aviso e não injeta sozinho.
- **Porta única no painel.** `_aplicarDecisionEngine` (em `scripts/sidepanel-audio.js`) serve o fluxo normal e o "Não era dilatação"; motor ausente ou que lança também segura a injeção.

Testes `[DE-ABERTO-1]` a `[DE-ABERTO-9]`.

O histórico de cada falha que gerou um guard está nas memórias relacionadas abaixo e na [linha do tempo](../historico/linha-do-tempo.md). O primeiro "modo sombra" de medicamentos (`_sombraMedicamentos`) usa só o [Léxico](../modulos/medicamentos-lexico.md); o segundo (`_sombraItensMedicamentos`) usa também o [Agente de medicamentos](medicamentos-agent.md), em sombra desde 2026-11-11.

## Memórias relacionadas

- [antecedentes-negativa-fabricada](../memorias/antecedentes-negativa-fabricada.md): Nega diagnósticos e procedimentos oftalmológicos prévios" era escrito por ausência de resposta — apagava glaucoma prévio relatado
- [blefarite-texto-nao-e-rotina](../memorias/blefarite-texto-nao-e-rotina.md): O texto descritivo de blefarite na biomicroscopia só entra se a inflamação palpebral foi DESCRITA; tratamento (shampoo/compressa) não autoriza
- [comorbidade-negativa-fabricada](../memorias/comorbidade-negativa-fabricada.md): Resposta 'sim' à pergunta sistêmica virou 'Nega comorbidades' e o diabetes do paciente sumiu do prontuário (2026-08-04)
- [fundoscopia-descritiva-nao-interpretativa](../memorias/fundoscopia-descritiva-nao-interpretativa.md): Regra do médico (2026-08-04) — a descrição injetada da fundoscopia não diz "sugestivo/suspeita de glaucoma"; só o achado
- [lente-contato-e-antecedente](../memorias/lente-contato-e-antecedente.md): Uso de lente de contato é antecedente ocular (não HDA) e o que importa é a irregularidade, quase sempre revelada pela fala do médico ao orientar
- [log-2026-07-24-pendencias](../memorias/log-2026-07-24-pendencias.md): Log 2026-07-24 (4 consultas): OCR sinal de esfera invertido por voto 2-de-3 CORRIGIDO (v5.3.6); H04.1 olho seco é gap do subset do SHOSP como H16.2 (by design)
- [log-2026-07-29-blefarite-leiga](../memorias/log-2026-07-29-blefarite-leiga.md): Guard literal de blefarite apagou blefarite real descrita em linguagem leiga; biomicroscopia saiu órfã em branco
- [log-2026-08-05-multifocal-e-fundoscopia](../memorias/log-2026-08-05-multifocal-e-fundoscopia.md): Multifocal fabricado por co-ocorrência de tokens e fundoscopia normal barrada por gate literal de "fundo" — ambos corrigidos
- [log-2026-08-07-microfone-mudo](../memorias/log-2026-08-07-microfone-mudo.md): Consulta inteira perdida por track de áudio MUDA (readyState='live'); corrigido com leitura de `muted`, sonda de liveness do STT e fim do guard de câmera
- [log-2026-08-27-multifocal-apagado](../memorias/log-2026-08-27-multifocal-apagado.md): Guard exigia a palavra "multifocal" e apagou conduta correta descrita como "longe perto junto"; H524 sobreviveu
- [log-2026-09-02-pseudofacia-fabricada](../memorias/log-2026-09-02-pseudofacia-fabricada.md): Cirurgia de PTERÍGIO relatada virou catarata→LIO→Z961 e apagou a H52.4; corrigido em prompt, guard e gatilho de voz
- [log-2026-09-15-tobramicina-sem-colirio](../memorias/log-2026-09-15-tobramicina-sem-colirio.md): Protocolo da blefarite criou Tobramicina+dexametasona sem colírio na fala; lubrificante e "vou passar um tratamento" agora não acionam; guard remove a linha
- [presbiopia-veto-pseudofacia](../memorias/presbiopia-veto-pseudofacia.md): Decisão do médico (2026-08-04) — paciente com LIO nos dois olhos não pode receber H52.4; veto só vale para pseudofacia BILATERAL
- [queixa-principal-sem-negativas](../memorias/queixa-principal-sem-negativas.md): Negativa de SINTOMA não entra na HDA nem no campo retorno — nem abrindo, nem no corpo
- [ticket-sempre-deitado](../memorias/ticket-sempre-deitado.md): Todas as fotos de ticket TOPCON da pasta da câmera estão deitadas; o médico apoia a tira na mesa e fotografa de cima — nunca de pé

---

Related: [Linha do tempo](../historico/linha-do-tempo.md)

Up: [Agentes](INDEX.md)
