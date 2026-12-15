export type AppRole = 'SuperAdmin' | 'RestaurantOwner' | 'RestaurantAdmin' | 'RestaurantManager' | 'Waiter' | 'Cook' | 'KitchenStaff' | 'Customer';

export interface User {
  userId: string;
  tenantId: string | null;
  email: string;
  fullName: string;
  roles: AppRole[];
}

export interface Branch {
  id: string;
  tenantId: string;
  name: string;
}

export interface MenuItem {
  id: string;
  categoryId: string;
  category: string;
  name: string;
  description?: string;
  price: number;
  originalPrice?: number;
  discountPercent?: number;
  imageUrl?: string;
  isAvailable: boolean;
}

export interface RestaurantOrder {
  id: string;
  orderNumber: number;
  status: string;
  orderType: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
  total?: number;
  tableNumber?: string;
  waiterId?: string;
  waiterName?: string;
  createdByName?: string;
  itemCount?: number;
  itemName?: string;
  itemNotes?: string;
  quantity?: number;
  unitPrice?: number;
}
