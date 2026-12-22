/**
 * SIDEPANEL — AMOSTRAS GRÁTIS DISPONÍVEIS
 * Mostra o que o médico tem para entregar (AMOSTRAS_GRATIS, em
 * config/medicamentos-lexico.js). Desmarcar = acabou; fica guardado neste navegador.
 * Só consulta: não escreve no prontuário nem interfere na análise.
 */

const amostrasTitulo = document.getElementById('amostrasTitulo');
const amostrasLista = document.getElementById('amostrasLista');
let _amostrasEmFalta = [];

function _amostraChave(a) {
  return `${a.marca} ${a.concentracao}`.trim();
}

function _amostrasRenderTitulo() {
  const n = MedicamentosLexico.AMOSTRAS_GRATIS.filter(a => !_amostrasEmFalta.includes(_amostraChave(a))).length;
  amostrasTitulo.textContent = `Amostras disponíveis (${n})`;
}

function _amostrasRender() {
  amostrasLista.textContent = '';
  let grupo = null;
  for (const a of MedicamentosLexico.AMOSTRAS_GRATIS) {
    if (a.grupo !== grupo) {
      grupo = a.grupo;
      const h = document.createElement('h5');
      h.textContent = grupo;
      amostrasLista.appendChild(h);
    }
    const chave = _amostraChave(a);
    const linha = document.createElement('label');
    const caixa = document.createElement('input');
    caixa.type = 'checkbox';
    caixa.checked = !_amostrasEmFalta.includes(chave);
    linha.classList.toggle('em-falta', !caixa.checked);
    caixa.addEventListener('change', async () => {
      _amostrasEmFalta = _amostrasEmFalta.filter(x => x !== chave);
      if (!caixa.checked) _amostrasEmFalta.push(chave);
      linha.classList.toggle('em-falta', !caixa.checked);
      _amostrasRenderTitulo();
      try {
        await chrome.storage.local.set({ [MedicamentosLexico.CHAVE_AMOSTRAS_EM_FALTA]: _amostrasEmFalta });
      } catch (e) {
        console.error('[Amostras] Lista não guardada:', e && e.message);
      }
    });
    const nome = document.createElement('span');
    nome.textContent = `${a.marca}: ${a.principio}${a.concentracao ? ' ' + a.concentracao : ''}`;
    linha.append(caixa, nome);
    amostrasLista.appendChild(linha);
  }
  _amostrasRenderTitulo();
}

async function carregarAmostras() {
  try {
    const chave = MedicamentosLexico.CHAVE_AMOSTRAS_EM_FALTA;
    const salvo = await chrome.storage.local.get([chave]);
    if (Array.isArray(salvo && salvo[chave])) _amostrasEmFalta = salvo[chave];
  } catch (e) {
    console.error('[Amostras] Lista em falta não carregada:', e && e.message);
  }
  _amostrasRender();
}

carregarAmostras();
