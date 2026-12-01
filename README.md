# Radar de Editais · b2g-tender-radar

Aplicação full stack para acompanhar editais de compras públicas, identificar o que mudou em uma retificação e receber alertas de acordo com o que se quer monitorar. Um perfil pode acompanhar, por exemplo, editais de notebooks em São Paulo dentro de uma faixa de valor.

O ambiente de demonstração usa editais simulados e funciona sem acesso ao PNCP depois do primeiro build. O cliente HTTP para a fonte oficial está previsto e tem um esqueleto no código.

## O que já funciona

- **Editais.** Coleta agendada ou manual, com filtros por texto, UF e situação.
- **Histórico.** Registro de cada revisão, comparação por campo e indicação de publicação, retificação ou suspensão.
- **Monitoramento.** Perfis por palavras-chave, UF e valor estimado, com notificações em tempo real via SSE.
- **Operação.** Retentativas automáticas de processamento, consulta à fila de falhas e reprocessamento pela API.

## Experimente

Na raiz do projeto, com Docker e Docker Compose:

```sh
docker compose up --build
```

Abra [Radar de Editais](http://localhost:8080). A primeira execução baixa as imagens e dependências. O banco e o RabbitMQ sobem com a aplicação.

1. Em **Editais**, aguarde a coleta inicial ou clique em **Disparar coleta**.
2. Em **Monitoramento**, crie um perfil ativo com a palavra-chave `notebooks`, UF `SP` e faixa de R$ 400 mil a R$ 600 mil. Deixe a página aberta.
3. Em outra aba, selecione **Retificação de exemplo** em **Editais** e dispare a coleta. O exemplo acrescenta 10 notebooks, muda a condição de entrega e eleva o valor de R$ 480 mil para R$ 520 mil.
4. Confira o alerta e abra o edital para comparar as duas versões. Repetir a coleta no mesmo cenário preserva o histórico. O cenário **Suspensão de exemplo** acrescenta uma revisão com essa situação.

![Comparação de duas versões do edital simulado de notebooks com mudanças na situação, na descrição e no valor](docs/imagens/historico-edital.png)

## Como funciona

```mermaid
flowchart LR
    A["Coleta manual ou agendada"] --> B["Fonte simulada e SHA-256"]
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
| Backend | Java 21, Spring Boot 3.5, Spring Data JPA e Spring AMQP |
| Mensageria e dados | RabbitMQ, PostgreSQL e Flyway |
| Frontend | Angular 21, TypeScript, componentes standalone e Signals |
| Execução e testes | Docker Compose, Nginx, Maven e JUnit |

## Documentação

- [Regras de negócio](docs/regras-de-negocio.md) — identidade, revisões, critérios de alerta e exemplos.
- [Arquitetura](docs/arquitetura.md) — estrutura do código, transações, concorrência, RabbitMQ e SSE.
- [Operação e testes](docs/operacao.md) — API, configuração, roteiro de verificação e comandos.
- [Manutenção do código](docs/manutencao.md) — invariantes e verificações por tipo de alteração.

## Próximas evoluções

Integrar a fonte oficial do PNCP, validar automaticamente o fluxo RabbitMQ → PostgreSQL → SSE e definir os requisitos para uma eventual implantação pública.
