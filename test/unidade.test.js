// Testes sem rede: o leitor das fatias é falso, no mesmo formato que o processamento grava. Uso: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../src/index.js';
import { ErroEntrada } from '../src/erros.js';
import { LIMITE_CORPO_BYTES } from '../src/http.js';
import { validar } from '../src/validacao.js';

const V = '2026-11';
const ativa = (n) => [0, n, 0, 0, 0];
const pag = (i) => [i * 1000, 10]; // faixa falsa: o índice da página vira o "início"

function leitorFalso() {
  const chamadas = [];
  // Lista: CNAE 4685100 em MG tem 150 ativas em BH (2 páginas: 100 + 50) e 3 em Contagem (1 página).
  const paginas = {
    0: Array.from({ length: 100 }, (_, i) => [`0000000${String(i).padStart(3, '0')}0001`.slice(0, 12) + '00', `Empresa BH ${i}`, null, 'matriz', '2010-01-01', '3106200', 'micro']),
    1: Array.from({ length: 50 }, (_, i) => [`1000000${String(i).padStart(3, '0')}0001`.slice(0, 12) + '00', `Empresa BH ${100 + i}`, null, 'filial', '2015-01-01', '3106200', 'demais']),
    2: Array.from({ length: 3 }, (_, i) => [`2000000${i}00010001`.slice(0, 14), `Empresa Contagem ${i}`, 'Fantasia', 'matriz', '2020-01-01', '3118601', 'pequeno_porte']),
  };
  return {
    chamadas,
    async versaoAtual() { return V; },
    async procedencia(v) { return v === V ? { fonte: 'Receita Federal, dados abertos do CNPJ', versao: V, processado_em: '2026-11-20T10:00:00Z', amostra: false, arquivos: [{ arquivo: 'Estabelecimentos0.zip', bytes: 1, sha256: 'abc' }] } : null; },
    async cnaes() { return [{ codigo: '4685100', descricao: 'Comércio atacadista de produtos siderúrgicos e metalúrgicos, exceto para construção' }, { codigo: '4672900', descricao: 'Comércio atacadista de ferragens e ferramentas' }, { codigo: '0111301', descricao: 'Cultivo de arroz' }]; },
    async municipios() { return { 3106200: ['Belo Horizonte', 'MG'], 3118601: ['Contagem', 'MG'] }; },
    async indiceContagem(v, uf) { return uf === 'MG' ? { ordem_situacoes: ['nula', 'ativa', 'suspensa', 'inapta', 'baixada'], cnae: { 4685100: [0, 10], 4672900: [10, 10] } } : null; },
    async blocoContagem(v, uf, faixa) {
      chamadas.push(['contagem', faixa]);
      if (faixa[0] === 0) return { municipio: { 3106200: [0, 150, 1, 2, 30], 3118601: ativa(3) }, municipio_secundario: { 3106200: ativa(170), 3118601: ativa(5) }, porte: { micro: ativa(100), demais: ativa(53) }, ano_inicio: { 2010: ativa(100), 2015: ativa(50), 2020: ativa(3) } };
      return { municipio: { 3106200: ativa(40) }, municipio_secundario: { 3106200: ativa(45) }, porte: { micro: ativa(40) }, ano_inicio: { 2018: ativa(40) } };
    },
    async indiceLista(v, uf) { return uf === 'MG' ? { cnae: { 4685100: [0, 10] } } : null; },
    async indiceListaCnae() { return { paginas: [pag(0), pag(1), pag(2)], municipio: { 3106200: [0, 2, 150], 3118601: [2, 1, 3] }, total: 153 }; },
    async paginaLista(v, uf, faixa) { chamadas.push(['pagina', faixa[0] / 1000]); return paginas[faixa[0] / 1000]; },
    async indiceCnpj(v, p3) { return { 123: { 123456: [0, 10] }, '12A': { '12ABC3': [0, 10] } }[p3] ?? {}; },
    async blocoCnpj() { return { 12345678000195: { razao_social: 'ACME LTDA', situacao: 'ativa', cnae_principal: '4685100', municipio_ibge: '3106200', uf: 'MG' }, '12ABC345000184': { razao_social: 'NOVA ALFA', situacao: 'ativa', municipio_ibge: '3118601', uf: 'MG' } }; },
  };
}

async function chamar(app, name, args) {
  const r = await app.fetch(new Request('https://transformai.app.br/mcp/cnpj', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  }));
  return (await r.json()).result;
}

test('MCP: initialize e as cinco ferramentas', async () => {
  const app = criarApp({ leitor: leitorFalso() });
  const r = await app.fetch(new Request('https://transformai.app.br/mcp/cnpj', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }) }));
  const ini = (await r.json()).result;
  assert.equal(ini.serverInfo.name, 'transformai-cnpj');
  const lista = await app.fetch(new Request('https://transformai.app.br/mcp/cnpj', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) }));
  assert.deepEqual((await lista.json()).result.tools.map((t) => t.name), ['buscar_cnae', 'contar_estabelecimentos', 'listar_estabelecimentos', 'consultar_cnpj', 'procedencia']);
});

test('buscar_cnae: por palavras sem acento e por código', async () => {
  const app = criarApp({ leitor: leitorFalso() });
  assert.deepEqual((await chamar(app, 'buscar_cnae', { texto: 'atacado siderurgicos' })).structuredContent.cnaes.map((c) => c.cnae), []);
  assert.deepEqual((await chamar(app, 'buscar_cnae', { texto: 'atacadista siderúrgicos' })).structuredContent.cnaes.map((c) => c.cnae), ['4685100']);
  assert.deepEqual((await chamar(app, 'buscar_cnae', { texto: '4672' })).structuredContent.cnaes.map((c) => c.cnae), ['4672900']);
});

test('contar: total, por município (com nome), por atividade, secundária e situação', async () => {
  const app = criarApp({ leitor: leitorFalso() });
  const total = (await chamar(app, 'contar_estabelecimentos', { uf: 'MG', cnae: ['4685100'] })).structuredContent;
  assert.equal(total.total, 153);
  assert.equal(total.procedencia.versao, V);
  const mun = (await chamar(app, 'contar_estabelecimentos', { uf: 'mg', cnae: ['4685100', '4672900'], agrupar_por: 'municipio' })).structuredContent;
  assert.deepEqual(mun.grupos, [{ municipio_ibge: '3106200', municipio: 'Belo Horizonte', quantidade: 190 }, { municipio_ibge: '3118601', municipio: 'Contagem', quantidade: 3 }]);
  const porCnae = (await chamar(app, 'contar_estabelecimentos', { uf: 'MG', cnae: ['4685100', '4672900'], agrupar_por: 'cnae', municipio_ibge: '3106200' })).structuredContent;
  assert.deepEqual(porCnae.grupos, [{ cnae: '4685100', quantidade: 150 }, { cnae: '4672900', quantidade: 40 }]);
  const sec = (await chamar(app, 'contar_estabelecimentos', { uf: 'MG', cnae: ['4685100', '4672900'], cnae_secundario: true })).structuredContent;
  assert.equal(sec.total, 220);
  assert.match(sec.observacoes[0], /mais de uma/);
  const baixadas = (await chamar(app, 'contar_estabelecimentos', { uf: 'MG', cnae: ['4685100'], situacao: 'baixada' })).structuredContent;
  assert.equal(baixadas.total, 30);
  const porte = (await chamar(app, 'contar_estabelecimentos', { uf: 'MG', cnae: ['4685100'], agrupar_por: 'porte' })).structuredContent;
  assert.deepEqual(porte.grupos, [{ porte: 'micro', quantidade: 100 }, { porte: 'demais', quantidade: 53 }]);
  const ruim = await chamar(app, 'contar_estabelecimentos', { uf: 'MG', cnae: ['4685100'], agrupar_por: 'porte', municipio_ibge: '3106200' });
  assert.equal(ruim.isError, true);
});

test('listar: paginação atravessa páginas físicas e filtra município, lendo só o necessário', async () => {
  const leitor = leitorFalso();
  const app = criarApp({ leitor });
  const p1 = (await chamar(app, 'listar_estabelecimentos', { uf: 'MG', cnae: ['4685100'], limite: 30, pagina: 4 })).structuredContent;
  assert.equal(p1.total, 153);
  assert.equal(p1.paginas, 6);
  assert.deepEqual(p1.estabelecimentos.map((e) => e.razao_social).slice(0, 2), ['Empresa BH 90', 'Empresa BH 91']);
  assert.equal(p1.estabelecimentos.at(-1).razao_social, 'Empresa BH 119');
  assert.deepEqual(leitor.chamadas.filter((c) => c[0] === 'pagina').map((c) => c[1]), [0, 1], 'só as duas páginas físicas tocadas');
  const cont = (await chamar(app, 'listar_estabelecimentos', { uf: 'MG', cnae: ['4685100'], municipio_ibge: '3118601' })).structuredContent;
  assert.equal(cont.total, 3);
  assert.equal(cont.estabelecimentos[0].municipio, 'Contagem');
  assert.equal(cont.estabelecimentos[0].nome_fantasia, 'Fantasia');
  const fim = (await chamar(app, 'listar_estabelecimentos', { uf: 'MG', cnae: ['4685100'], limite: 100, pagina: 2 })).structuredContent;
  assert.equal(fim.estabelecimentos.length, 53);
});

test('consultar_cnpj: com pontuação, alfanumérico, inexistente e inválido', async () => {
  const app = criarApp({ leitor: leitorFalso() });
  const a = (await chamar(app, 'consultar_cnpj', { cnpj: '12.345.678/0001-95' })).structuredContent;
  assert.equal(a.encontrado, true);
  assert.equal(a.estabelecimento.razao_social, 'ACME LTDA');
  assert.equal(a.estabelecimento.municipio, 'Belo Horizonte');
  const alfa = (await chamar(app, 'consultar_cnpj', { cnpj: '12.ABC.345/0001-84' })).structuredContent;
  assert.equal(alfa.estabelecimento.razao_social, 'NOVA ALFA');
  assert.equal((await chamar(app, 'consultar_cnpj', { cnpj: '99999999000199' })).structuredContent.encontrado, false);
  assert.equal((await chamar(app, 'consultar_cnpj', { cnpj: '12345' })).isError, true);
});

test('descoberta progressiva: resumo por padrão, completo quando pedido', async () => {
  const app = criarApp({ leitor: leitorFalso() });
  const resumo = (await chamar(app, 'contar_estabelecimentos', { uf: 'MG', cnae: ['4685100', '4672900'], agrupar_por: 'municipio', limite: 1 })).structuredContent;
  assert.equal(resumo.total, 193, 'o total não muda com o resumo');
  assert.equal(resumo.total_grupos, 2);
  assert.deepEqual(resumo.grupos, [{ municipio_ibge: '3106200', municipio: 'Belo Horizonte', quantidade: 190 }]);
  assert.deepEqual(resumo.outros, { grupos: 1, quantidade: 3 });
  assert.match(resumo.aviso, /completo/);
  assert.equal(resumo.procedencia.arquivos, undefined, 'procedência em uma linha');
  assert.match(resumo.procedencia.registro_completo, /servir\/2026-11\/procedencia\.json$/);
  const tudo = (await chamar(app, 'contar_estabelecimentos', { uf: 'MG', cnae: ['4685100', '4672900'], agrupar_por: 'municipio', limite: 1, detalhe: 'completo' })).structuredContent;
  assert.equal(tudo.grupos.length, 2);
  assert.equal(tudo.outros, undefined);
  assert.equal(tudo.procedencia.arquivos[0].sha256, 'abc');
  const p = (await chamar(app, 'procedencia', {})).structuredContent;
  assert.deepEqual(p.arquivos, { quantidade: 1, bytes: 1 });
  assert.equal((await chamar(app, 'procedencia', { detalhe: 'completo' })).structuredContent.arquivos[0].arquivo, 'Estabelecimentos0.zip');
  const um = (await chamar(app, 'consultar_cnpj', { cnpj: '12345678000195' })).structuredContent;
  assert.equal(um.procedencia.arquivos, undefined);
  const lista = (await chamar(app, 'listar_estabelecimentos', { uf: 'MG', cnae: ['4685100'] })).structuredContent;
  assert.equal(lista.estabelecimentos.length, 10, 'página padrão de 10');
  const rest = await app.fetch(new Request('https://transformai.app.br/api/v1/cnpj/procedencia?detalhe=completo'));
  assert.equal((await rest.json()).arquivos[0].sha256, 'abc');
});

test('REST: rotas, CNPJ no caminho e OpenAPI', async () => {
  const app = criarApp({ leitor: leitorFalso() });
  const c = await app.fetch(new Request('https://transformai.app.br/api/v1/cnpj/contagem', { method: 'POST', body: JSON.stringify({ uf: 'MG', cnae: ['4685100'] }) }));
  assert.equal((await c.json()).total, 153);
  const um = await app.fetch(new Request('https://transformai.app.br/api/v1/cnpj/12345678000195'));
  assert.equal((await um.json()).estabelecimento.razao_social, 'ACME LTDA');
  const busca = await app.fetch(new Request('https://transformai.app.br/api/v1/cnpj/cnaes?texto=ferragens'));
  assert.equal((await busca.json()).cnaes[0].cnae, '4672900');
  const spec = await app.fetch(new Request('https://transformai.app.br/api/v1/cnpj/openapi.json'));
  assert.equal(spec.status, 200);
  assert.equal(spec.headers.get('Cache-Control'), 'private, no-cache');
  assert.equal((await spec.json()).openapi, '3.1.0');
  const getEst = await app.fetch(new Request('https://transformai.app.br/api/v1/cnpj/estabelecimentos'));
  assert.equal(getEst.status, 404, 'GET /estabelecimentos não vira consulta de CNPJ');
  const ruim = await app.fetch(new Request('https://transformai.app.br/api/v1/cnpj/contagem', { method: 'POST', body: JSON.stringify({ uf: 'MG' }) }));
  assert.equal(ruim.status, 400);
});

test('validação: integer, limites de limite/pagina, texto máximo, tipo desconhecido e chaves de protótipo', async () => {
  const app = criarApp({ leitor: leitorFalso() });

  // limite inválido em contar_estabelecimentos e listar_estabelecimentos
  for (const ruim of [101, 0, -1, 1.5, '10', {}, true, null]) {
    const rContar = await chamar(app, 'contar_estabelecimentos', { uf: 'MG', cnae: ['4685100'], limite: ruim });
    assert.equal(rContar.isError, true, `contar deve rejeitar limite=${JSON.stringify(ruim)}`);
    const rListar = await chamar(app, 'listar_estabelecimentos', { uf: 'MG', cnae: ['4685100'], limite: ruim });
    assert.equal(rListar.isError, true, `listar deve rejeitar limite=${JSON.stringify(ruim)}`);
  }
  assert.equal((await chamar(app, 'contar_estabelecimentos', { uf: 'MG', cnae: ['4685100'], limite: 100 })).isError, undefined);
  assert.equal((await chamar(app, 'listar_estabelecimentos', { uf: 'MG', cnae: ['4685100'], limite: 100 })).isError, undefined);

  // pagina inválida em listar_estabelecimentos
  for (const ruim of [0, -2, 1.5, 10001, '1', {}, true]) {
    const r = await chamar(app, 'listar_estabelecimentos', { uf: 'MG', cnae: ['4685100'], pagina: ruim });
    assert.equal(r.isError, true, `listar deve rejeitar pagina=${JSON.stringify(ruim)}`);
  }

  // NaN / Infinity direto no validador
  assert.throws(() => validar({ type: 'integer', minimum: 1, maximum: 100 }, Number.NaN, 'limite'), ErroEntrada);
  assert.throws(() => validar({ type: 'integer', minimum: 1, maximum: 100 }, Number.POSITIVE_INFINITY, 'limite'), ErroEntrada);

  // tipo desconhecido deve falhar fechado
  assert.throws(() => validar({ type: 'desconhecido' }, 'x', 'campo'), ErroEntrada);
  assert.throws(() => validar({ type: 'number' }, 1, 'campo'), ErroEntrada);
  assert.throws(() => validar({}, 'x', 'campo'), ErroEntrada);

  // texto acima do teto em buscar_cnae (MCP e REST)
  const textoGrande = 'a'.repeat(201);
  assert.equal((await chamar(app, 'buscar_cnae', { texto: textoGrande })).isError, true);
  const restTexto = await app.fetch(new Request(`https://transformai.app.br/api/v1/cnpj/cnaes?texto=${textoGrande}`));
  assert.equal(restTexto.status, 400);
  const textoLimite = 'a'.repeat(200);
  assert.equal((await chamar(app, 'buscar_cnae', { texto: textoLimite })).isError, undefined);

  // chaves de protótipo (constructor, toString, __proto__) rejeitadas
  for (const chave of ['constructor', 'toString', '__proto__']) {
    const payload = JSON.parse(`{"uf":"MG","cnae":["4685100"],"${chave}":"x"}`);
    const rMcp = await chamar(app, 'contar_estabelecimentos', payload);
    assert.equal(rMcp.isError, true, `MCP deve rejeitar chave de protótipo "${chave}"`);
    const rRest = await app.fetch(new Request('https://transformai.app.br/api/v1/cnpj/contagem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: `{"uf":"MG","cnae":["4685100"],"${chave}":"x"}`,
    }));
    assert.equal(rRest.status, 400, `REST deve rejeitar chave de protótipo "${chave}"`);
  }
});

test('teto de corpo: MCP e REST rejeitam requisição acima do limite com 413', async () => {
  const app = criarApp({ leitor: leitorFalso() });
  const grande = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { pad: 'x'.repeat(LIMITE_CORPO_BYTES + 64) } });

  const rMcp = await app.fetch(new Request('https://transformai.app.br/mcp/cnpj', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: grande,
  }));
  assert.equal(rMcp.status, 413);
  const corpoMcp = await rMcp.json();
  assert.equal(corpoMcp.error.code, -32600);

  const rMcpHeader = await app.fetch(new Request('https://transformai.app.br/mcp/cnpj', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': String(LIMITE_CORPO_BYTES + 1) },
    body: '{}',
  }));
  assert.equal(rMcpHeader.status, 413);

  const restGrande = JSON.stringify({ uf: 'MG', cnae: ['4685100'], extra: 'x'.repeat(LIMITE_CORPO_BYTES + 64) });
  const rRest = await app.fetch(new Request('https://transformai.app.br/api/v1/cnpj/contagem', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: restGrande,
  }));
  assert.equal(rRest.status, 413);
  assert.match((await rRest.json()).erro, /limite/);
});

test('deduplicação: CNAEs repetidos não dobram contagem nem listagem', async () => {
  const leitor = leitorFalso();
  const app = criarApp({ leitor });

  const contagem = (await chamar(app, 'contar_estabelecimentos', { uf: 'MG', cnae: ['4685100', '4685100', '4685100'] })).structuredContent;
  assert.equal(contagem.total, 153);
  assert.equal(leitor.chamadas.filter((c) => c[0] === 'contagem').length, 1, 'bloco lido uma única vez');

  const contagemSec = (await chamar(app, 'contar_estabelecimentos', { uf: 'MG', cnae: ['4685100', '4685100'], cnae_secundario: true })).structuredContent;
  assert.equal(contagemSec.total, 175);
  assert.deepEqual(contagemSec.observacoes, [], 'sem aviso falso de múltiplas atividades após deduplicação');

  const lista = (await chamar(app, 'listar_estabelecimentos', { uf: 'MG', cnae: ['4685100', '4685100'], limite: 10, pagina: 1 })).structuredContent;
  assert.equal(lista.total, 153);
  assert.equal(lista.estabelecimentos.length, 10);
});

test('REST: GET /{cnpj} aceita %2F conforme OpenAPI e rejeita codificação inválida ou rota reservada', async () => {
  const app = criarApp({ leitor: leitorFalso() });

  const comBarraCodificada = await app.fetch(new Request('https://transformai.app.br/api/v1/cnpj/12.345.678%2F0001-95'));
  assert.equal(comBarraCodificada.status, 200);
  assert.equal((await comBarraCodificada.json()).estabelecimento.razao_social, 'ACME LTDA');

  const alfaComBarraCodificada = await app.fetch(new Request('https://transformai.app.br/api/v1/cnpj/12.ABC.345%2F0001-84'));
  assert.equal(alfaComBarraCodificada.status, 200);
  assert.equal((await alfaComBarraCodificada.json()).estabelecimento.razao_social, 'NOVA ALFA');

  const malformado = await app.fetch(new Request('https://transformai.app.br/api/v1/cnpj/12345678%ZZ0195'));
  assert.equal(malformado.status, 404);

  const reservadaCodificada = await app.fetch(new Request('https://transformai.app.br/api/v1/cnpj/%65stabelecimentos'));
  assert.equal(reservadaCodificada.status, 404);
});

test('municipio_ibge nulo não resolve nome indevido e MCP trata payloads inválidos e método desconhecido', async () => {
  const base = leitorFalso();
  const leitor = {
    ...base,
    async municipios() { return { 3106200: ['Belo Horizonte', 'MG'], null: ['ERRO', 'XX'] }; },
    async paginaLista() { return [['00000000000191', 'EXTERIOR LTDA', null, 'matriz', '2020-01-01', null, 'demais']]; },
    async indiceListaCnae() { return { paginas: [pag(0)], municipio: { sem_municipio: [0, 1, 1] }, total: 1 }; },
    async blocoCnpj() { return { 12345678000195: { razao_social: 'EXTERIOR LTDA', situacao: 'ativa', cnae_principal: '4685100', municipio_ibge: null, uf: 'EX' } }; },
  };
  const app = criarApp({ leitor });

  const consulta = (await chamar(app, 'consultar_cnpj', { cnpj: '12345678000195' })).structuredContent;
  assert.equal(consulta.estabelecimento.municipio, null);

  const listagem = (await chamar(app, 'listar_estabelecimentos', { uf: 'MG', cnae: ['4685100'] })).structuredContent;
  assert.equal(listagem.estabelecimentos[0].municipio, null);

  const metodoDesconhecido = await app.fetch(new Request('https://transformai.app.br/mcp/cnpj', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'nao/existe' }),
  }));
  const corpoDesconhecido = await metodoDesconhecido.json();
  assert.equal(corpoDesconhecido.error.code, -32601);
  assert.equal(corpoDesconhecido.id, 7);

  const payloadPrimitivo = await app.fetch(new Request('https://transformai.app.br/mcp/cnpj', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(123),
  }));
  assert.equal((await payloadPrimitivo.json()).error.code, -32600);
});

const INEXISTENTE = /não (existe|existem) na tabela da Receita/;

async function postarRest(app, rota, corpo) {
  const r = await app.fetch(new Request(`https://transformai.app.br/api/v1/cnpj/${rota}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
  }));
  return { status: r.status, corpo: await r.json() };
}

test('CNAE inexistente sozinho: contar e listar avisam em observacoes, no MCP e no REST', async () => {
  const app = criarApp({ leitor: leitorFalso() });
  for (const [ferramenta, rota] of [['contar_estabelecimentos', 'contagem'], ['listar_estabelecimentos', 'estabelecimentos']]) {
    const args = { uf: 'MG', cnae: ['9999999', '9999999'] };
    const mcp = await chamar(app, ferramenta, args);
    assert.equal(mcp.isError, undefined);
    assert.equal(mcp.structuredContent.total, 0);
    const avisos = mcp.structuredContent.observacoes.filter((o) => INEXISTENTE.test(o));
    assert.equal(avisos.length, 1, `${ferramenta} avisa uma vez`);
    assert.equal(avisos[0].match(/9999999/g).length, 1, 'código repetido aparece uma vez');
    assert.match(avisos[0], /buscar_cnae/);

    const rest = await postarRest(app, rota, args);
    assert.equal(rest.status, 200);
    assert.deepEqual(rest.corpo.observacoes, mcp.structuredContent.observacoes);
  }
});

test('CNAE válido misturado com inexistentes: mantém o resultado do válido e cita só os inexistentes', async () => {
  const app = criarApp({ leitor: leitorFalso() });
  for (const ferramenta of ['contar_estabelecimentos', 'listar_estabelecimentos']) {
    // 0111301 existe na tabela e não tem estabelecimentos em MG: não pode ser citado.
    const r = (await chamar(app, ferramenta, { uf: 'MG', cnae: ['4685100', '9999999', '0111301', '8888888'] })).structuredContent;
    assert.equal(r.total, 153);
    const avisos = r.observacoes.filter((o) => INEXISTENTE.test(o));
    assert.equal(avisos.length, 1, `${ferramenta} avisa uma vez`);
    assert.deepEqual(avisos[0].match(/\d{7}/g), ['9999999', '8888888']);
  }
});

test('CNAE válido sem estabelecimentos na UF: total 0 sem aviso, e a tabela só é lida quando falta no índice', async () => {
  const leitor = leitorFalso();
  const { cnaes } = leitor;
  let leituras = 0;
  leitor.cnaes = async (v) => { leituras += 1; assert.equal(v, V); return cnaes(); };
  const app = criarApp({ leitor });

  const contagem = (await chamar(app, 'contar_estabelecimentos', { uf: 'MG', cnae: ['0111301'] })).structuredContent;
  assert.equal(contagem.total, 0);
  assert.deepEqual(contagem.observacoes, []);
  const lista = (await chamar(app, 'listar_estabelecimentos', { uf: 'MG', cnae: ['0111301'] })).structuredContent;
  assert.equal(lista.total, 0);
  assert.deepEqual(lista.estabelecimentos, []);
  assert.equal(lista.observacoes.length, 1, 'só a observação fixa da listagem');
  assert.equal(leituras, 2, 'cada consulta confere a tabela oficial uma vez');

  await chamar(app, 'contar_estabelecimentos', { uf: 'MG', cnae: ['4685100'] });
  await chamar(app, 'listar_estabelecimentos', { uf: 'MG', cnae: ['4685100'] });
  assert.equal(leituras, 2, 'CNAE presente no índice não lê a tabela');
});

test('tabela de CNAEs ausente na versão: avisa que não conferiu, sem afirmar que o CNAE não existe', async () => {
  const app = criarApp({ leitor: { ...leitorFalso(), async cnaes() { return null; } } });
  for (const ferramenta of ['contar_estabelecimentos', 'listar_estabelecimentos']) {
    const r = (await chamar(app, ferramenta, { uf: 'MG', cnae: ['0111301'] })).structuredContent;
    assert.equal(r.total, 0);
    assert.ok(!r.observacoes.some((o) => INEXISTENTE.test(o)));
    assert.match(r.observacoes.at(-1), /Não foi possível conferir.*0111301/);
  }
});
