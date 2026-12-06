"""Shared by the API tests: sign up a test person once and send their token with every request."""


def authenticate(client, email="tester@example.com", name="Test Person", password="correct horse"):
    r = client.post("/api/auth/signup", json={"name": name, "email": email, "password": password})
    if r.status_code == 409:
        r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code in (200, 201), r.text
    client.headers.update({"Authorization": f"Bearer {r.json()['token']}"})
    return r.json()["user"]
