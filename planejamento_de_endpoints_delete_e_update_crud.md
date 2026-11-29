# Planejamento de Evolução da API: Endpoints `DELETE` e `UPDATE`

Para fechar o ciclo CRUD de forma segura e coerente com a arquitetura atual (`grupoRoutes.ts`, `leituraRoutes.ts` e `authRoutes.ts`), as operações de exclusão e atualização foram estruturadas por nível de responsabilidade, autorização e impacto no banco de dados.

---

## 1. Mapa de Endpoints `DELETE` Planejados

| Recurso | Método e Rota | Quem pode executar | Confirmação no Backend | Efeito no Banco (Cascata) |
| :--- | :--- | :--- | :--- | :--- |
| **Livro na competição** | `DELETE /api/leituras/:leituraId` | Dono da leitura (ou criador do grupo) | Não obrigatória | Remove a leitura e recalcula o ranking |
| **Avaliação do livro** | `DELETE /api/leituras/:leituraId/avaliacao` | Dono da leitura | Não obrigatória | Zera apenas o campo `avaliacao` |
| **Sair do grupo** | `DELETE /api/grupos/:grupoId/membros/me` | Próprio membro autenticado | Opcional | Remove o usuário de `membros` e apaga suas leituras no grupo |
| **Expulsar membro** | `DELETE /api/grupos/:grupoId/membros/:usuarioId` | Apenas o criador do grupo | Não obrigatória | Remove o alvo de `membros` e apaga as leituras dele no grupo |
| **Excluir grupo** | `DELETE /api/grupos/:grupoId` | Apenas o criador do grupo | **Obrigatória** (nome do grupo) | Apaga todas as leituras do grupo e depois o próprio grupo |
| **Excluir conta** | `DELETE /api/auth/conta` | Próprio usuário autenticado | **Obrigatória** (senha atual) | Remove leituras, desvincula de grupos e apaga o usuário |

---

## 2. Detalhamento e Regras de Negócio por Endpoint

### A. Deleção de livro na competição (`leituraRoutes.ts`)

* **Rota:** `DELETE /api/leituras/:leituraId`
* **Permissão:** Verifica se `leitura.usuarioId` corresponde ao `req.usuarioId` extraído do token JWT. Caso se deseje dar poder de moderação ao criador do grupo, basta permitir também se `grupo.criadorId === req.usuarioId`. Se não tiver permissão, retorna `403 Forbidden`.
* **Impacto no ranking:** Como o ranking é calculado a partir das leituras vinculadas ao grupo, apagar o documento da coleção `readings` remove automaticamente aquelas páginas da pontuação do usuário.

### B. Remoção de avaliação sem apagar o livro (`leituraRoutes.ts`)

* **Rota:** `DELETE /api/leituras/:leituraId/avaliacao`
* **Uso:** Útil quando o usuário deseja retirar a nota dada a um livro concluído sem perder o histórico de páginas lidas. Internamente, define `avaliacao = undefined` (ou `null`) no documento.

### C. Saída voluntária vs. Expulsão de usuário (`grupoRoutes.ts`)

Separar a ação de "sair por conta própria" da ação de "ser removido pelo criador" mantém as regras de autorização mais claras e fáceis de testar:

* **Sair do grupo (`DELETE /api/grupos/:grupoId/membros/me`):**
  * Remove o próprio `req.usuarioId` do array `membros` do grupo e executa `Leitura.deleteMany({ grupoId, usuarioId })` para que o usuário não continue aparecendo como "fantasma" no ranking.
  * **Caso de borda (criador saindo):** Se o usuário logado for o criador do grupo, a API deve adotar uma das seguintes estratégias:
    1. Bloquear a saída com `400 Bad Request`, exigindo que ele transfira a liderança ou exclua o grupo; ou
    2. Transferir automaticamente a liderança para o próximo membro da lista (e excluir o grupo caso ele seja o último integrante).
* **Expulsar membro (`DELETE /api/grupos/:grupoId/membros/:usuarioId`):**
  * Valida se `req.usuarioId` é o criador do grupo (`403 Forbidden` caso contrário).
  * Impede que o criador expulse a si mesmo por essa rota (`400 Bad Request`).
  * Remove o `usuarioId` do array `membros` e apaga as leituras dele naquele grupo.

### D. Deleção de grupo com confirmação (`grupoRoutes.ts`)

* **Rota:** `DELETE /api/grupos/:grupoId`
* **Estrutura da confirmação:** Além da caixa de diálogo ("Tem certeza?") no *frontend*, recomenda-se uma trava real na API (no estilo do GitHub ao apagar repositórios), exigindo no corpo da requisição — ou em um *header* customizado como `X-Confirm-Group-Name` — o nome exato do grupo:

```json
{
  "confirmacaoNome": "Clube de Ficção Científica"
}
```

* **Validação:** O *controller* verifica primeiro se o usuário é o criador (`403 Forbidden`) e, em seguida, compara `confirmacaoNome` com `grupo.nome` (`400 Bad Request` caso não coincida).
* **Remoção em cascata:** Primeiro executa `Leitura.deleteMany({ grupoId })` e só então `Grupo.findByIdAndDelete(grupoId)`.

### E. Deleção de conta do usuário (`authRoutes.ts`)

* **Rota:** `DELETE /api/auth/conta`
* **Confirmação:** Exige `{ "senha": "..." }` no corpo da requisição e valida com `bcrypt.compare` contra o hash salvo no banco.
* **Limpeza:** Remove todas as leituras do usuário, utiliza `$pull` para removê-lo do array `membros` de todos os grupos em que participa e trata os grupos em que ele era o criador (seguindo a mesma regra definida para a saída voluntária).

---

## 3. Decisões Arquiteturais Importantes no Backend

* **Remoção em cascata manual no Mongoose:** Diferente de bancos SQL com `ON DELETE CASCADE`, o MongoDB não apaga documentos referenciados automaticamente. Sempre remova documentos `Leitura` órfãos ao excluir um grupo ou remover um membro para evitar sujeira no banco e erros nas agregações de ranking.
* **Hard Delete vs. Soft Delete:**
  * **Hard Delete (`deleteOne`/`deleteMany`):** Mais simples e suficiente para o MVP — remove definitivamente o registro do banco.
  * **Soft Delete (`ativo: false` ou `deletadoEm: Date`):** Indicado caso o projeto passe a exigir funcionalidade de "desfazer exclusão", auditoria ou histórico de temporadas passadas.
* **Código HTTP de retorno (`200` vs. `204`):** Em REST estrito, `204 No Content` (sem corpo) é o padrão para `DELETE`. Contudo, retornar `200 OK` com um JSON curto (`{ "mensagem": "Grupo excluído com sucesso." }`) simplifica o tratamento com `fetch` no *frontend* e deixa os testes mais legíveis no Swagger.
* **Uso de `body` em requisições `DELETE`:** Express, `fetch` e Swagger suportam corpo JSON no `DELETE` normalmente. Caso se deseje evitar qualquer incompatibilidade com proxies ou clientes HTTP mais restritivos, a confirmação do grupo pode ser enviada via *query param* (`?confirmacao=NomeDoGrupo`) ou *header*.
* **Autorização (`401` vs. `403`):** O `authMiddleware.ts` permanece responsável pelo `401 Unauthorized` (usuário não autenticado). Já os *controllers* de `DELETE` passam a retornar `403 Forbidden` (usuário autenticado, porém sem permissão sobre o recurso ou grupo).

---

## 4. Visão Rápida dos Novos `UPDATE`s para Fechar o CRUD

Para complementar os endpoints `PATCH` já existentes em leituras, os próximos candidatos naturais de atualização são:

* `PATCH /api/grupos/:grupoId` — editar `nome` e `descricao` do grupo (apenas criador).
* `PATCH /api/grupos/:grupoId/codigo-convite` — gerar um novo código de convite caso o antigo vaze (apenas criador).
* `PATCH /api/auth/perfil` — atualizar `nome`, `username` ou `senha` do usuário logado.
* `PATCH /api/leituras/:leituraId` — corrigir `totalPaginas` caso a Google Books API tenha retornado uma contagem incorreta para a edição física utilizada pelo leitor.