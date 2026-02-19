import argparse
import os

from db import init_db, parse_db_config
from load_personas import load_personas_from_disk


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", default="personas")
    parser.add_argument("--db", default=None)
    args = parser.parse_args()

    db_url = os.getenv("DATABASE_URL")
    if db_url:
        db_config = parse_db_config(db_url=db_url)
    else:
        db_path = args.db or os.getenv("DB_PATH", "sales_roleplay.db")
        db_config = parse_db_config(db_path=db_path)

    init_db(db_config)
    load_personas_from_disk(db_config, directory=args.source)
    print(f"Loaded personas from {args.source}")


if __name__ == "__main__":
    main()
