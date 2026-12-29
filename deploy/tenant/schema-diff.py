#!/usr/bin/env python3
"""Can the previous version still run on the database the new version left?

  schema-diff.py <before> <after>     (both written by schema.sql)

Prints one word:
  unchanged  no migration ran and nothing looks different
  added      only new tables, optional columns or data steps: the previous
             version does not know them and does not trip over them
  changed    something the previous version uses is gone or different, or a new
             rule may refuse what it writes: going back is not safe by itself
What was found goes to stderr. It reads the tables' shape, not their contents.
"""
import sys


def read(path):
    cols, rules, ran = {}, set(), set()
    for line in open(path, encoding="utf-8"):
        kind, _, rest = line.rstrip("\n").partition("|")
        if kind == "col":
            table, name, typ, nullable, default = rest.split("|")
            cols[(table, name)] = (typ, nullable == "YES", default == "true")
        elif kind == "rule":
            rules.add(tuple(rest.split("|", 1)))
        elif kind == "ran":
            ran.add(rest)
    if not cols:
        sys.exit("no tables in " + path)
    return cols, rules, ran


def compare(before, after):
    (cols, rules, ran), (cols2, rules2, ran2) = before, after
    if before == after:
        return "unchanged", []
    tables, why = {t for t, _ in cols}, []
    for (table, name), (typ, nullable, default) in cols.items():
        now = cols2.get((table, name))
        if now is None:
            why.append(f"{table}.{name} is gone")
        elif now[0] != typ:
            why.append(f"{table}.{name} was {typ}, is {now[0]}")
        elif (nullable or default) and not (now[1] or now[2]):
            why.append(f"{table}.{name} must now be filled in")
    for (table, name), (_, nullable, default) in cols2.items():
        if table in tables and (table, name) not in cols and not (nullable or default):
            why.append(f"new {table}.{name} must be filled in")
    for table, rule in sorted(rules2 - rules):
        if table in tables:
            why.append(f"new rule on {table}: {rule}")
    return ("changed" if why else "added"), why


if __name__ == "__main__":
    word, why = compare(read(sys.argv[1]), read(sys.argv[2]))
    for line in why:
        print(line, file=sys.stderr)
    print(word)
