/**
 * ============================================================================
 * SIDEPANEL — AMOSTRA GRÁTIS PELA CÂMERA
 * ============================================================================
 * O médico mostra a caixa da amostra grátis para a câmera. O Gemini lê o
 * remédio (nome, princípio ativo, concentração, via) e sugere a posologia.
 * O painel mostra a receita e o registro de tratamento para revisão; ao clicar
 * em "Lançar no prontuário", a receita é ACRESCENTADA na aba Receitas e o
 * medicamento é registrado em Conduta > Tratamento.
 *
 * Fluxo separado da leitura do ticket TOPCON (que é ajustada só para o ticket).
 * Depende de: sidepanel-camera.js (startCameraCapture, stopCameraCapture,
 * compressImageBlob), sidepanel-injection.js (sendToTab, selectShospTab),
 * src/ApiService.js (apiService), src/gemini-json-utils.js (_parseGeminiJSON).
 */

let _amostraMode = false;

const startAmostraBtn = document.getElementById('startAmostraBtn');
const amostraResultPanel = document.getElementById('amostraResultPanel');
const amostraReceitaField = document.getElementById('amostraReceitaField');
const amostraTratamentoField = document.getElementById('amostraTratamentoField');
const amostraInjectBtn = document.getElementById('amostraInjectBtn');

const AMOSTRA_PROMPT = `Você é um assistente de um oftalmologista no Brasil.
A foto mostra a embalagem de um medicamento (geralmente amostra grátis).
Leia a embalagem e responda SOMENTE com um JSON neste formato:
{
  "identificado": true,
  "nome_comercial": "nome comercial impresso na caixa",
  "principio_ativo": "princípio(s) ativo(s)",
  "concentracao": "ex.: 0,5% ou 5 mg/ml",
  "forma": "ex.: colírio, gel oftálmico, pomada, comprimido",
  "via": "USO OCULAR | USO ORAL | USO TÓPICO | USO NASAL",
  "quantidade": "ex.: 1 frasco, 1 bisnaga, 1 caixa",
  "posologia_sugerida": "posologia usual para adulto conforme a bula, em português, frase curta"
}
Regras: não invente o que não está legível; use "" para campo desconhecido.
Se a imagem não mostrar um medicamento legível, responda {"identificado": false}.`;

function resetAmostraMode() {
  _amostraMode = false;
}

async function startAmostraCapture() {
  amostraResultPanel.classList.add('hidden');
  await startCameraCapture();
  if (AppState.cameraStream) {
    _amostraMode = true;
    cameraStatusText.textContent = 'Amostra grátis: mostre a caixa do remédio e clique em "Capturar Agora"';
  }
}

// Clique em "Capturar Agora": decide entre amostra e ticket TOPCON.
function onManualCaptureClick() {
  if (_amostraMode) captureAmostra();
  else captureAndProcess();
}

async function _takeOnePhoto() {
  const track = AppState.cameraStream.getVideoTracks()[0];
  const imageCapture = new ImageCapture(track);
  await new Promise(r => setTimeout(r, 600)); // foco
  let blob;
  try {
    blob = await imageCapture.takePhoto();
  } catch (e) {
    const bmp = await imageCapture.grabFrame();
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.95));
  }
  return compressImageBlob(blob, 1600, 0.9);
}

async function identifyMedication(imageBase64) {
  const { text } = await apiService.callGeminiAPI(
    [{ text: AMOSTRA_PROMPT }, { inlineData: { mimeType: 'image/jpeg', data: imageBase64 } }],
    { maxOutputTokens: 1024, thinkingBudget: 0 }
  );
  return _parseGeminiJSON(text, 'amostra');
}

// Monta os dois textos a partir do que o Gemini leu.
function buildAmostraTexts(med) {
  const limpa = (s) => String(s || '').trim();
  const nome = limpa(med.nome_comercial) || limpa(med.principio_ativo) || 'Medicamento';
  const detalhe = [limpa(med.principio_ativo), limpa(med.concentracao)]
    .filter(Boolean)
    .filter(x => x.toLowerCase() !== nome.toLowerCase())
    .join(' ');
  const descricao = detalhe ? `${nome} (${detalhe})` : nome;
  const via = limpa(med.via).toUpperCase() || 'USO OCULAR';
  const qtd = limpa(med.quantidade) || '1 unidade';
  const posologia = limpa(med.posologia_sugerida);

  const receita = `${via}\n\n1 - ${descricao} — AMOSTRA GRÁTIS          ${qtd}\n\n${posologia}`;
  const tratamento = `Amostra grátis entregue: ${descricao}.${posologia ? ' ' + posologia : ''}`;
  return { receita, tratamento };
}

async function captureAmostra() {
  if (!AppState.cameraStream) return;
  if (manualCaptureBtn) manualCaptureBtn.disabled = true;
  cameraStatusText.textContent = 'Lendo a caixa do remédio...';
  cameraStatusText.style.color = '';

  try {
    const image = await _takeOnePhoto();
    const med = await identifyMedication(image);

    if (!med || med.identificado === false || !(med.nome_comercial || med.principio_ativo)) {
      cameraStatusText.textContent = 'Não consegui ler o remédio. Aproxime a caixa e capture de novo.';
      cameraStatusText.style.color = '#dc2626';
      return; // câmera continua aberta para nova tentativa
    }

    stopCameraCapture(); // também zera o modo amostra
    const { receita, tratamento } = buildAmostraTexts(med);
    amostraReceitaField.value = receita;
    amostraTratamentoField.value = tratamento;
    amostraResultPanel.classList.remove('hidden');
    cameraStatusText.textContent = 'Remédio lido. Revise a posologia e clique em "Lançar no prontuário".';
    cameraStatusText.style.color = '#16a34a';
  } catch (error) {
    console.error('[Amostra] Erro:', error);
    cameraStatusText.textContent = 'Erro ao ler o remédio: ' + error.message;
    cameraStatusText.style.color = '#dc2626';
  } finally {
    if (manualCaptureBtn) manualCaptureBtn.disabled = false;
  }
}

async function injectAmostra() {
  const receita = amostraReceitaField.value.trim();
  const tratamento = amostraTratamentoField.value.trim();
  if (!receita && !tratamento) return;

  amostraInjectBtn.disabled = true;
  try {
    const tabs = await chrome.tabs.query({ url: '*://*.shosp.com.br/*' });
    if (!tabs.length) {
      cameraStatusText.textContent = 'Shosp não encontrado. Abra o prontuário do paciente.';
      cameraStatusText.style.color = '#dc2626';
      return;
    }
    let tab = tabs[0];
    try { tab = (await selectShospTab(tabs, { retries: 0, reinject: false })) || tabs[0]; } catch (_e) {}

    const resp = await sendToTab(tab.id, { action: 'injectAmostraGratis', data: { receita, tratamento } });
    if (resp && resp.receita && resp.tratamento) {
      cameraStatusText.textContent = 'Receita da amostra e tratamento lançados no prontuário.';
      cameraStatusText.style.color = '#16a34a';
      amostraResultPanel.classList.add('hidden');
    } else if (resp && (resp.receita || resp.tratamento)) {
      cameraStatusText.textContent = resp.receita
        ? 'Receita lançada, mas o campo Tratamento da Conduta não foi encontrado.'
        : 'Tratamento lançado, mas a aba Receitas não foi encontrada.';
      cameraStatusText.style.color = '#d97706';
    } else {
      cameraStatusText.textContent = 'Não foi possível lançar no prontuário. Confira se o atendimento está aberto.';
      cameraStatusText.style.color = '#dc2626';
    }
  } catch (error) {
    console.error('[Amostra] Erro na injeção:', error);
    cameraStatusText.textContent = 'Erro ao lançar: ' + error.message;
    cameraStatusText.style.color = '#dc2626';
  } finally {
    amostraInjectBtn.disabled = false;
  }
}
