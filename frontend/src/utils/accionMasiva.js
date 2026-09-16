import { avisoOk, avisoError } from './avisos';

// El NOMBRE de la pantalla, por ruta — para el botón "Ver en..." del caso
// de VARIOS bloqueos que comparten destino (ver `accion` arriba). Hoy solo
// hay una ruta real (`_purgar_parcela` en app/gis/routes.py, /miresumen),
// pero se mapea por ruta y no por tipo de bloqueo: lo que el botón nombra
// es ADÓNDE se va, no QUÉ bloquea — dos bloqueos de tipos distintos
// podrían compartir la misma pantalla de gestión.
const NOMBRE_DE_PANTALLA = {
    '/miresumen': 'Mi Resumen',
};

/**
 * El participio, en singular, para cuando salió UNA sola.
 *
 * Los dieciséis llamadores lo pasan en plural porque concuerda con
 * "elementos", y con uno la frase salía «1 eliminadas.» — visto tal cual en
 * una pasada de navegador. Se le quita la -s a la PRIMERA palabra, que es
 * la que concuerda: «eliminados permanentemente» → «eliminado
 * permanentemente», «restauradas, con 2 cálculos» → «restaurada, con 2
 * cálculos».
 *
 * ponytail: regla de la -s final. Vale para los participios en -ado/-ada
 * que usa la app y para nada más; si algún día hace falta otra forma, el
 * cambio es pasar `{uno, varios}` desde cada llamador.
 */
export const enSingular = (participio) => participio.replace(/^(\p{L}+?)s\b/u, '$1');

/**
 * El aviso de cierre de una acción masiva.
 *
 * `resultado` es lo que devuelve el endpoint `eliminar-varios` (o
 * `-permanente`) de turno: `{ ok: [ids], fallidos: [{id, error}] }`. El
 * backend corre la regla de negocio de cada fila —versión antes de la baja,
 * auditoría, permisos, referencias que la bloquean— fila por fila y en una
 * sola petición (ver `app/common/masivo.py`); aquí solo se traduce el
 * resultado a un mensaje.
 *
 * `participio` va en PLURAL y concuerda con "elementos": "eliminados",
 * "eliminados permanentemente". Con un solo elemento se singulariza aquí
 * (ver `enSingular`), así que ningún llamador tiene que pasar las dos
 * formas.
 */
export function avisarResultadoMasivo({ ok, fallidos }, participio, irA = null) {
    const cuantos = (n) => `${n} ${n === 1 ? enSingular(participio) : participio}`;
    if (fallidos.length === 0) {
        avisoOk(`${cuantos(ok.length)}.`);
        return;
    }

    // ── Llevar a lo que bloquea ─────────────────────────────────────────
    //
    // El backend dice a QUÉ está ligada la fila que no se pudo borrar
    // (`bloqueado_por`, ver app/common/masivo.py). Con UNA sola cosa
    // bloqueando, el aviso ofrece ir directo a ELLA: "no puedes borrar esta
    // parcela porque su proyecto todavía existe" sin un botón deja al
    // usuario buscando ese proyecto a mano por la aplicación.
    //
    // Con VARIAS, antes no había botón — "con tres bloqueos distintos no
    // hay un 'ver' que valga para los tres". Cierto para EL bloqueo
    // exacto, pero no para adónde IR: `bloqueado_por.ruta` es la pantalla
    // donde se gestiona ese tipo de cosa (Mi Resumen, para un proyecto), y
    // esa SÍ suele ser la misma aunque cada fila tenga su propio proyecto.
    // Reportado tal cual, con captura: "no me redirige ese toast para ver
    // proyectos" con 2 parcelas bloqueadas por 2 proyectos distintos —
    // las dos van a la MISMA pantalla, así que sí hay un "ver" que sirve
    // para las dos, solo que no señala a uno en particular.
    const bloqueos = fallidos.map((f) => f.bloqueado_por).filter(Boolean);
    const unico = bloqueos.length === 1 ? bloqueos[0] : null;
    const rutas = new Set(bloqueos.map((b) => b.ruta).filter(Boolean));
    const accion = unico && irA
        ? { texto: `Ver ${unico.nombre}`, onClick: () => irA(unico) }
        : (rutas.size === 1 && irA
            ? {
                // Con más de uno no hay un nombre propio que decir —cada
                // fila bloquea con un proyecto distinto—, así que el
                // texto nombra la PANTALLA a la que se va, no el tipo de
                // cosa que bloquea. Reportado tal cual: el botón decía
                // "Ver proyectos" y no hay ninguna pantalla que se llame
                // así — la que existe es "Mi Resumen" (ver
                // components/MainTabs.jsx). Mismo patrón que
                // `MOTIVO_BLOQUEO`: una ruta nueva sin entrada aquí cae a
                // un genérico, no revienta.
                texto: `Ver en ${NOMBRE_DE_PANTALLA[[...rutas][0]] ?? 'la pantalla relacionada'}`,
                // Sin `id`: no hay UNO al que señalar. Con `tipo` sí
                // —`irABloqueo` en MiParcelasPage.jsx lo necesita para
                // saber QUÉ pestaña abrir (`pedirAbrirProyectos`) aunque
                // no haya un renglón puntual que resaltar—.
                onClick: () => irA({ ruta: [...rutas][0], tipo: bloqueos[0].tipo }),
            }
            : null);

    // Con UNA sola falla, su propio mensaje ya lo dice todo —trae el
    // nombre de la fila y, si aplica, el de lo que la bloquea—: no hace
    // falta agrupar nada para un solo elemento.
    //
    // Con VARIAS, antes se perdía el porqué: "3 no se pudieron" no dice si
    // fue por permisos, porque ya no existían o porque tenían algo
    // asociado, y son motivos que se arreglan de formas distintas.
    // Reportado tal cual: "debería decirlo como x cantidad de parcela no
    // se pueden eliminar porque cuenta con cálculos". `resumenPorMotivo`
    // agrupa esos mensajes en vez de solo contarlos.
    const resumenFallos = fallidos.length === 1
        ? (fallidos[0].error || 'No se pudo completar.')
        : resumenPorMotivo(fallidos);

    if (ok.length === 0) {
        avisoError(resumenFallos, 'No se pudo completar la acción.', accion);
        return;
    }
    avisoError(
        `${cuantos(ok.length)}. ${resumenFallos}`,
        'No se pudo completar la acción.',
        accion,
    );
}

// Motivo corto por tipo de bloqueo (`bloqueado_por.tipo`, el mismo dato que
// arma el botón "Ver" de arriba). El único que existe hoy es 'proyecto'
// (purgar una parcela con un proyecto de dimensionamiento guardado, ver
// `_purgar_parcela` en app/gis/routes.py). Un tipo nuevo que no esté aquí
// no revienta: cae al genérico de `resumenPorMotivo`, solo se ve menos
// específico hasta que alguien le agregue su frase.
const MOTIVO_BLOQUEO = {
    proyecto: 'un proyecto de dimensionamiento guardado',
};


/**
 * Agrupa los fallos de una acción masiva por MOTIVO, no solo por cuenta.
 *
 * Dos formas de agrupar, según si el mensaje de esa fila lleva un nombre
 * propio (el de la parcela/proyecto/lo que sea) o no:
 *
 *   - Con `bloqueado_por`: agrupa por el TIPO de lo que bloquea. El nombre
 *     de cada proyecto es distinto por fila —agrupar por el texto exacto
 *     no juntaría nada—, así que la frase sale de `MOTIVO_BLOQUEO[tipo]`,
 *     sin nombres propios.
 *   - Sin él: el mensaje ya suele ser genérico ("Sin permisos para
 *     eliminar esta parcela", "Parcela no encontrada") — dos filas con el
 *     MISMO texto exacto comparten motivo, así que agrupa por el texto tal
 *     cual.
 */
function resumenPorMotivo(fallidos) {
    const grupos = new Map();
    for (const f of fallidos) {
        const tipo = f.bloqueado_por?.tipo;
        const clave = tipo ? `bloqueo:${tipo}` : `texto:${f.error}`;
        const previo = grupos.get(clave);
        if (previo) {
            previo.cuenta += 1;
            continue;
        }
        grupos.set(clave, { cuenta: 1, tipo, texto: f.error });
    }
    return [...grupos.values()]
        .map(({ cuenta, tipo, texto }) => {
            if (tipo) {
                const frase = MOTIVO_BLOQUEO[tipo] ?? `algo asociado (${tipo})`;
                return `${cuenta} no se ${cuenta === 1 ? 'pudo' : 'pudieron'} `
                    + `completar: tiene${cuenta === 1 ? '' : 'n'} ${frase}.`;
            }
            // El texto YA es la frase completa que mandó el servidor
            // (idéntica en las `cuenta` filas que cayeron aquí); la cuenta
            // va antes, a modo de título, mismo patrón que el resto de la
            // app usa para folio+asunto (§3.2 del sistema de diseño).
            return `${cuenta}: ${texto}`;
        })
        .join(' ');
}
