(() => {
  const STORAGE_KEY = "shebeek-lobeek-offline-demo-v1";
  const categories = ["مطاعم", "صيدليات", "سوبر ماركت", "السوق", "مشروبات", "طلبات أخرى"];
  const products = [
    ["p1", "برجر", "مطاعم", "اختيارك من المطاعم", 165, 12, "DEMO-001"],
    ["p2", "بيتزا", "مطاعم", "اختيارك من المطاعم", 195, 10, "DEMO-002"],
    ["p3", "عصير", "مشروبات", "عصير طازج", 55, 20, "DEMO-003"],
    ["p4", "مشروب غازي", "مشروبات", "مشروب بارد", 35, 20, "DEMO-004"],
    ["p5", "مياه", "سوبر ماركت", "مياه للشرب", 15, 30, "DEMO-005"],
    ["p6", "قهوة", "مشروبات", "قهوة ساخنة", 45, 15, "DEMO-006"]
  ];
  const requestCategories = new Set(["RESTAURANT", "PHARMACY", "SUPERMARKET", "MARKET", "DRINKS", "OTHER"]);
  const transitions = {
    PENDING: ["CONFIRMED", "CANCELLED"],
    CONFIRMED: ["PREPARING", "CANCELLED"],
    PREPARING: ["READY_FOR_PICKUP"],
    READY_FOR_PICKUP: ["PICKED_UP"],
    PICKED_UP: ["DELIVERED"]
  };

  let memoryData = null;
  let dataPromise = null;

  function newId() {
    return globalThis.crypto?.randomUUID?.() || `demo-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  function readData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return memoryData;
  }

  function saveData(data) {
    memoryData = data;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch {}
  }

  function bytesToHex(bytes) {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function hexToBytes(hex) {
    return new Uint8Array(hex.match(/.{2}/g).map((pair) => Number.parseInt(pair, 16)));
  }

  async function derivePassword(password, salt) {
    if (!globalThis.crypto?.subtle) throw new Error("افتح النسخة في Chrome أو Edge حديث؛ التشفير المحلي غير متاح في هذا المتصفح.");
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 120000, hash: "SHA-256" }, key, 256));
  }

  async function hashPassword(password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const digest = await derivePassword(password, salt);
    return `${bytesToHex(salt)}:${bytesToHex(digest)}`;
  }

  async function verifyPassword(password, stored) {
    if (!stored || typeof stored !== "string") return false;
    const [saltHex, digestHex] = stored.split(":");
    if (!saltHex || !digestHex) return false;
    const digest = await derivePassword(password, hexToBytes(saltHex));
    const expected = hexToBytes(digestHex);
    if (digest.length !== expected.length) return false;
    let difference = 0;
    for (let index = 0; index < digest.length; index += 1) difference |= digest[index] ^ expected[index];
    return difference === 0;
  }

  async function getData() {
    if (dataPromise) return dataPromise;
    dataPromise = (async () => {
      const data = readData() || { users: [], orders: [], deliveries: [], sessions: {}, categories: [], products: [], nextOrder: 1 };
      data.sessions ||= {};
      data.orders ||= [];
      data.deliveries ||= [];
      data.users ||= [];
      data.courierApplications ||= [];
      data.categories ||= [];
      data.products ||= [];
      data.nextOrder ||= 1;

      for (const name of categories) {
        if (!data.categories.some((entry) => entry.name === name)) data.categories.push({ id: `cat-${categories.indexOf(name) + 1}`, name, active: true });
      }
      for (const [id, name, categoryName, description, price, stock, sku] of products) {
        if (!data.products.some((entry) => entry.sku === sku)) {
          const category = data.categories.find((entry) => entry.name === categoryName);
          data.products.push({ id, categoryId: category.id, name, description, sku, price, stock, active: true });
        }
      }
      const adminEmail = "admin@shebeek.local";
      let admin = data.users.find((user) => user.email.toLowerCase() === adminEmail);
      if (!admin) {
        admin = { id: "demo-admin", name: "مدير شبيك لبيك", email: adminEmail, phone: null, role: "ADMIN", isOnDuty: false, passwordHash: null };
        data.users.push(admin);
      } else {
        admin.id = "demo-admin";
        admin.name = "مدير شبيك لبيك";
        admin.email = adminEmail;
        admin.role = "ADMIN";
        admin.isOnDuty = false;
      }
      data.users = data.users.filter((user) => user === admin || (user.role !== "ADMIN" && user.email.toLowerCase() !== adminEmail));
      const courierEmail = "courier@shebeek.local";
      let courier = data.users.find((user) => user.email.toLowerCase() === courierEmail);
      if (!courier) {
        courier = { id: "demo-courier", name: "مندوب التجربة", email: courierEmail, phone: "01000000000", role: "COURIER", isOnDuty: false, passwordHash: null };
        data.users.push(courier);
      } else {
        // Keep the reserved offline demo login usable after older local data migrations.
        courier.email = courierEmail;
        courier.role = "COURIER";
        courier.phone ||= "01000000000";
        courier.name ||= "مندوب التجربة";
      }
      saveData(data);
      return data;
    })();
    try { return await dataPromise; }
    catch (error) { dataPromise = null; throw error; }
  }

  function fail(status, message) {
    const error = new Error(message);
    error.status = status;
    throw error;
  }

  function userView(user) {
    return { id: user.id, name: user.name, email: user.email, phone: user.phone || null, role: user.role, isOnDuty: Boolean(user.isOnDuty) };
  }

  function getUser(data, headers) {
    const authorization = headers.Authorization || headers.authorization || "";
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    const userId = match ? data.sessions[match[1]] : null;
    return userId ? data.users.find((user) => user.id === userId) || null : null;
  }

  function requireUser(data, headers, roles = null) {
    const user = getUser(data, headers);
    if (!user) fail(401, "سجّل الدخول أولًا");
    if (roles && !roles.includes(user.role)) fail(403, "ليس لديك صلاحية لتنفيذ هذا الإجراء");
    return user;
  }

  function createSession(data, user) {
    const token = newId();
    data.sessions[token] = user.id;
    return token;
  }

  function publicOrder(order) {
    return JSON.parse(JSON.stringify(order));
  }

  function orderForCourier(order) {
    return {
      id: order.id, status: order.status, recipientName: order.recipientName, phone: order.phone,
      city: order.city, area: order.area, street: order.street, building: order.building,
      addressDetails: order.addressDetails, createdAt: order.createdAt
    };
  }

  function availableCouriers(data) {
    return data.users.filter((user) => user.role === "COURIER" && user.isOnDuty &&
      !data.deliveries.some((delivery) => delivery.courierId === user.id && ["CONFIRMED", "PREPARING", "READY_FOR_PICKUP", "PICKED_UP"].includes(data.orders.find((order) => order.id === delivery.orderId)?.status)))
      .map((user) => ({ id: user.id, name: user.name, phone: user.phone || null }));
  }

  function validateEmail(email) {
    return typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  }

  function normalizeEgyptianPhone(phone) {
    const digits = String(phone || "").replace(/[\s().-]/g, "").replace(/\D/g, "");
    if (/^01[0125]\d{8}$/.test(digits)) return `+20${digits.slice(1)}`;
    if (/^201[0125]\d{8}$/.test(digits)) return `+${digits}`;
    if (/^00201[0125]\d{8}$/.test(digits)) return `+${digits.slice(2)}`;
    return null;
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  async function localDemoRequest(url, options = {}) {
    const method = options.method || "GET";
    const body = options.body || {};
    const headers = options.headers || {};
    const parsed = new URL(url, "http://shebeek-local-demo.invalid");
    const route = parsed.pathname.replace(/^\/api/, "");
    const data = await getData();

    if (method === "GET" && route === "/auth/social/providers") return { google: null, apple: null, passwordRecoveryAvailable: false };
    if (route.startsWith("/auth/social/") || route.startsWith("/auth/recovery/")) fail(503, "هذه الخاصية غير مفعّلة في النسخة المحلية");

    if (method === "POST" && route === "/auth/register") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const password = typeof body.password === "string" ? body.password : "";
      const phone = typeof body.phone === "string" ? body.phone.trim() : "";
      const normalizedPhone = normalizeEgyptianPhone(phone);
      if (name.length < 2 || !validateEmail(email) || password.length < 10 || password.length > 128 || !normalizedPhone) fail(400, "أدخل الاسم والبريد وكلمة المرور ورقم موبايل مصري صحيح");
      if (data.users.some((user) => user.email.toLowerCase() === email)) fail(409, "البريد الإلكتروني مستخدم بالفعل");
      const user = { id: newId(), name, email, phone: normalizedPhone, role: "CUSTOMER", isOnDuty: false, passwordHash: await hashPassword(password) };
      data.users.push(user);
      const token = createSession(data, user);
      saveData(data);
      return { user: userView(user), token };
    }

    if (method === "POST" && route === "/auth/courier-applications") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const password = typeof body.password === "string" ? body.password : "";
      const phone = normalizeEgyptianPhone(body.phone);
      if (name.length < 2 || !validateEmail(email) || password.length < 10 || password.length > 128 || !phone) fail(400, "أكمل بيانات الطلب وأدخل رقم موبايل مصريًا صحيحًا وكلمة مرور من ١٠ أحرف على الأقل");
      if (data.users.some((user) => user.email.toLowerCase() === email)) fail(409, "لا يمكن إرسال الطلب بهذا البريد؛ استخدم بريدًا آخر أو سجّل الدخول إذا كان لديك حساب مندوب");
      if (data.courierApplications.some((application) => application.email === email && application.status === "PENDING")) fail(409, "لديك طلب انضمام قيد المراجعة بالفعل");
      data.courierApplications.push({ id: newId(), name, email, phone, passwordHash: await hashPassword(password), status: "PENDING", createdAt: new Date().toISOString() });
      saveData(data);
      return { message: "تم إرسال طلبك للإدارة للمراجعة. يمكنك تسجيل الدخول بعد الموافقة." };
    }

    if (method === "POST" && route === "/auth/login") {
      const identifier = typeof body.identifier === "string" ? body.identifier.trim() : typeof body.email === "string" ? body.email.trim() : "";
      const password = typeof body.password === "string" ? body.password : "";
      if (identifier.length < 3 || identifier.length > 254 || !password || password.length > 128) fail(400, "أدخل البريد الإلكتروني أو رقم الهاتف وكلمة المرور");
      let matches = [];
      if (identifier.includes("@")) {
        const email = identifier.toLowerCase();
        if (!validateEmail(email)) fail(400, "بيانات الدخول غير صالحة");
        matches = data.users.filter((entry) => entry.email.toLowerCase() === email);
      } else {
        const phone = normalizeEgyptianPhone(identifier);
        matches = data.users.filter((entry) => phone
          ? normalizeEgyptianPhone(entry.phone) === phone
          : String(entry.phone || "").trim() === identifier);
      }
      const user = matches.length === 1 ? matches[0] : null;
      const demoPasswords = {
        "admin@shebeek.local": { role: "ADMIN", password: "DemoAdmin123!" },
        "courier@shebeek.local": { role: "COURIER", password: "DemoCourier123!" }
      };
      const demoAccount = user && demoPasswords[user.email.toLowerCase()];
      const validDemoLogin = Boolean(demoAccount && demoAccount.role === user.role && demoAccount.password === password);
      const validPassword = validDemoLogin || Boolean(user && await verifyPassword(password, user.passwordHash));
      if (!user || !validPassword) fail(401, "بيانات الدخول غير صحيحة");
      const token = createSession(data, user);
      saveData(data);
      return { user: userView(user), token };
    }

    if (method === "GET" && route === "/catalog/categories") return { categories: data.categories.filter((entry) => entry.active).map(({ id, name }) => ({ id, name })) };
    if (method === "GET" && route === "/catalog/products") {
      const page = Math.max(1, Number(parsed.searchParams.get("page") || 1));
      const limit = Math.min(100, Math.max(1, Number(parsed.searchParams.get("limit") || 20)));
      const categoryId = parsed.searchParams.get("categoryId");
      const query = (parsed.searchParams.get("q") || "").trim().toLocaleLowerCase();
      const filtered = data.products.filter((product) => product.active && (!categoryId || product.categoryId === categoryId) && (!query || product.name.toLocaleLowerCase().includes(query)));
      const rows = filtered.slice((page - 1) * limit, page * limit).map((product) => ({
        id: product.id, name: product.name, description: product.description, sku: product.sku, price: product.price, stock: product.stock,
        category: { id: product.categoryId, name: data.categories.find((category) => category.id === product.categoryId)?.name || "طلبات أخرى" }
      }));
      return { products: rows, pagination: { page, limit, total: filtered.length, pages: Math.ceil(filtered.length / limit) } };
    }

    if (method === "GET" && route === "/auth/me") return { user: userView(requireUser(data, headers)) };
    if (method === "GET" && route === "/orders") {
      const user = requireUser(data, headers, ["CUSTOMER", "ADMIN"]);
      return { orders: data.orders.filter((order) => user.role === "ADMIN" || order.userId === user.id).map(publicOrder) };
    }
    if (method === "POST" && route === "/orders") {
      const user = requireUser(data, headers, ["CUSTOMER", "ADMIN"]);
      const address = body.address || {};
      const requiredAddress = ["recipientName", "phone", "city", "area", "street", "building"];
      if (requiredAddress.some((key) => typeof address[key] !== "string" || address[key].trim().length < (key === "building" ? 1 : 2))) fail(400, "أكمل بيانات عنوان التوصيل");
      const items = Array.isArray(body.items) ? body.items : [];
      const requestedCategory = body.requestCategory || null;
      const details = typeof body.requestDetails === "string" ? body.requestDetails.trim() : "";
      const category = requestedCategory || (items.length && details ? "OTHER" : null);
      const invalidDetails = details.length > 1000 || (category && details.length < 3);
      if (items.length > 30 || (requestedCategory && !requestCategories.has(requestedCategory)) || invalidDetails || (!items.length && (!category || details.length < 3))) fail(400, "أضف أصنافًا، أو حدد نوع الطلب واكتب تفاصيله في ٣ أحرف على الأقل");
      const idempotencyKey = headers["Idempotency-Key"] || headers["idempotency-key"] || null;
      const previous = idempotencyKey && data.orders.find((order) => order.userId === user.id && order.idempotencyKey === idempotencyKey);
      if (previous) return { order: publicOrder(previous) };
      const counts = new Map();
      for (const item of items) {
        if (!item || typeof item.productId !== "string" || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) fail(400, "بيانات الأصناف غير صالحة");
        counts.set(item.productId, (counts.get(item.productId) || 0) + item.quantity);
      }
      if ([...counts.values()].some((quantity) => quantity > 99)) fail(400, "كمية الصنف الواحد أكبر من المسموح");
      const selected = [];
      let subtotal = 0;
      for (const [productId, quantity] of counts) {
        const product = data.products.find((entry) => entry.id === productId && entry.active);
        if (!product) fail(400, "يوجد صنف غير متاح");
        if (product.stock < quantity) fail(409, "الكمية المطلوبة غير متوفرة في المخزون");
        subtotal += product.price * quantity;
        selected.push({ product, quantity });
      }
      for (const { product, quantity } of selected) product.stock -= quantity;
      const now = new Date().toISOString();
      const order = {
        id: `SL-${String(data.nextOrder++).padStart(5, "0")}`, userId: user.id, idempotencyKey,
        status: "PENDING", paymentMethod: body.paymentMethod === "CARD" ? "CARD" : "CASH", paymentStatus: "PENDING",
        subtotal, deliveryFee: 25, tax: 0, total: subtotal + 25,
        recipientName: address.recipientName.trim(), phone: address.phone.trim(), city: address.city.trim(), area: address.area.trim(),
        street: address.street.trim(), building: address.building.trim(), addressDetails: address.details || null,
        notes: body.notes || null, requestCategory: category, requestDetails: details || null, quotedAt: null,
        createdAt: now, items: selected.map(({ product, quantity }) => ({ productId: product.id, productName: product.name, sku: product.sku, quantity, unitPrice: product.price, lineTotal: product.price * quantity })),
        history: [{ fromStatus: null, toStatus: "PENDING", note: "تم إنشاء الطلب", createdAt: now }], delivery: null
      };
      data.orders.unshift(order);
      saveData(data);
      return { order: publicOrder(order) };
    }

    const cancelMatch = /^\/orders\/([^/]+)\/cancel$/.exec(route);
    if (method === "POST" && cancelMatch) {
      const user = requireUser(data, headers, ["CUSTOMER", "ADMIN"]);
      const order = data.orders.find((entry) => entry.id === cancelMatch[1] && (user.role === "ADMIN" || entry.userId === user.id));
      if (!order) fail(404, "الطلب غير موجود");
      if (order.status !== "PENDING") fail(409, "يمكن إلغاء الطلب قبل تأكيده فقط");
      order.status = "CANCELLED";
      for (const item of order.items) {
        const product = data.products.find((entry) => entry.id === item.productId);
        if (product) product.stock += item.quantity;
      }
      order.history.push({ fromStatus: "PENDING", toStatus: "CANCELLED", note: "تم إلغاء الطلب", createdAt: new Date().toISOString() });
      saveData(data);
      return { order: publicOrder(order) };
    }
    const orderMatch = /^\/orders\/([^/]+)$/.exec(route);
    if (method === "GET" && orderMatch) {
      const user = requireUser(data, headers, ["CUSTOMER", "ADMIN"]);
      const order = data.orders.find((entry) => entry.id === orderMatch[1] && (user.role === "ADMIN" || entry.userId === user.id));
      if (!order) fail(404, "الطلب غير موجود");
      return { order: publicOrder(order) };
    }

    if (method === "GET" && route === "/deliveries/mine") {
      const user = requireUser(data, headers, ["COURIER"]);
      const deliveries = data.deliveries.filter((delivery) => delivery.courierId === user.id && ["READY_FOR_PICKUP", "PICKED_UP", "DELIVERED"].includes(data.orders.find((order) => order.id === delivery.orderId)?.status));
      return { deliveries: deliveries.map((delivery) => ({ ...delivery, order: orderForCourier(data.orders.find((order) => order.id === delivery.orderId)) })) };
    }
    if (method === "PATCH" && route === "/deliveries/availability") {
      const user = requireUser(data, headers, ["COURIER"]);
      if (typeof body.isOnDuty !== "boolean") fail(400, "حالة التوفر غير صالحة");
      user.isOnDuty = body.isOnDuty;
      saveData(data);
      return { user: userView(user) };
    }
    const courierStatusMatch = /^\/deliveries\/([^/]+)\/status$/.exec(route);
    if (method === "PATCH" && courierStatusMatch) {
      const user = requireUser(data, headers, ["COURIER"]);
      const delivery = data.deliveries.find((entry) => entry.orderId === courierStatusMatch[1] && entry.courierId === user.id);
      const order = data.orders.find((entry) => entry.id === courierStatusMatch[1]);
      if (!delivery || !order) fail(404, "طلب التوصيل غير موجود ضمن مهامك");
      const expected = body.status === "PICKED_UP" ? "READY_FOR_PICKUP" : body.status === "DELIVERED" ? "PICKED_UP" : null;
      if (!expected || order.status !== expected) fail(409, "لا يمكن تغيير حالة الطلب بهذا الترتيب");
      updateOrderStatus(order, body.status, user.id, body.note);
      if (body.status === "PICKED_UP") delivery.pickedUpAt = new Date().toISOString();
      if (body.status === "DELIVERED") delivery.deliveredAt = new Date().toISOString();
      saveData(data);
      return { order: orderForCourier(order) };
    }

    if (method === "GET" && route === "/admin/couriers/available") {
      requireUser(data, headers, ["ADMIN"]);
      return { couriers: availableCouriers(data) };
    }
    if (method === "GET" && route === "/admin/courier-applications") {
      requireUser(data, headers, ["ADMIN"]);
      return { applications: data.courierApplications.filter((application) => application.status === "PENDING").map(({ id, name, email, phone, createdAt }) => ({ id, name, email, phone, createdAt })) };
    }
    const applicationActionMatch = /^\/admin\/courier-applications\/([^/]+)\/(approve|reject)$/.exec(route);
    if (method === "POST" && applicationActionMatch) {
      requireUser(data, headers, ["ADMIN"]);
      const application = data.courierApplications.find((entry) => entry.id === applicationActionMatch[1] && entry.status === "PENDING");
      if (!application) fail(409, "تمت مراجعة هذا الطلب بالفعل أو أنه غير موجود");
      if (applicationActionMatch[2] === "approve") {
        if (!application.passwordHash || data.users.some((user) => user.email.toLowerCase() === application.email)) fail(409, "لا يمكن إنشاء الحساب؛ البريد الإلكتروني مستخدم بالفعل");
        const courier = { id: newId(), name: application.name, email: application.email, phone: application.phone, role: "COURIER", isOnDuty: false, passwordHash: application.passwordHash };
        data.users.push(courier);
        application.status = "APPROVED";
        application.passwordHash = null;
        application.reviewedAt = new Date().toISOString();
        saveData(data);
        return { courier: userView(courier) };
      }
      application.status = "REJECTED";
      application.passwordHash = null;
      application.reviewedAt = new Date().toISOString();
      saveData(data);
      return { success: true };
    }
    if (method === "POST" && route === "/admin/couriers") {
      requireUser(data, headers, ["ADMIN"]);
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const phone = normalizeEgyptianPhone(body.phone);
      const password = typeof body.password === "string" ? body.password : "";
      if (name.length < 2 || !validateEmail(email) || !phone || password.length < 10 || password.length > 128) fail(400, "أدخل بيانات المندوب ورقم موبايل مصري صحيح وكلمة مرور من ١٠ أحرف على الأقل");
      if (data.users.some((user) => user.email.toLowerCase() === email)) fail(409, "البريد الإلكتروني مستخدم بالفعل");
      const courier = { id: newId(), name, email, phone, role: "COURIER", isOnDuty: false, passwordHash: await hashPassword(password) };
      data.users.push(courier);
      saveData(data);
      return { courier: userView(courier) };
    }
    if (method === "GET" && route === "/admin/dashboard") {
      requireUser(data, headers, ["ADMIN"]);
      const ordersByStatus = Object.entries(data.orders.reduce((counts, order) => ({ ...counts, [order.status]: (counts[order.status] || 0) + 1 }), {})).map(([status, count]) => ({ status, count }));
      return { ordersByStatus, deliveredPaidSales: data.orders.filter((order) => order.status === "DELIVERED" && order.paymentStatus === "PAID").reduce((sum, order) => sum + order.total, 0), activeProducts: data.products.filter((product) => product.active).length, lowStockProducts: data.products.filter((product) => product.active && product.stock <= 5).length };
    }
    if (method === "POST" && route === "/admin/products") {
      const admin = requireUser(data, headers, ["ADMIN"]);
      const category = data.categories.find((entry) => entry.id === body.categoryId && entry.active);
      if (!category || typeof body.name !== "string" || body.name.trim().length < 2 || typeof body.sku !== "string" || body.sku.trim().length < 2 || !Number.isFinite(body.price) || body.price < 0 || !Number.isInteger(body.stock) || body.stock < 0) fail(400, "بيانات المنتج غير صالحة");
      if (data.products.some((product) => product.sku === body.sku.trim())) fail(409, "رمز المنتج SKU مستخدم بالفعل");
      const product = { id: newId(), categoryId: category.id, name: body.name.trim(), description: body.description || null, sku: body.sku.trim(), price: body.price, stock: body.stock, active: true, createdById: admin.id };
      data.products.push(product);
      saveData(data);
      return { product: { ...product, category: { id: category.id, name: category.name } } };
    }

    const quoteMatch = /^\/admin\/orders\/([^/]+)\/quote$/.exec(route);
    if (method === "PATCH" && quoteMatch) {
      requireUser(data, headers, ["ADMIN"]);
      if (!Number.isFinite(body.amount) || body.amount < 0 || body.amount > 1000000) fail(400, "قيمة الطلب غير صالحة");
      const order = data.orders.find((entry) => entry.id === quoteMatch[1]);
      if (!order || !order.requestCategory || order.status !== "PENDING") fail(409, "هذا الطلب غير قابل للتسعير في حالته الحالية");
      order.subtotal = body.amount;
      order.total = body.amount + order.deliveryFee + order.tax;
      order.quotedAt = new Date().toISOString();
      saveData(data);
      return { order: publicOrder(order) };
    }
    const assignMatch = /^\/admin\/orders\/([^/]+)\/assign$/.exec(route);
    if (method === "POST" && assignMatch) {
      requireUser(data, headers, ["ADMIN"]);
      const courier = data.users.find((user) => user.id === body.courierId && user.role === "COURIER");
      const order = data.orders.find((entry) => entry.id === assignMatch[1]);
      if (!courier) fail(404, "حساب المندوب غير موجود");
      if (!order || !["CONFIRMED", "PREPARING"].includes(order.status)) fail(409, "لا يمكن تعيين مندوب لهذا الطلب في حالته الحالية");
      if (!courier.isOnDuty || data.deliveries.some((delivery) => delivery.courierId === courier.id && ["CONFIRMED", "PREPARING", "READY_FOR_PICKUP", "PICKED_UP"].includes(data.orders.find((entry) => entry.id === delivery.orderId)?.status))) fail(409, "المندوب غير متاح الآن أو لديه طلب جارٍ");
      if (data.deliveries.some((delivery) => delivery.orderId === order.id)) fail(409, "تم إسناد هذا الطلب بالفعل");
      const delivery = { id: newId(), orderId: order.id, courierId: courier.id, assignedAt: new Date().toISOString(), pickedUpAt: null, deliveredAt: null };
      data.deliveries.push(delivery);
      order.delivery = { courierId: courier.id, courier: { id: courier.id, name: courier.name, phone: courier.phone || null } };
      saveData(data);
      return { delivery: clone(delivery) };
    }
    const adminStatusMatch = /^\/admin\/orders\/([^/]+)\/status$/.exec(route);
    if (method === "PATCH" && adminStatusMatch) {
      const admin = requireUser(data, headers, ["ADMIN"]);
      if (!transitions[body.status]) fail(400, "حالة الطلب غير صالحة");
      const order = data.orders.find((entry) => entry.id === adminStatusMatch[1]);
      if (!order) fail(404, "الطلب غير موجود");
      if (!transitions[order.status]?.includes(body.status)) fail(409, "لا يسمح بالانتقال إلى هذه الحالة من الحالة الحالية");
      if (order.requestCategory && !order.quotedAt && body.status === "CONFIRMED") fail(409, "حدد السعر النهائي للطلب الخاص قبل تأكيده");
      if (["READY_FOR_PICKUP", "PICKED_UP", "DELIVERED"].includes(body.status) && !order.delivery) fail(409, "عيّن مندوبًا قبل تجهيز الطلب للاستلام");
      updateOrderStatus(order, body.status, admin.id, body.note);
      if (body.status === "PICKED_UP") {
        const delivery = data.deliveries.find((entry) => entry.orderId === order.id);
        if (delivery) delivery.pickedUpAt = new Date().toISOString();
      }
      if (body.status === "DELIVERED") {
        const delivery = data.deliveries.find((entry) => entry.orderId === order.id);
        if (delivery) delivery.deliveredAt = new Date().toISOString();
      }
      if (body.status === "CANCELLED") {
        for (const item of order.items) {
          const product = data.products.find((entry) => entry.id === item.productId);
          if (product) product.stock += item.quantity;
        }
        data.deliveries = data.deliveries.filter((entry) => entry.orderId !== order.id);
        order.delivery = null;
      }
      saveData(data);
      return { order: publicOrder(order) };
    }
    fail(404, "المسار غير موجود");
  }

  function updateOrderStatus(order, status, changedById, note) {
    const previous = order.status;
    order.status = status;
    order.history.push({ fromStatus: previous, toStatus: status, note: typeof note === "string" ? note.slice(0, 300) : null, changedById, createdAt: new Date().toISOString() });
  }

  window.localDemoRequest = localDemoRequest;
})();
