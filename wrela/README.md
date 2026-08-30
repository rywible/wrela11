# Wrela language and tooling

`wrela/` is the home of language semantics, compiler and search implementation, Wrela releases, certification tooling, and host tooling.

This module consumes the public corpus protocol or client and exact released kernel identities. It does not import private Required Checker or corpus-platform implementation details. A reviewed, versioned release in this module is what endorses an official Wrela Semantic Root.

## Semantic Root release declarations

Release declarations live in `releases/` under a filename derived from the SHA-256 digest of their exact bytes. Each declaration binds one `wrelaVersion` to one exact `semanticRoot` under one `semanticRootManifestVersion`. Existing declaration files are retained; a new release adds a new content-addressed declaration rather than changing the meaning of an existing version.

The module check verifies declaration content identities, field shapes, and unique Wrela versions. Hosting, constructing, cataloging, or naming a Semantic Root does not create a declaration and therefore does not endorse that root. The `wrela-fixture-v1` declaration is the milestone's deterministic release fixture; it endorses its fixture root for that fixture version without claiming a production deployment.

From this directory, run:

```sh
./check
```

The cutover establishes this module check entry point; later Wrela slices extend it with their module-owned validation.
