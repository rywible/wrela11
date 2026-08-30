# Wrela language and tooling

`wrela/` is the home of language semantics, compiler and search implementation, Wrela releases, certification tooling, and host tooling.

This module consumes the public corpus protocol or client and exact released kernel identities. It does not import private Required Checker or corpus-platform implementation details. A reviewed, versioned release in this module is what endorses an official Wrela Semantic Root.

From this directory, run:

```sh
./check
```

The cutover establishes this module check entry point; later Wrela slices extend it with their module-owned validation.
