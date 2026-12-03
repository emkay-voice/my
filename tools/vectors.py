"""The page and the devices must agree on the format. This makes files with
ovos-PHAL-plugin-sync (sealed by Python) and what merging them must give, for
tests/format.test.mjs; and checks a file the page sealed (tests/js-sealed.json,
written by that test) opens in Python.

    python tools/vectors.py make     # writes tests/vectors.json
    python tools/vectors.py check    # opens tests/js-sealed.json
"""
import base64
import json
import sys
from pathlib import Path

from ovos_phal_plugin_sync import crypto, journal

HERE = Path(__file__).resolve().parents[1] / "tests"
SECRET = base64.urlsafe_b64encode(bytes(range(32))).decode().rstrip("=")   # for tests only


def make():
    a = journal.Journal(journal.empty("aaaa", "Bedroom"))
    b = journal.Journal(journal.empty("bbbb", "Work PC"))
    for i in range(3):
        a.add_event("coach", "workout", {"n": i}, t=1000 + i)
    b.add_event("coach", "workout", {"n": 9}, t=2000)
    a.set("settings", "coach", "music", "funk", t=10)
    b.set("settings", "coach", "music", "reggae", t=20)
    a.set("settings", "coach", "same", "a", t=30)
    b.set("settings", "coach", "same", "b", t=30)        # a tie: the bigger member id wins
    a.set_flat("library", "ovos-skill-jamband", {"want": True, "t": 5})
    b.set_flat("library", "ovos-skill-jamband", {"want": False, "t": 6})
    order = b.add_order("aaaa", "install", "ovos-skill-exercise-coach")
    a.applied(order["id"])
    c = journal.Journal(journal.empty("cccc", "Old tablet"))
    c.add_event("coach", "workout", {"n": 7}, t=500)
    c.data["seen"] = 600
    a.set_flat("removed", "cccc", {"t": 700})           # taken off the list: hidden, its event counts
    b.set_flat("removed", "aaaa", {"t": 5})             # but a wrote after that: still shown
    a.describe({"ovos-skill-coach": {"v": "0.1.0", "id": "coach"}}, {"coach": {"skillMetadata": {"sections": []}}})
    a.data["seen"], b.data["seen"] = 800, 900
    files = [a.data, b.data, c.data]
    view = journal.merge(files)
    out = {"secret": SECRET, "group": crypto.group_id(SECRET),
           "sealed": [base64.b64encode(crypto.seal(SECRET, json.dumps(f, ensure_ascii=False).encode())).decode()
                      for f in files],
           "expect": {"events": [e["id"] for e in view["events"]],
                      "settings": {g: {k: e["v"] for k, e in es.items()} for g, es in view["settings"].items()},
                      "library": {k: e["want"] for k, e in view["library"].items()},
                      "applied": sorted(view["applied"]),
                      "devices": [[d["name"], d["skills"]] for d in view["devices"]]}}
    (HERE / "vectors.json").write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")


def check():
    got = json.loads((HERE / "js-sealed.json").read_text())
    data = json.loads(crypto.unseal(got["secret"], base64.b64decode(got["sealed"])))
    assert data == got["plain"], "the page's file opens in Python as it was"
    print("ok: Python opens what the page sealed")


if __name__ == "__main__":
    {"make": make, "check": check}[sys.argv[1]]()
