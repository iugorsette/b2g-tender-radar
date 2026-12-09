# Radar de Editais · b2g-tender-radar

Aplicação full stack para acompanhar editais de compras públicas, identificar o que mudou em uma retificação e receber alertas de acordo com o que se quer monitorar. Um perfil pode acompanhar, por exemplo, editais de notebooks em São Paulo dentro de uma faixa de valor.

A fonte padrão é a API pública do Portal Nacional de Contratações Públicas (PNCP). O Radar organiza os dados e aponta para a publicação oficial, onde é possível consultar o edital, os anexos e a situação atual. O modo de demonstração continua disponível com dados simulados.

## O que já funciona

- **Editais reais.** Coleta agendada ou manual no PNCP, com filtros por texto, UF e situação. Cada edital informa o órgão publicador, o número de controle e o link oficial.
- **Histórico.** Registro de cada revisão, comparação por campo e indicação de publicação, retificação ou suspensão.
- **Gestão de Editais.** Carteira por conta com Kanban e Lista, checklist personalizável e acompanhamento de cada item ou lote até o resultado.
- **Agenda.** Tela semanal com prazos oficiais, sessões e tarefas com data.
- **Monitoramento.** Perfis por palavras-chave, UF e valor estimado, com notificações em tempo real via SSE.
- **Operação.** Retentativas automáticas de processamento, consulta à fila de falhas e reprocessamento pela API.
- **Acesso.** A conta `operator` administra coleta, perfis, alertas e DLQ. A conta opcional `reader` consulta editais e revisões e gerencia a própria carteira.

## Experimente

Na raiz do projeto, com Docker e Docker Compose, copie `.env.example` para `.env` apenas se o arquivo ainda não existir. Preencha `RADAR_AUTH_OPERATOR_PASSWORD` com uma senha própria ou [gere uma senha local](docs/operacao.md#senha-local).

```sh
docker compose up --build
```

Abra [Radar de Editais](http://localhost:8080) e entre como `operator`. Aguarde a coleta inicial ou clique em **Coletar do PNCP**. Abra um resultado para consultar a publicação oficial pelo link **Abrir edital no PNCP**. A primeira execução baixa as imagens e dependências. A coleta real exige acesso ao PNCP.

O recorte inicial cobre pregões e concorrências eletrônicas atualizados hoje e nos dois dias anteriores. Você pode acompanhar o progresso em **Editais** enquanto usa o Radar. As páginas pendentes ficam registradas para a próxima coleta. A janela, as modalidades, a UF e o orçamento por execução são [configuráveis](docs/operacao.md#ambiente-local).

### Demonstração de retificação com dados simulados

```sh
RADAR_INGESTION_SOURCE=mock docker compose up --build
```

1. Em **Editais**, aguarde a coleta inicial ou clique em **Disparar coleta**.
2. Em **Monitoramento**, crie um perfil ativo com a palavra-chave `notebooks`, UF `SP` e faixa de R$ 400 mil a R$ 600 mil. Deixe a página aberta.
3. Em outra aba, selecione **Retificação de exemplo** em **Editais** e dispare a coleta. O exemplo acrescenta 10 notebooks, muda a condição de entrega e eleva o valor de R$ 480 mil para R$ 520 mil.
4. Confira o alerta e abra o edital para comparar as duas versões. Repetir a coleta no mesmo cenário preserva o histórico. O cenário **Suspensão de exemplo** acrescenta uma revisão com essa situação.

![Comparação de duas versões do edital simulado de notebooks com mudanças na situação, na descrição e no valor](docs/imagens/historico-edital.png)

Veja também as [capturas e os vídeos da Gestão de Editais](docs/operacao.md#guia-visual-da-gestão-de-editais), com exemplos do checklist, do salvamento automático e da Agenda no celular.

## Como funciona

```mermaid
flowchart LR
    A["Coleta manual ou agendada"] --> B["PNCP ou fonte simulada e SHA-256"]
    B --> C["Fila de ingestão no RabbitMQ"]
    C --> D["Processamento idempotente"]
    D --> E["Transação no PostgreSQL"]
    E --> F["Outbox → evento de retificação no RabbitMQ"]
    E --> G["Após o commit → alerta SSE no Angular"]
```

- **Entregas repetidas.** O identificador do evento evita efeitos duplicados. O hash do conteúdo preserva a revisão quando duas coletas trazem os mesmos dados.
- **Atualizações concorrentes.** A chave canônica impede a criação duplicada de um edital. O locking otimista protege a revisão atual.
- **Publicação após a gravação.** A outbox grava o evento de retificação junto da revisão e o publica com confirmação do RabbitMQ. A interface recebe alertas SSE após o commit.

| Área | Tecnologias |
| --- | --- |
| Backend | Java 25, Spring Boot 3.5, Spring Data JPA e Spring AMQP |
| Mensageria e dados | RabbitMQ, PostgreSQL e Flyway |
| Frontend | Angular 21, TypeScript, componentes standalone e Signals |
| Execução e testes | Docker Compose, Nginx, Maven e JUnit |

## Documentação

- [Regras de negócio](docs/regras-de-negocio.md) — identidade, revisões, critérios de alerta e exemplos.
- [Arquitetura](docs/arquitetura.md) — estrutura do código, transações, concorrência, RabbitMQ e SSE.
- [Operação e testes](docs/operacao.md) — API, configuração, roteiro de verificação e comandos.
- [Manutenção do código](docs/manutencao.md) — invariantes e verificações por tipo de alteração.

## Teste ponta a ponta local

```sh
./scripts/test-e2e.sh
```

O script usa um Compose isolado com dados simulados para verificar coleta, gestão de participações, histórico, alerta SSE e reprocessamento de falhas.

## Próximas evoluções

Ampliar a cobertura incremental do PNCP e definir os requisitos para uma eventual implantação pública.
