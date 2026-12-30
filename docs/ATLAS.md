# Atlas Técnico e Changelog — transformai-mcp-cnpj

- **Serviço:** `transformai-mcp-cnpj` (`cnpj @ transformAI.app.br`)
- **Repositório:** `transformAI-app-br/mcp-cnpj`
- **Versão do pacote:** `0.2.0`
- **SHA base (`origin/main`):** `7a311758b92403d32b1c00c3856c5e6999517756`
- **Card:** #1727
- **Cobertura auditada:** 18 arquivos versionados · 2029 linhas LF · 95800 bytes LF · 95259 code points · 95259 unidades UTF-16

## 1. Visão geral, invariantes e restrições

Cloudflare Worker público, somente leitura e sem estado que expõe os dados abertos do CNPJ da Receita Federal via MCP (Streamable HTTP) e API REST (OpenAPI 3.1).

### Configuração do Worker
- **Nome:** `transformai-mcp-cnpj` (`wrangler.jsonc:4`)
- **Ponto de entrada:** `src/index.js` (`wrangler.jsonc:5`)
- **Data de compatibilidade:** `2026-10-23` (`wrangler.jsonc:6`)
- **workers_dev / preview_urls:** `false` / `false` (`wrangler.jsonc:7-8`)
- **Observabilidade:** `enabled: true` (`wrangler.jsonc:13`)
- **Rotas públicas:** `transformai.app.br/mcp/cnpj*` e `transformai.app.br/api/v1/cnpj*` (`wrangler.jsonc:10-11`)

### Invariantes
- Todas as 5 ferramentas são somente leitura (readOnlyHint: true, openWorldHint: false em ferramentas.json).
- Toda resposta de consulta retorna procedência com fonte, versão da publicação da Receita e data do processamento (src/ferramentas.js:23-29, README.md:3).
- Descoberta progressiva: detalhe "resumo" é o padrão (limite 10, restante somado em "outros", procedência em uma linha com registro_completo); detalhe "completo" retorna todos os grupos e arquivos com SHA-256 sem alterar o total (src/ferramentas.js:11-29,94-101, README.md:41-46).
- Privacidade: sem dados de sócios, endereços ou contatos; CPF em razão social de titular único vem mascarado (README.md:68-70, src/mcp.js:15, src/ferramentas.js:152).
- CNPJ é sempre tratado como texto e aceita formato numérico ou alfanumérico de 12 caracteres [0-9A-Z] mais 2 dígitos verificadores (README.md:71, src/ferramentas.js:158-159).
- Agrupamento por porte ou ano_inicio só é aceito para a UF inteira e atividade principal, sem municipio_ibge nem cnae_secundario (src/ferramentas.js:58-60).
- Worker sem estado, sem autenticação, sem segredos, sem bancos D1/KV/R2 e sem stream SSE (wrangler.jsonc:1-2, src/mcp.js:1-2, README.md:9).
- GET /api/v1/cnpj/openapi.json responde com Cache-Control: private, no-cache (src/rest.js:23, PR #4 / card #1130).

### Restrições
- A lista de estabelecimentos cobre apenas estabelecimentos ativos pela atividade principal (ferramentas.json:128, src/ferramentas.js:152).
- Lotes JSON-RPC são rejeitados com código -32600 (src/mcp.js:67).
- GET /mcp/cnpj sem Accept: text/html responde 405 porque o servidor não abre stream SSE (src/mcp.js:2,54-57).
- Depende da disponibilidade pública do dataset huggingface.co/datasets/transformai/cnpj com suporte a HTTP Range (src/dados.js:34-40).
- Orçamento operacional alvo: plano gratuito do Cloudflare Workers com 10 ms de CPU por chamada (README.md:81).

### Observações factuais para auditoria
- README.md:7 informa "No ar, versão 0.1.0.", enquanto package.json:3, server.json:5, openapi.json:5, scripts/gerar-openapi.mjs:15 e src/mcp.js:9 declaram versão 0.2.0.
- src/dados.js:7 envia User-Agent transformai-mcp-cnpj/0.1 (+https://transformai.app.br/).
- src/validacao.js:4-41 valida object, array, string e boolean, mas não valida type "integer", minimum nem maximum declarados para limite e pagina em ferramentas.json.
- src/index.js:13 instancia criarLeitor() a cada requisição quando deps.leitor não é injetado; assim, o Map memoria em src/dados.js:18 vive apenas durante uma requisição, enquanto caches.default persiste no edge.
- src/ferramentas.js:66-79 e 122-133 iteram sobre args.cnae sem deduplicar códigos repetidos.

## 2. Rotas, APIs e ferramentas MCP

### Roteamento do Worker (`src/index.js`)
| Caminho | Destino | Origem |
|---|---|---|
| `/mcp/cnpj e /mcp/cnpj/` | src/mcp.js:tratarMcp | `src/index.js:15` |
| `/api/v1/cnpj*` | src/rest.js:tratarRest | `src/index.js:16` |
| `demais caminhos` | 404 texto "Não encontrado" | `src/index.js:17` |

### Transporte MCP (`src/mcp.js`)
- **Endpoint:** `https://transformai.app.br/mcp/cnpj`
- **Transporte:** Streamable HTTP sem estado (JSON-RPC 2.0)
- **Versões do protocolo:** `2025-11-25`, `2025-06-18`, `2025-03-26`

| Método HTTP | Status | Comportamento |
|---|---|---|
| `OPTIONS` | `204` | Responde preflight CORS sem corpo (src/mcp.js:53). |
| `GET` | `302 ou 405` | Redireciona (302) para https://github.com/transformAI-app-br/mcp-cnpj quando Accept inclui text/html; retorna 405 sem stream caso contrário (src/mcp.js:54-58). |
| `POST` | `200 ou 202` | Processa mensagem JSON-RPC 2.0; retorna 202 para notificações sem id e respostas do cliente sem method; retorna 200 com resultado ou objeto error JSON-RPC (src/mcp.js:61-81). |
| `outros` | `405` | Retorna 405 com Allow: POST, OPTIONS (src/mcp.js:59). |

| Método JSON-RPC | Retorno |
|---|---|
| `initialize` | protocolVersion negociada, capabilities.tools.listChanged=false, serverInfo e instructions (src/mcp.js:34-37). |
| `ping` | objeto vazio {} (src/mcp.js:38-39). |
| `tools/list` | { tools: definicoes } com as 5 ferramentas de ferramentas.json (src/mcp.js:40-41). |
| `tools/call` | content[0].text (JSON compacto) e structuredContent; em erro de entrada/fonte retorna content[0].text e isError: true (src/mcp.js:42-46). |

| Código JSON-RPC | Causa |
|---|---|
| `-32700` | JSON inválido no corpo do POST (src/mcp.js:65). |
| `-32600` | Lote JSON-RPC (array) ou envelope JSON-RPC 2.0 inválido (src/mcp.js:67,71). |
| `-32601` | Método JSON-RPC não suportado (src/mcp.js:48). |
| `-32603` | Erro interno não tratado durante responder() (src/mcp.js:80). |

### Endpoints REST (`src/rest.js`)
| Método | Caminho | Status | Ferramenta | Origem | Comportamento |
|---|---|---|---|---|---|
| `OPTIONS` | `/api/v1/cnpj*` | `204` | — | `src/rest.js:20` | Preflight CORS. |
| `GET` | `/api/v1/cnpj e /api/v1/cnpj/` | `302` | — | `src/rest.js:24` | Redireciona para https://transformai.app.br/api/#cnpj. |
| `GET` | `/api/v1/cnpj/openapi.json` | `200` | — | `src/rest.js:23` | Retorna openapi.json com Cache-Control: private, no-cache. |
| `GET` | `/api/v1/cnpj/cnaes` | `200|400|502` | `buscar_cnae` | `src/rest.js:9` | Recebe query texto (obrigatório) e detalhe (opcional). |
| `GET` | `/api/v1/cnpj/procedencia` | `200|400|502` | `procedencia` | `src/rest.js:10` | Recebe query versao e detalhe (opcionais). |
| `POST` | `/api/v1/cnpj/contagem` | `200|400|502` | `contar_estabelecimentos` | `src/rest.js:11` | Recebe JSON no corpo conforme inputSchema de contar_estabelecimentos. |
| `POST` | `/api/v1/cnpj/estabelecimentos` | `200|400|502` | `listar_estabelecimentos` | `src/rest.js:12` | Recebe JSON no corpo conforme inputSchema de listar_estabelecimentos. |
| `GET` | `/api/v1/cnpj/{cnpj}` | `200|400|502` | `consultar_cnpj` | `src/rest.js:27-28` | Recebe CNPJ de 14..18 chars [0-9A-Za-z./-] (excluindo subcaminhos reservados) e query versao/detalhe. |
| `outros` | `/api/v1/cnpj/*` | `404` | — | `src/rest.js:29` | Retorna 404 JSON indicando /api/v1/cnpj/openapi.json. |

### Ferramentas MCP
| Ferramenta | Equivalente REST | Definição | Implementação | Somente leitura |
|---|---|---|---|---|
| `buscar_cnae` | `GET /api/v1/cnpj/cnaes` | `ferramentas.json:2-32` | `src/ferramentas.js:32-50` | sim |
| `contar_estabelecimentos` | `POST /api/v1/cnpj/contagem` | `ferramentas.json:33-115` | `src/ferramentas.js:52-110` | sim |
| `listar_estabelecimentos` | `POST /api/v1/cnpj/estabelecimentos` | `ferramentas.json:116-178` | `src/ferramentas.js:112-155` | sim |
| `consultar_cnpj` | `GET /api/v1/cnpj/{cnpj}` | `ferramentas.json:179-215` | `src/ferramentas.js:157-168` | sim |
| `procedencia` | `GET /api/v1/cnpj/procedencia` | `ferramentas.json:216-243` | `src/ferramentas.js:170-191` | sim |

## 3. Dados, cache Cloudflare, dataset externo, variáveis e ausência de segredos/bancos

- **Dataset externo:** `https://huggingface.co/datasets/transformai/cnpj` (`src/dados.js:5-6`)
- **Prefixo servido:** `https://huggingface.co/datasets/transformai/cnpj/resolve/main/servir`
- **Protocolo:** HTTPS GET com User-Agent e cabeçalho Range: bytes=inicio-(inicio+tamanho-1) para blocos binários gzip
- **Cache Cloudflare:** caches.default (passado em src/index.js:13); chave `https://cache.transformai.app.br/cnpj/{caminho}[?r={offset}-{length}] (src/dados.js:22)`; Cache-Control: public, max-age=604800 (7 dias) para fatias imutáveis; max-age=600 (10 min) para atual.json (src/dados.js:20,41,63)
- **Variáveis, segredos e bancos:** Confirmada em wrangler.jsonc:1-14 e em todos os módulos src/*.js: sem D1, KV, R2, Durable Objects, Queues, vars ou secrets.

| Artefato em `servir/` | Formato | HTTP Range | TTL (s) | Cache memória | Método em `src/dados.js` |
|---|---|---|---|---|---|
| `atual.json` | JSON | não | 600 | não | `versaoAtual (src/dados.js:62-66)` |
| `{v}/procedencia.json` | JSON | não | 604800 | sim | `procedencia (src/dados.js:67)` |
| `{v}/cnaes.json` | JSON | não | 604800 | sim | `cnaes (src/dados.js:68)` |
| `{v}/municipios.json` | JSON | não | 604800 | sim | `municipios (src/dados.js:69)` |
| `{v}/contagem/{uf}.json` | JSON | não | 604800 | sim | `indiceContagem (src/dados.js:70)` |
| `{v}/contagem/{uf}.bin` | gzip JSON | sim | 604800 | não | `blocoContagem (src/dados.js:71)` |
| `{v}/lista/{uf}.json` | JSON | não | 604800 | sim | `indiceLista (src/dados.js:72)` |
| `{v}/lista/{uf}.idx.bin` | gzip JSON | sim | 604800 | não | `indiceListaCnae (src/dados.js:73)` |
| `{v}/lista/{uf}.bin` | gzip JSON | sim | 604800 | não | `paginaLista (src/dados.js:74)` |
| `{v}/cnpj/{p3}.json` | JSON | não | 604800 | sim | `indiceCnpj (src/dados.js:75)` |
| `{v}/cnpj/{p3}.bin` | gzip JSON | sim | 604800 | não | `blocoCnpj (src/dados.js:76)` |

## 4. Scripts npm e workflows

| Script | Comando | Origem | Finalidade |
|---|---|---|---|
| `openapi` | `node scripts/gerar-openapi.mjs` | `package.json:9` | Regenera openapi.json a partir de ferramentas.json. |
| `test` | `node --test test/unidade.test.js` | `package.json:10` | Executa os 7 testes unitários sem rede (usado na CI local). |
| `test:ao-vivo` | `node --test test/ao-vivo.test.js` | `package.json:11` | Executa os 4 testes integrados contra as fatias publicadas no Hugging Face (requer rede; não rodar na CI local). |
| `deploy` | `node scripts/gerar-openapi.mjs && npx --yes wrangler@4.166.0 deploy` | `package.json:12` | Regenera openapi.json e publica o Worker com Wrangler 4.166.0. |

- **Workflows neste repositório:** Nenhum arquivo em .github/workflows/ neste repositório; o processamento mensal do CNPJ ocorre em repositório privado no GitHub Actions (README.md:77).

## 5. Inventário exaustivo de arquivos versionados (`origin/main`)

### `.gitignore` (linhas 1-2)
- **Papel:** `configuracao_git`
- **Métricas LF:** 2 linhas · 25 bytes · 25 code points · 25 UTF-16
- **Entradas:** regras de exclusão do Git
- **Saídas:** ignora node_modules/ e .wrangler/ no versionamento
- **Dependências:** nenhuma
- **O que faz:** Impede o versionamento das pastas de dependências locais (node_modules/) e de estado do Wrangler (.wrangler/).
- **Por quê:** motivo não registrado (introduzido no commit 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5 ao colocar o Worker no ar).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `regras_ignore` | `config` | 1-2 | caminhos do repositório local | exclusão de node_modules/ e .wrangler/ | — | Declara exclusão dos diretórios node_modules/ (linha 1) e .wrangler/ (linha 2). | motivo não registrado |

### `LICENSE` (linhas 1-202)
- **Papel:** `licenca`
- **Métricas LF:** 202 linhas · 11342 bytes · 11342 code points · 11342 UTF-16
- **Entradas:** nenhuma
- **Saídas:** texto integral da licença Apache-2.0 com aviso Copyright 2026 transformAI
- **Dependências:** nenhuma
- **O que faz:** Define os termos da licença Apache License Version 2.0 aplicados ao código-fonte do repositório.
- **Por quê:** Licenciar o código sob Apache-2.0, com titularidade atualizada para transformAI (commit ac742386a3b6e9f49f85fe367f2886333a56a099; marca atualizada no commit 1c934095e952bff499343941295648a02aa58cf3, PR #2; citado em README.md:106 e package.json:7).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `texto_apache_2_0` | `documento` | 1-188 | — | cláusulas 1 a 9 e apêndice da licença Apache-2.0 | — | Registra os termos padrão da licença Apache 2.0. | Commit ac742386a3b6e9f49f85fe367f2886333a56a099 e package.json:7. |
| `aviso_copyright` | `documento` | 189-202 | — | declaração Copyright 2026 transformAI | — | Declara a titularidade de direitos autorais de 2026 para transformAI sob Apache-2.0. | Commit 1c934095e952bff499343941295648a02aa58cf3 (PR #2). |

### `README.md` (linhas 1-106)
- **Papel:** `documentacao`
- **Métricas LF:** 106 linhas · 5655 bytes · 5561 code points · 5561 UTF-16
- **Entradas:** nenhuma
- **Saídas:** documentação pública do serviço MCP e da API REST do CNPJ
- **Dependências:** `openapi.json`, `server.json`, `ferramentas.json`, `LICENSE`
- **O que faz:** Documenta endpoints, conexão MCP, tabela de ferramentas, descoberta progressiva, regras de privacidade, arquitetura em duas etapas (processamento mensal + Worker), estrutura de pastas, comandos npm, publicação no registro oficial MCP e licença.
- **Por quê:** Orientar clientes MCP e desenvolvedores sobre o uso, a procedência e o funcionamento do serviço (commits 64f4b9b47ca244db723ea2c1226c6d2423126967, ac742386a3b6e9f49f85fe367f2886333a56a099, 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5, 9b532fd12a324d161dab45d0db80270aa0f9bebc e 1c934095e952bff499343941295648a02aa58cf3).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `cabecalho_e_enderecos` | `secao_doc` | 1-14 | — | resumo do serviço, aviso de ausência de vínculo com a Receita e links principais | openapi.json, server.json, ferramentas.json | Apresenta o servidor MCP, endereços públicos (/mcp/cnpj e /api/v1/cnpj), dataset no Hugging Face e registro br.app.transformai/cnpj. Nota factual: linha 7 ainda exibe versão 0.1.0. | Commits 64f4b9b47ca244db723ea2c1226c6d2423126967, 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5 e 1c934095e952bff499343941295648a02aa58cf3. |
| `conectar` | `secao_doc` | 15-26 | — | comandos e instruções de conexão Streamable HTTP | — | Mostra como conectar Claude Code, Claude app/web e outros clientes MCP ao endpoint https://transformai.app.br/mcp/cnpj. | Commit 64f4b9b47ca244db723ea2c1226c6d2423126967. |
| `ferramentas_e_descoberta_progressiva` | `secao_doc` | 27-64 | — | tabela MCP/REST e exemplo JSON de resposta resumida | ferramentas.json | Lista as cinco ferramentas de leitura com seus equivalentes REST e exemplifica o modo resumo vs completo (1,3 KB vs 25 KB). | Explicar descoberta progressiva para não encher o contexto do cliente MCP (README.md:41 e commit 9b532fd12a324d161dab45d0db80270aa0f9bebc, PR #1). |
| `dados_e_privacidade` | `secao_doc` | 66-74 | — | regras de escopo cadastral, exclusão de sócios, máscara de CPF e CNPJ alfanumérico | — | Documenta quais campos públicos existem, exclusão de sócios, mascaramento de CPF, tratamento textual de CNPJ alfanumérico, conversão para código IBGE e parâmetro versao. | Commit 64f4b9b47ca244db723ea2c1226c6d2423126967 e 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5. |
| `como_funciona_registro_e_licenca` | `secao_doc` | 75-106 | — | arquitetura, mapa de arquivos, comandos npm, passos do registro MCP e licença | LICENSE | Descreve o pipeline mensal privado no GitHub Actions, o Worker com HTTP Range e cache (plano gratuito de 10 ms CPU), os comandos npm test / test:ao-vivo / deploy, validação/publicação no registro MCP e licença Apache-2.0. | Commits 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5 e ac742386a3b6e9f49f85fe367f2886333a56a099. |

### `ferramentas.json` (linhas 1-244)
- **Papel:** `contrato_ferramentas`
- **Métricas LF:** 244 linhas · 8628 bytes · 8524 code points · 8524 UTF-16
- **Entradas:** nenhuma
- **Saídas:** array JSON com as 5 definições de ferramentas MCP (name, title, description, inputSchema, annotations)
- **Dependências:** nenhuma
- **O que faz:** Define o contrato único de entrada e metadados das 5 ferramentas somente leitura, consumido em tempo de execução por src/ferramentas.js e na geração de openapi.json por scripts/gerar-openapi.mjs.
- **Por quê:** Garantir que a API REST e o servidor MCP compartilhem exatamente as mesmas definições de ferramentas (scripts/gerar-openapi.mjs:1, README.md:89).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `buscar_cnae` | `definicao_ferramenta` | 2-32 | texto (string, minLength 3, obrigatório); detalhe (resumo\|completo, opcional) | definição MCP com readOnlyHint: true, openWorldHint: false | — | Declara esquema de busca de códigos CNAE por texto descritivo ou prefixo numérico. | Permitir localizar códigos CNAE antes de contar ou listar (src/mcp.js:14; commit 64f4b9b47ca244db723ea2c1226c6d2423126967 e PR #1). |
| `contar_estabelecimentos` | `definicao_ferramenta` | 33-115 | uf (^[A-Za-z]{2}$, obrigatório); cnae (array 1..50 de ^[0-9]{7}$, obrigatório); municipio_ibge (^[0-9]{7}$); cnae_secundario (boolean); situacao (enum); agrupar_por (enum); limite (integer 1..1000); detalhe (resumo\|completo); versao (AAAA-MM[-amostra]) | definição MCP com readOnlyHint: true, openWorldHint: false | — | Declara esquema de contagem agregada de estabelecimentos por UF, CNAE, município, situação e agrupamento opcional. | Commits 64f4b9b47ca244db723ea2c1226c6d2423126967, 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5 e 9b532fd12a324d161dab45d0db80270aa0f9bebc (PR #1). |
| `listar_estabelecimentos` | `definicao_ferramenta` | 116-178 | uf (obrigatório); cnae (array 1..50, obrigatório); municipio_ibge; limite (integer 1..100); pagina (integer >=1); detalhe (resumo\|completo); versao | definição MCP com readOnlyHint: true, openWorldHint: false | — | Declara esquema de listagem paginada de estabelecimentos ativos pela atividade principal, sem sócios, endereços ou contatos. | Commits 64f4b9b47ca244db723ea2c1226c6d2423126967, 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5 (removeu cnae_secundario e situacao) e 9b532fd12a324d161dab45d0db80270aa0f9bebc (PR #1). |
| `consultar_cnpj` | `definicao_ferramenta` | 179-215 | cnpj (string 14..18, obrigatório); detalhe (resumo\|completo); versao | definição MCP com readOnlyHint: true, openWorldHint: false | — | Declara esquema de consulta cadastral pública de um CNPJ numérico ou alfanumérico. | Aceitar CNPJ numérico e alfanumérico em vigor desde julho de 2026 (ferramentas.json:197, README.md:71). |
| `procedencia` | `definicao_ferramenta` | 216-243 | detalhe (resumo\|completo); versao | definição MCP com readOnlyHint: true, openWorldHint: false | — | Declara esquema de consulta da procedência da publicação da Receita, arquivos com SHA-256 e municípios sem par IBGE. | Permitir auditoria e reprodução dos números por terceiros (README.md:3; PR #1). |

### `openapi.json` (linhas 1-693)
- **Papel:** `contrato_rest_gerado`
- **Métricas LF:** 693 linhas · 22777 bytes · 22626 code points · 22626 UTF-16
- **Entradas:** gerado por scripts/gerar-openapi.mjs a partir de ferramentas.json
- **Saídas:** especificação OpenAPI 3.1.0 servida em GET /api/v1/cnpj/openapi.json
- **Dependências:** `ferramentas.json`, `scripts/gerar-openapi.mjs`
- **O que faz:** Especifica os 6 caminhos da API REST (/cnaes, /contagem, /estabelecimentos, /{cnpj}, /procedencia, /openapi.json), respostas de erro (400, 502) e esquemas Erro, Estabelecimento e Procedencia.
- **Por quê:** Publicar a especificação OpenAPI 3.1 da API REST sincronizada com as ferramentas MCP (scripts/gerar-openapi.mjs:1, src/rest.js:1).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `info_servers_tags` | `secao_openapi` | 1-33 | — | metadados OpenAPI 3.1.0, versão 0.2.0, licença Apache-2.0/CC BY 4.0, servidor https://transformai.app.br/api/v1/cnpj | scripts/gerar-openapi.mjs | Define metadados da API, especificação externa TAI-BP-001, URL base e tags Tabelas e Consultas. | Gerado por scripts/gerar-openapi.mjs:11-23 (commits 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5, 9b532fd12a324d161dab45d0db80270aa0f9bebc, 1c934095e952bff499343941295648a02aa58cf3, 6283f7e59c8f90909e7cb93008b4d0a81201e9a7). |
| `paths` | `secao_openapi` | 34-512 | esquemas de ferramentas.json | contratos de /cnaes (35-88), /contagem (89-240), /estabelecimentos (241-362), /{cnpj} (363-436), /procedencia (437-490), /openapi.json (491-511) | ferramentas.json | Descreve parâmetros, corpos de requisição, exemplos e respostas dos 6 endpoints REST. | Gerado por scripts/gerar-openapi.mjs:24-38. |
| `components` | `secao_openapi` | 513-692 | — | responses EntradaInvalida e FonteIndisponivel (514-535) e schemas Erro, Estabelecimento e Procedencia (536-691) | scripts/gerar-openapi.mjs | Declara componentes reutilizáveis de resposta de erro e modelos de dados retornados pela API. | Gerado por scripts/gerar-openapi.mjs:39-49. |

### `package.json` (linhas 1-14)
- **Papel:** `manifesto_npm`
- **Métricas LF:** 14 linhas · 507 bytes · 505 code points · 505 UTF-16
- **Entradas:** nenhuma
- **Saídas:** metadados do pacote ESM transformai-mcp-cnpj (0.2.0) e 4 scripts npm
- **Dependências:** `scripts/gerar-openapi.mjs`, `test/unidade.test.js`, `test/ao-vivo.test.js`
- **O que faz:** Configura o projeto como módulo ES privado sob Apache-2.0, sem dependências de runtime declaradas, e define os scripts openapi, test, test:ao-vivo e deploy (com wrangler@4.166.0 via npx).
- **Por quê:** Padronizar execução de testes, geração do OpenAPI e publicação do Worker (commit 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5; versão atualizada para 0.2.0 no commit 9b532fd12a324d161dab45d0db80270aa0f9bebc).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `metadados_e_scripts` | `config` | 1-14 | comandos npm run <script> | execução de gerar-openapi.mjs, node --test ou wrangler@4.166.0 deploy | scripts/gerar-openapi.mjs, test/unidade.test.js, test/ao-vivo.test.js | Declara name, version 0.2.0, private: true, type: module, license Apache-2.0 e os scripts openapi, test, test:ao-vivo e deploy. | Commit 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5 e PR #1. |

### `scripts/gerar-openapi.mjs` (linhas 1-52)
- **Papel:** `script_build`
- **Métricas LF:** 52 linhas · 6601 bytes · 6565 code points · 6565 UTF-16
- **Entradas:** ../ferramentas.json
- **Saídas:** ../openapi.json (JSON formatado com 2 espaços e LF final); log em stdout com contagem de caminhos
- **Dependências:** `node:fs`, `../ferramentas.json`
- **O que faz:** Lê ferramentas.json, monta o objeto OpenAPI 3.1.0 com os 6 caminhos, exemplos e componentes, grava openapi.json e imprime a contagem de caminhos.
- **Por quê:** Manter a API REST e o MCP sincronizados a partir de uma única fonte de definições (scripts/gerar-openapi.mjs:1).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `auxiliares_spec` | `funcoes_e_constantes` | 4-9 | ../ferramentas.json | mapa f de ferramentas e construtores ref, ok, erros, versao, detalhe | node:fs, ../ferramentas.json | Indexa ferramentas.json por nome e prepara helpers de $ref, conteúdo JSON, respostas 400/502 e parâmetros de query versao e detalhe. | Reaproveitar esquemas de ferramentas.json na montagem do OpenAPI (scripts/gerar-openapi.mjs:1). |
| `spec_e_escrita` | `objeto_e_io` | 11-52 | f; ref; ok; erros; versao; detalhe | arquivo ../openapi.json escrito em disco e mensagem no console | node:fs | Constrói o documento OpenAPI 3.1.0 (versão 0.2.0, 6 caminhos, responses e schemas) e sobrescreve ../openapi.json. | Gerar openapi.json antes do deploy e sempre que ferramentas.json mudar (package.json:9,12; scripts/gerar-openapi.mjs:1). |

### `server.json` (linhas 1-17)
- **Papel:** `manifesto_registro_mcp`
- **Métricas LF:** 17 linhas · 540 bytes · 536 code points · 536 UTF-16
- **Entradas:** nenhuma
- **Saídas:** metadados do registro oficial MCP (br.app.transformai/cnpj)
- **Dependências:** nenhuma
- **O que faz:** Declara nome, título, descrição, versão 0.2.0, site, repositório GitHub e transporte remoto streamable-http em https://transformai.app.br/mcp/cnpj para validação e publicação no registro oficial MCP.
- **Por quê:** Registrar o servidor no registro oficial MCP via mcp-publisher (README.md:12,98-102; commit 64f4b9b47ca244db723ea2c1226c6d2423126967; atualizado nos PRs #1 e #2).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `manifesto_mcp` | `config` | 1-17 | — | identidade br.app.transformai/cnpj e endpoint remoto streamable-http | — | Especifica metadados do servidor MCP para o registro oficial. | README.md:12,98-102 e commit 64f4b9b47ca244db723ea2c1226c6d2423126967. |

### `src/dados.js` (linhas 1-78)
- **Papel:** `camada_dados_e_cache`
- **Métricas LF:** 78 linhas · 3528 bytes · 3515 code points · 3515 UTF-16
- **Entradas:** caminhos relativos de fatias no Hugging Face; faixas [offset, length] para HTTP Range; dependências opcionais { fetch, cache }
- **Saídas:** constantes BASE e CONJUNTO; leitor com 11 métodos de leitura de metadados e fatias gzip
- **Dependências:** `./erros.js`, `Web Fetch API`, `Blob`, `DecompressionStream`, `Response`, `Request`, `TextDecoder`
- **O que faz:** Lê JSONs e blocos gzip por leitura parcial (HTTP Range) no dataset huggingface.co/datasets/transformai/cnpj (pasta servir/), com cache em memória do leitor e na Cache API do Cloudflare.
- **Por quê:** Ler apenas a fatia necessária em cada consulta com cache para caber no plano gratuito do Cloudflare Worker (10 ms de CPU por chamada) (src/dados.js:1-2, README.md:81, wrangler.jsonc:1-2).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `constantes_dataset` | `constantes` | 5-7 | — | BASE (export); CONJUNTO (export); AGENTE (User-Agent HTTP) | — | Define URL base dos arquivos servidos (/resolve/main/servir), URL do dataset no Hugging Face e o cabeçalho User-Agent (transformai-mcp-cnpj/0.1). | Centralizar endereços do dataset e identificação das requisições HTTP (src/dados.js:1; URL do User-Agent atualizada no commit 6283f7e59c8f90909e7cb93008b4d0a81201e9a7, PR #3). |
| `gunzip` | `funcao_interna` | 9-12 | buffer (ArrayBuffer) | Promise<string> com texto UTF-8 descomprimido | Blob, DecompressionStream, Response | Descomprime um bloco gzip em texto usando DecompressionStream nativo do runtime. | Cada fatia binária é gravada como bloco gzip dentro de um arquivo maior (src/dados.js:2). |
| `criarLeitor` | `funcao_exportada` | 17-78 | { fetch = global fetch, cache = null } | objeto leitor com 11 métodos (versaoAtual, procedencia, cnaes, municipios, indiceContagem, blocoContagem, indiceLista, indiceListaCnae, paginaLista, indiceCnpj, blocoCnpj) | ./erros.js (ErroFonte), gunzip, Map, Request, Response, TextDecoder | Instancia um leitor com cache em memória (Map) e cache externo opcional (Cloudflare Cache API) expondo 11 métodos tipados por artefato. | Permitir injeção de leitor falso em testes sem rede e leitura com cache em produção (src/index.js:13, test/unidade.test.js:1). |
| `buscar` | `funcao_interna` | 20-43 | caminho (string); { faixa = null, ttl = 604800 } | Promise<ArrayBuffer \| null> ou lança ErroFonte | fetchFn, cache, Request, Response, ErroFonte | Consulta cache Cloudflare por chave sintética (incluindo ?r=offset-len), faz fetch com User-Agent e cabeçalho Range opcional, retorna null em 404, lança ErroFonte em erro de rede, status não-OK ou resposta sem suporte a Range, e grava no cache com Cache-Control: public, max-age=<ttl>. | Executar leitura parcial (HTTP Range) com cache no edge e tratar indisponibilidade da fonte (src/dados.js:1-2, commit 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5). |
| `json` | `funcao_interna` | 45-53 | caminho (string); opcoes ({ ttl?, semMemoria? }) | Promise<any \| null> | memoria (Map), buscar, TextDecoder, JSON.parse | Lê e faz parse de JSON remoto, consultando e populando o Map memoria quando semMemoria não está ativo. | Evitar releitura repetida de JSONs pequenos no mesmo leitor (src/dados.js:18) e não fixar atual.json em memória (src/dados.js:63). |
| `bloco` | `funcao_interna` | 55-59 | caminhoBin (string); faixa ([offset, length]) | Promise<any> ou lança ErroFonte se null | buscar, gunzip, JSON.parse, ErroFonte | Busca uma faixa binária via HTTP Range, lança ErroFonte se a fatia estiver ausente, descomprime gzip e faz parse do JSON. | Ler fatias compactadas de contagem, lista e CNPJ (src/dados.js:2). |
| `metodos_do_leitor` | `metodos_objeto` | 61-77 | versao (v); uf; prefixo CNPJ de 3 chars (p3); faixa [offset, length] | objetos JSON de versão atual, procedência, CNAEs, municípios, índices e blocos | json, bloco, ErroFonte | Mapeia os 11 artefatos da pasta servir/ (atual.json com ttl 600s e semMemoria: true; procedencia.json; cnaes.json; municipios.json; contagem/{uf}.json\|.bin; lista/{uf}.json\|.idx.bin\|.bin; cnpj/{p3}.json\|.bin). | Encapsular o layout físico das fatias publicadas no Hugging Face (src/dados.js:1, README.md:79-81). |

### `src/erros.js` (linhas 1-2)
- **Papel:** `erros_dominio`
- **Métricas LF:** 2 linhas · 82 bytes · 82 code points · 82 UTF-16
- **Entradas:** mensagem de erro (string)
- **Saídas:** classes exportadas ErroEntrada e ErroFonte
- **Dependências:** nenhuma
- **O que faz:** Define duas subclasses de Error para distinguir erros de entrada do cliente (HTTP 400 / tipo entrada) de falhas na leitura do repositório de dados externo (HTTP 502 / tipo fonte).
- **Por quê:** Permitir que src/ferramentas.js e src/rest.js classifiquem erros em 400 vs 502 (src/ferramentas.js:201-202, src/rest.js:43).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `ErroEntrada` | `classe_exportada` | 1-1 | mensagem | instância de ErroEntrada extends Error | — | Sinaliza erro de validação ou parâmetro inválido fornecido pelo chamador. | Separar erros de entrada (400) de erros de fonte externa (src/ferramentas.js:201, src/rest.js:43). |
| `ErroFonte` | `classe_exportada` | 2-2 | mensagem | instância de ErroFonte extends Error | — | Sinaliza falha de rede, HTTP não-OK ou ausência de fatia na leitura do Hugging Face. | Separar indisponibilidade da fonte (502) de erros de entrada (src/dados.js:3,33,36,39,57,64, src/rest.js:43). |

### `src/ferramentas.js` (linhas 1-205)
- **Papel:** `logica_ferramentas`
- **Métricas LF:** 205 linhas · 10506 bytes · 10467 code points · 10467 UTF-16
- **Entradas:** nome da ferramenta; args (objeto); contexto ({ leitor })
- **Saídas:** export definicoes; export executar(nome, args, contexto) -> { resultado } | { erro, tipo }
- **Dependências:** `../ferramentas.json`, `./dados.js`, `./erros.js`, `./validacao.js`
- **O que faz:** Valida argumentos contra ferramentas.json e executa as cinco ferramentas de consulta ao CNPJ (buscar_cnae, contar_estabelecimentos, listar_estabelecimentos, consultar_cnpj e procedencia), aplicando descoberta progressiva e anexando procedência.
- **Por quê:** Centralizar a lógica de consulta usada tanto pelo transporte MCP quanto pela API REST (src/ferramentas.js:1, README.md:87, commit 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5, PR #1).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `constantes_e_auxiliares` | `constantes_e_funcoes` | 7-29 | args; leitor; versao; texto | reexport definicoes; SITUACOES; ESPECIFICACAO; LIMITE_RESUMO; completo; AVISO_RESUMO; semAcento; versaoDe; procedenciaDe | ../ferramentas.json, ./dados.js (BASE, CONJUNTO), ./erros.js (ErroEntrada) | Define a ordem das 5 situações cadastrais, constantes da descoberta progressiva (limite padrão 10), normalização sem acento, resolução da versão padrão e montagem da procedência resumida ou completa. | Implementar descoberta progressiva e padronizar a procedência em todas as respostas (src/ferramentas.js:11,21-22; PR #1). |
| `executores.buscar_cnae` | `metodo_executor` | 32-50 | args ({ texto, detalhe? }); { leitor } | { cnaes, total, aviso?, fonte } | leitor.versaoAtual, leitor.cnaes, semAcento, completo, LIMITE_RESUMO | Carrega a tabela cnaes.json da versão atual, filtra por prefixo numérico (>=2 dígitos) ou por todas as palavras normalizadas sem acento na descrição, e limita a 10 itens no resumo ou 100 em detalhe completo. | Permitir achar códigos CNAE antes de contar ou listar estabelecimentos (src/mcp.js:14; limite resumo/completo do PR #1). |
| `executores.contar_estabelecimentos` | `metodo_executor` | 52-110 | args ({ uf, cnae, municipio_ibge?, cnae_secundario?, situacao?, agrupar_por?, limite?, detalhe?, versao? }); { leitor } | { versao, uf, situacao, total, agrupado_por?, total_grupos?, grupos?, outros?, aviso?, observacoes, procedencia } | versaoDe, procedenciaDe, leitor.indiceContagem, leitor.blocoContagem, leitor.municipios, ErroEntrada, SITUACOES, completo, LIMITE_RESUMO, AVISO_RESUMO | Impede agrupar por porte/ano_inicio com municipio_ibge ou cnae_secundario, lê blocos de contagem por CNAE via HTTP Range, soma por dimensão e situação, ordena grupos por quantidade decrescente, enriquece nomes de municípios, recorta no modo resumo com campo outros e anexa observações e procedência. | Atender contagens agregadas rápidas sem trafegar listas completas e respeitar a descoberta progressiva (ferramentas.json:35, README.md:41-46, PR #1). |
| `executores.listar_estabelecimentos` | `metodo_executor` | 112-155 | args ({ uf, cnae, municipio_ibge?, limite?, pagina?, detalhe?, versao? }); { leitor } | { versao, uf, total, pagina, limite, paginas, estabelecimentos, observacoes, procedencia } | versaoDe, procedenciaDe, leitor.indiceLista, leitor.indiceListaCnae, leitor.paginaLista, leitor.municipios, ErroEntrada, LIMITE_RESUMO | Monta uma sequência virtual de páginas físicas (até 100 registros cada) na ordem CNAE → município, busca apenas as páginas físicas intersectadas pelo intervalo [de, ate), converte tuplas em objetos com nome do município e anexa observação de escopo e procedência. | Paginar estabelecimentos ativos lendo apenas as páginas físicas necessárias via HTTP Range (src/ferramentas.js:120, test/unidade.test.js:82). |
| `executores.consultar_cnpj` | `metodo_executor` | 157-168 | args ({ cnpj, detalhe?, versao? }); { leitor } | { versao, cnpj, encontrado: false, procedencia } ou { versao, cnpj, encontrado: true, estabelecimento, procedencia } | versaoDe, procedenciaDe, leitor.indiceCnpj, leitor.blocoCnpj, leitor.municipios, ErroEntrada | Normaliza CNPJ removendo pontuação e convertendo para maiúsculas, valida padrão ^[0-9A-Z]{12}[0-9]{2}$, localiza faixa pelo prefixo de 3 e 6 caracteres, lê o bloco e retorna o registro enriquecido com nome do município ou encontrado: false. | Consultar cadastro público de CNPJ numérico ou alfanumérico (ferramentas.json:197, README.md:71). |
| `executores.procedencia` | `metodo_executor` | 170-191 | args ({ detalhe?, versao? }); { leitor } | procedência completa com conjunto_de_dados ou resumo com totais de arquivos/bytes/municípios e link registro_completo | versaoDe, leitor.procedencia, ErroEntrada, completo, BASE, CONJUNTO, ESPECIFICACAO | Lê procedencia.json da versão solicitada; devolve o documento integral com conjunto_de_dados em detalhe completo, ou contagens agregadas de arquivos, bytes e municípios sem par IBGE no resumo. | Fornecer rastreabilidade da publicação da Receita sem sobrecarregar o contexto por padrão (README.md:3,41-46, PR #1). |
| `executar` | `funcao_exportada` | 194-205 | nome (string); args (object \| undefined); contexto ({ leitor }) | Promise<{ resultado } \| { erro, tipo: "entrada" \| "fonte" }> (propaga erros inesperados) | definicoes, validar, executores, ErroEntrada, ErroFonte | Localiza a definição da ferramenta, valida args com validar(), executa o handler correspondente e converte ErroEntrada e ErroFonte em retornos estruturados. | Unificar validação e tratamento de erros de domínio para os adaptadores MCP e REST (commit 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5). |

### `src/index.js` (linhas 1-22)
- **Papel:** `entrypoint_worker`
- **Métricas LF:** 22 linhas · 1009 bytes · 1008 code points · 1008 UTF-16
- **Entradas:** Request HTTP recebida pelo Cloudflare Worker; deps opcionais ({ leitor }) em criarApp
- **Saídas:** Response HTTP roteada para MCP, REST ou 404
- **Dependências:** `./dados.js`, `./mcp.js`, `./rest.js`
- **O que faz:** Exporta a fábrica criarApp(deps) e o Worker padrão que encaminha /mcp/cnpj (com ou sem barra final) para tratarMcp, /api/v1/cnpj* para tratarRest e demais caminhos para 404.
- **Por quê:** Servir MCP e API REST no mesmo Cloudflare Worker e permitir injeção de leitor em testes (src/index.js:1-4, wrangler.jsonc:5,10-11, test/unidade.test.js:4).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `criarApp` | `funcao_exportada` | 9-20 | deps ({ leitor? }) | objeto { fetch(req) } compatível com Cloudflare Workers | criarLeitor, tratarMcp, tratarRest, caches.default | Cria o handler fetch(req), instancia criarLeitor com caches.default quando deps.leitor não é fornecido e roteia por pathname. | Desacoplar o roteamento do leitor HTTP real para testes sem rede (test/unidade.test.js:1,47). |
| `default_export` | `export_padrao` | 22-22 | — | instância padrão de criarApp() | criarApp | Exporta o Worker padrão carregado pelo Cloudflare Workers (main em wrangler.jsonc:5). | Ponto de entrada exigido pelo runtime Cloudflare Workers (wrangler.jsonc:5). |

### `src/mcp.js` (linhas 1-82)
- **Papel:** `transporte_mcp`
- **Métricas LF:** 82 linhas · 4270 bytes · 4231 code points · 4231 UTF-16
- **Entradas:** Request HTTP em /mcp/cnpj; contexto ({ leitor })
- **Saídas:** export VERSOES; export CORS; export tratarMcp(req, contexto) -> Response JSON-RPC 2.0 / 202 / 204 / 302 / 405
- **Dependências:** `./ferramentas.js`
- **O que faz:** Implementa servidor MCP sem estado sobre Streamable HTTP (JSON-RPC 2.0) com CORS aberto, redirecionamento HTML para o GitHub, suporte a initialize, ping, tools/list e tools/call, e rejeição de streams GET e lotes JSON-RPC.
- **Por quê:** Expor as cinco ferramentas a clientes MCP sem manter sessão nem stream persistente (src/mcp.js:1-2, commit 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5; redirecionamento ao GitHub no PR #3).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `constantes_mcp_e_cors` | `constantes` | 5-23 | — | VERSOES (export); SERVIDOR; INSTRUCOES; CORS (export) | — | Declara versões suportadas do protocolo MCP (2025-11-25, 2025-06-18, 2025-03-26), metadados serverInfo (versão 0.2.0), instruções para o cliente MCP e cabeçalhos CORS reutilizados por src/rest.js. | Negociar protocolo MCP, orientar uso correto das ferramentas e permitir chamadas cross-origin (commits 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5, 9b532fd12a324d161dab45d0db80270aa0f9bebc, 1c934095e952bff499343941295648a02aa58cf3, 6283f7e59c8f90909e7cb93008b4d0a81201e9a7). |
| `json_e_erroRpc` | `funcoes_internas` | 25-29 | corpo/status/extra; id/code/message | Response application/json com CORS | CORS, Response, JSON.stringify | Serializa respostas JSON e envelopes de erro JSON-RPC 2.0 com cabeçalhos CORS. | Padronizar serialização JSON-RPC e cabeçalhos CORS no transporte MCP (src/mcp.js:1). |
| `responder` | `funcao_interna` | 31-50 | msg ({ id, method, params }); contexto ({ leitor }) | objeto result JSON-RPC ou erro com propriedade rpc: -32601 | VERSOES, SERVIDOR, INSTRUCOES, definicoes, executar | Despacha os métodos MCP initialize, ping, tools/list e tools/call (retornando content text + structuredContent ou isError: true) e rejeita métodos não suportados com -32601. | Implementar o subconjunto mínimo de métodos MCP somente leitura (commit 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5; compactação de JSON no PR #1). |
| `tratarMcp` | `funcao_exportada` | 52-82 | req (Request); contexto ({ leitor }) | Promise<Response> (200, 202, 204, 302 ou 405) | CORS, erroRpc, json, responder | Trata OPTIONS (204), GET (302 para GitHub se Accept inclui text/html; 405 caso contrário), métodos diferentes de POST (405), parsing JSON (-32700), rejeição de lotes (-32600), respostas/notificações sem retorno (202) e execução de chamadas JSON-RPC com captura de erro interno (-32603). | Cumprir Streamable HTTP sem estado e redirecionar acessos de navegador para a documentação no GitHub (src/mcp.js:1-2,55; PR #3). |

### `src/rest.js` (linhas 1-45)
- **Papel:** `transporte_rest`
- **Métricas LF:** 45 linhas · 2460 bytes · 2456 code points · 2456 UTF-16
- **Entradas:** Request HTTP em /api/v1/cnpj*; contexto ({ leitor })
- **Saídas:** export tratarRest(req, contexto) -> Response JSON (200, 204, 302, 400, 404, 502)
- **Dependências:** `../openapi.json`, `./ferramentas.js`, `./mcp.js`
- **O que faz:** Expõe as mesmas cinco ferramentas via REST sob /api/v1/cnpj, serve openapi.json com Cache-Control: private, no-cache, redireciona a raiz para a documentação da API e mapeia erros de entrada para 400 e de fonte para 502.
- **Por quê:** Oferecer interface HTTP/REST documentada em OpenAPI 3.1 além do MCP (src/rest.js:1; cache privado no OpenAPI pelo commit 8ce80c3849ddcb640f0c354ca43de98459332b97, PR #4 / card #1130).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `tabela_rotas_e_json` | `constantes_e_funcao` | 6-17 | url; corpo/status/extra | BASE; detalheDe; ROTAS; json() | CORS, Response, JSON.stringify | Define prefixo /api/v1/cnpj, extrator do parâmetro detalhe, tabela de 4 rotas fixas (GET /cnaes, GET /procedencia, POST /contagem, POST /estabelecimentos) e serializador JSON UTF-8 formatado com CORS. | Mapear endpoints REST para os nomes de ferramentas de src/ferramentas.js (src/rest.js:1, PR #1). |
| `tratarRest` | `funcao_exportada` | 19-45 | req (Request); contexto ({ leitor }) | Promise<Response> | openapi, BASE, ROTAS, CORS, detalheDe, json, executar | Responde OPTIONS (204), GET /openapi.json (200 com Cache-Control: private, no-cache), GET / (302 para https://transformai.app.br/api/#cnpj), resolve GET /{cnpj} evitando colisão com subcaminhos reservados, extrai argumentos de query ou corpo JSON (400 se inválido), chama executar() e traduz erro de entrada/fonte para 400/502. | Servir a API REST com OpenAPI sem cache público compartilhado (src/rest.js:1,23; commit 8ce80c3849ddcb640f0c354ca43de98459332b97, PR #4 / card #1130). |

### `src/validacao.js` (linhas 1-41)
- **Papel:** `validacao_entrada`
- **Métricas LF:** 41 linhas · 2355 bytes · 2348 code points · 2348 UTF-16
- **Entradas:** esquema (JSON Schema de ferramentas.json); valor (any); caminho (string = "entrada")
- **Saídas:** valor validado (ou {} se object undefined/null) ou lança ErroEntrada
- **Dependências:** `./erros.js`
- **O que faz:** Valida recursivamente tipos object (required, additionalProperties: false, properties), array (minItems, maxItems, items), string (enum, pattern, minLength, maxLength) e boolean.
- **Por quê:** Validar entradas das ferramentas sem dependências externas de JSON Schema (src/validacao.js:1; commit 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5). Nota factual de auditoria: não valida type "integer", minimum ou maximum.

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `validar` | `funcao_exportada` | 4-41 | esquema; valor; caminho = "entrada" | valor validado ou ErroEntrada | ErroEntrada, RegExp | Aplica validação recursiva de objeto, lista, texto e booleano, lançando ErroEntrada com mensagem em português quando alguma regra falha. | src/validacao.js:1. |

### `test/ao-vivo.test.js` (linhas 1-58)
- **Papel:** `teste_integracao_ao_vivo`
- **Métricas LF:** 58 linhas · 2954 bytes · 2947 code points · 2947 UTF-16
- **Entradas:** dados publicados no Hugging Face (requer acesso de rede)
- **Saídas:** 4 testes node:test validando procedência, buscar_cnae, contar_estabelecimentos, listar_estabelecimentos e consultar_cnpj
- **Dependências:** `node:test`, `node:assert/strict`, `../src/index.js`, `../src/dados.js`
- **O que faz:** Executa 4 testes integrados contra as fatias reais publicadas em huggingface.co/datasets/transformai/cnpj usando criarLeitor() sem mock, conferindo SHA-256, CNAE 4685100, códigos IBGE de 7 dígitos e mascaramento de CPF na razão social.
- **Por quê:** Conferir a integração ponta a ponta com as fatias publicadas no Hugging Face sob demanda via npm run test:ao-vivo (test/ao-vivo.test.js:1, package.json:11).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `setup_e_chamar` | `auxiliar_teste` | 7-20 | name; args | structuredContent de tools/call contra o app real | criarApp, criarLeitor, assert | Cria o app com leitor real e encapsula chamadas MCP tools/call garantindo isError !== true. | test/ao-vivo.test.js:1. |
| `testes_ao_vivo` | `suite_testes` | 22-58 | fatias reais em huggingface.co/datasets/transformai/cnpj | asserções sobre procedência (22-28), buscar CNAE (30-33), contar por município (35-47) e listar/consultar CNPJ (49-58) | test, assert, chamar | Valida resumo/completo de procedência, busca de CNAE siderúrgico, contagem por município em MG e consistência entre listagem e consulta individual com CPF mascarado. | test/ao-vivo.test.js:1,36 e PR #1. |

### `test/unidade.test.js` (linhas 1-152)
- **Papel:** `teste_unitario_offline`
- **Métricas LF:** 152 linhas · 11989 bytes · 11951 code points · 11951 UTF-16
- **Entradas:** leitorFalso em memória (sem rede)
- **Saídas:** 7 testes node:test cobrindo MCP, ferramentas, paginação, descoberta progressiva e REST
- **Dependências:** `node:test`, `node:assert/strict`, `../src/index.js`
- **O que faz:** Executa 7 testes determinísticos sem rede com leitor falso no formato das fatias, validando initialize/tools/list, buscar_cnae, contar_estabelecimentos, listar_estabelecimentos (incluindo número mínimo de páginas físicas lidas), consultar_cnpj (numérico e alfanumérico), descoberta progressiva e endpoints REST incluindo Cache-Control privado no OpenAPI.
- **Por quê:** Validar toda a lógica do Worker offline via npm test (test/unidade.test.js:1, package.json:10, PR #1, PR #4 / card #1130).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `leitorFalso_e_chamar` | `fixtures_teste` | 6-44 | constantes de fixture e chamadas tools/call | leitor mockado com rastreamento de chamadas e helper chamar(app, name, args) | Request, JSON.stringify | Simula índices, blocos de contagem, 3 páginas físicas de lista (153 estabelecimentos em MG) e CNPJs numérico e alfanumérico, registrando quais faixas foram lidas. | Testar o comportamento das ferramentas sem depender de rede (test/unidade.test.js:1,12). |
| `suite_unidade` | `suite_testes` | 46-152 | leitorFalso | 7 casos de teste: MCP (46-53), buscar_cnae (55-60), contar (62-80), listar (82-97), consultar_cnpj (99-109), descoberta progressiva (111-134) e REST/OpenAPI (136-152) | test, assert, criarApp, leitorFalso, chamar | Verifica contratos MCP e REST, agrupamentos, filtros, paginação econômica, CNPJ alfanumérico, modos resumo/completo, proteção contra colisão de GET /estabelecimentos e cabeçalho Cache-Control: private, no-cache em /openapi.json. | Commits 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5, 9b532fd12a324d161dab45d0db80270aa0f9bebc (PR #1) e 8ce80c3849ddcb640f0c354ca43de98459332b97 (PR #4 / card #1130). |

### `wrangler.jsonc` (linhas 1-14)
- **Papel:** `configuracao_worker`
- **Métricas LF:** 14 linhas · 572 bytes · 570 code points · 570 UTF-16
- **Entradas:** nenhuma
- **Saídas:** configuração de deploy do Cloudflare Worker transformai-mcp-cnpj
- **Dependências:** `src/index.js`
- **O que faz:** Configura o Worker transformai-mcp-cnpj com entrypoint src/index.js, compatibility_date 2026-10-23, workers_dev e preview_urls desabilitados, duas rotas na zona transformai.app.br (/mcp/cnpj* e /api/v1/cnpj*) e observabilidade habilitada, sem segredos, variáveis ou bancos.
- **Por quê:** Publicar o MCP e a API no domínio transformai.app.br sem bancos nem segredos, apenas lendo fatias do Hugging Face com cache do Cloudflare (wrangler.jsonc:1-2).

| Componente | Tipo | Linhas | Entradas | Saídas | Dependências | O que faz | Por quê |
|---|---|---|---|---|---|---|---|
| `configuracao_cloudflare_worker` | `config` | 1-14 | — | binding de rotas públicas transformai.app.br/mcp/cnpj* e transformai.app.br/api/v1/cnpj* | src/index.js | Declara nome, main, data de compatibilidade, desativação de workers.dev/previews, rotas de produção e observability.enabled: true. | wrangler.jsonc:1-2 e commit 28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5. |

## 6. Changelog completo do histórico Git (`git log HEAD`)

Total de commits analisados: **11** (de `64f4b9b47ca244db723ea2c1226c6d2423126967` até `7a311758b92403d32b1c00c3856c5e6999517756`). Conflitos reais de merge detectados via `git show --cc`: **0**.

### `7a311758b92403d32b1c00c3856c5e6999517756` — Merge pull request #4 from transformAI-app-br/fix/1130-cache-openapi
- **Data:** `2026-12-07T14:32:12-03:00` · **Tipo:** `merge` · **Pais:** `99632bbd8c87708885693a6e54f6f35e969642b3`, `8ce80c3849ddcb640f0c354ca43de98459332b97`
- **Referências:** PR #4, card #1130
- **Conflitos reais de merge:** nenhum
- **Arquivos alterados:** M `src/rest.js`, M `test/unidade.test.js`
- **Componentes/funções retirados:** nenhum
- **Resumo:** Mescla PR #4 com cabeçalho Cache-Control privado em GET /api/v1/cnpj/openapi.json.

### `8ce80c3849ddcb640f0c354ca43de98459332b97` — fix: usa cache privado no OpenAPI do CNPJ (#1130)
- **Data:** `2026-12-07T14:29:45-03:00` · **Tipo:** `commit` · **Pais:** `99632bbd8c87708885693a6e54f6f35e969642b3`
- **Referências:** PR #4, card #1130
- **Conflitos reais de merge:** nenhum
- **Arquivos alterados:** M `src/rest.js`, M `test/unidade.test.js`
- **Componentes/funções retirados:** nenhum
- **Resumo:** Troca Cache-Control de GET /api/v1/cnpj/openapi.json de public, max-age=3600 para private, no-cache em src/rest.js e adiciona asserção em test/unidade.test.js.

### `99632bbd8c87708885693a6e54f6f35e969642b3` — Merge pull request #3 from transformAI-app-br/mcp-no-github
- **Data:** `2026-11-25T13:22:43-03:00` · **Tipo:** `merge` · **Pais:** `154de55b29381aeb4d488b728a460f8489e9fb3d`, `6283f7e59c8f90909e7cb93008b4d0a81201e9a7`
- **Referências:** PR #3
- **Conflitos reais de merge:** nenhum
- **Arquivos alterados:** M `openapi.json`, M `scripts/gerar-openapi.mjs`, M `src/dados.js`, M `src/mcp.js`
- **Componentes/funções retirados:** nenhum
- **Resumo:** Mescla PR #3 apontando o redirecionamento HTML do MCP para o GitHub e atualizando URLs da marca.

### `6283f7e59c8f90909e7cb93008b4d0a81201e9a7` — MCP aponta para o GitHub; sai a visão geral
- **Data:** `2026-11-25T13:22:37-03:00` · **Tipo:** `commit` · **Pais:** `154de55b29381aeb4d488b728a460f8489e9fb3d`
- **Referências:** PR #3
- **Conflitos reais de merge:** nenhum
- **Arquivos alterados:** M `openapi.json`, M `scripts/gerar-openapi.mjs`, M `src/dados.js`, M `src/mcp.js`
- **Componentes/funções retirados:** nenhum
- **Resumo:** Redireciona GET /mcp/cnpj (Accept: text/html) para https://github.com/transformAI-app-br/mcp-cnpj e aponta links de /dados/ para https://transformai.app.br/ em src/mcp.js, src/dados.js, scripts/gerar-openapi.mjs e openapi.json.

### `154de55b29381aeb4d488b728a460f8489e9fb3d` — Merge pull request #2 from transformAI-app-br/painel-e-marca
- **Data:** `2026-11-25T12:05:16-03:00` · **Tipo:** `merge` · **Pais:** `cf0eabe8d6a805c88783d980a1cc70e833b8a6d5`, `1c934095e952bff499343941295648a02aa58cf3`
- **Referências:** PR #2
- **Conflitos reais de merge:** nenhum
- **Arquivos alterados:** M `LICENSE`, M `README.md`, M `openapi.json`, M `scripts/gerar-openapi.mjs`, M `server.json`, M `src/index.js`, M `src/mcp.js`
- **Componentes/funções retirados:** nenhum
- **Resumo:** Mescla PR #2 com padronização da marca transformAI e título cnpj @ transformAI.app.br.

### `1c934095e952bff499343941295648a02aa58cf3` — Marca transformAI e painel nas páginas internas
- **Data:** `2026-11-25T12:05:09-03:00` · **Tipo:** `commit` · **Pais:** `cf0eabe8d6a805c88783d980a1cc70e833b8a6d5`
- **Referências:** PR #2
- **Conflitos reais de merge:** nenhum
- **Arquivos alterados:** M `LICENSE`, M `README.md`, M `openapi.json`, M `scripts/gerar-openapi.mjs`, M `server.json`, M `src/index.js`, M `src/mcp.js`
- **Componentes/funções retirados:** nenhum
- **Resumo:** Padroniza marca transformAI e título cnpj @ transformAI.app.br em LICENSE, README.md, server.json, src/index.js, src/mcp.js, scripts/gerar-openapi.mjs e openapi.json; altera redirecionamento HTML do MCP para /mcp/#cnpj.

### `cf0eabe8d6a805c88783d980a1cc70e833b8a6d5` — Merge pull request #1 from transformAI-app-br/descoberta-progressiva
- **Data:** `2026-11-25T11:31:51-03:00` · **Tipo:** `merge` · **Pais:** `28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5`, `9b532fd12a324d161dab45d0db80270aa0f9bebc`
- **Referências:** PR #1
- **Conflitos reais de merge:** nenhum
- **Arquivos alterados:** M `README.md`, M `ferramentas.json`, M `openapi.json`, M `package.json`, M `scripts/gerar-openapi.mjs`, M `server.json`, M `src/ferramentas.js`, M `src/mcp.js`, M `src/rest.js`, M `test/ao-vivo.test.js`, M `test/unidade.test.js`
- **Componentes/funções retirados:** procedenciaResumo (substituída por procedenciaDe em src/ferramentas.js no commit 9b532fd12a324d161dab45d0db80270aa0f9bebc)
- **Resumo:** Mescla PR #1 introduzindo descoberta progressiva (detalhe resumo por padrão e completo sob demanda) e elevando versão para 0.2.0.

### `9b532fd12a324d161dab45d0db80270aa0f9bebc` — Descoberta progressiva: respostas resumidas por padrão, completas com detalhe
- **Data:** `2026-11-25T11:31:42-03:00` · **Tipo:** `commit` · **Pais:** `28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5`
- **Referências:** PR #1
- **Conflitos reais de merge:** nenhum
- **Arquivos alterados:** M `README.md`, M `ferramentas.json`, M `openapi.json`, M `package.json`, M `scripts/gerar-openapi.mjs`, M `server.json`, M `src/ferramentas.js`, M `src/mcp.js`, M `src/rest.js`, M `test/ao-vivo.test.js`, M `test/unidade.test.js`
- **Componentes/funções retirados:** procedenciaResumo (src/ferramentas.js, substituída por procedenciaDe)
- **Resumo:** Implementa descoberta progressiva (parâmetro detalhe: resumo|completo, limite padrão 10, campo outros e registro_completo), atualiza versão para 0.2.0 em package.json, server.json, src/mcp.js, scripts/gerar-openapi.mjs e openapi.json, e compacta JSON em tools/call.

### `28b1bd3bfed296ac2f2c05f7656f52ccbcec70c5` — MCP e API do CNPJ no ar (0.1.0)
- **Data:** `2026-11-24T18:39:24-03:00` · **Tipo:** `commit` · **Pais:** `ac742386a3b6e9f49f85fe367f2886333a56a099`
- **Referências:** nenhuma
- **Conflitos reais de merge:** nenhum
- **Arquivos alterados:** A `.gitignore`, M `README.md`, M `ferramentas.json`, A `openapi.json`, A `package.json`, A `scripts/gerar-openapi.mjs`, A `src/dados.js`, A `src/erros.js`, A `src/ferramentas.js`, A `src/index.js`, A `src/mcp.js`, A `src/rest.js`, A `src/validacao.js`, A `test/ao-vivo.test.js`, A `test/unidade.test.js`, A `wrangler.jsonc`
- **Componentes/funções retirados:** parâmetro cnae_secundario de listar_estabelecimentos (ferramentas.json); parâmetro situacao de listar_estabelecimentos (ferramentas.json)
- **Resumo:** Implementa Worker completo (0.1.0) com MCP em /mcp/cnpj, REST em /api/v1/cnpj, leitura por HTTP Range + gzip com cache Cloudflare, geração de OpenAPI 3.1, 6 testes unitários e 4 testes ao vivo.

### `ac742386a3b6e9f49f85fe367f2886333a56a099` — Licença Apache-2.0 e situação do servidor
- **Data:** `2026-11-24T15:56:53-03:00` · **Tipo:** `commit` · **Pais:** `64f4b9b47ca244db723ea2c1226c6d2423126967`
- **Referências:** nenhuma
- **Conflitos reais de merge:** nenhum
- **Arquivos alterados:** A `LICENSE`, M `README.md`
- **Componentes/funções retirados:** nenhum
- **Resumo:** Adiciona licença Apache-2.0 (LICENSE) e atualiza a seção de situação e licença no README.md.

### `64f4b9b47ca244db723ea2c1226c6d2423126967` — Interface proposta do MCP de CNPJ (rascunho)
- **Data:** `2026-11-24T15:39:20-03:00` · **Tipo:** `commit` · **Pais:** raiz
- **Referências:** nenhuma
- **Conflitos reais de merge:** nenhum
- **Arquivos alterados:** A `README.md`, A `ferramentas.json`, A `server.json`
- **Componentes/funções retirados:** nenhum
- **Resumo:** Cria rascunho inicial da interface MCP de CNPJ com README.md, ferramentas.json e server.json.

## 7. Cobertura exata para auditoria de código inteiro

- **SHA auditado:** `7a311758b92403d32b1c00c3856c5e6999517756`
- **Arquivos incluídos:** 18 de 18 arquivos versionados em `origin/main`
- **Segredos / dados pessoais:** 0 segredos, 0 dados pessoais
- **Redação:** Frases curtas, voz ativa e termos objetivos em pt-BR. Redação sem antropomorfização; uso dos termos serviço, Worker, aplicação e cliente MCP.

### Arquivos incluídos
| Arquivo | Linhas LF | Bytes LF | Code points | UTF-16 |
|---|---:|---:|---:|---:|
| `.gitignore` | 2 | 25 | 25 | 25 |
| `LICENSE` | 202 | 11342 | 11342 | 11342 |
| `README.md` | 106 | 5655 | 5561 | 5561 |
| `ferramentas.json` | 244 | 8628 | 8524 | 8524 |
| `openapi.json` | 693 | 22777 | 22626 | 22626 |
| `package.json` | 14 | 507 | 505 | 505 |
| `scripts/gerar-openapi.mjs` | 52 | 6601 | 6565 | 6565 |
| `server.json` | 17 | 540 | 536 | 536 |
| `src/dados.js` | 78 | 3528 | 3515 | 3515 |
| `src/erros.js` | 2 | 82 | 82 | 82 |
| `src/ferramentas.js` | 205 | 10506 | 10467 | 10467 |
| `src/index.js` | 22 | 1009 | 1008 | 1008 |
| `src/mcp.js` | 82 | 4270 | 4231 | 4231 |
| `src/rest.js` | 45 | 2460 | 2456 | 2456 |
| `src/validacao.js` | 41 | 2355 | 2348 | 2348 |
| `test/ao-vivo.test.js` | 58 | 2954 | 2947 | 2947 |
| `test/unidade.test.js` | 152 | 11989 | 11951 | 11951 |
| `wrangler.jsonc` | 14 | 572 | 570 | 570 |
| **TOTAL** | **2029** | **95800** | **95259** | **95259** |

### Arquivos e diretórios excluídos
| Caminho | Motivo |
|---|---|
| `node_modules/` | Ignorado em .gitignore:1; dependências locais não versionadas. |
| `.wrangler/` | Ignorado em .gitignore:2; estado local do Wrangler não versionado. |
| `docs/ATLAS.json` | Artefato documental gerado nesta entrega (#1727), ausente do snapshot origin/main auditado. |
| `docs/ATLAS.md` | Artefato documental gerado nesta entrega (#1727), ausente do snapshot origin/main auditado. |

## 8. Atualizações posteriores ao snapshot auditado

### Card #1846 — aviso explícito para CNAE inexistente
- **SHA base:** `798f675bc903cd0011cdf189e75a67d118b01c56`
- **Nota:** Seções 1 a 7 descrevem o snapshot auditado 7a311758b92403d32b1c00c3856c5e6999517756. Esta entrada registra só a mudança do card #1846, com linhas desta entrega; os PRs #5, #6 e #8 não têm entrada própria aqui.

| Arquivo | Componente | Linhas | O que faz |
|---|---|---|---|
| `src/ferramentas.js` | `avisosCnae` | 50-67 | Recebe os CNAEs fora do índice da UF e lê cnaes.json da versão com leitor.cnaes(versao). Retorna um aviso com os códigos que não existem na tabela da Receita, ou um aviso de conferência não feita se a tabela não existe na versão. Sem CNAE fora do índice, não lê a tabela. |
| `src/ferramentas.js` | `executores.contar_estabelecimentos` | 97-167 | Inclui os avisos de avisosCnae em observacoes. O total não muda. |
| `src/ferramentas.js` | `executores.listar_estabelecimentos` | 169-221 | Inclui os avisos de avisosCnae em observacoes, depois da observação fixa. O total não muda. |
| `scripts/gerar-openapi.mjs` | `observacoes` | 10 | Declara observacoes (array de string) nas respostas 200 de /contagem e /estabelecimentos; openapi.json foi regenerado com npm run openapi. |
| `test/unidade.test.js` | `testes de CNAE inexistente` | 305-374 | Quatro testes sem rede: CNAE inexistente sozinho (MCP e REST), mistura com CNAE válido, CNAE válido sem estabelecimentos na UF e tabela ausente na versão. |

| Caso | Resposta |
|---|---|
| CNAE não existe na tabela da Receita | HTTP 200, código fora do total e aviso em observacoes com os códigos |
| CNAE válido sem estabelecimentos na UF | HTTP 200, total 0 e nenhum aviso novo (igual ao anterior) |
| Tabela de CNAEs ausente na versão | HTTP 200 e aviso de que não foi possível conferir |
