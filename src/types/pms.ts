import type { BillLedgerLine, BillTaxRow } from '../utils/billCalculator';

export type AdminModuleId =
  | 'dashboard'
  | 'stayOverview'
  | 'frontDesk'
  | 'invoice'
  | 'rooms'
  | 'housekeeping'
  | 'bookingEngine'
  | 'staff'
  | 'userList'
  | 'pos'
  | 'inventory'
  | 'otaManager'
  | 'finance'
  | 'reports'
  | 'auditLogs'
  | 'notifications'
  | 'profile'
  | 'membership'
  | 'more';

export type RoomStatus =
  | 'Available'
  | 'Occupied'
  | 'Reserved'
  | 'Dirty'
  | 'Clean'
  | 'Inspection'
  | 'Out of Service'
  | 'Blocked';

export interface Room {
  id: string;
  hotelId?: string;
  number: string;
  category: string;
  floor?: string;
  bedType?: string;
  rate: number;
  status: RoomStatus;
  cleaningStatus?: string;
  maxOccupancy?: number;
  extraPersonCharge?: number;
  amenities?: string[];
}

export interface BookedServiceSelection {
  serviceId: string;
  serviceName: string;
  amount: number;
}

export interface Booking {
  id: string;
  bookedServices?: BookedServiceSelection[];
  hotelId?: string;
  bookingNo?: string;
  grcNumber?: string;
  guestName: string;
  customerName?: string;
  mobile: string;
  email: string;
  aadhaarNumber: string;
  idType?: string;
  idNumber?: string;
  address: string;
  city?: string;
  state?: string;
  pincode?: string;
  nationality?: string;
  companyName?: string;
  gstNumber?: string;
  voucherNumber?: string;
  sourceBookingId?: string;
  checkInDate: string;
  checkInTime?: string;
  arrivalTime?: string;
  checkOutDate: string;
  checkOutTime?: string;
  departureTime?: string;
  nights: number;
  adults: number;
  children: number;
  roomNumber: string;
  roomNumbers?: string[];
  roomType: string;
  bookedRooms?: any[];
  requirements?: any[];
  otherServices?: any[];
  payments?: any[];
  earlyCheckInCharge?: number;
  hasExtraBed?: boolean;
  extraBedCount?: number;
  extraBedRate?: number;
  bookingAmount?: number;
  roomSubtotal?: number;
  discountAmount?: number;
  discount?: number;
  gstRate?: number;
  gstAmount?: number;
  isWithoutGst?: boolean;
  gstInvoice?: boolean;
  taxRate?: number;
  taxAmount?: number;
  totalPayable?: number;
  advanceAmount: number;
  amountPaid?: number;
  dueAmount?: number;
  refundAmount?: number;
  paymentMethod: string;
  paymentStatus?: 'Unpaid' | 'Partially Paid' | 'Fully Paid' | 'Refunded';
  bookingSource: string;
  bookingType?: 'Individual' | 'Group' | 'Corporate' | 'Event' | string;
  bookingCategory?: 'individual' | 'group' | 'corporate' | 'event';
  groupName?: string;
  eventVenueName?: string;
  isSameDayStay?: boolean;
  stayHours?: number;
  travelAgentId?: string;
  travelAgentName?: string;
  agentCommission?: number;
  status: string;
  isCheckedIn?: boolean;
  isCompleted?: boolean;
  bookingDate?: string;
  notes?: string;
}

export interface ExtraCharge {
  id: string;
  category: string;
  description: string;
  amount: number;
  date?: string;
  dateTime?: string;
  sourceType?: string;
  sourceId?: string;
}

export interface CFormDetails {
  passportNumber?: string;
  passportCountry?: string;
  passportIssueDate?: string;
  passportExpiryDate?: string;
  visaNumber?: string;
  visaType?: string;
  visaExpiryDate?: string;
  arrivalDateInIndia?: string;
  portOfArrival?: string;
  nextDestination?: string;
}

export interface GuestCheckIn {
  id: string;
  hotelId?: string;
  bookingId?: string;
  grcNumber?: string;
  guestName: string;
  mobile?: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  nationality?: string;
  comingFrom?: string;
  goingTo?: string;
  purposeOfVisit?: string;
  mealPlan?: string;
  idType?: string;
  idNumber?: string;
  aadhaarNumber?: string;
  companyName?: string;
  gstNumber?: string;
  voucherNumber?: string;
  bookingType?: 'Individual' | 'Group' | 'Corporate' | 'Event' | string;
  bookingCategory?: 'individual' | 'group' | 'corporate' | 'event';
  bookingSource?: string;
  groupName?: string;
  eventVenueName?: string;
  isSameDayStay?: boolean;
  stayHours?: number;
  travelAgentId?: string;
  travelAgentName?: string;
  agentCommission?: number;
  roomNumber: string;
  roomType?: string;
  roomRate: number;
  nights?: number;
  checkInDate: string;
  checkInTime?: string;
  arrivalTime?: string;
  checkOutDate: string;
  checkOutTime?: string;
  departureTime?: string;
  earlyCheckInCharge?: number;
  lateCheckOutCharge?: number;
  extraBedCharge?: number;
  hasExtraBed?: boolean;
  extraBedCount?: number;
  extraBedRate?: number;
  extraPersonChargeApplied?: number;
  adults?: number;
  children?: number;
  discount?: number;
  discountAmount?: number;
  advanceAmount?: number;
  advancePaid?: number;
  paymentMethod?: string;
  payments?: any[];
  otherServices?: any[];
  isGroupCheckIn?: boolean;
  bookedRooms?: any[];
  gstRate?: number;
  gstAmount?: number;
  isWithoutGst?: boolean;
  isCFormRequired?: boolean;
  cFormData?: CFormDetails;
  guestSignature?: string;
  checkedInBy?: string;
  bookedServices?: BookedServiceSelection[];
  extraCharges?: ExtraCharge[];
  status?: string;
  checkedOutDateTime?: string;
}

export interface Invoice {
  id: string;
  hotelId?: string;
  invoiceNumber: string;
  bookingId: string;
  checkInId?: string;
  guestName: string;
  guestMobile?: string;
  mobile?: string;
  guestAddress?: string;
  companyName?: string;
  guestGstNumber?: string;
  gstNumber?: string;
  roomNumber: string;
  roomNumbers?: string[];
  checkInDate: string;
  checkOutDate: string;
  nights?: number;
  roomCharges: number;
  extraBedCharges?: number;
  extraPersonCharges?: number;
  earlyCheckInCharges?: number;
  lateCheckOutCharges?: number;
  foodCharges: number;
  waterCharges: number;
  laundryCharges?: number;
  serviceCharges?: number;
  fineCharges?: number;
  otherCharges: number;
  extraChargesTotal?: number;
  subtotal: number;
  discount: number;
  taxableAmount?: number;
  gstRate?: number;
  gst: number;
  cgst?: number;
  sgst?: number;
  taxAmount?: number;
  taxRows?: BillTaxRow[];
  isWithoutGst?: boolean;
  isSeparateInvoice?: boolean;
  parentInvoiceId?: string;
  invoiceScope?: 'Only Booking' | 'Booking + Other Services';
  invoiceType?:
    | 'Booking Invoice'
    | 'Stay Checkout Invoice'
    | 'Proforma Invoice'
    | 'Tax Invoice'
    | 'Bill of Supply'
    | 'Credit Note';
  documentType?: 'Invoice' | 'CreditNote';
  creditNoteNumber?: string;
  originalInvoiceId?: string;
  originalInvoiceNumber?: string;
  creditNoteReason?: string;
  supersededByInvoiceId?: string;
  supersededByCreditNoteId?: string;
  supersededAt?: string;
  finalAmount: number;
  totalAmount?: number;
  advancePaid?: number;
  paidAmount?: number;
  pendingAmount?: number;
  refundDue?: number;
  isPaid: boolean;
  paymentStatus?: 'Unpaid' | 'Partially Paid' | 'Paid' | 'Cancelled' | 'Refunded' | 'Settled' | 'Reversed';
  invoiceStatus?: 'Draft' | 'Generated' | 'Finalized' | 'Cancelled' | 'Superseded' | 'Reversed';
  paymentMethod?: string;
  ledgerLines?: BillLedgerLine[];
  amountInWords?: string;
  billEngine?: string;
  dateCreated: string;
  date?: string;
}

export interface PosCategory {
  id: string;
  hotelId?: string;
  name: string;
  subcategories?: string[];
  isActive?: boolean;
}

export interface PosTable {
  id: string;
  hotelId?: string;
  tableNumber: string;
  floor?: string;
  capacity: number;
  status?: 'Available' | 'Occupied' | 'Reserved' | 'Cleaning' | string;
  isActive?: boolean;
}

export interface RoomBlock {
  id: string;
  hotelId?: string;
  roomNumber: string;
  startDate: string;
  endDate: string;
  reason?: string;
}

export interface CashHandover {
  id: string;
  hotelId?: string;
  date: string;
  amount: number;
  handedBy?: string;
  receivedBy?: string;
  paymentMethod?: string;
  notes?: string;
  status?: string;
}

export interface PosItem {
  id: string;
  hotelId?: string;
  code?: string;
  name: string;
  category: string;
  subcategory?: string;
  subCategory?: string;
  price: number;
  costPrice?: number;
  gstRate?: number;
  taxRate?: number;
  isVeg?: boolean;
  isAvailable?: boolean;
  available?: boolean;
  isActive?: boolean;
  kitchenStation?: 'Main Kitchen' | 'Tandoor' | 'Beverage Bar' | 'Bakery' | string;
  prepTime?: number;
  description?: string;
  variants?: Array<{ name: string; price: number }>;
  addons?: Array<{ name: string; price: number }>;
  mealWindows?: string[];
  stockTracking?: boolean;
  currentStock?: number;
}

export interface PosOrderItem {
  itemId: string;
  name?: string;
  itemName?: string;
  quantity: number;
  qty?: number;
  price: number;
  menuPrice?: number;
  total: number;
  taxRate?: number;
  variant?: string;
  addons?: string[];
  notes?: string;
  kitchenStation?: string;
  itemStatus?: 'Pending' | 'Preparing' | 'Ready' | 'Served' | string;
}

export interface PosOrder {
  id: string;
  hotelId?: string;
  bookingId?: string;
  checkInId?: string;
  checkinId?: string;
  orderNumber?: string;
  kotNumber?: string;
  orderType: 'Dine In' | 'Takeaway' | 'Room Service' | string;
  roomNumber?: string;
  tableNumber?: string;
  tableNo?: string;
  pax?: number;
  waiterName?: string;
  guestName?: string;
  customerName?: string;
  customerPhone?: string;
  items: PosOrderItem[];
  subtotal: number;
  discount?: number;
  discountType?: 'Percent' | 'Fixed';
  discountValue?: number;
  packagingCharge?: number;
  pickupTime?: string;
  taxAmount?: number;
  gstAmount?: number;
  gstRate?: number;
  isWithoutGst?: boolean;
  totalAmount: number;
  grandTotal?: number;
  postToRoomBill?: boolean;
  isPaid?: boolean;
  amountPaid?: number;
  balanceDue?: number;
  paymentStatus: 'Paid' | 'Partially Paid' | 'Unpaid' | 'Unpaid (Room Folio)' | string;
  paymentMethod?: string;
  payments?: Array<{
    id?: string;
    method: string;
    amount: number;
    reference?: string;
    date?: string;
  }>;
  status: string;
  kotStatus?: 'KOT Sent' | 'Kitchen Accepted' | 'Preparing' | 'Ready' | 'Served' | 'Cancelled' | string;
  isOpenCheck?: boolean;
  isHeld?: boolean;
  instructions?: string;
  voidReason?: string;
  voidedAt?: string;
  refundAmount?: number;
  priceOverrides?: Array<{
    name: string;
    originalPrice: number;
    newPrice: number;
    reason?: string;
    by?: string;
  }>;
  date?: string;
  createdAt?: string;
  dateTime?: string;
}

export interface HousekeepingLog {
  id: string;
  hotelId?: string;
  roomNumber: string;
  date: string;
  assignedStaff: string;
  cleaningType?: string;
  status: 'Pending' | 'In Progress' | 'Assigned' | 'Cleaned' | 'Inspected' | string;
  notes?: string;
}

export interface LaundryOrder {
  id: string;
  hotelId?: string;
  bookingId?: string;
  checkInId?: string;
  orderNumber?: string;
  orderType?: string;
  roomNumber: string;
  guestName?: string;
  itemsSummary?: string;
  amount: number;
  totalAmount?: number;
  paymentStatus?: string;
  status: string;
  date: string;
}

export interface LostFoundItem {
  id: string;
  hotelId?: string;
  itemName: string;
  roomNumber: string;
  foundBy?: string;
  status: string;
  date: string;
}

export interface InventoryProduct {
  id: string;
  hotelId?: string;
  name: string;
  sku?: string;
  category: string;
  unit: string;
  currentStock: number;
  minStockLevel: number;
  unitPrice: number;
}

export interface InventoryPurchase {
  id: string;
  hotelId?: string;
  poNumber?: string;
  supplierName: string;
  itemName?: string;
  quantity?: number;
  totalAmount: number;
  status: string;
  date: string;
}

export interface SupplierRecord {
  id: string;
  hotelId?: string;
  name: string;
  phone?: string;
  category?: string;
  gstNumber?: string;
}

export interface OtaChannel {
  id: string;
  hotelId?: string;
  name: string;
  commissionPct?: number;
  status: string;
  lastSyncedAt?: string;
}

export interface TravelAgent {
  id: string;
  hotelId?: string;
  name: string;
  agencyName?: string;
  phone: string;
  email?: string;
  commissionRate?: number;
  status?: string;
}

export interface Expense {
  id: string;
  hotelId?: string;
  expenseNo?: string;
  category: string;
  department?: string;
  vendorName?: string;
  date: string;
  description: string;
  amount: number;
  paymentMethod?: string;
  paymentStatus?: string;
  approvalStatus?: string;
}

export interface PettyCashRecord {
  id: string;
  hotelId?: string;
  type: 'Cash In' | 'Cash Out' | string;
  description: string;
  amount: number;
  date: string;
  handledBy?: string;
}

export interface CashBankAccount {
  id: string;
  hotelId?: string;
  accountName: string;
  accountType: string;
  bankName?: string;
  accountNumber?: string;
  balance: number;
}

export interface FinanceVoucher {
  id: string;
  hotelId?: string;
  voucherNo: string;
  voucherType: 'Payment' | 'Receipt' | string;
  partyName: string;
  amount: number;
  paymentMode: string;
  narration?: string;
  date: string;
}

export interface DailyClosing {
  id: string;
  hotelId?: string;
  date: string;
  shift?: string;
  cashCollected: number;
  upiCollected: number;
  cardCollected?: number;
  expensesTotal?: number;
  closedBy?: string;
  notes?: string;
}

export interface WaterBottleLog {
  id: string;
  hotelId?: string;
  bookingId?: string;
  checkInId?: string;
  recordType?: string;
  serviceName?: string;
  configuredAmount?: number;
  chargeAmount?: number;
  isChargeable?: boolean;
  roomNumber: string;
  guestName?: string;
  quantity?: number;
  totalBottles?: number;
  complimentaryQty: number;
  complimentaryCount?: number;
  chargeableQty: number;
  extraChargeableCount?: number;
  unitPrice?: number;
  ratePerBottle?: number;
  totalAmount?: number;
  totalCharge?: number;
  amount?: number;
  date: string;
  dateTime?: string;
  createdAt?: string;
  suppliedBy?: string;
  loggedBy?: string;
  staffName?: string;
  notes?: string;
}

export interface StaffMember {
  id: string;
  hotelId?: string;
  name: string;
  mobile: string;
  email?: string;
  department: string;
  designation: string;
  role?: string;
  shift?: string;
  salary?: number;
  allowedModules?: string[];
  username: string;
  password?: string;
  plainPassword?: string;
  status: string;
}

export interface AuditLogItem {
  id: string;
  hotelId?: string;
  action: string;
  performedBy: string;
  details: string;
  dateTime: string;
}

export interface AppNotificationItem {
  id: string;
  hotelId?: string;
  title: string;
  message: string;
  type?: string;
  read?: boolean;
  createdAt?: string;
}

export interface HotelProfile {
  id: string;
  name: string;
  /** Banquet halls of this hotel (Rooms -> Banquet Halls). */
  banquetHalls?: any[];
  address?: string;
  state?: string;
  placeOfSupply?: string;
  phoneNumber?: string;
  phone?: string;
  emailAddress?: string;
  email?: string;
  gstNumber?: string;
  panNumber?: string;
  logoUrl?: string;
  website?: string;
  /** POS bill branding set in POS settings on /admin (food bills only). */
  posRestaurantName?: string;
  posLogoUrl?: string;
  posFssaiNumber?: string;
  checkInTime?: string;
  checkOutTime?: string;
  invoicePrefix?: string;
  nextInvoiceSequence?: number;
  startingInvoiceNumber?: number;
  grcPrefix?: string;
  nextGrcSequence?: number;
  defaultGstRate?: number;
  roomGstRate?: number;
  foodGstRate?: number;
  roomRateIncludesGst?: boolean;
  taxOnAncillary?: boolean;
  waterBottleRate?: number;
  roomSacCode?: string;
  fnbSacCode?: string;
  laundrySacCode?: string;
  isGstEnabled?: boolean;
  earlyCheckInFee?: number;
  lateCheckOutFee?: number;
  earlyCheckInEnabled?: boolean;
  earlyCheckInType?: 'hourly' | 'fixed';
  earlyCheckInHourlyRate?: number;
  earlyCheckInFixedRate?: number;
  inHouseKitchenAvailable?: boolean;
  inHouseRestaurantAvailable?: boolean;
  posOutletName?: string;
  posA4InvoiceEnabled?: boolean;
  posDefaultInvoiceFormat?: 'thermal' | 'a4';
  status?: string;
  packageId?: string;
  subscriptionPlan?: string;
  subscriptionStatus?: string;
  subscriptionPrice?: number;
  subscriptionActivatedAt?: string;
  trialStartDate?: string;
  subscriptionEndDate?: string;
  renewalRequest?: any;
  subscriptionPayments?: any[];
  subscriptionInvoices?: any[];
}

export interface AdminSession {
  token: string;
  role: string;
  rawRole: string;
  hotelId: string;
  username: string;
  hotel?: HotelProfile | null;
  staff?: StaffMember | null;
}

export interface PmsStateSnapshot {
  hotels: HotelProfile[];
  rooms: Room[];
  bookings: Booking[];
  checkins: GuestCheckIn[];
  invoices: Invoice[];
  posItems: PosItem[];
  posCategories?: PosCategory[];
  posTables?: PosTable[];
  posOrders: PosOrder[];
  posAdvanceBookings: any[];
  roomBlocks?: RoomBlock[];
  handovers?: CashHandover[];
  cleaningLogs: HousekeepingLog[];
  laundryOrders: LaundryOrder[];
  lostAndFound: LostFoundItem[];
  inventoryProducts: InventoryProduct[];
  inventoryPurchases: InventoryPurchase[];
  vendors: SupplierRecord[];
  otaChannels: OtaChannel[];
  travelAgents: TravelAgent[];
  expenses: Expense[];
  pettyCash: PettyCashRecord[];
  cashBankAccounts: CashBankAccount[];
  vouchers: FinanceVoucher[];
  ownerPayments: any[];
  reimbursements: any[];
  dailyClosings: DailyClosing[];
  waterBottles: WaterBottleLog[];
  staff: StaffMember[];
  rolePermissions?: any[];
  auditLogs: AuditLogItem[];
  notifications: AppNotificationItem[];
  packages?: any[];
  systemWebsite?: any;
}
