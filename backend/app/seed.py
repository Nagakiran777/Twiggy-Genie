import json
from sqlalchemy.orm import Session
from .config import ROOT
from .db import engine
from .models import Dish, Restaurant


def main() -> None:
    with Session(engine) as session, session.begin():
        for model, file in ((Restaurant, "restaurants.json"), (Dish, "dishes.json")):
            rows = json.loads((ROOT / "data/dataset" / file).read_text(encoding="utf-8"))
            for row in rows:
                session.merge(model(**row))  # safe to run again
            session.flush()
            print(f"{file}: {len(rows)} rows")


if __name__ == "__main__":
    main()
