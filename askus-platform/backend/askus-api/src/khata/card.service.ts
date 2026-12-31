import { BadRequestException, Injectable } from '@nestjs/common';
import { Db, Row } from './common/db';
import { Ctx } from './access';
import { Card, cardPdf } from './card';
import { CoreService } from './core.service';
import { CardDto, CardPdfDto } from './dto';

/** The shop's visiting card. Name, phone and address come from the shop's own details, so they are never typed twice. */
@Injectable()
export class CardService {
  constructor(private readonly db: Db, private readonly core: CoreService) {}
  private shop(c: Ctx) { return this.db.one(`SELECT name, category, phone, email, address, upi_id, logo_file_id, bill_color, card FROM khata.businesses WHERE id=$1`, [c.bid]) as Promise<Row>; }
  private full(shop: Row, k: Partial<Card> = shop.card ?? {}): Card {
    return { design: k.design ?? 'PLAIN', color: k.color ?? shop.billColor ?? '#0D5560', person: k.person ?? null, role: k.role ?? null, tagline: k.tagline ?? null, qr: k.qr ?? 'NONE' };
  }
  async get(c: Ctx) {
    const shop = await this.shop(c);
    return { card: this.full(shop), saved: !!shop.card, hasUpi: !!shop.upiId, hasLogo: !!shop.logoFileId, missing: [['phone', 'mobile number'], ['address', 'address']].filter(([k]) => !shop[k]).map(([, s]) => s) };
  }
  async save(c: Ctx, d: CardDto) {
    const shop = await this.shop(c);
    if (d.qr === 'UPI' && !shop.upiId) throw new BadRequestException('Add your UPI ID in Shop details first');
    await this.db.q(`UPDATE khata.businesses SET card=$2, updated_at=now() WHERE id=$1`, [c.bid, this.full(shop, d)]);
    await this.core.log(c, 'card.save', 'Changed the business card');
    return this.get(c);
  }
  /** Drawn from what is on the screen, saved or not. */
  async pdf(c: Ctx, { sheet, ...d }: CardPdfDto) {
    const shop = await this.shop(c);
    const logo = shop.logoFileId ? await this.core.file(c, shop.logoFileId).catch(() => null) : null;
    return cardPdf(shop, this.full(shop, d.design ? d : undefined), !!sheet, logo && ['image/jpeg', 'image/png'].includes(logo.mime) ? logo.data : undefined);
  }
}
