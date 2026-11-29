import axios from 'axios';

export interface LivroGoogleBooks {
  googleBookId: string;
  tituloLivro: string;
  autor: string;
  capaUrl: string;
  totalPaginas: number;
}

interface GoogleBooksVolumeItem {
  id?: string;
  volumeInfo?: {
    title?: string;
    subtitle?: string;
    authors?: unknown;
    pageCount?: unknown;
    imageLinks?: {
      thumbnail?: string;
      smallThumbnail?: string;
    };
    language?: string;
    ratingsCount?: unknown;
  };
}

interface CandidateLivro {
  livro: LivroGoogleBooks;
  language: string;
  ratingsCount: number;
  originalIndex: number;
}

interface CacheEntry {
  results: LivroGoogleBooks[];
  expiresAt: number;
}

const GOOGLE_BOOKS_API_URL = 'https://www.googleapis.com/books/v1/volumes';
const GOOGLE_BOOKS_FIELDS =
  'items(id,volumeInfo(title,subtitle,authors,pageCount,imageLinks(thumbnail,smallThumbnail),language,ratingsCount))';
const FETCH_MAX_RESULTS = 20;
const RETURN_MAX_RESULTS = 10;
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRIES = 100;
const DERIVATIVE_NOISE_REGEX = /\b(summary of|study guide|resumo de|fichamento)\b/i;

function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeQuery(rawQuery: string): string {
  return rawQuery
    .replace(/[^\p{L}\p{N}\s\-':]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeAuthors(rawAuthors: unknown): string {
  if (!Array.isArray(rawAuthors)) {
    return 'Autor Desconhecido';
  }

  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const author of rawAuthors) {
    if (typeof author !== 'string') continue;
    const trimmed = author.replace(/\s+/g, ' ').trim();
    if (!trimmed) continue;

    const key = normalizeText(trimmed);
    if (!seen.has(key)) {
      seen.add(key);
      cleaned.push(trimmed);
    }
  }

  return cleaned.length > 0 ? cleaned.join(', ') : 'Autor Desconhecido';
}

function normalizePageCount(rawPageCount: unknown): number {
  const parsed = Number(rawPageCount);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }
  return Math.floor(parsed);
}

function extractSecureCoverUrl(imageLinks?: { thumbnail?: string; smallThumbnail?: string }): string {
  const thumbnail = imageLinks?.thumbnail || imageLinks?.smallThumbnail || '';
  if (!thumbnail || typeof thumbnail !== 'string') {
    return '';
  }
  return thumbnail.trim().replace(/^http:\/\//i, 'https://');
}

function isBareStub(livro: LivroGoogleBooks): boolean {
  return (
    livro.capaUrl === '' &&
    livro.totalPaginas === 0 &&
    livro.autor === 'Autor Desconhecido'
  );
}

function metadataCompletenessScore(candidate: CandidateLivro): number {
  const { livro, language, ratingsCount } = candidate;
  let score = 0;

  if (livro.capaUrl) score += 15;
  if (livro.totalPaginas > 0) score += 12;
  if (livro.autor !== 'Autor Desconhecido') score += 10;
  if (language === 'pt' || language === 'pt-BR') score += 5;
  if (ratingsCount > 0) {
    score += Math.min(10, Math.log10(ratingsCount + 1) * 4);
  }

  return score;
}

function computeRelevanceScore(
  candidate: CandidateLivro,
  normalizedQuery: string,
  queryTokens: string[]
): number {
  const { livro } = candidate;
  const normalizedTitle = normalizeText(livro.tituloLivro);
  const normalizedAuthor = normalizeText(livro.autor);
  const searchable = `${normalizedTitle} ${normalizedAuthor}`;

  let score = metadataCompletenessScore(candidate);

  if (normalizedTitle === normalizedQuery) {
    score += 50;
  } else if (normalizedTitle.startsWith(normalizedQuery)) {
    score += 30;
  } else if (normalizedTitle.includes(normalizedQuery)) {
    score += 20;
  }

  if (queryTokens.length > 0) {
    const matchedTokens = queryTokens.filter((token) => searchable.includes(token)).length;
    score += (matchedTokens / queryTokens.length) * 25;
  }

  if (DERIVATIVE_NOISE_REGEX.test(livro.tituloLivro) && !DERIVATIVE_NOISE_REGEX.test(normalizedQuery)) {
    score -= 8;
  }

  return score;
}

export class GoogleBooksService {
  private cache = new Map<string, CacheEntry>();

  clearCache(): void {
    this.cache.clear();
  }

  private getFromCache(cacheKey: string): LivroGoogleBooks[] | null {
    const entry = this.cache.get(cacheKey);
    if (!entry) return null;

    if (Date.now() > entry.expiresAt) {
      this.cache.delete(cacheKey);
      return null;
    }

    return entry.results;
  }

  private saveToCache(cacheKey: string, results: LivroGoogleBooks[]): void {
    if (this.cache.size >= CACHE_MAX_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }

    this.cache.set(cacheKey, {
      results,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
  }

  private postProcessItems(items: GoogleBooksVolumeItem[], query: string): LivroGoogleBooks[] {
    const normalizedQuery = normalizeText(query);
    const queryTokens = normalizedQuery.split(' ').filter((token) => token.length > 1);

    const byId = new Set<string>();
    const bySignature = new Map<string, CandidateLivro>();

    items.forEach((item, index) => {
      const id = typeof item?.id === 'string' ? item.id.trim() : '';
      const rawTitle = typeof item?.volumeInfo?.title === 'string' ? item.volumeInfo.title : '';
      const tituloLivro = rawTitle.replace(/\s+/g, ' ').trim();

      if (!id || !tituloLivro || byId.has(id)) {
        return;
      }

      const volumeInfo = item.volumeInfo || {};
      const livro: LivroGoogleBooks = {
        googleBookId: id,
        tituloLivro,
        autor: normalizeAuthors(volumeInfo.authors),
        capaUrl: extractSecureCoverUrl(volumeInfo.imageLinks),
        totalPaginas: normalizePageCount(volumeInfo.pageCount),
      };

      if (isBareStub(livro)) {
        return;
      }

      byId.add(id);

      const candidate: CandidateLivro = {
        livro,
        language: typeof volumeInfo.language === 'string' ? volumeInfo.language : '',
        ratingsCount: Number(volumeInfo.ratingsCount) > 0 ? Number(volumeInfo.ratingsCount) : 0,
        originalIndex: index,
      };

      const signature = `${normalizeText(livro.tituloLivro)}::${normalizeText(livro.autor)}`;
      const existing = bySignature.get(signature);

      if (!existing || metadataCompletenessScore(candidate) > metadataCompletenessScore(existing)) {
        bySignature.set(signature, candidate);
      }
    });

    const ranked = Array.from(bySignature.values())
      .map((candidate) => ({
        candidate,
        score: computeRelevanceScore(candidate, normalizedQuery, queryTokens),
      }))
      .sort((a, b) => {
        if (b.score !== a.score) {
          return b.score - a.score;
        }
        return a.candidate.originalIndex - b.candidate.originalIndex;
      })
      .slice(0, RETURN_MAX_RESULTS)
      .map(({ candidate }) => candidate.livro);

    return ranked;
  }

  async buscarLivros(termo: string): Promise<LivroGoogleBooks[]> {
    if (!termo || termo.trim().length === 0) {
      return [];
    }

    const sanitizedQuery = sanitizeQuery(termo);
    if (!sanitizedQuery) {
      return [];
    }

    const cacheKey = normalizeText(sanitizedQuery);
    const cached = this.getFromCache(cacheKey);
    if (cached) {
      return cached;
    }

    const params: Record<string, string | number> = {
      q: sanitizedQuery,
      maxResults: FETCH_MAX_RESULTS,
      printType: 'books',
      orderBy: 'relevance',
      fields: GOOGLE_BOOKS_FIELDS,
    };

    const apiKey = process.env.GOOGLE_BOOKS_API_KEY;
    if (apiKey && apiKey !== 'cole_aqui_a_sua_api_key_do_google_books') {
      params.key = apiKey;
    }

    try {
      const response = await axios.get(GOOGLE_BOOKS_API_URL, {
        params,
        timeout: 8000,
      });

      const items: GoogleBooksVolumeItem[] = Array.isArray(response?.data?.items)
        ? response.data.items
        : [];

      const processed = this.postProcessItems(items, sanitizedQuery);
      this.saveToCache(cacheKey, processed);

      return processed;
    } catch (error: any) {
      console.error('❌ [GoogleBooksService] Erro ao buscar na API do Google Books:', error.message);
      throw new Error(`Falha ao consultar o catálogo de livros: ${error.message}`);
    }
  }
}

export const googleBooksService = new GoogleBooksService();
