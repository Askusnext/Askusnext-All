import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AwsClient } from 'aws4fetch';
import { randomUUID } from 'crypto';
import { Row } from './db';

/**
 * Keeps files under khata/ in the private Cloudflare R2 bucket Askus already uses, once its R2_* settings are there.
 * Otherwise they stay in Postgres. Each file remembers where it is, so a bucket can be added later without moving old ones.
 */
@Injectable()
export class Storage {
  private readonly bucket?: string;
  private readonly client?: AwsClient;
  constructor(config: ConfigService) {
    const get = (k: string) => config.get<string>(k)?.trim();
    const [account, bucket, accessKeyId, secretAccessKey] = ['R2_ACCOUNT_ID', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'].map(get);
    if (!account || !bucket || !accessKeyId || !secretAccessKey) return;
    const endpoint = get('KHATA_R2_ENDPOINT') || `https://${account}.r2.cloudflarestorage.com`;
    this.bucket = `${endpoint.replace(/\/$/, '')}/${bucket}`;
    this.client = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto' });
  }

  /** Columns to store on the file row. */
  async put(shopId: string, mime: string, data: Buffer): Promise<{ data?: Buffer; storageKey?: string }> {
    if (!this.client) return { data };
    const storageKey = `khata/${shopId}/${randomUUID()}`;
    await this.call(storageKey, { method: 'PUT', headers: { 'Content-Type': mime }, body: new Uint8Array(data) });
    return { storageKey };
  }
  async get(f: Row): Promise<Buffer> {
    return f.storageKey ? Buffer.from(await (await this.call(f.storageKey)).arrayBuffer()) : f.data;
  }
  async remove(f: Row) {
    if (f.storageKey) await this.call(f.storageKey, { method: 'DELETE' });
  }
  private async call(key: string, init: RequestInit = {}) {
    if (!this.client) throw new Error('File storage is not set up, but a file is kept there');
    const res = await this.client.fetch(`${this.bucket}/${key}`, { ...init, signal: AbortSignal.timeout(20_000) } as never);
    if (!res.ok) throw new Error(`File storage answered ${res.status}`);
    return res;
  }
}
