"""Lee las líneas de las fichas del fabricante (tests/fixtures/fabricantes/*.txt, texto sacado de los PDF de
Amanco Wavin) para comparar, fila por fila, con las tablas de app/scraping/dimensiones_tubo.py."""
import re
from pathlib import Path

CARPETA = Path(__file__).parent / "fixtures" / "fabricantes"
_RANGO = r"(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)"
_CELDA = re.compile(rf"{_RANGO}|-{{3,}}")


def _lineas(nombre):
    # «88.7 - 89 5» es una errata del PDF (la tabla de irrigación de la misma ficha dice 88.7 - 89.5).
    return (CARPETA / nombre).read_text(encoding="utf-8").replace("89 5", "89.5").splitlines()


def _celdas(resto):
    """Cada celda es un rango «a - b» o una raya (sin dato): [(a, b) | None, ...]."""
    return [(float(m.group(1)), float(m.group(2))) if m.group(1) else None for m in _CELDA.finditer(resto)]


def _ancho(nombre, clases, minimo_celdas):
    filas = {}
    for linea in _lineas(nombre):
        m = re.match(r"\s*(\d+)\s+(.*)", linea)
        if not m:
            continue
        celdas = _celdas(m.group(2))
        if len(celdas) != minimo_celdas or celdas[0] is None:
            continue
        for clase, e in zip(clases, celdas[1:]):
            if e:
                filas[(clase, int(m.group(1)))] = (*celdas[0], *e)
    return filas


def pvc_ingles():
    return _ancho("pvc_ingles.txt", ["RD 41", "RD 32.5", "RD 26", "RD 13.5"], 5)


def pvc_metrico():
    return _ancho("pvc_metrico.txt", ["Clase 5", "Clase 7", "Clase 10", "Clase 14"], 5)


def pvc_metrico_irrigacion():
    return _ancho("pvc_metrico_irrigacion.txt", ["Clase 3.5"], 2)


def pvc_irrigacion_ingles():
    """19 a 100 mm: De en rango y pared fija en «Irr» y, donde la hay, en «RD 51»."""
    filas = {}
    for linea in _lineas("pvc_irrigacion_ingles.txt"):
        m = re.match(rf"\s*(\d+)\s+{_RANGO}\s+(\d+\.\d+)\s*(?:(\d+\.\d+)|-{{3,}})?\s*$", linea)
        if not m:
            continue
        nom, lo, hi, irr, rd51 = int(m.group(1)), float(m.group(2)), float(m.group(3)), float(m.group(4)), m.group(5)
        filas[("Irr", nom)] = (lo, hi, irr, irr)
        if rd51:
            filas[("RD 51", nom)] = (lo, hi, float(rd51), float(rd51))
    return filas


_RD_PEAD = [["RD 6", "RD 7", "RD 7.3", "RD 9", "RD 11", "RD 13.5"], ["RD 15.5", "RD 17", "RD 21", "RD 26", "RD 32.5", "RD 41"]]


def pead():
    """{(clase, nominal_mm): (De, De, espesor mínimo, espesor mínimo)}, con el nominal en pulgadas a un lado."""
    filas, pulgadas, bloque = {}, {}, -1
    for linea in _lineas("pead.txt"):
        if re.search(r"\bRD 6\b|\bRD 15\.5\b", linea):
            bloque += 1
        m = re.match(r"\s*(\d+(?: \d/\d)?|\d/\d)[\"”]\s+(.*)", linea)
        if not m or bloque < 0:
            continue
        t = m.group(2).split()
        nom, de = int(float(t[0])), float(t[2])
        pulgadas[nom] = m.group(1)
        pares = t[3:]
        for i, clase in enumerate(_RD_PEAD[bloque]):
            e = pares[2 * i + 1] if 2 * i + 1 < len(pares) else "-"
            if e != "-":
                filas[(clase, nom)] = (de, de, float(e), float(e))
    return filas, pulgadas


def pvc_sch40():
    """{('Cédula 40', nominal_mm): (De, De, pared, pared)} (el PDF lo da por pulgada), con la pulgada a un lado."""
    filas, pulgadas = {}, {}
    for linea in _lineas("pvc_sch40.txt"):
        m = re.match(r"\s*(\d+(?: \d/\d)?|\d/\d)[\"”]\s+[\d.]+\s*\(\s*([\d.]+)\)\s+[\d.]+\s*\(\s*([\d.]+)\)", linea)
        if m:
            pulgadas[m.group(1)] = (float(m.group(2)), float(m.group(3)))
    return pulgadas
