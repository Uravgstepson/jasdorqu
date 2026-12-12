export type OrderStatus =
  | "pending_payment"
  | "paid"
  | "payment_failed"
  | "expired"
  | "cancelled";

export interface OrderProductSnapshot {
  productId: string;
  dealId: string;
  productName: string;
  dealName: string;
  variantId: string | null;
  variantLabel: string | null;
  quantity: number;
  unitPriceIdr: number;
  referencePriceIdr: number;
  subtotalIdr: number;
  savingsIdr: number;
}

export interface CustomerSnapshot {
  name: string;
  phone: string | null;
}

export interface Order {
  id: string;
  orderNumber: string;
  customer: CustomerSnapshot;
  outletId: string;
  outletName: string;
  merchantName: string;
  products: OrderProductSnapshot[];
  itemCount: number;
  subtotalIdr: number;
  discountTotalIdr: number;
  referenceTotalIdr: number;
  totalSavingsIdr: number;
  merchantGoodsAmountIdr: number;
  serviceFeeIdr: number;
  additionalFeeIdr: number;
  grandTotalIdr: number;
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

export interface OrderCreationInput {
  lines: readonly import("../cart/types").CartLine[];
  customerName: string;
  customerPhone: string;
}

export interface OrderValidationResult {
  isValid: boolean;
  errors: string[];
  customer: CustomerSnapshot | null;
}

export interface OrderLoadResult {
  orders: Order[];
  available: boolean;
  recoveredInvalidData: boolean;
}

export interface OrderRepository {
  load(): Promise<OrderLoadResult>;
  add(order: Order): Promise<boolean>;
  updateStatus(
    orderId: string,
    nextStatus: OrderStatus,
    updatedAt?: string,
  ): Promise<Order | null>;
}
