# ADR-003: Nightmare-First Foodchain Verification

## Context
Upstream feeds break silently via rate limits, schema drift, and truncated payloads.

## Decision
All system changes must pass synthetic edge-case test suites ("foodchains") under `contracts/foodchains/` (such as N1 clean batches and N2 drift/429 scenarios) before merging into `main`.
