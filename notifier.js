// ============================================
// BİLDİRİM SERVİSİ
// Admin'e ücretsiz anlık bildirim (ntfy / Telegram)
// Müşteriye gerçek SMS istenirse Netgsm anahtarı eklenerek aktif olur.
//
// .env dosyasına eklenecek örnek:
//   ADMIN_PHONE=905551234567
//   NTFY_TOPIC=berber-randevu-gizli-konugu
//   TELEGRAM_BOT_TOKEN=
//   TELEGRAM_CHAT_ID=
//   NETGSM_USER=        (boş bırakılırsa SMS gönderilmez)
//   NETGSM_PASSWORD=
//   NETGSM_TITLE=HAYRIBERBER
// ============================================

const ADMIN_PHONE = process.env.ADMIN_PHONE || "";   // admin telefonu (905XXXXXXXXX)
const NTFY_TOPIC = process.env.NTFY_TOPIC || "";   // ntfy.sh gizli konu adı
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || "";
const NETGSM_USER = process.env.NETGSM_USER || "";
const NETGSM_PASSWORD = process.env.NETGSM_PASSWORD || "";
const NETGSM_TITLE = process.env.NETGSM_TITLE || "HAYRIBERBER";

// --- ntfy.sh push bildirimi (tamamen ücretsiz, sınırsız) ---
async function sendNtfy(title, message) {
    if (!NTFY_TOPIC) return false;
    try {
        const res = await fetch(`https://ntfy.sh/${NTFY_TOPIC}`, {
            method: "POST",
            body: message,
            headers: { "Title": title, "Priority": "high" }
        });
        return res.ok;
    } catch (err) {
        console.error("ntfy hatası:", err.message);
        return false;
    }
}

// --- Telegram bot mesajı (ücretsiz) ---
async function sendTelegram(message) {
    if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return false;
    try {
        const res = await fetch(
            `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: message })
            }
        );
        return res.ok;
    } catch (err) {
        console.error("Telegram hatası:", err.message);
        return false;
    }
}

// --- Netgsm SMS (gerçek SMS, SMS başına ücretli ~0,10-0,20 TL) ---
async function sendNetgsmSms(phone, message) {
    if (!NETGSM_USER || !NETGSM_PASSWORD) return false;

    // Başlıksız/numerik gönderim XML
    const xml =
        `<mainbody>
            <header>
                <usercode>${NETGSM_USER}</usercode>
                <password>${NETGSM_PASSWORD}</password>
                <type>1:n</type>
                <msgheader>${NETGSM_TITLE}</msgheader>
            </header>
            <body>
                <mp>
                    <mes><![CDATA[${message}]]></mes>
                    <no>${phone}</no>
                </mp>
            </body>
        </mainbody>`;

    try {
        const res = await fetch("https://api.netgsm.com.tr/xmlbulkserializepost/v2", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: "xml=" + encodeURIComponent(xml)
        });
        const text = await res.text();
        if (!text.startsWith("00")) {
            console.error("Netgsm SMS gönderilemedi, yanıtı:", text);
            return false;
        }
        return true;
    } catch (err) {
        console.error("Netgsm hatası:", err.message);
        return false;
    }
}

// Telefon numarasını 905XXXXXXXXX formatına çevir
function normalizePhone(phone) {
    const digits = (phone.match(/\d/g) || []).join("");
    if (digits.startsWith("90") && digits.length === 12) return digits;
    if (digits.startsWith("0") && digits.length === 11) return "9" + digits;
    if (digits.length === 10) return "90" + digits;
    return digits;
}

// Yeni randevu bildirimi — admin'e her zaman, müşteriye SMS anahtarı varsa
async function notifyNewAppointment({ name, phone, service, date, time, price }) {
    const msg =
        `🟣 YENİ RANDEVU\n` +
        `👤 ${name}\n` +
        `📞 ${phone}\n` +
        `✂️ ${service}${price ? " (" + Number(price).toLocaleString("tr-TR") + " ₺)" : ""}\n` +
        `📅 ${date} — ⏰ ${time}`;

    // Admin bildirimleri (ücretsiz)
    const results = await Promise.all([
        sendNtfy("Hayri Berber — Yeni Randevu", msg),
        sendTelegram(msg)
    ]);

    // Müşteriye gerçek SMS (Netgsm anahtarı varsa)
    let customerSms = false;
    if (NETGSM_USER && NETGSM_PASSWORD && phone) {
        customerSms = await sendNetgsmSms(
            normalizePhone(phone),
            `Hayri Berber: ${date} ${time} randevunuz alindi. Bizi tercih ettiginiz icin tesekkurler.`
        );
    }

    // Admin telefonuna SMS de git (Netgsm varsa)
    let adminSms = false;
    if (NETGSM_USER && NETGSM_PASSWORD && ADMIN_PHONE) {
        adminSms = await sendNetgsmSms(
            normalizePhone(ADMIN_PHONE),
            `Yeni randevu: ${name} - ${date} ${time}`
        );
    }

    console.log("Bildirim sonucu → ntfy:", results[0], "| telegram:", results[1],
        "| müşteri SMS:", customerSms, "| admin SMS:", adminSms);
}

module.exports = { notifyNewAppointment, normalizePhone };
