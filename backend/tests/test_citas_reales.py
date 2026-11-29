"""Acierto del bot contra citas REALES verificadas: la frase literal de una ficha o tienda y su valor correcto.

`tests/fixtures/citas_reales.jsonl`: {tipo, campo, valor, cita, clase}. `clase`:
  · directa: la cita trae etiqueta y valor; cuenta para el umbral global y por campo;
  · tabla: una fila de tabla sin encabezado («SQF 1.2-3 1295* 74 Rp 1 1/4») o una columna señalada («columna 590»):
    se mide aparte y NO cuenta para el umbral;
  · no_spec: dato que no sale de un valor leído (la marca): se ignora.
El umbral global y el de cada campo solo suben."""
import json
import re
from collections import defaultdict
from pathlib import Path

import pytest

from app.scraping.extraccion_specs import extraer_specs

_CITAS = [json.loads(linea) for linea in (Path(__file__).parent / "fixtures" / "citas_reales.jsonl")
          .read_text(encoding="utf-8").splitlines() if linea.strip()]
_TIPOS = {"panel": "panel_solar"}

UMBRAL_GLOBAL = 0.90
# Piso por campo (tipo, campo): lo que ya se logra; no puede bajar.
UMBRAL_CAMPO: dict[tuple[str, str], float] = {
    ("bomba", "diametro_descarga_pulg"): 1.00,
    ("bomba", "fv_max_kwp"): 1.00,
    ("bomba", "fv_min_kwp"): 1.00,
    ("bomba", "potencia_hp"): 1.00,
    ("bomba", "profundidad_max_m"): 1.00,
    ("bomba", "tipo_bomba"): 1.00,
    ("controlador", "corriente_max_a"): 1.00,
    ("controlador", "eficiencia_pct"): 1.00,
    ("controlador", "proteccion_ip"): 1.00,
    ("controlador", "voltaje_entrada_v"): 0.92,
    ("controlador", "voltaje_salida_v"): 0.66,
    ("panel_solar", "ancho_mm"): 1.00,
    ("panel_solar", "coef_temp_pmax_pct"): 1.00,
    ("panel_solar", "corriente_mpp_a"): 1.00,
    ("panel_solar", "corriente_sc_a"): 1.00,
    ("panel_solar", "eficiencia_pct"): 0.50,
    ("panel_solar", "espesor_mm"): 1.00,
    ("panel_solar", "largo_mm"): 1.00,
    ("panel_solar", "num_celdas"): 1.00,
    ("panel_solar", "peso_kg"): 0.92,
    ("panel_solar", "tipo_celda"): 1.00,
    ("panel_solar", "voltaje_mpp_v"): 1.00,
    ("panel_solar", "voltaje_oc_v"): 1.00,
}


def _numeros(texto) -> list[float]:
    return [float(n.replace(",", ".")) for n in re.findall(r"\d+(?:[.,]\d+)?", str(texto))]


def _acierta(esperado, obtenido) -> bool:
    if obtenido is None:
        return False
    if isinstance(esperado, (int, float)) and isinstance(obtenido, (int, float)):
        return abs(esperado - obtenido) <= max(0.02 * abs(esperado), 0.011)
    if isinstance(esperado, str) and re.search(r"\d", esperado) and re.search(r"\d", str(obtenido)):
        # «420–720 VDC» y «420-720 V» son el mismo rango; «30–300 VDC / 90–240 VAC» se acierta con su primer rango
        e, o = _numeros(esperado), _numeros(obtenido)
        return e[:len(o)] == o and len(o) > 0
    return str(esperado).strip().lower() == str(obtenido).strip().lower()


def _medir(clase_pedida: str):
    total, bien, fallos = defaultdict(int), defaultdict(int), []
    for c in _CITAS:
        if c["clase"] != clase_pedida:
            continue
        tipo = _TIPOS.get(c["tipo"], c["tipo"])
        obtenido = extraer_specs(c["cita"], tipo).get(c["campo"])
        k = (tipo, c["campo"])
        total[k] += 1
        if _acierta(c["valor"], obtenido):
            bien[k] += 1
        else:
            fallos.append((k, c["valor"], obtenido, c["cita"][:120]))
    return total, bien, fallos


def _informe(total, bien):
    return "\n".join(f"  {k[0]}.{k[1]}: {bien[k]}/{total[k]}" for k in sorted(total))


def test_acierto_global_y_por_campo_de_las_citas_directas():
    total, bien, fallos = _medir("directa")
    global_ = sum(bien.values()) / sum(total.values())
    detalle = (f"\nacierto {sum(bien.values())}/{sum(total.values())} = {global_:.1%}\n" + _informe(total, bien)
               + "\nfallos:\n" + "\n".join(map(str, fallos)))
    assert global_ >= UMBRAL_GLOBAL, detalle
    for k, piso in UMBRAL_CAMPO.items():
        if total.get(k):
            assert bien[k] / total[k] >= piso, f"{k}: {bien[k]}/{total[k]}" + detalle


def test_sin_falsos_positivos_en_la_clase_directa():
    """Lo que el bot devuelve de una cita es lo esperado o nada: un valor DISTINTO del correcto es peor que no leerlo."""
    _total, _bien, fallos = _medir("directa")
    equivocados = [f for f in fallos if f[2] is not None]
    assert len(equivocados) <= 3, "\n".join(map(str, equivocados))


def test_las_citas_de_tabla_se_miden_aparte(capsys):
    total, bien, _fallos = _medir("tabla")
    with capsys.disabled():
        print(f"\ncitas de tabla (no cuentan): {sum(bien.values())}/{sum(total.values())}\n" + _informe(total, bien))
    assert total


# ── Casos que reportó el usuario ─────────────────────────────────────────

def _s(texto, tipo):
    return extraer_specs(texto, tipo)


def test_duo_rango_de_operacion_altura_maxima_y_descarga():
    s = _s('Rango operación Q 23÷92 L/m H 26÷8 (m) Altura máxima 28m … Succión / Descarga 1" x 1" Bomba centrífuga', "bomba")
    assert s["caudal_max_m3h"] == pytest.approx(5.52, abs=0.01)   # el máximo del rango Q; «L/m» es l/min
    assert s["carga_max_m"] == 28 and s["diametro_descarga_pulg"] == 1 and s["tipo_bomba"] == "superficie"
    assert _s("Bomba centífuga de 1 HP", "bomba")["tipo_bomba"] == "superficie"
    assert "tipo_bomba" not in _s("Bomba de agua 1 HP", "bomba")
    assert _s("Bomba centrífuga sumergible 4 pulgadas", "bomba")["tipo_bomba"] == "sumergible"


def test_triton_valor_antes_de_la_etiqueta():
    assert _s("Tritón: capaz de bombear hasta 20 m3/h de caudal máximo", "bomba")["caudal_max_m3h"] == 20


@pytest.mark.parametrize("texto,campo,esperado", [
    ("Elevación máxima: 45 m", "carga_max_m", 45), ("Maximum lift 230 ft", "carga_max_m", 70.1),
    ("Columna de agua máxima 25 m", "carga_max_m", 25), ("Altura máxima: 60 m", "carga_max_m", 60),
    ("Altura de aspiración: Hasta 8 metros", "profundidad_max_m", 8),
    ("Sumergible 13 metros máximo", "profundidad_max_m", 13),
])
def test_carga_y_profundidad_con_las_palabras_del_usuario(texto, campo, esperado):
    assert _s(texto, "bomba")[campo] == pytest.approx(esperado, abs=0.1)


@pytest.mark.parametrize("texto,esperado", [
    ("Conexión de impulsión: Rp 1 1/4", 1.25), ('Salida G2"', 2), ('Entrada 1” Female, salida 1” Female', 1),
    ("Puerto de salida: media pulgada", 0.5), ("Salida de ½ pulgada", 0.5),
    ("Conector dentado de 12.7 mm (½ pulgada)", 0.5), ("succión y descarga de 1x1 pulgada", 1),
])
def test_diametro_de_descarga_con_roscas_y_fracciones(texto, esperado):
    assert _s(texto, "bomba")["diametro_descarga_pulg"] == esperado


@pytest.mark.parametrize("texto,minimo,maximo", [
    ("Se recomienda 1 panel solar de 200W", 0.2, 0.2),
    ("Números de paneles: 5. Modelo de panel sugerido: P40V-555W-UL", 2.775, 2.775),
    ("Potencia de entrada: 1700-5100 W; panel solar", 1.7, 5.1),
    ("Funciona con un panel de 130W o superior. Recomienda 1 panel solar de 200W", 0.13, 0.2),
])
def test_potencia_fv_con_las_frases_del_usuario(texto, minimo, maximo):
    s = _s(texto, "bomba")
    assert (s["fv_min_kwp"], s["fv_max_kwp"]) == (minimo, maximo)


def test_potencia_de_entrada_de_una_bomba_sin_paneles_no_es_potencia_fv():
    s = _s("Bomba centrífuga. Potencia de entrada: 1100 W", "bomba")
    assert "fv_min_kwp" not in s and "fv_max_kwp" not in s


@pytest.mark.parametrize("texto,esperado", [
    ("Voltaje de alimentación CD: 420-720 V", "420-720"), ("Recommended MPP voltage (V) 100-400", "100-400"),
    ("Rated voltage DC: 30-300 V", "30-300"),
])
def test_voltaje_de_entrada_del_controlador(texto, esperado):
    assert _s(texto, "controlador")["voltaje_entrada_v"].replace(" ", "").startswith(esperado)


@pytest.mark.parametrize("texto,esperado", [
    ("Voltaje de salida a la bomba: 440 V", "440 VAC"), ("Output voltage 220 VAC", "220 VAC"),
    ("Voltaje de salida: 230 V", "230 VAC"),
])
def test_voltaje_de_salida_del_controlador(texto, esperado):
    assert _s(texto, "controlador")["voltaje_salida_v"] == esperado
