# Changelog

## [Não publicado] — Fase 1 (fundação)

### Adicionado
- Shell do app: barra inferior no celular (Início, Agenda, Pacientes, Arquivos, Mais) e menu lateral no desktop; rotas por `#/`.
- Tela de carregamento ao entrar; coleções do dia a dia ficam em memória ("mostra e atualiza"), com botão ↻ e aviso de sem conexão.
- Motor de schema: formulário, lista, validação (obrigatórios, CPF, CNPJ, e-mail, telefone, data, hora, número, opções) e campos condicionais `visivelSe`.
- Auditoria obrigatória: toda gravação de cadastro vai num lote com sua linha em `auditoria` (o que mudou; campos sensíveis ocultos). As Rules recusam gravação sem ela.
- Telas de Usuários, Configurações da clínica e Auditoria (só ADMIN).
- Erros em português com "Tentar de novo".

### Alterado
- Perfil passa a ser `usuarios/{e-mail Google}`: o ADMIN cadastra a pessoa antes do primeiro acesso. Exige e-mail verificado.
- ADMIN não consegue tirar o próprio acesso de administrador.
- Ponte Apps Script lê o perfil pelo e-mail.
- Service worker confere arquivos com o servidor (evita app antigo após publicar).

## Fase 0 (spike) — aprovada em 17/12/2026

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
