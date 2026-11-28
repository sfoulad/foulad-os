#!/usr/bin/env python3
"""Regenerates /sedra and /store/sedra alias routes from the implementation under api/foulad and
api/store/foulad. Run after adding a route: python3 foulad/tools/ops/gen-sedra-aliases.py"""
import os, pathlib
API = pathlib.Path(__file__).resolve().parents[2] / "apps/backend/src/api"
os.chdir(API)
n = 0
for src, dst in [("foulad", "sedra"), ("store/foulad", "store/sedra")]:
    for root, _, files in os.walk(src):
        for f in files:
            if f != "route.ts":
                continue
            rel = os.path.relpath(os.path.join(root, f), src)
            out = pathlib.Path(dst) / rel
            out.parent.mkdir(parents=True, exist_ok=True)
            target = os.path.relpath(os.path.join(root, "route"), out.parent)
            body = f'// Sedra path alias. Implementation lives at {os.path.join(src, rel)}; both paths behave identically.\nexport * from "{target if target.startswith(".") else "./" + target}"\n'
            if not out.exists() or out.read_text() != body:
                out.write_text(body)
                n += 1
print(f"{n} alias files written")
