// Validação mínima de JSON Schema, só com o que as ferramentas usam.
import { ErroEntrada } from './erros.js';

/**
 * @param {import('./tipos.js').EsquemaJson | undefined} esquema
 * @param {unknown} valor
 * @param {string} [caminho]
 * @returns {unknown}
 */
export function validar(esquema, valor, caminho = 'entrada') {
  if (!esquema || typeof esquema !== 'object') {
    throw new ErroEntrada(`Esquema inválido em "${caminho}".`);
  }
  if (esquema.type === 'object') {
    if (valor === undefined || valor === null) valor = {};
    if (typeof valor !== 'object' || Array.isArray(valor)) throw new ErroEntrada(`${caminho} deve ser um objeto.`);
    const objeto = /** @type {Record<string, unknown>} */ (valor);
    const props = esquema.properties ?? {};
    for (const campo of esquema.required ?? []) {
      if (!Object.hasOwn(objeto, campo) || objeto[campo] === undefined) throw new ErroEntrada(`Falta o campo obrigatório "${campo}".`);
    }
    if (esquema.additionalProperties === false) {
      for (const campo of Object.keys(objeto)) {
        if (!Object.hasOwn(props, campo)) throw new ErroEntrada(`Campo desconhecido: "${campo}".`);
      }
    }
    for (const [campo, sub] of Object.entries(props)) {
      if (Object.hasOwn(objeto, campo) && objeto[campo] !== undefined) validar(sub, objeto[campo], campo);
    }
    return objeto;
  }
  if (esquema.type === 'array') {
    if (!Array.isArray(valor)) throw new ErroEntrada(`"${caminho}" deve ser uma lista.`);
    if (esquema.maxItems !== undefined && valor.length > esquema.maxItems) throw new ErroEntrada(`"${caminho}" aceita no máximo ${esquema.maxItems} itens.`);
    if (esquema.minItems !== undefined && valor.length < esquema.minItems) throw new ErroEntrada(`"${caminho}" precisa de pelo menos ${esquema.minItems} item.`);
    valor.forEach((item, i) => validar(esquema.items, item, `${caminho}[${i}]`));
    return valor;
  }
  if (esquema.type === 'string') {
    if (typeof valor !== 'string') throw new ErroEntrada(`"${caminho}" deve ser texto.`);
    if (esquema.enum && !esquema.enum.includes(valor)) throw new ErroEntrada(`"${caminho}" deve ser um de: ${esquema.enum.join(', ')}.`);
    if (esquema.pattern && !new RegExp(esquema.pattern).test(valor)) throw new ErroEntrada(`"${caminho}" com formato inválido: ${valor}.`);
    if (esquema.minLength !== undefined && valor.length < esquema.minLength) throw new ErroEntrada(`"${caminho}" muito curto.`);
    if (esquema.maxLength !== undefined && valor.length > esquema.maxLength) throw new ErroEntrada(`"${caminho}" muito longo.`);
    return valor;
  }
  if (esquema.type === 'integer') {
    if (typeof valor !== 'number' || !Number.isInteger(valor)) throw new ErroEntrada(`"${caminho}" deve ser um número inteiro.`);
    if (esquema.minimum !== undefined && valor < esquema.minimum) throw new ErroEntrada(`"${caminho}" deve ser no mínimo ${esquema.minimum}.`);
    if (esquema.maximum !== undefined && valor > esquema.maximum) throw new ErroEntrada(`"${caminho}" deve ser no máximo ${esquema.maximum}.`);
    return valor;
  }
  if (esquema.type === 'boolean') {
    if (typeof valor !== 'boolean') throw new ErroEntrada(`"${caminho}" deve ser true ou false.`);
    return valor;
  }
  throw new ErroEntrada(`Tipo de esquema não suportado em "${caminho}": ${String(esquema.type)}.`);
}
