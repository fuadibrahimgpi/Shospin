# GEMINI.md — regras do projeto Shosp Extension

## Local padrão (fonte única da verdade)

- **Trabalhe sempre em `C:\dev\shosp-extension`** (repositório GitHub `fuadibrahimgpi/Shospin`). Todas as leituras, edições, testes, commits e pushes devem ocorrer aqui.
- Consulte `README.md` para a visão geral e mapa das peças do projeto.

## Backup de mão única no Google Drive

- A pasta `G:\Meu Drive\IAs\shosp-extension-v5.1.0` é **exclusivamente um backup de mão única** deste repositório.
- **Nunca** edite arquivos lá, **nunca** copie arquivos do Drive para `C:\dev\shosp-extension` e **nunca** copie `.git` ou `node_modules` para o Drive.
- Preserve sempre os arquivos de aviso `AGENTS.md` e `GEMINI.md` que ficam na raiz do Drive (`# PARE: esta pasta NÃO é o projeto`).
- O espelhamento roda **automaticamente em todo `git commit`** via hook `.git/hooks/post-commit` → `scripts-dev/sync-drive.js` (e também pode ser acionado manualmente com `npm run sync:drive`).
- Ao fechar qualquer alteração (após rodar `npm run check`, `npm test`, `git commit` e `git push`), o estado atual também pode ser espelhado para o Drive com:

```powershell
robocopy "C:\dev\shosp-extension" "G:\Meu Drive\IAs\shosp-extension-v5.1.0" /MIR /XD .git node_modules /XF AGENTS.md GEMINI.md /NFL /NDL /NP
```

- No `robocopy`, códigos de saída de `0` a `7` indicam sucesso (e `>= 8` indicam erro).

## Regras completas do repositório

@[CLAUDE.md](CLAUDE.md)
