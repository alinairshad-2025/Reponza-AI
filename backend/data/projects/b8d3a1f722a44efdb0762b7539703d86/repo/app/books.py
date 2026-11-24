from datetime import date, timedelta

from flask import Blueprint, request, session, jsonify

from app.database import get_connection

books_bp = Blueprint("books", __name__)
LOAN_DAYS = 14


@books_bp.route("/", methods=["GET"])
def list_books():
    conn = get_connection()
    rows = conn.execute("SELECT * FROM books").fetchall()
    return jsonify([dict(r) for r in rows])


@books_bp.route("/", methods=["POST"])
def add_book():
    # Only librarians are allowed to add books
    if session.get("role") != "librarian":
        return jsonify(error="Librarians only"), 403
    data = request.get_json()
    conn = get_connection()
    conn.execute(
        "INSERT INTO books (title, author) VALUES (?, ?)",
        (data["title"], data["author"]),
    )
    conn.commit()
    return jsonify(message="Book added"), 201


@books_bp.route("/<int:book_id>/borrow", methods=["POST"])
def borrow_book(book_id):
    user_id = session.get("user_id")
    if user_id is None:
        return jsonify(error="Please log in first"), 401
    conn = get_connection()
    book = conn.execute("SELECT * FROM books WHERE id = ?", (book_id,)).fetchone()
    if book is None or not book["available"]:
        return jsonify(error="Book not available"), 400
    due = date.today() + timedelta(days=LOAN_DAYS)
    conn.execute(
        "INSERT INTO loans (user_id, book_id, due_date) VALUES (?, ?, ?)",
        (user_id, book_id, due.isoformat()),
    )
    conn.execute("UPDATE books SET available = 0 WHERE id = ?", (book_id,))
    conn.commit()
    return jsonify(message="Borrowed", due_date=due.isoformat())
