"""Load the small, versioned AML semantic contract from repository YAML."""
from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml


PROJECT_ROOT = Path(__file__).resolve().parents[2]
SEMANTIC_ROOT = PROJECT_ROOT / "semantic"


def contract_sources() -> list[dict[str, str]]:
    """Publish only the checked-in semantic contracts, never arbitrary files."""
    contracts = [
        ("aml_regulation.ossie.yaml", "Regulatory semantic model",
         "Regulations, requirements and related business concepts in the Ossie 0.2.0.dev0 subset."),
        ("aml_regulatory_requirements.yaml", "Regulatory requirement summaries",
         "Our source-linked requirement records that the regulatory model declares as its requirement dataset."),
        ("aml_semantic_model.ossie.yaml", "AML semantic model (Ossie 0.2.0.dev0)",
         "Our AML example: datasets, fields, relationships, metrics and AI guidance in the Ossie subset used by unstructured-data-ai-ready-v2. Checked by check_semantic.py; not an official Ossie validation."),
        ("aml_ontology.yaml", "AML ontology (Ossie Layer 4)",
         "Our business concepts, value types, relationships and synonyms in English and Chinese."),
        ("aml_model.mapping.yaml", "Ontology-to-model mapping",
         "Binds each ontology concept and relationship to fields, joins or metrics of the semantic model."),
        ("aml_context_registry.yaml", "AML investigation-context extension",
         "Our investigation intents, permitted concepts, interpretation limits and claim constraints."),
    ]
    return [{"filename": filename, "title": title, "description": description,
             "content": (SEMANTIC_ROOT / filename).read_text(encoding="utf-8")}
            for filename, title, description in contracts]


def _load_yaml(name: str) -> dict[str, Any]:
    with (SEMANTIC_ROOT / name).open(encoding="utf-8") as handle:
        value = yaml.safe_load(handle) or {}
    if not isinstance(value, dict):
        raise ValueError(f"Semantic contract {name} must contain a mapping")
    return value


def concept_id(name: str) -> str:
    """Runtime id of an ontology concept: KycDeclaration -> kyc_declaration, ObservedOutboundFlow30d -> observed_outbound_flow_30d."""
    return re.sub(r"(?<=[a-z])(?=[A-Z0-9])|(?<=[0-9])(?=[A-Z])", "_", name).lower()


def _description(item: dict[str, Any]) -> str:
    """Relationship descriptions are carried in the HELIOS extension (Ossie relationships have none)."""
    for extension in item.get("custom_extensions") or []:
        try:
            data = json.loads(extension.get("data") or "{}")
        except ValueError:
            continue
        if isinstance(data, dict) and data.get("description"):
            return data["description"]
    return item.get("description", "")


@lru_cache(maxsize=1)
def ossie_model() -> dict[str, Any]:
    """The checked-in Ossie 0.2.0.dev0 semantic model, unmodified."""
    return _load_yaml("aml_semantic_model.ossie.yaml")


@lru_cache(maxsize=1)
def semantic_model() -> dict[str, Any]:
    """Legacy projection consumed by the resolver, graph and API: {version, semantic_model: [model]}.

    Relationship endpoints become "dataset.column" strings and descriptions come from the extension.
    """
    source = ossie_model()
    model = {key: value for key, value in source.items() if key != "version"}
    model["relationships"] = [
        {"name": rel["name"],
         "from": f"{rel['from']}.{rel['from_columns'][0]}",
         "to": f"{rel['to']}.{rel['to_columns'][0]}",
         "from_dataset": rel["from"], "to_dataset": rel["to"],
         "description": _description(rel)}
        for rel in source.get("relationships") or []
    ]
    return {"version": source.get("version"), "semantic_model": [model]}


@lru_cache(maxsize=1)
def ossie_ontology() -> dict[str, Any]:
    """The checked-in Ossie Layer 4 ontology, unmodified."""
    return _load_yaml("aml_ontology.yaml")


@lru_cache(maxsize=1)
def ontology() -> dict[str, Any]:
    """Legacy projection: business concepts with id/label/definition/synonyms and concept-to-concept relations.

    Concepts are the entity types; relations are entity-type relationships whose role is another entity type.
    """
    source = ossie_ontology()
    context = source.get("ai_context") or {}
    labels, synonyms = context.get("concept_labels") or {}, context.get("concept_synonyms") or {}
    entities = [item for item in source.get("ontology") or [] if item.get("type") == "EntityType"]
    names = {item["concept"] for item in entities}
    concepts, relations = [], []
    for item in entities:
        name = item["concept"]
        concepts.append({"id": concept_id(name), "label": labels.get(name, name),
                         "definition": item.get("description", ""),
                         "synonyms": list(synonyms.get(name) or [])})
        for rel in item.get("relationships") or []:
            target = ((rel.get("roles") or [{}])[0]).get("concept")
            if target in names:
                relations.append({"id": rel["name"], "from": concept_id(name), "to": concept_id(target),
                                  "definition": rel.get("description", ""),
                                  "multiplicity": rel.get("multiplicity", "")})
    return {"ontology_version": source.get("version"), "name": source.get("name"),
            "description": source.get("description"), "concepts": concepts, "relations": relations,
            "claim_constraints": context_registry().get("claim_constraints") or []}


@lru_cache(maxsize=1)
def model_mapping() -> dict[str, Any]:
    return _load_yaml("aml_model.mapping.yaml")


@lru_cache(maxsize=1)
def context_registry() -> dict[str, Any]:
    return _load_yaml("aml_context_registry.yaml")


def clear_cache() -> None:
    """Test/dev helper for reloading edited semantic files."""
    for loader in (ossie_model, semantic_model, ossie_ontology, ontology, model_mapping, context_registry):
        loader.cache_clear()
