import sqlite3, sys
con = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro&immutable=1", uri=True)
q = lambda s: con.execute(s).fetchall()
M="strftime('%Y-%m',i.ZDATE+978307200+32400,'unixepoch')"
for m in ('2026-11','2026-12'):
  print(m, q(f"""select i.ZDO_TYPE, ifnull(a.ZISDEL,0), count(*), cast(sum(i.ZAMOUNT) as integer)
   from ZINOUTCOME i join ZASSET a on a.ZUID=i.ZASSETUID
   where ifnull(i.ZISDEL,0)<>1 and {M}='{m}' and i.ZDO_TYPE in ('0','1','7','8') group by 1,2"""))
print("last tx per asset isdel:", q("select ifnull(a.ZISDEL,0), max(strftime('%Y-%m',i.ZDATE+978307200+32400,'unixepoch')) from ZINOUTCOME i join ZASSET a on a.ZUID=i.ZASSETUID where ifnull(i.ZISDEL,0)<>1 group by 1"))
print("assets isdel=1 last-use year dist:", q("select y,count(*) from (select a.ZUID, max(strftime('%Y',i.ZDATE+978307200+32400,'unixepoch')) y from ZASSET a join ZINOUTCOME i on i.ZASSETUID=a.ZUID where a.ZISDEL=1 group by 1) group by 1"))
