import { Client } from 'minio';

let minio: Client | null = null;

const storageConfig = {
  endPoint: process.env.S3_ENDPOINT || process.env.MINIO_ENDPOINT || 'localhost',
  port: parseInt(process.env.S3_PORT || process.env.MINIO_PORT || '9000'),
  useSSL: (process.env.S3_USE_SSL || process.env.MINIO_USE_SSL || 'false') === 'true',
  region: process.env.S3_REGION || process.env.MINIO_REGION || 'us-east-1',
  accessKey: process.env.S3_ACCESS_KEY || process.env.MINIO_ACCESS_KEY || 'huyentry',
  secretKey: process.env.S3_SECRET_KEY || process.env.MINIO_SECRET_KEY || 'huyentry_dev',
};

export function getMinio(): Client {
  if (!minio) {
    minio = new Client({
      endPoint: storageConfig.endPoint,
      port: storageConfig.port,
      useSSL: storageConfig.useSSL,
      region: storageConfig.region,
      accessKey: storageConfig.accessKey,
      secretKey: storageConfig.secretKey,
    });
  }
  return minio;
}

const BUCKET = process.env.S3_BUCKET || process.env.MINIO_BUCKET || 'huyentry-files';

export async function initMinio(): Promise<void> {
  const m = getMinio();
  const exists = await m.bucketExists(BUCKET);
  if (!exists) {
    await m.makeBucket(BUCKET);
  }
}

export async function uploadFile(objectName: string, buffer: Buffer, contentType: string): Promise<string> {
  const m = getMinio();
  await m.putObject(BUCKET, objectName, buffer, buffer.length, { 'Content-Type': contentType });
  return `${BUCKET}/${objectName}`;
}

export async function getFile(objectName: string): Promise<Buffer | null> {
  const m = getMinio();
  try {
    const stream = await m.getObject(BUCKET, objectName);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  } catch {
    return null;
  }
}
