import {
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListPartsCommand,
  NoSuchUpload,
  NotFound,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import storageConfig from '../config/storage.config';

export interface PartSize {
  partNumber: number;
  sizeBytes: number;
}

export interface StoredPart extends PartSize {
  etag: string;
}

interface SignedReadOptions {
  expiresInSeconds: number;
  /** Makes the client save the file under this name instead of playing it. */
  downloadFilename?: string;
}

const CONNECTION_TIMEOUT_MS = 3_000;
const REQUEST_TIMEOUT_MS = 30_000;

@Injectable()
export class StorageService implements OnModuleDestroy {
  private readonly bucket: string;
  private readonly client: S3Client;
  /** Never sends requests: a signature is bound to the host clients will use. */
  private readonly publicSigner: S3Client;

  constructor(
    @Inject(storageConfig.KEY) config: ConfigType<typeof storageConfig>,
  ) {
    this.bucket = config.bucket;
    this.client = createClient(config, config.endpoint);
    this.publicSigner = createClient(config, config.publicEndpoint);
  }

  onModuleDestroy(): void {
    this.client.destroy();
    this.publicSigner.destroy();
  }

  async createMultipartUpload(
    key: string,
    contentType: string,
  ): Promise<string> {
    const { UploadId } = await this.client.send(
      new CreateMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: contentType,
      }),
    );
    if (!UploadId) throw new Error('Storage did not return an upload id');
    return UploadId;
  }

  /** The size is part of each signature: storage refuses any other length. */
  async signUploadParts(
    key: string,
    uploadId: string,
    parts: PartSize[],
    expiresInSeconds: number,
  ): Promise<string[]> {
    return Promise.all(
      parts.map(({ partNumber, sizeBytes }) =>
        getSignedUrl(
          this.publicSigner,
          new UploadPartCommand({
            Bucket: this.bucket,
            Key: key,
            UploadId: uploadId,
            PartNumber: partNumber,
            ContentLength: sizeBytes,
          }),
          { expiresIn: expiresInSeconds },
        ),
      ),
    );
  }

  /** Returns null when the upload no longer exists (completed or expired). */
  async listParts(key: string, uploadId: string): Promise<StoredPart[] | null> {
    try {
      const { Parts = [] } = await this.client.send(
        new ListPartsCommand({
          Bucket: this.bucket,
          Key: key,
          UploadId: uploadId,
        }),
      );
      return Parts.map((part) => ({
        partNumber: part.PartNumber!,
        sizeBytes: part.Size!,
        etag: part.ETag!,
      }));
    } catch (err) {
      if (err instanceof NoSuchUpload) return null;
      throw err;
    }
  }

  /** Does nothing when the upload no longer exists; check the object after it. */
  async completeMultipartUpload(
    key: string,
    uploadId: string,
    parts: StoredPart[],
  ): Promise<void> {
    try {
      await this.client.send(
        new CompleteMultipartUploadCommand({
          Bucket: this.bucket,
          Key: key,
          UploadId: uploadId,
          MultipartUpload: {
            Parts: parts.map(({ partNumber, etag }) => ({
              PartNumber: partNumber,
              ETag: etag,
            })),
          },
        }),
      );
    } catch (err) {
      if (!(err instanceof NoSuchUpload)) throw err;
    }
  }

  /** Returns null when the object does not exist. */
  async getObjectSize(key: string): Promise<number | null> {
    try {
      const { ContentLength } = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return ContentLength ?? null;
    } catch (err) {
      if (err instanceof NotFound) return null;
      throw err;
    }
  }

  async putObject(
    key: string,
    body: Buffer,
    contentType: string,
  ): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  /** Temporary URL to send one small file of exactly this type and size. */
  async signPutUrl(
    key: string,
    {
      contentType,
      sizeBytes,
      expiresInSeconds,
    }: { contentType: string; sizeBytes: number; expiresInSeconds: number },
  ): Promise<string> {
    return getSignedUrl(
      this.publicSigner,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: contentType,
        ContentLength: sizeBytes,
      }),
      {
        expiresIn: expiresInSeconds,
        signableHeaders: new Set(['content-type']),
      },
    );
  }

  /** Temporary URL for clients. Storage itself answers `Range` requests. */
  async signPublicReadUrl(
    key: string,
    { expiresInSeconds, downloadFilename }: SignedReadOptions,
  ): Promise<string> {
    return getSignedUrl(
      this.publicSigner,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ...(downloadFilename !== undefined && {
          ResponseContentDisposition: attachmentDisposition(downloadFilename),
        }),
      }),
      { expiresIn: expiresInSeconds },
    );
  }

  /** Temporary URL reachable only inside the Compose network. */
  async signInternalReadUrl(
    key: string,
    expiresInSeconds: number,
  ): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { expiresIn: expiresInSeconds },
    );
  }
}

function createClient(
  config: ConfigType<typeof storageConfig>,
  endpoint: string,
): S3Client {
  return new S3Client({
    endpoint,
    region: config.region,
    credentials: {
      accessKeyId: config.accessKey,
      secretAccessKey: config.secretKey,
    },
    forcePathStyle: true,
    // The default adds a checksum to signed part URLs that clients cannot satisfy.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    requestHandler: {
      connectionTimeout: CONNECTION_TIMEOUT_MS,
      requestTimeout: REQUEST_TIMEOUT_MS,
      throwOnRequestTimeout: true,
    },
  });
}

/** RFC 6266: plain ASCII fallback plus the real name in UTF-8. */
function attachmentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]|["\\%]/g, '_');
  const utf8 = encodeURIComponent(filename).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}
