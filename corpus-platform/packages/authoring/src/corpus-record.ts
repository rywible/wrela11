export const CORPUS_RECORD_KINDS = [
  "claim",
  "proof",
  "derived_object",
] as const;

export type CorpusRecordKind = (typeof CORPUS_RECORD_KINDS)[number];

export interface CorpusRecordReference {
  readonly kind: CorpusRecordKind;
  readonly identity: string;
}

export interface CanonicalBytes {
  readonly mediaType: "application/vnd.wrela.checker-contract-v1";
  readonly encoding: "base64";
  readonly byteLength: number;
  readonly data: string;
}

export interface CorpusAdmissionLocation {
  readonly generation: number;
  readonly journalLeafIndex: number;
  readonly requestPath: readonly (string | number)[];
}

export interface DerivedObjectCertification {
  readonly certifiedObject: CorpusRecordReference;
  readonly uniquenessClaim: CorpusRecordReference;
  readonly establishingProofs: readonly CorpusRecordReference[];
  readonly admission: CorpusAdmissionLocation;
  readonly canonicalBytes: CanonicalBytes;
}

export interface CorpusInspectionRecord extends CorpusRecordReference {
  readonly canonicalContent: Readonly<Record<string, unknown>>;
  readonly canonicalBytes: CanonicalBytes;
  readonly admission: CorpusAdmissionLocation;
  readonly declaredDependencies: readonly CorpusRecordReference[];
  readonly establishingProofs: readonly CorpusRecordReference[];
  readonly establishes?: CorpusRecordReference;
  readonly certification?: DerivedObjectCertification;
}

export interface CorpusInspectionSnapshot {
  readonly generation: number;
  readonly corpusRoot: string;
  readonly records: readonly CorpusInspectionRecord[];
}
