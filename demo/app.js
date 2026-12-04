const STORAGE_KEY = "shebeek-lobeek-demo-v4";
const DELIVERY_FEE = 25;
try {
  localStorage.removeItem("shebeek-lobeek-demo-v1");
  localStorage.removeItem("shebeek-lobeek-demo-v2");
  localStorage.removeItem("shebeek-lobeek-demo-v3");
} catch {}
const categories = [
  { name: "الكل", icon: "✦" },
  { name: "مطاعم", icon: "🍽️" },
  { name: "صيدليات", icon: "💊" },
  { name: "سوبر ماركت", icon: "🛒" },
  { name: "السوق", icon: "🥬" },
  { name: "مشروبات", icon: "🥤" },
  { name: "طلبات أخرى", icon: "📦" }
];
const starterProducts = [
  { id: "p1", name: "برجر", category: "مطاعم", description: "اختيارك من المطاعم", price: 165, emoji: "🍔", bg: "#f4e4d6", label: "متاح", rating: "—", stock: 12 },
  { id: "p2", name: "بيتزا", category: "مطاعم", description: "اختيارك من المطاعم", price: 195, emoji: "🍕", bg: "#f5e9cf", label: "متاح", rating: "—", stock: 10 },
  { id: "p3", name: "عصير", category: "مشروبات", description: "عصير طازج", price: 55, emoji: "🍹", bg: "#edf1d4", label: "فريش", rating: "—", stock: 20 },
  { id: "p4", name: "مشروب غازي", category: "مشروبات", description: "مشروب بارد", price: 35, emoji: "🥤", bg: "#e6edda", label: "متاح", rating: "—", stock: 20 },
  { id: "p5", name: "مياه", category: "سوبر ماركت", description: "مياه للشرب", price: 15, emoji: "💧", bg: "#e4eff4", label: "متاح", rating: "—", stock: 30 },
  { id: "p6", name: "قهوة", category: "مشروبات", description: "قهوة ساخنة", price: 45, emoji: "☕", bg: "#f0e8d9", label: "متاح", rating: "—", stock: 15 }
];
const requestCategoryLabels = { RESTAURANT: "مطعم", PHARMACY: "صيدلية", SUPERMARKET: "سوبر ماركت", MARKET: "السوق", DRINKS: "مشروبات", OTHER: "طلب عام" };

function loadState() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (stored && Array.isArray(stored.products)) {
      return { products: stored.products, orders: [], cart: stored.cart || {}, mode: "customer" };
    }
  } catch {}
  return { products: starterProducts, orders: [], cart: {}, mode: "customer" };
}

let state = loadState();
let selectedCategory = "الكل";
let toastTimer;
let authToken = null;
let currentUser = null;
let availableCouriers = [];
let pendingCourierApplications = [];
let apiCategories = [];
let registeringCustomer = false;
let applyingCourier = false;
let pendingCheckout = false;
let recoveringPassword = false;
let recoveryChallengeId = null;
let smsRecoveryAvailable = false;
let adminOrderPollTimer = null;
let adminOrderPollBusy = false;
let adminKnownOrderIds = new Set();
let adminKnownCourierApplicationIds = new Set();
let socialChallenges = { google: null, apple: null };
let googleScriptPromise = null;
let appleScriptPromise = null;
const statusLabels = {
  PENDING: "بانتظار التأكيد",
  CONFIRMED: "تم التأكيد",
  PREPARING: "قيد التحضير",
  READY_FOR_PICKUP: "جاهز للاستلام",
  PICKED_UP: "في الطريق إليك",
  DELIVERED: "تم التوصيل",
  CANCELLED: "ملغي"
};
const statusProgress = { PENDING: 0, CONFIRMED: 1, PREPARING: 2, READY_FOR_PICKUP: 2, PICKED_UP: 3, DELIVERED: 4, CANCELLED: -1 };
const adminNext = { PENDING: "CONFIRMED", CONFIRMED: "PREPARING", PREPARING: "READY_FOR_PICKUP" };
const adminNextLabel = { PENDING: "أكد الطلب", CONFIRMED: "ابدأ التحضير", PREPARING: "جاهز للاستلام" };
const formatter = new Intl.NumberFormat("ar-EG");
const visualIcons = {
  all: '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="m24 4 4.4 13.6L42 22l-13.6 4.4L24 40l-4.4-13.6L6 22l13.6-4.4L24 4Z" fill="#a7c85a"/><path d="m39 31 2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5Z" fill="#f2a15c"/></svg>',
  restaurant: '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M12 5v13m6-13v13m-3-13v38M34 5c-5 6-7 13-7 20h8V5Zm0 20v18" fill="none" stroke="#607e45" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pharmacy: '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><rect x="7" y="7" width="34" height="34" rx="10" fill="#ef806f"/><path d="M24 14v20M14 24h20" stroke="#fff" stroke-width="5" stroke-linecap="round"/></svg>',
  supermarket: '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M8 18h32l-4 22H12L8 18Z" fill="#e7b65f"/><path d="m15 18 5-10m13 10L28 8M14 25v9m10-9v9m10-9v9" stroke="#70824d" stroke-width="3" stroke-linecap="round"/><path d="M6 18h36" stroke="#70824d" stroke-width="3.5" stroke-linecap="round"/></svg>',
  market: '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M39 8C22 8 10 14 9 27c-.5 7 5 12 12 11C35 36 39 23 39 8Z" fill="#9aba59"/><path d="M11 39c7-10 14-16 24-24M20 28l-1-9m7 2 8 1" fill="none" stroke="#527044" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  drinks: '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M14 17h22l-3 25H17l-3-25Z" fill="#86c9b1"/><path d="m27 6 9 11M20 23h10" stroke="#55785f" stroke-width="3" stroke-linecap="round"/><path d="M18 32h14" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/></svg>',
  package: '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="m6 15 18-9 18 9v22l-18 9-18-9V15Z" fill="#edc98e"/><path d="m6 15 18 10 18-10M24 25v21M16 10l18 10" fill="none" stroke="#806545" stroke-width="2.5" stroke-linejoin="round"/></svg>',
  burger: '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path d="M10 27c0-11 9-18 22-18s22 7 22 18H10Z" fill="#e9ad58"/><path d="M13 31h38v5H13z" fill="#67a85c"/><path d="M11 37h42v7H11z" fill="#704431"/><path d="M14 46h36c-2 7-8 10-18 10s-16-3-18-10Z" fill="#d58c45"/><circle cx="22" cy="19" r="1.4" fill="#fff0bd"/><circle cx="32" cy="15" r="1.4" fill="#fff0bd"/><circle cx="42" cy="20" r="1.4" fill="#fff0bd"/></svg>',
  pizza: '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path d="M12 13 53 50 8 48l4-35Z" fill="#efbd62"/><path d="m12 13 41 37-11 4L8 48l4-35Z" fill="#f6d990"/><path d="M15 19 47 48" stroke="#b87540" stroke-width="5" stroke-linecap="round"/><circle cx="22" cy="27" r="3" fill="#e7765e"/><circle cx="33" cy="33" r="3" fill="#e7765e"/><circle cx="25" cy="41" r="3" fill="#e7765e"/></svg>',
  juice: '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path d="m18 20 28 0-4 36H22l-4-36Z" fill="#f2a34d"/><path d="m34 7 13 13M22 30h20" stroke="#56744a" stroke-width="3.5" stroke-linecap="round"/><path d="M23 44h18" stroke="#fff2d6" stroke-width="3" stroke-linecap="round"/><circle cx="32" cy="15" r="5" fill="#8bbf67"/></svg>',
  soda: '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path d="m19 13 26 0 3 8-3 35H19l-3-35 3-8Z" fill="#e97963"/><path d="M19 14h26M18 23h29" stroke="#f8d7b5" stroke-width="3"/><path d="M27 32h10" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M30 8h8l6 7" fill="none" stroke="#63784b" stroke-width="3" stroke-linecap="round"/></svg>',
  water: '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path d="M32 7C26 19 15 31 15 41a17 17 0 1 0 34 0C49 31 38 19 32 7Z" fill="#77bdda"/><path d="M23 42c1 5 4 8 9 9" fill="none" stroke="#e8fbff" stroke-width="3.5" stroke-linecap="round"/><circle cx="39" cy="36" r="3" fill="#dff7ff"/></svg>',
  coffee: '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path d="M14 25h34v18c0 8-6 13-17 13S14 51 14 43V25Z" fill="#c88955"/><path d="M48 29h3a8 8 0 0 1 0 16h-4" fill="none" stroke="#895a3b" stroke-width="4"/><path d="M22 17c-3-4 3-5 0-10m11 10c-3-4 3-5 0-10" fill="none" stroke="#9a7558" stroke-width="3" stroke-linecap="round"/><path d="M18 32h26" stroke="#f4dfbd" stroke-width="3" stroke-linecap="round"/></svg>'
};

function categoryIconMarkup(name) {
  const value = String(name || "");
  if (value === "الكل") return visualIcons.all;
  if (value.includes("صيدل")) return visualIcons.pharmacy;
  if (value.includes("سوبر") || value.includes("ماركت")) return visualIcons.supermarket;
  if (value.includes("السوق")) return visualIcons.market;
  if (value.includes("مشروب")) return visualIcons.drinks;
  if (value.includes("مطعم") || value.includes("مطاعم")) return visualIcons.restaurant;
  return visualIcons.package;
}

function productIconMarkup(product) {
  const name = String(product?.name || "");
  const category = String(product?.category || "");
  if (name.includes("برجر") || /burger/i.test(name)) return visualIcons.burger;
  if (name.includes("بيتزا") || /pizza/i.test(name)) return visualIcons.pizza;
  if (name.includes("عصير") || /juice/i.test(name)) return visualIcons.juice;
  if (name.includes("مياه") || name.includes("ماء") || /water/i.test(name)) return visualIcons.water;
  if (name.includes("قهوة") || /coffee/i.test(name)) return visualIcons.coffee;
  if (name.includes("غازي") || name.includes("مشروب") || /soda|drink/i.test(name)) return visualIcons.soda;
  return categoryIconMarkup(category);
}

const REMEMBERED_EMAIL_KEY = "shebeek-remembered-login-email-v1";
function setRememberedEmail(email, remember) {
  try {
    if (remember && email) localStorage.setItem(REMEMBERED_EMAIL_KEY, email.trim());
    else localStorage.removeItem(REMEMBERED_EMAIL_KEY);
  } catch {}
}
function readRememberedEmail() {
  try { return localStorage.getItem(REMEMBERED_EMAIL_KEY) || ""; } catch { return ""; }
}

function setPasswordFieldVisibility(field, button, visible) {
  field.type = visible ? "text" : "password";
  button.setAttribute("aria-pressed", String(visible));
  button.setAttribute("aria-label", visible ? "إخفاء كلمة المرور" : "إظهار كلمة المرور");
}

function setPasswordVisibility(visible) {
  setPasswordFieldVisibility(document.querySelector("#auth-password"), document.querySelector("#toggle-password-visibility"), visible);
}

function togglePasswordVisibility(fieldId, buttonId) {
  const field = document.querySelector(`#${fieldId}`);
  const button = document.querySelector(`#${buttonId}`);
  setPasswordFieldVisibility(field, button, field.type === "password");
}

function isStandaloneDemo() {
  return window.SHEBEEK_OFFLINE_DEMO === true && window.SHEBEEK_USE_REMOTE_API !== true && typeof window.localDemoRequest === "function";
}

async function apiRequest(path, { method = "GET", body, auth = true, headers = {} } = {}) {
  const requestHeaders = { Accept: "application/json", ...headers };
  if (body !== undefined) requestHeaders["Content-Type"] = "application/json";
  if (auth && authToken) requestHeaders.Authorization = `Bearer ${authToken}`;
  if (isStandaloneDemo()) {
    return window.localDemoRequest(`/api${path}`, { method, body, headers: requestHeaders });
  }
  const apiBase = (window.SHEBEEK_API_BASE_URL || "").replace(/\/+$/, "");
  let response;
  try {
    response = await fetch(`${apiBase}/api${path}`, { method, headers: requestHeaders, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error("تعذّر الاتصال بالخادم. تأكد من تشغيل API وقاعدة البيانات.");
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `تعذّر إكمال الطلب (${response.status})`);
  return payload;
}

function normalizeApiOrder(order) {
  return {
    id: order.id,
    customerName: order.recipientName,
    phone: order.phone,
    city: order.city,
    area: order.area,
    street: order.street,
    building: order.building,
    details: order.addressDetails,
    status: order.status,
    requestCategory: order.requestCategory,
    requestDetails: order.requestDetails,
    quotedAt: order.quotedAt,
    assignedCourier: Boolean(order.delivery),
    assignedCourierId: order.delivery?.courierId,
    courierName: order.delivery?.courier?.name,
    createdAt: new Date(order.createdAt).getTime(),
    items: (order.items || []).map((item) => ({
      id: item.productId,
      name: item.productName,
      emoji: state.products.find((product) => product.id === item.productId)?.emoji || "🍽️",
      price: Number(item.unitPrice),
      quantity: item.quantity
    })),
    subtotal: Number(order.subtotal),
    total: Number(order.total),
    history: (order.history || []).map((entry) => entry.toStatus)
  };
}

async function loadRoleData() {
  if (!currentUser) return;
  const catalog = await apiRequest("/catalog/products?limit=100", { auth: false });
  if (catalog.products?.length) {
    const previousProducts = state.products;
    const previousCart = state.cart;
    state.products = catalog.products.map((product) => ({
      id: product.id,
      name: product.name,
      category: product.category.name,
      categoryId: product.category.id,
      description: product.description || product.category.name,
      sku: product.sku,
      price: Number(product.price),
      stock: product.stock,
      emoji: "🍽️",
      bg: "#edf2df",
      label: product.stock > 0 ? "متاح" : "نفد",
      rating: "—"
    }));
    state.cart = Object.fromEntries(state.products.flatMap((product) => {
      const oldProduct = previousProducts.find((entry) => entry.id === product.id || entry.name === product.name);
      const quantity = oldProduct ? previousCart[oldProduct.id] : 0;
      return quantity ? [[product.id, quantity]] : [];
    }));
  }

  if (currentUser.role === "COURIER") {
    const { deliveries } = await apiRequest("/deliveries/mine");
    state.orders = deliveries.map(({ order }) => ({ ...normalizeApiOrder(order), assignedCourier: true }));
    const { user } = await apiRequest("/auth/me");
    currentUser = { ...currentUser, ...user };
  } else {
    const { orders } = await apiRequest("/orders");
    state.orders = orders.map(normalizeApiOrder);
  }

  if (currentUser.role === "ADMIN") {
    const [courierResult, categoryResult, applicationResult] = await Promise.all([
      apiRequest("/admin/couriers/available"),
      apiRequest("/catalog/categories", { auth: false }),
      apiRequest("/admin/courier-applications")
    ]);
    availableCouriers = courierResult.couriers;
    pendingCourierApplications = applicationResult.applications || [];
    adminKnownCourierApplicationIds = new Set(pendingCourierApplications.map((application) => application.id));
    apiCategories = categoryResult.categories;
    const categorySelect = document.querySelector("#add-product-form select[name=category]");
    if (apiCategories.length) categorySelect.innerHTML = apiCategories.map((category) => `<option value="${escapeHtml(category.name)}">${escapeHtml(category.name)}</option>`).join("");
    adminKnownOrderIds = new Set(state.orders.map((order) => order.id));
  }
  render();
}

function stopAdminOrderPolling() {
  if (adminOrderPollTimer) clearInterval(adminOrderPollTimer);
  adminOrderPollTimer = null;
  adminOrderPollBusy = false;
  adminKnownOrderIds.clear();
}

function startAdminOrderPolling() {
  stopAdminOrderPolling();
  if (currentUser?.role !== "ADMIN") return;
  adminKnownOrderIds = new Set(state.orders.map((order) => order.id));
  adminOrderPollTimer = setInterval(refreshAdminOrders, 12000);
}

async function refreshAdminOrders() {
  if (currentUser?.role !== "ADMIN" || document.hidden || adminOrderPollBusy) return;
  const pollingAdminId = currentUser.id;
  adminOrderPollBusy = true;
  try {
    const { orders } = await apiRequest("/orders");
    if (currentUser?.id !== pollingAdminId) return;
    const latestOrders = orders.map(normalizeApiOrder);
    const newOrders = latestOrders.filter((order) => !adminKnownOrderIds.has(order.id));
    state.orders = latestOrders;
    adminKnownOrderIds = new Set(latestOrders.map((order) => order.id));
    try {
      const courierResult = await apiRequest("/admin/couriers/available");
      if (currentUser?.id !== pollingAdminId) return;
      availableCouriers = courierResult.couriers;
    } catch {}
    try {
      const applicationResult = await apiRequest("/admin/courier-applications");
      if (currentUser?.id !== pollingAdminId) return;
      const newApplications = (applicationResult.applications || []).filter((application) => !adminKnownCourierApplicationIds.has(application.id));
      pendingCourierApplications = applicationResult.applications || [];
      adminKnownCourierApplicationIds = new Set(pendingCourierApplications.map((application) => application.id));
      if (newApplications.length) showToast(newApplications.length === 1 ? "وصل طلب انضمام مندوب جديد" : `وصلت ${formatter.format(newApplications.length)} طلبات انضمام جديدة`);
    } catch {}
    renderAdmin();
    if (newOrders.length === 1) showToast("وصل طلب جديد للإدارة");
    else if (newOrders.length > 1) showToast(`وصلت ${formatter.format(newOrders.length)} طلبات جديدة للإدارة`);
  } catch {
    // Keep the last displayed orders during temporary network interruptions.
  } finally {
    adminOrderPollBusy = false;
  }
}

function openAuth(role = "CUSTOMER") {
  const dialog = document.querySelector("#auth-dialog");
  setPasswordVisibility(false);
  setPasswordFieldVisibility(document.querySelector("#courier-application-password"), document.querySelector("#toggle-courier-application-password"), false);
  setPasswordFieldVisibility(document.querySelector("#recovery-new-password"), document.querySelector("#toggle-recovery-password"), false);
  const rememberedEmail = readRememberedEmail();
  if (rememberedEmail) {
    document.querySelector('#auth-form input[name="email"]').value = rememberedEmail;
    document.querySelector("#remember-login").checked = true;
  }
  document.querySelector("#auth-role").value = role;
  document.querySelector("#auth-message").textContent = "";
  registeringCustomer = false;
  applyingCourier = false;
  recoveringPassword = false;
  updateAuthForm();
  if (!dialog.open) dialog.showModal();
  prepareSocialLogin();
}

function showGoogleUnavailable(messageText) {
  const customerSelected = document.querySelector("#auth-role").value === "CUSTOMER";
  const options = document.querySelector("#social-login-options");
  const container = document.querySelector("#google-signin");
  options.hidden = !customerSelected || recoveringPassword;
  if (!customerSelected || recoveringPassword) return;
  container.hidden = false;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "google-offline-button";
  button.disabled = true;
  button.innerHTML = '<span aria-hidden="true">G</span><b>التسجيل باستخدام Google</b>';
  container.replaceChildren(button);
  document.querySelector("#social-auth-message").textContent = messageText;
}

async function prepareSocialLogin() {
  const options = document.querySelector("#social-login-options");
  const status = document.querySelector("#social-auth-message");
  const googleContainer = document.querySelector("#google-signin");
  const appleContainer = document.querySelector("#appleid-signin");
  socialChallenges = { google: null, apple: null };
  googleContainer.replaceChildren();
  appleContainer.replaceChildren();
  googleContainer.hidden = true;
  appleContainer.hidden = true;
  status.textContent = "جارٍ تجهيز خيارات تسجيل الدخول...";
  try {
    const providers = await apiRequest("/auth/social/providers", { auth: false });
    smsRecoveryAvailable = Boolean(providers.passwordRecoveryAvailable);
    updateAuthForm();
    if (!providers.google && !providers.apple) {
      showGoogleUnavailable(isStandaloneDemo()
        ? "تسجيل Google يحتاج خادمًا على HTTPS وإعداد OAuth؛ النسخة المحلية تستخدم الدخول التجريبي."
        : "تسجيل Google غير مفعّل على الخادم؛ يلزم إعداد GOOGLE_CLIENT_ID.");
      return;
    }
    if (!providers.google) showGoogleUnavailable("تسجيل Google غير مفعّل على الخادم؛ يلزم إعداد GOOGLE_CLIENT_ID.");
    let available = 0;
    if (providers.google?.clientId) {
      googleContainer.hidden = false;
      try {
        if (!window.google?.accounts?.id) {
          googleScriptPromise ||= loadSocialScript("google-identity-script", "https://accounts.google.com/gsi/client").catch((error) => {
            googleScriptPromise = null;
            throw error;
          });
          await googleScriptPromise;
        }
        const { challenge } = await apiRequest("/auth/social/challenge", { method: "POST", auth: false, body: { provider: "GOOGLE" } });
        socialChallenges.google = challenge;
        window.google.accounts.id.initialize({
          client_id: providers.google.clientId,
          nonce: challenge.nonce,
          callback: (response) => {
            if (response.credential) completeSocialLogin("google", { credential: response.credential, state: challenge.state });
          }
        });
        window.google.accounts.id.renderButton(googleContainer, { theme: "outline", size: "large", shape: "rectangular", text: "continue_with", locale: "ar", width: 320 });
        available += 1;
      } catch {
        showGoogleUnavailable("تعذر تحميل زر Google؛ تحقق من اتصال الإنترنت وإعدادات OAuth.");
      }
    }

    if (providers.apple?.clientId && providers.apple?.redirectUri) {
      appleContainer.hidden = false;
      try {
        if (!window.AppleID?.auth) {
          appleScriptPromise ||= loadSocialScript("apple-identity-script", "https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js").catch((error) => {
            appleScriptPromise = null;
            throw error;
          });
          await appleScriptPromise;
        }
        const { challenge } = await apiRequest("/auth/social/challenge", { method: "POST", auth: false, body: { provider: "APPLE" } });
        socialChallenges.apple = challenge;
        window.AppleID.auth.init({
          clientId: providers.apple.clientId,
          scope: "name email",
          redirectURI: providers.apple.redirectUri,
          state: challenge.state,
          nonce: challenge.nonce,
          usePopup: true
        });
        available += 1;
      } catch {
        appleContainer.hidden = true;
        status.textContent = "تعذر تجهيز تسجيل Apple. راجع إعدادات Sign in with Apple.";
      }
    }

    if (available && providers.google) status.textContent = "بيانات تسجيل الدخول تتحقق منها الخدمة الرسمية والخادم.";
    else if (available) status.textContent = "Google غير مفعّل على الخادم؛ يمكن استخدام مزود الدخول المتاح.";
    else if (!status.textContent.startsWith("تعذر")) status.textContent = "لم يتم تحميل مكتبة تسجيل الدخول. تحقق من الاتصال بالإنترنت.";
  } catch (error) {
    smsRecoveryAvailable = false;
    updateAuthForm();
    showGoogleUnavailable(isStandaloneDemo()
      ? "تعذر تحميل خيارات الحساب؛ استخدم أزرار دخول التجربة أدناه."
      : "تعذر الاتصال بالخادم؛ تسجيل Google غير متاح حاليًا.");
  }
}

function loadSocialScript(id, src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.id = id;
    script.src = src;
    script.async = true;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error("تعذر تحميل مكتبة تسجيل الدخول"));
    };
    document.head.append(script);
  });
}

async function activateUserSession(response) {
  authToken = response.token;
  currentUser = response.user;
  state.orders = [];
  document.querySelector("#auth-dialog").close();
  document.querySelector("#auth-form").reset();
  setPasswordVisibility(false);
  registeringCustomer = false;
  recoveringPassword = false;
  const mode = { CUSTOMER: "customer", COURIER: "courier", ADMIN: "admin" }[currentUser.role];
  setMode(mode);
  updateAuthForm();
  try {
    await loadRoleData();
    showToast(`أهلًا ${currentUser.name}، تم تسجيل الدخول بنجاح`);
  } catch (error) {
    showToast(`تم تسجيل الدخول، لكن تعذر تحميل البيانات: ${error.message}`);
  }
  startAdminOrderPolling();
  if (pendingCheckout && currentUser.role === "CUSTOMER") {
    pendingCheckout = false;
    updateCheckoutRequestFields();
    document.querySelector("#checkout-dialog").showModal();
  }
}

async function completeSocialLogin(provider, body) {
  const message = document.querySelector("#auth-message");
  const socialMessage = document.querySelector("#social-auth-message");
  message.textContent = "جارٍ التحقق من الحساب...";
  try {
    const response = await apiRequest(`/auth/social/${provider}`, { method: "POST", auth: false, body });
    if (response.user.role !== "CUSTOMER") throw new Error("تسجيل Google وApple مخصص لحساب العميل.");
    message.textContent = "";
    await activateUserSession(response);
  } catch (error) {
    message.textContent = error.message;
    socialMessage.textContent = error.message;
  }
}

document.addEventListener("AppleIDSignInOnSuccess", (event) => {
  const data = event.detail?.data;
  const challenge = socialChallenges.apple;
  if (!challenge || !data?.authorization?.code || data.authorization.state !== challenge.state) {
    document.querySelector("#social-auth-message").textContent = "تعذر التحقق من جلسة Apple؛ أعد المحاولة.";
    return;
  }
  const person = data.user?.name;
  const name = [person?.firstName, person?.lastName].filter(Boolean).join(" ").trim();
  completeSocialLogin("apple", { code: data.authorization.code, state: challenge.state, name: name || undefined });
});
document.addEventListener("AppleIDSignInOnFailure", () => {
  document.querySelector("#social-auth-message").textContent = "لم يكتمل تسجيل الدخول بحساب Apple.";
});

function updateCheckoutRequestFields() {
  const hasItems = totalItems() > 0;
  const category = document.querySelector("#request-category");
  const details = document.querySelector("#request-details");
  category.required = !hasItems;
  details.required = !hasItems || Boolean(category.value);
  document.querySelector("#request-details-hint").textContent = details.required ? "(مطلوب للطلب الخاص)" : "(اختياري مع أصناف المنيو)";
  document.querySelector("#dialog-total-label").textContent = category.value
    ? hasItems ? "قيمة مبدئية قبل تسعير الطلب الخاص" : "رسوم التوصيل المبدئية"
    : hasItems ? "الإجمالي عند الاستلام" : "رسوم التوصيل المبدئية";
  document.querySelector("#checkout-submit-label").textContent = category.value ? "إرسال الطلب للمراجعة" : "أكد الطلب";
}

function openCheckout(specialRequest = false) {
  if (specialRequest) {
    const categoryByTab = { "مطاعم": "RESTAURANT", "صيدليات": "PHARMACY", "سوبر ماركت": "SUPERMARKET", "السوق": "MARKET", "مشروبات": "DRINKS", "طلبات أخرى": "OTHER" };
    document.querySelector("#request-category").value = categoryByTab[selectedCategory] || "OTHER";
  }
  if (currentUser?.role !== "CUSTOMER") {
    pendingCheckout = true;
    openAuth("CUSTOMER");
    document.querySelector("#auth-message").textContent = "سجّل دخولك كعميل لإكمال الطلب.";
    return;
  }
  updateCheckoutRequestFields();
  document.querySelector("#checkout-dialog").showModal();
}

function updateAuthForm() {
  const role = document.querySelector("#auth-role").value;
  const canRegister = role === "CUSTOMER";
  const creatingAccount = registeringCustomer && canRegister;
  const courierApplicationOpen = applyingCourier && role === "COURIER";
  const descriptions = {
    CUSTOMER: "لو أول مرة تستخدم التطبيق، اختر «إنشاء حساب عميل جديد» وسجّل بياناتك ورقم هاتف مصريًا صحيحًا.",
    COURIER: "إذا لم يكن لديك حساب، أرسل طلب انضمام للمندوبين. سيظهر للإدارة للموافقة، ويمكنك تسجيل الدخول بعد قبول الطلب.",
    ADMIN: "تسجيل الإدارة مخصص للحساب الذي أُنشئ عند إعداد الخادم."
  };
  document.querySelector("#auth-name-fields").hidden = !creatingAccount;
  document.querySelector("#auth-name-fields input[name=name]").required = creatingAccount;
  document.querySelector("#auth-name-fields input[name=phone]").required = creatingAccount;
  document.querySelector("#auth-description").textContent = descriptions[role];
  document.querySelector("#auth-description").hidden = recoveringPassword || courierApplicationOpen;
  document.querySelector(".auth-fields").hidden = recoveringPassword || courierApplicationOpen;
  document.querySelector("#auth-message").hidden = recoveringPassword || courierApplicationOpen;
  document.querySelector("#courier-application-view").hidden = !courierApplicationOpen;
  document.querySelector("#password-recovery-view").hidden = !recoveringPassword;
  document.querySelector("#auth-title").textContent = recoveringPassword ? "استعادة كلمة المرور" : courierApplicationOpen ? "طلب الانضمام كمندوب" : creatingAccount ? "إنشاء حساب عميل" : "سجّل دخولك";
  document.querySelector("#auth-submit").hidden = recoveringPassword || courierApplicationOpen;
  document.querySelector("#auth-submit").innerHTML = creatingAccount ? "إنشاء الحساب <span>←</span>" : "تسجيل الدخول <span>←</span>";
  document.querySelector(".remember-login").hidden = courierApplicationOpen;
  document.querySelector(".password-save-note").hidden = courierApplicationOpen;
  document.querySelector("#forgot-password-toggle").hidden = recoveringPassword || registeringCustomer || courierApplicationOpen;
  document.querySelector("#auth-register-toggle").hidden = recoveringPassword || !canRegister;
  document.querySelector("#auth-register-toggle").textContent = registeringCustomer ? "لديك حساب؟ سجّل الدخول" : "إنشاء حساب عميل جديد";
  document.querySelector("#courier-application-toggle").hidden = recoveringPassword || role !== "COURIER" || courierApplicationOpen;
  document.querySelector("#social-login-options").hidden = recoveringPassword || courierApplicationOpen || !canRegister;
  for (const field of document.querySelectorAll("#courier-application-view input")) field.disabled = !courierApplicationOpen;
  const identifierField = document.querySelector("#auth-identifier");
  document.querySelector("#auth-identifier-label").textContent = creatingAccount ? "البريد الإلكتروني" : "البريد الإلكتروني أو رقم الهاتف";
  identifierField.type = creatingAccount ? "email" : "text";
  identifierField.placeholder = creatingAccount ? "name@example.com" : "البريد الإلكتروني أو 01xxxxxxxxx";
  const passwordField = document.querySelector("#auth-form input[name=password]");
  passwordField.minLength = creatingAccount ? 10 : 1;
  passwordField.autocomplete = creatingAccount ? "new-password" : "current-password";
  passwordField.placeholder = creatingAccount ? "١٠ أحرف على الأقل" : "أدخل كلمة المرور";
  syncAuthValidationControls();
}

function syncAuthValidationControls() {
  const authFields = document.querySelector(".auth-fields");
  const courierApplicationOpen = applyingCourier && document.querySelector("#auth-role").value === "COURIER";
  const disableAuthFields = recoveringPassword || courierApplicationOpen;
  for (const control of authFields.querySelectorAll("input, select, textarea")) control.disabled = disableAuthFields;
  document.querySelector("#auth-submit").disabled = disableAuthFields;
  document.querySelector("#toggle-password-visibility").disabled = disableAuthFields;
  document.querySelector("#recovery-send-code").disabled = !recoveringPassword;
  document.querySelector("#recovery-identifier").disabled = !recoveringPassword;
  const codeFields = document.querySelector("#recovery-code-fields");
  for (const control of codeFields.querySelectorAll("input, button")) {
    control.disabled = !recoveringPassword || codeFields.hidden;
  }
}

function openPasswordRecovery() {
  recoveringPassword = true;
  registeringCustomer = false;
  applyingCourier = false;
  recoveryChallengeId = null;
  setPasswordFieldVisibility(document.querySelector("#recovery-new-password"), document.querySelector("#toggle-recovery-password"), false);
  document.querySelector("#recovery-identifier").value = document.querySelector("#auth-form input[name=email]").value.trim();
  document.querySelector("#recovery-code-fields").hidden = true;
  document.querySelector("#recovery-message").textContent = smsRecoveryAvailable
    ? ""
    : isStandaloneDemo()
      ? "أدخل بيانات الحساب؛ إرسال الكود يحتاج الخادم المشترك وإعداد SMS."
      : "إرسال كود SMS غير مفعّل على الخادم بعد.";
  document.querySelector("#recovery-send-code").textContent = "إرسال كود SMS";
  updateAuthForm();
  document.querySelector("#recovery-identifier").focus();
}

function closePasswordRecovery() {
  recoveringPassword = false;
  setPasswordFieldVisibility(document.querySelector("#recovery-new-password"), document.querySelector("#toggle-recovery-password"), false);
  document.querySelector("#auth-message").textContent = "";
  updateAuthForm();
}

function renderAccountMenu() {
  const signedIn = Boolean(currentUser);
  document.querySelector("#auth-open").hidden = signedIn;
  document.querySelector("#account-menu").hidden = !signedIn;
  if (signedIn) {
    const roles = { CUSTOMER: "عميل", COURIER: "مندوب توصيل", ADMIN: "الإدارة" };
    document.querySelector("#account-name").textContent = currentUser.name;
    document.querySelector("#account-role").textContent = roles[currentUser.role];
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ products: state.products, cart: state.cart }));
  } catch {}
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function formatMoney(value) {
  return `${formatter.format(value)} ج.م`;
}

function totalItems() {
  return Object.values(state.cart).reduce((sum, quantity) => sum + quantity, 0);
}

function cartSubtotal() {
  return state.products.reduce((sum, product) => sum + product.price * (state.cart[product.id] || 0), 0);
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function setMode(mode) {
  const requiredRole = { courier: "COURIER", admin: "ADMIN" }[mode];
  if (requiredRole && currentUser?.role !== requiredRole) {
    openAuth(requiredRole);
    return;
  }
  state.mode = mode;
  document.querySelector("#customer-view").hidden = mode !== "customer";
  document.querySelector("#courier-view").hidden = mode !== "courier";
  document.querySelector("#admin-view").hidden = mode !== "admin";
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderCategories() {
  const all = [...categories];
  state.products.forEach((product) => {
    if (!all.some((category) => category.name === product.category)) all.push({ name: product.category, icon: "🍴" });
  });
  document.querySelector("#categories").innerHTML = all.map((category) => `
    <button class="category-chip${selectedCategory === category.name ? " active" : ""}" data-category="${escapeHtml(category.name)}">
      <span class="category-icon">${categoryIconMarkup(category.name)}</span>${escapeHtml(category.name)}
    </button>`).join("");
}

function renderProducts() {
  const search = document.querySelector("#product-search").value.trim().toLocaleLowerCase("ar");
  const products = state.products.filter((product) => {
    const categoryMatches = selectedCategory === "الكل" || product.category === selectedCategory;
    const textMatches = !search || `${product.name} ${product.description} ${product.category}`.toLocaleLowerCase("ar").includes(search);
    return categoryMatches && textMatches;
  });
  document.querySelector("#empty-products").hidden = products.length > 0;
  document.querySelector("#empty-request-button").hidden = products.length > 0 && !document.querySelector("#product-search").value.trim();
  document.querySelector("#product-grid").innerHTML = products.map((product) => `
    <article class="product-card">
      <div class="product-art" style="--product-bg:${escapeHtml(product.bg || "#eff5df")}">
        <span class="product-label">${escapeHtml(product.label || product.category)}</span><span class="product-emoji">${productIconMarkup(product)}</span>
      </div>
      <div class="product-meta">
        <div class="product-meta-top"><h3 title="${escapeHtml(product.name)}">${escapeHtml(product.name)}</h3><span class="product-rating">★ ${escapeHtml(product.rating || "٤٫٨")}</span></div>
        <p class="product-description">${escapeHtml(product.description || product.category)}</p>
        <div class="product-bottom"><span class="product-price">${formatMoney(product.price)}</span><button class="add-button" data-add="${escapeHtml(product.id)}" aria-label="أضف ${escapeHtml(product.name)} للسلة">＋</button></div>
      </div>
    </article>`).join("");
}

function renderCart() {
  const count = totalItems();
  const subtotal = cartSubtotal();
  const hasItems = count > 0;
  document.querySelector("#cart-count").textContent = formatter.format(count);
  document.querySelector("#cart-heading-count").textContent = `(${formatter.format(count)})`;
  document.querySelector("#cart-empty").hidden = hasItems;
  document.querySelector("#cart-summary").hidden = !hasItems;
  document.querySelector("#checkout-button").disabled = !hasItems;
  document.querySelector("#cart-subtotal").textContent = formatMoney(subtotal);
  document.querySelector("#cart-total").textContent = formatMoney(subtotal + DELIVERY_FEE);
  const customRequest = Boolean(document.querySelector("#request-category").value);
  document.querySelector("#dialog-total").textContent = formatMoney((hasItems ? subtotal : 0) + DELIVERY_FEE);
  document.querySelector("#dialog-total-label").textContent = customRequest || !hasItems
    ? hasItems ? "قيمة مبدئية قبل تسعير الطلب الخاص" : "رسوم التوصيل المبدئية"
    : "الإجمالي عند الاستلام";
  updateCheckoutRequestFields();
  document.querySelector("#cart-items").innerHTML = state.products.filter((product) => state.cart[product.id]).map((product) => `
    <div class="cart-item">
      <span class="cart-item-art">${productIconMarkup(product)}</span>
      <span><b class="cart-item-name">${escapeHtml(product.name)}</b><small class="cart-item-price">${formatMoney(product.price * state.cart[product.id])}</small></span>
      <span class="quantity-control"><button data-cart-action="decrease" data-id="${escapeHtml(product.id)}" aria-label="تقليل الكمية">−</button><b>${formatter.format(state.cart[product.id])}</b><button data-cart-action="increase" data-id="${escapeHtml(product.id)}" aria-label="زيادة الكمية">+</button></span>
    </div>`).join("");
}

function renderTracking() {
  const order = state.orders.find((entry) => entry.status !== "CANCELLED");
  const root = document.querySelector("#customer-tracking");
  if (!order) {
    root.innerHTML = `<div class="tracking-empty">أول ما تأكد طلبك، هتتابع كل خطوة من هنا ✨</div>`;
    return;
  }
  const steps = ["تم التأكيد", "قيد التحضير", "في الطريق", "وصل بالسلامة"];
  const progress = statusProgress[order.status] ?? 0;
  const activeIndex = order.status === "PENDING" ? -1 : order.status === "DELIVERED" ? 3 : Math.max(progress - 1, 0);
  const fill = order.status === "PENDING" ? 0 : Math.min(100, Math.max(0, activeIndex / 3 * 100));
  root.innerHTML = `
    <article class="tracking-card">
      <div class="tracking-top"><div><span class="tracking-id">طلب رقم ${escapeHtml(order.id)}</span><h3>${order.status === "DELIVERED" ? "طلبك وصل بالسلامة 🎉" : order.requestCategory && !order.quotedAt ? "طلبك الخاص بانتظار تسعير الإدارة" : "طلبك بيتجهز بحب"}</h3></div><span class="status-pill status-${order.status}">${escapeHtml(statusLabels[order.status])}</span></div>
      <div class="progress-track"><span class="progress-fill" style="width:${fill}%"></span>${steps.map((step, index) => `<span class="progress-step${index <= activeIndex ? " done" : ""}"><i class="progress-dot">${index <= activeIndex ? "✓" : ""}</i>${step}</span>`).join("")}</div>
      ${order.requestDetails ? `<p class="tracking-request">${escapeHtml(requestCategoryLabels[order.requestCategory] || "طلب خاص")}: ${escapeHtml(order.requestDetails)}</p>` : ""}
      <div class="tracking-detail"><span>⌖ ${escapeHtml(order.area || "عنوان التوصيل")}</span><b>${formatMoney(order.total)}</b></div>
      ${order.requestCategory && !order.quotedAt ? `<button class="refresh-quote-button" type="button" data-refresh-orders>تحقق من تحديث السعر والحالة</button>` : ""}
    </article>`;
}

function statusPill(status) {
  return `<span class="status-pill status-${status}">${escapeHtml(statusLabels[status] || status)}</span>`;
}

function renderCourier() {
  const active = state.orders.filter((order) => order.assignedCourier && ["READY_FOR_PICKUP", "PICKED_UP"].includes(order.status));
  const completed = state.orders.filter((order) => order.assignedCourier && order.status === "DELIVERED");
  const onDuty = Boolean(currentUser?.isOnDuty);
  document.querySelector("#courier-name").textContent = currentUser?.name || "المندوب";
  document.querySelector("#courier-duty-label").innerHTML = `<i class="online-dot"></i> ${onDuty ? "على رأس العمل" : "غير متاح للإسناد"}`;
  document.querySelector("#courier-duty-toggle").textContent = onDuty ? "إنهاء العمل" : "بدء العمل";
  document.querySelector("#courier-stats").innerHTML = `
    <article class="stat-card"><div class="stat-top"><span>مشاوير نشطة</span><i class="stat-icon green">⌖</i></div><b class="stat-value">${formatter.format(active.length)}</b><small class="stat-foot">طلبات محتاجة منك حركة</small></article>
    <article class="stat-card"><div class="stat-top"><span>تم توصيلها</span><i class="stat-icon orange">✓</i></div><b class="stat-value">${formatter.format(completed.length)}</b><small class="stat-foot">إنجازك النهارده</small></article>
    <article class="stat-card"><div class="stat-top"><span>تقييمك</span><i class="stat-icon blue">★</i></div><b class="stat-value">—</b><small class="stat-foot">يظهر بعد أول تقييم</small></article>
    <article class="stat-card"><div class="stat-top"><span>مكسب اليوم</span><i class="stat-icon purple">ج</i></div><b class="stat-value">${formatMoney(0)}</b><small class="stat-foot">لا توجد عمليات حتى الآن</small></article>`;
  document.querySelector("#courier-orders").innerHTML = active.length ? active.map((order) => {
    const action = order.status === "READY_FOR_PICKUP" ? "PICKED_UP" : "DELIVERED";
    const label = order.status === "READY_FOR_PICKUP" ? "استلمت الطلب" : "تم التوصيل";
    return `<article class="delivery-card"><div class="delivery-card-top"><span class="delivery-order-id">${escapeHtml(order.id)}</span>${statusPill(order.status)}</div><h3>${escapeHtml(order.customerName)}</h3><a class="delivery-customer" href="tel:${escapeHtml(order.phone || "")}">${escapeHtml(order.phone || "اتصل بالعميل من التطبيق")}</a><div class="delivery-address"><span>⌖</span><div>${escapeHtml(order.area || "العامرية، الإسكندرية")}<br>${escapeHtml(order.street || "عنوان العميل")}، ${escapeHtml(order.building || "")}</div></div><div class="courier-privacy">🔒 محتوى الطلب مخفي عن المندوب</div><div class="delivery-card-bottom"><span class="courier-data-note">بيانات التوصيل فقط</span><button class="delivery-action" data-courier-status="${action}" data-order-id="${escapeHtml(order.id)}">${label} ←</button></div></article>`;
  }).join("") : `<div class="empty-ops">مفيش مشاوير جديدة دلوقتي. أول ما يتسند لك طلب هيظهر هنا 🛵</div>`;
  document.querySelector("#courier-completed").innerHTML = completed.length ? completed.map((order) => `<div class="completed-row"><b>${escapeHtml(order.id)} · ${escapeHtml(order.customerName)}</b><span>${escapeHtml(order.area || "تم التوصيل")}</span><b>تم التوصيل</b></div>`).join("") : `<div class="completed-empty">لا توجد طلبات تم توصيلها بعد.</div>`;
}

function renderAdmin() {
  const delivered = state.orders.filter((order) => order.status === "DELIVERED");
  const pending = state.orders.filter((order) => ["PENDING", "CONFIRMED", "PREPARING"].includes(order.status));
  const revenue = delivered.reduce((sum, order) => sum + order.total, 0);
  document.querySelector("#today-label").textContent = new Intl.DateTimeFormat("ar-EG", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  document.querySelector("#admin-stats").innerHTML = `
    <article class="stat-card"><div class="stat-top"><span>طلبات اليوم</span><i class="stat-icon green">▣</i></div><b class="stat-value">${formatter.format(state.orders.length)}</b><small class="stat-foot">منذ بدء النسخة التجريبية</small></article>
    <article class="stat-card"><div class="stat-top"><span>مبيعات اليوم</span><i class="stat-icon orange">ج</i></div><b class="stat-value">${formatMoney(revenue)}</b><small class="stat-foot">قيمة الطلبات المكتملة فقط</small></article>
    <article class="stat-card"><div class="stat-top"><span>طلبات قيد التنفيذ</span><i class="stat-icon blue">◷</i></div><b class="stat-value">${formatter.format(pending.length)}</b><small class="stat-foot">لا توجد طلبات قديمة</small></article>
    <article class="stat-card"><div class="stat-top"><span>أصناف المنيو</span><i class="stat-icon purple">✦</i></div><b class="stat-value">${formatter.format(state.products.length)}</b><small class="stat-foot">${formatter.format(state.products.filter((product) => product.stock < 5).length)} مخزون منخفض</small></article>`;
  document.querySelector("#admin-orders-count").textContent = `${formatter.format(state.orders.length)} طلب في العرض`;
  const sortedOrders = [...state.orders].sort((a, b) => b.createdAt - a.createdAt);
  const orderRows = sortedOrders.map((order) => {
    const nextStatus = adminNext[order.status];
    const needsQuote = Boolean(order.requestCategory && !order.quotedAt);
    const action = nextStatus && !(needsQuote && nextStatus === "CONFIRMED") ? `<button class="tiny-action" data-admin-status="${nextStatus}" data-order-id="${escapeHtml(order.id)}">${adminNextLabel[order.status]}</button>` : needsQuote ? `<small class="quote-required">حدّد السعر لتأكيد الطلب</small>` : "";
    const cancel = order.status === "PENDING" ? `<button class="tiny-action cancel" data-admin-status="CANCELLED" data-order-id="${escapeHtml(order.id)}">إلغاء</button>` : "";
    const details = [
      ...order.items.map((item) => `${formatter.format(item.quantity)} × ${escapeHtml(item.name)}`),
      order.requestDetails ? `<b>طلب ${escapeHtml(requestCategoryLabels[order.requestCategory] || "خاص")}:</b> ${escapeHtml(order.requestDetails)}` : ""
    ].filter(Boolean).join("<br>");
    const quote = order.requestCategory && order.status === "PENDING" ? `<span class="admin-quote"><label>قيمة الأصناف والمشتريات قبل التوصيل<input type="number" min="0" max="1000000" step="0.01" value="${order.quotedAt ? escapeHtml(order.subtotal) : ""}" data-quote-amount placeholder="مثال: ١٥٠"></label><button class="tiny-action" data-quote-order="${escapeHtml(order.id)}">${order.quotedAt ? "تحديث السعر" : "حفظ السعر"}</button></span>` : "";
    const canAssign = !order.assignedCourier && ["CONFIRMED", "PREPARING"].includes(order.status);
    const courierOptions = availableCouriers.map((courier) => `<option value="${escapeHtml(courier.id)}">${escapeHtml(courier.name)}</option>`).join("");
    const assignment = canAssign ? `<span class="admin-assign"><select data-courier-choice aria-label="اختيار مندوب للطلب ${escapeHtml(order.id)}"><option value="">${availableCouriers.length ? "اختار مندوبًا متاحًا" : "لا يوجد مندوب متاح"}</option>${courierOptions}</select><button class="tiny-action" data-assign-order="${escapeHtml(order.id)}" ${availableCouriers.length ? "" : "disabled"}>إسناد</button></span>` : order.courierName ? `<small class="assigned-courier">المندوب: ${escapeHtml(order.courierName)}</small>` : "";
    const itemCount = order.items.reduce((sum, item) => sum + item.quantity, 0);
    const summary = [itemCount ? `${formatter.format(itemCount)} أصناف` : "طلب خاص", order.requestCategory ? requestCategoryLabels[order.requestCategory] : "", order.area || "العامرية، الإسكندرية"].filter(Boolean).join(" · ");
    return `<article class="admin-order-row"><span class="admin-order-identity"><b>${escapeHtml(order.id)} · ${escapeHtml(order.customerName)}</b><small>${escapeHtml(summary)}</small><details class="admin-order-details"><summary>تفاصيل الطلب</summary><span>${details}</span></details>${quote}</span>${statusPill(order.status)}<b class="admin-order-total">${formatMoney(order.total)}</b><span class="admin-order-actions">${action}${cancel}${assignment}</span></article>`;
  });
  document.querySelector("#admin-orders").innerHTML = orderRows.length ? orderRows.join("") : `<div class="empty-ops">لا توجد طلبات بعد. ستظهر هنا عند بدء التشغيل الفعلي.</div>`;
  document.querySelector("#courier-applications-count").textContent = `${formatter.format(pendingCourierApplications.length)} طلب قيد المراجعة`;
  const applicationRows = pendingCourierApplications.map((application) => {
    const submittedAt = application.createdAt ? new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(application.createdAt)) : "";
    return `<article class="courier-application-row"><span class="courier-application-identity"><b>${escapeHtml(application.name)}</b><small>${escapeHtml(application.email)} · ${escapeHtml(application.phone)}${submittedAt ? ` · ${escapeHtml(submittedAt)}` : ""}</small></span><span class="courier-application-actions"><button class="tiny-action approve" data-courier-application-action="approve" data-application-id="${escapeHtml(application.id)}">موافقة وإنشاء الحساب</button><button class="tiny-action reject" data-courier-application-action="reject" data-application-id="${escapeHtml(application.id)}">رفض</button></span></article>`;
  });
  document.querySelector("#courier-applications").innerHTML = applicationRows.length ? applicationRows.join("") : `<div class="empty-ops">لا توجد طلبات انضمام جديدة.</div>`;
}

function render() {
  renderAccountMenu();
  renderCategories();
  renderProducts();
  renderCart();
  renderTracking();
  renderCourier();
  renderAdmin();
  saveState();
}

document.querySelector("#auth-open").addEventListener("click", () => openAuth());
document.querySelector("#auth-close").addEventListener("click", () => document.querySelector("#auth-dialog").close());
document.querySelector("#auth-role").addEventListener("change", () => {
  registeringCustomer = false;
  applyingCourier = false;
  updateAuthForm();
  prepareSocialLogin();
});
document.querySelector("#forgot-password-toggle").addEventListener("click", openPasswordRecovery);
document.querySelector("#recovery-back").addEventListener("click", closePasswordRecovery);
document.querySelector("#recovery-send-code").addEventListener("click", async (event) => {
  const identifierField = document.querySelector("#recovery-identifier");
  if (!identifierField.reportValidity()) return;
  const button = event.currentTarget;
  const message = document.querySelector("#recovery-message");
  button.disabled = true;
  message.textContent = "جارٍ إرسال الطلب...";
  try {
    const response = await apiRequest("/auth/recovery/request", {
      method: "POST",
      auth: false,
      body: { identifier: identifierField.value.trim() }
    });
    recoveryChallengeId = response.challengeId;
    const codeFields = document.querySelector("#recovery-code-fields");
    codeFields.hidden = false;
    syncAuthValidationControls();
    document.querySelector("#recovery-code").value = "";
    document.querySelector("#recovery-new-password").value = "";
    button.textContent = "إعادة إرسال كود SMS";
    message.textContent = response.message;
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
document.querySelector("#recovery-complete").addEventListener("click", async (event) => {
  const codeField = document.querySelector("#recovery-code");
  const passwordField = document.querySelector("#recovery-new-password");
  if (!codeField.reportValidity() || !passwordField.reportValidity()) return;
  const button = event.currentTarget;
  const message = document.querySelector("#recovery-message");
  button.disabled = true;
  message.textContent = "جارٍ التحقق وتحديث كلمة المرور...";
  try {
    const response = await apiRequest("/auth/recovery/verify", {
      method: "POST",
      auth: false,
      body: {
        challengeId: recoveryChallengeId,
        code: codeField.value.trim(),
        newPassword: passwordField.value
      }
    });
    await activateUserSession(response);
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
document.querySelector("#auth-register-toggle").addEventListener("click", () => {
  registeringCustomer = !registeringCustomer;
  applyingCourier = false;
  document.querySelector("#auth-message").textContent = "";
  updateAuthForm();
});
document.querySelector("#courier-application-toggle").addEventListener("click", () => {
  applyingCourier = true;
  registeringCustomer = false;
  setPasswordFieldVisibility(document.querySelector("#courier-application-password"), document.querySelector("#toggle-courier-application-password"), false);
  document.querySelector("#courier-application-message").textContent = "";
  document.querySelector("#courier-application-message").classList.remove("success");
  updateAuthForm();
});
document.querySelector("#courier-application-back").addEventListener("click", () => {
  applyingCourier = false;
  setPasswordFieldVisibility(document.querySelector("#courier-application-password"), document.querySelector("#toggle-courier-application-password"), false);
  document.querySelector("#courier-application-message").textContent = "";
  updateAuthForm();
});
document.querySelector("#courier-application-submit").addEventListener("click", async (event) => {
  const fields = [
    document.querySelector("#courier-application-name"),
    document.querySelector("#courier-application-email"),
    document.querySelector("#courier-application-phone"),
    document.querySelector("#courier-application-password")
  ];
  const message = document.querySelector("#courier-application-message");
  message.textContent = "";
  message.classList.remove("success");
  for (const field of fields) if (!field.reportValidity()) return;
  const button = event.currentTarget;
  button.disabled = true;
  message.textContent = "جارٍ إرسال الطلب للإدارة...";
  try {
    const response = await apiRequest("/auth/courier-applications", {
      method: "POST",
      auth: false,
      body: {
        name: fields[0].value.trim(),
        email: fields[1].value.trim(),
        phone: fields[2].value.trim(),
        password: fields[3].value
      }
    });
    fields.forEach((field) => { field.value = ""; });
    setPasswordFieldVisibility(fields[3], document.querySelector("#toggle-courier-application-password"), false);
    message.classList.add("success");
    message.textContent = response.message;
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
document.querySelector("#toggle-password-visibility").addEventListener("click", () => {
  const field = document.querySelector("#auth-password");
  setPasswordVisibility(field.type === "password");
});
document.querySelector("#toggle-courier-application-password").addEventListener("click", () => togglePasswordVisibility("courier-application-password", "toggle-courier-application-password"));
document.querySelector("#toggle-recovery-password").addEventListener("click", () => togglePasswordVisibility("recovery-new-password", "toggle-recovery-password"));
document.querySelector("#toggle-add-courier-password").addEventListener("click", () => togglePasswordVisibility("add-courier-password", "toggle-add-courier-password"));
const rememberLoginCheckbox = document.querySelector("#remember-login");
const loginEmailInput = document.querySelector('#auth-form input[name="email"]');
const rememberedEmail = readRememberedEmail();
if (rememberedEmail) {
  loginEmailInput.value = rememberedEmail;
  rememberLoginCheckbox.checked = true;
}
rememberLoginCheckbox.addEventListener("change", () => {
  if (rememberLoginCheckbox.checked) setRememberedEmail(loginEmailInput.value, true);
  else setRememberedEmail("", false);
});
document.querySelector("#auth-form").addEventListener("invalid", (event) => {
  const field = event.target;
  const message = field.closest("#password-recovery-view")
    ? document.querySelector("#recovery-message")
    : field.closest("#courier-application-view")
      ? document.querySelector("#courier-application-message")
      : document.querySelector("#auth-message");
  if (field.id === "recovery-identifier") message.textContent = "اكتب البريد الإلكتروني أو رقم الهاتف المسجل بالحساب.";
  else if (field.id === "courier-application-name") message.textContent = "اكتب اسمًا من حرفين على الأقل.";
  else if (field.id === "courier-application-email") message.textContent = "اكتب بريدًا إلكترونيًا صحيحًا.";
  else if (field.id === "courier-application-phone") message.textContent = "اكتب رقم موبايل مصريًا صحيحًا.";
  else if (field.id === "courier-application-password" && field.validity.tooShort) message.textContent = "كلمة المرور يجب أن تكون ١٠ أحرف على الأقل.";
  else if (field.id === "courier-application-password") message.textContent = "اكتب كلمة المرور التي ستستخدمها بعد الموافقة.";
  else if (field.name === "email" && field.type === "email") message.textContent = "اكتب بريدًا إلكترونيًا صحيحًا.";
  else if (field.name === "email") message.textContent = "اكتب البريد الإلكتروني أو رقم الهاتف.";
  else if (field.id === "recovery-code") message.textContent = "اكتب كود الاستعادة الذي وصلك برسالة SMS.";
  else if (field.id === "recovery-new-password" && field.validity.tooShort) message.textContent = "كلمة المرور الجديدة يجب أن تكون ١٠ أحرف على الأقل.";
  else if (field.id === "recovery-new-password") message.textContent = "اكتب كلمة المرور الجديدة.";
  else if (field.name === "name") message.textContent = "اكتب اسمًا من حرفين على الأقل.";
  else if (field.name === "password" && field.validity.tooShort) message.textContent = "كلمة مرور إنشاء الحساب يجب أن تكون ١٠ أحرف على الأقل.";
  else if (field.name === "password") message.textContent = "اكتب كلمة المرور.";
  else message.textContent = "أكمل الحقل المطلوب ثم حاول مرة أخرى.";
}, true);
document.querySelector("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (applyingCourier && document.querySelector("#auth-role").value === "COURIER") return;
  const form = event.currentTarget;
  const formData = new FormData(form);
  const role = formData.get("role").toString();
  const isRegister = registeringCustomer && role === "CUSTOMER";
  const enteredIdentifier = formData.get("email").toString().trim();
  const body = isRegister
    ? { email: enteredIdentifier, password: formData.get("password").toString() }
    : { identifier: enteredIdentifier, password: formData.get("password").toString() };
  if (isRegister) {
    body.name = formData.get("name").toString().trim();
    const phone = formData.get("phone").toString().trim();
    if (phone) body.phone = phone;
  }

  const submit = document.querySelector("#auth-submit");
  const message = document.querySelector("#auth-message");
  submit.disabled = true;
  message.classList.remove("success");
  message.textContent = "جارٍ الاتصال بالخادم...";
  try {
    const response = await apiRequest(isRegister ? "/auth/register" : "/auth/login", { method: "POST", auth: false, body });
    if (isRegister && response.user.role !== "CUSTOMER") throw new Error("تعذر إنشاء حساب العميل.");
    if (!isRegister && response.user.role !== role) throw new Error("نوع الحساب المختار لا يطابق هذا الحساب. اختر نوعه الصحيح وحاول مجددًا.");
    setRememberedEmail(enteredIdentifier, rememberLoginCheckbox.checked);
    await activateUserSession(response);
  } catch (error) {
    if (!isRegister && error.message === "بيانات الدخول غير صحيحة" && role === "COURIER") {
      message.textContent = "تعذر الدخول. إذا أرسلت طلب انضمام، انتظر موافقة الإدارة؛ بعدها استخدم البريد أو الهاتف وكلمة المرور التي اخترتها. ويمكنك إرسال طلب انضمام من هذه الشاشة.";
    } else if (!isRegister && error.message === "بيانات الدخول غير صحيحة" && role === "CUSTOMER") {
      message.textContent = "البيانات غير صحيحة أو الحساب غير مسجل. لو أول مرة، اختر «إنشاء حساب عميل جديد».";
    } else {
      message.textContent = error.message;
    }
  } finally {
    submit.disabled = false;
  }
});
document.querySelector("#logout-button").addEventListener("click", () => {
  stopAdminOrderPolling();
  authToken = null;
  currentUser = null;
  pendingCheckout = false;
  availableCouriers = [];
  state.orders = [];
  setMode("customer");
  showToast("تم تسجيل الخروج");
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshAdminOrders();
});
document.querySelector("#categories").addEventListener("click", (event) => {
  const button = event.target.closest("[data-category]");
  if (!button) return;
  selectedCategory = button.dataset.category;
  renderCategories();
  renderProducts();
});
document.querySelector("#customer-tracking").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-refresh-orders]");
  if (!button) return;
  button.disabled = true;
  try {
    await loadRoleData();
    showToast("تم تحديث حالة طلبك");
  } catch (error) {
    showToast(error.message);
    button.disabled = false;
  }
});
document.querySelector("#product-search").addEventListener("input", renderProducts);
document.querySelector("#product-grid").addEventListener("click", (event) => {
  const button = event.target.closest("[data-add]");
  if (!button) return;
  state.cart[button.dataset.add] = (state.cart[button.dataset.add] || 0) + 1;
  renderCart();
  saveState();
  showToast("اتضاف لسلتك بنجاح ✨");
});
document.querySelector("#cart-items").addEventListener("click", (event) => {
  const button = event.target.closest("[data-cart-action]");
  if (!button) return;
  const id = button.dataset.id;
  state.cart[id] = (state.cart[id] || 0) + (button.dataset.cartAction === "increase" ? 1 : -1);
  if (state.cart[id] <= 0) delete state.cart[id];
  renderCart();
  saveState();
});
document.querySelector("#cart-shortcut").addEventListener("click", () => {
  document.querySelector("#cart-panel").scrollIntoView({ behavior: "smooth", block: "center" });
  document.querySelector("#cart-panel").classList.add("cart-highlight");
  setTimeout(() => document.querySelector("#cart-panel").classList.remove("cart-highlight"), 900);
});
document.querySelector("#checkout-button").addEventListener("click", () => openCheckout());
document.querySelector("#request-outside-button").addEventListener("click", () => openCheckout(true));
document.querySelector("#empty-request-button").addEventListener("click", () => openCheckout(true));
document.querySelector("#request-category").addEventListener("change", updateCheckoutRequestFields);
document.querySelector("#close-dialog").addEventListener("click", () => document.querySelector("#checkout-dialog").close());
document.querySelector("#checkout-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (currentUser?.role !== "CUSTOMER") return;
  const form = event.currentTarget;
  const formData = new FormData(form);
  const button = form.querySelector(".dialog-submit");
  button.disabled = true;
  try {
    const selectedCategory = formData.get("requestCategory").toString();
    const requestDetails = formData.get("requestDetails").toString().trim();
    const hasItems = Object.keys(state.cart).length > 0;
    const response = await apiRequest("/orders", {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: {
        items: Object.entries(state.cart).map(([productId, quantity]) => ({ productId, quantity })),
        requestCategory: selectedCategory || (hasItems && requestDetails ? "OTHER" : undefined),
        requestDetails: requestDetails || undefined,
        paymentMethod: "CASH",
        address: {
          recipientName: formData.get("recipientName").toString().trim(),
          phone: formData.get("phone").toString().trim(),
          city: formData.get("city").toString().trim(),
          area: formData.get("area").toString().trim(),
          street: formData.get("street").toString().trim(),
          building: formData.get("building").toString().trim(),
          details: formData.get("details").toString().trim() || undefined
        }
      }
    });
    const order = normalizeApiOrder(response.order);
    state.orders.unshift(order);
    state.cart = {};
    form.reset();
    document.querySelector("#checkout-dialog").close();
    render();
    showToast(order.requestCategory ? `طلبك ${order.id} وصل، والإدارة هتراجع التفاصيل والسعر` : `طلبك ${order.id} وصلنا، هنبدأ نجهزه حالًا 💚`);
    setTimeout(() => document.querySelector("#tracking-section").scrollIntoView({ behavior: "smooth", block: "center" }), 150);
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
});
document.querySelector("#courier-orders").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-courier-status]");
  if (!button) return;
  button.disabled = true;
  try {
    await apiRequest(`/deliveries/${button.dataset.orderId}/status`, { method: "PATCH", body: { status: button.dataset.courierStatus } });
    await loadRoleData();
    showToast(button.dataset.courierStatus === "PICKED_UP" ? "استلمت الطلب، بالتوفيق في المشوار 🛵" : "وصلت الطلب بالسلامة، شكرًا يا كابتن! 🎉");
  } catch (error) {
    showToast(error.message);
    button.disabled = false;
  }
});
document.querySelector("#courier-duty-toggle").addEventListener("click", async () => {
  if (!currentUser || currentUser.role !== "COURIER") return;
  const button = document.querySelector("#courier-duty-toggle");
  button.disabled = true;
  try {
    const { user } = await apiRequest("/deliveries/availability", { method: "PATCH", body: { isOnDuty: !currentUser.isOnDuty } });
    currentUser = { ...currentUser, ...user };
    render();
    await loadRoleData();
    showToast(currentUser.isOnDuty ? "أصبحت متاحًا لاستلام الطلبات" : "تم إيقاف استقبال الطلبات");
  } catch (error) {
    showToast(error.message);
    button.disabled = false;
  }
});
document.querySelector("#admin-orders").addEventListener("click", async (event) => {
  const quoteButton = event.target.closest("[data-quote-order]");
  if (quoteButton) {
    const amountInput = quoteButton.closest(".admin-order-row").querySelector("[data-quote-amount]").value.trim();
    const amount = Number(amountInput);
    if (!amountInput || !Number.isFinite(amount) || amount < 0) {
      showToast("اكتب قيمة صحيحة قبل التوصيل");
      return;
    }
    quoteButton.disabled = true;
    try {
      await apiRequest(`/admin/orders/${quoteButton.dataset.quoteOrder}/quote`, { method: "PATCH", body: { amount } });
      await loadRoleData();
      showToast("تم حفظ السعر؛ يمكنك الآن تأكيد الطلب");
    } catch (error) {
      showToast(error.message);
      quoteButton.disabled = false;
    }
    return;
  }
  const assignButton = event.target.closest("[data-assign-order]");
  if (assignButton) {
    const row = assignButton.closest(".admin-order-row");
    const courierId = row.querySelector("[data-courier-choice]").value;
    if (!courierId) {
      showToast("اختر مندوبًا متاحًا أولًا");
      return;
    }
    assignButton.disabled = true;
    try {
      await apiRequest(`/admin/orders/${assignButton.dataset.assignOrder}/assign`, { method: "POST", body: { courierId } });
      await loadRoleData();
      showToast("تم إسناد الطلب للمندوب");
    } catch (error) {
      showToast(error.message);
      assignButton.disabled = false;
    }
    return;
  }
  const button = event.target.closest("[data-admin-status]");
  if (!button) return;
  const nextStatus = button.dataset.adminStatus;
  button.disabled = true;
  try {
    await apiRequest(`/admin/orders/${button.dataset.orderId}/status`, { method: "PATCH", body: { status: nextStatus } });
    await loadRoleData();
    showToast(nextStatus === "CANCELLED" ? "تم إلغاء الطلب" : `تم تحديث حالة الطلب إلى «${statusLabels[nextStatus]}»`);
  } catch (error) {
    showToast(error.message);
    button.disabled = false;
  }
});
document.querySelector("#add-product-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const name = formData.get("name").toString().trim();
  const category = formData.get("category").toString();
  const price = Number(formData.get("price"));
  if (!name || !Number.isFinite(price) || price <= 0) return;
  const categoryRecord = apiCategories.find((entry) => entry.name === category);
  if (!categoryRecord) {
    showToast("التصنيف غير موجود في قاعدة البيانات");
    return;
  }
  try {
    await apiRequest("/admin/products", {
    method: "POST",
    body: { categoryId: categoryRecord.id, name, description: "صنف من منيو شبيك لبيك", sku: `SL-${Date.now()}`, price, stock: 15 }
    });
    form.reset();
    await loadRoleData();
    showToast("الصنف الجديد اتضاف للمنيو 💚");
  } catch (error) {
    showToast(error.message);
  }
});

document.querySelector("#add-courier-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const submit = form.querySelector("button[type=submit]");
  submit.disabled = true;
  try {
    await apiRequest("/admin/couriers", {
      method: "POST",
      body: {
        name: formData.get("name").toString().trim(),
        email: formData.get("email").toString().trim(),
        phone: formData.get("phone").toString().trim(),
        password: formData.get("password").toString()
      }
    });
    form.reset();
    setPasswordFieldVisibility(document.querySelector("#add-courier-password"), document.querySelector("#toggle-add-courier-password"), false);
    showToast("تم إنشاء حساب المندوب؛ يبدأ غير متاح حتى يفعّل عمله");
  } catch (error) {
    showToast(error.message);
  } finally {
    submit.disabled = false;
  }
});

document.querySelector("#courier-applications").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-courier-application-action]");
  if (!button) return;
  const action = button.dataset.courierApplicationAction;
  const applicationId = button.dataset.applicationId;
  button.disabled = true;
  try {
    await apiRequest(`/admin/courier-applications/${applicationId}/${action}`, { method: "POST" });
    await loadRoleData();
    showToast(action === "approve" ? "تمت الموافقة وإنشاء حساب المندوب" : "تم رفض طلب الانضمام");
  } catch (error) {
    showToast(error.message);
    button.disabled = false;
  }
});

document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    if (state.mode !== "customer") setMode("customer");
    document.querySelector("#product-search").focus();
  }
});

render();
