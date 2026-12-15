(() => {
  const STORAGE_KEY = "rr_cabs_bookings_v1";
  const GMAIL_CFG_KEY = "rr_cabs_gmail_sync_v1";

  const STATUS_LABELS = {
    enquiry: "New Enquiry",
    confirmed: "Confirmed",
    "in-progress": "In Progress",
    completed: "Completed",
    cancelled: "Cancelled",
  };

  const SOURCE_LABELS = {
    gmail: "Gmail",
    whatsapp: "WhatsApp",
    phone: "Phone",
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
    return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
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
    if (digits.length === 10) return "91" + digits;
    return digits;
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
  let rightTab = "active";

  // Elements
  const enquiriesListEl = document.getElementById("enquiriesList");
  const enquiriesEmptyEl = document.getElementById("enquiriesEmpty");
  const bookingsListEl = document.getElementById("bookingsList");
  const bookingsEmptyEl = document.getElementById("bookingsEmpty");
  const searchEl = document.getElementById("searchInput");
  const sourceEl = document.getElementById("sourceFilter");
  const dateEl = document.getElementById("dateFilter");
  const toastEl = document.getElementById("toast");

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.add("hidden"), 2600);
  }

  function matchesGlobalFilters(b, today, q, src, df) {
    if (src !== "all" && b.source !== src) return false;
    if (df === "today" && b.date !== today) return false;
    if (df === "upcoming" && (!b.date || b.date < today)) return false;
    if (q) {
      const hay = [
        b.name,
        b.phone,
        b.email,
        b.pickup,
        b.drop,
        b.vehicle,
        b.driver,
        b.cabNo,
        b.service,
        b.notes,
      ]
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

  function render() {
    const today = todayISO();
    const counts = {
      enquiry: 0,
      confirmed: 0,
      "in-progress": 0,
      completed: 0,
      cancelled: 0,
    };
    let todayCount = 0;
    let activeValue = 0;

    for (const b of bookings) {
      if (counts[b.status] !== undefined) counts[b.status]++;
      if (b.date === today && b.status !== "cancelled") todayCount++;
      if (b.status === "confirmed" || b.status === "in-progress" || b.status === "completed") {
        activeValue += Number(b.fare) || 0;
      }
    }

    const activeCount = counts.confirmed + counts["in-progress"];
    const nonEnquiryTotal = bookings.length - counts.enquiry;

    document.getElementById("statEnquiries").textContent = counts.enquiry;
    document.getElementById("statConfirmed").textContent = counts.confirmed;
    document.getElementById("statToday").textContent = todayCount;
    document.getElementById("statRevenue").textContent = formatINR(activeValue) || "₹0";

    document.getElementById("cnt-enquiry").textContent = counts.enquiry;
    document.getElementById("cnt-bookings-total").textContent = nonEnquiryTotal;
    document.getElementById("cnt-active").textContent = activeCount;
    document.getElementById("cnt-confirmed").textContent = counts.confirmed;
    document.getElementById("cnt-in-progress").textContent = counts["in-progress"];
    document.getElementById("cnt-completed").textContent = counts.completed;
    document.getElementById("cnt-cancelled").textContent = counts.cancelled;

    const q = searchEl.value.trim().toLowerCase();
    const src = sourceEl.value;
    const df = dateEl.value;

    // LEFT COLUMN: Enquiries
    const enquiries = bookings
      .filter((b) => b.status === "enquiry" && matchesGlobalFilters(b, today, q, src, df))
      .sort(sortByPickup);

    if (!enquiries.length) {
      enquiriesListEl.innerHTML = "";
      enquiriesEmptyEl.classList.remove("hidden");
    } else {
      enquiriesEmptyEl.classList.add("hidden");
      enquiriesListEl.innerHTML = enquiries.map(renderCard).join("");
    }

    // RIGHT COLUMN: Confirmed / Active / Completed / Cancelled
    const rightItems = bookings
      .filter((b) => {
        if (b.status === "enquiry") return false;
        if (rightTab === "active" && !["confirmed", "in-progress"].includes(b.status)) return false;
        if (rightTab !== "active" && b.status !== rightTab) return false;
        return matchesGlobalFilters(b, today, q, src, df);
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

  function nextStatusAction(b) {
    if (b.status === "enquiry") return { status: "confirmed", label: "Confirm →" };
    if (b.status === "confirmed" || b.status === "in-progress") {
      return { status: "completed", label: "Close Trip" };
    }
    return null;
  }

  function renderCard(b) {
    const next = nextStatusAction(b);
    const waHref = b.phone ? `https://wa.me/${waDigits(b.phone)}?text=${buildWhatsAppMsg(b)}` : "";
    const telHref = b.phone ? `tel:${cleanPhone(b.phone)}` : "";

    return `
      <article class="booking-card" data-id="${escapeHtml(b.id)}">
        <div class="card-head">
          <div class="card-title-row">
            <span class="customer-name">${escapeHtml(b.name)}</span>
            <span class="pill status-${escapeHtml(b.status)}">${escapeHtml(STATUS_LABELS[b.status] || b.status)}</span>
            <span class="pill source-${escapeHtml(b.source)}">${b.source === "gmail" ? "✉️" : b.source === "whatsapp" ? "💬" : "📞"} ${escapeHtml(SOURCE_LABELS[b.source] || b.source)}</span>
          </div>
          ${b.fare ? `<div class="fare">${escapeHtml(formatINR(b.fare))}</div>` : `<div class="fare-tbd">Fare TBD</div>`}
        </div>

        <div class="route-line">
          ${escapeHtml(b.pickup)} <span style="color:var(--text-muted)">→</span> ${escapeHtml(b.drop)}
        </div>

        <div class="meta-row">
          <span>📅 <strong>${escapeHtml(formatDateShort(b.date))}</strong> ${b.time ? escapeHtml(formatTime12(b.time)) : ""}</span>
          <span>🚘 <strong>${escapeHtml(b.vehicle || "TBD")}</strong></span>
          <span>📞 <strong>${escapeHtml(b.phone || "No phone")}</strong></span>
          ${b.driver ? `<span>🧑 Driver: <strong>${escapeHtml(b.driver)}</strong>${b.cabNo ? ` (${escapeHtml(b.cabNo)})` : ""}</span>` : b.cabNo ? `<span>🪪 Cab: <strong>${escapeHtml(b.cabNo)}</strong></span>` : ""}
        </div>

        ${b.notes ? `<div class="notes-line">${escapeHtml(b.notes)}</div>` : ""}

        <div class="card-actions">
          ${telHref ? `<a class="btn btn-sm btn-call" href="${telHref}">Call</a>` : ""}
          ${waHref ? `<a class="btn btn-sm btn-wa" href="${waHref}" target="_blank" rel="noreferrer">WhatsApp</a>` : ""}
          <button class="btn btn-sm btn-outline" data-act="edit">Edit</button>
          <button class="btn btn-sm btn-danger-ghost" data-act="delete">Delete</button>
          <span class="spacer"></span>
          ${next ? `<button class="btn btn-sm btn-primary" data-act="status" data-next="${next.status}">${next.label}</button>` : ""}
        </div>
      </article>
    `;
  }

  // Modal helpers
  function openModal(id) {
    document.getElementById(id).classList.remove("hidden");
  }
  function closeModal(id) {
    document.getElementById(id).classList.add("hidden");
  }

  function fillForm(b = {}) {
    document.getElementById("fId").value = b.id || "";
    document.getElementById("fName").value = b.name || "";
    document.getElementById("fPhone").value = b.phone || "";
    document.getElementById("fEmail").value = b.email || "";
    document.getElementById("fSource").value = b.source || "whatsapp";
    document.getElementById("fStatus").value = b.status || "enquiry";
    document.getElementById("fVehicle").value = b.vehicle || "Sedan (Dzire / Etios)";
    document.getElementById("fPickup").value = b.pickup || "";
    document.getElementById("fDrop").value = b.drop || "";
    document.getElementById("fDate").value = b.date || "";
    document.getElementById("fTime").value = b.time || "";
    document.getElementById("fFare").value = b.fare || "";
    document.getElementById("fService").value = b.service || "Airport Transfer";
    document.getElementById("fDriver").value = b.driver || "";
    document.getElementById("fCabNo").value = b.cabNo || "";
    document.getElementById("fNotes").value = b.notes || "";
  }

  // Smart WhatsApp / Email parser
  function parseMessage(raw, sourceOverride, statusOverride) {
    const text = String(raw || "").trim();
    const out = {
      name: "",
      phone: "",
      email: "",
      source: sourceOverride || "whatsapp",
      status: "enquiry",
      service: "Airport Transfer",
      pickup: "",
      drop: "",
      date: "",
      time: "",
      vehicle: "Sedan (Dzire / Etios)",
      fare: "",
      notes: text.slice(0, 280),
    };

    const phoneMatch = text.match(/(\+?\d[\d\s\-]{8,14}\d)/);
    if (phoneMatch) out.phone = phoneMatch[1].replace(/\s+/g, " ").trim();

    const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    if (emailMatch) out.email = emailMatch[0];

    const nameMatch = text.match(/(?:name|passenger|client)\s*[:\-]\s*([^\n,]+)/i);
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

    if (/airport|maa|blr|del|flight/i.test(text)) out.service = "Airport Transfer";
    else if (/railway|station|central|egmore|tambaram/i.test(text)) out.service = "Railway Transfer";
    else if (/temple|tirupati|kanchipuram|chidambaram|rameswaram|darshan/i.test(text)) out.service = "Temple / Tour";
    else if (/wedding|event|marriage/i.test(text)) out.service = "Wedding / Event";
    else if (/pondicherry|vellore|mahabalipuram|outstation|madurai|trichy|thanjavur/i.test(text)) out.service = "Outstation Trip";
    else if (/corporate|office|staff|monthly/i.test(text)) out.service = "Corporate";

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
      <div><strong>Fare:</strong> ${parsed.fare ? escapeHtml(formatINR(parsed.fare)) : "—"}</div>
      <div><strong>Status:</strong> ${escapeHtml(STATUS_LABELS[parsed.status])}</div>
    `;
  }

  // Event bindings
  document.getElementById("rightTabs").addEventListener("click", (e) => {
    const btn = e.target.closest(".tab");
    if (!btn) return;
    document.querySelectorAll("#rightTabs .tab").forEach((t) => t.classList.remove("active"));
    btn.classList.add("active");
    rightTab = btn.dataset.status;
    render();
  });

  searchEl.addEventListener("input", render);
  sourceEl.addEventListener("change", render);
  dateEl.addEventListener("change", render);

  const openNewWithStatus = (status) => {
    document.getElementById("modalTitle").textContent =
      status === "confirmed" ? "New Confirmed Booking" : "New Enquiry";
    fillForm({ source: "whatsapp", status, date: todayISO() });
    openModal("bookingModal");
  };

  document.getElementById("btnNew").addEventListener("click", () => openNewWithStatus("enquiry"));
  document.getElementById("btnAddEnquiry").addEventListener("click", () => openNewWithStatus("enquiry"));
  document.getElementById("btnAddConfirmed").addEventListener("click", () => openNewWithStatus("confirmed"));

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
    const item = {
      id,
      name: document.getElementById("fName").value.trim(),
      phone: document.getElementById("fPhone").value.trim(),
      email: document.getElementById("fEmail").value.trim(),
      source: document.getElementById("fSource").value,
      status: document.getElementById("fStatus").value,
      vehicle: document.getElementById("fVehicle").value,
      pickup: document.getElementById("fPickup").value.trim(),
      drop: document.getElementById("fDrop").value.trim(),
      date: document.getElementById("fDate").value,
      time: document.getElementById("fTime").value,
      fare: Number(document.getElementById("fFare").value) || 0,
      service: document.getElementById("fService").value,
      driver: document.getElementById("fDriver").value.trim(),
      cabNo: document.getElementById("fCabNo").value.trim(),
      notes: document.getElementById("fNotes").value.trim(),
      createdAt: new Date().toISOString(),
    };

    const idx = bookings.findIndex((b) => b.id === id);
    if (idx >= 0) {
      item.createdAt = bookings[idx].createdAt || item.createdAt;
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
    } else if (act === "delete") {
      if (confirm(`Delete booking for ${bookings[idx].name}?`)) {
        bookings.splice(idx, 1);
        saveBookings(bookings);
        showToast("Deleted");
        render();
      }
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
      const headers = ["Name", "Phone", "Email", "Source", "Status", "Service", "Pickup", "Drop", "Date", "Time", "Vehicle", "Fare (INR)", "Driver", "Cab No", "Notes"];
      const rows = bookings.map((b) =>
        [b.name, b.phone, b.email, b.source, b.status, b.service, b.pickup, b.drop, b.date, b.time, b.vehicle, b.fare, b.driver, b.cabNo, b.notes]
          .map((v) => `"${String(v || "").replace(/"/g, '""')}"`)
          .join(","),
      );
      downloadFile(`rr-cabs-bookings-${todayISO()}.csv`, [headers.join(","), ...rows].join("\n"), "text/csv");
      showToast("Exported CSV for Excel");
    } else if (action === "export-json") {
      downloadFile(`rr-cabs-backup-${todayISO()}.json`, JSON.stringify(bookings, null, 2), "application/json");
      showToast("Backup downloaded");
    } else if (action === "import-json") {
      document.getElementById("importFileInput").click();
    } else if (action === "print") {
      window.print();
    } else if (action === "reset-demo") {
      if (confirm("Reload initial bookings from Gmail seed? This replaces current unsaved changes.")) {
        bookings = Array.isArray(window.INITIAL_BOOKINGS) ? [...window.INITIAL_BOOKINGS] : [];
        saveBookings(bookings);
        render();
        showToast("Reloaded initial Gmail bookings");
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
    return { url: "", key: "rrcabs2026", lastSynced: "" };
  }

  function saveGmailConfig(cfg) {
    localStorage.setItem(GMAIL_CFG_KEY, JSON.stringify(cfg));
  }

  function updateFooterSyncStatus() {
    const el = document.getElementById("syncStatusFooter");
    if (!el) return;
    const cfg = loadGmailConfig();
    if (cfg.lastSynced) {
      const dt = new Date(cfg.lastSynced);
      el.textContent = `Gmail synced: ${dt.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`;
    } else if (cfg.url) {
      el.textContent = "Gmail bridge configured · Click 🔄 Sync Gmail";
    } else {
      el.textContent = "Gmail: Initial seed loaded · Click 🔄 Sync Gmail to connect";
    }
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
    const origText = btn ? btn.textContent : "";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "⏳ Syncing...";
    }

    try {
      const sep = cfg.url.includes("?") ? "&" : "?";
      const fetchUrl = `${cfg.url}${sep}key=${encodeURIComponent(cfg.key || "")}`;
      const res = await fetch(fetchUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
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
      cfg.lastSynced = data.syncedAt || new Date().toISOString();
      saveGmailConfig(cfg);
      updateFooterSyncStatus();
      render();
      showToast(added > 0 ? `Synced ${added} new email${added > 1 ? "s" : ""} from Gmail` : "Gmail up to date (0 new)");
    } catch (err) {
      showToast(`Gmail sync failed: ${err.message || "Check URL & permissions"}`);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = origText || "🔄 Sync Gmail";
      }
    }
  }

  const btnSyncGmail = document.getElementById("btnSyncGmail");
  if (btnSyncGmail) btnSyncGmail.addEventListener("click", syncFromGmail);

  const btnCopyGs = document.getElementById("btnCopyGs");
  if (btnCopyGs) {
    btnCopyGs.addEventListener("click", async () => {
      try {
        const res = await fetch("./google-apps-script.gs");
        const code = await res.text();
        await navigator.clipboard.writeText(code);
        showToast("Apps Script code copied!");
      } catch {
        showToast("Open google-apps-script.gs to copy the script");
      }
    });
  }

  const gmailForm = document.getElementById("gmailForm");
  if (gmailForm) {
    gmailForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const url = document.getElementById("gScriptUrl").value.trim();
      const key = document.getElementById("gSyncKey").value.trim();
      const prev = loadGmailConfig();
      saveGmailConfig({ ...prev, url, key });
      closeModal("gmailModal");
      await syncFromGmail();
    });
  }

  updateFooterSyncStatus();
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
        showToast("Installing RR Cabs CRM...");
      }
      deferredInstallPrompt = null;
    });
  }

  window.addEventListener("appinstalled", () => {
    if (btnInstall) btnInstall.classList.add("hidden");
    showToast("RR Cabs CRM installed!");
  });
})();
