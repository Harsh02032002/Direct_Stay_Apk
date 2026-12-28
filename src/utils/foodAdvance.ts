/**
 * POS advance food / banquet bookings are shared with the web PMS (/admin) and use
 * its field names (guestOrGroupName, mobile, pax, menuCuisine, bookingNumber, ...).
 * Older app versions saved guestName / phone / guestsCount / menuSummary instead,
 * so reading always accepts both.
 */
export interface FoodAdvanceView {
  bookingNo: string;
  name: string;
  phone: string;
  pax: number;
  menu: string;
  eventTime: string;
}

export function foodAdvanceView(b: any): FoodAdvanceView {
  return {
    bookingNo: String(b?.bookingNumber || b?.id || ''),
    name: String(b?.guestOrGroupName || b?.guestName || b?.companyName || 'Banquet Guest'),
    phone: String(b?.mobile || b?.phone || ''),
    pax: Math.max(0, Number(b?.pax ?? b?.guestsCount ?? 0) || 0),
    menu: String(b?.menuCuisine || b?.menuSummary || ''),
    eventTime: String(b?.eventTime || ''),
  };
}

/** Same numbering as /admin: FAB-1001, FAB-1002, ... */
export function nextFoodAdvanceNumber(list: any[]): string {
  const nums = (list || []).map((b) => {
    const m = String(b?.bookingNumber || '').match(/(\d+)$/);
    return m ? parseInt(m[1], 10) : 1000;
  });
  return `FAB-${Math.max(1000, ...nums) + 1}`;
}
