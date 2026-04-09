const http = require("http");
const fs = require("fs");
const path = require("path");
const { cert, getApps, initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");

loadEnvFile();

let nodemailer = null;
try {
  if (
    process.env.EMAIL_USER &&
    process.env.EMAIL_PASS &&
    process.env.EMAIL_USER !== "your-email@gmail.com" &&
    process.env.EMAIL_PASS !== "your-app-password"
  ) {
    nodemailer = require("nodemailer");
  }
} catch (error) {
  console.warn("Nodemailer is unavailable:", error.message);
}

const { createClient } = require("@supabase/supabase-js");

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = path.join(__dirname, "data");
const BOOKINGS_FILE = path.join(DATA_DIR, "bookings.json");
const BOOKING_ACCESS_TOKEN =
  process.env.BOOKING_ACCESS_TOKEN || "YOUR_BOOKING_ACCESS_TOKEN";
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID;
const FIREBASE_CLIENT_EMAIL = process.env.FIREBASE_CLIENT_EMAIL;
const FIREBASE_PRIVATE_KEY = process.env.FIREBASE_PRIVATE_KEY;
const FIREBASE_COLLECTION_NAME =
  process.env.FIREBASE_COLLECTION_NAME || "bookings";
const WHATSAPP_ACCESS_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN;
const WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID;
const WHATSAPP_NOTIFICATION_NUMBER = process.env.WHATSAPP_NOTIFICATION_NUMBER;
const WHATSAPP_API_VERSION = process.env.WHATSAPP_API_VERSION || "v22.0";
const NOTIFICATION_EMAIL =
  process.env.NOTIFICATION_EMAIL || "mounika98.attinarapu@gmail.com";
const supabase =
  SUPABASE_URL && SUPABASE_KEY ? createClient(SUPABASE_URL, SUPABASE_KEY) : null;
const firestore = createFirestoreClient();

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp"
};

function loadEnvFile() {
  const envPath = path.join(__dirname, ".env");

  if (!fs.existsSync(envPath)) {
    return;
  }

  try {
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) {
        continue;
      }

      const separatorIndex = trimmed.indexOf("=");
      if (separatorIndex === -1) {
        continue;
      }

      const key = trimmed.slice(0, separatorIndex).trim();
      const value = trimmed
        .slice(separatorIndex + 1)
        .trim()
        .replace(/^['"]|['"]$/g, "");

      if (key && !Object.prototype.hasOwnProperty.call(process.env, key)) {
        process.env[key] = value;
      }
    }
  } catch (error) {
    console.warn("Failed to load .env file:", error.message);
  }
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8"
  });
  response.end(JSON.stringify(payload));
}

function sendRedirect(response, location) {
  response.writeHead(302, { Location: location });
  response.end();
}

function createFirestoreClient() {
  if (!FIREBASE_PROJECT_ID || !FIREBASE_CLIENT_EMAIL || !FIREBASE_PRIVATE_KEY) {
    return null;
  }

  try {
    const app =
      getApps()[0] ||
      initializeApp({
        credential: cert({
          projectId: FIREBASE_PROJECT_ID,
          clientEmail: FIREBASE_CLIENT_EMAIL,
          privateKey: FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n")
        })
      });

    return getFirestore(app);
  } catch (error) {
    console.error("Firebase initialization error:", error.message);
    return null;
  }
}

function ensureDataStore() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (!fs.existsSync(BOOKINGS_FILE)) {
    fs.writeFileSync(BOOKINGS_FILE, "[]", "utf8");
  }
}

function readBookingsFromDisk() {
  ensureDataStore();

  try {
    const raw = fs.readFileSync(BOOKINGS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error("Failed to read bookings.json:", error.message);
    return [];
  }
}

function writeBookingsToDisk(bookings) {
  ensureDataStore();

  try {
    fs.writeFileSync(BOOKINGS_FILE, JSON.stringify(bookings, null, 2), "utf8");
  } catch (error) {
    console.error("Failed to write bookings.json:", error.message);
  }
}

async function readBookings() {
  if (firestore) {
    try {
      const snapshot = await firestore
        .collection(FIREBASE_COLLECTION_NAME)
        .orderBy("createdAt", "desc")
        .get();

      return snapshot.docs.map((document) => document.data());
    } catch (error) {
      console.error("Firebase read error:", error.message);
    }
  }

  if (supabase) {
    const { data, error } = await supabase
      .from("bookings")
      .select("*")
      .order("createdAt", { ascending: false });

    if (!error) {
      return Array.isArray(data) ? data : [];
    }

    console.error("Supabase read error:", error.message);
  }

  return readBookingsFromDisk().sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
  );
}

async function persistBooking(booking) {
  const localBookings = readBookingsFromDisk();
  localBookings.push(booking);
  writeBookingsToDisk(localBookings);

  if (firestore) {
    try {
      await firestore
        .collection(FIREBASE_COLLECTION_NAME)
        .doc(booking.id)
        .set(booking);
    } catch (error) {
      console.error("Firebase insert error:", error.message);
    }
  }

  if (supabase) {
    const { error } = await supabase.from("bookings").insert([booking]);
    if (error) {
      console.error("Supabase insert error:", error.message);
    }
  }

  return booking;
}

function parseBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";

    request.on("data", (chunk) => {
      body += chunk.toString();

      if (body.length > 1_000_000) {
        reject(new Error("Request body too large"));
        request.destroy();
      }
    });

    request.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }

      try {
        const contentType = request.headers["content-type"] || "";

        if (contentType.includes("application/json")) {
          resolve(JSON.parse(body));
          return;
        }

        if (contentType.includes("application/x-www-form-urlencoded")) {
          const params = new URLSearchParams(body);
          resolve(Object.fromEntries(params.entries()));
          return;
        }

        resolve(JSON.parse(body));
      } catch (error) {
        reject(new Error("Invalid request payload"));
      }
    });

    request.on("error", reject);
  });
}

function validateBooking(payload) {
  const booking = {
    name: String(payload.name || "").trim(),
    phone: String(payload.phone || "").trim(),
    email: String(payload.email || "").trim(),
    concern: String(payload.concern || "").trim(),
    preferredDate: String(payload.preferredDate || "").trim(),
    consultationMode: String(payload.consultationMode || "").trim(),
    message: String(payload.message || "").trim()
  };

  if (!booking.name || !booking.phone || !booking.concern) {
    return {
      ok: false,
      message: "Name, phone number, and health concern are required."
    };
  }

  return {
    ok: true,
    booking
  };
}

function createEmailTransporter() {
  if (!nodemailer) {
    throw new Error("Email credentials are not configured.");
  }

  return nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS
    }
  });
}

function formatBookingNotificationMessage(booking) {
  const submittedAt = new Date(booking.createdAt).toLocaleString();

  return [
    "New Heal Ora booking request",
    "",
    `Name: ${booking.name || "Not provided"}`,
    `Phone: ${booking.phone || "Not provided"}`,
    `Email: ${booking.email || "Not provided"}`,
    `Health Concern: ${booking.concern || "Not provided"}`,
    `Consultation Mode: ${booking.consultationMode || "Not provided"}`,
    `Preferred Date: ${booking.preferredDate || "Not provided"}`,
    `Additional Message: ${booking.message || "Not provided"}`,
    `Submitted: ${submittedAt}`
  ].join("\n");
}

function normalizeWhatsappPhoneNumber(value) {
  return String(value || "").replace(/[^\d]/g, "");
}

async function sendWhatsappNotification(booking) {
  if (
    !WHATSAPP_ACCESS_TOKEN ||
    !WHATSAPP_PHONE_NUMBER_ID ||
    !WHATSAPP_NOTIFICATION_NUMBER
  ) {
    return;
  }

  const recipient = normalizeWhatsappPhoneNumber(WHATSAPP_NOTIFICATION_NUMBER);
  if (!recipient) {
    return;
  }

  const response = await fetch(
    `https://graph.facebook.com/${WHATSAPP_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: recipient,
        type: "text",
        text: {
          preview_url: false,
          body: formatBookingNotificationMessage(booking)
        }
      })
    }
  );

  if (!response.ok) {
    let details = "";

    try {
      details = await response.text();
    } catch (error) {
      details = "";
    }

    throw new Error(
      `WhatsApp API returned ${response.status}${details ? `: ${details}` : ""}`
    );
  }
}

async function sendEmailNotification(booking) {
  if (!nodemailer) {
    return;
  }

  try {
    const transporter = createEmailTransporter();
    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: NOTIFICATION_EMAIL,
      subject: "New Booking Request - Heal Ora Clinic",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #c7922f;">New Booking Request</h2>
          <p><strong>First consultation free for new clients</strong></p>
          <div style="background: #f8f9fa; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h3>Booking Details</h3>
            <table style="width: 100%; border-collapse: collapse;">
              <tr><td style="padding: 8px 0; border-bottom: 1px solid #ddd;"><strong>Name:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #ddd;">${booking.name || "Not provided"}</td></tr>
              <tr><td style="padding: 8px 0; border-bottom: 1px solid #ddd;"><strong>Phone:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #ddd;">${booking.phone || "Not provided"}</td></tr>
              <tr><td style="padding: 8px 0; border-bottom: 1px solid #ddd;"><strong>Email:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #ddd;">${booking.email || "Not provided"}</td></tr>
              <tr><td style="padding: 8px 0; border-bottom: 1px solid #ddd;"><strong>Health Concern:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #ddd;">${booking.concern || "Not provided"}</td></tr>
              <tr><td style="padding: 8px 0; border-bottom: 1px solid #ddd;"><strong>Consultation Mode:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #ddd;">${booking.consultationMode || "Not provided"}</td></tr>
              <tr><td style="padding: 8px 0; border-bottom: 1px solid #ddd;"><strong>Preferred Date:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #ddd;">${booking.preferredDate || "Not provided"}</td></tr>
              <tr><td style="padding: 8px 0; border-bottom: 1px solid #ddd;"><strong>Additional Message:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #ddd;">${booking.message || "Not provided"}</td></tr>
              <tr><td style="padding: 8px 0; border-bottom: 1px solid #ddd;"><strong>Submitted:</strong></td><td style="padding: 8px 0; border-bottom: 1px solid #ddd;">${new Date(booking.createdAt).toLocaleString()}</td></tr>
            </table>
          </div>
        </div>
      `
    });
  } catch (error) {
    console.error("Failed to send booking notification email:", error.message);
  }
}

async function sendBookingNotification(booking) {
  try {
    await sendWhatsappNotification(booking);
  } catch (error) {
    console.error("Failed to send booking notification on WhatsApp:", error.message);
  }

  await sendEmailNotification(booking);
}

async function createBookingRecord(payload) {
  const result = validateBooking(payload);
  if (!result.ok) {
    return result;
  }

  const booking = {
    id: Date.now().toString(),
    createdAt: new Date().toISOString(),
    ...result.booking
  };

  await persistBooking(booking);
  await sendBookingNotification(booking);

  return {
    ok: true,
    booking
  };
}

function serveFile(requestPath, response) {
  let safePath = requestPath === "/" ? "/index.html" : requestPath;

  if (!path.extname(safePath) && safePath !== "/") {
    safePath += ".html";
  }

  const normalized = path.normalize(safePath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(PUBLIC_DIR, normalized);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendJson(response, 403, { message: "Forbidden" });
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      if (error.code === "ENOENT") {
        sendJson(response, 404, { message: "Not found" });
        return;
      }

      sendJson(response, 500, { message: "Server error" });
      return;
    }

    response.writeHead(200, {
      "Content-Type":
        MIME_TYPES[path.extname(filePath).toLowerCase()] ||
        "application/octet-stream"
    });
    response.end(content);
  });
}

ensureDataStore();
warnOnMissingNotificationConfig();

const server = http.createServer(async (request, response) => {
  const requestUrl = new URL(request.url, `http://${request.headers.host}`);
  const bookingSubmissionPaths = new Set([
    "/",
    "/booking",
    "/index.html",
    "/api/bookings"
  ]);

  if (request.method === "OPTIONS") {
    response.writeHead(204, {
      Allow: "GET, POST, OPTIONS"
    });
    response.end();
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/booking") {
    sendRedirect(response, "/#booking");
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/api/health") {
    sendJson(response, 200, {
      status: "ok",
      site: "Heal Ora Homoeopathy Clinic"
    });
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/api/bookings") {
    const token =
      requestUrl.searchParams.get("token") || request.headers["x-booking-token"];

    if (token !== BOOKING_ACCESS_TOKEN) {
      sendJson(response, 403, {
        message: "Forbidden: invalid access token"
      });
      return;
    }

    const bookings = await readBookings();
    sendJson(response, 200, { count: bookings.length, bookings });
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/bookings") {
    const token = requestUrl.searchParams.get("token");

    if (token !== BOOKING_ACCESS_TOKEN) {
      sendJson(response, 403, {
        message: "Forbidden: invalid access token"
      });
      return;
    }

    serveFile("/bookings.html", response);
    return;
  }

  if (request.method === "POST" && bookingSubmissionPaths.has(requestUrl.pathname)) {
    try {
      const payload = await parseBody(request);

      if (
        requestUrl.pathname !== "/api/bookings" &&
        payload["form-name"] &&
        payload["form-name"] !== "booking-request"
      ) {
        sendJson(response, 400, { message: "Unknown form submission." });
        return;
      }

      const result = await createBookingRecord(payload);
      if (!result.ok) {
        sendJson(response, 400, { message: result.message });
        return;
      }

      sendJson(response, 201, {
        message: "Booking submitted successfully.",
        booking: result.booking
      });
    } catch (error) {
      sendJson(response, 400, { message: error.message });
    }

    return;
  }

  if (request.method === "GET") {
    serveFile(requestUrl.pathname, response);
    return;
  }

  sendJson(response, 405, { message: "Method not allowed" });
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(
      `Port ${PORT} is already in use. Close the existing server or run with a different port, for example: $env:PORT=3001; node server.js`
    );
    process.exit(1);
  }

  console.error("Server failed to start:", error.message);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Heal Ora running at http://localhost:${PORT}`);
});

function warnOnMissingNotificationConfig() {
  const missingWhatsappConfig = [
    ["WHATSAPP_ACCESS_TOKEN", WHATSAPP_ACCESS_TOKEN],
    ["WHATSAPP_PHONE_NUMBER_ID", WHATSAPP_PHONE_NUMBER_ID],
    ["WHATSAPP_NOTIFICATION_NUMBER", WHATSAPP_NOTIFICATION_NUMBER]
  ]
    .filter(([, value]) => !value)
    .map(([key]) => key);

  if (missingWhatsappConfig.length) {
    console.warn(
      `WhatsApp notifications are disabled. Missing: ${missingWhatsappConfig.join(", ")}`
    );
  }

  if (!nodemailer) {
    console.warn("Email notifications are disabled. Missing or placeholder email credentials.");
  }
}
