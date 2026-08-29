# Use one canonical binary encoding for formal authority

Every Formal Corpus node has exactly one authoritative Canonical Encoding in a length-delimited binary format; human-readable proof text, diagnostics, and visualizations are non-authoritative projections. Required Checkers reject alternate, ambiguous, or malformed encodings instead of normalizing them, ensuring that content identity and Independent Replay are functions of the exact same bytes.
