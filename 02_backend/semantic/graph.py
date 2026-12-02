"""Read-only graph projection of the published AML semantic model."""

import json

from semantic.model_loader import model_mapping, ontology, ossie_ontology, semantic_model


def _helios(item: dict) -> dict:
    for extension in item.get("custom_extensions") or []:
        if extension.get("vendor_name") == "HELIOS":
            try:
                data = json.loads(extension.get("data") or "{}")
                return data if isinstance(data, dict) else {}
            except ValueError:
                return {}
    return {}


def _expression(item: dict) -> str:
    dialects = (item.get("expression") or {}).get("dialects") or [{}]
    return dialects[0].get("expression", "")


def _concept_bindings() -> dict[str, dict]:
    """Datasets and metric each ontology concept is bound to by the mapping document."""
    from semantic.model_loader import concept_id
    bindings: dict[str, dict] = {}

    def walk(node, found):
        if isinstance(node, dict):
            expr = node.get("expression")
            if isinstance(expr, str) and "." in expr:
                found.add(expr.partition(".")[0])
            for value in node.values():
                walk(value, found)
        elif isinstance(node, list):
            for value in node:
                walk(value, found)

    for entry in model_mapping().get("concept_mappings") or []:
        found: set[str] = set()
        walk(entry.get("object_mappings") or [], found)
        bindings[concept_id(entry["concept"])] = {"datasets": sorted(found), "metric": entry.get("metric")}
    return bindings


def model_graph() -> dict:
    """Keep visualized edges tied to declared Ossie-style field relationships."""
    source = semantic_model()
    concepts = ontology()
    bindings = _concept_bindings()
    model = (source.get("semantic_model") or [{}])[0]
    datasets = model.get("datasets") or []
    names = {item["name"] for item in datasets if item.get("name")}
    nodes = [
        {
            "id": item["name"],
            "label": item["name"].replace("_", " ").title(),
            "source": item.get("source", ""),
            "description": item.get("description", ""),
            "primary_key": item.get("primary_key") or [],
            "fields": [
                {"name": field["name"], "description": field.get("description", ""),
                 "label": field.get("label", field["name"]), "datatype": field.get("datatype", ""),
                 "role": _helios(field).get("role", ""), "is_time": bool((field.get("dimension") or {}).get("is_time"))}
                for field in item.get("fields") or [] if field.get("name")
            ],
        }
        for item in datasets if item.get("name")
    ]
    edges = []
    for relation in model.get("relationships") or []:
        origin, target = relation.get("from", ""), relation.get("to", "")
        from_dataset, _, _ = origin.partition(".")
        to_dataset, _, _ = target.partition(".")
        if from_dataset not in names or to_dataset not in names:
            continue
        edges.append({
            "id": relation["name"],
            "source": from_dataset,
            "target": to_dataset,
            "from_field": origin,
            "to_field": target,
            "description": relation.get("description", ""),
            "kind": "declared_join",
        })
    return {
        "version": source.get("version"),
        "model": model.get("name"),
        "nodes": nodes,
        "edges": edges,
        "metrics": [
            {"id": item["name"], "description": item.get("description", ""),
             "expression": _expression(item), "datatype": item.get("datatype", ""),
             "dataset": _helios(item).get("dataset", ""), "grain": _helios(item).get("grain", ""),
             "unit": _helios(item).get("unit", ""), "concept": _helios(item).get("concept", "")}
            for item in model.get("metrics") or [] if item.get("name")
        ],
        "ontology": {
            "version": concepts.get("ontology_version"),
            "name": ossie_ontology().get("name"),
            "concepts": [
                {"id": item["id"], "label": item.get("label", item["id"]),
                 "definition": item.get("definition", ""),
                 "synonyms": item.get("synonyms") or [],
                 **bindings.get(item["id"], {"datasets": [], "metric": None})}
                for item in concepts.get("concepts") or [] if item.get("id")
            ],
            "relations": [
                {"id": item["id"], "source": item["from"], "target": item["to"],
                 "description": item.get("definition", ""), "multiplicity": item.get("multiplicity", "")}
                for item in concepts.get("relations") or []
                if item.get("id") and item.get("from") and item.get("to")
            ],
        },
    }
