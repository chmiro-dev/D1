# ADR-001: Polyglot Architecture & Ingestion/Analytics Split

## Context
The pipeline requires high-throughput IO and rate-limiting pacing during raw ingest, alongside advanced statistical profiling, schema upcasting, and machine learning evaluation downstream.

## Decision
Split the architecture into two single-responsibility runtimes:
1. **Node.js Extraction Layer (`ingest-node`)**: Manages HTTP fetch operations, AIMD pacing, raw disk landing writes, schema gating, quarantine emissions, and batch manifest assembly.
2. **Python Analytics Layer (`analytics-py`)**: Manages analytical transforms, single-hop upcasters, statistical profiling, schema drift detection, and ML evaluation.
