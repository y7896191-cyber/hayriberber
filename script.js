
const form = document.getElementById("appointmentForm");
const authModal = document.getElementById("authModal");
const authTrigger = document.getElementById("authTrigger");
const authForm = document.getElementById("authForm");
let supabaseClient;
let currentAuthSession = null;
let authMode = "login";

async function initializeAuth() {
    const response = await fetch("/api/public-config");
    const config = await response.json();
    if (!response.ok) {
        throw new Error(config.error || "E-posta giriş ayarları yüklenemedi.");
    }
    if (!window.supabase || typeof window.supabase.createClient !== "function") {
        throw new Error("Supabase istemcisi yüklenemedi.");
    }

    supabaseClient = window.supabase.createClient(config.url, config.publishableKey);
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    updateAuthState(data.session);
    supabaseClient.auth.onAuthStateChange((_event, session) => updateAuthState(session));
}

const authReady = initializeAuth();
authReady.catch(error => console.error("Supabase authentication initialization failed:", error.message));

function updateAuthState(session) {
    currentAuthSession = session;
    authTrigger.textContent = session ? "Hesabım" : "Giriş / Kayıt";
    document.getElementById("bookingAuthNotice").hidden = Boolean(session);
    document.getElementById("authTabs").hidden = Boolean(session);
    authForm.hidden = Boolean(session);
    document.getElementById("authSignedIn").hidden = !session;
    document.getElementById("authUserEmail").textContent = session ? session.user.email || "" : "";
}

function setAuthMode(mode) {
    authMode = mode;
    const isSignup = mode === "signup";
    document.querySelectorAll("[data-auth-mode]").forEach(button => {
        button.classList.toggle("active", button.dataset.authMode === mode);
    });
    document.getElementById("authModalTitle").textContent = isSignup
        ? "Yeni hesap oluşturun"
        : "Hesabınıza giriş yapın";
    document.getElementById("authSubmit").textContent = isSignup ? "Kayıt Ol" : "Giriş Yap";
    document.getElementById("authPasswordConfirmGroup").hidden = !isSignup;
    document.getElementById("authPasswordConfirm").required = isSignup;
    document.getElementById("authPassword").autocomplete = isSignup ? "new-password" : "current-password";
    document.getElementById("authMessage").textContent = "";
    document.getElementById("authMessage").className = "auth-message";
}

async function openAuthModal() {
    authModal.classList.add("active");
    authModal.setAttribute("aria-hidden", "false");
    document.getElementById("authEmail").focus();
    try {
        await authReady;
        if (!currentAuthSession) setAuthMode("login");
    } catch (error) {
        document.getElementById("authMessage").textContent = error.message;
        document.getElementById("authMessage").classList.add("error");
    }
}

function closeAuthModal() {
    authModal.classList.remove("active");
    authModal.setAttribute("aria-hidden", "true");
}

// ---------- TELEFON NUMARASI KOPYALAMA ----------
// Masaüstünde tel: linki "uygulama aç" diyalogu çıkarır; bunun yerine
// numarayı panoya kopyalayıp şık bir toast gösteriyoruz.
document.addEventListener("click", async function(e) {
    const telLink = e.target.closest('a[href^="tel:"]');
    if (!telLink) return;

    e.preventDefault();

    const tel = telLink.getAttribute("href").replace("tel:", "");

    // +905459712800 → 0545 971 28 00 (okunaklı format)
    let pretty = tel.replace(/^\+90/, "0");
    if (/^0\d{10}$/.test(pretty)) {
        pretty = pretty.replace(/^(\d{4})(\d{3})(\d{2})(\d{2})$/, "$1 $2 $3 $4");
    }

    try {
        await navigator.clipboard.writeText(tel);
        showToast("Numara kopyalandı: " + pretty + " — aramak için yapıştırın.");
    } catch {
        // Panoya erişilemediyse (eski tarayıcı / http) native davranışa bırak
        window.location.href = "tel:" + tel;
    }
});

// ---------- TASARIMA UYGUN BİLDİRİM SİSTEMİ ----------
// Tarayıcının kötü görünümlü alert() yerine site temasına uygun toast
function showToast(message, type = "info") {
    // Varsa eski toast'ı temizle
    const existing = document.getElementById("siteToast");
    if (existing) existing.remove();

    const toast = document.createElement("div");
    toast.id = "siteToast";
    toast.className = "site-toast " + type;

    const icon = type === "error"
        ? '<i class="fa-solid fa-circle-exclamation"></i>'
        : '<i class="fa-solid fa-circle-info"></i>';

    toast.innerHTML = icon + '<span>' + message + '</span>';
    document.body.appendChild(toast);

    // Giriş animasyonu için tetikle
    requestAnimationFrame(() => toast.classList.add("show"));

    setTimeout(() => {
        toast.classList.remove("show");
        setTimeout(() => toast.remove(), 350);
    }, 3500);
}

const today = new Date();
const localToday = new Date(
    today.getTime() - today.getTimezoneOffset() * 60000
).toISOString().split("T")[0];

document.getElementById("date").min = localToday;
// ÖZEL TÜRKÇE TAKVİM

flatpickr("#date", {
    locale: "tr",
    dateFormat: "Y-m-d",
    altInput: true,
    altFormat: "d.m.Y",
    minDate: "today",
    disable: [
        function(date) {
            // Pazar günleri kapalı
            return date.getDay() === 0;
        }
    ],
    disableMobile: true,
    allowInput: false,
    animate: true,

    onReady: function(selectedDates, dateStr, instance) {
        instance.altInput.placeholder = "Randevu Tarihi Seçiniz";
    }
});


// SAAT SEÇİM SİSTEMİ

const timeInput = document.getElementById("time");
const timeSlots = document.getElementById("timeSlots");

const workingHours = [
    "10:00",
    "11:00",
    "12:00",
    "13:00",
    "14:00",
    "15:00",
    "16:00",
    "17:00",
    "18:00",
    "19:00",
    "20:00",
    "21:00",
    "22:00"
];

workingHours.forEach(function(hour) {

    const button = document.createElement("button");

    button.type = "button";
    button.className = "time-slot";
    button.textContent = hour;

    button.addEventListener("click", function() {

        // Önceki seçimi kaldır
        document.querySelectorAll(".time-slot").forEach(function(slot) {
            slot.classList.remove("selected");
        });

 // Yeni saati seç
button.classList.add("selected");

// Seçilen saati kaydet
timeInput.value = hour;

// Ana ekranda seçilen saati göster
selectedTimeText.textContent = hour;

// Saat penceresini kapat
timeModal.style.display = "none";

    });

    timeSlots.appendChild(button);

});


const submitBtn = form.querySelector("button[type=submit]");

// BAŞARI MODALI
const modal = document.getElementById("successModal");
const closeModal = document.getElementById("closeModal");

function openSuccessModal() {
    modal.classList.add("active");
}

function hideSuccessModal() {
    modal.classList.remove("active");

    form.reset();
    document.getElementById("date").min = localToday;
}

// Form gönderme işlemi
form.addEventListener("submit", async function(event) {

    event.preventDefault();

    const name = document.getElementById("name").value.trim();
    const phone = document.getElementById("phone").value.trim();
    const service = document.getElementById("service").value;
    const date = document.getElementById("date").value;
    const time = document.getElementById("time").value;
    // Form sıfırlandığında saat seçimini temizle
form.addEventListener("reset", function() {

    timeSlots.querySelectorAll(".time-slot").forEach(function(slot) {
        slot.classList.remove("selected");
    });

});

    if (date < localToday) {
        showToast("Geçmiş bir tarihe randevu alamazsınız.", "error");
        return;
    }
    if (!time) {
        showToast("Lütfen bir randevu saati seçiniz.", "error");
        return;
    }

    // Butonu yükleniyor durumuna al
    const originalText = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = "Gönderiliyor...";

    try {

        await authReady;
        const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
        if (sessionError) throw sessionError;
        if (!sessionData.session) {
            showToast("Randevu almak için önce giriş yapın.", "error");
            setAuthMode("login");
            openAuthModal();
            return;
        }

        const response = await fetch("/api/appointments", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": "Bearer " + sessionData.session.access_token
            },
            body: JSON.stringify({
                name,
                phone,
                service,
                date,
                time
            })
        });

        const data = await response.json();

        if (response.ok) {

            // API başarılıysa özel modalı aç
            openSuccessModal();

        } else {

            showToast(data.error || "Bir hata oluştu. Lütfen tekrar deneyin.", "error");

        }

    } catch (err) {

        showToast("Sunucuya ulaşılamadı. Lütfen daha sonra tekrar deneyin.", "error");

    } finally {

        submitBtn.disabled = false;
        submitBtn.innerHTML = originalText;

    }

});

// Tamam butonuna basınca modalı kapat
closeModal.addEventListener("click", hideSuccessModal);

// Modal dışına tıklayınca kapat
modal.addEventListener("click", function(event) {

    if (event.target === modal) {
        hideSuccessModal();
    }

});

// ESC tuşuyla modalı kapat
document.addEventListener("keydown", function(event) {

    if (event.key === "Escape" && modal.classList.contains("active")) {
        hideSuccessModal();
    }

});

// Hizmetleri veritabanından çek, dropdown'a doldur
(async function loadServices() {

    try {

        const response = await fetch("/api/services");

        if (!response.ok) return;

        const services = await response.json();

        const select = document.getElementById("service");

        if (!services.length) return;

        select.innerHTML = '<option value="">Hizmet Seçiniz</option>';

        services.forEach(function(s) {

            const opt = document.createElement("option");

            opt.value = s.Name;
            opt.textContent = s.Name + " — " + s.Price + " TL";

            select.appendChild(opt);

        });

    } catch (e) {

        // Sunucu yoksa sessizce geç

    }

})();

// Mobil menü aç/kapa
const menuToggle = document.getElementById("menuToggle");
const navLinks = document.querySelector(".nav-links");

if (menuToggle && navLinks) {

    menuToggle.addEventListener("click", function() {
        navLinks.classList.toggle("open");
    });

    navLinks.querySelectorAll("a").forEach(function(link) {

        link.addEventListener("click", function() {
            navLinks.classList.remove("open");
        });

    });

}

const openTimeModal = document.getElementById("openTimeModal");
const timeModal = document.getElementById("timeModal");

const selectedTimeText = document.getElementById("selectedTimeText");

// Supabase veritabanindan dolu saatleri getir
async function loadOccupiedTimes() {

    const selectedDate = document.getElementById("date").value;

    if (!selectedDate) {
        showToast("Lütfen önce randevu tarihi seçiniz.", "error");
        return false;
    }

    try {

        const response = await fetch(
            `/api/appointments/occupied-times?date=${encodeURIComponent(selectedDate)}`
        );

        if (!response.ok) {
            throw new Error("Dolu saatler alınamadı.");
        }

        const occupiedTimes = await response.json();

        timeSlots.querySelectorAll(".time-slot").forEach(function(button) {

            const hour = button.textContent.trim();
            const isOccupied = occupiedTimes.includes(hour);

            button.disabled = isOccupied;
            button.classList.toggle("occupied", isOccupied);

            if (isOccupied && timeInput.value === hour) {
                timeInput.value = "";
                selectedTimeText.textContent = "Randevu Saati Seçiniz";
            }

            button.classList.toggle(
                "selected",
                !isOccupied && timeInput.value === hour
            );

        });

        return true;

    } catch (error) {

        console.error("Dolu saatler yüklenemedi:", error);
        showToast("Dolu saatler yüklenirken bir hata oluştu.", "error");
        return false;

    }
}


openTimeModal.addEventListener("click", async function () {

    if (timeModal.style.display === "flex") {
        timeModal.style.display = "none";
        return;
    }

    const loaded = await loadOccupiedTimes();

    if (loaded) {
        timeModal.style.display = "flex";
    }

});

// Pencerenin dışına tıklayınca kapat
timeModal.addEventListener("click", function (event) {
    if (event.target === timeModal) {
        timeModal.style.display = "none";
    }
});

// ESC tuşuyla kapat
document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
        timeModal.style.display = "none";
        closeAuthModal();
    }
});

authTrigger.addEventListener("click", openAuthModal);
document.getElementById("bookingAuthTrigger").addEventListener("click", openAuthModal);
document.getElementById("closeAuthModal").addEventListener("click", closeAuthModal);

authModal.addEventListener("click", event => {
    if (event.target === authModal) closeAuthModal();
});

document.querySelectorAll("[data-auth-mode]").forEach(button => {
    button.addEventListener("click", () => setAuthMode(button.dataset.authMode));
});

authForm.addEventListener("submit", async event => {
    event.preventDefault();
    const submitButton = document.getElementById("authSubmit");
    const message = document.getElementById("authMessage");
    const email = document.getElementById("authEmail").value.trim();
    const password = document.getElementById("authPassword").value;

    if (authMode === "signup" && password !== document.getElementById("authPasswordConfirm").value) {
        message.textContent = "Şifreler eşleşmiyor.";
        message.className = "auth-message error";
        return;
    }

    submitButton.disabled = true;
    message.textContent = "";
    message.className = "auth-message";
    try {
        await authReady;
        const result = authMode === "signup"
            ? await supabaseClient.auth.signUp({
                email,
                password,
                options: { emailRedirectTo: window.location.origin }
            })
            : await supabaseClient.auth.signInWithPassword({ email, password });

        if (result.error) throw result.error;
        if (result.data.session) {
            updateAuthState(result.data.session);
            closeAuthModal();
        } else {
            message.textContent = "Kayıt başarılı. Giriş yapmadan önce e-posta adresinize gönderilen bağlantıyı onaylayın.";
            message.className = "auth-message success";
        }
    } catch (error) {
        message.textContent = error.message || "İşlem tamamlanamadı. Lütfen tekrar deneyin.";
        message.className = "auth-message error";
    } finally {
        submitButton.disabled = false;
    }
});

document.getElementById("authLogout").addEventListener("click", async () => {
    try {
        await authReady;
        const { error } = await supabaseClient.auth.signOut();
        if (error) throw error;
        closeAuthModal();
        showToast("Oturum kapatıldı.");
    } catch (error) {
        document.getElementById("authMessage").textContent = error.message;
        document.getElementById("authMessage").className = "auth-message error";
    }
});

