export type UserRole = 'owner' | 'accountant' | 'scale' | 'representative' | 'pending';

export interface UserProfile {
  uid: string;
  email: string;
  username?: string;
  role: UserRole;
  assignedPlantId?: string;
  name?: string;
  requestedRole?: string;
}

export interface Plant {
  id: string;
  name: string;
  location?: string;
  createdAt?: any;
  color?: string; // أضفنا خاصية اللون
}

export interface Sale {
  id: string;
  plantId: string;
  date: any;
  customerName: string;
  materialType: string;
  trips: number;
  quantityM3: number;
  pricePerM3: number;
  totalAmount: number;
  paymentType: string;
  paymentMethod?: 'Cash' | 'Transfer' | 'Credit' | 'Advance';
  isPayLaterToday?: boolean;
  recordedBy: string;
  receiptNumber?: string;
  bookNumber?: string;
  truckNumber?: string;
  notes?: string;
  receivedAt?: 'Plant' | 'External';
  recipientName?: string;
  bankAccountName?: string;
  discountAmount?: number;
  subTotal?: number;
  taxAmount?: number;
  isTaxEnabled?: boolean;
  taxMethod?: 'inclusive' | 'exclusive';
  createdAt?: any;
  lastPlantId?: string;
}

export interface Customer {
  id: string;
  name: string;
  balance: number;
  priceTier?: string;
  sortOrder?: number;
  hasVat?: boolean;
  vatMethod?: 'inclusive' | 'exclusive';
  allowedPlantIds?: string[];
  isEndOfDayPayer?: boolean;
}

export interface Supplier {
  id: string;
  name: string;
  balance: number;
  totalLitersSupplied: number;
}

export interface Equipment {
  id: string;
  name: string;
  hourMeter: number;
  dieselConsumptionLiters: number;
  plantId: string;
}

export interface Employee {
  id: string;
  name: string;
  baseSalary: number;
  overtimeRate: number;
  advances: number;
  plantId: string;
}

export interface Expense {
  id: string;
  plantId: string;
  date: any;
  amount: number;
  description: string;
  category: string;
  recipient?: string;
  recordedBy: string;
  representativeId?: string; // ID of the rep who made the purchase
  vendorId?: string; // ID of the vendor the purchase was from
  fileUrl?: string; // URL to the attached invoice/receipt
  localId?: string;
  isVerifiedAmount?: boolean;
  aiWarning?: string;
  materialType?: string;
  employeeId?: string;
}

export interface Representative {
  id: string;
  userId: string; // Link to user account
  name: string;
  custodyBalance: number; // Current funds held by the rep
}

export interface Vendor {
  id: string;
  name: string;
  balance: number; // Balance owed to the vendor
  type: string; // e.g., 'قطع غيار', 'صيانة', etc.
}

export interface CustodyTransaction {
  id: string;
  representativeId: string;
  date: any;
  amount: number;
  type: 'add' | 'deduct'; // Add funds to custody, deduct (due to purchase or return)
  description: string;
  recordedBy: string;
}
