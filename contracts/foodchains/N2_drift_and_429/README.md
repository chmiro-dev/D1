# N2: Drift and 429 Foodchain

## Purpose

Testbed for validating schema drift detection and HTTP 429 rate limit handling.

## Expected Behavior

- `manifest.expected.json` shows partial quarantine status when valid_count < raw_count.
- `quarantine.sample.jsonl` contains JSON payloads that triggered schema violations or exceeded rate limits.

## Usage

Run foodchain compliance checks against this branch before merging to main. Ensure all quarantine payloads are reviewed and either accepted with schema updates or rejected cleanly.
