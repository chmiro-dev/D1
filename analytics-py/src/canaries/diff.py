"""Diff-based schema change detection."""

from dataclasses import dataclass, field
from typing import Optional


@dataclass
class FieldChange:
    """Represents a change detected in a single field."""
    field_name: str
    old_type: Optional[str]
    new_type: Optional[str]
    added: bool = False
    removed: bool = False
    type_changed: bool = False
    
    def __str__(self) -> str:
        if self.added:
            return f"+ {self.field_name} ({self.new_type})"
        elif self.removed:
            return f"- {self.field_name} ({self.old_type})"
        elif self.type_changed:
            return f"~ {self.field_name}: {self.old_type} -> {self.new_type}"
        else:
            return f"@ {self.field_name}"


@dataclass
class DiffResult:
    """Result of comparing two schema versions."""
    source_schema: dict
    target_schema: dict
    added_fields: list[str] = field(default_factory=list)
    removed_fields: list[str] = field(default_factory=list)
    type_changes: list[str] = field(default_factory=list)
    checksum_match_pct: float = 100.0
    
    @property
    def all_changes(self) -> list[FieldChange]:
        """Get all detected field changes as FieldChange objects."""
        changes = []
        for fname in set(self.source_schema.keys()) | set(self.target_schema.keys()):
            old_type = self.source_schema.get(fname, {}).get("type")
            new_type = self.target_schema.get(fname, {}).get("type")
            
            if fname not in self.source_schema and fname in self.target_schema:
                changes.append(FieldChange(field_name=fname, added=True, new_type=new_type))
            elif fname in self.source_schema and fname not in self.target_schema:
                changes.append(FieldChange(field_name=fname, removed=True, old_type=old_type))
            elif old_type != new_type:
                changes.append(FieldChange(
                    field_name=fname, 
                    old_type=old_type, 
                    new_type=new_type,
                    type_changed=True
                ))
        return changes
    
    def is_within_tolerance(self, tolerance_pct: float = 10.0) -> bool:
        """Check if drift is within acceptable tolerance."""
        drift_pct = 100.0 - self.checksum_match_pct
        return drift_pct <= tolerance_pct


def compute_checksum_diff(source_schema: dict, target_schema: dict) -> DiffResult:
    """Compute the diff between two schema versions using hash-based comparison."""
    source_keys = set(source_schema.keys())
    target_keys = set(target_schema.keys())
    
    added = target_keys - source_keys
    removed = source_keys - target_keys
    
    # Simplified checksum calculation
    def field_hash(name: str) -> str:
        return name
    
    source_hashes = {field_hash(k): v for k, v in source_schema.items()}
    target_hashes = {field_hash(k): v for k, v in target_schema.items()}
    
    match_count = len(source_keys & target_keys)
    total_fields = max(len(source_keys), len(target_keys))
    checksum_match_pct = (match_count / total_fields * 100.0) if total_fields > 0 else 100.0
    
    return DiffResult(
        source_schema=source_schema,
        target_schema=target_schema,
        added_fields=list(added),
        removed_fields=list(removed),
        checksum_match_pct=checksum_match_pct
    )
