import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

export interface StoredArtifact {
  digest: string;
  uri: string;
  sizeBytes: number;
}

export interface ArtifactStore {
  put(bytes: Uint8Array, digest: string): Promise<StoredArtifact>;
  get(digest: string): Promise<Uint8Array>;
}

export class LocalArtifactStore implements ArtifactStore {
  readonly #root: string;

  constructor(root: string) {
    this.#root = path.resolve(root);
  }

  async put(bytes: Uint8Array, digest: string): Promise<StoredArtifact> {
    const expected = validateDigest(digest);
    const actual = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
    if (actual !== expected) {
      throw new ArtifactDigestMismatch(expected, actual);
    }

    const target = this.#path(expected);
    await mkdir(path.dirname(target), { recursive: true });
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, bytes, { flag: "wx" });
      await rename(temporary, target);
    } catch (error) {
      await rm(temporary, { force: true });
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        throw error;
      }
    }

    return {
      digest: expected,
      uri: `file://${target}`,
      sizeBytes: bytes.byteLength,
    };
  }

  async get(digest: string): Promise<Uint8Array> {
    return readFile(this.#path(validateDigest(digest)));
  }

  #path(digest: string): string {
    const hex = digest.slice("sha256:".length);
    return path.join(this.#root, "sha256", hex.slice(0, 2), hex);
  }
}

export interface S3ArtifactStoreOptions {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export class S3ArtifactStore implements ArtifactStore {
  readonly #client: S3Client;
  readonly #bucket: string;

  constructor(options: S3ArtifactStoreOptions) {
    this.#bucket = options.bucket;
    this.#client = new S3Client({
      endpoint: options.endpoint,
      region: options.region,
      forcePathStyle: true,
      credentials: {
        accessKeyId: options.accessKeyId,
        secretAccessKey: options.secretAccessKey,
      },
    });
  }

  async ensureBucket(): Promise<void> {
    try {
      await this.#client.send(
        new HeadBucketCommand({ Bucket: this.#bucket }),
      );
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } })
        .$metadata?.httpStatusCode;
      if (status !== 404) {
        throw error;
      }
      await this.#client.send(
        new CreateBucketCommand({ Bucket: this.#bucket }),
      );
    }
  }

  async put(bytes: Uint8Array, digest: string): Promise<StoredArtifact> {
    const expected = validateDigest(digest);
    const actual = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
    if (actual !== expected) {
      throw new ArtifactDigestMismatch(expected, actual);
    }
    const key = this.#key(expected);
    await this.#client.send(
      new PutObjectCommand({
        Bucket: this.#bucket,
        Key: key,
        Body: bytes,
        ContentLength: bytes.byteLength,
      }),
    );
    return {
      digest: expected,
      uri: `s3://${this.#bucket}/${key}`,
      sizeBytes: bytes.byteLength,
    };
  }

  async get(digest: string): Promise<Uint8Array> {
    const response = await this.#client.send(
      new GetObjectCommand({
        Bucket: this.#bucket,
        Key: this.#key(validateDigest(digest)),
      }),
    );
    if (!response.Body) {
      throw new Error(`S3 artifact body is unavailable: ${digest}`);
    }
    return response.Body.transformToByteArray();
  }

  #key(digest: string): string {
    const hex = digest.slice("sha256:".length);
    return `sha256/${hex.slice(0, 2)}/${hex}`;
  }
}

export class ArtifactDigestMismatch extends Error {
  constructor(
    readonly expected: string,
    readonly actual: string,
  ) {
    super(`Artifact digest mismatch: expected ${expected}, received ${actual}`);
  }
}

function validateDigest(digest: string): `sha256:${string}` {
  if (!/^sha256:[a-f0-9]{64}$/.test(digest)) {
    throw new TypeError(`Invalid artifact digest: ${digest}`);
  }
  return digest as `sha256:${string}`;
}
