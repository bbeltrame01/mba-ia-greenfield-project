/**
 * Jest setup file, loaded after dotenv. Gives the tests their own bucket and
 * queue names, so the worker running in Compose never consumes a test job.
 */
process.env.QUEUE_PREFIX = 'streamtube-test';
process.env.S3_BUCKET = 'streamtube-test';
// Signed URLs are followed from inside the container, not from the browser.
process.env.S3_PUBLIC_ENDPOINT = process.env.S3_ENDPOINT ?? 'http://minio:9000';
