#!/usr/bin/env python3
"""Tiny Railway GraphQL client using the local `railway login` session (no secrets stored here).
Usage: railway_gql.py '<query>' '<variables-json>'"""
import json, os, sys, urllib.request
c = json.load(open(os.path.expanduser("~/.railway/config.json")))["user"]
token = c.get("accessToken") or c["token"]
q = sys.argv[1]
v = json.loads(sys.argv[2]) if len(sys.argv) > 2 else {}
req = urllib.request.Request("https://backboard.railway.com/graphql/v2", data=json.dumps({"query": q, "variables": v}).encode(),
                             headers={"Authorization": "Bearer " + token, "Content-Type": "application/json", "User-Agent": "foulad-os-ops"})
print(urllib.request.urlopen(req).read().decode())
