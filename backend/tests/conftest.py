import pytest
from app import create_app, db as _db
from flask_jwt_extended import create_access_token
from app.auth.models import Usuario, Rol, UsuarioRol

@pytest.fixture(scope='session')
def app():
    # Usar configuración de testing
    app = create_app('default') # Podríamos crear una config 'testing' específica
    app.config.update({
        "TESTING": True,
        # Si quisiéramos una DB en memoria para unit tests que no toquen GIS:
        # "SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:"
    })

    with app.app_context():
        # Aquí podrías correr migraciones o seed si fuera necesario para tests de integración
        # Por ahora, asumimos que se corre contra la DB de desarrollo con PostGIS
        yield app

@pytest.fixture(autouse=True)
def _sin_home_depot(monkeypatch):
    """Ninguna prueba sale a la API de Home Depot (buscar_candidatos la consulta en su primera
    vuelta): su `_json` contesta «no respondió». tests/test_homedepot.py lo vuelve a parchear
    con respuestas de mentira."""
    try:
        from app.scraping import homedepot
    except ImportError:  # las unitarias de CI corren con lo mínimo
        return
    monkeypatch.setattr(homedepot, "_json", lambda url: None)


@pytest.fixture(autouse=True)
def _limitador_limpio(request):
    """Cada prueba arranca con el limitador en cero. Las pruebas comparten el Redis de desarrollo (y la IP
    127.0.0.1): la suite entera, 600+ pruebas, se acababa el tope por hora y las últimas fallaban con 429
    según el orden (p. ej. las que abren una sesión de invitado). Solo si la prueba ya usa la app: las
    unitarias de CI corren sin base ni Redis y no deben crear una."""
    if "app" in request.fixturenames:
        from app import limiter
        with request.getfixturevalue("app").app_context():
            limiter.reset()
    yield


@pytest.fixture(scope='session')
def client(app):
    return app.test_client()

@pytest.fixture(scope='session')
def db(app):
    yield _db

@pytest.fixture(scope='session')
def admin_token(app):
    with app.app_context():
        # Simulamos un token para un admin (id 1 usualmente tras seed)
        token = create_access_token(identity="1", additional_claims={"nivel": 100})
        return token

@pytest.fixture(scope='session')
def tecnico_token(app):
    with app.app_context():
        token = create_access_token(identity="2", additional_claims={"nivel": 50})
        return token
