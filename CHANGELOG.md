# Changelog

## [Não publicado] — Fase 0 (spike)

### Adicionado
- Esqueleto do projeto: TypeScript + esbuild, vitest, emulador do Firebase.
- Regras puras de horário (sobreposição, grade de 15 min, fuso de Manaus) com testes.
- Security Rules com perfis via `usuarios/{uid}` e travas de horário contra conflito e concorrência.
- Reserva de atendimento em transação do Firestore.
- PWA mínimo: login Google, agenda do dia com cache offline, service worker.
- Ponte Apps Script publicada no dev (web app como a conta da clínica): upload no Drive, evento recorrente com convite, cota de e-mail, backup com retenção de 8 cópias, gatilhos diário e semanal.
- Relatório do spike em `docs/SPIKE.md`.
- CI de testes e publicação no GitHub Pages.
- Repositório público, com checagem que barra CPF válido, e-mail real, chave privada e imagens (`npm run verificar:sensiveis`).
