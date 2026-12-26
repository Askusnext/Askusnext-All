import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isPayuTxn, newTxnId, payuAction, payuConfig, payuText, requestHash, responseIsGenuine, verifyPayment, type PayuFields } from './payu';
import { ActivityService } from '../activity/activity.service';
import { rupees } from '../activity/amount-log';
import type { AuthUser } from '../common/access';
import { ProductOrder } from './product-order.entity';
import { findPlan, PRODUCT_PLANS, PRODUCT_GST_PERCENT, priceOf } from './product-plans';

export interface Buyer { planId: string; name: string; mobile: string; email: string }

/** Selling Askus's own products through PayU. An order is Paid only when PayU confirms the full amount. */
@Injectable()
export class ProductOrdersService {
  constructor(
    @InjectRepository(ProductOrder) private readonly orders: Repository<ProductOrder>,
    private readonly config: ConfigService,
    @Optional() private readonly activity?: ActivityService,
  ) {}

  private async logMoney(actor: Pick<AuthUser, 'id' | 'name' | 'roles'> | null, order: ProductOrder, field: string) {
    await this.activity?.logAmounts(actor, { module: 'business', entityType: 'product_order', entityLabel: `Order ${order.txnId}` }, [{ field: `${field} (${order.planName})`, from: null, to: rupees(Number(order.amount)) }]);
  }

  private payu() {
    const get = (k: string) => this.config.get<string>(k);
    return payuConfig({ PAYU_MERCHANT_KEY: get('PAYU_MERCHANT_KEY'), PAYU_MERCHANT_SALT: get('PAYU_MERCHANT_SALT'), PAYU_ENV: get('PAYU_ENV') });
  }

  plans() {
    return { online: !!this.payu(), gstPercent: PRODUCT_GST_PERCENT, plans: PRODUCT_PLANS.map((p) => ({ ...p, ...priceOf(p) })) };
  }

  /** Records the order and returns the form that takes the buyer to PayU. */
  async start(buyer: Buyer, apiBase: string) {
    const payu = this.payu();
    if (!payu) throw new BadRequestException('Online payment is not set up yet. Please contact Askus.');
    const plan = findPlan(buyer.planId);
    if (!plan) throw new BadRequestException('Choose a plan.');
    const price = priceOf(plan);
    const planName = `${plan.product} - ${plan.plan}`;
    const order = await this.orders.save(this.orders.create({
      txnId: newTxnId(), planId: plan.id, planName, baseAmount: price.base, gstAmount: price.gst, amount: price.total,
      name: payuText(buyer.name, 80), mobile: buyer.mobile, email: buyer.email.trim().toLowerCase(), status: 'Pending', paidAt: null,
    }));
    const fields: PayuFields = {
      key: payu.key, txnid: order.txnId, amount: price.total.toFixed(2), productinfo: payuText(planName, 100),
      firstname: payuText(buyer.name, 60), email: order.email, udf1: order.id, udf2: plan.id, udf3: '',
    };
    const back = `${apiBase}/public/products/payu`;
    return { form: { action: payuAction(payu), fields: { ...fields, phone: order.mobile, surl: back, furl: back, hash: requestHash(fields, payu.salt) } } };
  }

  /** PayU's signed result, from the buyer's browser or its webhook; the money is then confirmed with PayU. */
  async payuResult(body: Record<string, unknown>) {
    const payu = this.payu();
    if (!payu || !responseIsGenuine(body, payu)) return null;
    const txnid = String(body.txnid ?? '');
    await this.status(txnid).catch(() => undefined);
    return txnid;
  }

  async status(txnId: string) {
    const order = isPayuTxn(txnId) ? await this.orders.findOne({ where: { txnId } }) : null;
    if (!order) throw new NotFoundException('Order not found.');
    if (order.status === 'Pending') { // a refunded order must not turn Paid again
      const payu = this.payu();
      const found = payu ? await verifyPayment(payu, txnId) : null;
      // The whole price, for this very order: a smaller or borrowed payment does not count.
      if (found?.status === 'success' && found.udf1 === order.id && Number(found.amt) >= order.amount - 0.009) {
        order.status = 'Paid';
        order.paidAt = new Date();
        await this.orders.save(order);
        await this.logMoney(null, order, 'Payment received');
      }
    }
    // Nothing about the buyer: anyone holding the transaction id sees only whether it is paid.
    return { paid: order.status === 'Paid', amount: order.amount, plan: order.planName };
  }

  /**
   * Records that a paid order was refunded. It moves no money: the refund itself is made in the PayU dashboard, and its
   * reference is noted here.
   */
  async markRefunded(id: string, note: string, by: Pick<AuthUser, 'id' | 'name' | 'roles'>) {
    const order = await this.orders.findOne({ where: { id } });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.status !== 'Paid') throw new BadRequestException('Only a paid order can be marked as refunded.');
    order.status = 'Refunded';
    order.refundedAt = new Date();
    order.refundNote = `${payuText(note, 220)} (by ${payuText(by.name, 60)})`;
    const saved = await this.orders.save(order);
    await this.logMoney(by, order, 'Refund noted');
    return saved;
  }

  list() {
    return this.orders.find({ order: { createdAt: 'DESC' }, take: 500 });
  }
}
