import type { Order } from "../orders/types";

export function validateOrderForPayment(order: Order, now = new Date()): string[] {
  const errors: string[] = [];
  if (order.status !== "pending_payment") errors.push("Order tidak berstatus menunggu pembayaran.");
  if (!Number.isFinite(Date.parse(order.expiresAt)) || Date.parse(order.expiresAt) <= now.getTime()) {
    errors.push("Order sudah kedaluwarsa dan tidak dapat dibayar.");
  }
  if (!Number.isInteger(order.grandTotalIdr) || order.grandTotalIdr <= 0) {
    errors.push("Nominal order tidak valid.");
  }
  if (order.products.length === 0) errors.push("Order tidak memiliki rincian produk.");

  let itemCount = 0;
  let total = 0;
  for (const product of order.products) {
    if (!Number.isInteger(product.quantity) || product.quantity < 1) {
      errors.push("Quantity produk tidak valid.");
      continue;
    }
    if (!Number.isInteger(product.unitPriceIdr) || product.unitPriceIdr < 0) {
      errors.push("Harga produk tidak valid.");
      continue;
    }
    if (product.subtotalIdr !== product.unitPriceIdr * product.quantity) {
      errors.push("Subtotal snapshot order tidak cocok dengan harga dan quantity.");
    }
    itemCount += product.quantity;
    total += product.subtotalIdr;
  }

  if (itemCount !== order.itemCount) errors.push("Jumlah item order tidak cocok dengan snapshot produk.");
  if (total !== order.grandTotalIdr) errors.push("Total pembayaran tidak cocok dengan snapshot order.");
  return errors;
}
