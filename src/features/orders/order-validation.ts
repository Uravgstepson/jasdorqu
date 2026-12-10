import {
  validateCartForCheckout,
  summarizeCart,
} from "../cart/cart-service";
import type { CartLine } from "../cart/types";
import { simulatedDeals } from "../catalog/data/mock-deals";
import type { SimulatedDeal } from "../catalog/types";
import type { CustomerSnapshot, OrderValidationResult } from "./types";

export function sanitizeCustomerName(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim().replace(/\s+/g, " ").slice(0, 80);
}

export function sanitizeCustomerPhone(value: string): string {
  return value.replace(/[^\d+()\-\s]/g, "").trim().replace(/\s+/g, " ").slice(0, 24);
}

export function validateOrderInput(
  lines: readonly CartLine[],
  customerName: string,
  customerPhone: string,
  catalog: readonly SimulatedDeal[] = simulatedDeals,
): OrderValidationResult {
  const errors: string[] = [];
  const name = sanitizeCustomerName(customerName);
  const phone = sanitizeCustomerPhone(customerPhone);
  const cartValidation = validateCartForCheckout(lines, catalog);

  if (!name) errors.push("Nama pelanggan wajib diisi.");
  else if (name.length < 2) errors.push("Nama pelanggan minimal 2 karakter.");

  if (customerPhone.trim()) {
    const digitCount = phone.replace(/\D/g, "").length;
    if (!/^\+?[\d()\-\s]+$/.test(phone) || digitCount < 8 || digitCount > 15) {
      errors.push("Nomor telepon opsional harus berisi 8–15 angka.");
    }
  }

  if (!cartValidation.canPrepareCheckout) errors.push(cartValidation.message);
  if (cartValidation.canPrepareCheckout && !summarizeCart(lines, catalog)) {
    errors.push("Harga keranjang tidak dapat dihitung. Periksa kembali item.");
  }

  const customer: CustomerSnapshot | null = name && name.length >= 2
    ? { name, phone: customerPhone.trim() ? phone : null }
    : null;

  return { isValid: errors.length === 0, errors, customer };
}
