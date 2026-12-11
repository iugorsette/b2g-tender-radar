# Regras de negócio

Este documento descreve o comportamento atual do Radar de Editais. A [arquitetura](arquitetura.md) explica como as regras são garantidas. A [API e os exemplos de execução](operacao.md) permitem reproduzi-las.

## Coleta

A coleta manual e o agendamento usam a mesma fonte. A fonte padrão consulta editais reais na API do PNCP. O modo mock simula 12 editais, com diferentes UFs, modalidades e faixas de valor. O agendamento dispara após 2 segundos e, por padrão, repete a cada 5 minutos. No mock, um disparo concorrente retorna `409`. No PNCP, disparos durante uma execução devolvem o progresso da coleta em andamento.

Cada coleta tem um `correlationId` e cada item publicado recebe um `eventId`. No PNCP, a publicação acontece por página e o disparo responde `202` assim que a execução está registrada. No mock, a resposta traz a quantidade confirmada pelo RabbitMQ. Os editais aparecem na lista à medida que o consumidor grava as revisões.

### Editais reais e origem

O Radar começa pelos pregões e concorrências eletrônicas dos últimos três dias de calendário por padrão, contando o dia atual. Ele registra as páginas pendentes por data e modalidade, respeitando a UF configurada. Ao atingir o orçamento ou encontrar uma falha, mantém os períodos pendentes para outra execução, inclusive os que já saíram da janela inicial.

O painel de progresso aparece depois que o operador clica em **Coletar do PNCP**. Se houver uma coleta em andamento, o botão passa a mostrar **Coletando…** e a tela acompanha essa execução. O painel mostra o progresso, a quantidade enviada ao RabbitMQ e o período pendente mais antigo. O operador pode filtrar editais ou abrir um detalhe e voltar à lista durante o acompanhamento. A próxima execução agendada fica em segundo plano até outro clique.

O [recorte é configurável](operacao.md#ambiente-local). O detalhe exibe o órgão publicador, o número de controle, a situação informada no PNCP e o link oficial. Consulte a publicação e seus anexos para confirmar prazos, requisitos e situação. O órgão ou entidade que publica no PNCP é responsável pelos dados oficiais. [Perguntas e respostas do PNCP](https://www.gov.br/pncp/pt-br/pncp/perguntas-e-respostas)

A listagem e os alertas mostram só a fonte ativa. Editais simulados e reais mantêm históricos próprios. Se o PNCP estiver indisponível, a coleta informa a falha e os editais oficiais já gravados permanecem disponíveis.

### Cenários da demonstração

| Cenário | Alteração no edital de notebooks em SP |
| --- | --- |
| `ORIGINAL` | 120 notebooks, valor de R$ 480.000,00. |
| `AMENDED` | O texto registra mais 10 notebooks, entrega em até 45 dias e o valor passa para R$ 520.000,00. |
| `SUSPENDED` | Mantém o conteúdo retificado e acrescenta aviso de suspensão. |

Os demais editais mantêm seu conteúdo. O cenário selecionado manualmente vale também nas próximas coletas agendadas daquela instância. Após reiniciar o backend, volta a valer o cenário configurado. Selecionar `ORIGINAL` após uma mudança gera outra revisão se o conteúdo divergir do atual.

## Identidade e conteúdo do edital

- A chave canônica de um edital oficial é `PNCP:<número de controle>`. Assim, órgãos diferentes que usam o mesmo número de processo no mesmo município mantêm editais distintos. A fonte simulada preserva a chave `ibgeCode:processNumber:modality`. A mesma chave mantém o UUID do edital.
- IBGE com sete dígitos, título, descrição e UF são obrigatórios. A UF do edital usa duas letras e é normalizada para maiúsculas. O valor estimado é opcional, usa reais com até duas casas decimais e deve ser não negativo. A URL também é opcional e, quando presente, exige prefixo HTTP ou HTTPS.
- O SHA-256 considera, nesta ordem, IBGE, processo, modalidade, título, descrição, UF, valor e URL. Os campos passam pela normalização do snapshot, incluindo quebras de linha CRLF para LF na descrição e valor na escala de duas casas. Para o PNCP, o hash inclui também a fonte, o número de controle, o órgão e a situação oficial. Identificadores de entrega, horários e status calculado ficam fora do hash. Valores do PNCP com precisão maior são arredondados para centavos.

## Revisões e situações

| Condição após a validação do hash | Resultado |
| --- | --- |
| `eventId` já registrado com o mesmo hash | A entrega é ignorada. |
| `eventId` já registrado com outro hash | A entrega é rejeitada, preservando o estado anterior. |
| Chave ainda desconhecida | Cria o edital e grava o snapshot da revisão 1. Perfis ativos são avaliados. |
| Observação anterior à última aceita | Registra a entrega, preserva o edital e mantém a revisão atual. |
| Mesma chave e mesmo hash, com observação válida | Atualiza o horário observado. O histórico, a data pública de alteração e os alertas ficam como estavam. |
| Mesma chave com outro hash, com observação válida | Atualiza o edital, grava a próxima revisão inteira, avalia perfis e registra um evento de retificação na outbox. |

A comparação temporal usa o momento da coleta. A regra descarta observações estritamente anteriores. Uma volta a um conteúdo antigo gera revisão quando esse hash difere do conteúdo atual.

| Situação | Regra |
| --- | --- |
| `PUBLISHED` | Primeira revisão sem indicação de interrupção na respectiva fonte. |
| `AMENDED` | Revisão posterior sem indicação de interrupção na respectiva fonte. |
| `SUSPENDED` | Qualquer revisão interrompida segundo a regra da fonte. |

No PNCP, suspensão, revogação e anulação entram no grupo de editais interrompidos. O detalhe preserva a situação oficial na origem. No modo mock, a classificação usa uma expressão regular sobre o texto sem acentos e em minúsculas. Ela reconhece termos como “suspenso”, “suspensão”, “revogado” e “revogação”. A situação representa a classificação do Radar. O texto é processado sem interpretação de contexto ou negação e pode gerar falsos positivos.

## Consulta e comparação

- A lupa e a tecla Enter executam a busca por trecho no título, na descrição, no número do processo, no órgão ou no número de controle PNCP. A busca ignora diferenças entre maiúsculas e minúsculas e distingue acentos.
- O ícone de funil abre os filtros de localização, valor estimado, situação e ordenação. É possível combinar macrorregiões, UFs e municípios. O edital aparece se a localização da unidade do órgão estiver em pelo menos uma das áreas escolhidas. Por exemplo, Sudeste e Curitiba/PR incluem todos os editais do Sudeste e também os de Curitiba.
- A busca de municípios aceita nomes com ou sem acentos e mostra a UF junto do nome. Os campos de valor aceitam dígitos e formatam em reais durante a digitação. Os dois últimos dígitos são os centavos. Por exemplo, `123456` vira R$ 1.234,56. Os limites são opcionais e inclusivos. Editais sem valor estimado ficam fora dos resultados quando há algum limite. A listagem aplica localização, valor, situação e texto juntos.
- A lista ordena pela data da última mudança de conteúdo, da mais recente para a mais antiga por padrão. É possível inverter essa ordem. O ID desempata datas iguais, e uma coleta sem novas revisões preserva a ordem.
- A coluna **Atualizado no Radar** e os cartões exibem a data e a hora de Brasília junto com o tempo decorrido, como “há 2 minutos”. O tempo decorrido se atualiza enquanto a lista está aberta.
- A tela grava a última busca, os filtros aplicados, a ordenação, a página e a quantidade por página no navegador. Os filtros aplicados aparecem como opções removíveis abaixo da busca. Um link com parâmetros abre a consulta indicada na URL. Ao abrir um edital e voltar, a lista mantém a consulta e a página. Buscar, aplicar ou remover filtros e mudar a quantidade por página levam à primeira página. No rodapé dos resultados, o seletor **Por página** oferece 12, 25, 50 ou 100 editais.
- Em telas largas, o controle de recolher o menu fica acima da conta. O navegador guarda a preferência. O menu recolhido exibe os ícones de navegação e de saída. Em telas estreitas, a marca e o ícone de saída ficam fixos no topo e os atalhos de navegação ficam fixos na parte inferior.
- Os filtros abrem em um painel lateral, que ocupa a tela inteira no celular. O ícone de borracha limpa o painel e o ícone de confirmação aplica as alterações, mantendo o texto da busca já executada. Fechar o painel ou pressionar Esc descarta o rascunho. Em telas estreitas, a lista usa cartões com órgão, UF, situação, valor e data da última atualização no Radar. A ação **Abrir edital no PNCP** aparece no detalhe.
- O detalhe usa o número do processo no cabeçalho e apresenta o objeto completo em uma seção própria. O atalho do PNCP fica no topo dos editais oficiais. A situação do PNCP e a classificação do Radar aparecem com rótulos próprios.
- O detalhe apresenta o estado atual e as revisões da mais recente para a mais antiga. A comparação mostra mudanças de situação, título, descrição, valor, UF, URL, órgão publicador e situação oficial. A interface inicia com as duas últimas versões e permite escolher outras.
- Os snapshots são completos e imutáveis. O contador de revisão exibido ao usuário corresponde ao conteúdo. O campo técnico `@Version` também pode mudar ao registrar uma observação sem revisão nova.

## Gestão de Editais

A ação **Acompanhar edital** na lista ou no detalhe cria uma ficha em **Triagem**. A carteira fica no servidor e acompanha o login de leitor ou operador. Sessões que usam o mesmo login veem a mesma carteira. O Radar oferece a importação dos salvos do navegador para o login correspondente. Importações repetidas preservam fichas que já existem.

| Etapa | Dados da participação |
| --- | --- |
| Triagem | Itens e lotes de interesse, motivo da decisão e anotações. |
| Preparando proposta | Checklist de cotação, especificações, documentos e proposta. |
| Proposta enviada | Data e hora do envio, itens enviados, protocolo opcional e sessão quando conhecida. |
| Acompanhando disputa e resultado | Sessões, diligências, convocações, habilitação, recursos e resultados parciais. |
| Encerrado | Desfecho de todos os itens enviados ou motivo do encerramento sem envio. |

O fornecedor pode adicionar sugestões da etapa e criar tarefas próprias. Cada linha do checklist mostra o título, o prazo e o item ou lote vinculado, quando houver. Marque a caixa para concluir a tarefa e desmarque para reabrir. Em **Editar**, é possível alterar o título, o prazo, o vínculo, a nota e o link ou dispensar a tarefa. Tarefas dispensadas podem ser reabertas e ficam fora do progresso. A marcação atualiza a próxima ação na ficha. O avanço da etapa é manual, assim como correções e reabertura da ficha. O histórico registra mudanças de etapa, edições e a confirmação de leitura de mudanças oficiais.

A ficha grava as alterações automaticamente após uma breve pausa na edição. O rodapé mostra o andamento e indica quando faltam dados para registrar um envio ou encerramento. Ao fechar a ficha, o Radar tenta gravar as alterações válidas que ainda estão pendentes. Se houver alterações que não puderam ser gravadas, pede confirmação antes de descartá-las. Quando a versão no servidor mudou, o Radar oferece **Carregar versão atual** e pede confirmação antes de descartar o rascunho local.

A Gestão de Editais abre em **Kanban** na primeira visita e guarda a visualização escolhida no navegador. A Lista agrupa os editais por etapa e ordena cada grupo pelo prazo da próxima ação, começando pelas vencidas. O Kanban tem a mesma ordem por etapa. Os cartões exibem a próxima ação, o prazo e mudanças ou bloqueios que pedem atenção. Cartões encerrados resumem os desfechos. Clicar em qualquer área do cartão ou da linha abre a ficha. O fundo realça a área inteira ao passar o ponteiro. O Kanban ocupa a altura disponível, com rolagem vertical dentro das colunas abaixo dos cabeçalhos. Para mudar de etapa, arraste o cartão ou edite a etapa na ficha. O cartão aparece na nova coluna assim que a mudança é salva. Quando a mudança exige dados ainda ausentes, o Radar abre a ficha na seção que precisa ser preenchida. A etapa fica registrada no histórico.

A ficha mostra o título do edital no cabeçalho. Ela abre em um painel lateral no desktop e em tela cheia no celular, mantendo o quadro ou a lista no fundo. No painel lateral e no celular, as seções ficam uma abaixo da outra. Use o ícone **Expandir ficha** para ocupar quase toda a janela. Na ficha ampliada, **Checklist** e **Participação** ficam lado a lado quando há espaço. Voltar ao painel lateral preserva o rascunho.

As próximas ações consideram o prazo oficial de propostas, sessões e tarefas abertas. O prazo de envio sai das ações quando o envio é registrado. Uma suspensão pausa o prazo oficial e preserva os dados de trabalho. As duas visualizações incluem as fichas encerradas.

O Radar consulta o PNCP para obter a janela de propostas, a situação, os itens e o portal de origem. Mostra quando consultou os dados pela última vez e preserva os dados em caso de falha. Datas são exibidas no horário de Brasília. Após a referência inicial, mudanças oficiais ficam a revisar até confirmação do usuário. A situação oficial pode mudar enquanto a etapa do fornecedor permanece a mesma.

## Agenda

A Agenda tem acesso próprio no menu. Organiza por semana os prazos oficiais de envio de propostas, as sessões a acompanhar e as pendências com data das fichas ativas da conta. Exibe a origem do prazo e abre a ficha a partir do compromisso. O horário de referência é Brasília.

## Perfis de monitoramento

Em telas estreitas, **Notificações** e **Perfis** têm acessos separados. **Novo perfil** abre o formulário dentro de **Perfis**, com foco no campo **Nome**. Em telas largas, as duas seções aparecem lado a lado.

- Um perfil tem nome, estado ativo ou inativo, palavras-chave, UFs e limites de valor opcionais. O nome é obrigatório e tem até 120 caracteres. A API recebe listas de até 30 palavras-chave de até 80 caracteres e até 27 UFs válidas.
- Palavras-chave são normalizadas sem caixa ou acentos e sem espaços nas extremidades. UFs usam maiúsculas. As listas são deduplicadas.
- Os limites em reais aceitam até 14 dígitos inteiros e duas casas decimais. O mínimo e o máximo são inclusivos. Quando ambos existem, o mínimo deve ser menor ou igual ao máximo.
- Criar, editar ou ativar um perfil afeta as próximas revisões processadas. Editais existentes só geram alerta para esse perfil quando houver uma nova revisão compatível.
- Desativar um perfil preserva alertas anteriores. Excluí-lo remove também seus alertas. O alerta registra o nome do perfil e o título do edital no momento da criação.

### Quando uma revisão gera alerta

O perfil precisa estar ativo e todas as condições preenchidas precisam ser atendidas:

| Critério | Correspondência |
| --- | --- |
| Palavras-chave | Pelo menos um termo aparece como trecho no título ou na descrição, ignorando caixa e acentos. Uma lista vazia aceita qualquer texto. |
| UFs | Uma das UFs informadas coincide com a UF do edital. Uma lista vazia aceita qualquer UF. |
| Valor | O valor publicado satisfaz todos os limites informados. Edital sem valor só corresponde a perfis sem limites. |

Exemplo: um perfil ativo com palavras-chave `notebooks` e `fibra óptica`, UF `SP` e faixa de R$ 400 mil a R$ 600 mil corresponde ao edital simulado de notebooks em SP por R$ 520 mil. A mesma descrição no RJ, acima de R$ 600 mil ou sem valor informado fica fora desse perfil.

Existe no máximo um alerta por perfil, edital e revisão. Uma primeira publicação, uma retificação ou uma suspensão pode notificar se a revisão for compatível. Coleta sem mudança, entrega duplicada ou observação antiga preservam os alertas existentes. A interface combina os 50 alertas recentes com as notificações novas recebidas via SSE.

## Pontos de entrada no código

- [Coleta e cenários](../backend/src/main/java/br/com/tenderradar/ingestion/)
- [Identidade, conteúdo e revisões](../backend/src/main/java/br/com/tenderradar/domain/tenders/)
- [Perfis e alertas](../backend/src/main/java/br/com/tenderradar/alerts/)
- [Testes de integração do processamento](../backend/src/test/java/br/com/tenderradar/domain/tenders/TenderProcessorIntegrationTest.java) e [testes de correspondência](../backend/src/test/java/br/com/tenderradar/alerts/WatchMatcherTest.java)
