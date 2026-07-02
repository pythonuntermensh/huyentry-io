import { Client } from 'minio';

let minio: Client | null = null;

export function getMinio(): Client {
  if (!minio) {
    minio = new Client({
      endPoint: process.env.MINIO_ENDPOINT || 'localhost',
      port: parseInt(process.env.MINIO_PORT || '9000'),
      useSSL: false,
      accessKey: process.env.MINIO_ACCESS_KEY || 'huyentry',
      secretKey: process.env.MINIO_SECRET_KEY || 'huyentry_dev',
    });
  }
  return minio;
}

const BUCKET = 'huyentry-files';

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
