"""Dos pasadas: la primera mide en qué página cae cada título (LibreOffice →
PDF → texto), la segunda escribe el índice con esos folios."""
import re
import subprocess
import sys
from pathlib import Path

import contenido
from motor import Manual

AQUI = Path(__file__).parent
SALIDA = Path(sys.argv[1]) if len(sys.argv) > 1 else AQUI / "manual.docx"
TITULO = "Manual de usuario de SIMDES"


def construir(paginas, entradas):
    m = Manual(paginas)
    m.portada("Manual de usuario",
              "Cómo marcar tus parcelas, calcular su sistema de riego solar\ny usar cada pantalla de la aplicación",
              "SIMDES · Milpa Maya Yucatán",
              "Aplicación para web, Android e iOS",
              "Versión del documento 1.1 · octubre de 2026")
    m.indice(entradas)
    contenido.escribir(m)
    contenido.contraportada(m)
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
        # El renglón del título está solo; en el índice lleva el folio al final.
        patron = re.compile(r"^\s*" + re.escape(t) + r"\s*$", re.M)
        for i, hoja in enumerate(hojas, 1):
            if patron.search(hoja):
                paginas[marca] = i
                break
    return paginas, len(hojas) - (1 if hojas and not hojas[-1].strip() else 0)


# Pasada 1: índice con folios en cero, del mismo largo que el definitivo.
borrador = construir({}, [])
entradas = borrador.titulos
borrador = construir({}, entradas)
tmp = AQUI / "borrador.docx"
borrador.guardar(tmp, TITULO)
paginas, total = medir(a_pdf(tmp), entradas)
faltan = [t for _, t, mk in entradas if mk not in paginas]
assert not faltan, f"títulos sin página: {faltan}"

final = construir(paginas, entradas)
final.guardar(SALIDA, TITULO)
pdf = a_pdf(SALIDA)
comprobado, total2 = medir(pdf, entradas)
assert comprobado == paginas, "la paginación cambió entre pasadas"
huecos = sum(1 for p in final.doc.tables if len(p.rows) == 1 and len(p.columns) == 1)
print(f"{SALIDA} · {total2} páginas · {len(entradas)} títulos · {huecos} huecos de imagen")
