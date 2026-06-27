const express = require("express");
const session = require("express-session");
const dotenv = require("dotenv");
const multer = require("multer");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

const DATA_DIR = path.join(__dirname, "data");
const SERVICES_FILE = path.join(DATA_DIR, "services.json");
const ORDERS_FILE = path.join(DATA_DIR, "orders.json");
const ADMIN_FILE = path.join(DATA_DIR, "admin.json");
const LEGITS_FILE = path.join(DATA_DIR, "legits.json");
const PROOF_UPLOAD_DIR = path.join(__dirname, "public", "uploads", "proofs");
const DISCORD_API_BASE = "https://discord.com/api/v10";

const ORDER_STATUSES = ["pending", "processing", "done", "cancelled"];
const SERVICE_STATUSES = ["in_stock", "out_of_stock"];

const defaultServices = [
  {
    id: "selfbot",
    name: "Selfbot",
    price: "50k",
    description: "Dịch vụ hỗ trợ theo yêu cầu. Không yêu cầu khách nhập mật khẩu hoặc mã 2FA trên web.",
    orderNotice: "Sau khi đặt Selfbot, shop sẽ liên hệ để hỏi yêu cầu chi tiết. Không gửi mật khẩu, token, mã 2FA hoặc recovery code qua form.",
    status: "in_stock"
  },
  {
    id: "super-client",
    name: "Super Client",
    price: "50k / 2 tháng",
    description: "Gói Super Client sử dụng trong 2 tháng.",
    orderNotice: "Gói Super Client có thời hạn 2 tháng. Vui lòng ghi thêm nhu cầu sử dụng hoặc câu hỏi cần hỗ trợ trong phần ghi chú.",
    status: "in_stock"
  },
  {
    id: "buff-mem",
    name: "Buff Mem",
    price: "10k / 1 tháng",
    description: "Gói dịch vụ Buff Mem theo tháng.",
    orderNotice: "Vui lòng ghi rõ nhu cầu Buff Mem, thời hạn và thông tin liên hệ để admin xác nhận trước khi xử lý đơn.",
    status: "in_stock"
  }
];

const defaultAdmin = {
  username: "tung",
  password: "123@123a"
};

const defaultLegits = [];

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.set("trust proxy", 1);

app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use(
  session({
    secret: process.env.SESSION_SECRET || "super-order-test-secret",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 1000 * 60 * 60 * 8
    }
  })
);

const proofUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      fs.mkdirSync(PROOF_UPLOAD_DIR, { recursive: true });
      cb(null, PROOF_UPLOAD_DIR);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || "").toLowerCase() || ".jpg";
      const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
      cb(null, safeName);
    }
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith("image/")) {
      return cb(null, true);
    }
    return cb(new Error("Chỉ chấp nhận file ảnh thanh toán."));
  }
});

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function ensureDataFiles() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(PROOF_UPLOAD_DIR)) {
    fs.mkdirSync(PROOF_UPLOAD_DIR, { recursive: true });
  }

  ensureJsonFile(SERVICES_FILE, defaultServices);
  ensureJsonFile(ORDERS_FILE, []);
  ensureJsonFile(ADMIN_FILE, defaultAdmin);
  ensureJsonFile(LEGITS_FILE, defaultLegits);
}

// JSON storage helpers keep the app lightweight and recover from empty/broken files.
function ensureJsonFile(filePath, fallback) {
  if (!fs.existsSync(filePath)) {
    writeJsonFile(filePath, fallback);
    return;
  }

  const raw = fs.readFileSync(filePath, "utf8");
  if (!raw.trim()) {
    writeJsonFile(filePath, fallback);
  }
}

function backupBrokenJson(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const backupPath = `${filePath}.broken-${Date.now()}.json`;
  try {
    fs.copyFileSync(filePath, backupPath);
  } catch (error) {
    console.warn(`Could not backup broken JSON: ${error.message}`);
  }
}

function readJsonFile(filePath, fallback) {
  try {
    ensureDataFiles();
    const raw = fs.readFileSync(filePath, "utf8");
    if (!raw.trim()) {
      return clone(fallback);
    }
    return JSON.parse(raw);
  } catch (error) {
    console.warn(`Could not read ${path.basename(filePath)}: ${error.message}`);
    backupBrokenJson(filePath);
    writeJsonFile(filePath, fallback);
    return clone(fallback);
  }
}

function writeJsonFile(filePath, data) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const tempFile = `${filePath}.tmp`;
  fs.writeFileSync(tempFile, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  fs.renameSync(tempFile, filePath);
}

function getServices() {
  return readJsonFile(SERVICES_FILE, defaultServices).map((service) => ({
    ...service,
    orderNotice: cleanInput(service.orderNotice, 1200) || "Vui lòng đọc kỹ thông tin dịch vụ, liên kết Discord và chờ admin xác nhận trước khi xử lý đơn."
  }));
}

function saveServices(services) {
  writeJsonFile(SERVICES_FILE, services);
}

function getOrders() {
  return readJsonFile(ORDERS_FILE, []);
}

function saveOrders(orders) {
  writeJsonFile(ORDERS_FILE, orders);
}

function getLegits() {
  return readJsonFile(LEGITS_FILE, defaultLegits).map((legit) => ({
    id: cleanInput(legit.id, 80) || `LG-${Date.now()}`,
    customerName: cleanInput(legit.customerName, 120) || "Khách hàng",
    discord: cleanInput(legit.discord, 160),
    message: cleanInput(legit.message, 1200),
    rating: Math.min(5, Math.max(1, Number(legit.rating) || 5)),
    createdAt: legit.createdAt || new Date().toISOString()
  }));
}

function saveLegits(legits) {
  writeJsonFile(LEGITS_FILE, legits);
}

function getAdmin() {
  return readJsonFile(ADMIN_FILE, defaultAdmin);
}

function cleanInput(value, maxLength = 500) {
  return String(value || "").trim().slice(0, maxLength);
}

function makeSlug(text) {
  const base = cleanInput(text, 80)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return base || `service-${Date.now()}`;
}

function generateOrderId() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `SO-${yyyy}${mm}${dd}-${random}`;
}

function getBaseUrl(req) {
  const host = req.get("host") || `localhost:${PORT}`;
  return `${req.protocol}://${host}`;
}

function getDiscordRedirectUri(req) {
  return process.env.DISCORD_REDIRECT_URI || `${getBaseUrl(req)}/auth/discord/callback`;
}

function getDiscordConfig(req) {
  return {
    clientId: process.env.DISCORD_CLIENT_ID || "",
    clientSecret: process.env.DISCORD_CLIENT_SECRET || "",
    redirectUri: getDiscordRedirectUri(req)
  };
}

function getSafeReturnPath(value, fallback = "/") {
  const raw = cleanInput(value, 500);
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || /^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    return fallback;
  }
  return raw;
}

function addQueryToPath(returnPath, params) {
  const safePath = getSafeReturnPath(returnPath, "/");
  const hashIndex = safePath.indexOf("#");
  const basePath = hashIndex >= 0 ? safePath.slice(0, hashIndex) : safePath;
  const hash = hashIndex >= 0 ? safePath.slice(hashIndex) : "";
  const query = new URLSearchParams(params).toString();
  const separator = basePath.includes("?") ? "&" : "?";
  return `${basePath}${separator}${query}${hash}`;
}

function getDiscordLoginPath(req) {
  return `/login/discord?next=${encodeURIComponent(getSafeReturnPath(req.originalUrl, "/"))}`;
}

function getDiscordLogoutPath(req) {
  return `/logout/discord?next=${encodeURIComponent(getSafeReturnPath(req.originalUrl, "/"))}`;
}

function getDiscordAvatarUrl(user) {
  if (!user || !user.id || !user.avatar) {
    return "";
  }
  const ext = user.avatar.startsWith("a_") ? "gif" : "png";
  return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=128`;
}

function getDiscordDisplayName(user) {
  if (!user) {
    return "";
  }
  const username = cleanInput(user.username, 80);
  const globalName = cleanInput(user.global_name, 80);
  return globalName && globalName !== username ? `${globalName} (@${username})` : username;
}

function formatDiscordIdentity(discordUser) {
  if (!discordUser || !discordUser.id) {
    return "";
  }
  return `${discordUser.username} (${discordUser.id})`;
}

async function revokeDiscordToken(accessToken, req) {
  const config = getDiscordConfig(req);
  if (!accessToken || !config.clientId || !config.clientSecret) {
    return;
  }

  try {
    await fetch(`${DISCORD_API_BASE}/oauth2/token/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        token: accessToken,
        token_type_hint: "access_token"
      })
    });
  } catch (error) {
    console.warn(`Discord token revoke skipped: ${error.message}`);
  }
}

function formatDate(value) {
  if (!value) {
    return "";
  }
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh"
  }).format(new Date(value));
}

function statusText(status) {
  const map = {
    in_stock: "Còn hàng",
    out_of_stock: "Hết hàng",
    pending: "Pending",
    processing: "Processing",
    done: "Done",
    cancelled: "Cancelled"
  };
  return map[status] || status;
}

function findService(id) {
  return getServices().find((service) => service.id === id);
}

function getCustomerOrders(discordUser) {
  if (!discordUser || !discordUser.id) {
    return [];
  }

  return getOrders()
    .filter((order) => {
      if (order.discordUserId === discordUser.id) {
        return true;
      }

      // Older orders may only have the Discord id inside the display string.
      return typeof order.discord === "string" && order.discord.includes(`(${discordUser.id})`);
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function orderStatusStep(status) {
  const map = {
    pending: 1,
    processing: 2,
    done: 3,
    cancelled: 0
  };
  return map[status] || 1;
}

// All admin pages pass through this session guard.
function requireAdmin(req, res, next) {
  if (req.session && req.session.isAdmin) {
    return next();
  }
  return res.redirect("/admin/login");
}

function renderWithLocals(res, view, locals = {}) {
  res.render(view, {
    shopName: "Super Order",
    currentYear: new Date().getFullYear(),
    formatDate,
    statusText,
    ORDER_STATUSES,
    SERVICE_STATUSES,
    orderStatusStep,
    discordUser: res.req && res.req.session ? res.req.session.discordUser : null,
    discordLoginPath: getDiscordLoginPath(res.req),
    discordLogoutPath: getDiscordLogoutPath(res.req),
    ...locals
  });
}

// Discord webhook is optional; orders still save successfully if it is missing/fails.
async function sendDiscordWebhook(order) {
  const webhookUrl = process.env.DISCORD_WEBHOOK_URL;
  if (!webhookUrl) {
    return;
  }

  const payload = {
    username: "Super Order",
    embeds: [
      {
        title: `Đơn hàng mới: ${order.id}`,
        color: 0x7c5cff,
        fields: [
          { name: "Mã đơn", value: order.id, inline: true },
          { name: "Tên khách", value: order.customerName || "Không có", inline: true },
          { name: "Discord", value: order.discord || "Không có", inline: true },
          {
            name: "Discord login",
            value: order.discordLinked ? `${order.discordUsername} (${order.discordUserId})` : "Kh\u00e1ch ch\u01b0a \u0111\u0103ng nh\u1eadp Discord",
            inline: false
          },
          { name: "Dịch vụ", value: order.serviceName || "Không có", inline: true },
          { name: "Giá", value: order.price || "Không có", inline: true },
          { name: "Ghi ch\u00fa", value: order.note || "Kh\u00f4ng c\u00f3", inline: false },
          { name: "\u1ea2nh thanh to\u00e1n", value: order.paymentProofUrl || "Kh\u00e1ch ch\u01b0a up \u1ea3nh", inline: false },
          { name: "Th\u1eddi gian", value: order.createdAt, inline: false }
        ],
        image: order.paymentProofUrl ? { url: order.paymentProofUrl } : undefined,
        timestamp: order.createdAt
      }
    ]
  };

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      console.warn(`Discord webhook failed: ${response.status}`);
    }
  } catch (error) {
    console.warn(`Discord webhook error: ${error.message}`);
  }
}

ensureDataFiles();

app.get("/", (req, res) => {
  const services = getServices();
  const legits = getLegits().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 12);
  renderWithLocals(res, "index", {
    services,
    legits,
    legitSuccess: req.query.legit === "success",
    legitErrors: []
  });
});

app.post("/legit", (req, res) => {
  const legit = {
    id: `LG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    customerName: cleanInput(req.body.customerName, 120),
    discord: cleanInput(req.body.discord, 160),
    message: cleanInput(req.body.message, 1200),
    rating: Math.min(5, Math.max(1, Number(req.body.rating) || 5)),
    createdAt: new Date().toISOString()
  };

  const errors = [];
  if (!legit.customerName) errors.push("Vui lòng nhập tên hiển thị.");
  if (!legit.message) errors.push("Vui lòng nhập nội dung legit.");

  if (errors.length > 0) {
    const services = getServices();
    const legits = getLegits().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 12);
    return renderWithLocals(res, "index", {
      services,
      legits,
      legitSuccess: false,
      legitErrors: errors
    });
  }

  const legits = getLegits();
  legits.push(legit);
  saveLegits(legits);
  return res.redirect("/?legit=success#legit");
});

app.get("/service/:id", (req, res) => {
  const service = findService(req.params.id);
  if (!service) {
    return res.status(404).send("Service not found");
  }
  return renderWithLocals(res, "service", { service });
});

app.get("/login/discord", (req, res) => {
  const nextPath = getSafeReturnPath(req.query.next, "/");
  return res.redirect(`/auth/discord?next=${encodeURIComponent(nextPath)}`);
});

app.get("/auth/discord", (req, res) => {
  const serviceId = cleanInput(req.query.service, 80);
  const serviceBackUrl = serviceId ? `/order/${encodeURIComponent(serviceId)}` : "/";
  const returnTo = getSafeReturnPath(req.query.next, serviceBackUrl);
  const config = getDiscordConfig(req);
  if (!config.clientId || !config.clientSecret) {
    return res.redirect(addQueryToPath(returnTo, { discordError: "missing-config" }));
  }

  const state = crypto.randomBytes(24).toString("hex");
  req.session.discordOAuthState = state;
  req.session.discordOAuthServiceId = serviceId;
  req.session.discordOAuthReturnTo = returnTo;

  const params = new URLSearchParams({
    response_type: "code",
    client_id: config.clientId,
    scope: "identify",
    redirect_uri: config.redirectUri,
    state,
    prompt: "consent"
  });

  return res.redirect(`https://discord.com/oauth2/authorize?${params.toString()}`);
});

app.get("/auth/discord/callback", async (req, res) => {
  const serviceId = cleanInput(req.session.discordOAuthServiceId, 80);
  const serviceBackUrl = serviceId ? `/order/${encodeURIComponent(serviceId)}` : "/";
  const backUrl = getSafeReturnPath(req.session.discordOAuthReturnTo, serviceBackUrl);
  const state = cleanInput(req.query.state, 200);
  const code = cleanInput(req.query.code, 500);

  if (!code || !state || state !== req.session.discordOAuthState) {
    return res.redirect(addQueryToPath(backUrl, { discordError: "state" }));
  }

  delete req.session.discordOAuthState;
  delete req.session.discordOAuthServiceId;
  delete req.session.discordOAuthReturnTo;

  const config = getDiscordConfig(req);
  try {
    const tokenResponse = await fetch(`${DISCORD_API_BASE}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        grant_type: "authorization_code",
        code,
        redirect_uri: config.redirectUri
      })
    });

    if (!tokenResponse.ok) {
      console.warn(`Discord token exchange failed: ${tokenResponse.status}`);
      return res.redirect(addQueryToPath(backUrl, { discordError: "token" }));
    }

    const tokenData = await tokenResponse.json();
    const userResponse = await fetch(`${DISCORD_API_BASE}/users/@me`, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });

    if (!userResponse.ok) {
      console.warn(`Discord user fetch failed: ${userResponse.status}`);
      return res.redirect(addQueryToPath(backUrl, { discordError: "user" }));
    }

    const discordUser = await userResponse.json();
    req.session.discordUser = {
      id: cleanInput(discordUser.id, 40),
      username: getDiscordDisplayName(discordUser),
      avatar: getDiscordAvatarUrl(discordUser),
      linkedAt: new Date().toISOString()
    };

    await revokeDiscordToken(tokenData.access_token, req);
    return res.redirect(addQueryToPath(backUrl, { discordLogin: "success" }));
  } catch (error) {
    console.warn(`Discord OAuth error: ${error.message}`);
    return res.redirect(addQueryToPath(backUrl, { discordError: "unknown" }));
  }
});

app.get("/auth/discord/logout", (req, res) => {
  const serviceId = cleanInput(req.query.service, 80);
  delete req.session.discordUser;
  return res.redirect(serviceId ? `/order/${encodeURIComponent(serviceId)}` : "/");
});

app.get("/logout/discord", (req, res) => {
  const nextPath = getSafeReturnPath(req.query.next, "/");
  delete req.session.discordUser;
  return res.redirect(nextPath);
});

app.get("/order/:id", (req, res) => {
  const service = findService(req.params.id);
  if (!service) {
    return res.status(404).send("Service not found");
  }
  if (service.status !== "in_stock") {
    return renderWithLocals(res, "service", {
      service,
      error: "Dịch vụ này đang hết hàng, vui lòng chọn dịch vụ khác."
    });
  }
  const errors = [];
  if (req.query.discordError) {
    errors.push("Không đăng nhập được Discord. Kiểm tra cấu hình OAuth2 hoặc thử lại.");
  }
  return renderWithLocals(res, "order", {
    service,
    errors,
    values: {
      discord: req.session.discordUser ? formatDiscordIdentity(req.session.discordUser) : ""
    }
  });
});

function handleProofUpload(req, res, next) {
  proofUpload.single("paymentProofImage")(req, res, (error) => {
    if (!error) {
      return next();
    }

    const service = findService(req.params.id);
    if (!service) {
      return res.status(404).send("Service not found");
    }

    return renderWithLocals(res, "order", {
      service,
      errors: [error.message],
      values: {
        customerName: cleanInput(req.body.customerName, 120),
        discord: cleanInput(req.body.discord, 160),
        contact: cleanInput(req.body.contact, 160),
        note: cleanInput(req.body.note, 1000)
      }
    });
  });
}

app.post("/order/:id", handleProofUpload, async (req, res) => {
  const service = findService(req.params.id);
  if (!service) {
    return res.status(404).send("Service not found");
  }
  if (service.status !== "in_stock") {
    return renderWithLocals(res, "service", {
      service,
      error: "Dịch vụ này đang hết hàng, không thể đặt hàng."
    });
  }

  const linkedDiscord = req.session.discordUser || null;
  const values = {
    customerName: cleanInput(req.body.customerName, 120),
    discord: linkedDiscord ? formatDiscordIdentity(linkedDiscord) : "",
    contact: cleanInput(req.body.contact, 160),
    note: cleanInput(req.body.note, 1000)
  };

  const errors = [];
  if (!values.customerName) errors.push("Vui lòng nhập tên khách hàng.");
  if (!linkedDiscord) errors.push("Vui lòng đăng nhập Discord trước khi đặt hàng.");
  if (!values.contact) errors.push("Vui lòng nhập phương thức liên hệ.");

  if (errors.length > 0) {
    return renderWithLocals(res, "order", { service, errors, values });
  }

  const order = {
    id: generateOrderId(),
    serviceId: service.id,
    serviceName: service.name,
    price: service.price,
    customerName: values.customerName,
    discord: values.discord,
    discordLinked: Boolean(linkedDiscord && linkedDiscord.id),
    discordUserId: linkedDiscord ? linkedDiscord.id : "",
    discordUsername: linkedDiscord ? linkedDiscord.username : "",
    discordAvatar: linkedDiscord ? linkedDiscord.avatar : "",
    discordLinkedAt: linkedDiscord ? linkedDiscord.linkedAt : "",
    contact: values.contact,
    note: values.note,
    paymentProofImage: req.file ? `/uploads/proofs/${req.file.filename}` : "",
    paymentProofUrl: req.file ? `${getBaseUrl(req)}/uploads/proofs/${req.file.filename}` : "",
    status: "pending",
    createdAt: new Date().toISOString()
  };

  const orders = getOrders();
  orders.push(order);
  saveOrders(orders);
  await sendDiscordWebhook(order);

  return res.redirect(`/success/${encodeURIComponent(order.id)}`);
});

app.get("/orders", (req, res) => {
  return res.redirect("/my-orders");
});

app.get("/track", (req, res) => {
  const orderId = cleanInput(req.query.orderId || req.query.id, 80);
  const suffix = orderId ? `?orderId=${encodeURIComponent(orderId)}` : "";
  return res.redirect(`/my-orders${suffix}`);
});

app.get("/my-orders", (req, res) => {
  const discordUser = req.session.discordUser || null;
  const lookupId = cleanInput(req.query.orderId || req.query.id, 80).toUpperCase();
  const errors = [];

  if (req.query.discordError) {
    errors.push("Không đăng nhập được Discord. Kiểm tra cấu hình OAuth2 hoặc thử lại.");
  }

  if (!discordUser) {
    return renderWithLocals(res, "customer-orders", {
      orders: [],
      selectedOrder: null,
      lookupId,
      errors
    });
  }

  const orders = getCustomerOrders(discordUser);
  let selectedOrder = null;

  if (lookupId) {
    selectedOrder = orders.find((order) => order.id.toUpperCase() === lookupId);
    if (!selectedOrder) {
      errors.push("Không tìm thấy đơn hàng này trong tài khoản Discord đang đăng nhập.");
    }
  }

  return renderWithLocals(res, "customer-orders", {
    orders,
    selectedOrder,
    lookupId,
    errors
  });
});

app.get("/success/:orderId", (req, res) => {
  const order = getOrders().find((item) => item.id === req.params.orderId);
  if (!order) {
    return res.status(404).send("Order not found");
  }
  return renderWithLocals(res, "success", { order });
});

app.get("/admin/login", (req, res) => {
  if (req.session.isAdmin) {
    return res.redirect("/admin");
  }
  return renderWithLocals(res, "admin-login", { error: "" });
});

app.post("/admin/login", (req, res) => {
  const admin = getAdmin();
  const username = cleanInput(req.body.username, 80);
  const password = cleanInput(req.body.password, 160);

  if (username === admin.username && password === admin.password) {
    req.session.isAdmin = true;
    req.session.adminUsername = username;
    return res.redirect("/admin");
  }

  return renderWithLocals(res, "admin-login", {
    error: "Sai tài khoản hoặc mật khẩu admin."
  });
});

app.get("/admin/logout", (req, res) => {
  req.session.destroy(() => {
    res.redirect("/admin/login");
  });
});

app.get("/admin", requireAdmin, (req, res) => {
  const services = getServices();
  const orders = getOrders().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const legits = getLegits();
  const newOrders = orders.filter((order) => order.status === "pending").slice(0, 5);

  renderWithLocals(res, "admin-dashboard", {
    services,
    orders,
    legits,
    newOrders,
    adminUsername: req.session.adminUsername
  });
});

app.get("/admin/services", requireAdmin, (req, res) => {
  renderWithLocals(res, "admin-services", {
    services: getServices(),
    mode: "list",
    service: null,
    errors: [],
    values: {}
  });
});

app.get("/admin/services/new", requireAdmin, (req, res) => {
  renderWithLocals(res, "admin-services", {
    services: getServices(),
    mode: "new",
    service: null,
    errors: [],
    values: { name: "", price: "", description: "", orderNotice: "", status: "in_stock" }
  });
});

app.post("/admin/services/new", requireAdmin, (req, res) => {
  const services = getServices();
  const values = {
    name: cleanInput(req.body.name, 120),
    price: cleanInput(req.body.price, 80),
    description: cleanInput(req.body.description, 1000),
    orderNotice: cleanInput(req.body.orderNotice, 1200),
    status: SERVICE_STATUSES.includes(req.body.status) ? req.body.status : "in_stock"
  };

  const errors = validateService(values);
  if (errors.length > 0) {
    return renderWithLocals(res, "admin-services", {
      services,
      mode: "new",
      service: null,
      errors,
      values
    });
  }

  let id = makeSlug(values.name);
  if (services.some((item) => item.id === id)) {
    id = `${id}-${Math.random().toString(36).slice(2, 6)}`;
  }

  services.push({ id, ...values });
  saveServices(services);
  return res.redirect("/admin/services");
});

app.get("/admin/services/edit/:id", requireAdmin, (req, res) => {
  const services = getServices();
  const service = services.find((item) => item.id === req.params.id);
  if (!service) {
    return res.status(404).send("Service not found");
  }
  return renderWithLocals(res, "admin-services", {
    services,
    mode: "edit",
    service,
    errors: [],
    values: service
  });
});

app.post("/admin/services/edit/:id", requireAdmin, (req, res) => {
  const services = getServices();
  const index = services.findIndex((item) => item.id === req.params.id);
  if (index === -1) {
    return res.status(404).send("Service not found");
  }

  const values = {
    name: cleanInput(req.body.name, 120),
    price: cleanInput(req.body.price, 80),
    description: cleanInput(req.body.description, 1000),
    orderNotice: cleanInput(req.body.orderNotice, 1200),
    status: SERVICE_STATUSES.includes(req.body.status) ? req.body.status : "in_stock"
  };

  const errors = validateService(values);
  if (errors.length > 0) {
    return renderWithLocals(res, "admin-services", {
      services,
      mode: "edit",
      service: services[index],
      errors,
      values
    });
  }

  services[index] = { ...services[index], ...values };
  saveServices(services);
  return res.redirect("/admin/services");
});

app.post("/admin/services/delete/:id", requireAdmin, (req, res) => {
  const services = getServices().filter((service) => service.id !== req.params.id);
  saveServices(services);
  return res.redirect("/admin/services");
});

app.get("/admin/orders", requireAdmin, (req, res) => {
  const orders = getOrders().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  renderWithLocals(res, "admin-orders", { orders });
});

app.post("/admin/orders/status/:id", requireAdmin, (req, res) => {
  const nextStatus = cleanInput(req.body.status, 40);
  if (!ORDER_STATUSES.includes(nextStatus)) {
    return res.redirect("/admin/orders");
  }

  const orders = getOrders();
  const order = orders.find((item) => item.id === req.params.id);
  if (order) {
    order.status = nextStatus;
    saveOrders(orders);
  }
  return res.redirect("/admin/orders");
});

app.get("/admin/legits", requireAdmin, (req, res) => {
  const legits = getLegits().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  renderWithLocals(res, "admin-legits", { legits });
});

app.post("/admin/legits/delete/:id", requireAdmin, (req, res) => {
  const legits = getLegits().filter((legit) => legit.id !== req.params.id);
  saveLegits(legits);
  return res.redirect("/admin/legits");
});

function validateService(values) {
  const errors = [];
  if (!values.name) errors.push("Tên dịch vụ không được để trống.");
  if (!values.price) errors.push("Giá dịch vụ không được để trống.");
  if (!values.description) errors.push("Mô tả dịch vụ không được để trống.");
  if (!values.orderNotice) errors.push("Lưu ý khi đặt hàng không được để trống.");
  return errors;
}

app.use((req, res) => {
  res.status(404).send("Page not found");
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
