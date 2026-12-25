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

function json(corpo, status = 200, extra = {}) {
  return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json', ...CORS, ...extra } });
}

const erroRpc = (id, code, message, status = 200) => json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, status);

async function responder(msg, contexto) {
  const { id, method, params } = msg;
  switch (method) {
    case 'initialize': {
      const pedida = params?.protocolVersion;
      return { protocolVersion: VERSOES.includes(pedida) ? pedida : VERSOES[0], capabilities: { tools: { listChanged: false } }, serverInfo: SERVIDOR, instructions: INSTRUCOES };
    }
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: definicoes };
    case 'tools/call': {
      const { resultado, erro } = await executar(params?.name, params?.arguments, contexto);
      if (erro) return { content: [{ type: 'text', text: erro }], isError: true };
      return { content: [{ type: 'text', text: JSON.stringify(resultado) }], structuredContent: resultado };
    }
    default:
      throw Object.assign(new Error(`Método não suportado: ${method}`), { rpc: -32601, id });
  }
}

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
  if (msg?.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    // Respostas do cliente (sem method) não esperam retorno.
    if (msg && msg.method === undefined && (msg.result !== undefined || msg.error !== undefined)) return new Response(null, { status: 202, headers: CORS });
    return erroRpc(msg?.id, -32600, 'Mensagem JSON-RPC inválida');
  }
  if (msg.id === undefined) return new Response(null, { status: 202, headers: CORS }); // notificação

  try {
    return json({ jsonrpc: '2.0', id: msg.id, result: await responder(msg, contexto) });
  } catch (erro) {
    if (erro.rpc) return erroRpc(msg.id, erro.rpc, erro.message);
    console.error('erro no MCP', msg.method, String(erro));
    return erroRpc(msg.id, -32603, 'Erro interno');
  }
}
