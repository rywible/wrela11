# Integration

`integration/` owns cross-boundary and release-gate tests. It may compose released public surfaces from `kernel/`, `corpus-platform/`, and `wrela/`, but it is test orchestration only and exposes no production library.

The Semantic Root release trace gate calls the public corpus CLI, resolves its endorsed Wrela version against retained content-addressed declarations, and verifies the exact root and manifest version. It also keeps physical object-store layout out of the public compatibility trace.

From this directory, run:

```sh
./check
```

This check validates the cutover's four top-level module boundaries. Later integration slices add black-box workflows without duplicating production authority here.
