import sqlite3, sys
con = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro&immutable=1", uri=True)
cur = con.cursor()
for (name, sql) in cur.execute("select name, sql from sqlite_master where type='table' order by name").fetchall():
    n = con.execute(f'select count(*) from "{name}"').fetchone()[0]
    cols = [r[1]+':'+(r[2] or '') for r in con.execute(f'pragma table_info("{name}")')]
    print(f"== {name} ({n} rows)\n   " + ", ".join(cols))
