# Fase 0 — Relatório do spike

Data: 17/12/2026. Ambiente: **dev** (`sistema-jardim-dev`), só dados fictícios.

## Decisões

| Tema | Decisão | Motivo |
|---|---|---|
| Perfis | Documento `usuarios/{uid}` (perfil + ativo), lido nas Rules | Custom claims exigem Cloud Functions → plano Blaze (recusado). |
| Conflito de agenda | Travas por casa de 15 min em `travas/`, gravadas na mesma transação do atendimento; Rules impedem trava duplicada | Funciona sem servidor e é seguro mesmo se alguém burlar o front-end. |
| Drive / Agenda / e-mail | Ponte Apps Script (web app executando como a conta da clínica) | Sem Functions; arquivos e eventos ficam com dono = clínica. |
| Tarefas agendadas | Gatilhos de tempo do Apps Script | Grátis, sem Blaze. |
| Offline | Cache persistente do Firestore + service worker | Abre sem rede e mostra o que já foi baixado. |
| Hospedagem | GitHub Pages (repo público) + Actions | Grátis; segurança fica nas Rules e na ponte. |

## Evidências

### Firestore + Rules (emulador, `npm test`)
- 8/8 testes de horário; 13/13 testes de Rules.
- Perfis: anônimo, inativo e desconhecido bloqueados; SECRETARIA não lê `privado`, `auditoria`, nem grava cadastros-base; ninguém apaga.
- Concorrência: duas reservas simultâneas do mesmo terapeuta → 1 grava, 1 recebe "Ana Teste já tem atendimento das 14:00 às 15:00". Horário encostado (15:00) passa. Sala de capacidade 2 recusa o 3º.

### Site dev (GitHub Pages)
- Login Google com a conta da clínica → "Agenda de hoje · Administrador(a)". Usuário fora de `usuarios` é deslogado.
- Chrome headless sem rede: app abre pelo service worker. IndexedDB do Firestore criado.

### Ponte Apps Script (chamada real a partir do site dev, token do Firebase)
| Ação | Resultado | Tempo |
|---|---|---|
| sem token | recusado: "Não autenticado." | 2,1 s |
| token falso | recusado: "Sessão inválida." | 1,5 s |
| ping | conta = clínica, perfil ADMIN | 1,8 s |
| cota | 100 e-mails/dia | 3,1 s |
| upload | arquivo criado em `Pacientes/Paciente Teste`, **dono = clínica** | 8,8 s (1º, cria pastas) |
| evento | quinzenal (RRULE) às 14:00 Manaus, convidado fictício | 5,9 s |
| backup ×9 | 8 mantidos, 9º manda o mais antigo para a lixeira | ~6 s cada |

Gatilhos instalados: lembrete diário 18:00 e backup domingo 03:00 (America/Manaus).

## Limites e custos
- Custo: R$ 0 (Spark + Apps Script + Pages).
- **E-mail: 100/dia** (Gmail pessoal). Convites do Agenda não contam nessa cota.
- Apps Script: 6 min por execução, 90 min/dia de gatilhos — sobra para lembrete e backup.
- Firestore Spark: 50 mil leituras e 20 mil gravações por dia.
- Ponte é lenta (2–9 s por chamada): usar só em segundo plano, com status de sincronização PENDENTE/OK/ERRO.

## Riscos
- Conta pessoal Gmail é ponto único: se perder acesso, perde Drive/Agenda. Ativar verificação em 2 etapas e e-mail de recuperação.
- Tela "app não verificado" ao autorizar a ponte: normal para script próprio; só a clínica autoriza.
- Ponte aceita qualquer chamador, mas só age com token válido **e** usuário ativo em `usuarios`.

## Pendente para validar
1. **Offline com dados no celular**: instalar o app pelo Chrome, abrir online, ligar modo avião e reabrir.
2. **Grade de 15 min**: atendimentos sempre começam/terminam em :00, :15, :30, :45. Serve?
3. **Volume de lembretes**: até 100 e-mails/dia bastam? (Se não: lembrete por convite do Agenda ou WhatsApp manual.)
