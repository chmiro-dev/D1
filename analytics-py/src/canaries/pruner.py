"""Schema pruning for old versions and retained snapshots."""

from datetime import datetime, timedelta
from typing import Optional


class Pruner:
    """Manages schema version lifecycle - prunes old versions, retains recent ones."""
    
    def __init__(
        self,
        max_versions: int = 3,
        retention_window_days: int = 7,
        prune_on_startup: bool = True
    ):
        self.max_versions = max_versions
        self.retention_window_days = retention_window_days
        self.versions: dict[str, dict] = {}
    
    def register_version(self, version_id: str, metadata: Optional[dict] = None) -> None:
        """Register a new schema version."""
        if len(self.versions) >= self.max_versions:
            self.prune_old()
        
        self.versions[version_id] = {
            "registered_at": datetime.utcnow().isoformat(),
            "metadata": metadata or {},
        }
    
    def prune_old(self) -> list[str]:
        """Remove versions outside retention window or exceeding max_versions."""
        cutoff = datetime.utcnow() - timedelta(days=self.retention_window_days)
        pruned: list[str] = []
        
        for version_id, info in self.versions.items():
            registered_at = datetime.fromisoformat(info["registered_at"])
            if registered_at < cutoff:
                del self.versions[version_id]
                pruned.append(version_id)
        
        # Also enforce max_versions limit after pruning by time
        while len(self.versions) > self.max_versions:
            oldest = min(
                self.versions.keys(),
                key=lambda v: datetime.fromisoformat(self.versions[v]["registered_at"])
            )
            del self.versions[oldest]
        
        return pruned
    
    def is_version_active(self, version_id: str) -> bool:
        """Check if a version is currently retained."""
        return version_id in self.versions
    
    def get_active_versions(self) -> list[str]:
        """Get list of currently active (non-pruned) versions."""
        return list(self.versions.keys())
    
    def clear(self) -> None:
        """Clear all registered versions."""
        self.versions.clear()
