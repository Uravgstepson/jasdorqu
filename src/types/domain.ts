export type UserRole = "owner" | "admin" | "penjasdor" | "automation";

export type OrderStatus =
  | "pending_payment"
  | "paid"
  | "procurement"
  | "ready_for_pickup"
  | "completed"
  | "cancelled";

export type PaymentStatus = "pending" | "paid" | "failed" | "expired";

export interface OutletSummary {
  id: string;
  name: string;
  area: string;
  isOpen: boolean;
}

export interface OrderSnapshot {
  id: string;
  outletId: string;
  pickupName: string;
  whatsappNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  totalAmountIdr: number;
  createdAt: string;
}
