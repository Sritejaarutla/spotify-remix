from datetime import UTC, datetime


def new_user(name: str, email: str, **extra) -> dict:
    return {"name": name, "email": email, "tokenVersion": 0, "likes": [], "createdAt": datetime.now(UTC), **extra}


def public_user(user: dict) -> dict:
    return {
        "id": str(user["_id"]), "name": user["name"], "email": user["email"],
        "likes": [str(track) for track in user.get("likes", [])],
    }
