import { describe, expect, it } from 'vitest'
import { CAMPOS_BOMBA, CAMPOS_PANEL, CAMPOS_CONTROLADOR, CAMPOS_TUBERIA, MATERIALES_TUBERIA, aLaVista, ejemploDe, motorDe, esRequerido, unidadDe, faltantes, vaciasDelCalculo, sigueEstimado, estimadosVigentes, motivoSinEstimar, porInvestigar } from './catalogoCampos'
import { convertir, limpiarUnidad, unidadConGrafia, unidadesDe } from './diccionario'

// Los de ck_tuberia_material (backend/app/catalogo/models.py) y los que escribe extraccion_specs.py.
const DEL_BACKEND = ['pvc', 'pead', 'poliducto', 'manguera', 'cinta_goteo', 'aspersor', 'estructura']
const c = (lista, k) => lista.find((x) => x.clave === k)

describe('material de la tubería', () => {
  it('el select ofrece exactamente los valores del backend, cada uno con su propio nombre', () => {
    expect(MATERIALES_TUBERIA.map((m) => m.valor).sort()).toEqual([...DEL_BACKEND].sort())
    expect(new Set(MATERIALES_TUBERIA.map((m) => m.label)).size).toBe(DEL_BACKEND.length)
    expect(MATERIALES_TUBERIA.find((m) => m.valor === 'cinta_goteo').label).toBe('Cinta o manguera de goteo')
  })
  it('el campo del formulario usa esa misma lista', () => {
    expect(CAMPOS_TUBERIA.find((x) => x.clave === 'material').opciones).toBe(MATERIALES_TUBERIA)
  })
})

describe('lo que el cálculo hace con cada campo', () => {
  it('lo que el motor no lee lo dice y no es indispensable', () => {
    for (const [l, k] of [[CAMPOS_BOMBA, 'potencia_hp'], [CAMPOS_BOMBA, 'alimentacion'], [CAMPOS_PANEL, 'eficiencia_pct'], [CAMPOS_CONTROLADOR, 'potencia_max_w'], [CAMPOS_TUBERIA, 'rugosidad_mm']]) {
      expect(motorDe(c(l, k)).usa).toBe(false)
      expect(motorDe(c(l, k)).indispensable).toBe(false)
    }
  })
  it('potencia del panel es indispensable', () => {
    expect(motorDe(c(CAMPOS_PANEL, 'potencia_w')).indispensable).toBe(true)
  })
  it('el diámetro interior es indispensable solo en conducción', () => {
    const d = c(CAMPOS_TUBERIA, 'diametro_interior_mm')
    expect(motorDe(d, { material: 'pvc' }).indispensable).toBe(true)
    expect(motorDe(d, { material: 'aspersor' }).indispensable).toBe(false)
    expect(motorDe(d, {}).pendiente).toBe(true)
  })
  it('alcance y presión de operación se exigen en aspersor (y la presión también en cinta), no en PVC', () => {
    const a = c(CAMPOS_TUBERIA, 'alcance_m'), p = c(CAMPOS_TUBERIA, 'presion_operacion_m')
    expect(esRequerido(a, { material: 'aspersor' })).toBe(true)
    expect(esRequerido(a, { material: 'pvc' })).toBe(false)
    expect(esRequerido(p, { material: 'cinta_goteo' })).toBe(true)
    expect(esRequerido(p, { material: 'pvc' })).toBe(false)
  })
  it('el caudal en l/h no cuenta para la cinta y el precio dice por pieza en aspersor', () => {
    expect(motorDe(c(CAMPOS_TUBERIA, 'caudal_lph'), { material: 'cinta_goteo' }).usa).toBe(false)
    expect(unidadDe(c(CAMPOS_TUBERIA, 'precio_mxn'), { material: 'aspersor' })).toBe('MXN por pieza')
    expect(unidadDe(c(CAMPOS_TUBERIA, 'precio_mxn'), { material: 'pvc' })).toBe('MXN por tramo')
  })
  it('el traslape va de 0.3 a 1 y la profundidad se exige en bomba de superficie', () => {
    expect(c(CAMPOS_TUBERIA, 'traslape')).toMatchObject({ min: 0.3, max: 1 })
    expect(esRequerido(c(CAMPOS_BOMBA, 'profundidad_max_m'), { tipo_bomba: 'superficie' })).toBe(true)
    expect(esRequerido(c(CAMPOS_BOMBA, 'profundidad_max_m'), { tipo_bomba: 'sumergible' })).toBe(false)
  })
  it('todo campo con magnitud tiene unidad', () => {
    for (const l of [CAMPOS_BOMBA, CAMPOS_PANEL, CAMPOS_CONTROLADOR, CAMPOS_TUBERIA]) for (const x of l) if (x.magnitud) expect(x.unidad).toBeTruthy()
  })
})

describe('conversión de unidades', () => {
  const dic = { magnitudes: { caudal: { canonica: 'm3/h', nombre: 'Caudal', unidades: [
    { factor: 1, grafias: ['m3/h'] }, { factor: 3.6, grafias: ['l/s', 'lps'] }, { factor: 0.001, grafias: ['l/h'] }] } } }
  it('3 l/s son 10.8 m³/h y 3 m³/h son 3000 l/h', () => {
    const us = unidadesDe(dic, 'caudal')
    expect(convertir(3, unidadConGrafia(us, 'l/s'), unidadConGrafia(us, limpiarUnidad('m³/h')))).toBe(10.8)
    expect(convertir(3, unidadConGrafia(us, 'm3/h'), unidadConGrafia(us, 'l/h'))).toBe(3000)
  })
  it('sin diccionario no hay unidades', () => expect(unidadesDe(null, 'caudal')).toEqual([]))
})

describe('aLaVista', () => {
  const campo = (k) => CAMPOS_TUBERIA.find((c) => c.clave === k)
  it('un aspersor enseña alcance y presión, y manda la presión máxima a datos adicionales', () => {
    const v = { material: 'aspersor' }
    expect(aLaVista(campo('alcance_m'), v)).toBe(true)
    expect(aLaVista(campo('presion_operacion_m'), v)).toBe(true)
    expect(aLaVista(campo('caudal_lph'), v)).toBe(true)
    expect(aLaVista(campo('presion_max_kg_cm2'), v)).toBe(false)
  })
  it('un tubo de PVC no enseña los datos del aspersor', () => {
    expect(aLaVista(campo('alcance_m'), { material: 'pvc' })).toBe(false)
    expect(aLaVista(campo('diametro_interior_mm'), { material: 'pvc' })).toBe(true)
  })
})

describe('ejemploDe', () => {
  it('todo campo numérico o de texto de los equipos trae un ejemplo de cómo llenarlo', () => {
    const sinEjemplo = [...CAMPOS_BOMBA, ...CAMPOS_PANEL, ...CAMPOS_CONTROLADOR, ...CAMPOS_TUBERIA]
      .filter((x) => ['numero', 'texto', 'textarea'].includes(x.tipo) && !ejemploDe(x)).map((x) => x.clave)
    expect(sinEjemplo).toEqual([])
  })
})

describe('datos estimados', () => {
  const est = { metodo: 'mediana de 4 bombas', n: 4 }
  it('faltantes son los requeridos vacíos, y vaciasDelCalculo suma lo que el cálculo lee', () => {
    const v = { clave: 'a', marca: 'M', modelo: '', alimentacion: '', tipo_motor: 'AC', tipo_bomba: 'sumergible' }
    expect(faltantes(CAMPOS_BOMBA, v).sort()).toEqual(['alimentacion', 'modelo'])
    const vac = vaciasDelCalculo(CAMPOS_BOMBA, v)
    expect(vac).toContain('carga_max_m')
    expect(vac).not.toContain('tipo_bomba')
  })
  it('un estimado sigue vigente solo mientras el valor no cambie', () => {
    const v = { carga_max_m: '45,5', caudal_max_m3h: '9', estimados: { carga_max_m: { ...est, valor: 45.5 }, caudal_max_m3h: { ...est, valor: 3 } } }
    expect(sigueEstimado(v, 'carga_max_m')).toBe(true)
    expect(sigueEstimado(v, 'caudal_max_m3h')).toBe(false)
    expect(sigueEstimado({ carga_max_m: '', estimados: v.estimados }, 'carga_max_m')).toBe(false)
    expect(Object.keys(estimadosVigentes(v))).toEqual(['carga_max_m'])
    expect(estimadosVigentes({})).toEqual({})
  })
})

describe('lo que no aplica a este material va a «Datos adicionales»', () => {
  const p = c(CAMPOS_TUBERIA, 'presion_operacion_m')
  it('la presión de operación de emisores sale de la vista en PVC y se queda en aspersor y cinta', () => {
    expect(motorDe(p, { material: 'pvc' }).usa).toBe(false)
    expect(aLaVista(p, { material: 'pvc' })).toBe(false)
    expect(aLaVista(p, { material: 'aspersor' })).toBe(true)
    expect(aLaVista(p, { material: 'cinta_goteo' })).toBe(true)
  })
  it('sin material elegido todavía se queda a la vista', () => {
    expect(aLaVista(p, {})).toBe(true)
  })
  it('el asterisco solo sale donde es estrictamente necesario', () => {
    expect(esRequerido(p, { material: 'pvc' })).toBe(false)
    expect(esRequerido(p, { material: 'aspersor' })).toBe(true)
  })
})

describe('motivoSinEstimar', () => {
  it('pocos vecinos dice cuántos hay y cuántos hacen falta', () => {
    const i = { motivo: 'pocos_vecinos', n: 2, minimo: 5 }
    expect(motivoSinEstimar('potencia_w', i)).toBe('Faltan productos parecidos para estimarlo (hay 2 de 5)')
    expect(motivoSinEstimar('potencia_w', i, true)).toBe('faltan muestras 2/5')
  })
  it('falta dato base dice cuál', () => {
    expect(motivoSinEstimar('x', { motivo: 'falta_dato_base', falta: 'la potencia' })).toBe('Para estimarlo hace falta la potencia')
  })
  it('no se estima: sale de la ficha', () => {
    expect(motivoSinEstimar('x', { motivo: 'no_se_estima' })).toBe('Se toma de la ficha, no se estima')
  })
  it('sin motivo conocido (backend viejo) no truena', () => {
    expect(motivoSinEstimar('x', undefined)).toBe('Sin base para estimarlo')
  })
  it('el precio vacío tiene su propio aviso', () => {
    expect(motivoSinEstimar('precio_mxn', { motivo: 'no_se_estima' })).toBe('No encontramos el precio. Cumple lo demás que pide el cálculo; queda por investigar.')
  })
})

describe('porInvestigar', () => {
  const base = { material: 'pvc', modelo: 'Tubo', diametro_interior_mm: '50', longitud_tramo_m: '6' }
  it('con lo indispensable completo lista lo que el cálculo usa y falta, con su para qué', () => {
    const r = porInvestigar(CAMPOS_TUBERIA, base)
    expect(r.map((x) => x.clave)).toEqual(['precio_mxn'])
    expect(r[0].para).toBe('Costo de la propuesta.')
  })
  it('si falta algo indispensable, no avisa', () => {
    expect(porInvestigar(CAMPOS_TUBERIA, { ...base, diametro_interior_mm: '' })).toBeNull()
  })
  it('sin material elegido no se sabe qué es indispensable, no avisa', () => {
    expect(porInvestigar(CAMPOS_TUBERIA, { modelo: 'x' })).toBeNull()
  })
})

describe('porInvestigar en bombas', () => {
  it('una sumergible con carga no pide la profundidad (solo es respaldo de la carga)', () => {
    const v = { clave: 'x', marca: 'A', modelo: 'B', alimentacion: '24 VDC', tipo_motor: 'CD', tipo_bomba: 'sumergible', carga_max_m: '80', caudal_max_m3h: '10', fv_min_kwp: '2', fv_max_kwp: '3', precio_mxn: '1' }
    const r = porInvestigar(CAMPOS_BOMBA, v) ?? []
    expect(r.map((x) => x.clave)).not.toContain('profundidad_max_m')
  })
})
