"""Lectura de PMTiles v3 y de teselas vectoriales (MVT) desde el backend.

Los archivos de la Ciudad 3D (calles, edificios, infraestructura, sitios
históricos, uso de suelo) viven como `.pmtiles` junto al backend
(`RELIEVE_DATA_DIR`), los mismos que dibuja el mapa. Para validar una parcela
contra ellos (gis/suelo_urbano.py) basta leer las pocas teselas que toca: no
hace falta cargar millones de edificios en PostGIS ni otra copia del dato que
se desincronice con lo que el usuario ve.

Solo lo necesario de las dos especificaciones:
  · PMTiles v3: cabecera de 127 bytes, directorios con varints (raíz y
    hojas), id de tesela por curva de Hilbert.
    https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md
  · Mapbox Vector Tile 2.1: capas, rasgos, etiquetas y comandos de geometría
    sobre protobuf. https://github.com/mapbox/vector-tile-spec
"""
import gzip
import struct
import threading
from collections import OrderedDict

# Compresión (cabecera PMTiles).
_SIN_COMPRESION, _GZIP = 1, 2


# ── Varints (los usan los dos formatos) ─────────────────────────────────────

def _varint(buf, i):
    resultado = 0
    corrimiento = 0
    while True:
        b = buf[i]
        i += 1
        resultado |= (b & 0x7F) << corrimiento
        if not b & 0x80:
            return resultado, i
        corrimiento += 7


def _descomprimir(datos, compresion):
    if compresion == _GZIP:
        return gzip.decompress(datos)
    if compresion in (0, _SIN_COMPRESION):  # 0 = desconocida: se asume cruda
        return datos
    raise ValueError(f"compresión PMTiles no soportada: {compresion}")


# ── PMTiles ─────────────────────────────────────────────────────────────────

def id_de_tesela(z, x, y):
    """Id PMTiles v3 de (z, x, y): las teselas de los niveles anteriores más
    la posición de (x, y) en la curva de Hilbert del nivel."""
    acumulado = sum(4 ** a for a in range(z))
    n = 2 ** z
    d = 0
    s = n // 2
    while s > 0:
        rx = 1 if x & s else 0
        ry = 1 if y & s else 0
        d += s * s * ((3 * rx) ^ ry)
        if ry == 0:
            if rx == 1:
                x = s - 1 - x
                y = s - 1 - y
            x, y = y, x
        s //= 2
    return acumulado + d


def _directorio(datos):
    """[(tile_id, offset, length, run_length)] de un directorio ya
    descomprimido."""
    n, i = _varint(datos, 0)
    ids, corridas, largos, offsets = [], [], [], []
    ultimo = 0
    for _ in range(n):
        v, i = _varint(datos, i)
        ultimo += v
        ids.append(ultimo)
    for _ in range(n):
        v, i = _varint(datos, i)
        corridas.append(v)
    for _ in range(n):
        v, i = _varint(datos, i)
        largos.append(v)
    for k in range(n):
        v, i = _varint(datos, i)
        # 0 = "justo después de la anterior".
        offsets.append(offsets[k - 1] + largos[k - 1] if v == 0 and k > 0 else v - 1)
    return list(zip(ids, offsets, largos, corridas))


def _buscar(entradas, tile_id):
    lo, hi = 0, len(entradas) - 1
    while lo <= hi:
        m = (lo + hi) // 2
        if entradas[m][0] < tile_id:
            lo = m + 1
        elif entradas[m][0] > tile_id:
            hi = m - 1
        else:
            return entradas[m]
    # La anterior: una corrida que empieza antes puede cubrir este id, y una
    # entrada con corrida 0 es un directorio hoja que lo puede contener.
    if hi >= 0:
        e = entradas[hi]
        if e[3] == 0 or tile_id - e[0] < e[3]:
            return e
    return None


class PMTiles:
    """Un archivo PMTiles v3, leído a demanda y con caché de lo decodificado."""

    def __init__(self, ruta, tope_cache=256):
        self.ruta = ruta
        with open(ruta, "rb") as f:
            cab = f.read(127)
        if cab[:7] != b"PMTiles" or cab[7] != 3:
            raise ValueError(f"{ruta}: no es PMTiles v3")
        (self._raiz_off, self._raiz_len, _, _, self._hojas_off, _, self._datos_off, _) = struct.unpack_from("<8Q", cab, 8)
        self._comp_interna, self._comp_teselas, self.tipo = cab[97], cab[98], cab[99]
        self.zoom_min, self.zoom_max = cab[100], cab[101]
        self._candado = threading.Lock()
        self._cache = OrderedDict()
        self._tope = tope_cache
        self._raiz = _directorio(_descomprimir(self._leer(self._raiz_off, self._raiz_len), self._comp_interna))

    def _leer(self, offset, largo):
        with open(self.ruta, "rb") as f:
            f.seek(offset)
            return f.read(largo)

    def _cacheado(self, clave, calcular):
        with self._candado:
            if clave in self._cache:
                self._cache.move_to_end(clave)
                return self._cache[clave]
        valor = calcular()
        with self._candado:
            self._cache[clave] = valor
            if len(self._cache) > self._tope:
                self._cache.popitem(last=False)
        return valor

    def tesela(self, z, x, y):
        """Bytes descomprimidos de la tesela, o None si no existe."""
        tile_id = id_de_tesela(z, x, y)
        entradas = self._raiz
        for _ in range(4):  # la especificación permite hasta 3 niveles de hojas
            e = _buscar(entradas, tile_id)
            if e is None:
                return None
            _, offset, largo, corrida = e
            if corrida > 0:
                return self._cacheado(("t", offset), lambda: _descomprimir(
                    self._leer(self._datos_off + offset, largo), self._comp_teselas))
            entradas = self._cacheado(("d", offset), lambda: _directorio(_descomprimir(
                self._leer(self._hojas_off + offset, largo), self._comp_interna)))
        return None


# ── Mapbox Vector Tile ──────────────────────────────────────────────────────

def _campos(buf):
    """Genera (campo, tipo, valor) de un mensaje protobuf. Valor: int para
    varint, bytes para longitud, bytes crudos para 32/64 bits."""
    i = 0
    n = len(buf)
    while i < n:
        clave, i = _varint(buf, i)
        campo, tipo = clave >> 3, clave & 7
        if tipo == 0:
            v, i = _varint(buf, i)
        elif tipo == 2:
            largo, i = _varint(buf, i)
            v = buf[i:i + largo]
            i += largo
        elif tipo == 1:
            v = buf[i:i + 8]
            i += 8
        elif tipo == 5:
            v = buf[i:i + 4]
            i += 4
        else:
            raise ValueError(f"tipo protobuf no soportado: {tipo}")
        yield campo, tipo, v


def _empacados(buf):
    i = 0
    out = []
    while i < len(buf):
        v, i = _varint(buf, i)
        out.append(v)
    return out


def _zigzag(v):
    return (v >> 1) ^ -(v & 1)


def _valor(buf):
    for campo, _, v in _campos(buf):
        if campo == 1:
            return v.decode("utf-8", "replace")
        if campo == 2:
            return struct.unpack("<f", v)[0]
        if campo == 3:
            return struct.unpack("<d", v)[0]
        if campo in (4, 5):
            return v
        if campo == 6:
            return _zigzag(v)
        if campo == 7:
            return bool(v)
    return None


def _geometria(comandos):
    """Lista de partes; cada parte, lista de (x, y) en coordenadas de tesela.
    Un anillo cerrado (ClosePath) repite su primer punto al final."""
    partes = []
    actual = None
    x = y = 0
    i = 0
    while i < len(comandos):
        c = comandos[i]
        i += 1
        cmd, cuenta = c & 7, c >> 3
        if cmd == 1:  # MoveTo
            for _ in range(cuenta):
                x += _zigzag(comandos[i])
                y += _zigzag(comandos[i + 1])
                i += 2
                actual = [(x, y)]
                partes.append(actual)
        elif cmd == 2:  # LineTo
            for _ in range(cuenta):
                x += _zigzag(comandos[i])
                y += _zigzag(comandos[i + 1])
                i += 2
                actual.append((x, y))
        elif cmd == 7:  # ClosePath
            if actual:
                actual.append(actual[0])
        else:
            raise ValueError(f"comando MVT desconocido: {cmd}")
    return partes


def rasgos_mvt(datos, capa=None):
    """Rasgos de una tesela MVT: [{capa, tipo, props, partes, extent}].

    `tipo`: 1 punto, 2 línea, 3 polígono. `partes` en coordenadas de tesela
    (0..extent, y hacia abajo). Solo la capa `capa` si se pide.
    """
    salida = []
    for campo, _, capa_buf in _campos(datos):
        if campo != 3:
            continue
        nombre, extent = None, 4096
        claves, valores, rasgos = [], [], []
        for c, _, v in _campos(capa_buf):
            if c == 1:
                nombre = v.decode("utf-8")
            elif c == 2:
                rasgos.append(v)
            elif c == 3:
                claves.append(v.decode("utf-8"))
            elif c == 4:
                valores.append(_valor(v))
            elif c == 5:
                extent = v
        if capa is not None and nombre != capa:
            continue
        for r in rasgos:
            etiquetas, tipo, geom = [], 0, []
            for c, _, v in _campos(r):
                if c == 2:
                    etiquetas = _empacados(v)
                elif c == 3:
                    tipo = v
                elif c == 4:
                    geom = _empacados(v)
            props = {claves[etiquetas[k]]: valores[etiquetas[k + 1]] for k in range(0, len(etiquetas) - 1, 2)}
            salida.append({"capa": nombre, "tipo": tipo, "props": props,
                           "partes": _geometria(geom), "extent": extent})
    return salida
