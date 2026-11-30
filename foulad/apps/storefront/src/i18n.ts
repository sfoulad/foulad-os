export type Locale = "en" | "ar"

const en = {
  shop: "Shop", search: "Search products", search_btn: "Search", all: "All", cart: "Cart", account: "Account",
  sign_in: "Sign in", sign_out: "Sign out", register: "Create account", email: "Email", password: "Password",
  first_name: "First name", last_name: "Last name", phone: "Phone", address: "Address", city: "City",
  add_to_cart: "Add to cart", out_of_stock: "Sold out", in_stock: "In stock", only_left: "Only {n} left",
  quantity: "Quantity", subtotal: "Subtotal", shipping: "Delivery", tax: "VAT", discount: "Discount", total: "Total",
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
  search_placeholder: "Search...", recent_searches: "Recent searches", browse_categories: "Browse categories",
  photos: "Photos", save_wishlist: "Save to wishlist", choose_option: "Choose an option", buy_now: "Buy now",
  delivery_pickup: "Delivery and pickup", free: "Free", edit: "Edit", customer_delivery: "Customer and delivery",
  store_pickup: "Store pickup", delivery: "Delivery", or_guest: "or continue as a guest.", full_name: "Full name",
  mobile: "Mobile number", continue: "Continue", pickup_point: "Pickup point", delivery_address: "Delivery address",
  new_address: "New address", block_area: "Block / area", road: "Road", building_flat: "Building / flat",
  instructions: "Delivery instructions", save_address: "Save this address to my account", delivery_option: "Delivery option",
  choose_method: "Choose an available method.", instructions_after: "Instructions after the order", pay_when_received: "Pay when you receive it",
  test: "test", review_order: "Review order", not_paid_until: "Your order is not marked paid until the store receives the payment.",
  summary: "Summary", enter_address: "Enter the address", order_received: "Order received", payment_pending: "Payment pending",
  follow_instructions: "Follow the payment instructions below. Your order is not marked paid until the store receives it.",
  view_order: "View order", not_found: "We could not find this page.", skip: "Skip to content",
  preview: "Preview: these changes are not published yet.", main_nav: "Main", tab_nav: "Navigation", home: "Home", browse: "Browse",
  switch_lang: "التبديل إلى العربية", footer_nav: "Footer", social: "Social", faq: "Frequently asked questions", contact_us: "Contact us",
  sold_out: "Sold out", sold_out_text: "This product is sold out at the moment.", ask_whatsapp: "Ask about it on WhatsApp", see_available: "See products in stock",
  whatsapp_ask: "Hello, is this available again soon: {n}",
  coming_soon: "Coming soon", coming_soon_text: "Our online store is opening soon.", coming_soon_contact: "Contact us in the meantime:",
  no_results: "No products match your search.", see_all: "See all products",
  ordering_soon: "Ordering opens soon", ordering_soon_contact: "This store is not taking online orders yet. Contact the store to order or ask a question.",
  ordering_soon_later: "This store is not taking online orders yet. Please check back soon.", message_whatsapp: "Message on WhatsApp", call: "Call", email_us: "Email",
  hours: "Opening hours", whatsapp_order: "Hello, I would like to order: {n}",
  delivery_tax_at_checkout: "Prices include VAT. Delivery is calculated at checkout.", vat_included: "Includes VAT {n}", delivery_at_checkout: "At checkout", credit: "Credit", lang_short: "ع", whatsapp: "WhatsApp", building: "Building", block: "Block", flat: "Flat", area: "Area",
}
const ar: typeof en = {
  shop: "المتجر", search: "ابحث عن المنتجات", search_btn: "بحث", all: "الكل", cart: "السلة", account: "حسابي",
  sign_in: "تسجيل الدخول", sign_out: "تسجيل الخروج", register: "إنشاء حساب", email: "البريد الإلكتروني", password: "كلمة المرور",
  first_name: "الاسم الأول", last_name: "اسم العائلة", phone: "الهاتف", address: "العنوان", city: "المدينة",
  add_to_cart: "أضف إلى السلة", out_of_stock: "نفدت الكمية", in_stock: "متوفر", only_left: "تبقّى {n} فقط",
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
  search_placeholder: "ابحث...", recent_searches: "عمليات البحث الأخيرة", browse_categories: "تصفح الفئات",
  photos: "الصور", save_wishlist: "أضف إلى المفضلة", choose_option: "اختر خيارًا", buy_now: "اشترِ الآن",
  delivery_pickup: "التوصيل والاستلام", free: "مجاني", edit: "تعديل", customer_delivery: "العميل والتوصيل",
  store_pickup: "استلام من المتجر", delivery: "توصيل", or_guest: "أو تابع كضيف.", full_name: "الاسم الكامل",
  mobile: "رقم الجوال", continue: "متابعة", pickup_point: "نقطة الاستلام", delivery_address: "عنوان التوصيل",
  new_address: "عنوان جديد", block_area: "المجمع / المنطقة", road: "الطريق", building_flat: "المبنى / الشقة",
  instructions: "تعليمات التوصيل", save_address: "احفظ هذا العنوان في حسابي", delivery_option: "خيار التوصيل",
  choose_method: "اختر طريقة متاحة.", instructions_after: "تظهر التعليمات بعد الطلب", pay_when_received: "ادفع عند الاستلام",
  test: "تجريبي", review_order: "مراجعة الطلب", not_paid_until: "لن يُسجَّل الطلب كمدفوع حتى يستلم المتجر المبلغ.",
  summary: "الملخص", enter_address: "أدخل العنوان", order_received: "تم استلام طلبك", payment_pending: "الدفع معلّق",
  follow_instructions: "اتبع تعليمات الدفع أدناه. لن يُسجَّل الطلب كمدفوع حتى يستلم المتجر المبلغ.",
  view_order: "عرض الطلب", not_found: "لم نعثر على هذه الصفحة.", skip: "انتقل إلى المحتوى",
  preview: "معاينة: هذه التغييرات لم تُنشر بعد.", main_nav: "القائمة الرئيسية", tab_nav: "التنقل", home: "الرئيسية", browse: "تصفح",
  switch_lang: "Switch to English", footer_nav: "تذييل الصفحة", social: "التواصل الاجتماعي", faq: "الأسئلة الشائعة", contact_us: "تواصل معنا",
  sold_out: "نفدت الكمية", sold_out_text: "هذا المنتج غير متوفر حاليًا.", ask_whatsapp: "استفسر عنه على واتساب", see_available: "عرض المنتجات المتوفرة",
  whatsapp_ask: "مرحبًا، هل سيتوفر هذا المنتج قريبًا: {n}",
  coming_soon: "قريبًا", coming_soon_text: "متجرنا الإلكتروني سيفتح قريبًا.", coming_soon_contact: "تواصل معنا في الأثناء:",
  no_results: "لا توجد منتجات مطابقة لبحثك.", see_all: "عرض كل المنتجات",
  ordering_soon: "الطلب عبر الموقع يبدأ قريبًا", ordering_soon_contact: "لا يستقبل هذا المتجر الطلبات عبر الإنترنت بعد. تواصل مع المتجر للطلب أو للاستفسار.",
  ordering_soon_later: "لا يستقبل هذا المتجر الطلبات عبر الإنترنت بعد. يرجى العودة قريبًا.", message_whatsapp: "راسلنا على واتساب", call: "اتصل", email_us: "البريد الإلكتروني",
  hours: "ساعات العمل", whatsapp_order: "مرحبًا، أود طلب: {n}",
  delivery_tax_at_checkout: "الأسعار شاملة ضريبة القيمة المضافة. تُحسب رسوم التوصيل عند إتمام الطلب.", vat_included: "شامل ضريبة القيمة المضافة {n}", delivery_at_checkout: "عند إتمام الطلب", credit: "رصيد", lang_short: "EN", whatsapp: "واتساب", building: "مبنى", block: "مجمع", flat: "شقة", area: "منطقة",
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
