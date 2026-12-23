"""Base interface for schema upcasters."""

from abc import ABC, abstractmethod


class SchemaMigrationError(Exception):
    """Raised when a schema migration fails validation."""
    pass


class BaseUpcaster(ABC):
    """Abstract base class for schema upcasters.
    
    Each upcaster represents a single hop in the schema evolution chain (v1 -> v2, etc.).
    """
    
    def __init__(self, source_schema: dict, target_schema: dict):
        self.source_schema = source_schema
        self.target_schema = target_schema
    
    @abstractmethod
    def can_migrate(self, record: dict) -> bool:
        """Check if a record from the source schema can be migrated to the target schema."""
        pass
    
    @abstractmethod
    def migrate(self, record: dict) -> dict:
        """Transform a record from source schema to target schema."""
        pass
    
    def validate_migration_result(self, migrated: dict) -> None:
        """Validate that the migrated record conforms to the target schema."""
        # Simple validation - extend as needed
        if not isinstance(migrated, dict):
            raise SchemaMigrationError("Migrated result is not a dictionary")
