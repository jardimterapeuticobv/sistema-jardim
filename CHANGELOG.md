# Changelog

## [Não publicado] — Fase 4 (frequência, orçamentos e lembretes)

### Adicionado
- Frequência: grade funcionário × mês (enviada, pendente), envio de PDF/JPG/PNG até 10 MB para `Funcionarios/{Nome} - {id curto}/Frequencia/AAAA/`, abrir e trocar. Mês encerrado sem folha conta como pendente, a partir do mês em que a pessoa foi cadastrada.
- Orçamentos (só ADMIN): paciente ou interessado, itens a partir dos serviços com valor editável, desconto, validade e observações; número `ORC-AAAA-NNN` que nunca se repete; PDF com o cabeçalho da clínica em `Orcamentos/`. Só o rascunho é editável; enviado e fora da validade aparece como expirado.
- Lembretes por e-mail sobre as sessões do dia seguinte: um por responsável, juntando irmãos; horário e texto em Configurações; registro de cada envio, que também impede duplicar; aviso ao ADMIN se a cota acabar ou se algum falhar. Tela Lembretes mostra o que sairia amanhã, sem enviar.
- Aniversários na Início (hoje e amanhã): pacientes, responsáveis e equipe. Contato do paciente ganhou nascimento. Do funcionário, a equipe vê só dia e mês.
- Logo da clínica em Configurações. Atalho "Bloquear espaço" na agenda por espaço (ADMIN).
- Backup inclui frequência, orçamentos e registro de lembretes.

### Segurança
- As Rules agora exigem também a vaga do espaço (antes conferiam só terapeuta e paciente; a lotação dependia do app).
- No Drive, a SECRETARIA só usa, dentro de Funcionarios, a pasta Frequencia.

### Falta
- Calculadora ABA e custo da hora da clínica: aguardando as fórmulas.

## Fase 3 (agenda) — aprovada em 18/12/2026

### Adicionado
- Agenda do dia e da semana, de todos, por terapeuta ou por espaço; cores do serviço; cancelados e remarcados esmaecidos; bloqueios aparecem no dia.
- Novo agendamento na ordem paciente → serviço → terapeuta (só quem atende o serviço, com "livre/ocupado/fora da disponibilidade") → espaço → data, hora e recorrência. Mostra na hora se o horário está livre e sugere os 3 horários livres mais próximos.
- Serviço fora do cadastro do paciente: pergunta e acrescenta.
- Séries semanais e quinzenais (até 12 meses): confere todas as datas antes de gravar; com conflito, oferece pular as datas ou voltar e ajustar.
- Alterar só este, este e os próximos, ou toda a série; encerrar série daqui em diante.
- Status (agendado, presente, falta, falta justificada, cancelado, remarcado) com desfazer; só agendado e presente ocupam horário. Remarcar cria um novo atendimento ligado ao original.
- ADMIN pode agendar fora da disponibilidade com justificativa (fica no registro e na auditoria). Conflito de horário nunca é liberado.
- Início vira o quadro do dia: confirmar presença ou falta direto do cartão.
- Resumo semanal do paciente (versão para a família e para imprimir) com os serviços em andamento.
- Espelho no Google Agenda: um evento recorrente por série (título "Serviço – Paciente", local = espaço, convite ao terapeuta e, se marcado, aos responsáveis); exceções para cancelados e movidos; situação Pendente/OK/Erro com "sincronizar de novo"; pendentes tentados a cada 30 min.

### Segurança
- Travas por recurso e por casa de 15 min; espaço com vagas numeradas até a capacidade. As Rules só aceitam trava cujo atendimento ocupa aquela casa, e atendimento que ocupa horário precisa vir com as travas e com a auditoria no mesmo lote.

## Fase 2 (cadastros) — aprovada em 17/12/2026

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
