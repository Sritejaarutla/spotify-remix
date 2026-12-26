from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .models import Like, User


async def liked_ids(db: AsyncSession, user: User) -> list[UUID]:
    """Newest first."""
    return list(await db.scalars(select(Like.track_id).where(Like.user_id == user.id).order_by(Like.created_at.desc())))


async def public_user(db: AsyncSession, user: User) -> dict:
    likes = await liked_ids(db, user)
    return {"id": str(user.id), "name": user.name, "email": user.email, "likes": [str(i) for i in likes]}
