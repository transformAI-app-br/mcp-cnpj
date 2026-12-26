// API REST com as mesmas ferramentas do MCP, descrita em OpenAPI 3.1 (openapi.json, servido em /api/v1/cnpj/openapi.json).
import openapi from '../openapi.json' with { type: 'json' };
import { executar } from './ferramentas.js';
import { ErroCorpoGrande, lerJsonComLimite } from './http.js';
import { CORS } from './mcp.js';

const BASE = '/api/v1/cnpj';
const ROTAS_RESERVADAS = new Set(['/estabelecimentos', '/contagem', '/cnaes', '/procedencia', '/openapi.json']);

/**
 * @param {URL} url
 * @returns {string | undefined}
 */
const detalheDe = (url) => url.searchParams.get('detalhe') ?? undefined;

/** @type {Record<string, import('./tipos.js').RotaRest>} */
const ROTAS = {
  'GET /cnaes': ['buscar_cnae', (url) => ({ texto: url.searchParams.get('texto') ?? undefined, detalhe: detalheDe(url) })],
  'GET /procedencia': ['procedencia', (url) => ({ versao: url.searchParams.get('versao') ?? undefined, detalhe: detalheDe(url) })],
  'POST /contagem': ['contar_estabelecimentos', null],
  'POST /estabelecimentos': ['listar_estabelecimentos', null],
};

/**
 * @param {string} sub
 * @returns {string | null}
 */
function extrairCnpj(sub) {
  if (!sub.startsWith('/') || ROTAS_RESERVADAS.has(sub)) return null;
  let decodificado;
  try {
    decodificado = decodeURIComponent(sub.slice(1));
  } catch {
    return null;
  }
  if (ROTAS_RESERVADAS.has(`/${decodificado}`)) return null;
  return /^[0-9A-Za-z./-]{14,18}$/.test(decodificado) ? decodificado : null;
}

/**
 * @param {unknown} corpo
 * @param {number} [status]
 * @param {Record<string, string>} [extra]
 * @returns {Response}
 */
function json(corpo, status = 200, extra = {}) {
  return new Response(JSON.stringify(corpo, null, 2), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS, ...extra } });
}

/**
 * @param {Request} req
 * @param {import('./tipos.js').ContextoExecucao} contexto
 * @returns {Promise<Response>}
 */
export async function tratarRest(req, contexto) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  const sub = url.pathname.slice(BASE.length).replace(/\/$/, '') || '/';
  if (req.method === 'GET' && sub === '/openapi.json') return json(openapi, 200, { 'Cache-Control': 'private, no-cache' });
  if (req.method === 'GET' && sub === '/') return Response.redirect('https://transformai.app.br/api/#cnpj', 302);

  // GET /{cnpj}: consulta de um CNPJ (com ou sem pontuação, inclusive com %2F no lugar da barra)
  const cnpj = req.method === 'GET' ? extrairCnpj(sub) : null;
  const chaveRota = `${req.method} ${sub}`;
  /** @type {import('./tipos.js').RotaRest | undefined} */
  const rota = cnpj
    ? ['consultar_cnpj', () => ({ cnpj, versao: url.searchParams.get('versao') ?? undefined, detalhe: detalheDe(url) })]
    : Object.hasOwn(ROTAS, chaveRota) ? ROTAS[chaveRota] : undefined;
  if (!rota) return json({ erro: 'Rota não encontrada. Veja /api/v1/cnpj/openapi.json.' }, 404);
  const [ferramenta, deUrl] = rota;

  /** @type {unknown} */
  let args;
  if (deUrl) {
    args = Object.fromEntries(Object.entries(deUrl(url)).filter(([, v]) => v !== undefined));
  } else {
    try {
      args = await lerJsonComLimite(req);
    } catch (erro) {
      if (erro instanceof ErroCorpoGrande) return json({ erro: erro.message }, 413);
      return json({ erro: 'Corpo JSON inválido.' }, 400);
    }
  }
  const { resultado, erro, tipo } = await executar(ferramenta, args, contexto);
  if (erro) return json({ erro }, tipo === 'fonte' ? 502 : 400);
  return json(resultado);
}
