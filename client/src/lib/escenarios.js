// COPIA LITERAL de frontend/src/utils/escenarios.js.
// Cómo se llama cada juego de supuestos para quien no lo calculó.
// 'neutro' y 'estudio' son los nombres internos y no dicen nada; lo que
// importa es qué margen deja cada uno.
//
// Vivía solo en MecateDetalleModal.jsx, y con la preferencia global de
// vista (context/EscenarioContext.jsx) hace falta en más de una pantalla
// — un solo lugar de verdad, en vez de copiarlo cada vez que se necesita.
export const ETIQUETA_ESCENARIO = {
    neutro: 'Prudente',
    estudio: 'Optimista',
};

export const EXPLICACION_ESCENARIO = {
    neutro: 'Supone poca lluvia aprovechable y paneles con polvo. Pide un '
        + 'sistema con margen: si falla algo, sigue alcanzando.',
    estudio: 'Los supuestos del estudio de Valladolid: más lluvia útil y '
        + 'paneles limpios. Sale más barato, y deja menos margen.',
};

/**
 * La forma CRUDA de un proyecto (`ProyectoDimensionamiento.to_dict()`,
 * snake_case, tal como llega de `GET /api/calculos/proyectos`), leída con
 * la vista de escenario que toque. Hermana de `vistaDeProyecto` en
 * utils/parcelasGuardadas.js — esa opera sobre la forma YA NORMALIZADA
 * (camelCase) que arma ese archivo para las tarjetas; esta sobre la forma
 * cruda que consumen las páginas de resumen (Mi resumen, panel admin),
 * que piden la lista de proyectos directo y no pasan por esa
 * normalización.
 *
 * `null` si esa vista no está disponible para este proyecto — quien llama
 * decide qué hacer (excluirlo de una suma, avisar "no disponible").
 */
export function vistaDeProyectoRaw(proyecto, escenarioPreferido) {
    if (!proyecto) return null;
    if (!escenarioPreferido || escenarioPreferido === 'neutro'
        || escenarioPreferido === proyecto.escenario) {
        return {
            potencia_fv_kwp: proyecto.potencia_fv_kwp,
            costo_total_mxn: proyecto.costo_total_mxn,
            deficit_m3_dia: proyecto.deficit_m3_dia,
            cdt_m: proyecto.cdt_m,
        };
    }
    const datos = proyecto.escenarios_calculados?.[escenarioPreferido];
    if (!datos) return null;
    return {
        potencia_fv_kwp: datos.ingenieria?.potencia_fv_kwp ?? null,
        costo_total_mxn: datos.propuesta?.costo_total_mxn ?? null,
        deficit_m3_dia: datos.ingenieria?.demanda_max_m3_dia ?? null,
        cdt_m: datos.hidraulica?.cdt_calculada_m ?? null,
    };
}
