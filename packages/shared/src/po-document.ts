/**
 * Purchase-order document text shared by the web create page (remarks
 * preview) and the API's server-side PDF generator (design 2026-12-06 §3:
 * PDFs are rendered from persisted values, with the same A4 layout and
 * wording as the former on-page print preview).
 */

/** The seven general terms printed on every purchase order. */
export const GENERAL_TERMS: string[] = [
  '质量要求 Quality Requirements：所供产品必须符合双方确认的技术规格书及行业标准。卖方须随货提供原厂COA（分析证书）、MSDS（安全数据表）及必要的检测报告。树脂类产品需注明固含量、粘度、色度等关键指标。',
  '包装与运输 Packaging & Transport：包装须牢固、防漏、符合危险化学品运输及储存要求（如适用）。包装上应清晰标注产品名称、规格、批号、生产日期、净重及危险标识。',
  '验收与索赔 Inspection & Claims：买方有权在收货后7个工作日内进行抽样检验。如产品不符合约定质量标准，买方有权拒收、退货或要求换货，由此产生的费用由卖方承担。',
  '付款与发票 Payment & Invoice：付款条件以本订单约定为准。卖方须按买方要求开具符合税务规定的专用增值税发票。',
  '知识产权与保密 IP & Confidentiality：双方应对交易中获悉的商业秘密予以保密。卖方保证所供产品不侵犯第三方知识产权。',
  '不可抗力 Force Majeure：因不可抗力导致无法履行合同的，受影响方应及时通知对方并提供证明，双方协商解决。',
  '争议解决 Dispute Resolution：因本合同引起的争议，双方应友好协商解决；协商不成的，提交合同签订地有管辖权的人民法院诉讼解决。',
];

/** The template remarks printed on the PO; line 3 is composed from the warehouse fields. */
export function buildPoRemarks(order: {
  taxRate: string;
  deliveryWarehouseAddress?: string | null;
  deliveryConsigneeCompany?: string | null;
  deliveryConsigneeName?: string | null;
  deliveryConsigneePhone?: string | null;
  remarksCustom?: string | null;
}): string[] {
  const tax = Number(order.taxRate);
  const taxText = Number.isFinite(tax) ? String(tax) : order.taxRate;
  const remarks = [
    `价格含增值税${taxText}%。`,
    '卖方负责运输并送货至买方指定仓库（含运费），货物交付前的一切费用及风险由卖方承担。',
  ];
  if (order.deliveryWarehouseAddress) {
    remarks.push(
      `买方指定送货仓库地址及联系人：${order.deliveryWarehouseAddress}，${order.deliveryConsigneeCompany ?? ''}，收货人：${order.deliveryConsigneeName ?? ''}（${order.deliveryConsigneePhone ?? ''}）`,
    );
  }
  if (order.remarksCustom) remarks.push(order.remarksCustom);
  return remarks;
}
