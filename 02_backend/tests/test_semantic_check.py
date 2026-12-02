"""The checked-in semantic layer passes the Ossie-subset, ontology and mapping checks; broken copies fail."""
import copy

import semantic.check_semantic as check


def test_checked_in_semantic_layer_is_consistent():
    assert check.main() == 0


def test_checker_rejects_unsupported_metric_and_dangling_mapping():
    model = check.load(check.MODELS[0])
    broken = copy.deepcopy(model)
    broken["metrics"][0]["expression"] = {"dialects": [{"dialect": "ANSI_SQL", "expression": "SUM(transaction.amount) * 2"}]}
    broken["relationships"][0]["to_columns"] = ["no_such_column"]
    errors = []
    tables, metrics = check.check_model("broken", broken, errors)
    assert any("unsupported metric expression" in e for e in errors)
    assert any("dangling to side" in e for e in errors)
    mapping = copy.deepcopy(check.load(check.MAPPING))
    mapping["concept_mappings"][0]["object_mappings"][0]["referent_mappings"][0]["expression"] = "customer.missing"
    concepts, rels = check.check_ontology(check.load(check.ONTOLOGY), [])
    errors = []
    check.check_mapping(mapping, model, *check.check_model("ok", model, [])[:2], concepts, rels, errors)
    assert any("customer.missing is not a Dataset.Field" in e for e in errors)
