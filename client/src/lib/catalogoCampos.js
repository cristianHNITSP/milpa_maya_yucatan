// COPIA LITERAL de frontend/src/pages/data/catalogoCampos.data.js (los campos de cada recurso
// del catálogo y de agronomía). Si cambia allá, se recopia; no se reinterpreta.
import { ETIQUETA_ESCENARIO } from './escenarios';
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
// requerido: lo que la base de datos o el schema del backend (catalogo/schemas.py) exigen para guardar.
// La validación real la hace el backend; esto es el asterisco y el aviso antes de mandar.
//
// Lo que el CÁLCULO hace con cada dato del equipo (verificado contra backend/app/calculos/selector.py
// y tuberia.py; el mismo mapa viaja en GET /api/catalogo/diccionario, backend/app/catalogo/campos.py):
//   unidad       la unidad CANÓNICA en que se guarda y que espera el motor ('m³/h', 'MXN'…).
//   unidadSegun  { <valor del campo `segun`>: unidad } cuando cambia con el material (el precio de un
//                aspersor es por pieza; el de un tubo, por tramo).
//   magnitud     la magnitud del diccionario de unidades (caudal, largo, presion, potencia, carga, diametro,
//                voltaje, corriente, pulgadas): con ella el formulario ofrece escribir en otra unidad y
//                guarda convertido. Sin magnitud no hay selector.
//   base         la grafía de la unidad canónica en el diccionario, cuando no sale de `unidad` ('kw' para kWp).
//   motor        { usa, indispensable, para, ... }
//     usa            el cálculo lee este dato.
//     indispensable  true | false | 'condicion' (sin él el producto no entra al cálculo, o solo en ciertos casos).
//     para           para qué lo usa, en una frase.
//     cuando         la condición, en palabras («en bomba de superficie»), si indispensable es 'condicion'.
//     segun          clave del campo que decide el caso: 'material' (tubería) o 'tipo_bomba'. Por omisión 'material'.
//     aplica         valores de `segun` en los que el cálculo lo lee; fuera de ellos el chip dice que no lo usa.
//     indispensableEn valores de `segun` en los que es indispensable.
//     exigir         true: en esos valores el formulario lo pide (asterisco y error) aunque la base de datos no.
//     noAplica       qué decir cuando `segun` queda fuera de `aplica`.
// Un campo sin `motor` es identificación o dato que el mapa del motor no cubre: sin marca.
// `min` y `max` (campos numéricos) los valida el formulario con el mismo rango que el backend.
//
// OJO: alimentacion, tipo_motor y diametro_interior_mm siguen `requerido` aunque el cálculo no los lea
// (o solo en parte): la base de datos y el schema de alta los exigen, y sin pedirlos el alta falla con 422.

const CONDUCCION = ['pvc', 'pead', 'poliducto']
const lee = (para, extra = {}) => ({ usa: true, indispensable: false, para, ...extra })
const noLee = { usa: false, indispensable: false, para: 'El cálculo no lo usa; solo se muestra.' }

/** Lo que el cálculo hace con este campo, según el caso del formulario (material o tipo de bomba), o null si el mapa no lo cubre. */
export function motorDe(c, valores = {}) {
    const m = c?.motor
    if (!m) return null
    const caso = valores[m.segun ?? 'material']
    const conocido = caso != null && caso !== ''
    const fuera = Boolean(m.aplica && conocido && !m.aplica.includes(caso))
    const usa = m.usa && !fuera
    const condicional = m.indispensable === 'condicion'
    const indispensable = usa && (condicional ? conocido && Boolean(m.indispensableEn?.includes(caso)) : m.indispensable === true)
    return {
        usa, indispensable,
        // 'condicion' sin caso elegido: no se sabe todavía si aquí es indispensable.
        pendiente: usa && condicional && !conocido,
        para: fuera ? (m.noAplica ?? 'En esta pieza el cálculo no lo usa.') : m.para,
        cuando: m.cuando ?? null,
    }
}

/** Lo que pide el formulario: lo que la base de datos exige, más lo que el motor exige en este caso (`exigir`). */
export function esRequerido(c, valores = {}) {
    if (c.requerido) return true
    const m = c.motor
    return Boolean(m?.exigir && valores[m.segun ?? 'material'] && m.indispensableEn?.includes(valores[m.segun ?? 'material']))
}

/** A la vista: lo que hace falta para guardar y lo que el cálculo lee en este caso (material o tipo de bomba).
 *  Lo demás va a «Datos adicionales». Antes un aspersor escondía alcance y presión (los exige el cálculo, no la
 *  base de datos) y al aprobar decía que faltaban sin que se vieran. */
export const aLaVista = (c, valores = {}) => Boolean(c && (esRequerido(c, valores) || motorDe(c, valores)?.usa))

const sinValor = (v) => v == null || v === ''

/** Las casillas vacías que la base exige para guardar (las que `erroresDe` marca «Hace falta»). */
export const faltantes = (campos, valores = {}) =>
    campos.filter((c) => c.tipo !== 'toggle' && esRequerido(c, valores) && sinValor(valores[c.clave])).map((c) => c.clave)

/** Las casillas vacías que se pueden estimar: las que se exigen o el cálculo lee (sin listas ni derivados). */
export const vaciasDelCalculo = (campos, valores = {}) =>
    campos.filter((c) => ['numero', 'texto'].includes(c.tipo) && (esRequerido(c, valores) || motorDe(c, valores)?.usa) && sinValor(valores[c.clave])).map((c) => c.clave)

/** Los datos vacíos que el cálculo usa (y se recomienda investigar), pero SOLO si el producto ya cumple lo
 *  indispensable en este caso; si falta algo indispensable o requerido (o aún no se sabe el caso), devuelve null. */
export function porInvestigar(campos, valores = {}) {
    const falta = (c) => sinValor(valores[c.clave]) && c.tipo !== 'toggle'
    const m = (c) => motorDe(c, valores)
    if (campos.some((c) => falta(c) && (esRequerido(c, valores) || m(c)?.indispensable || m(c)?.pendiente))) return null
    // La profundidad de una sumergible solo es respaldo de su carga (selector._carga_de): con carga, no falta.
    const respaldo = (c) => c.clave === 'profundidad_max_m' && valores.tipo_bomba === 'sumergible' && !sinValor(valores.carga_max_m)
    return campos.filter((c) => ['numero', 'texto'].includes(c.tipo) && m(c)?.usa && falta(c) && !respaldo(c)).map((c) => ({ clave: c.clave, label: c.label.replace(/ \(.*\)$/, ''), para: m(c).para }))
}

/** Por qué el asistente no estimó un dato: texto para la ficha (`compacta`: el del dibujo). `info` = sin_estimar[campo]
 *  del endpoint; el precio vacío tiene su propio aviso. */
export function motivoSinEstimar(clave, info, compacta = false) {
    if (clave === 'precio_mxn') return compacta ? 'precio por investigar' : 'No encontramos el precio. Cumple lo demás que pide el cálculo; queda por investigar.'
    switch (info?.motivo) {
        case 'pocos_vecinos': return compacta ? `faltan muestras ${info.n}/${info.minimo}` : `Faltan productos parecidos para estimarlo (hay ${info.n} de ${info.minimo})`
        case 'falta_dato_base': return compacta ? 'falta un dato base' : `Para estimarlo hace falta ${info.falta ?? 'otro dato del producto'}`
        case 'no_se_estima': return compacta ? 'se toma de la ficha' : 'Se toma de la ficha, no se estima'
        default: return compacta ? 'sin estimado' : 'Sin base para estimarlo'
    }
}

/** ¿El campo sigue siendo el valor que estimó el asistente? Si el técnico escribió otra cosa, deja de serlo. */
export function sigueEstimado(valores, clave) {
    const e = valores?.estimados?.[clave]
    const v = valores?.[clave]
    if (!e || sinValor(v)) return false
    const a = String(v).trim().replace(',', '.'), b = String(e.valor).trim()
    return a === b || (a !== '' && b !== '' && Number(a) === Number(b))
}

/** Los estimados que siguen vigentes, tal cual se mandan al guardar. */
export const estimadosVigentes = (valores = {}) =>
    Object.fromEntries(Object.keys(valores.estimados ?? {}).filter((k) => sigueEstimado(valores, k)).map((k) => [k, valores.estimados[k]]))

// Cómo se llena cada campo, como ejemplo dentro de la casilla vacía. Uno por clave: las claves que se repiten
// entre equipos (marca, precio, ficha) significan lo mismo. Formato que el backend entiende.
const EJEMPLOS = {
    clave: 'ej. ALTAMIRA | KOR2', marca: 'ej. Grundfos', modelo: 'ej. SQFlex 11 SQF-2', precio_mxn: 'ej. 12500',
    alimentacion: 'ej. 230 VAC o 48 VDC', tipo_motor: 'ej. AC, CD sin escobillas', profundidad_max_m: 'ej. 60',
    fv_min_kwp: 'ej. 0.8', fv_max_kwp: 'ej. 2.4', caudal_max_m3h: 'ej. 3.5', carga_max_m: 'ej. 80', potencia_hp: 'ej. 1.5',
    diametro_descarga_pulg: 'ej. 1 1/4', controlador_recomendado: 'ej. CU 200', protecciones: 'ej. marcha en seco, sobrevoltaje',
    ficha_tecnica_url: 'https://… .pdf', specs_fuente: 'ej. ficha del fabricante, pág. 3', garantia_anios: 'ej. 2',
    potencia_w: 'ej. 550', voltaje_mpp_v: 'ej. 41.9', corriente_mpp_a: 'ej. 13.1', voltaje_oc_v: 'ej. 49.8', corriente_sc_a: 'ej. 13.9',
    tipo_celda: 'ej. monocristalina PERC', eficiencia_pct: 'ej. 21.3', area_m2: 'ej. 2.58', num_celdas: 'ej. 144', largo_mm: 'ej. 2278', ancho_mm: 'ej. 1134',
    espesor_mm: 'ej. 35', peso_kg: 'ej. 28', coef_temp_pmax_pct: 'ej. -0.34',
    voltaje_entrada_v: 'ej. 200-400', voltaje_salida_v: 'ej. 230 VAC', potencia_max_w: 'ej. 2200', corriente_max_a: 'ej. 12.5',
    proteccion_ip: 'ej. IP65', fases: '1 o 3',
    diametro_interior_mm: 'ej. 28', diametro_nominal_pulg: 'ej. 1', clase_presion: 'ej. RD-26, PN-10', presion_max_kg_cm2: 'ej. 10',
    longitud_tramo_m: 'ej. 6 o 100', rugosidad_mm: 'ej. 0.0015', caudal_lph: 'ej. 1200', alcance_m: 'ej. 12',
    presion_operacion_m: 'ej. 25', traslape: 'ej. 0.5', observaciones: 'Lo que convenga saber de este equipo',
}
/** El ejemplo que va dentro de la casilla vacía, o null. */
export const ejemploDe = (c) => c?.ejemplo ?? EJEMPLOS[c?.clave] ?? null

/** La unidad canónica que se enseña junto al campo (cambia con el material en el precio y poco más). */
export const unidadDe = (c, valores = {}) => c.unidadSegun?.[valores[c.motor?.segun ?? 'material']] ?? c.unidad ?? null

export const CAMPOS_BOMBA = [
    { clave: 'clave', label: 'Clave', tipo: 'texto', requerido: true },
    { clave: 'marca', label: 'Marca', tipo: 'texto', requerido: true },
    { clave: 'modelo', label: 'Modelo', tipo: 'texto', requerido: true },
    {
        clave: 'alimentacion', label: 'Alimentación', tipo: 'texto', requerido: true,
        motor: noLee,
        ayuda: 'La base de datos la pide, pero el cálculo no la usa.',
    },
    {
        clave: 'tipo_motor', label: 'Tipo de motor', tipo: 'texto', requerido: true,
        motor: noLee,
        ayuda: 'La base de datos lo pide, pero el cálculo no lo usa.',
    },
    {
        clave: 'tipo_bomba', label: 'Tipo de bomba', tipo: 'select',
        placeholder: 'Elige el tipo de bomba',
        opciones: [
            { valor: 'sumergible', label: 'Sumergible' },
            { valor: 'superficie', label: 'Superficie' },
        ],
        motor: lee('Decide la regla de succión.'),
    },
    {
        clave: 'profundidad_max_m', label: 'Profundidad máxima (m)', tipo: 'numero',
        unidad: 'm', magnitud: 'largo',
        motor: lee('Carga de respaldo en una bomba sumergible y límite de succión en una de superficie.', {
            indispensable: 'condicion', cuando: 'en bomba de superficie', segun: 'tipo_bomba', indispensableEn: ['superficie'], exigir: true,
        }),
        ayuda: 'En superficie es hasta dónde puede chupar el agua; en sumergible, hasta dónde puede bajar.',
    },
    { clave: 'controlador_recomendado', label: 'Controlador recomendado (texto libre)', tipo: 'texto' },
    {
        clave: 'fv_min_kwp', label: 'FV mínimo (kWp)', tipo: 'numero', unidad: 'kWp', base: 'kw', magnitud: 'potencia',
        motor: lee('Rango de paneles que acepta la bomba.'),
    },
    {
        clave: 'fv_max_kwp', label: 'FV máximo (kWp)', tipo: 'numero', unidad: 'kWp', base: 'kw', magnitud: 'potencia',
        motor: lee('Rango de paneles que acepta la bomba.'),
    },
    { clave: 'precio_mxn', label: 'Precio (MXN)', tipo: 'numero', unidad: 'MXN', motor: lee('Costo de la propuesta.') },
    { clave: 'riesgo_stock', label: 'Riesgo de acabarse', tipo: 'toggle' },
    { clave: 'activo', label: 'Activo (disponible para el dimensionador)', tipo: 'toggle' },
    { clave: 'protecciones', label: 'Protecciones', tipo: 'textarea' },
    { clave: 'observaciones', label: 'Observaciones', tipo: 'textarea' },
    {
        clave: 'caudal_max_m3h', label: 'Caudal máximo (m³/h)', tipo: 'numero', unidad: 'm³/h', magnitud: 'caudal',
        motor: lee('Debe alcanzar el caudal que pide la parcela.'),
    },
    {
        clave: 'carga_max_m', label: 'Carga máxima (m)', tipo: 'numero', unidad: 'm', magnitud: 'carga',
        motor: lee('Se compara con la carga que pide el pozo (la CDT, que se calcula aparte); sin ella la bomba se descarta.', {
            indispensable: 'condicion', cuando: 'salvo en una sumergible que ya trae su profundidad máxima', segun: 'tipo_bomba', indispensableEn: ['superficie'],
        }),
        ayuda: 'Hasta qué altura empuja el agua la bomba. No es la CDT: esa la calcula el sistema y se compara con este dato.',
    },
    { clave: 'potencia_hp', label: 'Potencia (HP)', tipo: 'numero', unidad: 'HP', base: 'hp', magnitud: 'potencia', motor: noLee },
    { clave: 'diametro_descarga_pulg', label: 'Diámetro de descarga (pulg)', tipo: 'numero', unidad: 'pulg', magnitud: 'pulgadas', motor: noLee },
    { clave: 'ficha_tecnica_url', label: 'Ficha técnica (PDF del fabricante)', tipo: 'texto' },
    { clave: 'specs_fuente', label: 'Fuente de las especificaciones', tipo: 'texto' },
    { clave: 'garantia_anios', label: 'Garantía (años)', tipo: 'numero', unidad: 'años' },
    { clave: 'descontinuado', label: 'Descontinuado (el fabricante ya no lo hace, deja de proponerse)', tipo: 'toggle' },
];

export const CAMPOS_PANEL = [
    { clave: 'marca', label: 'Marca', tipo: 'texto', requerido: true },
    { clave: 'modelo', label: 'Modelo', tipo: 'texto', requerido: true },
    {
        clave: 'potencia_w', label: 'Potencia (W)', tipo: 'numero', requerido: true, unidad: 'W', magnitud: 'potencia',
        motor: lee('Con ella se cuenta cuántos paneles hacen falta.', { indispensable: true }),
    },
    { clave: 'tipo_celda', label: 'Tipo de celda', tipo: 'texto' },
    { clave: 'voltaje_mpp_v', label: 'Voltaje MPP (V)', tipo: 'numero', unidad: 'V', magnitud: 'voltaje', motor: noLee },
    { clave: 'corriente_mpp_a', label: 'Corriente MPP (A)', tipo: 'numero', unidad: 'A', magnitud: 'corriente', motor: noLee },
    {
        clave: 'voltaje_oc_v', label: 'Voltaje OC (V)', tipo: 'numero', unidad: 'V', magnitud: 'voltaje',
        motor: lee('Avisa si los paneles en serie salen de la ventana MPPT del controlador.'),
    },
    { clave: 'corriente_sc_a', label: 'Corriente SC (A)', tipo: 'numero', unidad: 'A', magnitud: 'corriente', motor: noLee },
    { clave: 'eficiencia_pct', label: 'Eficiencia (%)', tipo: 'numero', unidad: '%', motor: noLee },
    { clave: 'area_m2', label: 'Área (m²)', tipo: 'numero', unidad: 'm²' },
    { clave: 'precio_mxn', label: 'Precio (MXN)', tipo: 'numero', unidad: 'MXN', motor: lee('Costo de la propuesta.') },
    { clave: 'riesgo_stock', label: 'Riesgo de acabarse', tipo: 'toggle' },
    { clave: 'activo', label: 'Activo (disponible para el dimensionador)', tipo: 'toggle' },
    { clave: 'num_celdas', label: 'Número de celdas', tipo: 'numero', unidad: 'celdas' },
    {
        clave: 'largo_mm', label: 'Largo (mm)', tipo: 'numero', unidad: 'mm', magnitud: 'diametro',
        motor: lee('Dibuja el plano del arreglo de paneles.'),
    },
    {
        clave: 'ancho_mm', label: 'Ancho (mm)', tipo: 'numero', unidad: 'mm', magnitud: 'diametro',
        motor: lee('Fija el riel de la estructura de montaje.', { indispensable: 'condicion', cuando: 'para la estructura de montaje', indispensableEn: [] }),
    },
    { clave: 'espesor_mm', label: 'Espesor (mm)', tipo: 'numero', unidad: 'mm' },
    { clave: 'peso_kg', label: 'Peso (kg)', tipo: 'numero', unidad: 'kg' },
    { clave: 'coef_temp_pmax_pct', label: 'Coef. de temperatura Pmax (%/°C)', tipo: 'numero', unidad: '%/°C' },
    { clave: 'ficha_tecnica_url', label: 'Ficha técnica (PDF del fabricante)', tipo: 'texto' },
    { clave: 'specs_fuente', label: 'Fuente de las especificaciones', tipo: 'texto' },
    { clave: 'garantia_anios', label: 'Garantía (años)', tipo: 'numero', unidad: 'años' },
    { clave: 'descontinuado', label: 'Descontinuado (el fabricante ya no lo hace, deja de proponerse)', tipo: 'toggle' },
];

export const CAMPOS_CONTROLADOR = [
    { clave: 'marca', label: 'Marca', tipo: 'texto' },
    { clave: 'modelo', label: 'Modelo', tipo: 'texto', requerido: true },
    {
        clave: 'tipo', label: 'Tipo', tipo: 'select', requerido: true,
        placeholder: 'Elige el tipo de controlador',
        opciones: [
            { valor: 'inversor', label: 'Inversor' },
            { valor: 'vfd', label: 'VFD' },
            { valor: 'mppt', label: 'MPPT' },
            { valor: 'directo_dc', label: 'Directo DC' },
        ],
        motor: lee('Solo un controlador MPPT pasa la prueba de voltaje.'),
    },
    {
        clave: 'voltaje_entrada_v', label: 'Voltaje de entrada, mínimo y máximo (VDC)', tipo: 'texto', unidad: 'VDC',
        motor: lee('Es la ventana MPPT: se compara con el voltaje de los paneles en serie.'),
        ayuda: 'Un rango en volts de corriente directa, por ejemplo 60-200.',
    },
    { clave: 'voltaje_salida_v', label: 'Voltaje de salida', tipo: 'texto', unidad: 'V', motor: noLee },
    { clave: 'potencia_max_w', label: 'Potencia máxima (W)', tipo: 'numero', unidad: 'W', magnitud: 'potencia', motor: noLee },
    { clave: 'precio_mxn', label: 'Precio (MXN)', tipo: 'numero', unidad: 'MXN', motor: lee('Costo de la propuesta.') },
    { clave: 'riesgo_stock', label: 'Riesgo de acabarse', tipo: 'toggle' },
    { clave: 'activo', label: 'Activo (disponible para el dimensionador)', tipo: 'toggle' },
    { clave: 'corriente_max_a', label: 'Corriente máxima (A)', tipo: 'numero', unidad: 'A', magnitud: 'corriente', motor: noLee },
    { clave: 'eficiencia_pct', label: 'Eficiencia (%)', tipo: 'numero', unidad: '%', motor: noLee },
    { clave: 'proteccion_ip', label: 'Protección IP', tipo: 'texto' },
    { clave: 'fases', label: 'Fases (monofásico / trifásico)', tipo: 'texto' },
    { clave: 'ficha_tecnica_url', label: 'Ficha técnica (PDF del fabricante)', tipo: 'texto' },
    { clave: 'specs_fuente', label: 'Fuente de las especificaciones', tipo: 'texto' },
    { clave: 'garantia_anios', label: 'Garantía (años)', tipo: 'numero', unidad: 'años' },
    { clave: 'descontinuado', label: 'Descontinuado (el fabricante ya no lo hace, deja de proponerse)', tipo: 'toggle' },
];

// ── Tubería ─────────────────────────────────────────────────────────────
//
// El campo que NO está aquí es el importante: no hay "caudal". Una
// tubería no tiene caudal máximo, tiene un diámetro; el caudal sale de
// ese diámetro y de la velocidad que se acepte dentro, que la decide el
// escenario del cálculo. Ponerlo como campo lo haría parecer un dato del
// producto y congelaría una decisión donde nadie la vería.
//
// Lo que sí es obligatorio es el DIÁMETRO INTERIOR en milímetros, y no
// el nominal: un tubo "de 2 pulgadas" mide 51 mm por dentro, no 50.8, y
// la fricción va con la quinta potencia inversa de ese número. El nominal
// queda como el nombre con el que se pide en la ferretería.
// Los 7 valores reales de `Tuberia.material` (ck_tuberia_material en
// backend/app/catalogo/models.py) — UNA sola lista para el campo del
// formulario de alta/edición Y para el filtro del listado (más abajo, en
// RECURSOS_CATALOGO.tuberias), para que agregar un material no signifique
// acordarse de tocar dos arreglos que deberían decir lo mismo.
export const MATERIALES_TUBERIA = [
    // Rótulos con la PIEZA por delante: «Polietileno de alta densidad» a secas no decía que ahí va un tubo PE 100.
    { valor: 'pvc', label: 'Tubo de PVC hidráulico' },
    { valor: 'pead', label: 'Tubo de polietileno de alta densidad (PEAD, PE 100, PE 80)' },
    { valor: 'poliducto', label: 'Poliducto (polietileno de baja densidad, PE 32, PE 40)' },
    { valor: 'manguera', label: 'Manguera' },
    { valor: 'cinta_goteo', label: 'Cinta o manguera de goteo' },
    { valor: 'aspersor', label: 'Aspersor o cañón de riego' },
    { valor: 'estructura', label: 'Estructura de montaje' },
];

/**
 * La clase de presión escrita a la manera de la tabla: «RD-26», «SDR 11», «Sch 40», «C-7» → «RD 26», «RD 11»,
 * «Cédula 40», «Clase 7». Una cifra sola no es una clase (null). Lo mismo que hace el servidor al leer la página.
 */
export function claseNormalizada(texto) {
  const t = String(texto ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
  if (/^irr(igacion)?$/.test(t)) return 'Irr'
  for (const [rx, nombre] of [[/^(?:s?dr|rd)/, 'RD'], [/^(?:ced(?:ula)?|sch(?:edule)?)/, 'Cédula'], [/^(?:clase|cl|c)/, 'Clase']]) {
    const m = t.match(new RegExp(`${rx.source}\\.?[\\s\\-_]*(\\d+(?:[.,]\\d+)?)$`))
    if (m) return `${nombre} ${Number(m[1].replace(',', '.'))}`
  }
  return null
}

/**
 * El diámetro interior que sale de la tabla del fabricante (las que trae GET /api/catalogo/diccionario en
 * `tablas_tubo`; no se copian al cliente) para el PVC o PEAD de este formulario, con su origen. Pide material,
 * diámetro nominal en pulgadas y una clase reconocible: sin alguno, null. No toca lo que el técnico escribió.
 */
export function sugerirInterior(dic, valores = {}) {
  const clase = claseNormalizada(valores.clase_presion)
  const pulg = Number(String(valores.diametro_nominal_pulg ?? '').replace(',', '.'))
  if (!clase || !(pulg > 0) || !['pvc', 'pead'].includes(valores.material)) return null
  for (const t of dic?.tablas_tubo ?? []) {
    const f = t.material === valores.material && t.filas.find((x) => x.clase === clase && x.nominal_pulg === pulg)
    if (f) {
      return {
        interior_mm: f.interior_mm, aproximado: t.aproximado, fuente: t.fuente,
        texto: `según la tabla de ${t.fabricante}, ${t.titulo} ${clase}${t.aproximado ? ' (espesor mínimo, es aproximado)' : ''}: ${f.interior_mm} mm`,
      }
    }
  }
  return null
}

export const CAMPOS_TUBERIA = [
    { clave: 'marca', label: 'Marca', tipo: 'texto' },
    { clave: 'modelo', label: 'Modelo o descripción', tipo: 'texto', requerido: true },
    {
        clave: 'material', label: 'Tipo de pieza', tipo: 'select', requerido: true,
        placeholder: 'Elige el material',
        opciones: MATERIALES_TUBERIA,
        motor: lee('Dice qué tipo de pieza es, y con eso qué datos cuentan.', { indispensable: true }),
    },
    {
        clave: 'diametro_interior_mm', label: 'Diámetro INTERIOR (mm)',
        tipo: 'numero', requerido: true, unidad: 'mm', magnitud: 'diametro',
        motor: lee('Con él se calcula el caudal que admite el tubo y su fricción; sin él el tubo se salta.', {
            indispensable: 'condicion', cuando: 'en PVC, polietileno y poliducto', indispensableEn: CONDUCCION,
        }),
        ayuda: 'El de adentro, no el del nombre. Es el que entra en el cálculo de fricción. En las demás piezas la base de datos lo pide, pero el cálculo no lo exige.',
    },
    {
        clave: 'diametro_nominal_pulg', label: 'Diámetro nominal (pulgadas)',
        tipo: 'numero', unidad: 'pulg', magnitud: 'pulgadas', motor: noLee,
        ayuda: 'Con el que se pide en la ferretería.',
    },
    { clave: 'clase_presion', label: 'Clase de presión (RD-26, cédula 40, PN-10…)', tipo: 'texto', motor: noLee },
    { clave: 'presion_max_kg_cm2', label: 'Presión máxima (kg/cm²)', tipo: 'numero', unidad: 'kg/cm²', magnitud: 'presion', motor: noLee },
    {
        clave: 'longitud_tramo_m', label: 'Longitud del tramo o rollo (m)',
        tipo: 'numero', requerido: true, unidad: 'm', magnitud: 'largo',
        motor: lee('Con ella se cuentan los tramos o rollos que hacen falta y su costo.', {
            indispensable: 'condicion', cuando: 'en tubos de conducción, cinta de goteo y estructura', indispensableEn: [...CONDUCCION, 'cinta_goteo', 'estructura'],
        }),
        ayuda: 'Como se vende: 6 m el tubo de PVC, 50 o 100 el rollo.',
    },
    {
        clave: 'precio_mxn', label: 'Precio (MXN)', tipo: 'numero',
        unidad: 'MXN por tramo', unidadSegun: { aspersor: 'MXN por pieza', cinta_goteo: 'MXN por rollo', estructura: 'MXN por pieza' },
        motor: lee('Costo de la propuesta.'),
        ayuda: 'Del tramo o rollo completo, no del metro (el precio por metro se calcula). En un aspersor es el de UNA pieza.',
    },
    {
        clave: 'rugosidad_mm', label: 'Rugosidad absoluta (mm)', tipo: 'numero', unidad: 'mm', magnitud: 'diametro', motor: noLee,
        ayuda: 'Referencia de la ficha: PVC y polietileno ≈ 0.0015. El cálculo no la lee.',
    },
    // ── Solo EMISORES (gotero / aspersor): lo que el cálculo lee de ellos ──
    //
    // Estos no existían en el formulario: los emisores se cargaban solo por script o migración, y un
    // aspersor dado de alta aquí nacía sin caudal, sin alcance y sin presión, o sea inservible para el
    // dimensionador sin que nada lo dijera.
    {
        clave: 'caudal_lph', label: 'Caudal por aspersor (l/h)',
        tipo: 'numero', unidad: 'l/h', magnitud: 'caudal',
        motor: lee('Agua que entrega UN aspersor a su presión de operación.', { aplica: ['aspersor'], noAplica: 'En cinta de goteo el cálculo usa un valor propio, no este.' }),
        ayuda: 'Litros por hora de UN aspersor a su presión de operación. La cinta de goteo no lo usa: el cálculo le pone un valor propio.',
    },
    {
        clave: 'alcance_m', label: 'Alcance del chorro de aspersores (m)',
        tipo: 'numero', unidad: 'm', magnitud: 'largo',
        motor: lee('Fija la separación entre aspersores y cuántos caben.', {
            aplica: ['aspersor'], indispensable: 'condicion', cuando: 'en aspersor', indispensableEn: ['aspersor'], exigir: true,
            noAplica: 'Solo los aspersores lo usan.',
        }),
        ayuda: 'Radio mojado a la presión de operación, de la ficha. Es lo que se dibuja en el mapa. Cinta de goteo: 0.',
    },
    {
        clave: 'presion_operacion_m', label: 'Presión de operación de emisores (m.c.a.)',
        tipo: 'numero', unidad: 'm.c.a.', base: 'mca', magnitud: 'presion',
        motor: lee('Es la presión de diseño: entra en la carga total que debe vencer la bomba.', {
            aplica: ['aspersor', 'cinta_goteo'], noAplica: 'Solo los emisores (aspersor y cinta de goteo) la usan.',
            indispensable: 'condicion', cuando: 'en aspersor y cinta de goteo', indispensableEn: ['aspersor', 'cinta_goteo'], exigir: true,
        }),
        ayuda: 'Indispensable en aspersor y cinta de goteo activos: es la presión que fija la bomba. De la ficha: '
            + 'con un rango (30-90 psi) el mínimo; con "nominal", esa. Sin ella el producto no se propone.',
    },
    {
        clave: 'traslape', label: 'Traslape de aspersores (0.3 a 1)',
        tipo: 'numero', unidad: 'de 0.3 a 1', min: 0.3, max: 1,
        motor: lee('Fracción del diámetro mojado que se usa como separación entre aspersores.', { aplica: ['aspersor'], noAplica: 'Solo los aspersores lo usan.' }),
        ayuda: 'Fracción del diámetro mojado que se usa como separación entre aspersores, de 0.3 a 1. Sin valor, manda el parámetro del escenario.',
    },
    // La tabla entera de la ficha de un aspersor. Los de arriba siguen siendo el punto con el que se calcula
    // SIEMPRE (el bajo); esta tabla solo alimenta la alternativa a más presión (tarjeta "Otra forma
    // de regar"). Ver backend/app/calculos/tuberia.py::al_punto_alto.
    {
        clave: 'curva_operacion', label: 'Tabla de la ficha de aspersores (presión, alcance, caudal)',
        tipo: 'tabla',
        columnas: [
            { clave: 'presion_m', label: 'Presión (m.c.a.)' },
            { clave: 'alcance_m', label: 'Alcance (m)' },
            { clave: 'caudal_lph', label: 'Caudal (L/h)' },
        ],
        ayuda: 'Una fila por presión de la ficha. 1 psi = 0.7031 m. La de más presión es la que usa la alternativa "a más presión"; sin tabla, el aspersor no tiene alternativa.',
    },
    {
        clave: 'solo_alternativa',
        label: 'Solo para la alternativa a más presión (no entra en la propuesta de siempre)',
        tipo: 'toggle',
    },
    {
        clave: 'pesado',
        label: 'Aspersor pesado (cañón): solo entra en "¿Quieres regar más fuerte?"',
        tipo: 'toggle',
    },
    { clave: 'riesgo_stock', label: 'Riesgo de acabarse', tipo: 'toggle' },
    { clave: 'activo', label: 'Activo (disponible para el dimensionador)', tipo: 'toggle' },
    { clave: 'ficha_tecnica_url', label: 'Ficha técnica (PDF del fabricante)', tipo: 'texto' },
    { clave: 'specs_fuente', label: 'Fuente de las especificaciones', tipo: 'texto' },
    { clave: 'garantia_anios', label: 'Garantía (años)', tipo: 'numero', unidad: 'años' },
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
// Auditado campo por campo contra app/calculos/ (motor real): `nombre_cientifico`,
// `profundidad_raiz_m` y `ciclo_dias` NUNCA se leen ahí — solo vivían en el
// modelo, el schema de validación y esta lista del admin. Se quitan del
// formulario, no de la base (los datos que ya tenga alguien no se pierden,
// simplemente no se piden ni se muestran más aquí, para no fingir que
// afectan el dimensionamiento cuando no hacen nada). Reportado tal cual:
// "no tiene caso mantener algo que no se usa".
const CAMPOS_CULTIVO = [
    // Ya NO es de texto libre: el backend la genera del nombre y descarta
    // cualquier valor que llegue del cliente (app/parcelas/routes.py::
    // _clave_de) — esto es solo la VISTA PREVIA de lo que va a quedar, no
    // el dato real. Reportado tal cual: "la clave interna se genera sola
    // por lo tanto debe estar disable y si se intenta bypasear aun así se
    // valida y entra bien en el backend como dicta el nombre".
    { clave: 'clave', label: 'Clave interna (se genera del nombre)', tipo: 'derivado', derivarDe: 'nombre' },
    { clave: 'nombre', label: 'Nombre', tipo: 'texto', requerido: true },
    { clave: 'kc_medio', label: 'Kc medio (el que usa el dimensionamiento)', tipo: 'numero' },
    {
        clave: 'kc_inicial', label: 'Kc inicial (arranque del ciclo)', tipo: 'numero',
        ayuda: 'Solo se usa si las 4 etapas de abajo están completas Y la parcela tiene fecha de siembra. Si falta una, el motor cae al Kc medio de arriba sin avisar.',
    },
    {
        clave: 'kc_final', label: 'Kc final (maduración)', tipo: 'numero',
        ayuda: 'Mismo requisito que Kc inicial: las 4 etapas completas, si no, no se usa.',
    },
    // Las cuatro etapas de FAO-56. Con ellas y la fecha de siembra de la
    // parcela, el Kc deja de ser el medio los doce meses y sigue la curva
    // del cultivo — que es la diferencia entre regar de junio a octubre y
    // regar todo el año un maíz que no está sembrado. TODO O NADA: si
    // falta una sola de las cuatro, engine.py cae al Kc medio plano sin
    // ningún aviso — de ahí el `ayuda` en cada una. Reportado: "debe
    // avisar cuando se usa, nada silencioso".
    {
        clave: 'dias_inicial', label: 'Etapa inicial (días)', tipo: 'numero',
        ayuda: 'Las 4 etapas (inicial/desarrollo/media/final) son TODO O NADA: si falta una, no hay curva Kc, se usa el Kc medio los 12 meses sin aviso.',
    },
    {
        clave: 'dias_desarrollo', label: 'Etapa de desarrollo (días)', tipo: 'numero',
        ayuda: 'Parte del mismo grupo de 4: ver Etapa inicial.',
    },
    {
        clave: 'dias_media', label: 'Etapa media (días)', tipo: 'numero',
        ayuda: 'Parte del mismo grupo de 4: ver Etapa inicial.',
    },
    {
        clave: 'dias_final', label: 'Etapa final (días)', tipo: 'numero',
        ayuda: 'Parte del mismo grupo de 4: ver Etapa inicial.',
    },
    { clave: 'descripcion', label: 'Descripción', tipo: 'texto' },
    { clave: 'activo', label: 'Se ofrece al trazar una parcela', tipo: 'toggle' },
];

const CAMPOS_METODO_RIEGO = [
    { clave: 'clave', label: 'Clave interna (sin espacios)', tipo: 'texto', requerido: true },
    { clave: 'nombre', label: 'Nombre', tipo: 'texto', requerido: true },
    { clave: 'aprovechamiento', label: 'Aprovechamiento (fracción de 0 a 1, no porcentaje)', tipo: 'numero' },
    { clave: 'presion_m', label: 'Presión total (m.c.a., suma de las tres de abajo)', tipo: 'numero' },
    // El desglose. La presión del riego es la mitad de la carga dinámica
    // total —pesa más que el pozo— y con un solo número no se podía saber
    // si sobraba en el gotero, en el filtro o en la red.
    { clave: 'presion_emisor_m', label: 'Presión del emisor (m.c.a.)', tipo: 'numero' },
    { clave: 'perdida_filtrado_m', label: 'Pérdida en el filtro (m.c.a.)', tipo: 'numero' },
    { clave: 'perdida_distribucion_m', label: 'Pérdida en la distribución (m.c.a.)', tipo: 'numero' },
    { clave: 'activo', label: 'Se ofrece al trazar una parcela', tipo: 'toggle' },
];

// Editar un parámetro NO toca su identidad: `clave` y `escenario` son las
// que busca el motor (ver backend/app/calculos/parametros.py::cargar), y
// renombrarlas desde aquí lo dejaría cayendo al respaldo en silencio. Por
// eso el formulario de EDICIÓN solo pide lo que sí se discute: el valor y
// de dónde sale.
const CAMPOS_PARAMETRO = [
    { clave: 'valor', label: 'Valor', tipo: 'numero', requerido: true },
    // Varias líneas: las fuentes son frases largas y en una línea se cortaban.
    { clave: 'fuente', label: 'De dónde sale este número', tipo: 'textarea' },
    { clave: 'descripcion', label: 'Descripción', tipo: 'textarea' },
];

// El de ALTA es el único momento en que la identidad (clave/escenario) Y la
// unidad nacen, así que es la única vez que se piden — la unidad decide
// qué rango se valida (una "fracción" va de 0 a 1) y cambiarla después de
// escrito el valor cambiaría el sentido de ese número sin tocarlo.
// `escenario` es un desplegable cerrado a los dos que el motor conoce —
// mismo motivo que la API responde 400 a cualquier otro
// (backend/app/calculos/routes.py::crear_parametro): un texto libre podría
// crear una fila que `cargar()` nunca va a consultar.
// Espejo de las claves que el motor sí lee: las 15 de
// `app/calculos/parametros.py::_RESPALDO` más las tres de la alternativa de
// aspersión (sin respaldo a propósito: sin fila no se ofrece) — cualquier otra clave se guarda
// pero el motor nunca la busca, así que la fila queda inerte sin que nada
// lo avise. Antes esto era texto libre y el propio comentario del backend
// ya advertía el riesgo ("un texto libre podría crear una fila que
// cargar() nunca va a consultar") sin que el formulario lo evitara.
// Reportado tal cual: "no dice para qué es cada valor" / "no estoy seguro
// de si se usan todos los valores". Las descripciones salen de leer
// engine.py/brain.py/contraste.py, no se inventaron.
const CLAVES_PARAMETRO = [
    { valor: 'lluvia_efectiva', label: 'Lluvia efectiva: fracción de la lluvia que sí llega al cultivo' },
    { valor: 'eficiencia_riego', label: 'Eficiencia de riego del escenario (0 = usa la del método de riego)' },
    { valor: 'longitud_tuberia_m', label: 'Longitud de tubería por defecto (m), si la parcela no trae la suya' },
    { valor: 'diametro_tuberia_pulg', label: 'Diámetro de tubería por defecto (pulg), si la parcela no trae el suyo' },
    { valor: 'accesorios_te', label: 'Número de accesorios tipo Te en la conducción, por defecto' },
    { valor: 'perdida_temperatura', label: 'Pérdida del panel por temperatura (fracción)' },
    { valor: 'perdida_espectral', label: 'Pérdida del panel por espectro de luz (fracción)' },
    { valor: 'perdida_suciedad', label: 'Pérdida del panel por suciedad (fracción). Sube en parcela con deshierbe, baja en techo limpio' },
    { valor: 'perdida_ohmica', label: 'Pérdida óhmica del cableado (fracción)' },
    { valor: 'perdida_controlador', label: 'Pérdida en el controlador/inversor (fracción)' },
    { valor: 'eta_bomba', label: 'Eficiencia de la bomba (fracción)' },
    { valor: 'eta_transporte', label: 'Eficiencia de transporte del agua bombeada (fracción)' },
    { valor: 'abatimiento_pozo_m', label: 'Abatimiento del nivel del pozo al bombear (m)' },
    { valor: 'kp_cubeta', label: 'Kp de la cubeta evaporimétrica, para contrastar la ET0 calculada' },
    { valor: 'costo_montaje_por_panel_mxn', label: 'Costo de montaje por panel solar (MXN)' },
    // Cuándo se ofrece "Otra forma de regar" (aspersión a más presión). Los
    // lee backend/app/calculos/desde_parcela.py::motivos_alternativa.
    { valor: 'alternativa_aspersion_turnos', label: 'Aspersión: con MÁS turnos que esto se ofrece regar a más presión' },
    { valor: 'alternativa_aspersion_por_turno', label: 'Aspersión: si la bomba abre esto o MENOS a la vez, se ofrece regar a más presión' },
    { valor: 'alternativa_aspersion_por_ha', label: 'Aspersión: con MÁS aspersores por hectárea que esto se ofrece regar a más presión' },
];

const CAMPOS_PARAMETRO_ALTA = [
    {
        clave: 'clave', label: 'Clave', tipo: 'select', requerido: true,
        placeholder: 'Elige qué parámetro es',
        opciones: CLAVES_PARAMETRO,
    },
    {
        clave: 'escenario', label: 'Escenario', tipo: 'select', requerido: true,
        placeholder: 'Elige el escenario',
        opciones: [
            { valor: 'neutro', label: 'Prudente (el que usa la aplicación)' },
            { valor: 'estudio', label: 'Optimista (los supuestos del estudio de Valladolid)' },
        ],
    },
    { clave: 'unidad', label: 'Unidad (p. ej. "fracción", "m")', tipo: 'texto' },
    ...CAMPOS_PARAMETRO,
];

// recurso -> config completa, para que AdminResumenPage.jsx no tenga que
// armar este mapeo por su cuenta.
// `ambito` reparte los recursos en dos SECCIONES distintas del panel, no en
// dos filtros de la misma. La diferencia es real: el catálogo son PRODUCTOS que
// se compran —una bomba tiene marca, modelo, precio y una tienda donde
// conseguirla— y lo agronómico son PARÁMETROS DEL CÁLCULO: el Kc de un cultivo
// y la eficiencia de un método de riego no se compran en ninguna parte, se
// consultan en la FAO. Tenerlos bajo "Catálogo" hacía pensar que había que
// darles precio y proveedor.
// `titulo` es el de la SECCIÓN (siempre plural: "Bombas", "Accesorios"…) — para
// las pestañas y el paginador. `nuevoTitulo` es aparte y en singular:
// reportado tal cual, "Nuevo Parámetros del cálculo" (y lo mismo le pasaba a
// las demás: "Nuevo Bombas", "Nueva Tuberías"…) porque el panel de alta
// armaba su encabezado pegando "Nuevo " al título de la sección. Aquí cada
// uno lleva ya resuelto el género y el número.
// `tipoProducto` (solo en los 4 recursos de EQUIPO): el singular que
// espera el backend en /api/catalogo/candidatos/... ('bomba'/'panel_solar'/
// 'controlador'/'tuberia' — ver _RECURSOS en catalogo/routes.py). Lo usa
// el botón "Buscar" de cada categoría (busca candidatos NUEVOS solo de
// esa, ver buscarCandidatosDeCategoria en utils/catalogoAdmin.js) — sin
// esto habría que repetir el mapa recurso→tipo_producto en el
// componente, y dos copias son dos copias que se separan.
export const RECURSOS_CATALOGO = {
    bombas: {
        ambito: 'catalogo', titulo: 'Bombas', nuevoTitulo: 'Nueva bomba',
        campos: CAMPOS_BOMBA, tituloItem: (b) => `${b.marca} ${b.modelo}`,
        tipoProducto: 'bomba',
    },
    paneles: {
        ambito: 'catalogo', titulo: 'Paneles solares', nuevoTitulo: 'Nuevo panel solar',
        campos: CAMPOS_PANEL, tituloItem: (p) => `${p.marca} ${p.modelo}`,
        tipoProducto: 'panel_solar',
    },
    controladores: {
        ambito: 'catalogo', titulo: 'Controladores', nuevoTitulo: 'Nuevo controlador',
        campos: CAMPOS_CONTROLADOR, tituloItem: (c) => `${c.marca ?? ''} ${c.modelo}`.trim(),
        tipoProducto: 'controlador',
    },
    tuberias: {
        ambito: 'catalogo',
        tipoProducto: 'tuberia',
        // "Tuberías" se quedaba corto: el mismo recurso guarda manguera,
        // cinta de goteo, aspersores y hasta la estructura de montaje —
        // ver `material` en CAMPOS_TUBERIA/MATERIALES_TUBERIA arriba y el
        // comentario del mismo desajuste en catalogo/models.py::Tuberia.
        // Reportado tal cual: "tuberia no debería llamarse tuberías, quizá
        // accesorios o extras". La clave del recurso ('tuberias', usada en
        // toda la URL del backend y en tests) NO se toca — es una
        // migración aparte y más riesgosa por el número de sitios que la
        // usan; esto es solo la ETIQUETA que se lee en pantalla.
        titulo: 'Accesorios',
        nuevoTitulo: 'Nuevo accesorio',
        campos: CAMPOS_TUBERIA,
        // El diámetro va en el título porque es como se distinguen entre
        // sí: dos tubos de la misma marca y clase solo se diferencian en
        // eso, y el modelo por sí solo no lo dice.
        tituloItem: (t) => `${t.marca ?? ''} ${t.modelo}`.trim(),
        // Filtro server-side por material, para el pill/dropdown de la
        // pestaña Catálogo — ver dónde se consume en AdminResumenPage.jsx.
        // Ningún otro recurso lo necesita: bombas/paneles/controladores no
        // mezclan clases de producto distintas bajo un mismo endpoint.
        filtroMaterial: MATERIALES_TUBERIA,
    },
    cultivos: {
        ambito: 'agronomia', titulo: 'Cultivos y Kc', nuevoTitulo: 'Nuevo cultivo',
        campos: CAMPOS_CULTIVO, tituloItem: (c) => c.nombre,
    },
    'metodos-riego': {
        ambito: 'agronomia',
        titulo: 'Métodos de riego',
        nuevoTitulo: 'Nuevo método de riego',
        campos: CAMPOS_METODO_RIEGO,
        tituloItem: (m) => m.nombre,
    },
    // Los números con los que calcula el motor: lluvia efectiva, pérdidas
    // del panel, eficiencias de bomba y transporte, abatimiento del pozo.
    // Vivían escritos en el código y no se podían corregir sin desplegar.
    // Van aquí y no en "Catálogo" por la misma razón que el Kc: no se
    // compran en ninguna parte, se consultan y se discuten.
    parametros: {
        ambito: 'agronomia',
        titulo: 'Parámetros del cálculo',
        nuevoTitulo: 'Nuevo parámetro del cálculo',
        campos: CAMPOS_PARAMETRO,
        // Solo aquí: el panel de ALTA pide clave/escenario/unidad además de
        // lo que ya pide editar — ver el comentario de CAMPOS_PARAMETRO_ALTA.
        camposAlta: CAMPOS_PARAMETRO_ALTA,
        // El nombre de su ficha (calculos.parametro_ficha) y el escenario como
        // lo dice la app; la clave sigue a la vista en la fila, para quien la
        // necesite. Antes: "abatimiento_pozo_m · estudio".
        tituloItem: (p) => `${p.ficha?.nombre ?? p.clave} (${ETIQUETA_ESCENARIO[p.escenario] ?? p.escenario})`,
    },
};

/** Los recursos de una sección, en el orden en que se declararon. */
export const recursosDe = (ambito) =>
    Object.entries(RECURSOS_CATALOGO).filter(([, r]) => r.ambito === ambito);

/** Primer recurso de una sección: el que se muestra al entrar. */
export const primerRecursoDe = (ambito) => recursosDe(ambito)[0]?.[0];
