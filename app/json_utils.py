import json


def safe_json(value):
    """Serialize values as JSON literals for inline scripts."""
    if value is None:
        serialized = "null"
    elif isinstance(value, str):
        serialized = json.dumps(value, ensure_ascii=False)
    else:
        serialized = json.dumps(value, ensure_ascii=False, default=str)
    return (
        serialized
        .replace("<", "\\u003c")
        .replace(">", "\\u003e")
        .replace("&", "\\u0026")
        .replace("'", "\\x27")
    )
