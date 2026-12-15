(() => {
  const STORAGE_KEY = "rr_cabs_bookings_v1";
  const GMAIL_CFG_KEY = "rr_cabs_gmail_sync_v1";

  const STATUS_LABELS = {
    enquiry: "New Enquiry",
    confirmed: "Confirmed",
    completed: "Completed",
    cancelled: "Cancelled",
  };

  const VEHICLE_PATTERNS = [
    { match: /urbania/i, value: "Force Urbania" },
    { match: /tempo|traveller|traveler|\btt\b|12[- ]?seat|16[- ]?seat/i, value: "Tempo Traveller (12-16)" },
    { match: /hycross/i, value: "Innova Hycross" },
    { match: /crysta|innova/i, value: "Innova Crysta" },
    { match: /ertiga|carens|mpv|suv/i, value: "Maruti Ertiga (SUV)" },
    { match: /dzire|etios|sedan|amaze|standard car/i, value: "Sedan (Dzire / Etios)" },
  ];

  const todayISO = () => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };

  const formatINR = (amount) => {
    if (!amount || Number(amount) <= 0) return "";
    return "₹" + Number(amount).toLocaleString("en-IN");
  };

  const formatDateShort = (iso) => {
    if (!iso) return "TBD";
    const d = new Date(iso + "T00:00:00");
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  };

  const formatTime12 = (t) => {
    if (!t) return "";
    const [hh, mm] = t.split(":");
    const h = Number(hh);
    if (isNaN(h)) return t;
    const ampm = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${mm || "00"} ${ampm}`;
  };

  const cleanPhone = (p) => String(p || "").replace(/[^\d+]/g, "");
  const waDigits = (p) => {
    const digits = String(p || "").replace(/\D/g, "");
    return digits.length === 10 ? "91" + digits : digits;
  };

  const escapeHtml = (str) =>
    String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  function loadBookings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore corrupted storage
    }
    const seed = Array.isArray(window.INITIAL_BOOKINGS) ? window.INITIAL_BOOKINGS : [];
    saveBookings(seed);
    return [...seed];
  }

  function saveBookings(items) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  }

  let bookings = loadBookings();
  let rightTab = "confirmed";
  let sourceTab = "all";
  let topMode = null; // null | "enquiries" | "confirmed"
  let onlyToday = false;

  const splitBoardEl = document.getElementById("splitBoard");
  const paneEnquiriesEl = document.getElementById("paneEnquiries");
  const paneBookingsEl = document.getElementById("paneBookings");
  const enquiriesListEl = document.getElementById("enquiriesList");
  const enquiriesEmptyEl = document.getElementById("enquiriesEmpty");
  const bookingsListEl = document.getElementById("bookingsList");
  const bookingsEmptyEl = document.getElementById("bookingsEmpty");
  const searchEl = document.getElementById("searchInput");
  const toastEl = document.getElementById("toast");

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.add("hidden"), 2500);
  }

  function matchesGlobalFilters(b, today, q, src) {
    if (src !== "all" && b.source !== src) return false;
    if (onlyToday && b.date !== today) return false;
    if (q) {
      const hay = [b.name, b.phone, b.email, b.pickup, b.drop, b.vehicle, b.driver, b.cabNo, b.notes]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function sortByPickup(a, b) {
    const da = a.date || "9999-12-31";
    const db = b.date || "9999-12-31";
    if (da !== db) return da.localeCompare(db);
    return (a.time || "23:59").localeCompare(b.time || "23:59");
  }

  function updateTopButtonsUI() {
    document.getElementById("topBtnEnquiries").classList.toggle("active", topMode === "enquiries");
    document.getElementById("topBtnConfirmed").classList.toggle("active", topMode === "confirmed");
    document.getElementById("topBtnToday").classList.toggle("active", onlyToday);

    const showEnquiries = topMode !== "confirmed";
    const showBookings = topMode !== "enquiries";

    paneEnquiriesEl.classList.toggle("hidden", !showEnquiries);
    paneBookingsEl.classList.toggle("hidden", !showBookings);
    splitBoardEl.classList.toggle("single-pane", topMode !== null);
  }

  function render() {
    const today = todayISO();
    const counts = { enquiry: 0, confirmed: 0, completed: 0, cancelled: 0 };
    const sourceCounts = { all: bookings.length, whatsapp: 0, gmail: 0 };
    let todayCount = 0;

    for (const b of bookings) {
      const st = b.status === "in-progress" ? "confirmed" : b.status;
      if (counts[st] !== undefined) counts[st]++;
      if (b.date === today && st !== "cancelled") todayCount++;
      if (b.source === "whatsapp") sourceCounts.whatsapp++;
      if (b.source === "gmail") sourceCounts.gmail++;
    }

    document.getElementById("statEnquiries").textContent = counts.enquiry;
    document.getElementById("statConfirmed").textContent = counts.confirmed;
    document.getElementById("statToday").textContent = todayCount;

    document.getElementById("src-all").textContent = sourceCounts.all;
    document.getElementById("src-whatsapp").textContent = sourceCounts.whatsapp;
    document.getElementById("src-gmail").textContent = sourceCounts.gmail;

    document.getElementById("cnt-enquiry").textContent = counts.enquiry;
    document.getElementById("cnt-confirmed").textContent = counts.confirmed;
    document.getElementById("cnt-completed").textContent = counts.completed;
    document.getElementById("cnt-cancelled").textContent = counts.cancelled;

    updateTopButtonsUI();

    const q = searchEl.value.trim().toLowerCase();
    const src = sourceTab;

    const enquiries = bookings
      .filter((b) => b.status === "enquiry" && matchesGlobalFilters(b, today, q, src))
      .sort(sortByPickup);

    if (!enquiries.length) {
      enquiriesListEl.innerHTML = "";
      enquiriesEmptyEl.classList.remove("hidden");
    } else {
      enquiriesEmptyEl.classList.add("hidden");
      enquiriesListEl.innerHTML = enquiries.map(renderCard).join("");
    }

    const rightItems = bookings
      .filter((b) => {
        const st = b.status === "in-progress" ? "confirmed" : b.status;
        if (st === "enquiry" || st !== rightTab) return false;
        return matchesGlobalFilters(b, today, q, src);
      })
      .sort(sortByPickup);

    if (!rightItems.length) {
      bookingsListEl.innerHTML = "";
      bookingsEmptyEl.classList.remove("hidden");
    } else {
      bookingsEmptyEl.classList.add("hidden");
      bookingsListEl.innerHTML = rightItems.map(renderCard).join("");
    }
  }

  function buildWhatsAppMsg(b) {
    const lines = [
      `Hello ${b.name},`,
      b.status === "enquiry"
        ? `Thank you for contacting RR Cabs Chennai regarding your trip enquiry.`
        : `Your booking with RR Cabs Chennai is confirmed!`,
      `Route: ${b.pickup} → ${b.drop}`,
      `Date & Time: ${formatDateShort(b.date)} ${formatTime12(b.time)}`.trim(),
      `Vehicle: ${b.vehicle}`,
    ];
    if (b.fare) lines.push(`Fare: ${formatINR(b.fare)}`);
    if (b.driver) lines.push(`Driver: ${b.driver}`);
    if (b.cabNo) lines.push(`Cab No: ${b.cabNo}`);
    lines.push(`24/7 Dispatch: +91 96770 19199`);
    return encodeURIComponent(lines.join("\n"));
  }

  function buildGmailHref(b) {
    if (b.gmailUrl) return b.gmailUrl;
    const q = b.email || b.name;
    return `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(q)}`;
  }

  function renderCard(b) {
    const waHref = b.phone ? `https://wa.me/${waDigits(b.phone)}?text=${buildWhatsAppMsg(b)}` : "";
    const telHref = b.phone ? `tel:${cleanPhone(b.phone)}` : "";
    const gmailHref = b.source === "gmail" ? buildGmailHref(b) : "";
    const actionBtn =
      b.status === "enquiry"
        ? `<button class="btn btn-sm btn-primary" data-act="status" data-next="confirmed">Confirm →</button>`
        : b.status === "confirmed" || b.status === "in-progress"
          ? `<button class="btn btn-sm btn-primary" data-act="status" data-next="completed">Close Trip</button>`
          : "";

    return `
      <article class="booking-card" data-id="${escapeHtml(b.id)}">
        <div class="card-head">
          <span class="customer-name">${escapeHtml(b.name)}</span>
          ${b.fare ? `<span class="fare">${escapeHtml(formatINR(b.fare))}</span>` : ""}
        </div>

        <div class="route-line">
          ${escapeHtml(b.pickup)} → ${escapeHtml(b.drop)}
        </div>

        <div class="meta-row">
          <span>📅 <strong>${escapeHtml(formatDateShort(b.date))}</strong> ${b.time ? escapeHtml(formatTime12(b.time)) : ""}</span>
          <span>🚘 <strong>${escapeHtml(b.vehicle || "TBD")}</strong></span>
          ${b.phone ? `<span>📞 <strong>${escapeHtml(b.phone)}</strong></span>` : ""}
          ${b.driver ? `<span>🧑 <strong>${escapeHtml(b.driver)}</strong></span>` : ""}
        </div>

        ${b.notes ? `<div class="notes-line" title="${escapeHtml(b.notes)}">${escapeHtml(b.notes)}</div>` : ""}

        <div class="card-actions">
          ${telHref ? `<a class="btn btn-sm btn-call" href="${telHref}">Call</a>` : ""}
          ${waHref ? `<a class="btn btn-sm btn-wa" href="${waHref}" target="_blank" rel="noreferrer">WhatsApp</a>` : ""}
          ${gmailHref ? `<a class="btn btn-sm btn-gmail" href="${escapeHtml(gmailHref)}" target="_blank" rel="noreferrer">✉️ Gmail</a>` : `<span class="source-tag">${b.source === "whatsapp" ? "💬 WhatsApp" : "📞 Phone"}</span>`}
          <button class="btn btn-sm btn-outline" data-act="edit">Edit</button>
          <span class="spacer"></span>
          ${actionBtn}
        </div>
      </article>
    `;
  }

  // Modals
  function openModal(id) {
    document.getElementById(id).classList.remove("hidden");
  }
  function closeModal(id) {
    document.getElementById(id).classList.add("hidden");
  }

  function fillForm(b = {}) {
    document.getElementById("fId").value = b.id || "";
    document.getElementById("fGmailUrl").value = b.gmailUrl || "";
    document.getElementById("fName").value = b.name || "";
    document.getElementById("fPhone").value = b.phone || "";
    document.getElementById("fSource").value = b.source || "whatsapp";
    document.getElementById("fStatus").value = b.status === "in-progress" ? "confirmed" : b.status || "enquiry";
    document.getElementById("fVehicle").value = b.vehicle || "Sedan (Dzire / Etios)";
    document.getElementById("fPickup").value = b.pickup || "";
    document.getElementById("fDrop").value = b.drop || "";
    document.getElementById("fDate").value = b.date || "";
    document.getElementById("fTime").value = b.time || "";
    document.getElementById("fFare").value = b.fare || "";
    document.getElementById("fDriver").value = b.driver || "";
    document.getElementById("fCabNo").value = b.cabNo || "";
    document.getElementById("fNotes").value = b.notes || "";
    document.getElementById("btnDeleteModal").classList.toggle("hidden", !b.id);
  }

  function parseMessage(raw, sourceOverride, statusOverride) {
    const text = String(raw || "").trim();
    const out = {
      name: "",
      phone: "",
      email: "",
      source: sourceOverride || "whatsapp",
      status: "enquiry",
      pickup: "",
      drop: "",
      date: "",
      time: "",
      vehicle: "Sedan (Dzire / Etios)",
      fare: "",
      notes: text.slice(0, 220),
    };

    const phoneMatch = text.match(/(\+?\d[\d\s\-]{8,14}\d)/);
    if (phoneMatch) out.phone = phoneMatch[1].replace(/\s+/g, " ").trim();

    const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    if (emailMatch) out.email = emailMatch[0];

    const nameMatch = text.match(
      /(?:name|passenger|client)\s*[:\-]\s*([^\n,]+?)(?=\s+(?:phone|mobile|tel|email|from|to|pick|drop|date|on|at)\b|$|\n)/i,
    );
    if (nameMatch) out.name = nameMatch[1].trim();

    for (const vp of VEHICLE_PATTERNS) {
      if (vp.match.test(text)) {
        out.vehicle = vp.value;
        break;
      }
    }

    const fareMatch = text.match(/(?:₹|rs\.?|inr)\s*([\d,]+)/i);
    if (fareMatch) out.fare = Number(fareMatch[1].replace(/,/g, "")) || "";

    const isoMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    if (isoMatch) {
      out.date = isoMatch[1];
    } else {
      const dmy = text.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](20\d{2})\b/);
      if (dmy) {
        out.date = `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
      } else {
        const months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
        const txtDate = text.match(/\b(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*(20\d{2})?\b/i);
        if (txtDate) {
          const yr = txtDate[3] || String(new Date().getFullYear());
          const mo = String(months[txtDate[2].slice(0, 3).toLowerCase()]).padStart(2, "0");
          const dy = String(txtDate[1]).padStart(2, "0");
          out.date = `${yr}-${mo}-${dy}`;
        }
      }
    }

    const tm = text.match(/\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/i);
    if (tm) {
      let hh = Number(tm[1]);
      const mm = tm[2];
      const ap = (tm[3] || "").toLowerCase();
      if (ap === "pm" && hh < 12) hh += 12;
      if (ap === "am" && hh === 12) hh = 0;
      out.time = `${String(hh).padStart(2, "0")}:${mm}`;
    }

    const pu = text.match(/(?:pick[- ]?up(?:\s+location)?|from)\s*[:\-]?\s*([^\n,]+?)(?=\s+(?:to|drop|on|at)\b|\n|$)/i);
    const dr = text.match(/(?:drop[- ]?(?:off)?(?:\s+location)?|to)\s*[:\-]?\s*([^\n,]+?)(?=\s+(?:on|at|date|flight|price)\b|\n|$)/i);
    if (pu) out.pickup = pu[1].trim();
    if (dr) out.drop = dr[1].trim();

    if (statusOverride && statusOverride !== "auto") {
      out.status = statusOverride;
    } else if (/confirm|advance paid|booked|order\s*#|payment received/i.test(text)) {
      out.status = "confirmed";
    } else {
      out.status = "enquiry";
    }

    return out;
  }

  function updatePastePreview() {
    const raw = document.getElementById("pasteInput").value;
    const prev = document.getElementById("pastePreview");
    if (!raw.trim()) {
      prev.classList.add("hidden");
      return;
    }
    const parsed = parseMessage(
      raw,
      document.getElementById("pasteSource").value,
      document.getElementById("pasteStatus").value,
    );
    prev.classList.remove("hidden");
    prev.innerHTML = `
      <div><strong>Name:</strong> ${escapeHtml(parsed.name || "—")}</div>
      <div><strong>Phone:</strong> ${escapeHtml(parsed.phone || "—")}</div>
      <div><strong>Pickup:</strong> ${escapeHtml(parsed.pickup || "—")}</div>
      <div><strong>Drop:</strong> ${escapeHtml(parsed.drop || "—")}</div>
      <div><strong>Date / Time:</strong> ${escapeHtml(parsed.date || "—")} ${escapeHtml(parsed.time || "")}</div>
      <div><strong>Vehicle:</strong> ${escapeHtml(parsed.vehicle)}</div>
    `;
  }

  // Top filter buttons: each works individually on tap
  document.getElementById("topBtnEnquiries").addEventListener("click", () => {
    topMode = topMode === "enquiries" ? null : "enquiries";
    render();
  });

  document.getElementById("topBtnConfirmed").addEventListener("click", () => {
    if (topMode === "confirmed") {
      topMode = null;
    } else {
      topMode = "confirmed";
      rightTab = "confirmed";
      document.querySelectorAll("#rightTabs .tab").forEach((t) => {
        t.classList.toggle("active", t.dataset.status === "confirmed");
      });
    }
    render();
  });

  document.getElementById("topBtnToday").addEventListener("click", () => {
    onlyToday = !onlyToday;
    render();
  });

  // Source tabs (All / WhatsApp / Gmail)
  document.getElementById("sourceTabs").addEventListener("click", (e) => {
    const btn = e.target.closest(".tab");
    if (!btn) return;
    document.querySelectorAll("#sourceTabs .tab").forEach((t) => t.classList.remove("active"));
    btn.classList.add("active");
    sourceTab = btn.dataset.source;
    render();
  });

  // Right column tabs
  document.getElementById("rightTabs").addEventListener("click", (e) => {
    const btn = e.target.closest(".tab");
    if (!btn) return;
    document.querySelectorAll("#rightTabs .tab").forEach((t) => t.classList.remove("active"));
    btn.classList.add("active");
    rightTab = btn.dataset.status;
    render();
  });

  searchEl.addEventListener("input", render);

  document.getElementById("btnNew").addEventListener("click", () => {
    document.getElementById("modalTitle").textContent = "New Booking / Enquiry";
    fillForm({
      source: sourceTab === "gmail" ? "gmail" : "whatsapp",
      status: topMode === "confirmed" ? "confirmed" : "enquiry",
      date: todayISO(),
    });
    openModal("bookingModal");
  });

  document.getElementById("btnPaste").addEventListener("click", () => {
    document.getElementById("pasteInput").value = "";
    document.getElementById("pastePreview").classList.add("hidden");
    openModal("pasteModal");
  });

  document.getElementById("pasteInput").addEventListener("input", updatePastePreview);
  document.getElementById("pasteSource").addEventListener("change", updatePastePreview);
  document.getElementById("pasteStatus").addEventListener("change", updatePastePreview);

  document.getElementById("btnParseUse").addEventListener("click", () => {
    const raw = document.getElementById("pasteInput").value.trim();
    if (!raw) {
      showToast("Paste a message first");
      return;
    }
    const parsed = parseMessage(
      raw,
      document.getElementById("pasteSource").value,
      document.getElementById("pasteStatus").value,
    );
    closeModal("pasteModal");
    document.getElementById("modalTitle").textContent = "Review & Save";
    fillForm(parsed);
    openModal("bookingModal");
  });

  document.getElementById("bookingForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const id = document.getElementById("fId").value || `b-${Date.now()}`;
    const idx = bookings.findIndex((b) => b.id === id);
    const existing = idx >= 0 ? bookings[idx] : {};

    const item = {
      ...existing,
      id,
      gmailUrl: document.getElementById("fGmailUrl").value || existing.gmailUrl || "",
      name: document.getElementById("fName").value.trim(),
      phone: document.getElementById("fPhone").value.trim(),
      source: document.getElementById("fSource").value,
      status: document.getElementById("fStatus").value,
      vehicle: document.getElementById("fVehicle").value,
      pickup: document.getElementById("fPickup").value.trim(),
      drop: document.getElementById("fDrop").value.trim(),
      date: document.getElementById("fDate").value,
      time: document.getElementById("fTime").value,
      fare: Number(document.getElementById("fFare").value) || 0,
      driver: document.getElementById("fDriver").value.trim(),
      cabNo: document.getElementById("fCabNo").value.trim(),
      notes: document.getElementById("fNotes").value.trim(),
      createdAt: existing.createdAt || new Date().toISOString(),
    };

    if (idx >= 0) {
      bookings[idx] = item;
      showToast("Updated");
    } else {
      bookings.unshift(item);
      showToast("Added");
    }
    saveBookings(bookings);
    closeModal("bookingModal");
    render();
  });

  document.getElementById("btnDeleteModal").addEventListener("click", () => {
    const id = document.getElementById("fId").value;
    const idx = bookings.findIndex((b) => b.id === id);
    if (idx < 0) return;
    if (confirm(`Delete booking for ${bookings[idx].name}?`)) {
      bookings.splice(idx, 1);
      saveBookings(bookings);
      closeModal("bookingModal");
      showToast("Deleted");
      render();
    }
  });

  const handleCardAction = (e) => {
    const btn = e.target.closest("button[data-act]");
    if (!btn) return;
    const card = btn.closest(".booking-card");
    const id = card?.dataset.id;
    const idx = bookings.findIndex((b) => b.id === id);
    if (idx < 0) return;

    const act = btn.dataset.act;
    if (act === "edit") {
      document.getElementById("modalTitle").textContent = "Edit Booking";
      fillForm(bookings[idx]);
      openModal("bookingModal");
    } else if (act === "status") {
      bookings[idx].status = btn.dataset.next;
      saveBookings(bookings);
      showToast(`Moved to ${STATUS_LABELS[btn.dataset.next]}`);
      render();
    }
  };

  enquiriesListEl.addEventListener("click", handleCardAction);
  bookingsListEl.addEventListener("click", handleCardAction);

  document.querySelectorAll("[data-close]").forEach((el) => {
    el.addEventListener("click", () => closeModal(el.dataset.close));
  });
  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) backdrop.classList.add("hidden");
    });
  });

  // More menu
  const moreBtn = document.getElementById("btnMore");
  const moreMenu = document.getElementById("moreMenu");
  moreBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    moreMenu.classList.toggle("hidden");
  });
  document.addEventListener("click", () => moreMenu.classList.add("hidden"));

  function downloadFile(name, content, type) {
    const blob = new Blob([content], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  moreMenu.addEventListener("click", (e) => {
    const action = e.target.dataset.action;
    if (!action) return;
    moreMenu.classList.add("hidden");

    if (action === "gmail-settings") {
      openGmailSettings();
    } else if (action === "export-csv") {
      const headers = ["Name", "Phone", "Source", "Status", "Pickup", "Drop", "Date", "Time", "Vehicle", "Fare (INR)", "Driver", "Cab No", "Notes"];
      const rows = bookings.map((b) =>
        [b.name, b.phone, b.source, b.status, b.pickup, b.drop, b.date, b.time, b.vehicle, b.fare, b.driver, b.cabNo, b.notes]
          .map((v) => `"${String(v || "").replace(/"/g, '""')}"`)
          .join(","),
      );
      downloadFile(`rr-cabs-bookings-${todayISO()}.csv`, [headers.join(","), ...rows].join("\n"), "text/csv");
      showToast("Exported CSV");
    } else if (action === "export-json") {
      downloadFile(`rr-cabs-backup-${todayISO()}.json`, JSON.stringify(bookings, null, 2), "application/json");
      showToast("Backup downloaded");
    } else if (action === "import-json") {
      document.getElementById("importFileInput").click();
    } else if (action === "reset-demo") {
      if (confirm("Reset bookings to initial Gmail seed?")) {
        bookings = Array.isArray(window.INITIAL_BOOKINGS) ? [...window.INITIAL_BOOKINGS] : [];
        saveBookings(bookings);
        render();
        showToast("Reset to Gmail seed");
      }
    }
  });

  document.getElementById("importFileInput").addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed)) throw new Error("Invalid format");
        bookings = parsed;
        saveBookings(bookings);
        render();
        showToast(`Restored ${parsed.length} bookings`);
      } catch {
        showToast("Could not read backup file");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  // Live Gmail Sync (Google Apps Script Web App)
  function loadGmailConfig() {
    try {
      const raw = localStorage.getItem(GMAIL_CFG_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore
    }
    return { url: "", key: "rrcabs2026" };
  }

  function saveGmailConfig(cfg) {
    localStorage.setItem(GMAIL_CFG_KEY, JSON.stringify(cfg));
  }

  function openGmailSettings() {
    const cfg = loadGmailConfig();
    document.getElementById("gScriptUrl").value = cfg.url || "";
    document.getElementById("gSyncKey").value = cfg.key || "rrcabs2026";
    openModal("gmailModal");
  }

  async function syncFromGmail() {
    const cfg = loadGmailConfig();
    if (!cfg.url) {
      openGmailSettings();
      return;
    }

    const btn = document.getElementById("btnSyncGmail");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "⏳ Syncing...";
    }

    try {
      const sep = cfg.url.includes("?") ? "&" : "?";
      const fetchUrl = `${cfg.url}${sep}key=${encodeURIComponent(cfg.key || "")}`;
      const res = await fetch(fetchUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rawText = await res.text();
      if (rawText.trim().startsWith("<")) {
        throw new Error("Apps Script returned a login page — deploy Web App with 'Who has access: Anyone'");
      }
      const data = JSON.parse(rawText);
      if (!data.ok) throw new Error(data.error || "Sync failed");

      const incoming = Array.isArray(data.bookings) ? data.bookings : [];
      const existingIds = new Set(bookings.map((b) => b.id));
      let added = 0;

      for (const item of incoming) {
        if (!item.id || existingIds.has(item.id)) continue;
        bookings.unshift(item);
        existingIds.add(item.id);
        added++;
      }

      if (added > 0) saveBookings(bookings);
      render();
      showToast(added > 0 ? `Synced ${added} booking${added > 1 ? "s" : ""}` : "No new bookings");
    } catch (err) {
      showToast(`Sync failed: ${err.message || "Check URL"}`);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "🔄 Sync Gmail";
      }
    }
  }

  document.getElementById("btnSyncGmail").addEventListener("click", syncFromGmail);

  document.getElementById("btnCopyGs").addEventListener("click", async () => {
    try {
      const res = await fetch("./google-apps-script.gs");
      const code = await res.text();
      await navigator.clipboard.writeText(code);
      showToast("Apps Script copied!");
    } catch {
      showToast("Open google-apps-script.gs to copy");
    }
  });

  document.getElementById("gmailForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const url = document.getElementById("gScriptUrl").value.trim();
    const key = document.getElementById("gSyncKey").value.trim();
    saveGmailConfig({ url, key });
    closeModal("gmailModal");
    await syncFromGmail();
  });

  render();

  // PWA Service Worker & Android Install Prompt
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  let deferredInstallPrompt = null;
  const btnInstall = document.getElementById("btnInstall");
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (btnInstall) btnInstall.classList.remove("hidden");
  });

  if (btnInstall) {
    btnInstall.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const { outcome } = await deferredInstallPrompt.userChoice;
      if (outcome === "accepted") {
        btnInstall.classList.add("hidden");
      }
      deferredInstallPrompt = null;
    });
  }

  window.addEventListener("appinstalled", () => {
    if (btnInstall) btnInstall.classList.add("hidden");
    showToast("RR Cabs CRM installed!");
  });
})();
