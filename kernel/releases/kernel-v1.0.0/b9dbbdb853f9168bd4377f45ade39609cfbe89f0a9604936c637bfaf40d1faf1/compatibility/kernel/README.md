# Kernel

`kernel/` owns Wrela's formal-authority implementation: the Checker Contract, the independent Rust and pure-Go Required Checkers, canonical conformance vectors, local Certified Corpus State operations, and complete replay evidence.

The kernel does not depend on `corpus-platform/`, `wrela/`, or `integration/` production code. The two Required Checkers share only the written Checker Contract and conformance vectors, not parsers, validation logic, stores, or in-memory representations. Kernel releases and the other modules' adoption of them remain separate changes.

From this directory, run:

```sh
./check
```

That command builds both Required Checkers independently and runs the complete formal-authority replay and regression suite.
