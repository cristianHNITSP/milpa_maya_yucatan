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
