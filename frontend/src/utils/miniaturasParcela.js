/**
 * La FIRMA de lo que se dibuja de una parcela: si algo de esto cambia, el
 * dibujo ya no es el mismo. La usa el mapa grande para saber si una parcela
 * que ya mira cambió de contenido (MapPage.jsx, `refrescarVista`).
 *
 * Aquí vivían también la cola, la caché en disco y la pausa de la fábrica
 * de miniaturas (un mapa WebGL fuera de pantalla). La miniatura es ahora un
 * croquis en SVG (components/CroquisParcela.jsx) y todo eso se fue; queda la
 * firma. Lo que se guardó en disco se borra una vez.
 */
import { preferenciasMapa, doselEfectivo } from './preferenciasMapa';
import { obtenerEstiloDosel } from './doselEstilo';

const VERSION_DIBUJO = 3;

try { indexedDB?.deleteDatabase?.('simdes-miniaturas'); } catch { /* sin IndexedDB: nada que borrar */ }

export function firmaDeParcela(parcela) {
    const celdas = parcela?.celdas
        ? Object.entries(parcela.celdas)
            .map(([k, v]) => `${k}:${v?.cultivo_id ?? v}`).sort().join(',')
        : '';
    // ── La CONFIGURACIÓN del mapa forma parte de la firma ────────────────
    //
    // Faltaba, y por eso la vista previa no seguía al mapa principal: al
    // cambiar de capa base o apagar el relieve, la firma seguía siendo la
    // misma, el caché devolvía la imagen vieja y la tarjeta se quedaba
    // enseñando la configuración anterior. El detalle sí cambiaba porque ese
    // dibuja en vivo, sin caché — de ahí que uno obedeciera y el otro no.
    //
    // Con la configuración dentro, cambiarla es una miniatura distinta: se
    // vuelve a capturar sola, sin que nadie tenga que acordarse de vaciar
    // nada.
    const prefs = preferenciasMapa();
    // `dosel` entra también: es una preferencia nueva y compartida, y sin
    // ella apagar la vegetación dejaba las miniaturas con árboles hasta
    // recargar — el mismo defecto que ya tuvo el trazado.
    const vista = [prefs.baseLayer,
                   doselEfectivo(prefs) ? 'v' : '-',
                   obtenerEstiloDosel()].join(';');
    return [
        `d${VERSION_DIBUJO}`,
        parcela?.id,
        JSON.stringify(parcela?.vertices ?? null),
        celdas,
        // La rejilla también se dibuja (ángulo, mecates expandidos): girarla
        // o expandir dejaba la foto de la etapa anterior.
        JSON.stringify(parcela?.rejilla_meta ?? null),
        // ── CUÁL trazado, no solo SI hay uno ────────────────────────────
        //
        // Aquí ponía `parcela?.trazado ? 'T' : '-'`, y con eso la firma solo
        // distinguía "sin dimensionar" de "dimensionado". La primera vez
        // funcionaba —pasaba de '-' a 'T' y la miniatura se rehacía—, pero
        // CUALQUIER recálculo posterior dejaba la firma idéntica: el caché
        // devolvía la imagen vieja y la tarjeta seguía enseñando el sistema
        // anterior. Solo se arreglaba recargando la página, porque eso vacía
        // el caché entero. Reportado tal cual: "guardo, cierro el modal y la
        // preview se queda con un modelo que no es".
        //
        // `actualizado_en` del proyecto cambia en cada guardado, así que es
        // la marca natural. Se acompaña de cuántas piezas y emisores trae el
        // dibujo, para que un trazado distinto con la misma marca de tiempo
        // —dos guardados en el mismo segundo— tampoco se confunda.
        // `trazadoVigente` y no `trazado`: la miniatura enseña el cálculo
        // más nuevo (el sin guardar, si lo hay), y su fecha manda.
        parcela?.trazadoVigente
            ? ['T',
               parcela?.precalculo?.calculadoEn ?? parcela?.propuesta?.actualizadoEn ?? '',
               parcela.trazadoVigente.equipo?.features?.length ?? 0,
               parcela.trazadoVigente.emisores?.features?.length ?? 0].join(':')
            : '-',
        vista,
    ].join('|');
}
