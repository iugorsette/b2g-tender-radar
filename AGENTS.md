# Instruções para trabalhar no Radar de Editais

Leia o [guia de manutenção](docs/manutencao.md) antes de alterar o projeto. Consulte os documentos relacionados ao comportamento que será afetado:

- [Regras de negócio](docs/regras-de-negocio.md) para coleta, revisões, perfis e alertas.
- [Arquitetura](docs/arquitetura.md) para transações, idempotência, contratos de eventos, DLQ e SSE.
- [Operação e testes](docs/operacao.md) para configuração, contratos HTTP e comandos de verificação.

Confirme as regras no código e nos testes. Preserve as invariantes relevantes e atualize código, testes e documentação juntos quando mudar um comportamento. O README apresenta o que já é demonstrável. `tmp/roteiro.md`, quando presente, é um rascunho pessoal ignorado pelo Git.

## Templates Angular

- Use pipes puros para formatação que depende dos valores recebidos, como datas, situações de editais e listas de palavras-chave. Passe dependências variáveis como argumentos. Por exemplo, passe o valor do Signal `now()` para o pipe de tempo relativo.
- Leia Signals diretamente no template, como `loading()`. Use `computed()` para valores derivados de outros Signals, como permissões da sessão ou diferenças entre revisões.
- Use métodos em eventos como `(click)` e `(ngSubmit)`. Em expressões avaliadas durante a renderização, evite chamar métodos comuns para repetir cálculos, especialmente dentro de `@for`. Mantenha comparações e acessos simples a propriedades no template.
