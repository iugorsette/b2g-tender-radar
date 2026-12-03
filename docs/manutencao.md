# Manutenção do código

Use este guia antes de alterar código, migrar dados ou ajustar comportamento. Ele vale para pessoas e assistentes de IA. Os detalhes implementados ficam nas [regras de negócio](regras-de-negocio.md), na [arquitetura](arquitetura.md) e nos [contratos e testes](operacao.md).

## Regras para mudanças

- Parta da entrada usada pelo produto e siga até a regra que a controla. Coleta manual e agendada compartilham `IngestionService`. A ingestão passa por `TenderProcessor` e a correspondência por `WatchMatcher`.
- Preserve a organização por responsabilidade. Controllers tratam HTTP, serviços aplicam as regras e repositórios cuidam da persistência. Reaproveite os tipos e pontos de entrada existentes. Crie abstrações quando houver um uso concreto.
- Preserve a compatibilidade com dados já gravados e mensagens já publicadas. Mudanças em nomes JSON, formato de evento, chave ou hash precisam considerar consumidores e reentregas anteriores.
- Use uma nova migração Flyway para alterações de esquema. Preserve as migrações aplicadas e valide a evolução sobre um banco com registros existentes. O Hibernate continua responsável pela validação.
- Mantenha regras de elegibilidade e integridade no backend. Validação Angular serve para feedback imediato. Ao alterar a API, confira também os modelos e o cliente em `shared/radar-api.ts`.
- No Angular, mantenha componentes standalone, Signals para estado local e o encerramento das requisições e conexões no ciclo de vida da tela. Preserve estados de carregamento, vazio e erro e confira os rótulos dos controles.
- Use os tokens de estado em `frontend/src/styles.css` para cores de situação, conexão e feedback. Mantenha os rótulos textuais e aplique `.tabular` a valores e contadores e `.identifier` a números de processo, controle PNCP e códigos IBGE.
- Atualize a documentação e os testes atingidos quando mudar um comportamento. Se o código divergir dos documentos, reproduza o caso, explicite qual regra está em discussão e corrija a fonte adequada. Use o roteiro privado para anotações de trabalho.

## Invariantes antes de entregar

| Se mexer em… | Confira… |
| --- | --- |
| Chave, normalização ou hash | Entregas antigas continuam processáveis. Mudanças intencionais no hash preveem dados existentes e evitam criar retificações artificiais em massa. |
| Gravação de edital | Estado atual, histórico, eventos processados, alertas e outbox confirmam juntos. Entrega duplicada e observação mais antiga preservam a revisão. O contador público de revisão é distinto de `@Version`. |
| Retry, outbox ou DLQ | Um erro deixa o trabalho recuperável. A remoção depende da confirmação de publicação. Repetir o processamento preserva os efeitos já aplicados. |
| Perfis e alertas | Limites de valor continuam inclusivos. UF e faixa combinam com a regra de palavras-chave. Alterações em perfis afetam apenas revisões futuras e o SSE só emite após commit. |
| DTOs, filtros ou telas | Confira o contrato REST e as interfaces TypeScript. Exercite detalhes com uma e várias versões. Valide carregamento, vazio e erro, além da desconexão e reconexão quando mexer em SSE. |

## Verificação por tipo de alteração

- **Domínio e persistência.** Rode os testes Maven. Mudanças de concorrência, migração ou idempotência requerem os cenários de integração em PostgreSQL.
- **RabbitMQ e SSE.** Use o fluxo de demonstração no Compose e verifique que uma revisão gera o alerta esperado. Mudanças no tratamento de falhas também precisam de uma execução com DLQ no ambiente local.
- **Frontend.** Rode `npm ci` e `npm run build` em `frontend`. Abra as telas atingidas e verifique os caminhos de erro relevantes.
- **Documentação.** Abra os links e confira os comandos, caminhos, exemplos e imagens contra o código ou a aplicação.

Os comandos e os exemplos de verificação estão em [Operação e testes](operacao.md).
