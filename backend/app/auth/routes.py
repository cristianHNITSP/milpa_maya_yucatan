from flask import Blueprint, request, jsonify
from flask_jwt_extended import jwt_required, get_jwt_identity

from app import db
from app.auth.models import User
from app.auth.utils import hash_password, verify_password, generate_tokens

auth_bp = Blueprint("auth", __name__)


@auth_bp.post("/register")
def register():
    data = request.get_json(silent=True) or {}
    email = data.get("email", "").strip().lower()
    username = data.get("username", "").strip()
    password = data.get("password", "")

    if not email or not username or not password:
        return jsonify({"error": "email, username y password son requeridos"}), 400

    if User.query.filter((User.email == email) | (User.username == username)).first():
        return jsonify({"error": "El email o username ya está registrado"}), 409

    user = User(
        email=email,
        username=username,
        password_hash=hash_password(password),
    )
    db.session.add(user)
    db.session.commit()

    tokens = generate_tokens(user.id, {"role": user.role})
    return jsonify({"user": user.to_dict(), **tokens}), 201


@auth_bp.post("/login")
def login():
    data = request.get_json(silent=True) or {}
    email = data.get("email", "").strip().lower()
    password = data.get("password", "")

    user = User.query.filter_by(email=email, is_active=True).first()
    if not user or not verify_password(password, user.password_hash):
        return jsonify({"error": "Credenciales inválidas"}), 401

    tokens = generate_tokens(user.id, {"role": user.role})
    return jsonify({"user": user.to_dict(), **tokens}), 200


@auth_bp.post("/refresh")
@jwt_required(refresh=True)
def refresh():
    identity = get_jwt_identity()
    user = db.session.get(User, int(identity))
    if not user or not user.is_active:
        return jsonify({"error": "Usuario no encontrado o inactivo"}), 404

    from flask_jwt_extended import create_access_token
    access_token = create_access_token(
        identity=identity, additional_claims={"role": user.role}
    )
    return jsonify({"access_token": access_token}), 200


@auth_bp.get("/me")
@jwt_required()
def me():
    identity = get_jwt_identity()
    user = db.session.get(User, int(identity))
    if not user:
        return jsonify({"error": "Usuario no encontrado"}), 404
    return jsonify({"user": user.to_dict()}), 200
