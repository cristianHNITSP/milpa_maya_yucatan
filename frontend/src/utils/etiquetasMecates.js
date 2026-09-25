import {
    celdasMecate, microceldasBorde, hojasVisibles,
} from './rejillaMecates';
import { colorDeCultivoId } from './cultivos';
import { obtenerCatalogos } from './catalogos';

/**
 * Una insignia por mecate: qué se siembra y con qué se riega.
 *
 * Se arma aquí y no en el backend porque son datos que la lista ya tiene —
 * el reparto, los overrides y el catálogo— y pedirlos otra vez por cada
 * tarjeta sería una consulta por miniatura.
 *
 * Los mecates SIN USAR no llevan insignia (ver abajo).
 */
export function etiquetasDeMecates(parcela, vertices) {
    if (!Array.isArray(vertices) || vertices.length < 3) return null;

    const origen = vertices[0];
    const angulo = parcela.rejilla_meta?.angulo ?? 0;
    const completas = celdasMecate(vertices, origen, angulo);
    const clavesCompletas = new Set(completas.map((c) => c.clave));
    const base = [...completas, ...microceldasBorde(vertices, origen, clavesCompletas, angulo)];
    const hojas = hojasVisibles(base, parcela.rejilla_meta?.expandidas);
    const porClave = new Map(hojas.map((c) => [c.clave, c]));

    const metodos = obtenerCatalogos().metodosRiego ?? [];
    // La CLAVE ('goteo' / 'aspersion'), no el nombre: el icono se elige por
    // ella, y el nombre es texto para personas —cambia si alguien renombra
    // el método desde el panel y dejaría los iconos sin dibujo.
    const claveDe = (id) => metodos.find((m) => m.id === id)?.clave ?? null;
    // SOLO el del cultivo. El método es del mecate —una parcela es
    // geometría y no siembra nada—, así que caer a `parcela.metodo_riego_id`
    // dibujaba sobre el mecate un método que ese mecate no tiene: con el
    // atajo viejo de "regar todo igual" en goteo, un mecate sin método se
    // pintaba con la gota igual, y el dibujo decía algo que el cálculo no
    // usa (ver `_metodo_de` en desde_parcela.py, que ya ignora la parcela).
    // Sin método propio no se dibuja icono, que es la verdad: falta
    // elegirlo.
    const claveMetodoDe = (cultivoId) => claveDe(
        (parcela.reparto ?? []).find((c) => c.cultivo_id === cultivoId)?.metodo_riego_id,
    );

    const features = [];
    for (const [clave, info] of Object.entries(parcela.celdas ?? {})) {
        const celda = porClave.get(clave);
        if (!celda) continue;
        const cultivoId = info?.cultivo_id ?? null;
        const esquinas = celda.esquinas;
        const centro = [
            esquinas.reduce((a, e) => a + e[0], 0) / esquinas.length,
            esquinas.reduce((a, e) => a + e[1], 0) / esquinas.length,
        ];

        // Un mecate SIN USAR ya no lleva insignia. Tenía una "⊖" para leerse
        // como decisión y no como hueco, pero en una parcela grande eran
        // cientos: tapaban el mapa y se dibujaban encima del equipo. Ahora
        // se distingue porque no lleva color ni surcos, solo la división.
        const sinUsar = cultivoId == null;
        if (sinUsar) continue;
        const color = colorDeCultivoId(cultivoId);
        const metodo = claveMetodoDe(cultivoId);

        features.push({
            type: 'Feature',
            // `cultivoId`: para el filtro de capas ("solo frijol"), que
            // esconde las insignias de los cultivos apagados.
            properties: { color, metodo, sinUsar, cultivoId },
            geometry: { type: 'Point', coordinates: centro },
        });
    }
    return features.length ? { type: 'FeatureCollection', features } : null;
}
