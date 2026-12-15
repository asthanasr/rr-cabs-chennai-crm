/**
 * RR Cabs Chennai — Gmail Sync Bridge (Google Apps Script)
 * Deploy as Web App:
 *   Execute as: Me (bookings@rrcabschennai.com)
 *   Who has access: Anyone
 */

// Change this secret key to any password you like, and enter the same key in the app's Gmail Sync Settings.
var SYNC_KEY = "rrcabs2026";
var DAYS_BACK = 14;
var MAX_THREADS = 30;

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    if (SYNC_KEY && params.key !== SYNC_KEY) {
      return jsonResponse({ ok: false, error: "Invalid sync key" }, params.callback);
    }

    var query =
      'in:inbox newer_than:' +
      DAYS_BACK +
      'd -from:indusind -from:razorpay -from:meta -from:squarespace -from:accounts.google.com -from:googleplay-noreply -from:workspace-noreply';

    var threads = GmailApp.search(query, 0, MAX_THREADS);
    var bookings = [];

    for (var i = 0; i < threads.length; i++) {
      var thread = threads[i];
      var msgs = thread.getMessages();
      if (!msgs || !msgs.length) continue;

      var firstMsg = msgs[0];
      var lastMsg = msgs[msgs.length - 1];
      var subject = thread.getFirstMessageSubject() || "";
      var fromRaw = firstMsg.getFrom() || "";
      var body = (lastMsg.getPlainBody() || firstMsg.getPlainBody() || "").slice(0, 4000);
      var combined = subject + "\n" + fromRaw + "\n" + body;

      // Keep emails that look like cab bookings or trip enquiries
      if (!isCabBookingEmail(combined, fromRaw)) continue;

      var parsed = parseEmailToBooking(thread.getId(), subject, fromRaw, body, lastMsg.getDate());
      bookings.push(parsed);
    }

    return jsonResponse(
      {
        ok: true,
        account: Session.getActiveUser().getEmail() || "bookings@rrcabschennai.com",
        syncedAt: new Date().toISOString(),
        bookings: bookings,
      },
      params.callback
    );
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) }, e && e.parameter && e.parameter.callback);
  }
}

function isCabBookingEmail(text, fromRaw) {
  if (/businessprofile-noreply@google\.com|learn@send\.zapier\.com/i.test(fromRaw)) {
    return false;
  }
  return /private service|transfer quote|chauffeur|cab|taxi|airport|pick-?up|drop-?off|innova|ertiga|dzire|etios|urbania|tempo traveller|outstation|cityride/i.test(
    text
  );
}

function parseEmailToBooking(threadId, subject, fromRaw, body, msgDate) {
  var emailMatch = fromRaw.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  var senderEmail = emailMatch ? emailMatch[0] : "";
  var senderName = fromRaw.replace(/<[^>]+>/g, "").replace(/"/g, "").trim();

  var fullText = subject + "\n" + body;

  // Name
  var leadMatch = body.match(/Lead Passenger Name:\s*([^\n\r]+)/i);
  var orderMatch = body.match(/Order\s*#(\d+)/i);
  var name = leadMatch ? leadMatch[1].trim() : senderName || senderEmail || "Email Enquiry";
  if (orderMatch && name.indexOf(orderMatch[1]) === -1) {
    name = name + " (#" + orderMatch[1] + ")";
  }

  // Phone
  var phoneMatch =
    body.match(/Passenger's phone:\s*([^\n\r]+)/i) ||
    body.match(/(\+\d[\d\s\-]{7,15}\d)/);
  var phone = phoneMatch ? phoneMatch[1].trim() : "";

  // Pickup & Drop
  var pickupMatch = body.match(/Pick-?Up Location:\s*([^\n\r]+)/i);
  var dropMatch = body.match(/Drop-?Off Location:\s*([^\n\r]+)/i);
  var pickup = pickupMatch ? pickupMatch[1].trim() : "";
  var drop = dropMatch ? dropMatch[1].trim() : "";

  if (!pickup && !drop) {
    var routeSubject = subject.replace(/^Re:\s*/i, "").trim();
    pickup = routeSubject || "See email notes";
    drop = "See email details";
  }

  // Date & Time
  var dateStr = parseDateValue(body) || Utilities.formatDate(msgDate, "Asia/Kolkata", "yyyy-MM-dd");
  var timeMatch =
    body.match(/(?:Pick-?Up Time|Flight Arrival Time):\s*(\d{1,2}:\d{2})/i) ||
    body.match(/\b(\d{1,2}:\d{2})\s*(?:AM|PM)?\b/i);
  var timeStr = timeMatch ? timeMatch[1].padStart(5, "0") : "";

  // Vehicle
  var vehicle = "Sedan (Dzire / Etios)";
  if (/urbania/i.test(fullText)) vehicle = "Force Urbania";
  else if (/tempo|traveller/i.test(fullText)) vehicle = "Tempo Traveller (12-16)";
  else if (/hycross/i.test(fullText)) vehicle = "Innova Hycross";
  else if (/crysta|innova/i.test(fullText)) vehicle = "Innova Crysta";
  else if (/ertiga|carens|mpv|suv/i.test(fullText)) vehicle = "Maruti Ertiga (SUV)";

  // Fare
  var fare = 0;
  var inrMatch = fullText.match(/(?:₹|Rs\.?|INR)\s*([\d,]+)/i);
  var usdMatch = fullText.match(/Price:\s*(\d+(?:\.\d+)?)\s*USD/i);
  if (inrMatch) {
    fare = Number(inrMatch[1].replace(/,/g, "")) || 0;
  } else if (usdMatch) {
    fare = Math.round(Number(usdMatch[1]) * 85);
  }

  // Service
  var service = "Airport Transfer";
  if (/temple|darshan|chidambaram|tirupati|kanchipuram/i.test(fullText)) service = "Temple / Tour";
  else if (/wedding|event/i.test(fullText)) service = "Wedding / Event";
  else if (/railway|station|egmore|central/i.test(fullText)) service = "Railway Transfer";
  else if (!/airport|flight|maa|del|goi|blr/i.test(fullText)) service = "Outstation Trip";

  // Status: confirmed vs enquiry
  var isConfirmed =
    /confirm services|please book private service|order\s*#|advance payment|made the.*payment/i.test(
      fullText
    ) && !/transfer quote|price offer|request/i.test(subject);

  var cleanNotes = body.replace(/\s+/g, " ").trim().slice(0, 260);

  return {
    id: "gmail-thread-" + threadId,
    name: name,
    phone: phone,
    email: senderEmail,
    source: "gmail",
    status: isConfirmed ? "confirmed" : "enquiry",
    service: service,
    pickup: pickup,
    drop: drop,
    date: dateStr,
    time: timeStr,
    vehicle: vehicle,
    fare: fare,
    driver: "",
    cabNo: "",
    notes: subject + " — " + cleanNotes,
    createdAt: msgDate.toISOString(),
  };
}

function parseDateValue(text) {
  var months = {
    jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
    jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
  };
  var m = text.match(/\b(\d{1,2})[\/\- ](jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\/\- ,]+(20\d{2})\b/i);
  if (m) {
    return m[3] + "-" + months[m[2].slice(0, 3).toLowerCase()] + "-" + m[1].padStart(2, "0");
  }
  var iso = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  return iso ? iso[1] : "";
}

function jsonResponse(obj, callback) {
  var payload = JSON.stringify(obj);
  if (callback && /^[a-zA-Z0-9_.$]+$/.test(callback)) {
    return ContentService.createTextOutput(callback + "(" + payload + ")").setMimeType(
      ContentService.MimeType.JAVASCRIPT
    );
  }
  return ContentService.createTextOutput(payload).setMimeType(ContentService.MimeType.JSON);
}
