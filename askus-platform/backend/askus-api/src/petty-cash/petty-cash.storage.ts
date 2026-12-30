import { BadGatewayException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createReadStream, promises as fs } from 'fs';
import { request } from 'https';
import { dirname, join } from 'path';
import { Readable } from 'stream';
import { StorageService } from '../storage/storage.service';

const KEY = /^petty-cash\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|jpe?g|png|webp|xlsx?)$/;

/**
 * Receipt images/PDFs attached to a petty cash entry. They go to the private R2 bucket when R2_* is set, otherwise
 * (local development) to private-uploads/petty-cash on this server's disk. Only streamed back through the
 * authenticated petty cash API.
 */
@Injectable()
export class PettyCashStorage {
  private readonly logger = new Logger(PettyCashStorage.name);
  private readonly root = join(__dirname, '..', '..', 'private-uploads');

  constructor(private readonly storage: StorageService) {}

  private path(key: string) {
    if (!KEY.test(key)) throw new NotFoundException('Receipt not found.');
    return join(this.root, ...key.split('/'));
  }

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
      throw new BadGatewayException('The receipt could not be stored. Please try again.');
    });
  }

  async read(key: string, fileName: string): Promise<Readable> {
    if (!this.storage.configured) {
      const full = this.path(key);
      await fs.access(full).catch(() => {
        throw new NotFoundException('Receipt not found.');
      });
      return createReadStream(full);
    }
    if (!KEY.test(key)) throw new NotFoundException('Receipt not found.');
    const res = await fetch(this.storage.signDownload(key, fileName, 300)).catch(() => null);
    if (res?.status === 404) throw new NotFoundException('Receipt not found.');
    if (!res?.ok || !res.body) throw new BadGatewayException('The receipt could not be read right now.');
    return Readable.fromWeb(res.body as never);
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
