"""Igual que generar.py, pero para el documento de requisitos e
infraestructura (contenido_infra.py) en vez del manual de usuario."""
import re
import subprocess
import sys
from pathlib import Path

import contenido_infra
from motor import Manual

AQUI = Path(__file__).parent
SALIDA = Path(sys.argv[1]) if len(sys.argv) > 1 else AQUI / "infra.docx"
TITULO = "Requisitos e infraestructura de SIMDES"


def construir(paginas, entradas):
    m = Manual(paginas, producto="SIMDES, requisitos e infraestructura")
    m.portada("Requisitos e infraestructura",
              "Cliente, servidor y comparativa de proveedores en la nube,\ncon lo que el propio sistema mide en vivo",
              "SIMDES · Milpa Maya Yucatán",
              "Corte al 15 de septiembre de 2026",
              "Versión del documento 1.0 · septiembre de 2026")
    m.indice(entradas)
    contenido_infra.escribir(m)
    contenido_infra.contraportada(m)
    return m


def a_pdf(docx):
    perfil = AQUI / ".lo-perfil"
    subprocess.run(["soffice", f"-env:UserInstallation=file://{perfil}", "--headless",
                    "--convert-to", "pdf", "--outdir", str(AQUI), str(docx)],
                   check=True, capture_output=True, timeout=300)
    return AQUI / (docx.stem + ".pdf")


def medir(pdf, titulos):
    texto = subprocess.run(["pdftotext", "-layout", str(pdf), "-"], capture_output=True,
                           text=True, check=True).stdout
    hojas = texto.split("\f")
    paginas = {}
    for _nivel, t, marca in titulos:
        patron = re.compile(r"^\s*" + re.escape(t) + r"\s*$", re.M)
        for i, hoja in enumerate(hojas, 1):
            if patron.search(hoja):
                paginas[marca] = i
                break
    return paginas, len(hojas) - (1 if hojas and not hojas[-1].strip() else 0)


borrador = construir({}, [])
entradas = borrador.titulos
borrador = construir({}, entradas)
tmp = AQUI / "borrador_infra.docx"
borrador.guardar(tmp, TITULO)
paginas, total = medir(a_pdf(tmp), entradas)
faltan = [t for _, t, mk in entradas if mk not in paginas]
assert not faltan, f"títulos sin página: {faltan}"

final = construir(paginas, entradas)
final.guardar(SALIDA, TITULO)
pdf = a_pdf(SALIDA)
comprobado, total2 = medir(pdf, entradas)
assert comprobado == paginas, "la paginación cambió entre pasadas"
print(f"{SALIDA} · {total2} páginas · {len(entradas)} títulos")
