# -*- coding: utf-8 -*-
"""Roda o apagar_codigo.py original contra o MESMO Zendesk simulado do teste TS.

Uso: py -3 paridade_apagar.py <pasta do script> <estado.json> <codigo>
Imprime, na ultima linha, um JSON com o plano e a sequencia de DELETEs.
"""
import io
import json
import os
import sys
import tempfile
import contextlib

pasta, arq_estado, codigo = sys.argv[1], sys.argv[2], sys.argv[3]
sys.path.insert(0, pasta)
import apagar_codigo  # noqa: E402
from provisioner.client import ZendeskError  # noqa: E402

estado = json.load(open(arq_estado, encoding="utf-8"))
COLS = {
    "brands": "brands", "ticket_forms": "ticket_forms", "ticket_fields": "ticket_fields", "groups": "groups",
    "triggers": "triggers", "trigger_categories": "trigger_categories", "macros": "macros", "views": "views",
    "group_slas/policies": "group_sla_policies", "business_hours/schedules": "schedules",
}
deletes = []


def localizar(path):
    p = path.split("?")[0].strip("/")
    if p.endswith(".json"):
        p = p[:-5]
    base, _, rid = p.rpartition("/")
    return COLS.get(base), int(rid)


class Fake:
    def get(self, url):
        if url.startswith("/users/me.json"):
            if not estado["me"]:
                raise ZendeskError(401, "Couldn't authenticate you", url)
            return {"user": estado["me"]}
        if url.startswith("/trigger_categories"):
            return {"trigger_categories": estado["trigger_categories"], "meta": {"has_more": False}, "links": {}}
        raise AssertionError("GET nao simulado: " + url)

    def put(self, url, body):
        return {}

    def delete(self, url):
        chave, rid = localizar(url)
        lista = estado[chave]
        for i, x in enumerate(lista):
            if x["id"] == rid:
                del lista[i]
                deletes.append(url)
                return {}
        raise ZendeskError(404, "RecordNotFound", url)


def paginate(client, path, key):
    return list(estado[key])


apagar_codigo.get_client = lambda: (Fake(), "fake")
apagar_codigo.paginate = paginate
apagar_codigo.ROOT = tempfile.mkdtemp()
sys.argv = ["apagar_codigo.py", codigo, "--tudo", "--aplicar"]
saida = io.StringIO()
with contextlib.redirect_stdout(saida):
    apagar_codigo.main()
print(json.dumps({"deletes": deletes, "saida": saida.getvalue()}, ensure_ascii=False))
