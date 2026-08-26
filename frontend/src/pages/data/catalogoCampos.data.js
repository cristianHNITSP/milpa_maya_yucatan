// Config de campos del catálogo por recurso — mismo espíritu que
// perfil.data.js::ROLES: un solo lugar para agregar/quitar un campo del
// formulario (CatalogoItemModal.jsx los recorre para pintarse), en vez de
// hardcodear inputs uno por uno en el componente. Campos reales de cada
// modelo — ver backend/app/catalogo/models.py.
//
// OJO: aquí NO van `proveedor`/`proveedor_telefono`/`proveedor_url`. Eran de
// cuando un producto tenía UN solo lugar donde comprarse; ahora las tiendas
// son varias y viven en `catalogo.enlace_producto`, que se edita desde el
// botón de tienda de cada fila (components/EnlacesProducto.jsx).
//
// Se quitaron porque tener las dos cosas confundía de verdad: el formulario
// enseñaba "URL del proveedor" en singular y parecía que solo se podía
// registrar una tienda por producto. Las columnas siguen en la base (la
// migración fue aditiva y el dato viejo no se perdió), simplemente ya no se
// ofrecen aquí.
//
// tipo: 'texto' | 'numero' | 'select' | 'toggle' | 'textarea'
// requerido: solo informativo para el asterisco visual — la validación real
// la hace el backend (catalogo/schemas.py).

export const CAMPOS_BOMBA = [
    { clave: 'clave', label: 'Clave', tipo: 'texto', requerido: true },
    { clave: 'marca', label: 'Marca', tipo: 'texto', requerido: true },
    { clave: 'modelo', label: 'Modelo', tipo: 'texto', requerido: true },
    { clave: 'alimentacion', label: 'Alimentación', tipo: 'texto', requerido: true },
    { clave: 'tipo_motor', label: 'Tipo de motor', tipo: 'texto', requerido: true },
    {
        clave: 'tipo_bomba', label: 'Tipo de bomba', tipo: 'select',
        opciones: [
            { valor: 'sumergible', label: 'Sumergible' },
            { valor: 'superficie', label: 'Superficie' },
        ],
    },
    { clave: 'profundidad_max_m', label: 'Profundidad máxima (m)', tipo: 'numero' },
    { clave: 'controlador_recomendado', label: 'Controlador recomendado (texto libre)', tipo: 'texto' },
    { clave: 'fv_min_kwp', label: 'FV mínimo (kWp)', tipo: 'numero' },
    { clave: 'fv_max_kwp', label: 'FV máximo (kWp)', tipo: 'numero' },
    { clave: 'precio_mxn', label: 'Precio (MXN)', tipo: 'numero' },
    { clave: 'riesgo_stock', label: 'Riesgo de acabarse', tipo: 'toggle' },
    { clave: 'activo', label: 'Activo (disponible para el dimensionador)', tipo: 'toggle' },
    { clave: 'protecciones', label: 'Protecciones', tipo: 'textarea' },
    { clave: 'observaciones', label: 'Observaciones', tipo: 'textarea' },
    { clave: 'caudal_max_m3h', label: 'Caudal máximo (m³/h)', tipo: 'numero' },
    { clave: 'carga_max_m', label: 'Carga máxima / CDT (m)', tipo: 'numero' },
    { clave: 'potencia_hp', label: 'Potencia (HP)', tipo: 'numero' },
    { clave: 'diametro_descarga_pulg', label: 'Diámetro de descarga (pulg)', tipo: 'numero' },
    { clave: 'ficha_tecnica_url', label: 'Ficha técnica (PDF del fabricante)', tipo: 'texto' },
    { clave: 'specs_fuente', label: 'Fuente de las especificaciones', tipo: 'texto' },
    { clave: 'garantia_anios', label: 'Garantía (años)', tipo: 'numero' },
    { clave: 'descontinuado', label: 'Descontinuado (el fabricante ya no lo hace, deja de proponerse)', tipo: 'toggle' },
];

export const CAMPOS_PANEL = [
    { clave: 'marca', label: 'Marca', tipo: 'texto', requerido: true },
    { clave: 'modelo', label: 'Modelo', tipo: 'texto', requerido: true },
    { clave: 'potencia_w', label: 'Potencia (W)', tipo: 'numero', requerido: true },
    { clave: 'tipo_celda', label: 'Tipo de celda', tipo: 'texto' },
    { clave: 'voltaje_mpp_v', label: 'Voltaje MPP (V)', tipo: 'numero' },
    { clave: 'corriente_mpp_a', label: 'Corriente MPP (A)', tipo: 'numero' },
    { clave: 'voltaje_oc_v', label: 'Voltaje OC (V)', tipo: 'numero' },
    { clave: 'corriente_sc_a', label: 'Corriente SC (A)', tipo: 'numero' },
    { clave: 'eficiencia_pct', label: 'Eficiencia (%)', tipo: 'numero' },
    { clave: 'area_m2', label: 'Área (m²)', tipo: 'numero' },
    { clave: 'precio_mxn', label: 'Precio (MXN)', tipo: 'numero' },
    { clave: 'riesgo_stock', label: 'Riesgo de acabarse', tipo: 'toggle' },
    { clave: 'activo', label: 'Activo (disponible para el dimensionador)', tipo: 'toggle' },
    { clave: 'num_celdas', label: 'Número de celdas', tipo: 'numero' },
    { clave: 'largo_mm', label: 'Largo (mm)', tipo: 'numero' },
    { clave: 'ancho_mm', label: 'Ancho (mm)', tipo: 'numero' },
    { clave: 'espesor_mm', label: 'Espesor (mm)', tipo: 'numero' },
    { clave: 'peso_kg', label: 'Peso (kg)', tipo: 'numero' },
    { clave: 'coef_temp_pmax_pct', label: 'Coef. de temperatura Pmax (%/°C)', tipo: 'numero' },
    { clave: 'ficha_tecnica_url', label: 'Ficha técnica (PDF del fabricante)', tipo: 'texto' },
    { clave: 'specs_fuente', label: 'Fuente de las especificaciones', tipo: 'texto' },
    { clave: 'garantia_anios', label: 'Garantía (años)', tipo: 'numero' },
    { clave: 'descontinuado', label: 'Descontinuado (el fabricante ya no lo hace, deja de proponerse)', tipo: 'toggle' },
];

export const CAMPOS_CONTROLADOR = [
    { clave: 'marca', label: 'Marca', tipo: 'texto' },
    { clave: 'modelo', label: 'Modelo', tipo: 'texto', requerido: true },
    {
        clave: 'tipo', label: 'Tipo', tipo: 'select', requerido: true,
        opciones: [
            { valor: 'inversor', label: 'Inversor' },
            { valor: 'vfd', label: 'VFD' },
            { valor: 'mppt', label: 'MPPT' },
            { valor: 'directo_dc', label: 'Directo DC' },
        ],
    },
    { clave: 'voltaje_entrada_v', label: 'Voltaje de entrada', tipo: 'texto' },
    { clave: 'voltaje_salida_v', label: 'Voltaje de salida', tipo: 'texto' },
    { clave: 'potencia_max_w', label: 'Potencia máxima (W)', tipo: 'numero' },
    { clave: 'precio_mxn', label: 'Precio (MXN)', tipo: 'numero' },
    { clave: 'riesgo_stock', label: 'Riesgo de acabarse', tipo: 'toggle' },
    { clave: 'activo', label: 'Activo (disponible para el dimensionador)', tipo: 'toggle' },
    { clave: 'corriente_max_a', label: 'Corriente máxima (A)', tipo: 'numero' },
    { clave: 'eficiencia_pct', label: 'Eficiencia (%)', tipo: 'numero' },
    { clave: 'proteccion_ip', label: 'Protección IP', tipo: 'texto' },
    { clave: 'fases', label: 'Fases (monofásico / trifásico)', tipo: 'texto' },
    { clave: 'ficha_tecnica_url', label: 'Ficha técnica (PDF del fabricante)', tipo: 'texto' },
    { clave: 'specs_fuente', label: 'Fuente de las especificaciones', tipo: 'texto' },
    { clave: 'garantia_anios', label: 'Garantía (años)', tipo: 'numero' },
    { clave: 'descontinuado', label: 'Descontinuado (el fabricante ya no lo hace, deja de proponerse)', tipo: 'toggle' },
];

// ── Catálogos agronómicos ───────────────────────────────────────────────
//
// No son equipo: son los PARÁMETROS del cálculo. `kc_medio`,
// `aprovechamiento` y `presion_m` entran directo al dimensionamiento, así
// que un valor mal puesto aquí desplaza el déficit, la potencia, los
// paneles y el costo de la propuesta que se le entrega a alguien. Por eso
// cada uno lleva escrito qué es y en qué unidad, en vez de solo su nombre
// de columna.
const CAMPOS_CULTIVO = [
    { clave: 'clave', label: 'Clave interna (sin espacios)', tipo: 'texto', requerido: true },
    { clave: 'nombre', label: 'Nombre', tipo: 'texto', requerido: true },
    { clave: 'nombre_cientifico', label: 'Nombre científico', tipo: 'texto' },
    { clave: 'kc_medio', label: 'Kc medio (el que usa el dimensionamiento)', tipo: 'numero' },
    { clave: 'kc_inicial', label: 'Kc inicial (arranque del ciclo)', tipo: 'numero' },
    { clave: 'kc_final', label: 'Kc final (maduración)', tipo: 'numero' },
    { clave: 'profundidad_raiz_m', label: 'Profundidad de raíz (m)', tipo: 'numero' },
    { clave: 'ciclo_dias', label: 'Ciclo (días)', tipo: 'numero' },
    { clave: 'descripcion', label: 'Descripción', tipo: 'texto' },
    { clave: 'activo', label: 'Se ofrece al trazar una parcela', tipo: 'toggle' },
];

const CAMPOS_METODO_RIEGO = [
    { clave: 'clave', label: 'Clave interna (sin espacios)', tipo: 'texto', requerido: true },
    { clave: 'nombre', label: 'Nombre', tipo: 'texto', requerido: true },
    { clave: 'aprovechamiento', label: 'Aprovechamiento (fracción de 0 a 1, no porcentaje)', tipo: 'numero' },
    { clave: 'presion_m', label: 'Presión de trabajo (metros de columna de agua)', tipo: 'numero' },
    { clave: 'activo', label: 'Se ofrece al trazar una parcela', tipo: 'toggle' },
];

// recurso -> config completa, para que AdminResumenPage.jsx no tenga que
// armar este mapeo por su cuenta.
export const RECURSOS_CATALOGO = {
    bombas: { titulo: 'Bombas', campos: CAMPOS_BOMBA, tituloItem: (b) => `${b.marca} ${b.modelo}` },
    paneles: { titulo: 'Paneles solares', campos: CAMPOS_PANEL, tituloItem: (p) => `${p.marca} ${p.modelo}` },
    controladores: { titulo: 'Controladores', campos: CAMPOS_CONTROLADOR, tituloItem: (c) => `${c.marca ?? ''} ${c.modelo}`.trim() },
    cultivos: { titulo: 'Cultivos y Kc', campos: CAMPOS_CULTIVO, tituloItem: (c) => c.nombre },
    'metodos-riego': {
        titulo: 'Métodos de riego',
        campos: CAMPOS_METODO_RIEGO,
        tituloItem: (m) => m.nombre,
    },
};
