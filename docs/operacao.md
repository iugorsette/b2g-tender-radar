# Operação e testes

## Ambiente local

Com Docker e Docker Compose, copie `.env.example` para `.env` e preencha `RADAR_AUTH_OPERATOR_PASSWORD` antes de executar `docker compose up --build` na raiz. Abra `http://localhost:8080` e entre como `operator`. O [painel do RabbitMQ](http://localhost:15672) usa as credenciais locais `radar` / `radar-local`. O Flyway prepara o esquema no primeiro start. O PostgreSQL e o RabbitMQ mantêm seu estado em volumes do Compose.

O primeiro build baixa imagens e dependências. Por padrão a aplicação consulta o PNCP. O modo de demonstração funciona com os serviços locais e os dados simulados. O Compose publica os serviços acessíveis pelo navegador apenas no loopback.

O arquivo `.env` é ignorado pelo Git. As variáveis do [exemplo](../.env.example) também podem ser fornecidas pelo shell.

### Acompanhar mudanças durante o desenvolvimento

Na raiz do projeto, rode:

```sh
docker compose up --build --watch
```

Ao salvar mudanças em `frontend/` ou `backend/`, o Compose reconstrói e recria o serviço correspondente. Mantenha o terminal aberto e atualize o navegador em `http://localhost:8080` após a reconstrução. Se o ambiente já estiver rodando, `docker compose watch --no-up` ativa o acompanhamento em um segundo terminal. [Docker Compose Watch](https://docs.docker.com/compose/how-tos/file-watch)

### Configuração

| Variável | Padrão | Uso |
| --- | --- | --- |
| `RADAR_AUTH_OPERATOR_PASSWORD` | vazia | Habilita a conta `operator`. |
| `RADAR_AUTH_READER_PASSWORD` | vazia | Habilita a conta opcional `reader`. |
| `RADAR_INGESTION_SOURCE` | `pncp` | Fonte oficial. Use `mock` para a demonstração offline. |
| `RADAR_INGESTION_ENABLED` | `true` | Habilita o agendamento. A API de disparo manual continua disponível com `false`. |
| `RADAR_INGESTION_INTERVAL_MS` | `300000` | Intervalo em milissegundos entre disparos do agendamento do PNCP, ou após a coleta no mock. |
| `RADAR_MOCK_COUNT` | `12` | Quantidade de editais simulados, entre 1 e 200. |
| `RADAR_MOCK_STAGE` | `ORIGINAL` | Cenário inicial. Alternativas: `AMENDED` e `SUSPENDED`. |
| `RADAR_PNCP_LOOKBACK_DAYS` | `3` | Janela inicial inclusiva em dias no fuso de Brasília, entre 1 e 30. Períodos pendentes anteriores continuam na fila. |
| `RADAR_PNCP_MODALITIES` | `6,4` | Códigos de modalidade do PNCP separados por vírgula. Os padrões são pregão eletrônico e concorrência eletrônica. |
| `RADAR_PNCP_UF` | vazia | UF passada à API oficial. Use, por exemplo, `SP` para recortar a coleta. |
| `RADAR_PNCP_PAGE_SIZE` | `50` | Registros por página, de 10 a 50. |
| `RADAR_PNCP_MAX_PAGES` | `2` | Orçamento de páginas por modalidade e execução, de 1 a 20. As próximas páginas ficam registradas para outra coleta. |

Os demais padrões do backend, como o atraso inicial do agendamento, o intervalo da outbox e as retentativas, estão em [`application.yml`](../backend/src/main/resources/application.yml).

### Senha local

Gere uma senha aleatória no seu terminal.

```sh
openssl rand -hex 24
```

Copie o resultado para `RADAR_AUTH_OPERATOR_PASSWORD` no `.env` e use `operator` como usuário no login. Se o `.env` já tiver uma senha configurada, use o valor existente. Para habilitar `reader`, gere outra senha e preencha `RADAR_AUTH_READER_PASSWORD`. Depois de alterar o arquivo, execute `docker compose up -d backend` para aplicar as credenciais.

## API

Todas as rotas abaixo usam o prefixo `/api/v1`.

| Método | Rota | Entrada e retorno |
| --- | --- | --- |
| GET | `/session` | Retorna `{operator: boolean}` para a sessão atual. |
| GET | `/session/csrf` | Retorna `204` e disponibiliza o token CSRF no cookie `XSRF-TOKEN`. |
| POST | `/session/login` | Recebe `username` e `password` como dados de formulário, com o token CSRF no cabeçalho. Retorna `204` no sucesso ou `401` se o login falhar. |
| POST | `/session/logout` | Encerra a sessão e retorna `204`. |
| GET | `/tenders` | Filtros opcionais `q`, `status`, `uf` (uma sigla ou várias separadas por vírgula), `municipality` (até 50 códigos IBGE de sete dígitos separados por vírgula), `minValue` e `maxValue`. Ordenação pela última atualização com `sort=recent` (padrão) ou `sort=oldest`. Paginação com `page` a partir de 0 e `size` de 1 a 100 (padrão 12). Retorna `items`, `page`, `totalPages`, `totalItems` e a fonte ativa em `source`. |
| GET | `/tenders/{id}` | UUID do edital. Retorna `tender` e `versions`, ou `404`. |
| POST | `/ingestion/trigger` | Retorna `202`. No PNCP, inicia ou devolve a execução em andamento, com o mesmo formato de `/ingestion/status`. No mock, aceita `stage` e retorna `correlationId`, `published`, `truncated` e `skipped` após confirmar o lote no broker. |
| GET | `/ingestion/status` | Retorna a execução PNCP mais recente ou `204`. Inclui estado, etapas feitas e totais, páginas consultadas, registros confirmados e descartados, página em andamento, quantidade de períodos pendentes e a data do mais antigo. |
| GET | `/profiles` | Lista os perfis no formato `{id, settings}`. |
| POST | `/profiles` | Recebe o objeto de parâmetros do perfil em JSON e retorna `201` com `{id, settings}`. |
| PUT | `/profiles/{id}` | Substitui os parâmetros do perfil, ou retorna `404`. |
| DELETE | `/profiles/{id}` | Exclui perfil e alertas relacionados. Retorna `204` ou `404`. |
| GET | `/alerts` | Lista até 50 alertas, do mais recente ao mais antigo. |
| GET | `/alerts/stream` | Abre `text/event-stream`. Cada evento `tender-alert` tem o ID do alerta e um payload JSON. |
| GET | `/ops/dlq` | `limit` de 1 a 100 (padrão 20). Retorna metadados e prévia das mensagens, que são recolocadas na fila. `replayCount` conta as republicações manuais da mensagem. |
| POST | `/ops/dlq/reprocess` | `limit` de 1 a 100 (padrão 1). Retorna `reprocessed` com a contagem de republicações confirmadas. O consumidor processa em seguida. |

`status` dos editais aceita `PUBLISHED`, `AMENDED` e `SUSPENDED`. A execução do PNCP passa por `QUEUED` e `RUNNING` e termina em `COMPLETED`, `PARTIAL` ou `FAILED`. Falhas do PNCP ou na publicação da página aparecem no progresso, com os períodos preservados para retomada. No mock, a coleta pode retornar `409` em caso de concorrência ou `503` quando o broker falha.

O login em `/login` cria uma sessão no backend. Cada senha configurada deve ter pelo menos 12 caracteres e até 72 bytes. Uma senha vazia desabilita a conta correspondente. `reader` pode consultar a lista e o detalhe de editais. `operator` também pode usar perfis, alertas, coleta e DLQ. A API retorna `401` para clientes sem sessão válida e `403` para operações fora da permissão da conta ou mutações autenticadas sem um token CSRF válido. Para uso fora do loopback, configure HTTPS e cookies seguros na implantação.

## Cache de listagens

Em `/tenders`, os filtros de UF e município somam as áreas. A interface expande as macrorregiões em UFs para consultar a API. O exemplo `?uf=ES,MG,RJ,SP&municipality=4106902&minValue=100000&maxValue=300000.50` busca no Sudeste e em Curitiba/PR dentro da faixa informada. Os limites usam ponto decimal na API, aceitam até 14 dígitos inteiros e duas casas decimais e incluem as extremidades. Faixas invertidas, valores inválidos, siglas desconhecidas e códigos municipais fora do formato retornam `400`.

O catálogo local `frontend/public/municipios-ibge.json` foi gerado a partir da lista oficial consultada em 9 de dezembro de 2026. Cada registro guarda código IBGE em texto, nome e sigla da UF. Para atualizar, baixe a lista completa, obtenha a UF da região imediata ou, quando ausente, da microrregião, e ordene os registros por código. Os testes conferem a cobertura das 27 UFs e a unicidade dos códigos. [Lista de municípios do IBGE](https://servicodados.ibge.gov.br/api/v1/localidades/municipios)

A interface guarda as listas de editais e perfis em memória por até 20 segundos. A chave de editais inclui o texto, as UFs efetivas, os municípios, a faixa, a situação, a ordenação, a página e a quantidade por página. Para o operador, a tela de Editais consulta a coleta do PNCP em segundo plano e atualiza os resultados conforme as páginas são confirmadas. O painel de progresso só acompanha a execução escolhida ao clicar em **Coletar do PNCP**. Criar, editar ou excluir um perfil invalida a sua listagem.

O detalhe de um edital e o histórico de alertas são consultados diretamente na API. A conexão SSE continua ativa na tela de monitoramento e recupera os alertas recentes ao reconectar.

O Nginx revalida o HTML do Angular a cada navegação. Os arquivos JavaScript e CSS usam nomes baseados no conteúdo para evitar que uma atualização deixe o navegador usando a interface de uma versão anterior.

## Demonstração pela API

Para coletar dados reais, use `POST /api/v1/ingestion/trigger` sem `stage`. O exemplo usa a fonte mock, iniciada com `RADAR_INGESTION_SOURCE=mock docker compose up --build`, e o edital de notebooks no cenário original. Em Bash, abra uma sessão como `operator` e carregue o token CSRF da sessão autenticada.

```bash
radar_url=http://localhost:8080
radar_cookies=$(mktemp)
curl -fsS -c "$radar_cookies" "$radar_url/api/v1/session/csrf"
radar_login_token=$(awk '$6 == "XSRF-TOKEN" { print $7 }' "$radar_cookies")
read -rsp 'Senha de operator: ' radar_password
printf '\n'
printf '%s' "$radar_password" | curl -fsS -b "$radar_cookies" -c "$radar_cookies" \
  -H "X-XSRF-TOKEN: $radar_login_token" --data-urlencode 'username=operator' \
  --data-urlencode 'password@-' "$radar_url/api/v1/session/login"
unset radar_password
curl -fsS -b "$radar_cookies" -c "$radar_cookies" "$radar_url/api/v1/session"
radar_csrf=$(awk '$6 == "XSRF-TOKEN" { print $7 }' "$radar_cookies")
```

Crie um perfil e filtre a lista.

```sh
curl -fsS -b "$radar_cookies" -H "X-XSRF-TOKEN: $radar_csrf" "$radar_url/api/v1/profiles" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Tecnologia em SP","active":true,"keywords":["notebooks"],"ufs":["SP"],"minValue":400000,"maxValue":600000}'

curl -fsS -b "$radar_cookies" "$radar_url/api/v1/tenders?q=notebooks&uf=SP"
```

Em um terminal, deixe o SSE aberto:

```sh
curl -NsS -b "$radar_cookies" "$radar_url/api/v1/alerts/stream"
```

Em outro terminal, configure `radar_url`, `radar_cookies` e `radar_csrf` na mesma sessão ou abra uma sessão própria. Envie a retificação para processamento.

```sh
curl -fsS -X POST -b "$radar_cookies" -H "X-XSRF-TOKEN: $radar_csrf" \
  "$radar_url/api/v1/ingestion/trigger?stage=AMENDED"
```

Com a configuração padrão, o resultado esperado é um lote com `published: 12`. Após o processamento, a consulta de detalhes (`/api/v1/tenders/{id}`) mostra a nova revisão e o SSE exibe o evento abaixo. IDs e horários variam.

```text
id:<id-do-alerta>
event:tender-alert
data:{"id":"<id-do-alerta>","profileId":"<id-do-perfil>","profileName":"Tecnologia em SP","tenderId":"<id-do-edital>","tenderTitle":"Aquisição de notebooks para a rede municipal","status":"AMENDED","revision":2,"createdAt":"<data-hora-ISO>","source":"MOCK"}
```

Em um banco que já passou por outros cenários, muda também o número da revisão. Repetir o mesmo cenário deve preservar o histórico e a contagem de alertas daquele perfil.

Para inspecionar falhas de processamento:

```sh
curl -fsS -b "$radar_cookies" "$radar_url/api/v1/ops/dlq?limit=10"
curl -fsS -X POST -b "$radar_cookies" -H "X-XSRF-TOKEN: $radar_csrf" \
  "$radar_url/api/v1/ops/dlq/reprocess?limit=1"
```

Cada republicação manual abre um novo ciclo de até quatro tentativas. Se a causa persistir, a mensagem volta à DLQ com `replayCount` incrementado. O backend registra as republicações confirmadas e as falhas de publicação com `eventId` e `correlationId`. Se o broker falhar no meio do lote, a API retorna `503`. As mensagens confirmadas seguem para processamento e as pendentes voltam à DLQ.

## Testes

Com Java 25 e Maven, os testes unitários rodam com:

```sh
cd backend
mvn test
```

Os testes de integração usam PostgreSQL e Flyway. Com o Compose ativo, crie o banco separado uma vez:

```sh
docker compose exec -T postgres createdb -U radar tenders_test
```

A partir da raiz do projeto, rode:

```sh
docker run --rm --network b2g-tender-radar_default \
  -e RADAR_INTEGRATION_TESTS=true \
  -e SPRING_DATASOURCE_URL=jdbc:postgresql://postgres:5432/tenders_test \
  -v "$PWD/backend:/source:ro" maven:3.9-eclipse-temurin-25 \
  sh -c 'cp -r /source /test && cd /test && mvn -B -ntp test'
```

A suíte cobre os critérios de correspondência, publicação e retificação, suspensão, observações antigas, duplicidade de entrega (inclusive concorrente), a persistência da outbox e a coleta paginada do PNCP com respostas HTTP simuladas. A integração exercita a transação do consumidor com PostgreSQL.

Use Node 24 para testar e compilar a interface fora do Docker.

```sh
cd frontend
npm ci
npm test
npm run build
```

Para conferir o painel de coleta, entre como operador durante uma execução agendada do PNCP. Verifique que **Coletar do PNCP** está disponível e o painel está oculto. Clique e confira que o botão muda para **Coletando…**, o painel acompanha a execução existente e a aba Rede mostra apenas consultas de status, sem um novo disparo. Depois que a execução terminar, confira que o próximo agendamento fica oculto até outro clique.

Para conferir a busca, digite um termo e pressione Enter. Abra o funil, combine uma região, uma UF e um município pesquisado por nome, e compare a lista antes e depois de aplicar. Experimente uma faixa invertida, remova um filtro aplicado e confira que Esc devolve o foco ao funil. Mude **Por página** e confirme que a lista volta à primeira página com os filtros ativos. Abra um edital e volte para conferir se filtros, tamanho e página foram restaurados. Em uma janela estreita, confira se o painel ocupa a tela inteira e se a paginação permanece acessível acima da barra de navegação.

Para conferir **Gestão de Editais**, selecione **Acompanhar edital** na lista e confira a ficha em **Triagem**. Adicione um item manual, inclua uma tarefa sugerida e vincule uma tarefa própria com prazo ao item. Aguarde o salvamento automático e confira a ação nas visualizações **Kanban** e **Lista**. No Kanban, arraste o edital para **Preparando proposta** e depois para **Proposta enviada**. Em uma coluna cheia, confirme que os cartões rolam sob o cabeçalho e que a página permanece fixa. Abra e feche uma ficha e confira se a coluna voltou no mesmo ponto. Confira que o Radar abre a ficha para informar data e itens do envio. Abra **Agenda** pelo menu e confira a tarefa na semana do prazo. Registre o envio, altere o resultado do item e encerre a ficha. Recarregue e consulte a coluna **Encerrado**. Repita com outra conta para verificar a separação das carteiras. Se houver favoritos locais, confira também **Importar salvos deste navegador**.

Na ficha, confira o título do edital no cabeçalho e na aba do navegador. Marque e desmarque uma tarefa pelo checkbox, edite seu prazo e vínculo e teste dispensar e reabrir. Confira que o progresso e a próxima ação mudam na hora. Aguarde **Tudo salvo**, recarregue a página e confirme a marcação. Edite novamente e feche logo após digitar para conferir o salvamento ao sair. Ao passar para **Proposta enviada**, confira que a ficha só grava a etapa após preencher a data do envio e marcar um item enviado. Abra a mesma ficha em duas abas, salve uma edição em uma delas e edite a cópia desatualizada. Confirme que a segunda aba mantém a edição e oferece **Carregar versão atual**.

Abra um editor de tarefa, use o ícone **Expandir ficha** e volte ao painel lateral para conferir que o editor continua aberto. Reduza a largura da janela ampliada até **Checklist** e **Participação** ficarem empilhados. No celular, confira a ficha em tela cheia e use os atalhos de seção. Teste os ícones da ficha, do menu, da Agenda, da paginação e da edição de perfis com Tab e Enter e confira o nome anunciado por um leitor de tela.

### Teste ponta a ponta local

Na raiz, com Docker e Docker Compose, execute:

```sh
./scripts/test-e2e.sh
```

O script sobe backend, frontend, RabbitMQ e PostgreSQL em um projeto Compose temporário, com volumes próprios, portas acessíveis apenas na rede de teste e o agendamento desabilitado. A suíte usa o mock para exercitar a coleta e a retificação, verifica as revisões pela API e confere a recuperação do histórico e a retomada de alertas SSE após reconectar pelo Nginx. Também testa a recuperação de um evento válido e a contagem de republicações quando a falha persiste.

A suíte também verifica login com senha inválida, permissões das duas contas, ausência de sessão, proteção CSRF e encerramento da sessão. Ao terminar, o script remove os contêineres, a rede e os volumes do projeto temporário. Em caso de falha, imprime o erro e os logs dos serviços antes da limpeza.

## Dados de demonstração da Gestão de Editais

Com o Compose local em execução e a senha da conta configurada em `.env`, rode na raiz do projeto:

```sh
node scripts/seed-participations.mjs
```

O script cria dez editais simulados identificados por **(demonstração)**, com prazos vencidos e futuros, tarefas, sessões, mudanças a revisar e resultados parciais ou encerrados. Abra **Gestão de Editais** como `operator`. As fichas encerradas aparecem na coluna **Encerrado** e na **Lista**. Para preencher a carteira de leitor, rode com o argumento `reader`. Repetir o comando preserva as fichas e datas já registradas.

### Guia visual da Gestão de Editais

As capturas mostram o Radar com dados de demonstração. Os vídeos são curtos e sem áudio.

**Kanban e Lista.** Passe o ponteiro sobre um cartão ou uma linha para ver o fundo realçado. Clique em qualquer área para abrir a ficha. No Kanban, arraste um cartão e confira a mudança de coluna pela posição do cartão. O cartão mostra a próxima ação, o prazo e os avisos da ficha.

![Kanban da Gestão de Editais com dez editais de demonstração distribuídos em cinco etapas](imagens/gestao-kanban.png)

**Checklist e ficha ampliada.** Abra o cartão, use o ícone de expandir e marque uma tarefa. O rodapé confirma o salvamento automático. Ao fechar a ficha, o cartão já mostra a próxima ação.

https://github.com/user-attachments/assets/a59cb451-4af0-419c-8b44-03131c8be6ea


![Ficha ampliada com o checklist ao lado dos campos de participação e o rodapé indicando Tudo salvo](imagens/ficha-checklist-expandida.png)

**Agenda.** Use as setas para navegar pelas semanas e selecione o título de uma tarefa ou sessão para abrir a ficha vinculada.

![Agenda semanal com tarefas, sessões e prazos distribuídos pelos dias da semana](imagens/agenda-semanal.png)

**No celular.** Abra uma tarefa pela Agenda. A ficha ocupa a tela inteira, e os atalhos no cabeçalho levam ao checklist e aos campos de participação.

https://github.com/user-attachments/assets/6ecf1969-737b-4fee-8e7d-f877af9a8419


![Ficha em tela cheia no celular, com título do edital, atalhos de seção e progresso do checklist](imagens/ficha-no-celular.png)

## API de participações

Leitores e operadores usam a sessão e a proteção CSRF das demais rotas. O identificador nas rotas é o UUID do edital.

| Método e rota | Operação |
| --- | --- |
| `GET /api/v1/participations` | Lista as fichas da conta com dados do edital, estado de trabalho, versão e referências de revisão. |
| `GET /api/v1/participations/{id}` | Consulta a ficha e seu histórico. |
| `POST /api/v1/participations/{id}` | Acompanha o edital. Uma chamada repetida retorna a ficha existente. |
| `PUT /api/v1/participations/{id}` | Salva o agregado `work` enviado com a `version` atual. |
| `POST /api/v1/participations/{id}/review` | Confirma a leitura usando `version`, `tenderRevision` e `officialRevision`. |

Um edital ou uma ficha indisponível para a conta devolve `404`. Uma versão desatualizada devolve `409`. O backend retorna `400` para dados inválidos, como um encerramento com resultado pendente. Datas enviadas pela API são valores ISO 8601 com fuso. O detalhe da contratação usa a API de consulta do PNCP. O endereço da API de itens pode ser ajustado por `RADAR_PNCP_ITEMS_BASE_URL` no ambiente do backend.
