import request from 'supertest';
import app from '../server';

describe('Grupos (/api/grupos)', () => {
  let tokenUsuario1: string;
  let tokenUsuario2: string;

  beforeEach(async () => {
    // Registrar e autenticar Usuário 1
    const resReg1 = await request(app)
      .post('/api/auth/registrar')
      .send({
        nome: 'Criador Grupo',
        username: 'criador_grupo',
        email: 'criador@exemplo.com',
        senha: 'senhaCriador123',
      });
    const resLogin1 = await request(app)
      .post('/api/auth/login')
      .send({
        identificador: 'criador@exemplo.com',
        senha: 'senhaCriador123',
      });
    tokenUsuario1 = resLogin1.body.token;

    // Registrar e autenticar Usuário 2
    await request(app)
      .post('/api/auth/registrar')
      .send({
        nome: 'Membro Grupo',
        username: 'membro_grupo',
        email: 'membro@exemplo.com',
        senha: 'senhaMembro123',
      });
    const resLogin2 = await request(app)
      .post('/api/auth/login')
      .send({
        identificador: 'membro_grupo',
        senha: 'senhaMembro123',
      });
    tokenUsuario2 = resLogin2.body.token;
  });

  it('Deve criar um grupo e gerar um código de 6 caracteres (retorna 201)', async () => {
    const res = await request(app)
      .post('/api/grupos')
      .set('Authorization', `Bearer ${tokenUsuario1}`)
      .send({
        nome: 'Clube dos Clássicos',
        descricao: 'Leitura de literatura clássica',
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('grupo');
    expect(res.body.grupo).toHaveProperty('codigoConvite');
    expect(res.body.grupo.codigoConvite).toHaveLength(6);
    expect(res.body.grupo.nome).toBe('Clube dos Clássicos');
  });

  it('Deve permitir que um utilizador entre num grupo via código (retorna 200)', async () => {
    // Criar grupo com Usuário 1
    const resCriar = await request(app)
      .post('/api/grupos')
      .set('Authorization', `Bearer ${tokenUsuario1}`)
      .send({
        nome: 'Clube de Ficção Científica',
      });
    const codigoConvite = resCriar.body.grupo.codigoConvite;

    // Usuário 2 entra usando o código de convite
    const resEntrar = await request(app)
      .post('/api/grupos/entrar')
      .set('Authorization', `Bearer ${tokenUsuario2}`)
      .send({ codigoConvite });

    expect(resEntrar.status).toBe(200);
    expect(resEntrar.body).toHaveProperty('grupo');
    expect(resEntrar.body.grupo.membros).toHaveLength(2);
  });

  it('Deve permitir ao criador editar nome/descrição e gerar novo código de convite', async () => {
    const resCriar = await request(app)
      .post('/api/grupos')
      .set('Authorization', `Bearer ${tokenUsuario1}`)
      .send({ nome: 'Grupo Original', descricao: 'Desc original' });
    const grupoId = resCriar.body.grupo._id;
    const codigoAntigo = resCriar.body.grupo.codigoConvite;

    // Outro usuário não pode editar
    const resProibido = await request(app)
      .patch(`/api/grupos/${grupoId}`)
      .set('Authorization', `Bearer ${tokenUsuario2}`)
      .send({ nome: 'Tentativa' });
    expect(resProibido.status).toBe(403);

    // Criador edita
    const resEdit = await request(app)
      .patch(`/api/grupos/${grupoId}`)
      .set('Authorization', `Bearer ${tokenUsuario1}`)
      .send({ nome: 'Grupo Editado', descricao: 'Nova desc' });
    expect(resEdit.status).toBe(200);
    expect(resEdit.body.grupo.nome).toBe('Grupo Editado');
    expect(resEdit.body.grupo.descricao).toBe('Nova desc');

    // Novo código de convite
    const resCodigo = await request(app)
      .patch(`/api/grupos/${grupoId}/codigo-convite`)
      .set('Authorization', `Bearer ${tokenUsuario1}`);
    expect(resCodigo.status).toBe(200);
    expect(resCodigo.body.codigoConvite).toHaveLength(6);
    expect(resCodigo.body.codigoConvite).not.toBe(codigoAntigo);
  });

  it('Deve permitir sair do grupo e remover leituras associadas', async () => {
    const resCriar = await request(app)
      .post('/api/grupos')
      .set('Authorization', `Bearer ${tokenUsuario1}`)
      .send({ nome: 'Clube Saída' });
    const grupoId = resCriar.body.grupo._id;

    await request(app)
      .post('/api/grupos/entrar')
      .set('Authorization', `Bearer ${tokenUsuario2}`)
      .send({ codigoConvite: resCriar.body.grupo.codigoConvite });

    await request(app)
      .post(`/api/grupos/${grupoId}/leituras`)
      .set('Authorization', `Bearer ${tokenUsuario2}`)
      .send({ tituloLivro: 'Livro Membro', totalPaginas: 150 });

    const resSair = await request(app)
      .delete(`/api/grupos/${grupoId}/membros/me`)
      .set('Authorization', `Bearer ${tokenUsuario2}`);
    expect(resSair.status).toBe(200);
    expect(resSair.body.grupoExcluido).toBe(false);

    const resDetalhes = await request(app)
      .get(`/api/grupos/${grupoId}/detalhes`)
      .set('Authorization', `Bearer ${tokenUsuario1}`);
    expect(resDetalhes.status).toBe(200);
    expect(resDetalhes.body.grupo.membros).toHaveLength(1);
    expect(resDetalhes.body.ranking).toHaveLength(1);
  });

  it('Deve permitir ao criador expulsar membro e bloquear autoexpulsão', async () => {
    const resCriar = await request(app)
      .post('/api/grupos')
      .set('Authorization', `Bearer ${tokenUsuario1}`)
      .send({ nome: 'Clube Moderação' });
    const grupoId = resCriar.body.grupo._id;
    const criadorId = resCriar.body.grupo.criadorId._id;

    const resEntrar = await request(app)
      .post('/api/grupos/entrar')
      .set('Authorization', `Bearer ${tokenUsuario2}`)
      .send({ codigoConvite: resCriar.body.grupo.codigoConvite });
    const membroId = resEntrar.body.grupo.membros.find(
      (m: any) => m._id !== criadorId
    )._id;

    // Autoexpulsão bloqueada
    const resAuto = await request(app)
      .delete(`/api/grupos/${grupoId}/membros/${criadorId}`)
      .set('Authorization', `Bearer ${tokenUsuario1}`);
    expect(resAuto.status).toBe(400);

    // Membro comum não pode expulsar
    const resProibido = await request(app)
      .delete(`/api/grupos/${grupoId}/membros/${criadorId}`)
      .set('Authorization', `Bearer ${tokenUsuario2}`);
    expect(resProibido.status).toBe(403);

    // Criador expulsa membro
    const resExpulsar = await request(app)
      .delete(`/api/grupos/${grupoId}/membros/${membroId}`)
      .set('Authorization', `Bearer ${tokenUsuario1}`);
    expect(resExpulsar.status).toBe(200);
    expect(resExpulsar.body.grupo.membros).toHaveLength(1);
  });

  it('Deve exigir confirmação do nome exato para excluir grupo em cascata', async () => {
    const resCriar = await request(app)
      .post('/api/grupos')
      .set('Authorization', `Bearer ${tokenUsuario1}`)
      .send({ nome: 'Clube Para Excluir' });
    const grupoId = resCriar.body.grupo._id;

    await request(app)
      .post(`/api/grupos/${grupoId}/leituras`)
      .set('Authorization', `Bearer ${tokenUsuario1}`)
      .send({ tituloLivro: 'Livro Cascata', totalPaginas: 200 });

    // Confirmação errada
    const resErro = await request(app)
      .delete(`/api/grupos/${grupoId}`)
      .set('Authorization', `Bearer ${tokenUsuario1}`)
      .send({ confirmacaoNome: 'Nome Errado' });
    expect(resErro.status).toBe(400);

    // Confirmação correta
    const resOk = await request(app)
      .delete(`/api/grupos/${grupoId}`)
      .set('Authorization', `Bearer ${tokenUsuario1}`)
      .send({ confirmacaoNome: 'Clube Para Excluir' });
    expect(resOk.status).toBe(200);

    const resDetalhes = await request(app)
      .get(`/api/grupos/${grupoId}/detalhes`)
      .set('Authorization', `Bearer ${tokenUsuario1}`);
    expect(resDetalhes.status).toBe(404);
  });
});
