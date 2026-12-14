import { Injectable, NotFoundException } from '@nestjs/common';
import { existsSync } from 'fs';
import { join } from 'path';
import PDFDocument from 'pdfkit';
import { DatabaseService } from '../db/database.service';

export interface GeneratedPdf {
  filename: string;
  buffer: Buffer;
}

/**
 * Trial-version picking sheet PDF (Robin 2026-12-15). External document
 * for the contract factory: it shows ONLY the internal material code,
 * material name, designated lot / roll number and quantities. The
 * original factory material number is a secret and is never selected by
 * this service — it cannot leak into the PDF.
 */
@Injectable()
export class PickingPdfService {
  constructor(private readonly db: DatabaseService) {}

  async pickingPdf(pickingId: string): Promise<GeneratedPdf> {
    const head = await this.db.queryOne<Record<string, unknown>>(
      `SELECT p.picking_no, p.status, w.mo_no, w.trial_product_code,
              w.trial_cloth_type, w.trial_rc::text AS trial_rc,
              w.trial_meters::text AS trial_meters,
              w.glue_total_kg::text AS glue_total_kg
       FROM work_order_picking p
       JOIN work_orders w ON w.id = p.work_order_id
       WHERE p.id = $1`,
      [pickingId],
    );
    if (!head) throw new NotFoundException('领料表不存在');
    const items = await this.db.query<Record<string, unknown>>(
      `SELECT i.material_code, i.material_name,
              COALESCE(ld.lot_no, la.lot_no, lr.lot_no) AS lot_no,
              i.qty_estimated::text AS qty_estimated,
              i.qty_requested::text AS qty_requested,
              i.qty_theoretical::text AS qty_theoretical,
              i.qty_deducted::text AS qty_deducted,
              i.qty_issued::text AS qty_issued,
              i.package_qty::text AS package_qty,
              i.uom
       FROM work_order_picking_items i
       LEFT JOIN lots ld ON ld.id = i.designated_lot_id
       LEFT JOIN lots la ON la.id = i.lot_actual_id
       LEFT JOIN lots lr ON lr.id = i.lot_recommended_id
       WHERE i.picking_id = $1 ORDER BY i.created_at`,
      [pickingId],
    );

    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const fontsOk = this.registerFonts(doc);
    const font = fontsOk ? 'NotoSansSC' : 'Helvetica';
    const fontBold = fontsOk ? 'NotoSansSC-Bold' : 'Helvetica-Bold';
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) =>
      doc.on('end', () => resolve(Buffer.concat(chunks))),
    );

    doc.font(fontBold).fontSize(18).text('领料表', { align: 'center' });
    doc.moveDown(0.5);
    doc.font(font).fontSize(10);
    const meta = [
      `领料表号：${head.picking_no}`,
      `工单号：${head.mo_no}`,
      head.trial_product_code
        ? `产品：${head.trial_product_code}　布种：${head.trial_cloth_type ?? ''}　RC：${head.trial_rc ?? ''}%　米数：${head.trial_meters ?? ''}m　用胶量：${head.glue_total_kg ?? ''}kg`
        : '',
      `状态：${head.status}`,
    ].filter(Boolean);
    for (const line of meta) doc.text(line);
    doc.moveDown(0.8);

    const cols = [
      { title: '物料编码', width: 90 },
      { title: '物料名称', width: 110 },
      { title: '批次/卷号', width: 110 },
      { title: '理论量', width: 65, align: 'right' as const },
      { title: '扣账量', width: 65, align: 'right' as const },
      { title: '单位', width: 40 },
    ];
    const startX = 40;
    let y = doc.y;
    const drawRow = (cells: string[], bold: boolean) => {
      doc.font(bold ? fontBold : font).fontSize(9);
      let x = startX;
      cells.forEach((cell, idx) => {
        doc.text(cell, x, y, {
          width: cols[idx]!.width,
          align: cols[idx]!.align ?? 'left',
        });
        x += cols[idx]!.width;
      });
      y += 16;
      doc
        .moveTo(startX, y - 3)
        .lineTo(startX + cols.reduce((s, c) => s + c.width, 0), y - 3)
        .strokeColor('#cccccc')
        .stroke();
      if (y > 780) {
        doc.addPage();
        y = 50;
      }
    };
    drawRow(cols.map((c) => c.title), true);
    for (const i of items) {
      drawRow(
        [
          String(i.material_code ?? ''),
          String(i.material_name ?? ''),
          String(i.lot_no ?? ''),
          String(i.qty_theoretical ?? i.qty_requested ?? i.qty_estimated ?? ''),
          String(i.qty_deducted ?? i.qty_issued ?? ''),
          String(i.uom ?? ''),
        ],
        false,
      );
    }
    doc.moveDown(2);
    doc.font(font).fontSize(10).text('审核：____________    领料：____________    日期：____________');
    doc.end();
    const buffer = await done;
    return { filename: `${head.picking_no}.pdf`, buffer };
  }

  private registerFonts(doc: InstanceType<typeof PDFDocument>): boolean {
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
        doc.registerFont('NotoSansSC', regular);
        doc.registerFont('NotoSansSC-Bold', bold);
        return true;
      }
    }
    return false;
  }
}
