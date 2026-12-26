// Servidor MCP sem estado (CNPJ) sobre Streamable HTTP: cada POST traz uma mensagem JSON-RPC e recebe a resposta em JSON.
// Não há sessão nem stream do servidor; por isso GET responde 405, como a especificação permite.
import { definicoes, executar } from './ferramentas.js';
import { ErroCorpoGrande, lerJsonComLimite } from './http.js';

export const VERSOES = ['2025-11-25', '2025-06-18', '2025-03-26'];
const SERVIDOR = {
  name: 'transformai-cnpj',
  title: 'cnpj @ transformAI.app.br',
  version: '0.2.0',
  websiteUrl: 'https://transformai.app.br/',
};
const INSTRUCOES =
  'Dados abertos do CNPJ da Receita Federal, publicação mensal, tratados pela transformAI. ' +
  'Use buscar_cnae para achar os códigos de atividade antes de contar ou listar. UF vai por sigla e município pelo código IBGE. ' +
  'Sem dados de sócios, endereços ou contatos. Ao citar um número, cite também a procedência (publicação da Receita e data do processamento). ' +
  'As respostas vêm resumidas por padrão (total, maiores grupos, procedência em uma linha); peça detalhe "completo" só quando o usuário quiser a lista inteira ou os arquivos de origem.';

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, MCP-Protocol-Version',
};

class ErroRpc extends Error {
  /**
   * @param {string} message
   * @param {number} rpc
   * @param {import('./tipos.js').IdJsonRpc | undefined} id
   */
  constructor(message, rpc, id) {
    super(message);
    this.rpc = rpc;
    this.id = id;
  }
}

/**
 * @param {unknown} valor
 * @returns {valor is Record<string, unknown>}
 */
function ehObjeto(valor) {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/**
 * @param {unknown} valor
 * @returns {import('./tipos.js').IdJsonRpc | undefined}
 */
function idJsonRpc(valor) {
  return typeof valor === 'string' || typeof valor === 'number' || valor === null ? valor : undefined;
}

/**
 * @param {unknown} corpo
 * @param {number} [status]
 * @param {Record<string, string>} [extra]
 * @returns {Response}
 */
function json(corpo, status = 200, extra = {}) {
  return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json', ...CORS, ...extra } });
}

/**
 * @param {import('./tipos.js').IdJsonRpc | undefined} id
 * @param {number} code
 * @param {string} message
 * @param {number} [status]
 * @returns {Response}
 */
const erroRpc = (id, code, message, status = 200) => json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, status);

/**
 * @param {import('./tipos.js').MensagemJsonRpc} msg
 * @param {import('./tipos.js').ContextoExecucao} contexto
 * @returns {Promise<Record<string, unknown>>}
 */
async function responder(msg, contexto) {
  const { id, method, params } = msg;
  const parametros = ehObjeto(params) ? params : undefined;
  switch (method) {
    case 'initialize': {
      const pedida = parametros?.protocolVersion;
      const protocolVersion = typeof pedida === 'string' && VERSOES.includes(pedida) ? pedida : VERSOES[0];
      return { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: SERVIDOR, instructions: INSTRUCOES };
    }
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: definicoes };
    case 'tools/call': {
      const { resultado, erro } = await executar(parametros?.name, parametros?.arguments, contexto);
      if (erro) return { content: [{ type: 'text', text: erro }], isError: true };
      return { content: [{ type: 'text', text: JSON.stringify(resultado) }], structuredContent: resultado };
    }
    default:
      throw new ErroRpc(`Método não suportado: ${method}`, -32601, id);
  }
}

/**
 * @param {Request} req
 * @param {import('./tipos.js').ContextoExecucao} contexto
 * @returns {Promise<Response>}
 */
export async function tratarMcp(req, contexto) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method === 'GET') {
    // Navegador: leva para a documentação. Cliente MCP pedindo stream: não há stream neste servidor.
    if ((req.headers.get('Accept') ?? '').includes('text/html')) return Response.redirect('https://github.com/transformAI-app-br/mcp-cnpj', 302);
    return new Response('Este servidor MCP não abre stream; use POST.', { status: 405, headers: { Allow: 'POST, OPTIONS', ...CORS } });
  }
  if (req.method !== 'POST') return new Response('Método não permitido', { status: 405, headers: { Allow: 'POST, OPTIONS', ...CORS } });

  let msg;
  try {
    msg = await lerJsonComLimite(req);
  } catch (erro) {
    if (erro instanceof ErroCorpoGrande) return erroRpc(null, -32600, erro.message, 413);
    return erroRpc(null, -32700, 'JSON inválido');
  }
  if (Array.isArray(msg)) return erroRpc(null, -32600, 'Lotes de mensagens não são suportados');
  if (!ehObjeto(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    // Respostas do cliente (sem method) não esperam retorno.
    if (ehObjeto(msg) && msg.method === undefined && (msg.result !== undefined || msg.error !== undefined)) return new Response(null, { status: 202, headers: CORS });
    return erroRpc(ehObjeto(msg) ? idJsonRpc(msg.id) : undefined, -32600, 'Mensagem JSON-RPC inválida');
  }
  const id = idJsonRpc(msg.id);
  if (msg.id === undefined) return new Response(null, { status: 202, headers: CORS }); // notificação

  try {
    const mensagem = /** @type {import('./tipos.js').MensagemJsonRpc} */ ({
      jsonrpc: '2.0',
      id,
      method: msg.method,
      params: msg.params,
    });
    return json({ jsonrpc: '2.0', id: msg.id, result: await responder(mensagem, contexto) });
  } catch (erro) {
    if (erro instanceof ErroRpc) return erroRpc(id, erro.rpc, erro.message);
    console.error('erro no MCP', msg.method, String(erro));
    return erroRpc(id, -32603, 'Erro interno');
  }
}
