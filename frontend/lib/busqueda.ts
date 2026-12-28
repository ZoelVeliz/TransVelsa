import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

// Mismo largo en ambas: translate() cambia cada letra por la de su posición.
const CON_TILDE = "áéíóúüñÁÉÍÓÚÜÑ";
const SIN_TILDE = "aeiouunAEIOUUN";

const quitarTildes = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "");

// % y _ son comodines de LIKE: se buscan como texto normal.
const escaparLike = (t: string) => t.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Cada palabra de `texto` debe aparecer en la columna, en cualquier orden y sin
 * importar mayúsculas ni tildes: "escuintla carga" encuentra "Carga en Escuintla".
 */
export function contieneTexto(columna: SQLWrapper, texto: string): SQL {
  const palabras = quitarTildes(texto).split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return sql`true`;
  return sql.join(
    palabras.map((p) => sql`translate(${columna}, ${CON_TILDE}, ${SIN_TILDE}) ilike ${`%${escaparLike(p)}%`}`),
    sql` and `,
  );
}
