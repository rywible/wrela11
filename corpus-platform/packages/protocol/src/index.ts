export const AUTHORING_PROTOCOL_VERSION = "1.0" as const;

export const CORE_DIAGNOSTIC_CODES = [
  "invalid_request",
  "unsupported_authoring_protocol",
  "operation_not_supported",
  "invalid_operation_input",
  "operation_failed",
] as const;

export const COMPATIBILITY_DIAGNOSTIC_CODES = [
  "invalid_write_preconditions",
  "checker_contract_mismatch",
  "foundation_root_mismatch",
  "semantic_root_manifest_version_mismatch",
  "semantic_root_mismatch",
  "search_overlay_schema_mismatch",
] as const;

export { isJsonRecord } from "./json.ts";

export type AuthoringProtocolVersion = typeof AUTHORING_PROTOCOL_VERSION;
export type CoreDiagnosticCode = (typeof CORE_DIAGNOSTIC_CODES)[number];
export type CompatibilityDiagnosticCode =
  (typeof COMPATIBILITY_DIAGNOSTIC_CODES)[number];

export interface OperationRequest {
  readonly authoringProtocolVersion: string;
  readonly operation: string;
  readonly extensions?: ProtocolExtensions;
  readonly writePreconditions?: WritePreconditions;
  readonly input: unknown;
}

export type ProtocolExtensions = Readonly<Record<string, unknown>>;

export interface WritePreconditions {
  readonly checkerContractId: string;
  readonly foundationRoot: string;
  readonly semanticRootManifestVersion: string;
  readonly semanticRoot: string;
  readonly searchOverlaySchema?: string;
  readonly extensions?: ProtocolExtensions;
}

export interface SuccessOutcome {
  readonly kind: "success";
  readonly code: "ok";
}

export interface DiagnosticOutcome {
  readonly kind: "diagnostic";
  readonly code: string;
}

export interface OperationDiagnostic {
  readonly path: readonly (string | number)[];
  readonly expected?: string;
  readonly actual?: unknown;
  readonly explanation: string;
}

export interface SuccessEnvelope<Result = unknown> {
  readonly authoringProtocolVersion: AuthoringProtocolVersion;
  readonly operation: string;
  readonly outcome: SuccessOutcome;
  readonly stage: "complete";
  readonly observedCorpusRoot: string;
  readonly result: Result;
}

export interface DiagnosticEnvelope {
  readonly authoringProtocolVersion: AuthoringProtocolVersion;
  readonly operation: string | null;
  readonly outcome: DiagnosticOutcome;
  readonly stage: string;
  readonly observedCorpusRoot: string;
  readonly diagnostic: OperationDiagnostic;
}

export type OperationEnvelope<Result = unknown> =
  | SuccessEnvelope<Result>
  | DiagnosticEnvelope;
