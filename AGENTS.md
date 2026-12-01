# Instruções para trabalhar no Radar de Editais

Leia o [guia de manutenção](docs/manutencao.md) antes de alterar o projeto. Consulte os documentos relacionados ao comportamento que será afetado:

- [Regras de negócio](docs/regras-de-negocio.md) para coleta, revisões, perfis e alertas.
- [Arquitetura](docs/arquitetura.md) para transações, idempotência, contratos de eventos, DLQ e SSE.
- [Operação e testes](docs/operacao.md) para configuração, contratos HTTP e comandos de verificação.

Confirme as regras no código e nos testes. Preserve as invariantes relevantes e atualize código, testes e documentação juntos quando mudar um comportamento. O README apresenta o que já é demonstrável. `tmp/roteiro.md`, quando presente, é um rascunho pessoal ignorado pelo Git.
