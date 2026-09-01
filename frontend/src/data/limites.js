/**
 * Los topes del piloto, en un solo sitio.
 *
 * Gemelo de `backend/app/data/operacion.py`. Los dos números tienen que
 * coincidir, y por eso se escriben aquí y no repartidos por las pantallas:
 * cuando cambien, se cambian en dos archivos que se nombran el uno al otro,
 * no en los siete sitios donde se usan.
 *
 * IMPORTANTE — esto NO es la aplicación del límite. Quien lo hace cumplir es
 * el backend, en `_tope_de_proyectos` (calculos/routes.py), y lo comprueba
 * dos veces: al dimensionar y al guardar. Lo de aquí sirve para AVISAR a
 * tiempo —un botón deshabilitado con el motivo al lado explica el límite
 * mejor que un error al pulsarlo—, y un cliente modificado no se salta nada.
 */

/** Cuántas parcelas dimensionadas puede tener un agricultor a la vez.
 *
 *  Se cuenta sobre PROYECTOS, no sobre parcelas: trazar el terreno es libre
 *  —dibujar no cuesta nada y es lo que engancha— y lo que se acota es
 *  dimensionar, que es lo que consume cálculo, documento y revisión. */
export const MAX_PROYECTOS_POR_USUARIO = 6;
