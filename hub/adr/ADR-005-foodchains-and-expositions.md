# ADR-005: Foodchains and Exposition Branch Isolation

## Context
Domain-specific dataset intake requires isolated schema rules without contaminating main baseline contracts.

## Decision
Keep generic contracts on `main`. Dataset onboarding occurs in isolated exposition branches (`exposition/*`), merging to `main` only after passing foodchain compliance checks.
