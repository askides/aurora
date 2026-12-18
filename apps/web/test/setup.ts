// db.server throws at import time without this, and suites that mock pg still
// import it.
process.env.DATABASE_URL ??= "postgres://root:password@localhost:5432/aurora";
