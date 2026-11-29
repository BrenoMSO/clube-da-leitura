import { Router } from 'express';
import { leituraController } from '../controllers/leituraController';
import { authMiddleware } from '../middlewares/authMiddleware';

const router = Router();

// Todas as rotas de leitura são protegidas por autenticação JWT
router.use(authMiddleware);

/**
 * @openapi
 * /api/leituras/{leituraId}/progresso:
 *   patch:
 *     summary: Atualizar progresso de páginas lidas
 *     description: Atualiza a contagem de páginas lidas de uma leitura. Se as páginas lidas atingirem o total, o status concluído é automaticamente marcado como true.
 *     tags:
 *       - Leituras
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leituraId
 *         required: true
 *         schema:
 *           type: string
 *         description: Identificador único da leitura (ObjectId).
 *         example: 65f1a2b3c4d5e6f7a8b9c0d3
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - paginasLidas
 *             properties:
 *               paginasLidas:
 *                 type: integer
 *                 minimum: 0
 *                 example: 340
 *                 description: Quantidade atualizada de páginas concluídas até o momento.
 *     responses:
 *       200:
 *         description: Progresso atualizado com sucesso.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 mensagem:
 *                   type: string
 *                   example: Progresso atualizado com sucesso!
 *                 leitura:
 *                   $ref: '#/components/schemas/Leitura'
 *       400:
 *         description: Quantidade de páginas inválida, negativa ou maior que o total do livro.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Não autenticado.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: A leitura informada pertence a outro usuário.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Registro de leitura não encontrado.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       500:
 *         description: Erro interno no servidor.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
router.patch('/:leituraId/progresso', (req, res) =>
  leituraController.atualizarProgresso(req, res)
);

/**
 * @openapi
 * /api/leituras/{leituraId}/avaliar:
 *   patch:
 *     summary: Avaliar leitura concluída
 *     description: Atribui uma nota de 1 a 5 estrelas para um livro concluído (100% lido).
 *     tags:
 *       - Leituras
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leituraId
 *         required: true
 *         schema:
 *           type: string
 *         description: Identificador único da leitura (ObjectId).
 *         example: 65f1a2b3c4d5e6f7a8b9c0d3
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - avaliacao
 *             properties:
 *               avaliacao:
 *                 type: integer
 *                 minimum: 1
 *                 maximum: 5
 *                 example: 5
 *                 description: Nota inteira de avaliação entre 1 e 5 estrelas.
 *     responses:
 *       200:
 *         description: Avaliação registrada com sucesso.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 mensagem:
 *                   type: string
 *                   example: Avaliação registrada com sucesso!
 *                 leitura:
 *                   $ref: '#/components/schemas/Leitura'
 *       400:
 *         description: O livro ainda não foi concluído ou a nota é inválida.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Não autenticado.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: A leitura informada pertence a outro usuário.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Registro de leitura não encontrado.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       500:
 *         description: Erro interno no servidor.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
router.patch('/:leituraId/avaliar', (req, res) =>
  leituraController.avaliar(req, res)
);

/**
 * @openapi
 * /api/leituras/{leituraId}:
 *   patch:
 *     summary: Atualizar total de páginas da leitura
 *     description: Permite ao dono da leitura corrigir o total de páginas do livro, recalculando conclusão e avaliação se necessário.
 *     tags:
 *       - Leituras
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leituraId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - totalPaginas
 *             properties:
 *               totalPaginas:
 *                 type: integer
 *                 minimum: 1
 *                 example: 500
 *     responses:
 *       200:
 *         description: Leitura atualizada com sucesso.
 *       400:
 *         description: Total de páginas inválido.
 *       401:
 *         description: Não autenticado.
 *       403:
 *         description: Sem permissão para alterar esta leitura.
 *       404:
 *         description: Leitura não encontrada.
 *   delete:
 *     summary: Remover livro da competição
 *     description: Exclui a leitura do grupo. Pode ser executado pelo dono da leitura ou pelo criador do grupo.
 *     tags:
 *       - Leituras
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leituraId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Leitura removida com sucesso.
 *       401:
 *         description: Não autenticado.
 *       403:
 *         description: Sem permissão para remover esta leitura.
 *       404:
 *         description: Leitura não encontrada.
 */
router.patch('/:leituraId', (req, res) => leituraController.atualizar(req, res));
router.delete('/:leituraId', (req, res) => leituraController.excluir(req, res));

/**
 * @openapi
 * /api/leituras/{leituraId}/avaliacao:
 *   delete:
 *     summary: Remover avaliação da leitura
 *     description: Remove apenas a nota de avaliação (estrelas) da leitura sem apagar o livro nem o progresso.
 *     tags:
 *       - Leituras
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leituraId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Avaliação removida com sucesso.
 *       401:
 *         description: Não autenticado.
 *       403:
 *         description: Sem permissão para remover a avaliação desta leitura.
 *       404:
 *         description: Leitura não encontrada.
 */
router.delete('/:leituraId/avaliacao', (req, res) =>
  leituraController.removerAvaliacao(req, res)
);

export default router;
