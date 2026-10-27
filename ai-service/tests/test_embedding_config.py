from app.rag.policy_indexer import normalize_model_name


def test_short_model_name_is_qualified():
    assert normalize_model_name("all-MiniLM-L6-v2") == "sentence-transformers/all-MiniLM-L6-v2"


def test_qualified_name_is_unchanged():
    name = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
    assert normalize_model_name(name) == name


def test_blank_falls_back_to_default():
    assert normalize_model_name("  ") == "sentence-transformers/all-MiniLM-L6-v2"
