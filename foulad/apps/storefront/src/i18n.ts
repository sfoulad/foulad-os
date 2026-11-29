export type Locale = "en" | "ar"

const en = {
  shop: "Shop", search: "Search products", search_btn: "Search", all: "All", cart: "Cart", account: "Account",
  sign_in: "Sign in", sign_out: "Sign out", register: "Create account", email: "Email", password: "Password",
  first_name: "First name", last_name: "Last name", phone: "Phone", address: "Address", city: "City",
  add_to_cart: "Add to cart", out_of_stock: "Out of stock", in_stock: "In stock", only_left: "Only {n} left",
  quantity: "Quantity", subtotal: "Subtotal", shipping: "Shipping", tax: "VAT", discount: "Discount", total: "Total",
  checkout: "Checkout", continue_shopping: "Continue shopping", empty_cart: "Your cart is empty.",
  promo: "Promo code", apply: "Apply", remove: "Remove", update: "Update",
  delivery_details: "Delivery details", save_continue: "Save and continue", delivery_method: "Delivery method",
  payment: "Payment", place_order: "Place order", sandbox_note: "Sandbox payment: no real money is charged.",
  scenario_success: "Approve (sandbox)", scenario_decline: "Decline (sandbox)",
  order_placed: "Thank you! Your order is confirmed.", order: "Order", orders: "Your orders", no_orders: "No orders yet.",
  status: "Status", featured: "Featured", categories: "Categories", sort: "Sort", newest: "Newest",
  price_low: "Price: low to high", price_high: "Price: high to low", results: "{n} products",
  error_generic: "Something went wrong. Please try again.", error_login: "Email or password is incorrect.",
  error_payment: "The payment was declined. Please try another method.", language: "العربية",
  powered: "Powered by Sedra", demo: "Demonstration store with sample data.", back: "Back",
  checkout_closed: "Online checkout opens soon. Contact us to order in the meantime.",
  test_checkout: "Controlled test checkout: sandbox payment, recorded as a test order and excluded from sales reports.",
  offline_delivery_only: "with delivery", offline_pickup_only: "with pickup", error_offline_mismatch: "This payment method does not fit the delivery option you chose. Please choose another.",
  pay_on_receipt: "You pay when you receive your order. Nothing is charged now.", payment_instructions: "How to pay", bank_name: "Bank", account_name: "Account name", iban: "IBAN", swift: "SWIFT",
  awaiting_payment: "Your order is placed and waiting for payment.",
}
const ar: typeof en = {
  shop: "المتجر", search: "ابحث عن المنتجات", search_btn: "بحث", all: "الكل", cart: "السلة", account: "حسابي",
  sign_in: "تسجيل الدخول", sign_out: "تسجيل الخروج", register: "إنشاء حساب", email: "البريد الإلكتروني", password: "كلمة المرور",
  first_name: "الاسم الأول", last_name: "اسم العائلة", phone: "الهاتف", address: "العنوان", city: "المدينة",
  add_to_cart: "أضف إلى السلة", out_of_stock: "غير متوفر", in_stock: "متوفر", only_left: "تبقّى {n} فقط",
  quantity: "الكمية", subtotal: "المجموع الفرعي", shipping: "التوصيل", tax: "ضريبة القيمة المضافة", discount: "الخصم", total: "الإجمالي",
  checkout: "إتمام الشراء", continue_shopping: "متابعة التسوق", empty_cart: "سلتك فارغة.",
  promo: "رمز الخصم", apply: "تطبيق", remove: "إزالة", update: "تحديث",
  delivery_details: "بيانات التوصيل", save_continue: "حفظ ومتابعة", delivery_method: "طريقة التوصيل",
  payment: "الدفع", place_order: "تأكيد الطلب", sandbox_note: "دفع تجريبي: لن يتم خصم أي مبلغ حقيقي.",
  scenario_success: "موافقة (تجريبي)", scenario_decline: "رفض (تجريبي)",
  order_placed: "شكرًا لك! تم تأكيد طلبك.", order: "الطلب", orders: "طلباتك", no_orders: "لا توجد طلبات بعد.",
  status: "الحالة", featured: "مختارات", categories: "الأقسام", sort: "الترتيب", newest: "الأحدث",
  price_low: "السعر: من الأقل", price_high: "السعر: من الأعلى", results: "{n} منتج",
  error_generic: "حدث خطأ. يرجى المحاولة مرة أخرى.", error_login: "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
  error_payment: "تم رفض الدفع. يرجى تجربة طريقة أخرى.", language: "English",
  powered: "مدعوم بواسطة سيدرا", demo: "متجر تجريبي ببيانات نموذجية.", back: "رجوع",
  checkout_closed: "الدفع عبر الإنترنت سيتوفر قريبًا. تواصل معنا للطلب في الأثناء.",
  test_checkout: "دفع تجريبي مراقَب: دفع تجريبي يُسجَّل كطلب تجريبي ولا يُحتسب في تقارير المبيعات.",
  offline_delivery_only: "مع التوصيل", offline_pickup_only: "مع الاستلام", error_offline_mismatch: "طريقة الدفع هذه لا تناسب خيار التوصيل الذي اخترته. يرجى اختيار طريقة أخرى.",
  pay_on_receipt: "تدفع عند استلام طلبك. لن يتم خصم أي مبلغ الآن.", payment_instructions: "طريقة الدفع", bank_name: "البنك", account_name: "اسم الحساب", iban: "رقم الآيبان", swift: "سويفت",
  awaiting_payment: "تم تسجيل طلبك وهو بانتظار الدفع.",
}
export const dict = { en, ar }
export type Dict = typeof en
export const t = (l: Locale) => dict[l]
export const fmt = (s: string, n: number | string) => s.replace("{n}", String(n))

/** BHD (and other GCC currencies) with the correct minor units, localized digits. */
export function money(amount: number | null | undefined, currency: string, locale: Locale) {
  if (amount === null || amount === undefined) return ""
  const code = currency.toUpperCase()
  const digits = ["BHD", "KWD", "OMR", "JOD"].includes(code) ? 3 : 2
  return new Intl.NumberFormat(locale === "ar" ? "ar-BH" : "en-BH", { style: "currency", currency: code, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount)
}

/** Localized product fields stored by Sedra in Medusa metadata. */
export const loc = (l: Locale, en?: string | null, arVal?: string | null) => (l === "ar" && arVal ? arVal : en ?? "")
