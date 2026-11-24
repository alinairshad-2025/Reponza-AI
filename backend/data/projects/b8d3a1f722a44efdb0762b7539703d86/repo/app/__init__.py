from flask import Flask

from app.database import init_db
from app.auth import auth_bp
from app.books import books_bp


def create_app():
    app = Flask(__name__)
    app.config["SECRET_KEY"] = "change-me"
    app.config["DATABASE"] = "library.db"

    init_db(app.config["DATABASE"])
    app.register_blueprint(auth_bp, url_prefix="/auth")
    app.register_blueprint(books_bp, url_prefix="/books")
    return app
