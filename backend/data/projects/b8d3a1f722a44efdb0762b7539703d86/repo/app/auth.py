from flask import Blueprint, request, session, jsonify
from werkzeug.security import generate_password_hash, check_password_hash

from app.database import get_connection

auth_bp = Blueprint("auth", __name__)


@auth_bp.route("/register", methods=["POST"])
def register():
    data = request.get_json()
    conn = get_connection()
    try:
        conn.execute(
            "INSERT INTO users (username, password_hash) VALUES (?, ?)",
            (data["username"], generate_password_hash(data["password"])),
        )
        conn.commit()
    except Exception:
        return jsonify(error="Username already taken"), 400
    return jsonify(message="Registered"), 201


@auth_bp.route("/login", methods=["POST"])
def login():
    data = request.get_json()
    conn = get_connection()
    user = conn.execute(
        "SELECT * FROM users WHERE username = ?", (data["username"],)
    ).fetchone()
    if user is None or not check_password_hash(user["password_hash"], data["password"]):
        return jsonify(error="Wrong username or password"), 401
    session["user_id"] = user["id"]
    session["role"] = user["role"]
    return jsonify(message="Logged in")


@auth_bp.route("/logout", methods=["POST"])
def logout():
    session.clear()
    return jsonify(message="Logged out")
