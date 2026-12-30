import { BadGatewayException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createReadStream, promises as fs } from 'fs';
import { request } from 'https';
import { dirname, join } from 'path';
import { Readable } from 'stream';
import { StorageService } from '../storage/storage.service';

const KEY = /^doc-library\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|docx?|xlsx?|mp4|mov|webm)$/;

export interface StoredRead {
  stream: Readable;
  start: number;
  end: number;
}

/**
 * Files of the Documents library. They go to the private R2 bucket when R2_* is set, otherwise (local
 * development) to private-uploads/doc-library on this server's disk. Nothing here hands out a link: the files are
 * only streamed back through the authenticated Documents API, which checks the reader's role first.
 */
@Injectable()
export class DocumentsStorage {
  private readonly logger = new Logger(DocumentsStorage.name);
  private readonly root = join(__dirname, '..', '..', 'private-uploads');

  constructor(private readonly storage: StorageService) {}

  private path(key: string) {
    if (!KEY.test(key)) throw new NotFoundException('File not found.');
    return join(this.root, ...key.split('/'));
  }

  /**
   * A link the browser can PUT one file to, so a large video never passes through this server. Null without R2
   * (local development). The type and size are signed, so nothing else can be uploaded with it.
   */
  directUploadUrl(key: string, mime: string, size: number): string | null {
    if (!KEY.test(key)) throw new BadGatewayException('Invalid storage key.');
    return this.storage.configured ? this.storage.signUpload(key, mime, size, 6 * 3600) : null;
  }

  /** Stores the uploaded temporary file under `key`. Large videos are streamed, never held in memory. */
  async put(key: string, tempPath: string, mime: string, size: number) {
    if (!KEY.test(key)) throw new BadGatewayException('Invalid storage key.');
    if (!this.storage.configured) {
      const full = this.path(key);
      await fs.mkdir(dirname(full), { recursive: true });
      await fs.copyFile(tempPath, full);
      return;
    }
    const url = new URL(this.storage.signUpload(key, mime, size, 3600));
    await new Promise<void>((resolve, reject) => {
      const req = request(url, { method: 'PUT', headers: { 'Content-Type': mime, 'Content-Length': String(size) } }, (res) => {
        res.resume();
        if ((res.statusCode ?? 500) < 300) resolve();
        else reject(new Error(`R2 upload failed: ${res.statusCode}`));
      });
      req.on('error', reject);
      createReadStream(tempPath).on('error', reject).pipe(req);
    }).catch((e) => {
      this.logger.error(String(e));
      throw new BadGatewayException('The file could not be stored. Please try again.');
    });
  }

  /** Reads bytes start..end (inclusive) of a stored file. */
  async read(key: string, start: number, end: number): Promise<StoredRead> {
    if (!this.storage.configured) {
      const full = this.path(key);
      await fs.access(full).catch(() => {
        throw new NotFoundException('File not found.');
      });
      return { stream: createReadStream(full, { start, end }), start, end };
    }
    if (!KEY.test(key)) throw new NotFoundException('File not found.');
    const res = await fetch(this.storage.signDownload(key, 'file', 300), { headers: { Range: `bytes=${start}-${end}` } }).catch(() => null);
    if (res?.status === 404) throw new NotFoundException('File not found.');
    if (!res?.ok || !res.body) throw new BadGatewayException('The file could not be read right now.');
    return { stream: Readable.fromWeb(res.body as never), start, end };
  }

  /** A file that is already gone is fine. */
  async remove(key: string | null | undefined) {
    if (!key) return;
    if (!this.storage.configured) {
      await fs.rm(this.path(key), { force: true });
      return;
    }
    await this.storage.delete(key);
  }
}
