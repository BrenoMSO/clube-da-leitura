import request from 'supertest';
import axios from 'axios';
import app from '../server';
import { googleBooksService } from '../services/googleBooksService';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('Google Books (/api/livros/buscar)', () => {
  let token: string;

  beforeEach(async () => {
    jest.clearAllMocks();
    googleBooksService.clearCache();

    // Registrar e autenticar usuário para obter o token JWT
    await request(app)
      .post('/api/auth/registrar')
      .send({
        nome: 'Leitor Google Books',
        username: 'leitor_google_books',
        email: 'google.books@exemplo.com',
        senha: 'senhaGoogle123',
      });

    const resLogin = await request(app)
      .post('/api/auth/login')
      .send({
        identificador: 'google.books@exemplo.com',
        senha: 'senhaGoogle123',
      });
    token = resLogin.body.token;
  });

  it('Deve retornar um array de livros formatado corretamente com mock do axios', async () => {
    // Mock do retorno da API externa do Google Books
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        items: [
          {
            id: 'mock-google-id-999',
            volumeInfo: {
              title: 'Dom Casmurro',
              authors: ['Machado de Assis'],
              imageLinks: {
                thumbnail: 'http://books.google.com/books/content?id=mock-google-id-999&printsec=frontcover',
              },
              pageCount: 256,
            },
          },
        ],
      },
    });

    const res = await request(app)
      .get('/api/livros/buscar?q=Machado')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(1);

    const livro = res.body[0];
    expect(livro).toEqual({
      googleBookId: 'mock-google-id-999',
      tituloLivro: 'Dom Casmurro',
      autor: 'Machado de Assis',
      capaUrl: 'https://books.google.com/books/content?id=mock-google-id-999&printsec=frontcover',
      totalPaginas: 256,
    });
  });

  it('Deve otimizar a requisição enviando fields, printType=books e termo sanitizado', async () => {
    mockedAxios.get.mockResolvedValueOnce({ data: { items: [] } });

    const res = await request(app)
      .get('/api/livros/buscar?q=%20%20Duna!!!%20%20')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    expect(mockedAxios.get).toHaveBeenCalledTimes(1);
    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://www.googleapis.com/books/v1/volumes',
      expect.objectContaining({
        timeout: 8000,
        params: expect.objectContaining({
          q: 'Duna',
          printType: 'books',
          orderBy: 'relevance',
          maxResults: 20,
          fields:
            'items(id,volumeInfo(title,subtitle,authors,pageCount,imageLinks(thumbnail,smallThumbnail),language,ratingsCount))',
        }),
      })
    );
  });

  it('Deve filtrar ruídos (itens sem id/título/metadados) e deduplicar edições mantendo a mais completa', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        items: [
          {
            id: '',
            volumeInfo: { title: 'Livro Sem ID' },
          },
          {
            id: 'no-title-id',
            volumeInfo: { authors: ['Autor Qualquer'] },
          },
          {
            id: 'bare-stub-id',
            volumeInfo: { title: 'Registro Vazio' },
          },
          {
            id: 'duna-edicao-pobre',
            volumeInfo: {
              title: '  Duna  ',
              authors: ['Frank Herbert', 'Frank Herbert'],
              pageCount: 0,
            },
          },
          {
            id: 'duna-edicao-completa',
            volumeInfo: {
              title: 'Duna',
              authors: ['Frank Herbert'],
              imageLinks: {
                thumbnail: 'http://books.google.com/books/content?id=duna-edicao-completa',
              },
              pageCount: 680,
              language: 'pt',
            },
          },
        ],
      },
    });

    const res = await request(app)
      .get('/api/livros/buscar?q=Duna')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toEqual({
      googleBookId: 'duna-edicao-completa',
      tituloLivro: 'Duna',
      autor: 'Frank Herbert',
      capaUrl: 'https://books.google.com/books/content?id=duna-edicao-completa',
      totalPaginas: 680,
    });
  });

  it('Deve reordenar resultados por relevância e qualidade de metadados e limitar a 10 itens', async () => {
    const noisyAndPartialItems = [
      {
        id: 'summary-noise',
        volumeInfo: {
          title: 'Summary of Dom Casmurro',
          authors: ['Guia Rápido'],
          pageCount: 30,
        },
      },
      {
        id: 'partial-match',
        volumeInfo: {
          title: 'Obras Completas de Machado',
          authors: ['Machado de Assis'],
        },
      },
      {
        id: 'exact-rich-match',
        volumeInfo: {
          title: 'Dom Casmurro',
          authors: ['Machado de Assis'],
          imageLinks: {
            thumbnail: 'http://books.google.com/books/content?id=exact-rich-match',
          },
          pageCount: 256,
          language: 'pt',
          ratingsCount: 1500,
        },
      },
      ...Array.from({ length: 12 }, (_, idx) => ({
        id: `extra-${idx}`,
        volumeInfo: {
          title: `Dom Casmurro Edição ${idx + 1}`,
          authors: ['Machado de Assis'],
          pageCount: 200 + idx,
        },
      })),
    ];

    mockedAxios.get.mockResolvedValueOnce({
      data: { items: noisyAndPartialItems },
    });

    const res = await request(app)
      .get('/api/livros/buscar?q=Dom%20Casmurro')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(10);
    expect(res.body[0].googleBookId).toBe('exact-rich-match');
  });

  it('Deve reutilizar o cache para consultas normalizadas equivalentes', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        items: [
          {
            id: 'cache-id-1',
            volumeInfo: {
              title: 'Memórias Póstumas de Brás Cubas',
              authors: ['Machado de Assis'],
              pageCount: 320,
            },
          },
        ],
      },
    });

    const res1 = await request(app)
      .get('/api/livros/buscar?q=Memórias%20Póstumas')
      .set('Authorization', `Bearer ${token}`);

    const res2 = await request(app)
      .get('/api/livros/buscar?q=memorias%20postumas')
      .set('Authorization', `Bearer ${token}`);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(res2.body).toEqual(res1.body);
    expect(mockedAxios.get).toHaveBeenCalledTimes(1);
  });

  it('Deve retornar 400 se o parâmetro q não for fornecido', async () => {
    const res = await request(app)
      .get('/api/livros/buscar')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('mensagem');
  });
});
