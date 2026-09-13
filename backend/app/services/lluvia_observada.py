"""La lluvia de NASA POWER contra pluviómetros reales.

La precipitación era el último insumo del motor que nunca se había
contrastado contra un instrumento. Entra en el balance restándose de la
demanda (`ETc − lluvia efectiva`), así que sobrestimarla hace que el
sistema pida MENOS agua de la necesaria — la dirección que deja al cultivo
corto.

── La fuente ──────────────────────────────────────────────────────────

GHCN-Daily de NOAA (`Global Historical Climatology Network`). De las 246
estaciones mexicanas de la península, solo cinco cubren la ventana
2015-2024 con continuidad, y son las mismas sinópticas de aeropuerto que
sirven para el viento.

── La trampa de unidades, que ya se pisó ──────────────────────────────

GHCN publica la precipitación en **décimas de milímetro**. Sin dividir
entre diez, la media daba 36 mm/día — trece metros de lluvia al año. Es lo
bastante absurdo para notarse, igual que los 12 m/s constantes del viento
cuando se leía la columna equivocada; y como entonces, un error de escala
menor habría pasado por bueno.

── Lo medido (2015-2024, día contra día) ──────────────────────────────

    estación              pluviómetro   POWER    sesgo
    Mérida                  1105 mm     1059     −4.2 %
    Valladolid              1325        1275     −3.8 %
    Progreso                 669        1083    +62.1 %
    Campeche                1110        1215     +9.5 %
    Felipe Carrillo Puerto  1467        1384     −5.6 %

    mediana −3.8 %

── La conclusión, que corrige una sospecha anterior ───────────────────

Se había apuntado que nuestra lluvia parecía alta en todas partes, a
partir de un solo punto de la costa noroeste donde dábamos ~1000 mm contra
los ~700 que reporta la torre de El Palmar. **Era falso como
generalización.** Tierra adentro POWER acierta: cuatro de las cinco
estaciones caen dentro de ±10 %, y la mediana es −3.8 %.

Lo que sí falla es la COSTA. Progreso, sobre la línea de playa, sale un
62 % alto — y El Palmar, también costero, un 43 %. La celda de POWER ahí
mezcla mar y tierra, y las estimaciones de precipitación por satélite son
conocidamente malas cerca del litoral.

Valladolid, que es la parcela de referencia de todo este trabajo, está
tierra adentro y sale a −3.8 %. Nunca estuvo afectada.

── Y confirmado sobre los 106, contra una base publicada ──────────────

Cinco estaciones son pocas para afirmar un patrón espacial, así que se
repitió contra CHIRPS v2.0 —Funk et al. (2015), *Scientific Data*
2:150066, satélite CORREGIDO CON PLUVIÓMETROS— municipio por municipio,
116 meses:

    todos (106)      +4.8 % de media, mediana +1.5 %, σ 12.4 %
    interior (83)    +2.0 %
    costa (23)      +14.7 %
    Progreso        +84 %   (el pluviómetro daba +62 %)

Las tres fuentes coinciden: tierra adentro nuestra lluvia es buena, en el
litoral es alta, y Progreso es el caso extremo en las tres.

Un segundo hallazgo que conviene anotar: nuestro rango es 919-1315 mm y el
de CHIRPS 586-1485. **No tenemos ningún municipio seco.** El campo de
lluvia de POWER sale demasiado liso para la península, y el review danés
lo dice también con TRMM (550-1500 mm). Eso no lo arregla la banda de
incertidumbre; haría falta cambiar de fuente.

── Qué se hace con esto ───────────────────────────────────────────────

No se corrige el dato: cinco estaciones no bastan para construir un
factor por municipio, y aplicar el −62 % de Progreso a toda la costa sería
cambiar un sesgo medido en un punto por un supuesto en cincuenta.

Se ENSANCHA la banda de incertidumbre de la lluvia en los municipios de
poca altitud, que es donde está el problema, usando la altitud del modelo
digital de elevación que la ingesta ya guarda. Ver
`calculos/incertidumbre.py`.
"""

# Estaciones de GHCN-Daily con lluvia y cobertura de 2015-2024.
# (id, nombre, lat, lon)
ESTACIONES = (
    ("MXM00076644", "Mérida", 20.983, -89.650),
    ("MXM00076647", "Valladolid", 20.683, -88.200),
    ("MXM00076593", "Progreso", 21.283, -89.650),
    ("MXM00076695", "Campeche", 19.817, -90.500),
    ("MXM00076698", "Felipe Carrillo Puerto", 19.567, -88.050),
)

URL_GHCN = ("https://www.ncei.noaa.gov/data/"
            "global-historical-climatology-network-daily/access")

# GHCN publica PRCP en décimas de milímetro.
DECIMAS_A_MM = 0.1

# Lo medido, para que no haya que volver a bajarlo cada vez que alguien
# quiera saber de dónde salen las bandas. {estación: sesgo relativo}
SESGO_MEDIDO = {
    "Mérida": -0.042,
    "Valladolid": -0.038,
    "Progreso": +0.621,
    "Campeche": +0.095,
    "Felipe Carrillo Puerto": -0.056,
}

# Lo mismo contra CHIRPS, ya sobre los 106 municipios y no cinco puntos.
SESGO_CHIRPS = {
    "todos": +0.048,
    "interior": +0.020,
    "costa": +0.147,
}

# Por debajo de esta altitud la celda de POWER empieza a mezclar mar y
# tierra. Progreso está a 1 m y El Palmar a 1-5; Valladolid a 24 y Ticul
# a 28, y esos dos aciertan.
ALTITUD_COSTERA_M = 10.0
