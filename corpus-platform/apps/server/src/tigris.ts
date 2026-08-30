import { createHash } from "node:crypto";

import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import {
  ObjectStorePreconditionFailed,
  createOfficialCorpusRepository,
  type ConditionalObjectStore,
  type OfficialCorpusRepository,
  type ObjectWriteCondition,
} from "@wrela/corpus-platform";

export interface TigrisCredentials {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly sessionToken?: string;
}

export interface TigrisObjectStoreOptions {
  readonly bucket: string;
  readonly endpoint?: string;
  readonly region?: string;
  readonly forcePathStyle?: boolean;
  readonly credentials: TigrisCredentials;
}

export class TigrisObjectStoreError extends Error {
  constructor() {
    super("Tigris object operation failed");
    this.name = "TigrisObjectStoreError";
  }
}

export class TigrisConfigurationError extends Error {
  readonly code = "missing_configuration" as const;

  constructor() {
    super("Tigris server configuration is incomplete");
    this.name = "TigrisConfigurationError";
  }
}

function requiredConfiguration(value: string | undefined): string {
  if (value === undefined || value.length === 0) {
    throw new TigrisConfigurationError();
  }
  return value;
}

function isStatus(error: unknown, ...statuses: readonly number[]): boolean {
  return (
    error instanceof S3ServiceException &&
    error.$metadata.httpStatusCode !== undefined &&
    statuses.includes(error.$metadata.httpStatusCode)
  );
}

function isNamed(error: unknown, ...names: readonly string[]): boolean {
  return error instanceof S3ServiceException && names.includes(error.name);
}

export function createTigrisObjectStore(
  options: TigrisObjectStoreOptions,
): ConditionalObjectStore {
  const client = new S3Client({
    region: options.region ?? "auto",
    endpoint: options.endpoint ?? "https://t3.storage.dev",
    ...(options.forcePathStyle === undefined
      ? {}
      : { forcePathStyle: options.forcePathStyle }),
    credentials: options.credentials,
  });

  return {
    async getObject(key: string) {
      try {
        const result = await client.send(
          new GetObjectCommand({ Bucket: options.bucket, Key: key }),
        );
        if (result.Body === undefined || result.ETag === undefined) {
          throw new TigrisObjectStoreError();
        }
        return {
          bytes: await result.Body.transformToByteArray(),
          etag: result.ETag,
        };
      } catch (error) {
        if (isStatus(error, 404) || isNamed(error, "NoSuchKey", "NotFound")) {
          return null;
        }
        if (error instanceof TigrisObjectStoreError) {
          throw error;
        }
        throw new TigrisObjectStoreError();
      }
    },

    async putObject(
      key: string,
      bytes: Uint8Array,
      condition: ObjectWriteCondition,
    ) {
      try {
        const result = await client.send(
          new PutObjectCommand({
            Bucket: options.bucket,
            Key: key,
            Body: bytes,
            ContentType: "application/octet-stream",
            ChecksumSHA256: createHash("sha256").update(bytes).digest("base64"),
            ...(condition.kind === "absent"
              ? { IfNoneMatch: "*" }
              : { IfMatch: condition.etag }),
          }),
        );
        if (result.ETag === undefined) {
          throw new TigrisObjectStoreError();
        }
        return { etag: result.ETag };
      } catch (error) {
        if (
          isStatus(error, 409, 412) ||
          isNamed(error, "PreconditionFailed", "ConditionalRequestConflict")
        ) {
          throw new ObjectStorePreconditionFailed();
        }
        if (error instanceof TigrisObjectStoreError) {
          throw error;
        }
        throw new TigrisObjectStoreError();
      }
    },
  };
}

export function createTigrisOfficialCorpusRepository(
  options: TigrisObjectStoreOptions,
): OfficialCorpusRepository {
  return createOfficialCorpusRepository(createTigrisObjectStore(options));
}

export function createTigrisObjectStoreFromEnvironment(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): ConditionalObjectStore {
  const sessionToken = environment.AWS_SESSION_TOKEN;
  return createTigrisObjectStore({
    bucket: requiredConfiguration(environment.BUCKET_NAME),
    endpoint: environment.AWS_ENDPOINT_URL_S3 ?? "https://t3.storage.dev",
    region: environment.AWS_REGION ?? "auto",
    credentials: {
      accessKeyId: requiredConfiguration(environment.AWS_ACCESS_KEY_ID),
      secretAccessKey: requiredConfiguration(environment.AWS_SECRET_ACCESS_KEY),
      ...(sessionToken === undefined ? {} : { sessionToken }),
    },
  });
}
