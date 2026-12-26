export type FaixaBytes = readonly [inicio: number, tamanho: number];

export type ContagemSituacoes = readonly [
  nula: number,
  ativa: number,
  suspensa: number,
  inapta: number,
  baixada: number,
];

export type SituacaoCadastral = 'nula' | 'ativa' | 'suspensa' | 'inapta' | 'baixada';
export type DetalheResposta = 'resumo' | 'completo';
export type DimensaoAgrupamento = 'municipio' | 'cnae' | 'porte' | 'ano_inicio';

export type NomeFerramenta =
  | 'buscar_cnae'
  | 'contar_estabelecimentos'
  | 'listar_estabelecimentos'
  | 'consultar_cnpj'
  | 'procedencia';

export interface ArquivoOrigem {
  arquivo: string;
  bytes: number;
  sha256: string;
}

export interface ProcedenciaBruta {
  fonte: string;
  endereco_fonte?: string;
  versao: string;
  processado_em: string;
  amostra?: boolean;
  estabelecimentos?: number;
  por_situacao?: Record<string, number>;
  arquivos?: ArquivoOrigem[];
  municipios_sem_correspondencia_ibge?: unknown[];
  municipios_casados_por_semelhanca?: unknown[];
}

export interface ProcedenciaResumo {
  fonte: string;
  versao: string;
  processado_em: string;
  amostra?: true;
  registro_completo: string;
}

export interface ProcedenciaCompleta {
  fonte: string;
  versao: string;
  processado_em: string;
  amostra: boolean;
  arquivos: ArquivoOrigem[] | undefined;
  conjunto_de_dados: string;
  especificacao: string;
}

export interface RegistroCnae {
  codigo: string;
  descricao: string;
}

export type MapaMunicipios = Record<string, readonly [nome: string, uf: string]>;

export interface IndiceContagem {
  ordem_situacoes?: readonly string[];
  cnae: Record<string, FaixaBytes>;
}

export interface BlocoContagem {
  municipio?: Record<string, ContagemSituacoes>;
  municipio_secundario?: Record<string, ContagemSituacoes>;
  porte?: Record<string, ContagemSituacoes>;
  ano_inicio?: Record<string, ContagemSituacoes>;
}

export interface IndiceLista {
  cnae: Record<string, FaixaBytes>;
}

export type RefMunicipioLista = readonly [
  inicio: number,
  quantidadePaginas: number,
  totalLinhas: number,
];

export interface IndiceListaCnae {
  paginas: FaixaBytes[];
  municipio: Record<string, RefMunicipioLista>;
  total: number;
}

export type LinhaEstabelecimento = readonly [
  cnpj: string,
  razao_social: string | null,
  nome_fantasia: string | null,
  matriz_filial: string | null,
  inicio_atividade: string | null,
  municipio_ibge: string | null,
  porte: string | null,
];

export type IndiceCnpj = Record<string, FaixaBytes>;

export interface RegistroCnpj {
  razao_social: string | null;
  nome_fantasia?: string | null;
  matriz_filial?: string | null;
  situacao: string | null;
  data_situacao?: string | null;
  inicio_atividade?: string | null;
  cnae_principal?: string | null;
  cnae_secundarios?: string[];
  municipio_ibge: string | null;
  uf: string | null;
  porte?: string | null;
  natureza_juridica?: string | null;
  capital_social?: number | null;
}

export type BlocoCnpj = Record<string, RegistroCnpj>;

export interface VersaoAtualArquivo {
  versao?: string;
}

export interface OpcoesBusca {
  faixa?: FaixaBytes | null;
  ttl?: number;
  semMemoria?: boolean;
}

export interface DependenciasLeitor {
  fetch?: typeof fetch;
  cache?: Cache | null;
}

export interface LeitorDados {
  versaoAtual(): Promise<string>;
  procedencia(versao: string): Promise<ProcedenciaBruta | null>;
  cnaes(versao: string): Promise<RegistroCnae[] | null>;
  municipios(versao: string): Promise<MapaMunicipios | null>;
  indiceContagem(versao: string, uf: string): Promise<IndiceContagem | null>;
  blocoContagem(versao: string, uf: string, faixa: FaixaBytes): Promise<BlocoContagem>;
  indiceLista(versao: string, uf: string): Promise<IndiceLista | null>;
  indiceListaCnae(versao: string, uf: string, faixa: FaixaBytes): Promise<IndiceListaCnae>;
  paginaLista(versao: string, uf: string, faixa: FaixaBytes): Promise<LinhaEstabelecimento[]>;
  indiceCnpj(versao: string, p3: string): Promise<IndiceCnpj | null>;
  blocoCnpj(versao: string, p3: string, faixa: FaixaBytes): Promise<BlocoCnpj>;
}

export interface ContextoExecucao {
  leitor: LeitorDados;
}

export interface DependenciasApp {
  leitor?: LeitorDados;
}

export interface EsquemaJson {
  type?: string;
  properties?: Record<string, EsquemaJson | undefined>;
  required?: readonly string[];
  additionalProperties?: boolean;
  items?: EsquemaJson;
  minItems?: number;
  maxItems?: number;
  enum?: readonly string[];
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  description?: string;
}

export interface DefinicaoFerramenta {
  name: string;
  title: string;
  description: string;
  inputSchema: EsquemaJson;
  annotations?: {
    readOnlyHint?: boolean;
    openWorldHint?: boolean;
  };
}

export interface ArgsBase {
  detalhe?: DetalheResposta;
  versao?: string;
}

export interface ArgsBuscarCnae {
  texto: string;
  detalhe?: DetalheResposta;
}

export interface ArgsContarEstabelecimentos extends ArgsBase {
  uf: string;
  municipio_ibge?: string;
  cnae: string[];
  cnae_secundario?: boolean;
  situacao?: SituacaoCadastral;
  agrupar_por?: DimensaoAgrupamento;
  limite?: number;
}

export interface ArgsListarEstabelecimentos extends ArgsBase {
  uf: string;
  municipio_ibge?: string;
  cnae: string[];
  limite?: number;
  pagina?: number;
}

export interface ArgsConsultarCnpj extends ArgsBase {
  cnpj: string;
}

export type ArgsProcedencia = ArgsBase;

export type GrupoContagem =
  | { municipio_ibge: string | null; municipio: string | null; quantidade: number }
  | { cnae: string; quantidade: number }
  | { porte: string; quantidade: number }
  | { ano_inicio: string; quantidade: number };

export type ResultadoExecucao =
  | { resultado: Record<string, unknown>; erro?: undefined; tipo?: undefined }
  | { erro: string; tipo: 'entrada' | 'fonte'; resultado?: undefined };

export type IdJsonRpc = string | number | null;

export interface MensagemJsonRpc {
  jsonrpc: '2.0';
  id?: IdJsonRpc;
  method: string;
  params?: unknown;
}

export type RotaRest = readonly [
  ferramenta: NomeFerramenta,
  extrator: ((url: URL) => Record<string, string | undefined>) | null,
];
