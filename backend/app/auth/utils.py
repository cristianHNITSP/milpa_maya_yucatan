from werkzeug.security import generate_password_hash, check_password_hash
from flask_jwt_extended import create_access_token, create_refresh_token


def hash_password(plain: str) -> str:
    return generate_password_hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    return check_password_hash(hashed, plain)


def generate_tokens(identity: int, additional_claims: dict | None = None) -> dict:
    """Return a dict with access and refresh JWT tokens for a given user id."""
    claims = additional_claims or {}
    return {
        "access_token": create_access_token(identity=str(identity), additional_claims=claims),
        "refresh_token": create_refresh_token(identity=str(identity)),
    }
