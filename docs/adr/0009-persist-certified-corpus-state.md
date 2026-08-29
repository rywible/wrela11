# Persist certified corpus state instead of replaying it at startup

Wrela will store accepted Formal Corpus nodes in a persistent, content-addressed Certified Corpus State and access them lazily, so checking a new Proof does not load or replay the existing corpus. A fresh installation may independently replay the corpus once, while transported snapshots may authenticate a Corpus Root with a signature; such signatures establish provenance of the snapshot rather than mathematical truth, and full replay remains possible without any signing secret.
