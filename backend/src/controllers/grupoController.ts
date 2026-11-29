import { Request, Response } from 'express';
import { Types } from 'mongoose';
import { Grupo, IGrupo } from '../models/Grupo';
import { Leitura } from '../models/Leitura';
import { getParamString } from '../utils/params';
import { gerarCodigoConviteUnico, removerUsuarioDoGrupo } from '../utils/grupoHelpers';

const popularGrupoPorId = (grupoId: Types.ObjectId | string) =>
  Grupo.findById(grupoId)
    .populate('criadorId', 'nome email username')
    .populate('membros', 'nome email username');

const buscarGrupoParaAcao = async (
  req: Request,
  res: Response,
  options?: { exigirCriador?: boolean; mensagemPermissao?: string }
): Promise<{ usuarioId: string; grupo: IGrupo } | null> => {
  const usuarioId = req.usuarioId;
  const grupoId = getParamString(req.params.grupoId);

  if (!usuarioId) {
    res.status(401).json({ mensagem: 'Usuário não autenticado.' });
    return null;
  }

  if (!grupoId || !Types.ObjectId.isValid(grupoId)) {
    res.status(400).json({ mensagem: 'ID de grupo inválido.' });
    return null;
  }

  const grupo = await Grupo.findById(grupoId);
  if (!grupo) {
    res.status(404).json({ mensagem: 'Grupo não encontrado.' });
    return null;
  }

  if (options?.exigirCriador && grupo.criadorId.toString() !== usuarioId) {
    res.status(403).json({
      mensagem:
        options.mensagemPermissao || 'Apenas o criador do grupo pode realizar esta ação.',
    });
    return null;
  }

  return { usuarioId, grupo };
};

export class GrupoController {
  async criar(req: Request, res: Response): Promise<void> {
    try {
      const usuarioId = req.usuarioId;
      const { nome, descricao } = req.body;

      if (!usuarioId) {
        res.status(401).json({ mensagem: 'Usuário não autenticado.' });
        return;
      }

      if (!nome || typeof nome !== 'string' || nome.trim().length < 3) {
        res.status(400).json({ mensagem: 'O nome do grupo deve ter pelo menos 3 caracteres.' });
        return;
      }

      const codigo = await gerarCodigoConviteUnico();

      const novoGrupo = await Grupo.create({
        nome: nome.trim(),
        descricao: descricao ? String(descricao).trim() : '',
        codigoConvite: codigo,
        criadorId: new Types.ObjectId(usuarioId),
        membros: [new Types.ObjectId(usuarioId)],
      });

      const grupoPopulato = await popularGrupoPorId(novoGrupo._id);

      res.status(201).json({
        mensagem: 'Grupo criado com sucesso!',
        grupo: grupoPopulato,
      });
    } catch (error: any) {
      res.status(500).json({
        mensagem: 'Erro interno ao criar grupo.',
        detalhes: error.message,
      });
    }
  }

  async listar(req: Request, res: Response): Promise<void> {
    try {
      const usuarioId = req.usuarioId;

      if (!usuarioId) {
        res.status(401).json({ mensagem: 'Usuário não autenticado.' });
        return;
      }

      const grupos = await Grupo.find({
        membros: new Types.ObjectId(usuarioId),
      })
        .populate('criadorId', 'nome email username')
        .populate('membros', 'nome email username')
        .sort({ createdAt: -1 });

      res.status(200).json(grupos);
    } catch (error: any) {
      res.status(500).json({
        mensagem: 'Erro interno ao listar grupos.',
        detalhes: error.message,
      });
    }
  }

  async entrar(req: Request, res: Response): Promise<void> {
    try {
      const usuarioId = req.usuarioId;
      const { codigoConvite } = req.body;

      if (!usuarioId) {
        res.status(401).json({ mensagem: 'Usuário não autenticado.' });
        return;
      }

      if (!codigoConvite || typeof codigoConvite !== 'string') {
        res.status(400).json({ mensagem: 'Código de convite é obrigatório.' });
        return;
      }

      const codigoLimpo = codigoConvite.trim().toUpperCase();
      const grupo = await Grupo.findOne({ codigoConvite: codigoLimpo });

      if (!grupo) {
        res.status(404).json({ mensagem: 'Grupo não encontrado com o código fornecido.' });
        return;
      }

      const jaMembro = grupo.membros.some(
        (membroId) => membroId.toString() === usuarioId
      );

      if (jaMembro) {
        res.status(200).json({
          mensagem: 'Você já faz parte deste grupo.',
          grupo,
        });
        return;
      }

      grupo.membros.push(new Types.ObjectId(usuarioId));
      await grupo.save();

      const grupoAtualizado = await Grupo.findById(grupo._id)
        .populate('criadorId', 'nome email username')
        .populate('membros', 'nome email username');

      res.status(200).json({
        mensagem: 'Você entrou no grupo com sucesso!',
        grupo: grupoAtualizado,
      });
    } catch (error: any) {
      res.status(500).json({
        mensagem: 'Erro interno ao entrar no grupo.',
        detalhes: error.message,
      });
    }
  }

  async detalhes(req: Request, res: Response): Promise<void> {
    try {
      const usuarioId = req.usuarioId;
      const grupoId = getParamString(req.params.grupoId);

      if (!usuarioId) {
        res.status(401).json({ mensagem: 'Usuário não autenticado.' });
        return;
      }

      if (!grupoId || !Types.ObjectId.isValid(grupoId)) {
        res.status(400).json({ mensagem: 'ID de grupo inválido.' });
        return;
      }

      const grupo = await Grupo.findById(grupoId)
        .populate('criadorId', 'nome email username')
        .populate('membros', 'nome email username');

      if (!grupo) {
        res.status(404).json({ mensagem: 'Grupo não encontrado.' });
        return;
      }

      const usuarioPertenceAoGrupo = grupo.membros.some(
        (membro: any) => membro._id.toString() === usuarioId
      );

      if (!usuarioPertenceAoGrupo) {
        res.status(403).json({ mensagem: 'Você não tem permissão para visualizar este grupo.' });
        return;
      }

      // Buscar todas as leituras deste grupo para calcular o ranking
      const todasLeituras = await Leitura.find({ grupoId: new Types.ObjectId(grupoId) })
        .populate('usuarioId', 'nome email username');

      // Calcular o ranking: agrupar paginasLidas por membro do grupo
      const pontuacaoPorUsuario: Record<string, { nome: string; username?: string; email: string; pontos: number; totalLivros: number }> = {};

      // Inicializa todos os membros com 0 pontos para que todos apareçam no ranking
      grupo.membros.forEach((membro: any) => {
        pontuacaoPorUsuario[membro._id.toString()] = {
          nome: membro.nome,
          username: membro.username,
          email: membro.email,
          pontos: 0,
          totalLivros: 0,
        };
      });

      todasLeituras.forEach((leitura: any) => {
        const uId = leitura.usuarioId?._id?.toString() || leitura.usuarioId?.toString();
        if (pontuacaoPorUsuario[uId]) {
          pontuacaoPorUsuario[uId].pontos += leitura.paginasLidas || 0;
          pontuacaoPorUsuario[uId].totalLivros += 1;
        }
      });

      const ranking = Object.entries(pontuacaoPorUsuario)
        .map(([uId, dados]) => ({
          usuarioId: uId,
          nome: dados.nome,
          username: dados.username,
          email: dados.email,
          pontos: dados.pontos,
          totalLivros: dados.totalLivros,
        }))
        .sort((a, b) => b.pontos - a.pontos)
        .map((item, index) => ({
          posicao: index + 1,
          ...item,
        }));

      // Separar as leituras do usuário logado neste grupo
      const minhasLeituras = todasLeituras
        .filter((l: any) => {
          const uId = l.usuarioId?._id?.toString() || l.usuarioId?.toString();
          return uId === usuarioId;
        })
        .sort((a: any, b: any) => b.createdAt.getTime() - a.createdAt.getTime());

      res.status(200).json({
        grupo: {
          _id: grupo._id,
          nome: grupo.nome,
          descricao: grupo.descricao,
          codigoConvite: grupo.codigoConvite,
          criadorId: grupo.criadorId,
          membros: grupo.membros,
          createdAt: grupo.createdAt,
        },
        ranking,
        minhasLeituras,
      });
    } catch (error: any) {
      res.status(500).json({
        mensagem: 'Erro interno ao buscar detalhes do grupo.',
        detalhes: error.message,
      });
    }
  }

  async atualizar(req: Request, res: Response): Promise<void> {
    try {
      const resultado = await buscarGrupoParaAcao(req, res, {
        exigirCriador: true,
        mensagemPermissao: 'Apenas o criador do grupo pode editar suas informações.',
      });
      if (!resultado) return;

      const { grupo } = resultado;
      const { nome, descricao } = req.body;

      if (nome === undefined && descricao === undefined) {
        res.status(400).json({
          mensagem: 'Informe ao menos um campo para atualizar (nome ou descricao).',
        });
        return;
      }

      if (nome !== undefined) {
        if (typeof nome !== 'string' || nome.trim().length < 3) {
          res.status(400).json({ mensagem: 'O nome do grupo deve ter pelo menos 3 caracteres.' });
          return;
        }
        grupo.nome = nome.trim();
      }

      if (descricao !== undefined) {
        grupo.descricao = String(descricao).trim();
      }

      await grupo.save();
      const grupoAtualizado = await popularGrupoPorId(grupo._id);

      res.status(200).json({
        mensagem: 'Grupo atualizado com sucesso!',
        grupo: grupoAtualizado,
      });
    } catch (error: any) {
      res.status(500).json({
        mensagem: 'Erro interno ao atualizar grupo.',
        detalhes: error.message,
      });
    }
  }

  async atualizarCodigoConvite(req: Request, res: Response): Promise<void> {
    try {
      const resultado = await buscarGrupoParaAcao(req, res, {
        exigirCriador: true,
        mensagemPermissao: 'Apenas o criador do grupo pode gerar um novo código de convite.',
      });
      if (!resultado) return;

      const { grupo } = resultado;
      grupo.codigoConvite = await gerarCodigoConviteUnico();
      await grupo.save();

      const grupoAtualizado = await popularGrupoPorId(grupo._id);

      res.status(200).json({
        mensagem: 'Código de convite atualizado com sucesso!',
        codigoConvite: grupo.codigoConvite,
        grupo: grupoAtualizado,
      });
    } catch (error: any) {
      res.status(500).json({
        mensagem: 'Erro interno ao atualizar código de convite.',
        detalhes: error.message,
      });
    }
  }

  async sair(req: Request, res: Response): Promise<void> {
    try {
      const resultado = await buscarGrupoParaAcao(req, res);
      if (!resultado) return;

      const { usuarioId, grupo } = resultado;

      const pertenceAoGrupo = grupo.membros.some(
        (membroId) => membroId.toString() === usuarioId
      );

      if (!pertenceAoGrupo) {
        res.status(403).json({ mensagem: 'Você não é membro deste grupo.' });
        return;
      }

      const { grupoExcluido, novoCriadorId } = await removerUsuarioDoGrupo(grupo, usuarioId);

      res.status(200).json({
        mensagem: grupoExcluido
          ? 'Você saiu do grupo e ele foi excluído por não possuir mais membros.'
          : 'Você saiu do grupo com sucesso.',
        grupoExcluido,
        ...(novoCriadorId ? { novoCriadorId } : {}),
      });
    } catch (error: any) {
      res.status(500).json({
        mensagem: 'Erro interno ao sair do grupo.',
        detalhes: error.message,
      });
    }
  }

  async expulsarMembro(req: Request, res: Response): Promise<void> {
    try {
      const resultado = await buscarGrupoParaAcao(req, res, {
        exigirCriador: true,
        mensagemPermissao: 'Apenas o criador do grupo pode remover membros.',
      });
      if (!resultado) return;

      const { usuarioId, grupo } = resultado;
      const targetUsuarioId = getParamString(req.params.usuarioId);

      if (!targetUsuarioId || !Types.ObjectId.isValid(targetUsuarioId)) {
        res.status(400).json({ mensagem: 'ID de usuário inválido.' });
        return;
      }

      if (targetUsuarioId === usuarioId) {
        res.status(400).json({
          mensagem: 'O criador não pode expulsar a si mesmo do grupo.',
        });
        return;
      }

      const membroExiste = grupo.membros.some(
        (membroId) => membroId.toString() === targetUsuarioId
      );

      if (!membroExiste) {
        res.status(404).json({ mensagem: 'Usuário não é membro deste grupo.' });
        return;
      }

      await removerUsuarioDoGrupo(grupo, targetUsuarioId);
      const grupoAtualizado = await popularGrupoPorId(grupo._id);

      res.status(200).json({
        mensagem: 'Membro removido do grupo com sucesso.',
        grupo: grupoAtualizado,
      });
    } catch (error: any) {
      res.status(500).json({
        mensagem: 'Erro interno ao expulsar membro.',
        detalhes: error.message,
      });
    }
  }

  async excluir(req: Request, res: Response): Promise<void> {
    try {
      const resultado = await buscarGrupoParaAcao(req, res, {
        exigirCriador: true,
        mensagemPermissao: 'Apenas o criador do grupo pode excluí-lo.',
      });
      if (!resultado) return;

      const { grupo } = resultado;
      const confirmacaoBody = req.body?.confirmacaoNome;
      const confirmacaoHeader = req.header('X-Confirm-Group-Name');
      const confirmacaoNome =
        typeof confirmacaoBody === 'string'
          ? confirmacaoBody
          : typeof confirmacaoHeader === 'string'
            ? confirmacaoHeader
            : '';

      if (!confirmacaoNome || confirmacaoNome.trim() !== grupo.nome) {
        res.status(400).json({
          mensagem:
            'Confirmação inválida. Informe o nome exato do grupo para confirmar a exclusão.',
        });
        return;
      }

      await Leitura.deleteMany({ grupoId: grupo._id });
      await Grupo.findByIdAndDelete(grupo._id);

      res.status(200).json({ mensagem: 'Grupo excluído com sucesso.' });
    } catch (error: any) {
      res.status(500).json({
        mensagem: 'Erro interno ao excluir grupo.',
        detalhes: error.message,
      });
    }
  }
}

export const grupoController = new GrupoController();
