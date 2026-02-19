import os

from db import init_db, parse_db_config


if __name__ == "__main__":
    db_url = os.getenv("DATABASE_URL")
    if db_url:
        db_config = parse_db_config(db_url=db_url)
        init_db(db_config)
        print(f"Initialized database from DATABASE_URL")
    else:
        db_path = os.getenv("DB_PATH", "sales_roleplay.db")
        db_config = parse_db_config(db_path=db_path)
        init_db(db_config)
        print(f"Initialized database at {db_path}")
