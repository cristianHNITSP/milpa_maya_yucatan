import ast, json
import os
S = os.path.dirname(os.path.abspath(__file__)) + '/'
OUT = S + '../../src/simdes/reales.js'
pr = json.load(open(S + 'proyecto.json'))
re_ = json.load(open(S + 'real.json'))
ca = json.load(open(S + 'catalogo-real.json'))

p = pr['proyecto']; par = pr['parcela']; cul = par['cultivo']
proyecto = {
    'id': p['id'], 'municipio': par['municipio'], 'cultivo': cul['nombre'], 'textura': par['textura'],
    'area_m2': float(par['area_m2']), 'area_ha': float(p['area_ha']), 'criterio': par['criterio_riego'],
    'metodo': p['metodo_demanda'], 'escenario': p['escenario'],
    'pozo_m': float(p['profundidad_pozo_m']), 'origen_pozo': p['origen_profundidad'],
    'cdt_m': float(p['cdt_m']), 'deficit_m3_dia': float(p['deficit_m3_dia']),
    'potencia_hidraulica_w': float(p['potencia_hidraulica_w']), 'potencia_fv_kwp': float(p['potencia_fv_kwp']),
    'hsp': float(p['hsp_promedio']), 'precipitacion_mm': float(p['precipitacion_mm_promedio']),
    'costo_total': float(p['costo_total_mxn']), 'sigma': float(p['costo_estimado']['sigma_mxn']),
    'costos': {k: v for k, v in p['costos'].items() if k != 'total_mxn'},
    'materiales': p['materiales'], 'requisitos': p['requisitos'],
    'meses': [{'mes': m['mes'], 'eto': float(m['eto_mm_dia']), 'deficit_m3': float(m['deficit_hidrico_m3']),
               'requerida_kwh': float(m['energia_requerida_kwh']), 'disponible_kwh': float(m['energia_disponible_kwh']),
               'irradiancia': float(m['irradiancia_kwh_m2'])} for m in pr['meses']],
    'geojson': par['geojson']['coordinates'][0],
}
cultivos = [{'id': c['nombre'].split(' ')[0].lower().replace('í', 'i'), 'nombre': c['nombre'], 'kc_ini': float(c['kc_ini']), 'kc': float(c['kc_med']),
             'kc_fin': float(c['kc_fin']), 'ciclo': c['ciclo'], 'etapas': c['d'], 'raiz': float(c['raiz'])} for c in re_['cultivos']]
# Otros proyectos reales: los números de la base, con nombres neutros (los de la
# base de desarrollo son de prueba).
otros = [{'municipio': o['municipio'], 'cultivo': o['cultivo'], 'area_ha': float(o['area_ha']), 'kwp': float(o['potencia_fv_kwp']),
          'costo': float(o['costo_total_mxn']), 'deficit': float(o['deficit_m3_dia']), 'cdt': float(o['cdt_m']), 'pozo': float(o['profundidad_pozo_m'])} for o in re_['otros']]

clave = {'b': 'bomba', 'p': 'panel_solar', 'c': 'controlador'}
tiendas = {t['k']: t['n'] for t in (ca['tiendas'] or [])}
catalogo = []
for k in ('bombas', 'paneles', 'controladores'):
    for x in ca[k] or []:
        n = tiendas.get(clave[x['id'][0]] + x['id'][1:], 0)
        catalogo.append({'id': x['id'], 'tipo': k, 'nombre': ' '.join(x['nombre'].split())[:60], 'detalle': x['detalle'], 'precio': round(float(x['precio']), 2), 'tiendas': n, 'riesgo': bool(x['riesgo'])})

def specs(s):
    if not s: return {}
    try: return ast.literal_eval(s) if isinstance(s, str) else s
    except Exception: return {}
candidatos = []
for c in ca['candidatos']:
    candidatos.append({'id': c['id'], 'tipo': c['tipo_producto'], 'relacionado': c['producto_relacionado_id'], 'marca': c['marca'],
                       'modelo': ' '.join((c['modelo'] or c['titulo_pagina'] or '').split()), 'titulo': c['titulo_pagina'], 'tienda': c['tienda'],
                       'precio': float(c['precio_mxn']), 'peninsula': bool(c['en_peninsula']), 'rural': bool(c['envia_zona_rural']),
                       'reingresado': bool(c['reingresado']), 'enlace_activo': c['enlace_activo'] is not False,
                       'descuento': float(c['descuento_pct']) if c['descuento_pct'] else None, 'consulta': c['consulta_busqueda'],
                       'encontrado': c['encontrado_en'][:10], 'actualizado': c['actualizado_en'][:10], 'specs': specs(c['specs_detectadas']), 'url': c['url']})

js = ['// Datos REALES de la base de desarrollo de SIMDES (simdes-db, consultada en solo lectura el 2026-11-07).',
      '// Generado por herramientas/datos-reales/generar-reales.py: no editar a mano.',
      'export const PROYECTO_REAL = ' + json.dumps(proyecto, ensure_ascii=False),
      'export const CULTIVOS_REALES = ' + json.dumps(cultivos, ensure_ascii=False),
      'export const OTROS_PROYECTOS = ' + json.dumps(otros, ensure_ascii=False),
      'export const CATALOGO_REAL = ' + json.dumps(catalogo, ensure_ascii=False),
      'export const CANDIDATOS_REALES = ' + json.dumps(candidatos, ensure_ascii=False),
      'export const PENDIENTES = ' + json.dumps({'total': ca['pendientes'], 'porTipo': ca['por_tipo']}, ensure_ascii=False), '']
open(OUT, 'w').write('\n'.join(js))
print(len(catalogo), len(candidatos), len(cultivos), len(otros), proyecto['costos'])
