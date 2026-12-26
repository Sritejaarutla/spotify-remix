"""The tables."""
from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base, Created, Id, belongs_to, now


class User(Base):
    __tablename__ = "users"
    id: Mapped[Id]
    name: Mapped[str]
    email: Mapped[str] = mapped_column(unique=True)
    password_hash: Mapped[str | None]
    token_version: Mapped[int] = mapped_column(default=0)  # raising it signs out every device
    created_at: Mapped[Created]


class Track(Base):
    __tablename__ = "tracks"
    __table_args__ = (CheckConstraint("source IN ('library', 'spotify')", name="source"),)
    id: Mapped[Id]
    source: Mapped[str] = mapped_column(index=True)
    key: Mapped[str] = mapped_column(unique=True)  # library file name, or spotify:<id>
    title: Mapped[str]
    artist: Mapped[str]
    duration: Mapped[float]  # seconds
    plays: Mapped[int] = mapped_column(default=0)
    # Spotify does not share these, so they are only set for the library.
    genre: Mapped[str | None]
    moods: Mapped[list[str]] = mapped_column(default=list)
    bpm: Mapped[int | None]
    energy: Mapped[float | None]  # 0 to 1
    peaks: Mapped[list[int] | None]  # loudness over time, 0 to 100, for the waveform
    colors: Mapped[list[str] | None]
    image: Mapped[str | None]


class Playlist(Base):
    __tablename__ = "playlists"
    __table_args__ = (Index("ix_playlists_shared_updated_at", "shared", "updated_at"),)
    id: Mapped[Id]
    owner_id: Mapped[UUID] = belongs_to("users", index=True)
    name: Mapped[str]
    description: Mapped[str] = mapped_column(default="")
    shared: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[Created]
    updated_at: Mapped[datetime] = mapped_column(default=now)

    owner: Mapped[User] = relationship(lazy="joined")
    entries: Mapped[list["PlaylistTrack"]] = relationship(order_by="PlaylistTrack.position", lazy="selectin")


class PlaylistTrack(Base):
    __tablename__ = "playlist_tracks"
    playlist_id: Mapped[UUID] = belongs_to("playlists", primary_key=True)
    track_id: Mapped[UUID] = belongs_to("tracks", primary_key=True)
    position: Mapped[int]


class Like(Base):
    __tablename__ = "likes"
    user_id: Mapped[UUID] = belongs_to("users", primary_key=True)
    track_id: Mapped[UUID] = belongs_to("tracks", primary_key=True)
    created_at: Mapped[Created]


class Play(Base):
    __tablename__ = "plays"
    __table_args__ = (Index("ix_plays_user_id_created_at", "user_id", "created_at"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[UUID] = belongs_to("users")
    track_id: Mapped[UUID] = belongs_to("tracks")
    created_at: Mapped[Created]
