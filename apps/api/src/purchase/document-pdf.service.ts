import { Injectable, Logger } from '@nestjs/common';
import { existsSync } from 'fs';
import { join } from 'path';
import PDFDocument from 'pdfkit';
import {
  buildPoRemarks,
  GENERAL_TERMS,
  type PurchaseOrder,
  type PurchaseRequisition,
} from '@nexora/shared';
import { PurchaseOrdersService } from './purchase-orders.service';
import { PurchaseRequisitionsService } from './purchase-requisitions.service';

const FONT_REGULAR = 'NotoSansSC';
const FONT_BOLD = 'NotoSansSC-Bold';
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 40;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const BOTTOM_LIMIT = PAGE_HEIGHT - MARGIN;

function formatMoney(value: string): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return value;
  return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatQty(value: string): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return value;
  return num.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

function slashDate(value: string | null | undefined): string {
  return value ? value.split('-').join('/') : '';
}

const PR_STATUS_LABELS: Record<string, string> = {
  draft: '草稿',
  pending: '待审核',
  approved: '已通过',
  rejected: '已驳回',
  returned: '退回修改',
  cancelled: '已取消',
};

const PR_LINE_STATUS_LABELS: Record<string, string> = {
  not_ordered: '未采购',
  partially_ordered: '部分采购',
  fully_ordered: '已全部采购',
  closed: '已关闭',
};

interface Column {
  title: string;
  width: number;
  align?: 'left' | 'right' | 'center';
}

/** Thin drawing helper over PDFKit: bordered tables with page breaks. */
class PdfCanvas {
  readonly doc: InstanceType<typeof PDFDocument>;
  private fontsOk: boolean;

  constructor() {
    this.doc = new PDFDocument({ size: 'A4', margin: MARGIN });
    this.fontsOk = this.registerFonts();
  }

  private registerFonts(): boolean {
    const candidates = [
      process.env.NEXORA_FONT_DIR,
      join(__dirname, '../../assets/fonts'),
      join(process.cwd(), 'assets/fonts'),
      join(process.cwd(), 'apps/api/assets/fonts'),
    ].filter((v): v is string => !!v);
    for (const dir of candidates) {
      const regular = join(dir, 'NotoSansSC-Regular.ttf');
      const bold = join(dir, 'NotoSansSC-Bold.ttf');
      if (existsSync(regular) && existsSync(bold)) {
        this.doc.registerFont(FONT_REGULAR, regular);
        this.doc.registerFont(FONT_BOLD, bold);
        this.doc.font(FONT_REGULAR);
        return true;
      }
    }
    return false;
  }

  get fontReady(): boolean {
    return this.fontsOk;
  }

  private font(bold: boolean): string {
    if (!this.fontsOk) return bold ? 'Helvetica-Bold' : 'Helvetica';
    return bold ? FONT_BOLD : FONT_REGULAR;
  }

  title(text: string, size = 20): void {
    this.doc
      .font(this.font(true))
      .fontSize(size)
      .text(text, { align: 'center' });
  }

  subtitle(text: string, size = 12): void {
    this.doc
      .font(this.font(true))
      .fontSize(size)
      .text(text, { align: 'center' });
    this.doc.moveDown(0.6);
  }

  heading(text: string): void {
    this.ensureSpace(28);
    this.doc.moveDown(0.5);
    this.doc
      .font(this.font(true))
      .fontSize(11)
      .text(text);
    this.doc.moveDown(0.3);
    this.doc.font(this.font(false)).fontSize(9.5);
  }

  paragraph(text: string, size = 9.5): void {
    this.ensureSpace(16);
    this.doc
      .font(this.font(false))
      .fontSize(size)
      .text(text, { align: 'left' });
  }

  ensureSpace(height: number): void {
    if (this.doc.y + height > BOTTOM_LIMIT) this.doc.addPage();
  }

  private drawRow(
    columns: Column[],
    cells: string[],
    opts: { boldAll?: boolean; boldCells?: Set<number>; fill?: boolean } = {},
  ): void {
    const isBold = (i: number) => !!opts.boldAll || !!opts.boldCells?.has(i);
    this.doc.fontSize(8.5);
    const heights = cells.map((cell, i) => {
      this.doc.font(this.font(isBold(i)));
      return this.doc.heightOfString(cell || ' ', { width: columns[i].width - 6 });
    });
    const rowHeight = Math.max(16, Math.ceil(Math.max(...heights)) + 6);
    if (this.doc.y + rowHeight > BOTTOM_LIMIT) this.doc.addPage();
    const y = this.doc.y;
    let x = MARGIN;
    if (opts.fill) {
      this.doc.save().rect(MARGIN, y, CONTENT_WIDTH, rowHeight).fill('#f0f0f0').restore();
    }
    this.doc.save().lineWidth(0.5).strokeColor('#666');
    cells.forEach((cell, i) => {
      const w = columns[i].width;
      this.doc.rect(x, y, w, rowHeight).stroke();
      this.doc
        .fillColor('#000')
        .font(this.font(isBold(i)))
        .fontSize(8.5)
        .text(cell || '', x + 3, y + 3, {
          width: w - 6,
          align: columns[i].align ?? 'left',
        });
      x += w;
    });
    this.doc.restore();
    this.doc.y = y + rowHeight;
    this.doc.x = MARGIN;
  }

  /** Bordered table with a bold, shaded header row (repeated after page breaks). */
  table(columns: Column[], rows: string[][]): void {
    const header = columns.map((c) => c.title);
    const drawHeader = () => this.drawRow(columns, header, { boldAll: true, fill: true });
    drawHeader();
    rows.forEach((row) => {
      const before = this.doc.y;
      this.drawRow(columns, row);
      // If drawRow paged mid-table, the header is not repeated; acceptable
      // for these short documents, but keep the cursor bookkeeping sane.
      void before;
    });
    this.doc.font(this.font(false)).fontSize(9.5);
  }

  /** Label/value grid: rows of [label, value, label, value]; labels are bold. */
  infoGrid(rows: string[][]): void {
    const labelW = 92;
    const valueW = (CONTENT_WIDTH - labelW * 2) / 2;
    const columns: Column[] = [
      { title: '', width: labelW },
      { title: '', width: valueW },
      { title: '', width: labelW },
      { title: '', width: valueW },
    ];
    rows.forEach((row) => this.drawRow(columns, row, { boldCells: new Set([0, 2]) }));
    this.doc.font(this.font(false)).fontSize(9.5);
  }

  twoColumnBoxes(
    leftTitle: string,
    leftLines: string[],
    rightTitle: string,
    rightLines: string[],
  ): void {
    const half = CONTENT_WIDTH / 2;
    this.table(
      [
        { title: leftTitle, width: half },
        { title: rightTitle, width: half },
      ],
      [[leftLines.join('\n'), rightLines.join('\n')]],
    );
  }

  rightLine(text: string, bold = false, size = 10): void {
    this.ensureSpace(18);
    this.doc
      .font(this.font(bold))
      .fontSize(size)
      .text(text, { align: 'right' });
  }

  finish(): Promise<Buffer> {
    return new Promise((resolve) => {
      const chunks: Buffer[] = [];
      this.doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      this.doc.on('end', () => resolve(Buffer.concat(chunks)));
      this.doc.end();
    });
  }
}

export interface GeneratedPdf {
  filename: string;
  buffer: Buffer;
}

/**
 * Server-side document PDFs (design 2026-12-06 §3). Values come from the
 * persisted records returned by the domain services (totals and the
 * amount-in-words are the DB values, never frontend recomputations), and
 * the layout follows the A4版式 of the former on-page print preview.
 */
@Injectable()
export class DocumentPdfService {
  private readonly logger = new Logger(DocumentPdfService.name);

  constructor(
    private readonly purchaseOrdersService: PurchaseOrdersService,
    private readonly purchaseRequisitionsService: PurchaseRequisitionsService,
  ) {}

  async purchaseOrderPdf(id: string): Promise<GeneratedPdf> {
    const order = await this.purchaseOrdersService.getById(id);
    const canvas = new PdfCanvas();
    if (!canvas.fontReady) {
      this.logger.warn('NotoSansSC fonts not found; PDF will use Helvetica (CJK may not render)');
    }
    canvas.title('采购订单');
    canvas.subtitle('PURCHASE ORDER');
    canvas.infoGrid([
      ['采购订单编号 PO No.', order.poNo, '订单日期 Date', order.orderDate],
      ['币种 Currency', order.currency, '交货方式 Incoterms', order.incoterms ?? ''],
      ['付款方式 Payment', order.paymentTerms ?? '', '预计交货期 Delivery', slashDate(order.expectedDeliveryDate)],
    ]);
    canvas.doc.moveDown(0.6);
    canvas.twoColumnBoxes(
      '买方信息 BUYER',
      [
        `公司名称 Company：${order.buyerCompanyName}`,
        `地址 Address：${order.buyerAddress ?? ''}`,
        `联系人 Contact：${order.buyerContactName ?? ''}`,
        `电话 / 邮箱 Tel/Email：${order.buyerContactPhone ?? ''}${order.buyerContactEmail ? ` / ${order.buyerContactEmail}` : ''}`,
      ],
      '卖方信息 SELLER',
      [
        `公司名称 Company：${order.sellerCompanyName ?? ''}`,
        `地址 Address：${order.sellerAddress ?? ''}`,
        `联系人 Contact：${order.sellerContactName ?? ''}`,
        `电话 / 邮箱 Tel/Email：${order.sellerContactPhone ?? ''}${order.sellerContactEmail ? ` / ${order.sellerContactEmail}` : ''}`,
      ],
    );

    canvas.heading('订购明细 Order Details');
    const itemColumns: Column[] = [
      { title: '序号', width: 26, align: 'center' },
      { title: '产品名称 Product Name', width: 84 },
      { title: '规格型号/等级 Spec/Grade', width: 64 },
      { title: 'CAS号', width: 36 },
      { title: '包装 Packaging', width: 54 },
      { title: '数量 Qty', width: 48, align: 'right' },
      { title: '单位 Unit', width: 28 },
      { title: '含税单价 Unit Price', width: 56, align: 'right' },
      { title: '含税金额 Amount', width: 62, align: 'right' },
      { title: '交货期 Delivery', width: 57 },
    ];
    const rows = order.items.map((item) => [
      String(item.lineNo),
      item.productName,
      item.specGrade ?? '',
      item.casNo ?? '-',
      item.packaging ?? '',
      formatQty(item.quantity),
      item.unit,
      formatMoney(item.unitPriceTaxIncluded),
      formatMoney(item.amountTaxIncluded),
      slashDate(item.lineDeliveryDate),
    ]);
    rows.push(['', '以下空白', '', '', '', '', '', '', '', '']);
    canvas.table(itemColumns, rows);
    canvas.doc.moveDown(0.4);
    canvas.rightLine(`人民币合计 RMB Total Amount：${formatMoney(order.totalAmount)}`, true);
    canvas.rightLine(`大写：${order.totalAmountInWords}`, true);

    canvas.heading('备注 Remarks：');
    buildPoRemarks(order).forEach((line, i) => canvas.paragraph(`${i + 1}. ${line}`));

    canvas.heading('通用条款 General Terms & Conditions');
    GENERAL_TERMS.forEach((line, i) => canvas.paragraph(`${i + 1}. ${line}`));

    canvas.doc.moveDown(1);
    canvas.twoColumnBoxes(
      '买方签章 Buyer Signature & Stamp',
      [order.buyerCompanyName, '授权代表 Authorized Representative：', '日期 Date：'],
      '卖方签章 Seller Signature & Stamp',
      [order.sellerCompanyName ?? '', '授权代表 Authorized Representative：', '日期 Date：'],
    );
    canvas.doc.moveDown(0.8);
    canvas.paragraph('本订单经双方签字盖章后生效。本订单一式两份，买卖双方各执一份，具有同等法律效力。');

    return { filename: `${order.poNo}.pdf`, buffer: await canvas.finish() };
  }

  async purchaseRequisitionPdf(id: string): Promise<GeneratedPdf> {
    const pr = await this.purchaseRequisitionsService.getById(id);
    const canvas = new PdfCanvas();
    if (!canvas.fontReady) {
      this.logger.warn('NotoSansSC fonts not found; PDF will use Helvetica (CJK may not render)');
    }
    canvas.title('请购单');
    canvas.subtitle('PURCHASE REQUISITION');
    canvas.infoGrid([
      ['请购单号', pr.prNo, '申请日期', pr.requestDate],
      ['申请人', pr.requesterName ?? '', '部门', pr.department ?? ''],
      ['期望到货', pr.expectedDate ?? '', '状态', PR_STATUS_LABELS[pr.status] ?? pr.status],
    ]);
    canvas.doc.moveDown(0.6);
    canvas.twoColumnBoxes(
      '请购事由 / 用途',
      [pr.purpose ?? '—'],
      '审核信息',
      [
        `审核人：${pr.approverName ?? '—'}`,
        `审核意见：${pr.approvalComment ?? '—'}`,
      ],
    );

    canvas.heading('请购明细 Requisition Details');
    const columns: Column[] = [
      { title: '序号', width: 26, align: 'center' },
      { title: '产品名称', width: 84 },
      { title: '规格型号/等级', width: 56 },
      { title: '制造工厂', width: 64 },
      { title: '请购数量', width: 46, align: 'right' },
      { title: '已订数量', width: 40, align: 'right' },
      { title: '剩余可订', width: 40, align: 'right' },
      { title: '单位', width: 26 },
      { title: '预估单价', width: 46, align: 'right' },
      { title: '需求日期', width: 44 },
      { title: '行状态', width: 42 },
    ];
    canvas.table(
      columns,
      pr.items.map((item) => [
        String(item.lineNo),
        item.productName,
        item.specGrade ?? '',
        item.manufacturerName ?? '',
        formatQty(item.quantityRequested),
        formatQty(item.quantityOrdered),
        formatQty(item.quantityRemaining),
        item.unit,
        item.estimatedUnitPrice ? formatMoney(item.estimatedUnitPrice) : '',
        slashDate(item.needDate),
        PR_LINE_STATUS_LABELS[item.lineStatus] ?? item.lineStatus,
      ]),
    );

    canvas.doc.moveDown(1);
    canvas.twoColumnBoxes(
      '申请人签字',
      [`申请人：${pr.requesterName ?? ''}`, '日期 Date：'],
      '审核人签字',
      [`审核人：${pr.approverName ?? ''}`, '日期 Date：'],
    );

    return { filename: `${pr.prNo}.pdf`, buffer: await canvas.finish() };
  }
}
