#!/usr/bin/env node
/**
 * npm run sync:drive — espelha C:\dev\shosp-extension para o backup de mão única no Google Drive.
 *
 * Nunca copia .git ou node_modules e preserva os arquivos de aviso AGENTS.md e GEMINI.md do Drive.
 * Uso:
 *   node scripts-dev/sync-drive.js         (retorna exit 1 se robocopy falhar >= 8)
 *   node scripts-dev/sync-drive.js --soft  (avisa e retorna exit 0; usado pelo hook post-commit)
 */
'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.resolve(__dirname, '..');
const DEST = 'G:\\Meu Drive\\IAs\\shosp-extension-v5.1.0';
const SOFT = process.argv.includes('--soft');

if (!fs.existsSync(DEST)) {
  console.warn(`[sync-drive] Pasta do Google Drive indisponível (${DEST}) — backup adiado.`);
  process.exit(SOFT ? 0 : 1);
}

const args = [
  SRC,
  DEST,
  '/MIR',
  '/XD', '.git', 'node_modules', 'scratch',
  '/XF', 'AGENTS.md', 'GEMINI.md', '*.bak',
  '/NFL', '/NDL', '/NP', '/NJH', '/NJS',
];

const res = spawnSync('robocopy.exe', args, { stdio: 'inherit', windowsHide: true });

if (res.error) {
  console.error(`[sync-drive] Erro ao executar robocopy: ${res.error.message}`);
  process.exit(SOFT ? 0 : 1);
}

const code = res.status;
if (code === null || code >= 8) {
  console.error(`[sync-drive] Falha no espelhamento para o Google Drive (robocopy exit ${code}).`);
  process.exit(SOFT ? 0 : 1);
}

console.log(`[sync-drive] Google Drive espelhado com sucesso (robocopy exit ${code}).`);
