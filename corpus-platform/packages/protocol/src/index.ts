export const AUTHORING_PROTOCOL_VERSION = "1.0" as const;

export type AuthoringProtocolVersion = typeof AUTHORING_PROTOCOL_VERSION;

export interface OperationRequest {
  readonly authoringProtocolVersion: string;
  readonly operation: string;
  readonly input: unknown;
}

export interface SuccessOutcome {
  readonly kind: "success";
  readonly code: "ok";
}

export interface DiagnosticOutcome {
  readonly kind: "diagnostic";
  readonly code:
    | "invalid_request"
    | "unsupported_authoring_protocol"
    | "operation_not_supported"
    | "invalid_operation_input";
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
  readonly stage: "request_validation";
  readonly observedCorpusRoot: string;
  readonly diagnostic: OperationDiagnostic;
}

export type OperationEnvelope<Result = unknown> =
  | SuccessEnvelope<Result>
  | DiagnosticEnvelope;
