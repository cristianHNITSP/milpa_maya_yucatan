// Las familias de «lo que ves» (la lente del mapa): cuáles capas junta cada una y cómo se enciende o se apaga.
//   npx vitest run src/mapa/familias.test.js
import { describe, expect, it } from 'vitest'
import { FAMILIAS, alternarDato, alternarFamilia, angulosEnAnillo, conicoDe, estadoFamilia, numeroDeDato, teselaEn } from './familias'

// Un espejo mínimo de GRUPOS (estilo.js): solo lo que las reglas leen.
const GRUPOS = [
  { id: 'parcelas' }, { id: 'mecates' }, { id: 'riego' }, { id: 'equipo' },
  { id: 'vegetacion', soloEn: ['ciudad', 'relieve'] }, { id: 'suelo', soloEn: ['ciudad', 'relieve'] },
  { id: 'agua', soloEn: ['relieve'] }, { id: 'relieve', noEn: ['relieve'] }, { id: 'relieve3d' }, { id: 'edificios', soloEn: ['ciudad'] },
  { id: 'rotulos' }, { id: 'negocios' }, { id: 'limites', noEn: ['satelite'] }, { id: 'cielo' },
]
const enBase = (g, base) => (!g.soloEn || g.soloEn.includes(base)) && !g.noEn?.includes(base)
const ctx = { grupos: GRUPOS, enBase }
const TODOS = GRUPOS.map((g) => g.id)
const fam = (id) => FAMILIAS.find((f) => f.id === id)

describe('FAMILIAS', () => {
  it('son cuatro y cada capa de «Qué ver» vive en una sola', () => {
    expect(FAMILIAS.map((f) => f.id)).toEqual(['parcela', 'terreno', 'pueblos', 'clima'])
    const todas = FAMILIAS.flatMap((f) => f.grupos)
    expect(new Set(todas).size).toBe(todas.length)
    expect([...todas].sort()).toEqual([...TODOS].sort())
  })
})

describe('estadoFamilia', () => {
  it('con todo prendido en Satélite, «El terreno» solo cuenta lo que esa base deja ver (el relieve sí)', () => {
    const e = estadoFamilia(fam('terreno'), { capa: 'satelite', grupos: TODOS, datos: [] }, ctx)
    expect(e.aplicables).toEqual(['relieve', 'relieve3d'])
    expect(e.otraBase).toBe(4)
    expect(e.activa).toBe(true)
  })
  it('en Calles aplica vegetación, suelo y edificios; el agua queda para Relieve', () => {
    const e = estadoFamilia(fam('terreno'), { capa: 'ciudad', grupos: TODOS, datos: [] }, ctx)
    expect(e.aplicables).toEqual(['vegetacion', 'suelo', 'relieve', 'relieve3d', 'edificios'])
    expect(e.otraBase).toBe(1)
    expect(e.activa).toBe(true)
  })
  it('a medias no está activa pero sí parcial', () => {
    const e = estadoFamilia(fam('parcela'), { capa: 'satelite', grupos: ['parcelas', 'riego'], datos: [] }, ctx)
    expect(e).toMatchObject({ prendidos: 2, total: 4, activa: false, parcial: true })
  })
  it('«Clima y suelo» está activa si hay un dato pintado o el cielo prendido', () => {
    const v = (grupos, datos) => estadoFamilia(fam('clima'), { capa: 'satelite', grupos, datos }, ctx).activa
    expect(v([], [])).toBe(false)
    expect(v([], ['lluvia'])).toBe(true)
    expect(v(['cielo'], [])).toBe(true)
  })
})

describe('alternarFamilia', () => {
  it('prende lo que falta y deja lo demás como estaba', () => {
    const g = alternarFamilia(fam('parcela'), { capa: 'satelite', grupos: ['rotulos', 'riego'], datos: [] }, ctx)
    expect([...g].sort()).toEqual(['equipo', 'mecates', 'parcelas', 'riego', 'rotulos'])
  })
  it('si ya estaba entera, la apaga sin tocar las otras', () => {
    const g = alternarFamilia(fam('parcela'), { capa: 'satelite', grupos: TODOS, datos: [] }, ctx)
    expect(g).not.toContain('parcelas')
    expect(g).toContain('rotulos')
    expect(g).toContain('vegetacion')
  })
  it('lo que esta base no deja ver ni se prende ni se apaga (en Satélite solo el relieve)', () => {
    const g = alternarFamilia(fam('terreno'), { capa: 'satelite', grupos: ['parcelas'], datos: [] }, ctx)
    expect(g).toEqual(['parcelas', 'relieve', 'relieve3d'])
  })
  it('sin repetidos', () => {
    const g = alternarFamilia(fam('pueblos'), { capa: 'ciudad', grupos: ['rotulos'], datos: [] }, ctx)
    expect(g.filter((x) => x === 'rotulos')).toHaveLength(1)
  })
})

describe('datos del estado', () => {
  it('alternarDato agrega al final y quita sin mover el orden de los demás', () => {
    expect(alternarDato(['et0'], 'ph')).toEqual(['et0', 'ph'])
    expect(alternarDato(['et0', 'ph', 'arena'], 'ph')).toEqual(['et0', 'arena'])
  })
  it('numeroDeDato: el 1 se pinta; 0 si no está elegido', () => {
    expect(numeroDeDato(['ph', 'et0'], 'ph')).toBe(1)
    expect(numeroDeDato(['ph', 'et0'], 'et0')).toBe(2)
    expect(numeroDeDato(['ph'], 'arena')).toBe(0)
  })
  it('conicoDe junta la escala entera en un disco cónico', () => {
    const c = conicoDe(['#aaa', '#bbb', '#ccc'])
    expect(c.startsWith('conic-gradient(')).toBe(true)
    for (const s of ['#aaa', '#bbb', '#ccc']) expect(c).toContain(s)
  })
})

describe('angulosEnAnillo', () => {
  it('reparte parejo desde arriba, en grados horarios', () => {
    expect(angulosEnAnillo(4)).toEqual([0, 90, 180, 270])
    expect(angulosEnAnillo(3, 30)).toEqual([30, 150, 270])
  })
})

describe('teselaEn', () => {
  it('el centro del mundo en z1 cae en la tesela 1,1', () => {
    expect(teselaEn(0.1, -0.1, 1)).toEqual({ z: 1, x: 1, y: 1 })
  })
  it('Mérida en z10 (conocida: 257, 451 aprox)', () => {
    const t = teselaEn(-89.62, 20.97, 10)
    expect(t.z).toBe(10)
    expect(Math.abs(t.x - 257)).toBeLessThanOrEqual(1)
    expect(Math.abs(t.y - 451)).toBeLessThanOrEqual(1)
  })
})
