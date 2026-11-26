"""Diámetro INTERIOR de la tubería de conducción a partir del nominal y la clase, con las tablas OFICIALES del
fabricante (Amanco Wavin). Las tiendas solo publican el nominal y la clase; el motor de cálculo
(app/calculos/tuberia.py) salta el tubo que no trae `diametro_interior_mm`.

Interior = De promedio − 2 × pared promedio. Cada fila abajo es (De mínimo, De máximo, pared mínima, pared máxima) en
mm, transcrita del PDF; `tests/test_dimensiones_tubo.py` la compara contra el texto de la ficha
(tests/fixtures/fabricantes/*.txt), fila por fila. No se adivina: sin clase o fuera de tabla, devuelve None.
"""
from __future__ import annotations

import re
import unicodedata

_CONSULTADA = "2026-11-26"
_WAVIN = "Amanco Wavin"
_URL_PVC = "https://mediahub.wavin.com/asset/a1d5a5e0-c00a-4040-8dce-b67b1f9fb621/Ficha-Tecnica-PVC-Hidraulico.pdf"
_URL_PEAD = "https://mediahub.wavin.com/m/df09a674e6085a09/original/Ficha-Te-cnica-PEAD.pdf"
_URL_SCH40 = "https://blog.wavin.com/hubfs/Product%20Literature/PVC%20Sch40%20Sell%20Sheet.pdf"

# Nominal en pulgadas -> nominal en mm (el mismo en la serie inglesa de PVC, en PEAD y en cédula 40; en las tablas del
# fabricante el nominal en mm de la serie inglesa NO es el diámetro exterior: 50 mm es el tubo de 2").
_PULG_A_MM = {
    0.5: 13, 0.75: 19, 1: 25, 1.25: 32, 1.5: 38, 2: 50, 2.5: 60, 3: 75, 4: 100, 6: 150, 8: 200, 10: 250, 12: 300,
    14: 350, 16: 400, 18: 450, 20: 500, 22: 550, 24: 600,
}
_MM_A_PULG = {mm: p for p, mm in _PULG_A_MM.items()}

# PDF «PVC Sch40 Sell Sheet», tabla 1: pulgadas -> (De, pared) en mm, de ½" a 12".
_SCH40 = {
    0.5: (21.34, 2.77), 0.75: (26.67, 2.87), 1: (33.4, 3.38), 1.25: (42.16, 3.56), 1.5: (48.26, 3.68),
    2: (60.32, 3.91), 2.5: (73.02, 5.16), 3: (88.9, 5.49), 4: (114.3, 6.02), 6: (168.28, 7.11), 8: (219.08, 8.18),
    10: (273.05, 9.27), 12: (323.85, 10.31),
}

_PVC_INGLES = {
    'RD 13.5': {
        13: (21.2, 21.4, 1.6, 2.1),
        19: (26.6, 26.8, 2.0, 2.5),
        25: (33.3, 33.5, 2.5, 3.0),
    },
    'RD 26': {
        32: (42.1, 42.3, 1.6, 2.1),
        38: (48.1, 48.5, 1.9, 2.4),
        50: (60.1, 60.5, 2.3, 2.8),
        60: (72.8, 73.2, 2.8, 3.3),
        75: (88.7, 89.5, 3.4, 3.9),
        100: (114.1, 114.5, 4.4, 5.0),
        150: (168.0, 168.6, 6.5, 7.3),
        200: (218.7, 219.5, 8.4, 9.4),
        250: (272.6, 273.3, 10.5, 11.8),
        300: (323.4, 324.3, 12.5, 14.0),
    },
    'RD 41': {
        50: (60.1, 60.5, 1.5, 2.0),
        60: (72.8, 73.2, 1.8, 2.3),
        75: (88.7, 89.5, 2.2, 2.7),
        100: (114.1, 114.5, 2.8, 3.3),
        150: (168.0, 168.6, 4.1, 4.6),
        200: (218.7, 219.5, 5.3, 5.9),
        250: (272.6, 273.3, 6.7, 7.6),
        300: (323.4, 324.3, 8.0, 9.0),
    },
    'RD 32.5': {
        50: (60.1, 60.5, 1.8, 2.3),
        60: (72.8, 73.2, 2.2, 2.7),
        75: (88.7, 89.5, 2.7, 3.2),
        100: (114.1, 114.5, 3.5, 4.0),
        150: (168.0, 168.6, 5.1, 5.7),
        200: (218.7, 219.5, 6.7, 7.5),
        250: (272.6, 273.3, 8.5, 9.6),
        300: (323.4, 324.3, 10.0, 11.2),
    },
}

_PVC_IRRIGACION_INGLES = {
    'Irr': {
        19: (26.6, 26.8, 1.0, 1.0),
        25: (33.3, 33.5, 1.0, 1.0),
        32: (42.1, 42.3, 1.5, 1.5),
        38: (48.1, 48.5, 1.5, 1.5),
        50: (60.1, 60.5, 1.9, 1.9),
        60: (72.8, 73.2, 1.9, 1.9),
        75: (88.7, 89.5, 2.0, 2.0),
        100: (114.1, 114.5, 2.2, 2.2),
    },
    'RD 51': {
        50: (60.1, 60.5, 1.2, 1.2),
        75: (88.7, 89.5, 1.7, 1.7),
        100: (114.1, 114.5, 2.2, 2.2),
    },
}

_PVC_METRICO = {
    'Clase 5': {
        100: (100.0, 100.3, 2.0, 2.4),
        160: (160.0, 160.5, 3.2, 3.8),
        200: (200.0, 200.6, 3.9, 4.5),
        250: (250.0, 250.8, 4.9, 5.6),
        315: (315.0, 316.0, 6.2, 7.1),
        355: (355.0, 356.1, 7.0, 7.9),
        400: (400.0, 401.2, 7.9, 8.9),
        450: (450.0, 451.4, 8.8, 9.9),
        500: (500.0, 501.5, 9.8, 11.0),
        630: (630.0, 631.9, 12.4, 13.9),
        800: (800.0, 802.0, 15.7, 17.5),
    },
    'Clase 7': {
        100: (100.0, 100.3, 2.8, 3.3),
        160: (160.0, 160.5, 4.4, 5.1),
        200: (200.0, 200.6, 5.4, 6.2),
        250: (250.0, 250.8, 6.8, 7.7),
        315: (315.0, 316.0, 8.6, 9.7),
        355: (355.0, 356.1, 9.7, 10.9),
        400: (400.0, 401.2, 10.9, 12.2),
        450: (450.0, 451.4, 12.3, 13.8),
        500: (500.0, 501.5, 13.6, 15.2),
        630: (630.0, 631.9, 17.2, 19.2),
        800: (800.0, 802.0, 21.8, 24.2),
    },
    'Clase 10': {
        100: (100.0, 100.3, 4.2, 4.9),
        160: (160.0, 160.5, 6.2, 7.1),
        200: (200.0, 200.6, 7.7, 8.7),
        250: (250.0, 250.8, 9.6, 10.8),
        315: (315.0, 316.0, 12.1, 13.6),
        355: (355.0, 356.1, 13.6, 15.2),
        400: (400.0, 401.2, 15.3, 17.1),
        450: (450.0, 451.4, 17.2, 19.2),
        500: (500.0, 501.5, 19.1, 21.3),
        630: (630.0, 631.9, 24.1, 26.8),
    },
    'Clase 14': {
        160: (160.0, 160.5, 8.5, 9.6),
        200: (200.0, 200.6, 10.6, 11.9),
        250: (250.0, 250.8, 13.3, 14.9),
        315: (315.0, 316.0, 16.7, 18.6),
        355: (355.0, 356.1, 18.8, 20.9),
    },
}

_PVC_METRICO_IRRIGACION = {
    'Clase 3.5': {
        160: (160.0, 160.5, 2.0, 2.4),
        200: (200.0, 200.6, 2.5, 3.0),
        250: (250.0, 250.8, 3.1, 3.6),
        315: (315.0, 316.0, 3.9, 4.5),
        355: (355.0, 356.1, 4.4, 5.0),
    },
}

_PEAD = {
    'RD 6': {
        13: (21.3, 21.3, 3.55, 3.55),
        19: (26.7, 26.7, 4.45, 4.45),
        25: (33.4, 33.4, 5.57, 5.57),
        32: (42.2, 42.2, 7.03, 7.03),
        38: (48.3, 48.3, 8.05, 8.05),
        50: (60.3, 60.3, 10.05, 10.05),
        60: (73.0, 73.0, 12.17, 12.17),
        75: (88.9, 88.9, 14.82, 14.82),
        100: (114.3, 114.3, 19.05, 19.05),
        150: (168.3, 168.3, 28.05, 28.05),
        200: (219.1, 219.1, 36.52, 36.52),
        250: (273.1, 273.1, 45.52, 45.52),
        300: (323.8, 323.8, 53.97, 53.97),
        350: (355.6, 355.6, 59.27, 59.27),
        400: (406.4, 406.4, 67.73, 67.73),
        450: (457.2, 457.2, 76.2, 76.2),
        500: (508.0, 508.0, 84.67, 84.67),
        550: (558.8, 558.8, 93.13, 93.13),
        600: (609.6, 609.6, 101.6, 101.6),
    },
    'RD 7': {
        13: (21.3, 21.3, 3.0, 3.0),
        19: (26.7, 26.7, 3.8, 3.8),
        25: (33.4, 33.4, 4.8, 4.8),
        32: (42.2, 42.2, 6.0, 6.0),
        38: (48.3, 48.3, 6.9, 6.9),
        50: (60.3, 60.3, 8.6, 8.6),
        60: (73.0, 73.0, 10.4, 10.4),
        75: (88.9, 88.9, 12.7, 12.7),
        100: (114.3, 114.3, 16.3, 16.3),
        150: (168.3, 168.3, 24.0, 24.0),
        200: (219.1, 219.1, 31.3, 31.3),
        250: (273.1, 273.1, 39.0, 39.0),
        300: (323.8, 323.8, 46.3, 46.3),
        350: (355.6, 355.6, 50.8, 50.8),
        400: (406.4, 406.4, 58.1, 58.1),
        450: (457.2, 457.2, 65.3, 65.3),
        500: (508.0, 508.0, 72.6, 72.6),
        550: (558.8, 558.8, 79.8, 79.8),
        600: (609.6, 609.6, 87.1, 87.1),
    },
    'RD 7.3': {
        13: (21.3, 21.3, 2.9, 2.9),
        19: (26.7, 26.7, 3.7, 3.7),
        25: (33.4, 33.4, 4.6, 4.6),
        32: (42.2, 42.2, 5.8, 5.8),
        38: (48.3, 48.3, 6.6, 6.6),
        50: (60.3, 60.3, 8.3, 8.3),
        60: (73.0, 73.0, 10.0, 10.0),
        75: (88.9, 88.9, 12.2, 12.2),
        100: (114.3, 114.3, 15.7, 15.7),
        150: (168.3, 168.3, 23.1, 23.1),
        200: (219.1, 219.1, 30.0, 30.0),
        250: (273.1, 273.1, 37.4, 37.4),
        300: (323.8, 323.8, 44.4, 44.4),
        350: (355.6, 355.6, 48.7, 48.7),
        400: (406.4, 406.4, 55.8, 55.8),
        450: (457.2, 457.2, 62.6, 62.6),
        500: (508.0, 508.0, 69.7, 69.7),
        550: (558.8, 558.8, 76.6, 76.6),
        600: (609.6, 609.6, 83.5, 83.5),
    },
    'RD 9': {
        13: (21.3, 21.3, 2.4, 2.4),
        19: (26.7, 26.7, 3.0, 3.0),
        25: (33.4, 33.4, 3.7, 3.7),
        32: (42.2, 42.2, 4.7, 4.7),
        38: (48.3, 48.3, 5.4, 5.4),
        50: (60.3, 60.3, 6.7, 6.7),
        60: (73.0, 73.0, 8.1, 8.1),
        75: (88.9, 88.9, 9.9, 9.9),
        100: (114.3, 114.3, 12.7, 12.7),
        150: (168.3, 168.3, 18.7, 18.7),
        200: (219.1, 219.1, 24.3, 24.3),
        250: (273.1, 273.1, 30.3, 30.3),
        300: (323.8, 323.8, 36.0, 36.0),
        350: (355.6, 355.6, 39.5, 39.5),
        400: (406.4, 406.4, 45.2, 45.2),
        450: (457.2, 457.2, 50.8, 50.8),
        500: (508.0, 508.0, 56.4, 56.4),
        550: (558.8, 558.8, 62.1, 62.1),
        600: (609.6, 609.6, 67.7, 67.7),
    },
    'RD 11': {
        13: (21.3, 21.3, 1.9, 1.9),
        19: (26.7, 26.7, 2.4, 2.4),
        25: (33.4, 33.4, 3.1, 3.1),
        32: (42.2, 42.2, 3.8, 3.8),
        38: (48.3, 48.3, 4.4, 4.4),
        50: (60.3, 60.3, 5.5, 5.5),
        60: (73.0, 73.0, 6.6, 6.6),
        75: (88.9, 88.9, 8.1, 8.1),
        100: (114.3, 114.3, 10.4, 10.4),
        150: (168.3, 168.3, 15.3, 15.3),
        200: (219.1, 219.1, 19.9, 19.9),
        250: (273.1, 273.1, 24.8, 24.8),
        300: (323.8, 323.8, 29.4, 29.4),
        350: (355.6, 355.6, 32.3, 32.3),
        400: (406.4, 406.4, 37.0, 37.0),
        450: (457.2, 457.2, 41.6, 41.6),
        500: (508.0, 508.0, 46.2, 46.2),
        550: (558.8, 558.8, 50.8, 50.8),
        600: (609.6, 609.6, 55.4, 55.4),
    },
    'RD 13.5': {
        13: (21.3, 21.3, 1.6, 1.6),
        19: (26.7, 26.7, 2.0, 2.0),
        25: (33.4, 33.4, 2.5, 2.5),
        32: (42.2, 42.2, 3.1, 3.1),
        38: (48.3, 48.3, 3.6, 3.6),
        50: (60.3, 60.3, 4.5, 4.5),
        60: (73.0, 73.0, 5.4, 5.4),
        75: (88.9, 88.9, 6.6, 6.6),
        100: (114.3, 114.3, 8.5, 8.5),
        150: (168.3, 168.3, 12.5, 12.5),
        200: (219.1, 219.1, 16.2, 16.2),
        250: (273.1, 273.1, 20.2, 20.2),
        300: (323.8, 323.8, 24.0, 24.0),
        350: (355.6, 355.6, 26.3, 26.3),
        400: (406.4, 406.4, 30.1, 30.1),
        450: (457.2, 457.2, 33.9, 33.9),
        500: (508.0, 508.0, 37.6, 37.6),
        550: (558.8, 558.8, 41.4, 41.4),
        600: (609.6, 609.6, 45.2, 45.2),
    },
    'RD 15.5': {
        19: (26.7, 26.7, 1.7, 1.7),
        25: (33.4, 33.4, 2.1, 2.1),
        32: (42.2, 42.2, 2.7, 2.7),
        38: (48.3, 48.3, 3.1, 3.1),
        50: (60.3, 60.3, 3.9, 3.9),
        60: (73.0, 73.0, 4.7, 4.7),
        75: (88.9, 88.9, 5.7, 5.7),
        100: (114.3, 114.3, 7.4, 7.4),
        150: (168.3, 168.3, 10.8, 10.8),
        200: (219.1, 219.1, 14.1, 14.1),
        250: (273.1, 273.1, 17.6, 17.6),
        300: (323.8, 323.8, 20.9, 20.9),
        350: (355.6, 355.6, 22.9, 22.9),
        400: (406.4, 406.4, 26.2, 26.2),
        450: (457.2, 457.2, 29.5, 29.5),
        500: (508.0, 508.0, 32.8, 32.8),
        550: (558.8, 558.8, 36.0, 36.0),
        600: (609.6, 609.6, 39.3, 39.3),
    },
    'RD 17': {
        19: (26.7, 26.7, 1.6, 1.6),
        25: (33.4, 33.4, 2.0, 2.0),
        32: (42.2, 42.2, 2.5, 2.5),
        38: (48.3, 48.3, 2.8, 2.8),
        50: (60.3, 60.3, 3.6, 3.6),
        60: (73.0, 73.0, 4.3, 4.3),
        75: (88.9, 88.9, 5.2, 5.2),
        100: (114.3, 114.3, 6.7, 6.7),
        150: (168.3, 168.3, 9.9, 9.9),
        200: (219.1, 219.1, 12.9, 12.9),
        250: (273.1, 273.1, 16.1, 16.1),
        300: (323.8, 323.8, 19.1, 19.1),
        350: (355.6, 355.6, 20.9, 20.9),
        400: (406.4, 406.4, 23.9, 23.9),
        450: (457.2, 457.2, 26.9, 26.9),
        500: (508.0, 508.0, 29.9, 29.9),
        550: (558.8, 558.8, 32.9, 32.9),
        600: (609.6, 609.6, 35.9, 35.9),
    },
    'RD 21': {
        50: (60.3, 60.3, 2.9, 2.9),
        60: (73.0, 73.0, 3.5, 3.5),
        75: (88.9, 88.9, 4.2, 4.2),
        100: (114.3, 114.3, 5.4, 5.4),
        150: (168.3, 168.3, 8.0, 8.0),
        200: (219.1, 219.1, 10.4, 10.4),
        250: (273.1, 273.1, 13.0, 13.0),
        300: (323.8, 323.8, 15.4, 15.4),
        350: (355.6, 355.6, 16.9, 16.9),
        400: (406.4, 406.4, 19.4, 19.4),
        450: (457.2, 457.2, 21.8, 21.8),
        500: (508.0, 508.0, 24.2, 24.2),
        550: (558.8, 558.8, 26.6, 26.6),
        600: (609.6, 609.6, 29.0, 29.0),
    },
    'RD 26': {
        50: (60.3, 60.3, 2.3, 2.3),
        60: (73.0, 73.0, 2.8, 2.8),
        75: (88.9, 88.9, 3.4, 3.4),
        100: (114.3, 114.3, 4.4, 4.4),
        150: (168.3, 168.3, 6.5, 6.5),
        200: (219.1, 219.1, 8.4, 8.4),
        250: (273.1, 273.1, 10.5, 10.5),
        300: (323.8, 323.8, 12.5, 12.5),
        350: (355.6, 355.6, 13.7, 13.7),
        400: (406.4, 406.4, 15.6, 15.6),
        450: (457.2, 457.2, 17.6, 17.6),
        500: (508.0, 508.0, 19.5, 19.5),
        550: (558.8, 558.8, 21.5, 21.5),
        600: (609.6, 609.6, 23.4, 23.4),
    },
    'RD 32.5': {
        100: (114.3, 114.3, 3.5, 3.5),
        150: (168.3, 168.3, 5.2, 5.2),
        200: (219.1, 219.1, 6.7, 6.7),
        250: (273.1, 273.1, 8.4, 8.4),
        300: (323.8, 323.8, 10.0, 10.0),
        350: (355.6, 355.6, 10.9, 10.9),
        400: (406.4, 406.4, 12.5, 12.5),
        450: (457.2, 457.2, 14.1, 14.1),
        500: (508.0, 508.0, 15.6, 15.6),
        550: (558.8, 558.8, 17.2, 17.2),
        600: (609.6, 609.6, 18.7, 18.7),
    },
    'RD 41': {
        100: (114.3, 114.3, 2.8, 2.8),
        150: (168.3, 168.3, 4.1, 4.1),
        200: (219.1, 219.1, 5.3, 5.3),
        250: (273.1, 273.1, 6.7, 6.7),
        300: (323.8, 323.8, 7.9, 7.9),
        350: (355.6, 355.6, 8.7, 8.7),
        400: (406.4, 406.4, 9.9, 9.9),
        450: (457.2, 457.2, 11.2, 11.2),
        500: (508.0, 508.0, 12.4, 12.4),
        550: (558.8, 558.8, 13.6, 13.6),
        600: (609.6, 609.6, 14.9, 14.9),
    },
}


# Cada tabla: de dónde sale, y si el PDF da el espesor MÍNIMO (entonces el interior que sale es una cota alta).
# ponytail: en PEAD el PDF solo trae el espesor mínimo, así que usar ese mínimo SOBREESTIMA un poco el interior (la
# pared real es algo mayor). Para el cálculo de fricción es un error pequeño y hacia el lado de la fricción baja;
# si hace falta afinarlo, sumar la tolerancia de la NMX-E-018 al mínimo.
TABLAS = {
    "pvc_ingles": {
        "titulo": "PVC hidráulico, serie inglesa", "material": "pvc", "norma": "NMX-E-145/1",
        "url": _URL_PVC, "aproximado": False, "filas": _PVC_INGLES, "nominal": "mm_ingles",
        "nota": "Nominal en mm de la serie inglesa (50 = tubo de 2\"). Diámetro exterior y pared: punto medio del rango del PDF.",
    },
    "pvc_irrigacion_ingles": {
        "titulo": "PVC hidráulico, serie inglesa para irrigación", "material": "pvc", "norma": "NMX-E-145/1",
        "url": _URL_PVC, "aproximado": False, "filas": _PVC_IRRIGACION_INGLES, "nominal": "mm_ingles",
        "nota": "Tipos Irr y RD 51, de pared fija.",
    },
    "pvc_metrico": {
        "titulo": "PVC hidráulico, sistema métrico", "material": "pvc", "norma": "NMX-E-143/1",
        "url": _URL_PVC, "aproximado": False, "filas": _PVC_METRICO, "nominal": "mm_exterior",
        "nota": "Clases 5, 7, 10 y 14. El nominal en mm es el diámetro exterior.",
    },
    "pvc_metrico_irrigacion": {
        "titulo": "PVC hidráulico, sistema métrico para irrigación", "material": "pvc", "norma": "NMX-E-227-CNCP-2007",
        "url": _URL_PVC, "aproximado": False, "filas": _PVC_METRICO_IRRIGACION, "nominal": "mm_exterior",
        "nota": "Clase 3.5. El nominal en mm es el diámetro exterior.",
    },
    "pvc_cedula_40": {
        "titulo": "PVC cédula 40", "material": "pvc", "norma": "ASTM D1785",
        "url": _URL_SCH40, "aproximado": False, "nominal": "mm_ingles",
        "filas": {"Cédula 40": {_PULG_A_MM[p]: (de, de, e, e) for p, (de, e) in _SCH40.items()}},
        "nota": "De y pared de ½\" a 12\", como los da el PDF.",
    },
    "pead": {
        "titulo": "Polietileno de alta densidad (PEAD)", "material": "pead", "norma": "NMX-E-018",
        "url": _URL_PEAD, "aproximado": True, "filas": _PEAD, "nominal": "mm_ingles",
        "nota": "El PDF da el espesor MÍNIMO de pared: el interior calculado es una cota alta.",
    },
}

_FRACCIONES = {"½": "1/2", "¼": "1/4", "¾": "3/4"}


def _sin_acentos(t: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn")


def _num(t: str) -> str:
    n = float(t.replace(",", "."))
    return str(int(n)) if n == int(n) else str(n)


def normalizar_clase(clase) -> str | None:
    """«RD-26», «SDR 11», «Ced. 40», «Sch40», «C-7», «Clase 3.5», «Irr» -> «RD 26», «RD 11», «Cédula 40», «Cédula 40»,
    «Clase 7», «Clase 3.5», «Irr». Una cifra sola no es una clase: None."""
    t = _sin_acentos(str(clase or "")).lower().strip()
    if not t:
        return None
    if re.fullmatch(r"irr(?:igacion)?", t):
        return "Irr"
    for patron, nombre in ((r"(?:s?dr|rd)", "RD"), (r"(?:ced(?:ula)?|sch(?:edule)?)", "Cédula"), (r"(?:clase|cl|c)", "Clase")):
        m = re.fullmatch(patron + r"\.?[\s\-_]*(\d+(?:[.,]\d+)?)", t)
        if m:
            return f"{nombre} {_num(m.group(1))}"
    return None


def _nominal_mm(nominal) -> tuple[float, str] | None:
    """(valor, 'mm' | 'pulg') de «2"», «1 1/2», «1-1/2 pulg», «½», 50, «50 mm»; un número suelto es mm si es un
    nominal en mm de las tablas y pulgadas si es una pulgada de ellas (no se solapan)."""
    if nominal is None or isinstance(nominal, bool):
        return None
    t = str(nominal).lower().strip()
    for f, v in _FRACCIONES.items():
        t = t.replace(f, " " + v)
    unidad = None
    if re.search(r"mm\b", t):
        unidad = "mm"
    elif re.search(r"[\"”″']|pulg|\bin\b|inch", t):
        unidad = "pulg"
    t = re.sub(r"mm|pulgadas?|pulg\.?|inch(?:es)?|\bin\b|[\"”″']", " ", t).replace("-", " ").strip()
    m = re.fullmatch(r"(?:(\d+)\s+)?(\d+)/(\d+)", t)
    if m:
        valor = int(m.group(1) or 0) + int(m.group(2)) / int(m.group(3))
        unidad = unidad or "pulg"
    else:
        try:
            valor = float(t.replace(",", "."))
        except ValueError:
            return None
    if unidad is None:
        unidad = "pulg" if valor in _PULG_A_MM else "mm"
    return (valor, unidad) if valor > 0 else None


def _redondea(x: float) -> float:
    return round(x + 1e-9, 2)


def diametro_interior_mm(material, clase, nominal) -> dict | None:
    """Interior, exterior y pared en mm para este material (`pvc` o `pead`), clase y diámetro nominal; None si falta
    la clase, no se reconoce o no está en ninguna tabla. Nunca supone una clase."""
    if str(material or "").lower() not in ("pvc", "pead"):
        return None
    c, n = normalizar_clase(clase), _nominal_mm(nominal)
    if not c or not n:
        return None
    valor, unidad = n
    for clave, t in TABLAS.items():
        if t["material"] != str(material).lower():
            continue
        fila_clase = t["filas"].get(c)
        if not fila_clase:
            continue
        if unidad == "pulg":
            if t["nominal"] != "mm_ingles":
                continue
            clave_nominal = _PULG_A_MM.get(valor)
        else:
            clave_nominal = int(valor) if valor == int(valor) else None
        fila = fila_clase.get(clave_nominal)
        if not fila:
            continue
        de, pared = (fila[0] + fila[1]) / 2, (fila[2] + fila[3]) / 2
        return {
            "interior_mm": _redondea(de - 2 * pared), "exterior_mm": _redondea(de), "pared_mm": _redondea(pared),
            "clase": c, "tabla": t["titulo"], "norma": t["norma"], "fabricante": _WAVIN, "fuente": t["url"],
            "aproximado": t["aproximado"],
        }
    return None


def tablas_publicas() -> list[dict]:
    """Las tablas como datos JSON, con el interior ya calculado en cada fila (para «Reglas del bot» y para que el
    formulario sugiera el interior sin copiar las tablas)."""
    salida = []
    for clave, t in TABLAS.items():
        filas = []
        for clase, por_nominal in t["filas"].items():
            for nom, (de_lo, de_hi, e_lo, e_hi) in sorted(por_nominal.items()):
                de, e = (de_lo + de_hi) / 2, (e_lo + e_hi) / 2
                filas.append({"clase": clase, "nominal_mm": nom,
                              "nominal_pulg": _MM_A_PULG.get(nom) if t["nominal"] == "mm_ingles" else None,
                              "exterior_mm": _redondea(de), "pared_mm": _redondea(e), "interior_mm": _redondea(de - 2 * e)})
        salida.append({"id": clave, "titulo": t["titulo"], "material": t["material"], "norma": t["norma"],
                       "fabricante": _WAVIN, "fuente": t["url"], "consultada": _CONSULTADA,
                       "aproximado": t["aproximado"], "nota": t["nota"], "filas": filas})
    return salida
