from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session
from .config import settings

# prepare_threshold=None: Neon's pooled connection can't keep prepared statements
engine = create_engine(settings.sqlalchemy_url, pool_pre_ping=True, connect_args={"prepare_threshold": None})


class Base(DeclarativeBase):
    pass


def get_db():
    with Session(engine) as session:
        yield session
