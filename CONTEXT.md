# Wrela

Wrela is a general-purpose systems-language project in which source states allowed behavior as relations and asks search to produce certified executable realizations. Its language meaning, mathematical knowledge, and target models share a ZF-rooted formal universe.

## Language

**Relation**:
A formal object describing allowed combinations of values, states, and observable event traces. A Relation neither promises executability nor demands a mechanism.

**Surface Syntax**:
The canonical set-coded parse of exact Wrela source bytes under a Semantic Root. It retains identifier spellings and lexical structure before names and types are resolved.

**Semantic Core**:
The canonical, name-resolved, target-neutral formal meaning elaborated from Surface Syntax. It contains Relations, Claims, and Solve Demands but no Mechanisms or search guidance.
_Avoid_: Compiler IR

**Semantic Trace**:
A non-authoritative explanation of the checked path from exact source bytes through Surface Syntax and Semantic Core to Relations, Solve Demands, Claims, Proofs, and selected Mechanisms.

**Solve Demand**:
A target-neutral requirement to realize a Relation for designated runtime inputs. An ordinary Solve Demand requires termination with one allowed behavior for every input satisfying its optional Precondition.
_Avoid_: Function definition, compiler hint

**Precondition**:
A relation delimiting the runtime inputs for which a Solve Demand promises total realization. A caller must establish it; inputs outside it never acquire undefined behavior implicitly.

**Mechanism**:
An executable formal object whose operational behavior may realize a Relation. Application source does not supply Mechanisms or non-semantic guidance for finding them.
_Avoid_: Meaning, specification

**Event Trace**:
A relation-visible sequence of interactions with an environment. It describes observable effects without prescribing the target operations that realize them.

## Formal Knowledge

**Formal Object**:
Mathematical content identified independently of human-facing names. Relations, source bytes, target models, and machine bytes are Formal Objects.
_Avoid_: Named definition

**Derived Object**:
A content-identified Formal Object characterized from existing Formal Objects. It becomes available as a compact formal constant only after a Proof establishes that the characterization has exactly one witness; any human-facing label remains a separate Name Binding.

**Claim**:
A proposition about Formal Objects. A Claim has no authority merely because it exists or has a name, and multiple distinct Proofs may establish the same Claim.

**Proof**:
A canonical derivation accepted by every Required Checker as establishing a Claim from its declared dependencies and foundation.

**Proof Tape**:
The canonical linear sequence of primitive derivation steps whose final judgment establishes a Claim. It carries explicit logical context and content references but no human-facing names.

**Canonical Encoding**:
The single authoritative binary representation of a Formal Corpus node. Alternative or malformed encodings are invalid rather than aliases for the same content.

**Authoring Model**:
A typed, non-authoritative representation from which tooling constructs canonical Formal Corpus candidates. It uses named binders, request-local handles, and exact identities for accepted dependencies so authors need not assemble binary tags, widths, ordering, hashes, or de Bruijn indices manually.

**Candidate Bundle**:
A self-contained authoring request containing an acyclic set of candidate Claims, Derived Objects, and Proofs plus exact references to accepted dependencies. A Candidate Bundle may be checked or proposed for dependency-ordered Corpus Admission against live Certified Corpus State, but it is not Formal Corpus content and failed checking does not retain it.

**Checker Contract**:
The implementation-independent canonical proof format and validation rules that determine acceptance of Formal Objects and Proofs against first-order logic, equality, ZF, and their declared dependencies. It is Wrela's formal authority; no Checker or external proof assistant defines it.

**Checker**:
An implementation of the Checker Contract. It validates canonical content but neither searches for Proofs nor consults names or search metadata.
_Avoid_: Prover, compiler, authority

**Required Checker**:
A Checker whose acceptance is mandatory before a derivation becomes a Proof and enters Certified Corpus State.

**Independent Replay**:
Acceptance of the same canonical content by Required Checkers independently written in different languages and, where feasible, built through different compiler backends.

**Checker Divergence**:
An infrastructure failure in which Required Checkers disagree about the same canonical content or resulting Corpus Root. It grants no formal status and leaves Certified Corpus State unchanged.

**Foundation Root**:
The exact logical rules, equality rules, ZF axioms, and ZF schema rules permitted at the leaves of the Formal Corpus dependency graph. A different foundational axiom set has a different Foundation Root.

**Name Binding**:
An optional association from a human-facing label to a Formal Object, Claim, or Proof. Pinned semantic bindings interpret Wrela source; mutable catalog aliases are scoped and resolve to exact target identities for discovery, and neither changes the referenced content.
_Avoid_: Definition, when referring only to assigning a name

**Semantic Root**:
The immutable selection of Formal Objects and pinned semantic bindings that determines the meaning of one formally specified language version. Anyone may construct a Semantic Root, but the Wrela project endorses one only through a reviewed, versioned `wrela11` release declaration. Hosting or cataloging a Semantic Root does not endorse it.

**Formal Corpus**:
The Wrela-owned, language-neutral checked graph of Formal Objects, proved Claims, their Proofs, certified Realizations, and their dependencies. Names, conjectures, incomplete work, failed candidates, and search state are outside the Formal Corpus.
_Avoid_: Trusted database, namespace

**Certified Corpus State**:
A persistent, content-addressed view of Formal Corpus nodes already accepted under identified checking rules and dependencies. It lets later Proofs reuse accepted Claims without replaying their derivations.

**Acceptance Journal**:
The canonical append-only sequence of successful unanimous Corpus Admissions. Its order identifies a Certified Corpus State but does not affect the content identity or truth of admitted Formal Objects, Claims, or Proofs.

**Corpus Root**:
An algorithm-tagged Merkle checkpoint committing to the count and ordered history of one Acceptance Journal. Persistence or a signature can authenticate which state is being reused, but the digest does not itself establish the truth of its Claims.

**Corpus Admission**:
The storage and publication decision to retain a Proof in Wrela's official Formal Corpus. It affects availability and discovery rather than the Proof's formal content or authority.

**Search Overlay**:
Non-authoritative names, rankings, provenance, measurements, and other metadata used to discover useful Formal Corpus nodes. Durable catalog records preserve authored metadata; disposable indexes derived from those records and the Formal Corpus may be deleted and rebuilt without changing either.

## Realization

**Realization**:
An established Claim that a Mechanism satisfies a Solve Demand under an explicit Target Profile and environment, backed by a Proof.

**Certification Manifest**:
The retained formal record connecting exact source identity, Semantic Root, Target Profile, selected Mechanism, Proof, and Corpus Root for one build. It is separate from the runtime bytes.

**Target Model**:
A formal machine that decodes target bytes and defines their operational behavior. Architecture names are labels for discovery, not Target Model identities.

**Host Profile**:
The operating-system and runtime contract through which a Mechanism is invoked and interacts with its environment. Different Host Profiles may use the same Target Model.

**Target Profile**:
A formal composition of a Target Model, ABI, value representation, Host Profile, and environmental assumptions that determines how target bytes are executed, invoked, and observed.

**Current Frontier**:
The currently known nondominated certified Mechanisms for a Solve Demand and Target Profile under a search profile. It is not a claim of global Pareto optimality, and any member may be selected for execution.

**Online Search**:
Bounded search performed for a particular Solve Demand against available Formal Corpus knowledge, producing a Current Frontier.

**Offline Mining**:
Open-ended search that contributes newly checked Proofs and Realizations to the Formal Corpus, allowing unchanged source to gain better realizations later.

## Search Outcomes

**Realized**:
A search outcome reporting at least one certified Mechanism for the requested Solve Demand and Target Profile.

**Unknown**:
A search outcome reporting that no certified Mechanism was found within the completed search. It makes no Claim that a Mechanism does not exist.
_Avoid_: Impossible, unrealizable

**No Realization Within**:
A proved Claim that no Mechanism realizes a Solve Demand within an explicitly identified finite candidate universe.
_Avoid_: Impossible

**Invalid**:
A result reporting that source or a realization task is not formally admissible, rather than that search failed.
