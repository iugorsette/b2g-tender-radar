# Arquitetura

O Radar usa um backend Spring Boot organizado por responsabilidade e um aplicativo Angular separado. No Compose, o Nginx entrega a interface, incluindo a tela de login, e encaminha `/api/` ao backend, incluindo a conexão SSE sem buffering.

## Controle de acesso

O Spring Security valida a sessão e as permissões antes dos controllers. A conta `reader` consulta editais e revisões e edita a própria carteira de participações. A conta `operator` também administra perfis, alertas, coleta e DLQ. As duas são contas da instalação, configuradas por senha no ambiente e mantidas em memória com hashes BCrypt. Perfis e alertas são compartilhados entre sessões de operador.

O Angular carrega o token CSRF antes de enviar o formulário de login. O Spring Security valida as credenciais e cria a sessão com cookie HttpOnly. O Angular lê o cookie `XSRF-TOKEN` para enviar `X-XSRF-TOKEN` nas mutações. O `EventSource` usa a mesma sessão que as requisições REST. O servidor verifica a validade da sessão antes de enviar eventos e heartbeats, o que encerra uma conexão cuja sessão foi invalidada.

## Organização do código

| Local | Responsabilidade |
| --- | --- |
| [`api`](../backend/src/main/java/br/com/tenderradar/api/) | Contratos REST e SSE, validação da entrada HTTP e mapeamento de erros. |
| [`ingestion`](../backend/src/main/java/br/com/tenderradar/ingestion/) | Agendamento, disparo manual e clientes da fonte por meio de `TenderSourceClient`. |
| [`domain/tenders`](../backend/src/main/java/br/com/tenderradar/domain/tenders/) | Estado do edital, conteúdo normalizado, hash, histórico e transação do consumidor em `TenderProcessor`. |
| [`alerts`](../backend/src/main/java/br/com/tenderradar/alerts/) | Perfis, critérios de correspondência, persistência de alertas e emissão SSE. |
| [`messaging`](../backend/src/main/java/br/com/tenderradar/messaging/) | Contratos dos eventos, topologia RabbitMQ, publicação, consumo, outbox e DLQ. |
| [`db/migration`](../backend/src/main/resources/db/migration/) | Esquema do PostgreSQL via Flyway. O Hibernate valida o esquema na inicialização. |
| [`frontend/src/app`](../frontend/src/app/) | Telas standalone em `tenders` e `profiles`, com Signals para estado local. Os modelos e o cliente HTTP/SSE ficam em `shared/radar-api.ts`. |

## Fluxo de processamento

```mermaid
sequenceDiagram
    participant I as Coleta
    participant R as RabbitMQ
    participant C as Consumidor
    participant P as PostgreSQL
    participant O as Relay da outbox
    participant U as Interface
    I->>R: RawTenderPublishedEvent
    R-->>I: Confirmação da publicação
    R->>C: Entrega na fila de ingestão
    C->>P: Grava evento, revisão, alertas e outbox em uma transação
    P-->>C: Commit
    opt Alerta correspondente
        C-->>U: tender-alert via SSE
    end
    C-->>R: Confirmação do consumo
    opt Revisão de edital existente
        O->>P: Seleciona retificação pendente
        O->>R: TenderAmendedEvent
        R-->>O: Confirmação da publicação
        O->>P: Remove a pendência
    end
```

`RawTenderPublishedEvent` carrega o snapshot, `eventId`, `correlationId`, `contentHash` e `observedAt`. O `TenderAmendedEvent` tem ID próprio, mantém o `correlationId` do lote e identifica a causa em `sourceEventId`. Também informa o edital, sua chave canônica, a revisão, o status, os hashes anterior e atual e a data da mudança.

## Dados, concorrência e consistência

| Tabela | O que protege ou representa |
| --- | --- |
| `tenders` | Estado atual, chave canônica única, revisão de conteúdo e versão de concorrência do JPA. |
| `tender_versions` | Snapshots em JSONB, com unicidade por edital e revisão. |
| `processed_events` | Identidade das entregas processadas. A PK é `event_id` e o hash registrado permite distinguir redelivery de um conflito de identidade. |
| `watch_profiles` | Critérios de monitoramento e validações de faixa de valor. |
| `tender_alerts` | Histórico de correspondências, com unicidade por perfil, edital e revisão. |
| `tender_outbox` | Eventos de retificação pendentes de confirmação pelo broker. |

- **Idempotência.** `TenderProcessor.process` recalcula o hash e reserva o `eventId` com `INSERT … ON CONFLICT DO NOTHING`. A identificação da entrega, o estado do edital, a revisão, os alertas e a outbox ficam na mesma transação. Um rollback permite tentar a entrega inteira de novo.
- **Criações concorrentes.** A chave canônica única protege a inserção do mesmo edital. Se duas transações tentarem inserir, a que falhar pode encontrar o registro existente na próxima tentativa.
- **Atualizações concorrentes.** O `@Version` de `Tender` aciona o locking otimista. A escrita do edital é executada antes da gravação da revisão. Após um conflito, a próxima tentativa reabre a transação e reavalia o hash e a ordem de observação. A leitura dos perfis ativos usa lock de leitura para coordenar com alterações ou exclusões desses perfis.
- **Ordem temporal.** `observedAt` é o horário da coleta, gravado com precisão de microssegundos. Esse marcador evita que uma observação antiga reaplicada pela DLQ reverta um estado mais novo. A regra atual aceita horários iguais e usa o relógio do coletor.
- **Publicação da retificação.** O relay seleciona pendências com `FOR UPDATE SKIP LOCKED` e remove cada linha após confirmação. Uma queda entre a confirmação e o commit pode republicar o mesmo evento. Consumidores desse evento devem deduplicar pelo `eventId`. Se houver várias instâncias do relay, a seleção concorrente pode entregar revisões fora da ordem.

## RabbitMQ e DLQ

O exchange do tipo topic `radar.tenders` recebe `tender.raw.published` e `tender.amended`. A primeira chave vai para a fila durável `radar.tenders.raw`. Para receber `tender.amended`, o consumidor interessado precisa criar e vincular sua própria fila. O Compose tem o exchange, mas a chave de retificação sai sem uma fila padrão. A confirmação do broker pode ocorrer mesmo sem assinantes para essa chave.

A fila de ingestão configura até quatro tentativas por entrega, com esperas de 500 ms, 1 s e 2 s. Após a falha final, a entrega é rejeitada e segue por `radar.tenders.dead` para `radar.tenders.raw.dlq`. A listagem pela API lê e recoloca os itens consultados. O reprocessamento preserva o corpo e os identificadores, incrementa o cabeçalho `radar-replay-count` e confirma cada publicação na fila principal antes de confirmar a remoção da DLQ. Mensagens anteriores a esse cabeçalho começam com contagem zero. O consumidor tolera reentregas também nessa operação.

## Alertas e SSE

O alerta é persistido na transação que aplica a revisão. O evento Spring chega a `AlertStream` após o commit e é enviado como `tender-alert`. O heartbeat de 15 segundos mantém a conexão ativa. O backend remove conexões com falha e registra encerramentos de I/O em `DEBUG` e outras falhas em `WARN`. O frontend usa a reconexão nativa do `EventSource` e, se ele entrar no estado `CLOSED`, cria uma nova conexão após três segundos. Ao conectar ou reconectar, consulta o histórico recente e deduplica pelo ID do alerta. Sair de **Monitoramento** fecha a conexão e cancela a reconexão pendente.

A emissão ao vivo fica na memória da instância que tratou a revisão. O Compose usa uma instância do backend. A persistência mantém o histórico disponível, enquanto a reconexão recupera até os 50 registros mais recentes.

## Integração com o PNCP

`PncpHttpTenderClient` consulta `GET /api/consulta/v1/contratacoes/atualizacao` por dia de Brasília e modalidade, com paginação, UF opcional e timeouts. A migração V3 registra a próxima página de cada período e o progresso da execução mais recente. Se o Radar ficar fora do ar por um tempo, a próxima execução inclui as datas entre o último dia planejado e o dia atual no mesmo recorte.

O trabalhador usa um executor separado e um advisory lock no PostgreSQL para retomar execuções pendentes. Ele usa transações curtas para atualizar o progresso e o período após todas as confirmações de RabbitMQ da página. Uma interrupção antes desse registro pode repetir a publicação da página. O processamento de estado e revisões continua idempotente. A API informa quantos registros foram confirmados pelo broker. A lista mostra os registros conforme eles são gravados pelo consumidor.

O orçamento vale por modalidade e por execução. Dias encerrados pendentes têm prioridade. Quando o limite é superior a uma página, a última etapa da modalidade também dá espaço ao dia corrente. O Radar volta à primeira página ao terminar uma passada do dia corrente e reinicia a paginação desse dia após o fechamento. O fechamento indica que todas as páginas da passada foram percorridas. Como a API usa páginas sobre dados mutáveis, registros podem mudar de posição durante uma passada. Uma resposta vazia além da primeira página leva a uma nova passada do período. Registros incompatíveis com o snapshot são contabilizados em `skipped`.

A migração V2 classifica os dados históricos como `MOCK`. Mantém chaves, hashes e snapshots anteriores compatíveis com reentregas. Os registros `PNCP` usam a chave `PNCP:<número de controle>` e guardam a referência, órgão e situação da fonte. A lista, o histórico recente de alertas e o SSE usam a fonte ativa. Editais antigos continuam acessíveis por ID e identificados como simulação.

O link oficial segue `https://pncp.gov.br/app/editais/{cnpj}/{ano}/{sequencial}`, a partir do número de controle fornecido pelo PNCP. [API oficial de consulta](https://pncp.gov.br/api/consulta/swagger-ui/index.html) · [Manual PNCP](https://pncp.gov.br/manual/pt-br/latest/singlehtml/)

## Carteira de participações

A migração V4 cria fichas com chave composta pelo login autenticado e pelo UUID do edital. A ficha grava os dados manuais em um agregado JSONB. O backend valida as relações entre itens e tarefas, o envio e o encerramento. A atualização compara a versão esperada. A ficha e o registro de histórico da nova versão são gravados na mesma transação.

O editor agrupa mudanças feitas em sequência e envia uma gravação por vez. Quando a resposta chega durante outra edição, o editor adota a versão retornada pelo servidor e preserva o rascunho mais recente para a próxima gravação. Uma resposta `409` suspende o salvamento automático e exige carregar a versão atual antes de continuar.

Os dados complementares do PNCP são compartilhados por edital. O agendamento seleciona pendências de fichas ativas a cada 15 segundos, com até três editais por rodada. Uma reserva curta no PostgreSQL permite recuperar trabalho após interrupção e evita que duas instâncias gravem a mesma consulta. As chamadas HTTP ocorrem fora da transação e a próxima tentativa fica disponível em 15 minutos, respeitando a fila. O catálogo consulta até 15 páginas de 100 itens. A revisão própria dos dados complementares permite sinalizar mudanças de prazo sem alterar o contrato de ingestão, o hash das mensagens ou o histórico público de editais.
