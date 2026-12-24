import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import storageConfig from '../config/storage.config';

/**
 * Compose only creates the development bucket; the tests have their own. It is
 * emptied before each suite, so runs do not pile up files on the disk.
 */
export async function resetTestBucket(): Promise<void> {
  const { bucket: Bucket, ...config } = storageConfig();
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    credentials: {
      accessKeyId: config.accessKey,
      secretAccessKey: config.secretKey,
    },
    forcePathStyle: true,
  });
  try {
    await createIfMissing(client, Bucket);
    const { Contents = [] } = await client.send(
      new ListObjectsV2Command({ Bucket }),
    );
    if (Contents.length > 0)
      await client.send(
        new DeleteObjectsCommand({
          Bucket,
          Delete: { Objects: Contents.map(({ Key }) => ({ Key })) },
        }),
      );
  } finally {
    client.destroy();
  }
}

async function createIfMissing(client: S3Client, Bucket: string) {
  try {
    await client.send(new CreateBucketCommand({ Bucket }));
  } catch (err) {
    if ((err as Error).name !== 'BucketAlreadyOwnedByYou') throw err;
  }
}
