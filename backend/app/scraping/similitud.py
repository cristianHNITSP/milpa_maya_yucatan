"""Similitud de nombres de producto con PLN clásico (Anexo IV de IA).

TF-IDF + coseno y Jaccard, en Python puro y numpy. Sin dependencias nuevas.
"""
import math
import re
import unicodedata

import numpy as np

PALABRAS_VACIAS = frozenset({
    "de", "del", "la", "el", "los", "las", "y", "o", "para", "con", "por", "en",
    "a", "al", "un", "una", "the", "of", "for", "and", "with", "to", "in",
})


def normalizar(texto):
    """Minúsculas, sin acentos (la ñ queda n), lo que no sea [a-z0-9] es espacio."""
    t = unicodedata.normalize("NFKD", (texto or "").lower())
    t = "".join(c for c in t if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", t).strip()


def tokens(texto, quitar_vacias=True):
    t = normalizar(texto).split()
    return [w for w in t if w not in PALABRAS_VACIAS] if quitar_vacias else t


def jaccard(a, b):
    A, B = set(a), set(b)
    u = A | B
    return len(A & B) / len(u) if u else 0.0


def tf(doc_tokens):
    n = len(doc_tokens)
    c = {}
    for t in doc_tokens:
        c[t] = c.get(t, 0) + 1
    return {t: f / n for t, f in c.items()}


def idf(corpus_tokens):
    """ln(N / df), sin suavizado: lo que está en todos los documentos vale 0."""
    n = len(corpus_tokens)
    df = {}
    for d in corpus_tokens:
        for t in set(d):
            df[t] = df.get(t, 0) + 1
    return {t: math.log(n / f) for t, f in df.items()}


def tfidf(doc_tokens, idf_dict):
    return {t: f * idf_dict.get(t, 0.0) for t, f in tf(doc_tokens).items()}


def coseno(u, v):
    nu = math.sqrt(sum(x * x for x in u.values()))
    nv = math.sqrt(sum(x * x for x in v.values()))
    if nu == 0 or nv == 0:
        return 0.0
    return sum(x * v[t] for t, x in u.items() if t in v) / (nu * nv)


class Indice:
    """Matriz TF-IDF (filas normalizadas) de un corpus de textos."""

    def __init__(self, corpus_textos):
        self.tokens = [tokens(t) for t in corpus_textos]
        self.idf = idf(self.tokens)
        self.vocab = {t: i for i, t in enumerate(self.idf)}
        self.matriz = np.array([self._fila(d) for d in self.tokens]).reshape(
            len(self.tokens), len(self.vocab))

    def _fila(self, doc_tokens):
        x = np.zeros(len(self.vocab))
        for t, w in tfidf(doc_tokens, self.idf).items():
            if t in self.vocab:      # fuera del vocabulario: peso 0 de todos modos
                x[self.vocab[t]] = w
        n = np.linalg.norm(x)
        return x / n if n else x

    def mas_parecidos(self, texto, k=5):
        """[(indice, coseno, jaccard)] de mayor a menor coseno (empates: orden del corpus)."""
        d = tokens(texto)
        cos = self.matriz @ self._fila(d)
        orden = np.argsort(-cos, kind="stable")[:k]
        return [(int(i), float(cos[i]), jaccard(d, self.tokens[i])) for i in orden]
