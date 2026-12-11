export type OutletOperationalStatus = "active" | "temporarily_closed" | "permanently_closed" | "pending_verification";

export interface CustomerOutlet {
  id: string;
  merchantName: string;
  name: string;
  address: string;
  city: string;
  province: string;
  status: OutletOperationalStatus;
  acceptsOrders: boolean;
  availableDealCount: number;
}
