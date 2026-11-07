import { CULTIVOS_REALES, OTROS_PROYECTOS } from './reales'
// Datos de la previa. Los del panel técnico son los de la base de desarrollo
// de SIMDES (2026-11-07); los de "Mis parcelas" y "Mi resumen" son de muestra.
// Las sumas se comprueban abajo: un total que no cuadra con sus partes rompe la confianza.

export const MESES = ['dic', 'ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov']
export const ALTAS = {
  parcelas: [0, 0, 0, 0, 0, 0, 0, 0, 4, 29, 27, 3],
  proyectos: [0, 0, 0, 0, 0, 0, 0, 0, 2, 9, 6, 0],
}
export const KPIS = { parcelas: 63, proyectos: 17, kwp: 23.3, hectareas: 41.6, inversion: 967731, reportes: 688, hsp: 5.43, usuarios: 19, candidatos: 193 }
export const ESTADOS = [
  { id: 'calculado', label: 'Calculado', valor: 17 },
  { id: 'borrador', label: 'Borrador', valor: 0 },
  { id: 'aprobado', label: 'Aprobado', valor: 0 },
  { id: 'instalado', label: 'Instalado', valor: 0 },
]
export const MUNICIPIOS = [
  { id: 'valladolid', name: 'Valladolid', score: 22 },
  { id: 'progreso', name: 'Progreso', score: 11 },
  { id: 'hunucma', name: 'Hunucmá', score: 11 },
  { id: 'oxkutzcab', name: 'Oxkutzcab', score: 6 },
  { id: 'izamal', name: 'Izamal', score: 3 },
  { id: 'tekax', name: 'Tekax', score: 2 },
  { id: 'otros', name: '8 municipios más', score: 8 },
]
// Sol medio de cada municipio (horas solares pico), para el gauge.
export const SOL = [
  { id: 'region', name: 'Región', hsp: 5.43 },
  { id: 'valladolid', name: 'Valladolid', hsp: 5.61 },
  { id: 'progreso', name: 'Progreso', hsp: 5.78 },
  { id: 'oxkutzcab', name: 'Oxkutzcab', hsp: 5.22 },
]

// Parcelas trazadas por día (muestra), repartidas para que cada mes sume su total de ALTAS.
function porDia() {
  const fin = new Date(2026, 10, 7)
  const dias = []
  for (let i = 181; i >= 0; i--) { const d = new Date(fin); d.setDate(fin.getDate() - i); dias.push({ date: d, count: 0 }) }
  const mesDe = { 7: 4, 8: 29, 9: 27 } // ago, sep, oct (getMonth: 0 es enero)
  for (const [m, total] of Object.entries(mesDe)) {
    const delMes = dias.filter((d) => d.date.getMonth() === +m && d.date.getDay() % 6 !== 0)
    for (let k = 0; k < total; k++) delMes[(k * 7 + k * k) % delMes.length].count++
  }
  const nov = dias.filter((d) => d.date.getMonth() === 10)
  nov[1].count++; nov[3].count++; nov[5].count++
  return dias
}
export const DIAS = porDia()
export const SEMANAS = (() => {
  const cols = []
  let col = null
  for (const d of DIAS) {
    if (!col || d.date.getDay() === 0) { col = { bins: [] }; cols.push(col) }
    col.bins.push({ date: d.date, count: d.count, bin: d.date.getDay() })
  }
  return cols.slice(-26)
})()

// Las parcelas: las cinco primeras traen los NÚMEROS REALES de proyectos
// calculados en la base de desarrollo (reales.js; los nombres de la base son
// de prueba, así que aquí llevan uno neutro por su lugar y cultivo). La de
// Valladolid trae además su dimensionamiento completo (PROYECTO_REAL). La
// última es un borrador sin pozo: sin cálculo, sin números.
const R = OTROS_PROYECTOS
const parcelaReal = (id, nombre, o, extra) => ({ id, nombre, lugar: o.municipio, ha: Math.round(o.area_ha * 100) / 100, cultivo: o.cultivo, estado: 'calculado', kwp: o.kwp, costo: Math.round(o.costo), cdt: o.cdt, deficit: o.deficit, pozo: o.pozo, pasos: 3, ...extra })
export const PARCELAS = [
  parcelaReal('valladolid', 'Milpa de Valladolid', R[0], { real: true, pasos: 3, forma: 'M8 18 L70 8 L92 46 L68 92 L6 84 Z' }),
  parcelaReal('progreso', 'Frijol de Progreso', R[1], { forma: 'M6 30 L58 6 L94 34 L86 90 L22 94 Z' }),
  parcelaReal('tekax', 'Milpa de Tekax', R[5], { pasos: 4, forma: 'M10 22 L80 6 L94 70 L40 94 L6 62 Z' }),
  parcelaReal('temax', 'Calabaza de Temax', R[4], { forma: 'M20 8 L92 24 L78 92 L8 76 Z' }),
  parcelaReal('kinchil', 'Milpa de Kinchil', R[6], { forma: 'M12 10 L90 20 L82 92 L8 80 Z' }),
  { id: 'abuela', nombre: 'Solar de la abuela', lugar: 'Hunucmá', ha: 0.08, cultivo: 'Frijol', estado: 'borrador', kwp: 0, costo: 0, cdt: 0, deficit: 0, pozo: null, pasos: 1, forma: 'M14 14 L86 14 L86 86 L14 86 Z' },
]
export const ESTADO_PARCELA = { calculado: { label: 'Propuesta lista', tono: 'success' }, borrador: { label: 'Borrador', tono: 'warning' } }

export const AVISOS = [
  { id: 'a1', tone: 'warning', title: 'El asistente encontró 12 bombas nuevas', body: 'Revísalas en Candidatos antes de que entren al catálogo.', time: 'hace 2 h', action: 'Revisar' },
  { id: 'a2', tone: 'success', title: 'Tu propuesta de la Milpa de Valladolid está lista', body: '0.45 kWp para 3.65 m³ de agua al día, unos $24,728.', time: 'hace 5 h', action: 'Ver' },
  { id: 'a3', tone: 'info', title: 'Viene la temporada seca', body: 'Limpia los paneles cada 6 semanas de marzo a mayo.', time: 'ayer', action: 'Entendido' },
  { id: 'a4', tone: 'info', title: 'Lucía Pech trazó una parcela en Hunucmá', body: 'Todavía sin pozo ubicado.', time: 'ayer' },
]

console.assert(ALTAS.parcelas.reduce((a, b) => a + b) === KPIS.parcelas, 'altas de parcelas no suman 63')
console.assert(ALTAS.proyectos.reduce((a, b) => a + b) === KPIS.proyectos, 'altas de proyectos no suman 17')
console.assert(MUNICIPIOS.reduce((a, m) => a + m.score, 0) === KPIS.parcelas, 'municipios no suman 63')
console.assert(ESTADOS.reduce((a, e) => a + e.valor, 0) === KPIS.proyectos, 'estados no suman 17')
console.assert(DIAS.filter((d) => d.date.getMonth() === 9).reduce((a, d) => a + d.count, 0) === 27, 'octubre por día no suma 27')

// ── Fase 2 (muestra, con los campos reales de cada sección) ──────────────────
const NOMBRES = ['Lucía Pech', 'Mario Canché', 'Rosa Chi', 'Javier Uc', 'Andrea May', 'Felipe Dzul', 'Carmen Euán', 'Raúl Tun', 'Elena Kú', 'Tomás Poot', 'Silvia Caamal', 'Hugo Cen', 'Marta Ek', 'Pedro Balam', 'Inés Couoh', 'Diego Huchim', 'Laura Noh', 'Óscar Pat', 'Técnico Demo']
const ROLES = ['agricultor', 'agricultor', 'tecnico', 'agricultor', 'agricultor', 'tecnico', 'agricultor', 'agricultor', 'agricultor', 'agricultor', 'admin', 'agricultor', 'agricultor', 'tecnico', 'agricultor', 'agricultor', 'agricultor', 'agricultor', 'tecnico']
const ACCESO = ['hace 3 min', 'hace 1 h', 'hoy, 07:40', 'ayer', 'ayer', 'hace 2 días', 'hace 3 días', 'hace 5 días', 'hace 1 semana', 'hace 1 semana', 'hace 2 semanas', 'hace 3 semanas', 'hace 1 mes', 'hace 1 mes', 'hace 2 meses', 'nunca', 'nunca', 'nunca', 'ahora']
export const USUARIOS = NOMBRES.map((nombre, i) => ({
  id: `u${i + 1}`, nombre, rol: ROLES[i], acceso: ACCESO[i],
  correo: `${nombre.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(' ', '.')}@milpa.mx`,
  municipio: MUNICIPIOS[i % 6].name, activo: ACCESO[i] !== 'nunca', parcelas: [6, 4, 0, 3, 5, 0, 2, 4, 3, 2, 0, 5, 3, 0, 4, 0, 0, 0, 0][i],
}))
export const ROL = { admin: 'Administración', tecnico: 'Técnico', agricultor: 'Agricultor' }

export const CATALOGO = [
  { id: 'b1', tipo: 'bombas', nombre: 'Lorentz PS2-1800 C-SJ5-8', detalle: 'Sumergible, 1.8 kW, 60 m', precio: 38900, tiendas: 3, nuevas: 2 },
  { id: 'b2', tipo: 'bombas', nombre: 'Grundfos SQFlex 5A-7', detalle: 'Sumergible, 1.4 kW, 45 m', precio: 41200, tiendas: 2, nuevas: 0 },
  { id: 'b3', tipo: 'bombas', nombre: 'Shurflo 9300', detalle: 'Sumergible, 120 W, 70 m', precio: 14800, tiendas: 4, nuevas: 1 },
  { id: 'b4', tipo: 'bombas', nombre: 'Evans Solar 3/4 HP', detalle: 'Superficie, 0.55 kW, 25 m', precio: 9650, tiendas: 5, nuevas: 0 },
  { id: 'p1', tipo: 'paneles', nombre: 'Canadian Solar HiKu6 400 W', detalle: 'Monocristalino, 21.2 %', precio: 2890, tiendas: 6, nuevas: 3 },
  { id: 'p2', tipo: 'paneles', nombre: 'JA Solar JAM54 410 W', detalle: 'Monocristalino, 21.0 %', precio: 2750, tiendas: 4, nuevas: 0 },
  { id: 'p3', tipo: 'paneles', nombre: 'Trina Vertex S 405 W', detalle: 'Monocristalino, 21.1 %', precio: 2820, tiendas: 3, nuevas: 1 },
  { id: 'c1', tipo: 'controladores', nombre: 'Lorentz PS2 Controller', detalle: 'MPPT, hasta 2.2 kW', precio: 16400, tiendas: 2, nuevas: 0 },
  { id: 'c2', tipo: 'controladores', nombre: 'Victron SmartSolar 150/35', detalle: 'MPPT, 35 A', precio: 6900, tiendas: 5, nuevas: 1 },
  { id: 'a1', tipo: 'accesorios', nombre: 'Tubo PEAD 1 1/4"', detalle: 'Rollo de 100 m', precio: 2350, tiendas: 7, nuevas: 0 },
  { id: 'a2', tipo: 'accesorios', nombre: 'Cable sumergible 3x10 AWG', detalle: 'Por metro', precio: 64, tiendas: 4, nuevas: 0 },
  { id: 'a3', tipo: 'accesorios', nombre: 'Estructura para 4 paneles', detalle: 'Aluminio, a piso', precio: 3980, tiendas: 3, nuevas: 2 },
]
export const TIPOS_CATALOGO = { bombas: 'Bombas', paneles: 'Paneles solares', controladores: 'Controladores', accesorios: 'Accesorios' }

// Lo que el buscador trajo de las tiendas. `parecido` apunta al producto del
// catálogo con el que se compara (si hay) y `ficha` son los datos que leyó.
export const CANDIDATOS = [
  { id: 'k1', tipo: 'Panel solar', nombre: 'Longi Hi-MO 6 420 W', tienda: 'solartec.mx', visto: 'hace 2 h', precio: 3120, parecido: 'p1', ficha: [['Potencia', '420 W'], ['Eficiencia', '21.5 %'], ['Celdas', 'Monocristalino, 108'], ['Garantía', '25 años']], nota: 'Rinde 5 % más que el panel de referencia por 8 % más de precio.' },
  { id: 'k2', tipo: 'Bomba', nombre: 'Lorentz PS2-4000 C-SJ8-15', tienda: 'riegosdelsureste.com', visto: 'hace 2 h', precio: 61800, parecido: 'b1', ficha: [['Potencia', '4.0 kW'], ['Altura máxima', '150 m'], ['Caudal', '8 m³/h'], ['Tipo', 'Sumergible']], nota: 'Más potente que cualquiera del catálogo: sirve para pozos de más de 60 m.' },
  { id: 'k3', tipo: 'Controlador', nombre: 'EPEver Tracer 4215BN', tienda: 'energiasolarmerida.mx', visto: 'ayer', precio: 3450, parecido: 'c2', ficha: [['Tipo', 'MPPT'], ['Corriente', '40 A'], ['Voltaje FV', 'hasta 150 V'], ['Ficha técnica', 'No la publica la tienda']], nota: 'Sin ficha técnica en la tienda: revisa los datos antes de aprobar.' },
  { id: 'k4', tipo: 'Panel solar', nombre: 'Canadian Solar HiKu6 400 W', tienda: 'mercadolibre.com.mx', visto: 'ayer', precio: 2690, parecido: 'p1', ficha: [['Potencia', '400 W'], ['Eficiencia', '21.2 %'], ['Celdas', 'Monocristalino, 108'], ['Garantía', '25 años']], nota: 'Es el mismo panel del catálogo: se agregaría como una tienda más, 7 % más barata.' },
  { id: 'k5', tipo: 'Accesorio', nombre: 'Tubo PEAD 1 1/2"', tienda: 'tuberiasyucatan.mx', visto: 'hace 3 días', precio: 2890, parecido: 'a1', ficha: [['Diámetro', '1 1/2"'], ['Largo', 'Rollo de 100 m'], ['Presión', '10 kg/cm²']], nota: 'Un diámetro más que el tubo del catálogo, para caudales altos.' },
]

// Los cultivos y su Kc son los REALES de la base (parcelas.cultivo).
export const CULTIVOS = CULTIVOS_REALES

const QUIEN = ['Lucía Pech', 'Técnico Demo', 'Rosa Chi', 'asistente', 'Silvia Caamal']
const QUE = [
  ['info', 'parcelas', 'trazó la parcela «Solar de la abuela» en Hunucmá'],
  ['info', 'proyectos', 'calculó el proyecto de «Milpa del cenote»: 3.2 kWp'],
  ['warn', 'asistente', 'encontró 12 bombas nuevas en 3 tiendas'],
  ['info', 'catalogo', 'cambió el precio de «Shurflo 9300» a $14,800'],
  ['error', 'asistente', 'no pudo leer riegosdelsureste.com (tardó más de 20 s)'],
  ['info', 'usuarios', 'dio de alta a Óscar Pat como agricultor'],
  ['debug', 'sistema', 'respaldo nocturno terminado, 41 MB'],
  ['warn', 'usuarios', '3 intentos fallidos de entrar con raul.tun@milpa.mx'],
  ['info', 'agronomia', 'cambió el Kc medio del frijol de 1.10 a 1.15'],
]
export const BITACORA = Array.from({ length: 40 }, (_, i) => {
  const [level, service, msg] = QUE[(i * 5) % QUE.length]
  return { id: `l${i}`, ts: Date.UTC(2026, 10, 7, 13, 51) - i * 17 * 60000, level, service, message: `${service === 'asistente' || service === 'sistema' ? '' : `${QUIEN[i % QUIEN.length]} `}${msg}`.trim() }
}).reverse()

export const NOTIFICACIONES = [
  ...AVISOS.map((a) => ({ ...a, leida: false })),
  { id: 'n5', tone: 'success', title: 'Rosa Chi aprobó la propuesta de Ejido norte', body: 'Ya puede pasar a instalación.', time: 'hace 2 días', leida: true },
  { id: 'n6', tone: 'info', title: 'Nuevo aviso de CONAGUA para Valladolid', body: 'El nivel del acuífero bajó 0.4 m este año.', time: 'hace 3 días', leida: true },
  { id: 'n7', tone: 'warning', title: 'Huerto Tekax lleva 30 días sin revisión', body: 'Agenda una visita para confirmar el pozo.', time: 'hace 4 días', leida: true },
  { id: 'n8', tone: 'info', title: 'Se actualizó el precio de 4 paneles', body: 'El cálculo ya usa los precios nuevos.', time: 'hace 1 semana', leida: true },
  { id: 'n9', tone: 'success', title: 'Tu cuenta quedó verificada', body: 'Ya puedes calcular propuestas.', time: 'hace 2 semanas', leida: true },
  { id: 'n10', tone: 'info', title: 'Bienvenido a SIMDES', body: 'Empieza marcando tu primera parcela en el mapa.', time: 'hace 1 mes', leida: true },
]

export const SESIONES = [
  { id: 's1', dispositivo: 'Chrome en Linux', lugar: 'Mérida', cuando: 'Esta sesión', actual: true, tipo: 'escritorio' },
  { id: 's2', dispositivo: 'SIMDES en Android', lugar: 'Valladolid', cuando: 'hace 2 h', tipo: 'telefono' },
  { id: 's3', dispositivo: 'Safari en iPad', lugar: 'Mérida', cuando: 'hace 4 días', tipo: 'tableta' },
]

console.assert(USUARIOS.length === KPIS.usuarios, 'usuarios no suman 19')

// Los avisos de la campana, con la forma del centro de avisos de devl.
// Lo que manda el asistente lo firma Hojita (con la cara del momento).
const ASISTENTE = (animo) => ({ name: 'Hojita', hojita: true, animo })
export const AVISOS_CENTRO = [
  { id: 'c1', group: 'Hoy', kind: 'catalogo', actor: ASISTENTE('preocupado'), action: 'encontró', target: '12 bombas nuevas', snippet: 'Están en Candidatos: hasta que las apruebes, el cálculo no las propone.', time: 'hace 2 h', place: 'Candidatos', read: false },
  { id: 'c2', group: 'Hoy', kind: 'propuesta', actor: ASISTENTE('feliz'), action: 'terminó la propuesta de', target: 'Milpa de Valladolid', snippet: '0.45 kWp para 3.65 m³ de agua al día, unos $24,728.', time: 'hace 5 h', place: 'Mis parcelas', read: false },
  { id: 'c3', group: 'Hoy', kind: 'access', actor: { name: 'Óscar Pat', tone: 'amber' }, action: 'pidió entrar como', target: 'técnico', time: 'hace 6 h', place: 'Usuarios', read: false, request: { si: 'Dar acceso', no: 'Rechazar', hecho: 'Acceso de técnico dado' } },
  { id: 'c4', group: 'Ayer', kind: 'clima', actor: ASISTENTE('pensativo'), action: 'avisa que viene', target: 'la temporada seca', snippet: 'Limpia los paneles cada 6 semanas de marzo a mayo.', time: 'ayer, 18:10', read: false },
  { id: 'c5', group: 'Ayer', kind: 'assign', actor: { name: 'Lucía Pech', tone: 'hoja' }, action: 'trazó una parcela en', target: 'Hunucmá', snippet: 'Todavía sin pozo ubicado.', time: 'ayer, 9:42', read: true },
  { id: 'c6', group: 'Esta semana', kind: 'propuesta', actor: { name: 'Rosa Chi', tone: 'sky' }, action: 'aprobó la propuesta de', target: 'Frijol de Progreso', time: 'martes', place: 'Mis parcelas', read: true },
  { id: 'c7', group: 'Esta semana', kind: 'catalogo', actor: ASISTENTE('contento'), action: 'actualizó el precio de', target: '4 paneles', snippet: 'El cálculo ya usa los precios nuevos.', time: 'lunes', read: true },
]
