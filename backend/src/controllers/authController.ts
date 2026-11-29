import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import { Usuario } from '../models/Usuario';
import { Grupo } from '../models/Grupo';
import { Leitura } from '../models/Leitura';
import { removerUsuarioDoGrupo } from '../utils/grupoHelpers';

const escapeRegex = (str: string): string => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const USERNAME_REGEX = /^[a-zA-Z0-9_.-]+$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const validarNome = (nome: unknown): string | null => {
  if (typeof nome !== 'string' || nome.trim().length < 2) {
    return 'O nome deve ter pelo menos 2 caracteres.';
  }
  return null;
};

const validarUsername = (username: unknown): string | null => {
  if (typeof username !== 'string' || username.trim().length < 2) {
    return 'O nome de usuário deve ter pelo menos 2 caracteres.';
  }
  if (!USERNAME_REGEX.test(username.trim())) {
    return 'O nome de usuário deve conter apenas letras, números, sublinhados (_), hífens (-) ou pontos (.).';
  }
  return null;
};

const validarSenha = (senha: unknown): string | null => {
  if (typeof senha !== 'string' || senha.length < 6) {
    return 'A senha deve ter pelo menos 6 caracteres.';
  }
  return null;
};

export class AuthController {
  async registrar(req: Request, res: Response): Promise<void> {
    try {
      const { nome, username, email, senha } = req.body;

      if (!nome || !username || !email || !senha) {
        res.status(400).json({ mensagem: 'Nome, usuário, email e senha são obrigatórios.' });
        return;
      }

      const erroNome = validarNome(nome);
      if (erroNome) {
        res.status(400).json({ mensagem: erroNome });
        return;
      }

      const erroUsername = validarUsername(username);
      if (erroUsername) {
        res.status(400).json({ mensagem: erroUsername });
        return;
      }

      const usernameNormalizado = username.trim();

      if (typeof email !== 'string') {
        res.status(400).json({ mensagem: 'Por favor, informe um email válido.' });
        return;
      }

      const emailNormalizado = email.toLowerCase().trim();
      if (!EMAIL_REGEX.test(emailNormalizado)) {
        res.status(400).json({ mensagem: 'Por favor, informe um email válido.' });
        return;
      }

      const erroSenha = validarSenha(senha);
      if (erroSenha) {
        res.status(400).json({ mensagem: erroSenha });
        return;
      }

      const usernameExistente = await Usuario.findOne({
        username: { $regex: new RegExp(`^${escapeRegex(usernameNormalizado)}$`, 'i') },
      });

      if (usernameExistente) {
        res.status(400).json({ mensagem: 'Já existe um usuário com este nome de usuário.' });
        return;
      }

      const usuarioExistente = await Usuario.findOne({ email: emailNormalizado });

      if (usuarioExistente) {
        res.status(400).json({ mensagem: 'Já existe uma conta cadastrada com este email.' });
        return;
      }

      const salt = await bcrypt.genSalt(10);
      const senhaHash = await bcrypt.hash(senha, salt);

      const novoUsuario = await Usuario.create({
        nome: nome.trim(),
        username: usernameNormalizado,
        email: emailNormalizado,
        senha: senhaHash,
      });

      res.status(201).json({
        mensagem: 'Usuário cadastrado com sucesso!',
        usuario: {
          id: novoUsuario._id,
          nome: novoUsuario.nome,
          username: novoUsuario.username,
          email: novoUsuario.email,
          createdAt: novoUsuario.createdAt,
        },
      });
    } catch (error: any) {
      res.status(500).json({
        mensagem: 'Erro interno ao registrar usuário.',
        detalhes: error.message,
      });
    }
  }

  async login(req: Request, res: Response): Promise<void> {
    try {
      const { identificador, email, username, senha } = req.body;

      const valorIdentificador = identificador ?? email ?? username;

      if (!valorIdentificador || !senha || typeof valorIdentificador !== 'string' || typeof senha !== 'string') {
        res.status(400).json({ mensagem: 'Email/Usuário e senha são obrigatórios.' });
        return;
      }

      const termoBusca = valorIdentificador.trim();
      if (!termoBusca) {
        res.status(400).json({ mensagem: 'Email/Usuário e senha são obrigatórios.' });
        return;
      }

      const usuario = await Usuario.findOne({
        $or: [
          { email: termoBusca.toLowerCase() },
          { username: { $regex: new RegExp(`^${escapeRegex(termoBusca)}$`, 'i') } },
        ],
      });

      if (!usuario) {
        res.status(401).json({ mensagem: 'Credenciais incorretas.' });
        return;
      }

      const senhaCorreta = await bcrypt.compare(senha, usuario.senha);
      if (!senhaCorreta) {
        res.status(401).json({ mensagem: 'Credenciais incorretas.' });
        return;
      }

      const secret = process.env.JWT_SECRET || 'minha_chave_secreta_super_segura_mvp_123';
      const token = jwt.sign(
        { id: usuario._id.toString() },
        secret,
        { expiresIn: '7d' }
      );

      res.status(200).json({
        mensagem: 'Login realizado com sucesso!',
        token,
        usuario: {
          id: usuario._id,
          nome: usuario.nome,
          username: usuario.username,
          email: usuario.email,
        },
      });
    } catch (error: any) {
      res.status(500).json({
        mensagem: 'Erro interno ao realizar login.',
        detalhes: error.message,
      });
    }
  }

  async atualizarPerfil(req: Request, res: Response): Promise<void> {
    try {
      const usuarioId = req.usuarioId;
      const { nome, username, senha } = req.body;

      if (!usuarioId) {
        res.status(401).json({ mensagem: 'Usuário não autenticado.' });
        return;
      }

      if (nome === undefined && username === undefined && senha === undefined) {
        res.status(400).json({
          mensagem: 'Informe ao menos um campo para atualizar (nome, username ou senha).',
        });
        return;
      }

      const usuario = await Usuario.findById(usuarioId);
      if (!usuario) {
        res.status(404).json({ mensagem: 'Usuário não encontrado.' });
        return;
      }

      if (nome !== undefined) {
        const erroNome = validarNome(nome);
        if (erroNome) {
          res.status(400).json({ mensagem: erroNome });
          return;
        }
        usuario.nome = nome.trim();
      }

      if (username !== undefined) {
        const erroUsername = validarUsername(username);
        if (erroUsername) {
          res.status(400).json({ mensagem: erroUsername });
          return;
        }
        const usernameNormalizado = username.trim();
        const usernameExistente = await Usuario.findOne({
          _id: { $ne: usuario._id },
          username: { $regex: new RegExp(`^${escapeRegex(usernameNormalizado)}$`, 'i') },
        });
        if (usernameExistente) {
          res.status(400).json({ mensagem: 'Já existe um usuário com este nome de usuário.' });
          return;
        }
        usuario.username = usernameNormalizado;
      }

      if (senha !== undefined) {
        const erroSenha = validarSenha(senha);
        if (erroSenha) {
          res.status(400).json({ mensagem: erroSenha });
          return;
        }
        const salt = await bcrypt.genSalt(10);
        usuario.senha = await bcrypt.hash(senha, salt);
      }

      await usuario.save();

      res.status(200).json({
        mensagem: 'Perfil atualizado com sucesso!',
        usuario: {
          id: usuario._id,
          nome: usuario.nome,
          username: usuario.username,
          email: usuario.email,
          createdAt: usuario.createdAt,
        },
      });
    } catch (error: any) {
      res.status(500).json({
        mensagem: 'Erro interno ao atualizar perfil.',
        detalhes: error.message,
      });
    }
  }

  async excluirConta(req: Request, res: Response): Promise<void> {
    try {
      const usuarioId = req.usuarioId;
      const { senha } = req.body || {};

      if (!usuarioId) {
        res.status(401).json({ mensagem: 'Usuário não autenticado.' });
        return;
      }

      if (!senha || typeof senha !== 'string') {
        res.status(400).json({ mensagem: 'A senha atual é obrigatória para excluir a conta.' });
        return;
      }

      const usuario = await Usuario.findById(usuarioId);
      if (!usuario) {
        res.status(404).json({ mensagem: 'Usuário não encontrado.' });
        return;
      }

      const senhaCorreta = await bcrypt.compare(senha, usuario.senha);
      if (!senhaCorreta) {
        res.status(401).json({ mensagem: 'Senha incorreta.' });
        return;
      }

      const usuarioObjectId = new Types.ObjectId(usuarioId);
      await Leitura.deleteMany({ usuarioId: usuarioObjectId });

      const gruposDoUsuario = await Grupo.find({
        $or: [{ membros: usuarioObjectId }, { criadorId: usuarioObjectId }],
      });

      for (const grupo of gruposDoUsuario) {
        await removerUsuarioDoGrupo(grupo, usuarioId);
      }

      await Usuario.findByIdAndDelete(usuario._id);

      res.status(200).json({ mensagem: 'Conta excluída com sucesso.' });
    } catch (error: any) {
      res.status(500).json({
        mensagem: 'Erro interno ao excluir conta.',
        detalhes: error.message,
      });
    }
  }
}

export const authController = new AuthController();
