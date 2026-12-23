"""Threshold definitions for analytics quality gates."""

DEFAULT_THRESHOLDS = {
    "doc_hash_prefix_checksum_match_pct": 95.0,
    "field_dropout_tolerance_pct": 10.0,
    "new_field_detection_window_days": 7,
}

VALID_SCHEMA_VERSIONS = ["v1", "v2", "v3"]


def validate_thresholds(thresholds: dict) -> bool:
    """Validate that threshold values are within acceptable ranges."""
    for key, value in thresholds.items():
        if key == "doc_hash_prefix_checksum_match_pct":
            if not (0.0 <= value <= 100.0):
                return False
        elif key == "field_dropout_tolerance_pct":
            if not (0.0 <= value <= 50.0):
                return False
    return True


def get_thresholds(schema_version: str = "v1") -> dict:
    """Get thresholds for a specific schema version."""
    base = DEFAULT_THRESHOLDS.copy()
    
    # Override thresholds per schema version
    version_overrides = {
        "v2": {"doc_hash_prefix_checksum_match_pct": 90.0},
        "v3": {"field_dropout_tolerance_pct": 15.0},
    }
    
    if schema_version in version_overrides:
        base.update(version_overrides[schema_version])
    
    return base
