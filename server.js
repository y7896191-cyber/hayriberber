require("dotenv").config();

const path = require("path");
const crypto = require("crypto");
const express = require("express");
const rateLimit = require("express-rate-limit");
const { createClient } = require("@supabase/supabase-js");
const { notifyNewAppointment } = require("./notifier");

const app = express();
app.set("trust proxy", 1);
app.use(express.json());

if (!process.env.VERCEL) {
    const publicDirectory = path.join(__dirname, "public");
    app.use(express.static(publicDirectory));
    app.get("/admin", (req, res) => {
        res.sendFile(path.join(publicDirectory, "admin.html"));
    });
}

const appointmentLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 3,
    message: { error: "Çok fazla deneme yaptınız. Lütfen bir dakika bekleyin." },
    standardHeaders: true,
    legacyHeaders: false
});

const loginLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 10,
    message: { error: "Çok fazla giriş denemesi. 10 dakika bekleyin." },
    standardHeaders: true,
    legacyHeaders: false
});

app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
});

let supabase;
function getSupabase() {
    if (supabase) return supabase;

    const url = process.env.SUPABASE_URL;
    const secretKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !secretKey) {
        const error = new Error("SUPABASE_URL and a Supabase secret key must be configured.");
        error.status = 503;
        throw error;
    }

    supabase = createClient(url, secretKey, {
        auth: { persistSession: false, autoRefreshToken: false }
    });
    return supabase;
}

function sendApiError(res, label, error, publicMessage) {
    console.error(label, error.message || error);
    res.status(error.status || 500).json({
        error: error.status === 503 ? "Sunucu veritabanı ayarları eksik." : publicMessage
    });
}

function getIstanbulToday() {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Istanbul",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
}

function isValidDate(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(`${date}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function createAdminToken() {
    const expiresAt = Date.now() + 8 * 60 * 60 * 1000;
    const signature = crypto
        .createHmac("sha256", process.env.ADMIN_SESSION_SECRET)
        .update(String(expiresAt))
        .digest("hex");
    return `${expiresAt}.${signature}`;
}

function isValidAdminToken(token) {
    const [expiresAt, signature, extra] = String(token || "").split(".");
    if (extra || !/^\d+$/.test(expiresAt || "") || !/^[a-f0-9]{64}$/.test(signature || "")) {
        return false;
    }
    if (Number(expiresAt) <= Date.now()) return false;

    const secret = process.env.ADMIN_SESSION_SECRET;
    if (!secret) return false;

    const expected = crypto
        .createHmac("sha256", secret)
        .update(expiresAt)
        .digest();
    const provided = Buffer.from(signature, "hex");
    return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}

function requireAdminConfiguration(res) {
    if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD || !process.env.ADMIN_SESSION_SECRET) {
        res.status(503).json({ error: "Yönetici giriş ayarları sunucuda tanımlı değil." });
        return false;
    }
    return true;
}

app.get("/api/services", async (req, res) => {
    try {
        const { data, error } = await getSupabase()
            .from("services")
            .select("id, name, price")
            .order("id");
        if (error) throw error;
        res.json(data.map(service => ({
            Id: service.id,
            Name: service.name,
            Price: service.price
        })));
    } catch (error) {
        sendApiError(res, "Hizmet listesi hatası:", error, "Hizmetler yüklenemedi.");
    }
});

app.get("/api/public-config", (req, res) => {
    const url = process.env.SUPABASE_URL;
    const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !publishableKey) {
        return res.status(503).json({ error: "E-posta giris ayarlari sunucuda tanimli degil." });
    }

    res.setHeader("Cache-Control", "no-store");
    res.json({ url, publishableKey });
});

app.get("/api/appointments/occupied-times", async (req, res) => {
    const { date } = req.query;
    if (typeof date !== "string" || !isValidDate(date)) {
        return res.status(400).json({ error: "Lütfen geçerli bir tarih seçiniz." });
    }

    try {
        const { data, error } = await getSupabase()
            .from("appointments")
            .select("appointment_time")
            .eq("appointment_date", date)
            .in("status", ["Beklemede", "Onaylandı"]);
        if (error) throw error;
        res.json(data.map(appointment => appointment.appointment_time));
    } catch (error) {
        sendApiError(res, "Dolu saatler yüklenemedi:", error, "Dolu saatler yüklenemedi.");
    }
});

async function requireUser(req, res, next) {
    const authorization = req.headers.authorization || "";
    const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) {
        return res.status(401).json({ error: "Randevu almak icin e-posta ile giris yapin." });
    }

    try {
        const { data, error } = await getSupabase().auth.getUser(accessToken);
        if (error) {
            if (error.status === 401 || error.status === 403) {
                return res.status(401).json({ error: "Oturumunuz sona ermis. Lutfen tekrar giris yapin." });
            }
            return sendApiError(res, "Kullanici oturumu dogrulanamadi:", error, "Oturum dogrulanamadi.");
        }
        if (!data.user) {
            return res.status(401).json({ error: "Oturumunuz sona ermis. Lutfen tekrar giris yapin." });
        }

        req.authUser = data.user;
        next();
    } catch (error) {
        sendApiError(res, "Kullanici oturumu dogrulanamadi:", error, "Oturum dogrulanamadi.");
    }
}

app.post("/api/appointments", appointmentLimiter, requireUser, async (req, res) => {
    const { name, phone, service, date, time } = req.body || {};
    if (![name, phone, service, date, time].every(value => typeof value === "string" && value.trim())) {
        return res.status(400).json({ error: "Tüm alanları doldurun." });
    }
    if (name.length > 100 || phone.length > 20) {
        return res.status(400).json({ error: "Girdiğiniz bilgiler çok uzun." });
    }

    const digits = (phone.match(/\d/g) || []).length;
    if (!/^[\d\s()+-]+$/.test(phone) || digits < 10 || digits > 15) {
        return res.status(400).json({ error: "Lütfen geçerli bir telefon numarası girin. Örnek: 0555 123 45 67" });
    }
    if (!isValidDate(date)) {
        return res.status(400).json({ error: "Geçersiz tarih." });
    }
    if (!/^([01]\d|2[0-3]):(00|30)$/.test(time)) {
        return res.status(400).json({ error: "Geçersiz saat seçimi." });
    }
    if (date < getIstanbulToday()) {
        return res.status(400).json({ error: "Geçmiş bir tarihe randevu alamazsınız." });
    }
    if (new Date(`${date}T00:00:00.000Z`).getUTCDay() === 0) {
        return res.status(400).json({ error: "Pazar günleri kapalıyız. Lütfen başka bir gün seçin." });
    }

    try {
        const client = getSupabase();
        const { data: selectedService, error: serviceError } = await client
            .from("services")
            .select("id, name, price")
            .eq("name", service)
            .maybeSingle();
        if (serviceError) throw serviceError;
        if (!selectedService) {
            return res.status(400).json({ error: "Geçersiz hizmet seçimi." });
        }

        const { error: insertError } = await client
            .from("appointments")
            .insert({
                full_name: name.trim(),
                phone: phone.trim(),
                user_id: req.authUser.id,
                customer_email: req.authUser.email,
                service_id: selectedService.id,
                appointment_date: date,
                appointment_time: time
            });
        if (insertError?.code === "23505") {
            return res.status(409).json({ error: "Bu saat için zaten bir randevu var. Lütfen başka bir saat seçin." });
        }
        if (insertError) throw insertError;

        notifyNewAppointment({
            name: name.trim(),
            phone: phone.trim(),
            service: selectedService.name,
            price: selectedService.price,
            date,
            time
        }).catch(error => console.error("Bildirim hatası:", error.message));

        res.json({ success: true, message: "Randevu talebiniz oluşturuldu!" });
    } catch (error) {
        sendApiError(res, "Randevu kayıt hatası:", error, "Randevu kaydedilemedi. Lütfen tekrar deneyin.");
    }
});

app.post("/api/admin/login", loginLimiter, (req, res) => {
    if (!requireAdminConfiguration(res)) return;
    const { username, password } = req.body || {};

    if (username === process.env.ADMIN_USERNAME && password === process.env.ADMIN_PASSWORD) {
        return res.json({ success: true, token: createAdminToken() });
    }
    res.status(401).json({ success: false, error: "Giriş bilgileri hatalı." });
});

app.use("/api/admin", (req, res, next) => {
    if (req.path === "/login") return next();
    if (!requireAdminConfiguration(res)) return;

    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!isValidAdminToken(token)) {
        return res.status(401).json({ error: "Oturum süresi doldu. Lütfen tekrar giriş yapın." });
    }
    next();
});

app.get("/api/admin/appointments", async (req, res) => {
    try {
        const { data, error } = await getSupabase()
            .from("appointments")
            .select("id, full_name, phone, appointment_date, appointment_time, status, created_at, services(name, price)")
            .order("appointment_date", { ascending: false })
            .order("appointment_time", { ascending: true });
        if (error) throw error;

        res.json(data.map(appointment => ({
            Id: appointment.id,
            FullName: appointment.full_name,
            Phone: appointment.phone,
            AppointmentDate: appointment.appointment_date,
            AppointmentTime: appointment.appointment_time,
            Status: appointment.status,
            CreatedAt: appointment.created_at,
            ServiceName: appointment.services.name,
            Price: appointment.services.price
        })));
    } catch (error) {
        sendApiError(res, "Admin randevu listesi hatası:", error, "Randevular yüklenemedi.");
    }
});

app.put("/api/admin/appointments/:id/status", async (req, res) => {
    const status = req.body && req.body.status;
    if (!/^\d+$/.test(req.params.id)) {
        return res.status(400).json({ error: "Geçersiz işlem." });
    }
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1 || !["Beklemede", "Onaylandı", "İptal"].includes(status)) {
        return res.status(400).json({ error: "Geçersiz işlem." });
    }

    try {
        const { data, error } = await getSupabase()
            .from("appointments")
            .update({ status })
            .eq("id", id)
            .select("id");
        if (error?.code === "23505") {
            return res.status(409).json({ error: "Bu saat için zaten bir randevu var." });
        }
        if (error) throw error;
        if (!data.length) return res.status(404).json({ error: "Randevu bulunamadı." });
        res.json({ success: true });
    } catch (error) {
        sendApiError(res, "Durum güncelleme hatası:", error, "Güncelleme başarısız.");
    }
});

app.delete("/api/admin/appointments/:id", async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) {
        return res.status(400).json({ error: "Geçersiz randevu." });
    }
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
        return res.status(400).json({ error: "Geçersiz randevu." });
    }

    try {
        const { data, error } = await getSupabase()
            .from("appointments")
            .delete()
            .eq("id", id)
            .select("id");
        if (error) throw error;
        if (!data.length) return res.status(404).json({ error: "Randevu bulunamadı." });
        res.json({ success: true });
    } catch (error) {
        sendApiError(res, "Randevu silme hatası:", error, "Silme başarısız.");
    }
});

app.post("/api/admin/logout", (req, res) => {
    res.json({ success: true });
});

if (!process.env.VERCEL && require.main === module) {
    const port = process.env.PORT || 3000;
    app.listen(port, () => {
        console.log(`Site ${port} portunda çalışıyor`);
    });
}

module.exports = app;
