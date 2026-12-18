# Changelog

## [Não publicado] — Fase 2 (cadastros)

### Adicionado
- Cadastros de especialidades, serviços, espaços, funcionários e pacientes, todos gerados pelo schema.
- Schema com referências a outros cadastros, listas de itens (contatos, blocos de disponibilidade, bloqueios), arquivos e fotos, campos privados e regras que cruzam campos.
- Funcionário: vínculo com campos condicionais (prestador: CNPJ e razão social; estagiário: instituição, curso, período, fim); serviços em que atua; disponibilidade semanal com vários blocos por dia; bloqueios (férias, folga). CPF, RG, endereço e contatos ficam na ficha privada, que só o ADMIN lê.
- Paciente: ficha provisória, serviços atendidos, contatos (responsáveis e autorizados) e termo LGPD. Menor de 18 ou com acompanhamento exige de 1 a 3 autorizados a retirar, cada um com foto; todo contato precisa de CPF ou RG; lembrete exige e-mail.
- Fotos reduzidas no aparelho (lado maior ≤ 1600 px, JPEG 0,8) e enviadas para o Drive da clínica em `Pacientes/{Nome} - {id curto}/…`; arquivos abrem pelo app. Envio e abertura ficam na auditoria.
- Espaço com bloqueios; serviço com duração em múltiplos de 15 min.
- SECRETARIA vê os cadastros-base só para leitura.
- Botão para criar as especialidades e serviços iniciais.
- Ponte: ação `ler` (abrir arquivo), pastas restritas por perfil, tipos aceitos (PDF/JPG/PNG, até 10 MB), pasta achada pelo id curto quando o nome muda, backup inclui fichas privadas.

### Alterado
- O próprio usuário não vê o botão de se inativar.

## Fase 1 (fundação) — aprovada em 17/12/2026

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
