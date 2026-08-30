# Corpus platform

`corpus-platform/` is the home of the Authoring Model, public corpus protocol, clients, hosted corpus service, MCP adapter, agent skill, and deployment configuration.

This module may consume only an explicitly adopted kernel release through the public Required Checker process protocol. It must not import Checker source, private parsers, validation logic, internal representations, or stores, and it must not import Wrela compiler or semantic internals.

From this directory, run:

```sh
./check
```

The cutover establishes this module check entry point; later corpus-platform slices extend it with their module-owned validation.
