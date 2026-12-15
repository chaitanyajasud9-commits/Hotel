import type { Request } from 'express';

export type AppRole = 'SuperAdmin' | 'RestaurantOwner' | 'RestaurantAdmin' | 'RestaurantManager' | 'Waiter' | 'Cook' | 'KitchenStaff' | 'Customer';

export interface AuthUser {
  userId: string;
  tenantId: string | null;
  email: string;
  fullName: string;
  roles: AppRole[];
}

export interface BranchContext {
  tenantId: string;
  dataSpace: string;
  name: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      branch?: BranchContext;
    }
  }
}

export type AuthRequest = Request;
