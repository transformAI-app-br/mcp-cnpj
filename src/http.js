// Leitura de corpo JSON com teto explícito de bytes (streaming + Content-Length).
export const LIMITE_CORPO_BYTES = 16 * 1024;

export class ErroCorpoGrande extends Error {
  constructor(limiteBytes = LIMITE_CORPO_BYTES) {
    super(`Corpo da requisição excede o limite de ${limiteBytes} bytes.`);
    this.status = 413;
  }
}

export class ErroJsonInvalido extends Error {
  constructor() {
    super('Corpo JSON inválido.');
    this.status = 400;
  }
}

/**
 * @param {Request} req
 * @param {number} [limiteBytes]
 * @returns {Promise<unknown>}
 */
export async function lerJsonComLimite(req, limiteBytes = LIMITE_CORPO_BYTES) {
  const cl = req.headers.get('content-length');
  if (cl !== null) {
    const anunciado = Number(cl);
    if (Number.isFinite(anunciado) && anunciado > limiteBytes) {
      throw new ErroCorpoGrande(limiteBytes);
    }
  }

  let texto = '';
  if (req.body) {
    const reader = req.body.getReader();
    /** @type {Uint8Array[]} */
    const pedacos = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > limiteBytes) {
          await reader.cancel().catch(() => {});
          throw new ErroCorpoGrande(limiteBytes);
        }
        pedacos.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const unido = new Uint8Array(total);
    let offset = 0;
    for (const p of pedacos) {
      unido.set(p, offset);
      offset += p.byteLength;
    }
    texto = new TextDecoder().decode(unido);
  }

  try {
    return JSON.parse(texto);
  } catch {
    throw new ErroJsonInvalido();
  }
}
