import request from 'supertest';
import app from '../server';

describe('Autenticação (/api/auth)', () => {
  const usuarioMock = {
    nome: 'Leitor Teste',
    username: 'leitorteste',
    email: 'leitor.teste@exemplo.com',
    senha: 'senhaSegura123',
  };

  it('Deve registrar um novo utilizador com sucesso (retorna 201)', async () => {
    const res = await request(app)
      .post('/api/auth/registrar')
      .send(usuarioMock);

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('mensagem', 'Usuário cadastrado com sucesso!');
    expect(res.body).toHaveProperty('usuario');
    expect(res.body.usuario).toHaveProperty('id');
    expect(res.body.usuario.nome).toBe(usuarioMock.nome);
    expect(res.body.usuario.username).toBe(usuarioMock.username);
    expect(res.body.usuario.email).toBe(usuarioMock.email);
    expect(res.body.usuario).not.toHaveProperty('senha');
  });

  it('Não deve permitir registro sem nome, username, email ou senha (retorna 400)', async () => {
    const res = await request(app)
      .post('/api/auth/registrar')
      .send({
        nome: 'Sem Dados',
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('mensagem');
    expect(res.body.mensagem).toMatch(/obrigatórios/i);
  });

  it('Não deve permitir registro com e-mail inválido (retorna 400)', async () => {
    const res = await request(app)
      .post('/api/auth/registrar')
      .send({
        ...usuarioMock,
        email: 'email-invalido',
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('mensagem');
    expect(res.body.mensagem).toMatch(/email válido/i);
  });

  it('Não deve permitir registro com username inválido (retorna 400)', async () => {
    const res = await request(app)
      .post('/api/auth/registrar')
      .send({
        ...usuarioMock,
        username: 'u',
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('mensagem');
    expect(res.body.mensagem).toMatch(/pelo menos 2 caracteres/i);
  });

  it('Não deve permitir registo com e-mail duplicado (retorna 400)', async () => {
    // Primeiro registo
    await request(app)
      .post('/api/auth/registrar')
      .send(usuarioMock);

    // Tentativa de duplicado com mesmo email mas username diferente
    const res = await request(app)
      .post('/api/auth/registrar')
      .send({
        ...usuarioMock,
        username: 'outro_username',
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('mensagem');
    expect(res.body.mensagem).toMatch(/já existe/i);
  });

  it('Não deve permitir registo com username duplicado (retorna 400)', async () => {
    // Primeiro registo
    await request(app)
      .post('/api/auth/registrar')
      .send(usuarioMock);

    // Tentativa de duplicado com mesmo username mas email diferente
    const res = await request(app)
      .post('/api/auth/registrar')
      .send({
        ...usuarioMock,
        email: 'outro.email@exemplo.com',
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('mensagem');
    expect(res.body.mensagem).toMatch(/já existe/i);
  });

  it('Não deve permitir registo com username duplicado com caixa diferente (case-insensitive) (retorna 400)', async () => {
    await request(app)
      .post('/api/auth/registrar')
      .send(usuarioMock);

    const res = await request(app)
      .post('/api/auth/registrar')
      .send({
        ...usuarioMock,
        username: 'LEITORTESTE',
        email: 'novo.email@exemplo.com',
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('mensagem');
    expect(res.body.mensagem).toMatch(/já existe/i);
  });

  it('Deve fazer login usando o e-mail e retornar um token JWT válido (retorna 200)', async () => {
    await request(app)
      .post('/api/auth/registrar')
      .send(usuarioMock);

    // Efetuar login via identificador (email)
    const res = await request(app)
      .post('/api/auth/login')
      .send({
        identificador: usuarioMock.email,
        senha: usuarioMock.senha,
      });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('token');
    expect(typeof res.body.token).toBe('string');
    expect(res.body).toHaveProperty('usuario');
    expect(res.body.usuario.email).toBe(usuarioMock.email);
    expect(res.body.usuario.username).toBe(usuarioMock.username);
  });

  it('Deve fazer login usando o username e retornar um token JWT válido (retorna 200)', async () => {
    await request(app)
      .post('/api/auth/registrar')
      .send(usuarioMock);

    // Efetuar login via identificador (username)
    const res = await request(app)
      .post('/api/auth/login')
      .send({
        identificador: usuarioMock.username,
        senha: usuarioMock.senha,
      });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('token');
    expect(typeof res.body.token).toBe('string');
    expect(res.body).toHaveProperty('usuario');
    expect(res.body.usuario.username).toBe(usuarioMock.username);
  });

  it('Deve fazer login usando username com variação de maiúsculas/minúsculas (retorna 200)', async () => {
    await request(app)
      .post('/api/auth/registrar')
      .send(usuarioMock);

    const res = await request(app)
      .post('/api/auth/login')
      .send({
        identificador: 'LeItOrTeStE',
        senha: usuarioMock.senha,
      });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('token');
    expect(res.body.usuario.username).toBe(usuarioMock.username);
  });

  it('Deve manter compatibilidade com payload de login com chave "email" (retorna 200)', async () => {
    await request(app)
      .post('/api/auth/registrar')
      .send(usuarioMock);

    const res = await request(app)
      .post('/api/auth/login')
      .send({
        email: usuarioMock.email,
        senha: usuarioMock.senha,
      });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('token');
  });

  it('Não deve fazer login com senha incorreta (retorna 401)', async () => {
    await request(app)
      .post('/api/auth/registrar')
      .send(usuarioMock);

    const res = await request(app)
      .post('/api/auth/login')
      .send({
        identificador: usuarioMock.username,
        senha: 'senhaErrada',
      });

    expect(res.status).toBe(401);
    expect(res.body.mensagem).toBe('Credenciais incorretas.');
  });

  it('Não deve fazer login com usuário inexistente (retorna 401)', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({
        identificador: 'nao_existe',
        senha: 'senhaQualquer123',
      });

    expect(res.status).toBe(401);
    expect(res.body.mensagem).toBe('Credenciais incorretas.');
  });

  describe('PATCH /api/auth/perfil', () => {
    it('Deve atualizar nome, username e senha do usuário autenticado', async () => {
      await request(app).post('/api/auth/registrar').send(usuarioMock);
      const resLogin = await request(app)
        .post('/api/auth/login')
        .send({ identificador: usuarioMock.email, senha: usuarioMock.senha });
      const token = resLogin.body.token;

      const res = await request(app)
        .patch('/api/auth/perfil')
        .set('Authorization', `Bearer ${token}`)
        .send({
          nome: 'Leitor Atualizado',
          username: 'leitor_atualizado',
          senha: 'novaSenha123',
        });

      expect(res.status).toBe(200);
      expect(res.body.usuario.nome).toBe('Leitor Atualizado');
      expect(res.body.usuario.username).toBe('leitor_atualizado');

      // Login com a nova senha deve funcionar
      const resNovoLogin = await request(app)
        .post('/api/auth/login')
        .send({ identificador: 'leitor_atualizado', senha: 'novaSenha123' });
      expect(resNovoLogin.status).toBe(200);
    });

    it('Não deve permitir atualizar para username já em uso (retorna 400)', async () => {
      await request(app).post('/api/auth/registrar').send(usuarioMock);
      await request(app).post('/api/auth/registrar').send({
        nome: 'Outro Usuário',
        username: 'outro_user',
        email: 'outro@exemplo.com',
        senha: 'senhaSegura123',
      });
      const resLogin = await request(app)
        .post('/api/auth/login')
        .send({ identificador: usuarioMock.email, senha: usuarioMock.senha });

      const res = await request(app)
        .patch('/api/auth/perfil')
        .set('Authorization', `Bearer ${resLogin.body.token}`)
        .send({ username: 'OUTRO_USER' });

      expect(res.status).toBe(400);
      expect(res.body.mensagem).toMatch(/já existe/i);
    });
  });

  describe('DELETE /api/auth/conta', () => {
    it('Deve exigir senha correta para excluir a conta (retorna 400/401)', async () => {
      await request(app).post('/api/auth/registrar').send(usuarioMock);
      const resLogin = await request(app)
        .post('/api/auth/login')
        .send({ identificador: usuarioMock.email, senha: usuarioMock.senha });
      const token = resLogin.body.token;

      const resSemSenha = await request(app)
        .delete('/api/auth/conta')
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(resSemSenha.status).toBe(400);

      const resSenhaErrada = await request(app)
        .delete('/api/auth/conta')
        .set('Authorization', `Bearer ${token}`)
        .send({ senha: 'errada' });
      expect(resSenhaErrada.status).toBe(401);
    });

    it('Deve excluir conta, remover leituras, transferir liderança e apagar grupos sem membros', async () => {
      await request(app).post('/api/auth/registrar').send(usuarioMock);
      await request(app).post('/api/auth/registrar').send({
        nome: 'Segundo Membro',
        username: 'segundo_membro',
        email: 'segundo@exemplo.com',
        senha: 'senhaSegura123',
      });

      const login1 = await request(app)
        .post('/api/auth/login')
        .send({ identificador: usuarioMock.email, senha: usuarioMock.senha });
      const login2 = await request(app)
        .post('/api/auth/login')
        .send({ identificador: 'segundo_membro', senha: 'senhaSegura123' });

      const token1 = login1.body.token;
      const token2 = login2.body.token;
      const user2Id = login2.body.usuario.id;

      // Grupo solo (deve ser excluído ao apagar conta)
      const grupoSolo = await request(app)
        .post('/api/grupos')
        .set('Authorization', `Bearer ${token1}`)
        .send({ nome: 'Grupo Solo' });

      // Grupo compartilhado (liderança deve ir para usuário 2)
      const grupoCompartilhado = await request(app)
        .post('/api/grupos')
        .set('Authorization', `Bearer ${token1}`)
        .send({ nome: 'Grupo Compartilhado' });

      await request(app)
        .post('/api/grupos/entrar')
        .set('Authorization', `Bearer ${token2}`)
        .send({ codigoConvite: grupoCompartilhado.body.grupo.codigoConvite });

      // Adicionar leitura no grupo compartilhado
      await request(app)
        .post(`/api/grupos/${grupoCompartilhado.body.grupo._id}/leituras`)
        .set('Authorization', `Bearer ${token1}`)
        .send({ tituloLivro: 'Duna', totalPaginas: 500 });

      const resDelete = await request(app)
        .delete('/api/auth/conta')
        .set('Authorization', `Bearer ${token1}`)
        .send({ senha: usuarioMock.senha });

      expect(resDelete.status).toBe(200);

      // Login não deve mais funcionar
      const resLoginPos = await request(app)
        .post('/api/auth/login')
        .send({ identificador: usuarioMock.email, senha: usuarioMock.senha });
      expect(resLoginPos.status).toBe(401);

      // Grupo compartilhado deve existir com usuário 2 como criador e 1 membro
      const resDetalhes = await request(app)
        .get(`/api/grupos/${grupoCompartilhado.body.grupo._id}/detalhes`)
        .set('Authorization', `Bearer ${token2}`);
      expect(resDetalhes.status).toBe(200);
      expect(resDetalhes.body.grupo.criadorId._id).toBe(user2Id);
      expect(resDetalhes.body.grupo.membros).toHaveLength(1);
      expect(resDetalhes.body.ranking).toHaveLength(1);

      // Grupo solo não deve existir
      const resSolo = await request(app)
        .get(`/api/grupos/${grupoSolo.body.grupo._id}/detalhes`)
        .set('Authorization', `Bearer ${token2}`);
      expect(resSolo.status).toBe(404);
    });
  });
});
