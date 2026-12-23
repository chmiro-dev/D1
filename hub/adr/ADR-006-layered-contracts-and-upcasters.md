# ADR-006: Layered Schema Contracts and Explicit Upcasters

## Context
Schema evolution must remain non-breaking for analytical models.

## Decision
Enforce strict JSON Schema envelopes (`manifest.schema.json`, `field_policy.schema.json`, `canary_entry.schema.json`). Downstream schema adaptation relies on explicit single-hop upcasters ($v1 \to v2 \to v3$).
