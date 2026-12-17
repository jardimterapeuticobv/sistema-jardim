# Sistema de gestão – Clínica Jardim Terapêutico

PWA em HTML + CSS + TypeScript (sem framework), Firebase (Auth + Firestore) e ponte Apps Script para Drive, Agenda e e-mail.

## Ambiente (WSL)

```bash
export PATH="$HOME/dev/node/bin:$PATH"
npm ci
npm test          # regras puras + Security Rules no emulador (precisa Java 25)
npm run dev       # http://localhost:5173 (projeto sistema-jardim-dev)
```

## Pastas

- `src/dominio/` — regras de negócio puras (testáveis, sem Firebase).
- `src/agenda/` — bordas com o Firestore.
- `firestore.rules` — permissões (a segurança mora aqui).
- `ponte/` — Apps Script que roda como a conta da clínica.
- `tests/unit`, `tests/rules` — testes.
- `docs/` — relatório do spike e decisões.

## Ambientes

| Alias | Projeto Firebase |
|---|---|
| dev | sistema-jardim-dev (dados fictícios) |
| prod | sistema-jardim (dados reais — publicar só com autorização) |
