import type { Order } from "../orders/types";

export function validateOrderForPayment(order: Order, now = new Date()): string[] {
  const errors: string[] = [];
  if (order.status !== "pending_payment") errors.push("Order tidak berstatus menunggu pembayaran.");
  if (!Number.isFinite(Date.parse(order.expiresAt)) || Date.parse(order.expiresAt) <= now.getTime()) {
    errors.push("Order sudah kedaluwarsa dan tidak dapat dibayar.");
  }
  if (!Number.isSafeInteger(order.grandTotalIdr) || order.grandTotalIdr <= 0) {
    errors.push("Nominal order tidak valid.");
  }
  if (
    ![order.merchantGoodsAmountIdr, order.serviceFeeIdr, order.additionalFeeIdr].every(Number.isSafeInteger) ||
    order.merchantGoodsAmountIdr < 0 ||
    order.serviceFeeIdr < 0 ||
    order.additionalFeeIdr < 0 ||
    order.merchantGoodsAmountIdr + order.serviceFeeIdr + order.additionalFeeIdr !== order.grandTotalIdr
  ) errors.push("Komponen tagihan order tidak cocok dengan total pembayaran.");
  if (order.products.length === 0) errors.push("Order tidak memiliki rincian produk.");

  let itemCount = 0;
  let total = 0;
  for (const product of order.products) {
    if (!Number.isSafeInteger(product.quantity) || product.quantity < 1) {
      errors.push("Quantity produk tidak valid.");
      continue;
    }
    if (!Number.isSafeInteger(product.unitPriceIdr) || product.unitPriceIdr < 0) {
      errors.push("Harga produk tidak valid.");
      continue;
    }
    if (!Number.isSafeInteger(product.subtotalIdr) || !Number.isSafeInteger(product.unitPriceIdr * product.quantity)) {
      errors.push("Subtotal produk melampaui batas aman integer.");
      continue;
    }
    if (product.subtotalIdr !== product.unitPriceIdr * product.quantity) {
      errors.push("Subtotal snapshot order tidak cocok dengan harga dan quantity.");
    }
    itemCount += product.quantity;
    total += product.subtotalIdr;
  }

  if (!Number.isSafeInteger(itemCount) || itemCount !== order.itemCount) errors.push("Jumlah item order tidak cocok dengan snapshot produk.");
  if (!Number.isSafeInteger(total)) errors.push("Total barang melampaui batas aman integer.");
  if (total !== order.merchantGoodsAmountIdr) errors.push("Subtotal barang tidak cocok dengan snapshot order.");
  return errors;
}
